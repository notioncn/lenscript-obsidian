/**
 * 本域回归测试：大纲回写、侧车文件、跨文件状态隔离。
 *
 * 这些用例对应 0.7.5 基线里实际复现的问题：
 *  1. 「大纲 · 把当前结构回写 Markdown」丢 frontmatter / 代码块 / 表格；
 *  2. 列表与引用前缀被抹掉；
 *  3. 每次回写都追加一段非法块 ID（^h:1:0），反复执行会不断累积；
 *  4. 标题拖到另一个标题下，level 不变，回写后重新解析结构又变回去；
 *  5. 大纲折叠一次就把 .lens.json 里的 refs 抹掉；
 *  6. 换文件时沿用上一篇的折叠状态。
 */

import assert from "node:assert/strict"
import { TFile } from "obsidian"
import {
  buildTree,
  flattenAll,
  reparent,
  serializeTree,
} from "../src/core/outline"
import { OutlineStore } from "../src/views/OutlineStore"

// OutlineStore 的去抖保存依赖 window.setTimeout；node 下补一个。
;(globalThis as unknown as { window: unknown }).window = {
  setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
  clearTimeout: (id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>),
}

let passed = 0
let failed = 0

function test(name: string, fn: () => void | Promise<void>): void {
  const run = async () => {
    try {
      await fn()
      passed++
      console.log(`  ok  ${name}`)
    } catch (e) {
      failed++
      console.error(`FAIL  ${name}`)
      console.error(e instanceof Error ? e.message : e)
    }
  }
  queue.push(run)
}

const queue: Array<() => Promise<void>> = []

const DOC = [
  "---",
  "title: 剧本",
  "---",
  "",
  "# 第一幕 ^h-1",
  "",
  "## 场景一 ^h-2",
  "",
  "#s 便利店",
  "",
  "```js",
  "console.log(1)",
  "```",
  "",
  "- 列表项一",
  "- 列表项二",
  "",
  "> 引用",
  "",
  "| a | b |",
  "| - | - |",
  "",
  "正文段落",
].join("\n")

console.log("outline serialize")

test("回写保留 frontmatter / 代码块 / 表格", () => {
  const out = serializeTree(buildTree(DOC), DOC)
  assert.match(out, /^---\ntitle: 剧本\n---/)
  assert.match(out, /```js\nconsole\.log\(1\)\n```/)
  assert.match(out, /\| a \| b \|/)
  assert.match(out, /\| - \| - \|/)
})

test("回写保留列表符号与引用前缀", () => {
  const out = serializeTree(buildTree(DOC), DOC)
  assert.match(out, /^- 列表项一/m)
  assert.match(out, /^- 列表项二/m)
  assert.match(out, /^> 引用/m)
})

test("回写是幂等的，不会累积非法块 ID", () => {
  const once = serializeTree(buildTree(DOC), DOC)
  const twice = serializeTree(buildTree(once), once)
  assert.equal(twice, once)
  const ids = [...once.matchAll(/\^(\S+)/g)].map((m) => m[1]!)
  assert.ok(ids.length > 0)
  for (const id of ids) {
    assert.match(id, /^[A-Za-z0-9-]+$/, `块 ID 非法：${id}`)
  }
  assert.equal(new Set(ids).size, ids.length, "块 ID 不应重复")
})

test("标题拖到另一个标题下：level 跟着平移，重新解析结构不变", () => {
  const md = ["# A", "", "## B", "", "### C", "", "# D", "", "## E"].join("\n")
  const roots = buildTree(md)
  const d = flattenAll(roots).find((n) => n.text === "D")!
  const a = flattenAll(roots).find((n) => n.text === "A")!
  const result = reparent(roots, d.id, a.id)
  assert.equal(result.ok, true)
  assert.equal(d.level, 2)

  const again = buildTree(serializeTree(roots, md))
  const shape = (nodes: ReturnType<typeof buildTree>, depth = 0): string[] =>
    nodes.flatMap((n) => [
      `${".".repeat(depth)}${n.text}`,
      ...shape(n.children, depth + 1),
    ])
  assert.deepEqual(shape(again), ["A", ".B", "..C", ".D", "..E"])
})

test("标题不能挂到段落节点下（Markdown 无法表达）", () => {
  const md = ["# A", "", "正文", "", "## B"].join("\n")
  const roots = buildTree(md)
  const b = flattenAll(roots).find((n) => n.text === "B")!
  const paragraph = flattenAll(roots).find((n) => n.text === "正文")!
  const result = reparent(roots, b.id, paragraph.id)
  assert.equal(result.ok, false)
  assert.match(result.ok ? "" : result.reason, /标题/)
})

// ── OutlineStore（用最小 vault 桩）─────────────────────────────

interface FakeVault {
  read(file: TFile): Promise<string>
  modify(file: TFile, content: string): Promise<void>
  getAbstractFileByPath(path: string): TFile | null
  adapter: { write(path: string, content: string): Promise<void> }
}

function makeVault(files: Map<string, string>): FakeVault {
  const objects = new Map<string, TFile>()
  const ensure = (path: string): TFile => {
    let file = objects.get(path)
    if (!file) {
      file = new TFile(path)
      const segments = path.split("/")
      file.parent = { path: segments.slice(0, -1).join("/") } as TFile["parent"]
      objects.set(path, file)
    }
    return file
  }
  return {
    async read(file) {
      return files.get(file.path) ?? ""
    },
    async modify(file, content) {
      files.set(file.path, content)
    },
    getAbstractFileByPath(path) {
      return files.has(path) ? ensure(path) : null
    },
    adapter: {
      async write(path, content) {
        files.set(path, content)
      },
    },
  }
}

const A_MD = ["# 甲", "", "#s 场景A", ""].join("\n")
const B_MD = ["# 甲", "", "#s 场景B", ""].join("\n")

console.log("outline store")

test("折叠一次不会抹掉 .lens.json 里的 refs", async () => {
  const files = new Map<string, string>()
  files.set("A.md", A_MD)
  files.set(
    "A.lens.json",
    JSON.stringify({ version: 1, refs: [{ file: "A.md", blockId: "x1" }] }),
  )
  const store = new OutlineStore({ vault: makeVault(files) } as never)
  await store.load(new TFile("A.md"))
  const id = store.state.roots[0]!.id
  store.setCollapsed(id, true)
  await store.persist()

  const saved = JSON.parse(files.get("A.lens.json")!)
  assert.deepEqual(saved.refs, [{ file: "A.md", blockId: "x1" }])
  assert.ok(Array.isArray(saved._lens_outline))
})

test("换文件不会继承上一篇的折叠状态", async () => {
  const files = new Map<string, string>()
  files.set("A.md", A_MD)
  files.set("B.md", B_MD)
  const store = new OutlineStore({ vault: makeVault(files) } as never)
  const a = new TFile("A.md")
  await store.load(a)
  store.setCollapsed(store.state.roots[0]!.id, true)
  assert.equal(store.state.roots[0]!.collapsed, true)

  const b = new TFile("B.md")
  await store.load(b)
  assert.equal(store.state.roots[0]!.collapsed, false)
  assert.deepEqual(store.state.saved, [])
})

test("折叠与坐标写进同一条 saved，不互相覆盖", async () => {
  const files = new Map<string, string>()
  files.set("A.md", A_MD)
  const store = new OutlineStore({ vault: makeVault(files) } as never)
  await store.load(new TFile("A.md"))
  const id = store.state.roots[0]!.id
  store.setPosition(id, 10, 20)
  store.setCollapsed(id, true)
  const entry = store.state.saved.find((s) => s.id === id)!
  assert.deepEqual(entry, { id, x: 10, y: 20, collapsed: true })
})

test("删除节点会同时清掉整棵子树的 saved 记录", async () => {
  const files = new Map<string, string>()
  files.set("A.md", A_MD)
  const store = new OutlineStore({ vault: makeVault(files) } as never)
  await store.load(new TFile("A.md"))
  const root = store.state.roots[0]!
  const child = root.children[0]!
  store.setCollapsed(child.id, true)
  assert.ok(store.state.saved.some((s) => s.id === child.id))
  store.remove(root.id)
  assert.equal(store.state.saved.some((s) => s.id === child.id), false)
})

async function main(): Promise<void> {
  for (const run of queue) await run()
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed > 0) process.exit(1)
}

void main()
