/**
 * OutlineStore — Obsidian 适配层
 *
 * 单例，插件实例持有。负责：
 *   - Markdown → OutlineNode 树（调用 core/outline）
 *   - .lens.json 读写（折叠/位置/自定义节点）
 *   - 事件广播（treeChanged / layoutChanged）给 OutlineView & MindmapView
 *
 * 不自己改 Markdown（用户的 heading/marker 是真相源）；
 * reparent/collapse/x/y 这类 UI 操作只写 .lens.json，"回写 Markdown" 走独立命令。
 */

import {
  buildTree,
  mergeLayout,
  reparent,
  serializeLayout,
  flattenAll,
  type OutlineNode,
  type SavedNode,
} from "../core/outline"
import {
  addChildNode,
  removeNode,
} from "../core/outline"
import type { ScriptMarkerType } from "../script-types"
import type { App } from "obsidian"
import { TFile } from "obsidian"

export interface OutlineState {
  roots: OutlineNode[]
  extras: OutlineNode[]
  saved: SavedNode[]
  treeVersion: number
  layoutVersion: number
}

export type OutlineEvent =
  | "tree"       // 树结构变了（reparent/remove/add）
  | "layout"     // 位置/折叠变了
  | "file-change" // 底层 Markdown 被改（外部）

type Listener = (state: OutlineState, ev: OutlineEvent) => void

const SIDEBAR_VERSION = 1
const SIDEBAR_KEY = "_lens_outline" // 在 lens.json 里的 key

export class OutlineStore {
  app: App
  private file: TFile | null = null
  private roots: OutlineNode[] = []
  private extras: OutlineNode[] = []
  private saved: SavedNode[] = []
  private treeVersion = 0
  private layoutVersion = 0
  private listeners: Listener[] = []
  private dirty = false
  private saveTimer: number | null = null
  // 用于去抖 Markdown 外部修改（vault modify 会触发）
  private lastContentHash = ""

  constructor(app: App) {
    this.app = app
  }

  get state(): OutlineState {
    return {
      roots: this.roots,
      extras: this.extras,
      saved: this.saved,
      treeVersion: this.treeVersion,
      layoutVersion: this.layoutVersion,
    }
  }

  /** 当前载入的文件路径；命令层用它确认大纲与目标文件是同一篇。 */
  get filePath(): string | null {
    return this.file?.path ?? null
  }

  /** 订阅变更，返回取消函数 */
  onChange(fn: Listener): () => void {
    this.listeners.push(fn)
    return () => {
      this.listeners = this.listeners.filter((f) => f !== fn)
    }
  }

  private emit(ev: OutlineEvent): void {
    const state = this.state
    for (const fn of [...this.listeners]) {
      try { fn(state, ev) } catch {}
    }
  }

  private sidecarPath(): string | null {
    if (!this.file) return null
    const parent = this.file.parent?.path
    if (!parent || parent === "/") return `${this.file.basename}.lens.json`
    return `${parent}/${this.file.basename}.lens.json`
  }

  async load(file: TFile): Promise<void> {
    this.file = file
    // 换文件时先清空上一片的布局快照：节点 ID 可能相同（h:1:0 / b:3），
    // 不清空会让 B 笔记继承 A 笔记的折叠与位置。
    this.saved = []
    this.extras = []
    const md = await this.app.vault.read(file)
    this.rebuildFromMarkdown(md, false)

    const path = this.sidecarPath()!
    const existing = this.app.vault.getAbstractFileByPath(path)
    if (existing instanceof TFile) {
      try {
        const data = JSON.parse(await this.app.vault.read(existing))
        if (Array.isArray(data?.[SIDEBAR_KEY])) {
          this.saved = data[SIDEBAR_KEY] as SavedNode[]
        }
      } catch {}
    }
    const merged = mergeLayout(this.roots, this.saved)
    this.extras = merged.extras
    this.treeVersion++
    this.layoutVersion++
    this.lastContentHash = md
    this.emit("file-change")
  }

  /**
   * 外部 Markdown 修改后的重建。用当前 saved 合并进新树，保留 UI 状态。
   */
  rebuildFromMarkdown(md: string, emit = true): void {
    this.roots = buildTree(md)
    this.extras = []
    this.treeVersion++
    // 不 emit；load() 会统一 emit
    if (emit) this.emit("file-change")
  }

  /** 整文档被 modify 时调：去抖 + 合并布局 */
  async handleFileModify(): Promise<void> {
    if (!this.file) return
    const md = await this.app.vault.read(this.file)
    const hash = md
    if (hash === this.lastContentHash) return
    this.lastContentHash = hash
    this.rebuildFromMarkdown(md, false)
    const merged = mergeLayout(this.roots, this.saved)
    this.extras = merged.extras
    this.layoutVersion++
    this.emit("tree")
  }

  // ===== 树操作（调纯函数 + 持久化 + emit）=====

  reparent(nodeId: string, newParentId: string, siblingAt?: string): boolean {
    const res = reparent(this.roots, nodeId, newParentId, siblingAt)
    if (!res.ok) return false
    this.roots = res.tree
    this.treeVersion++
    this.scheduleSave()
    this.emit("tree")
    return true
  }

  remove(nodeId: string): void {
    const flat = flattenAll(this.roots)
    const node = flat.find((n) => n.id === nodeId)
    removeNode(this.roots, nodeId)
    // 同步 saved：被移除节点及其整棵子树都去掉，避免下次加载变成「已消失节点」
    if (node) {
      const gone = new Set([nodeId, ...flattenAll(node.children).map((n) => n.id)])
      this.saved = this.saved.filter((s) => !gone.has(s.id))
    }
    this.treeVersion++
    this.scheduleSave()
    this.emit("tree")
  }

  addChild(
    parentId: string | "root",
    kind: "paragraph" | "heading",
    label: string,
    marker?: ScriptMarkerType,
  ): OutlineNode | null {
    const node = addChildNode(this.roots, parentId, kind, label, marker)
    if (!node) return null
    // 节点已经在 roots 树里，serializeLayout 会把它写成 custom 条目；
    // 再 push 到 extras / saved 会在 .lens.json 里留下重复项。
    this.treeVersion++
    this.scheduleSave()
    this.emit("tree")
    return node
  }

  // ===== 布局操作 =====

  setCollapsed(nodeId: string, collapsed: boolean): void {
    const flat = flattenAll(this.roots)
    const node = flat.find((n) => n.id === nodeId) ?? this.extras.find((n) => n.id === nodeId)
    if (!node) return
    node.collapsed = collapsed
    this.patchSaved(nodeId, { collapsed })
    this.layoutVersion++
    this.scheduleSave()
    this.emit("layout")
  }

  setPosition(nodeId: string, x: number, y: number): void {
    const flat = flattenAll(this.roots)
    const node = flat.find((n) => n.id === nodeId) ?? this.extras.find((n) => n.id === nodeId)
    if (!node) return
    node.x = x
    node.y = y
    this.patchSaved(nodeId, { x, y })
    this.layoutVersion++
    this.scheduleSave()
    this.emit("layout")
  }

  /** 合并式更新 saved：折叠与坐标互不覆盖，也保留 custom / meta 等字段。 */
  private patchSaved(nodeId: string, patch: Partial<SavedNode>): void {
    const prev = this.saved.find((s) => s.id === nodeId)
    this.saved = this.saved.filter((s) => s.id !== nodeId)
    this.saved.push({ ...prev, ...patch, id: nodeId })
  }

  // ===== 持久化 =====

  private scheduleSave(): void {
    this.dirty = true
    if (this.saveTimer) window.clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => this.persist(), 300)
  }

  async persist(): Promise<void> {
    if (!this.file || !this.dirty) return
    const path = this.sidecarPath()!
    try {
      const existing = this.app.vault.getAbstractFileByPath(path)
      // .lens.json 同时保存锚点引用（refs）。这里必须读旧内容再合并，
      // 否则一次折叠就会把 refs 整块抹掉。
      let data: Record<string, unknown> = {}
      if (existing instanceof TFile) {
        try {
          const raw = JSON.parse(await this.app.vault.read(existing))
          if (raw && typeof raw === "object" && !Array.isArray(raw)) {
            data = raw as Record<string, unknown>
          }
        } catch {
          // 旧文件不是合法 JSON：按空对象重建，至少不阻断本次保存
        }
      }
      data.version = SIDEBAR_VERSION
      data[SIDEBAR_KEY] = serializeLayout(this.roots, this.extras)
      const content = JSON.stringify(data, null, 2)
      if (existing instanceof TFile) {
        await this.app.vault.modify(existing, content)
      } else {
        await this.app.vault.adapter.write(path, content)
      }
      this.dirty = false
    } catch (e) {
      console.warn("[OutlineStore] persist failed", e)
    }
  }
}

/** 供 UI 层：把 TFile 的 Markdown 路径转成 .lens.json 路径字符串（vault 相对） */
export function sidecarPathOf(file: TFile): string {
  const parent = file.parent?.path
  if (!parent || parent === "/") return `${file.basename}.lens.json`
  return `${parent}/${file.basename}.lens.json`
}
