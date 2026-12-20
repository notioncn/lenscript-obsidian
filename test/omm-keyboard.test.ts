/**
 * 导图键盘链路（纯逻辑）：增删节点、折叠、方向键、重排、reconcile。
 *
 * 视图层只负责收文字与按键；这些用例覆盖的是「按键 → EditPlan → 新 Markdown
 * → 重新解析」这条最容易出错的链路，不需要 DOM。
 */

import assert from "node:assert/strict"
import { parse } from "../src/omm/core/parser"
import { applyPlan } from "../src/omm/core/editplan"
import {
  insertChild,
  insertSibling,
  moveSubtree,
  navigate,
  planEdit,
  removeSubtree,
  resolveAt,
  selectionAfterRemoval,
} from "../src/omm/core/tree"
import { reconcile } from "../src/omm/core/reconcile"
import { visibleNodes } from "../src/omm/layout"
import type { MindNode, MindTree, ParseOptions } from "../src/omm/core/types"

let passed = 0
let failed = 0

function test(name: string, fn: () => void): void {
  try {
    fn()
    passed++
    console.log(`  ok  ${name}`)
  } catch (e) {
    failed++
    console.error(`FAIL  ${name}`)
    console.error(e instanceof Error ? e.message : e)
  }
}

const OPTS: ParseOptions = {
  strictLineBreak: false,
  listNodes: true,
  orderedListNodes: false,
  deepListMarker: "-",
}

function find(node: MindNode, text: string): MindNode {
  if (node.text.includes(text)) return node
  for (const child of node.children) {
    try {
      return find(child, text)
    } catch {
      // 继续找下一支
    }
  }
  throw new Error(`找不到节点：${text}`)
}

function textOf(tree: MindTree): string {
  return tree.lines.join("\n")
}

function shape(tree: MindTree): string[] {
  const walk = (nodes: MindNode[], depth: number): string[] =>
    nodes.flatMap((n) => [
      `${".".repeat(depth)}${n.text}`,
      ...walk(n.children, depth + 1),
    ])
  return walk(tree.root.children, 0)
}

console.log("mindmap keyboard core")

test("Enter 新增兄弟：提交后按结构位置重新定位到新节点", () => {
  const src = ["# A", "", "## B", "", "## C"].join("\n")
  const tree = parse(src, OPTS)
  const b = find(tree.root, "B")
  const outcome = planEdit(tree, { type: "sibling", refId: b.id }, "B2", OPTS)
  const out = applyPlan(tree.lines, outcome.plan).join("\n")
  assert.match(out, /## B\n## B2/)
  const next = parse(out, OPTS)
  const created = resolveAt(next, outcome.parentId, outcome.index)
  assert.equal(created?.text, "B2")
})

test("Tab 新增子节点：默认沿用最后一个子节点的 kind", () => {
  const src = ["# A", "", "## B", "", "- 项一", "- 项二"].join("\n")
  const tree = parse(src, OPTS)
  const b = find(tree.root, "B")
  const plan = insertChild(tree, b.id, "项三", "last", OPTS)
  const out = applyPlan(tree.lines, plan).join("\n")
  const next = parse(out, OPTS)
  assert.deepEqual(shape(next), ["A", ".B", "..项一", "..项二", "..项三"])
})

test("列表项之间插入兄弟保持列表 kind", () => {
  const src = ["# A", "", "- 项一", "- 项二"].join("\n")
  const tree = parse(src, OPTS)
  const first = find(tree.root, "项一")
  const plan = insertSibling(tree, first.id, "项一B", "after", OPTS)
  const out = applyPlan(tree.lines, plan).join("\n")
  assert.match(out, /- 项一\n- 项一B\n- 项二/)
})

test("方向键：↓ 跨支、← 折叠、→ 展开", () => {
  const tree = parse(["# A", "", "## B", "", "### C", "", "# D"].join("\n"), OPTS)
  const c = find(tree.root, "C")
  const down = navigate(tree, c.id, "down")
  assert.equal(down?.type, "select")
  assert.equal(down?.type === "select" ? tree.byId.get(down.id)?.text : "", "D")

  const a = find(tree.root, "A")
  assert.equal(navigate(tree, a.id, "left")?.type, "collapse")
  a.collapsed = true
  assert.equal(navigate(tree, a.id, "right")?.type, "expand")
})

test("折叠后后代不可见", () => {
  const tree = parse(["# A", "", "## B", "", "### C"].join("\n"), OPTS)
  const a = find(tree.root, "A")
  assert.deepEqual(visibleNodes(tree).map((n) => n.text), ["A", "B", "C"])
  a.collapsed = true
  assert.deepEqual(visibleNodes(tree).map((n) => n.text), ["A"])
})

test("删除子树：同时传父子 id 不会产生重叠 EditPlan", () => {
  const src = ["# A", "", "## B", "", "### C", "", "# D"].join("\n")
  const tree = parse(src, OPTS)
  const a = find(tree.root, "A")
  const b = find(tree.root, "B")
  const plan = removeSubtree(tree, [a.id, b.id])
  assert.equal(plan.length, 1)
  const out = applyPlan(tree.lines, plan).join("\n")
  const next = parse(out, OPTS)
  assert.deepEqual(shape(next), ["D"])
})

test("删除后的选中落点：前兄弟 → 父 → 后兄弟", () => {
  const tree = parse(["# A", "", "## B", "", "## C", "", "## D"].join("\n"), OPTS)
  const b = find(tree.root, "B")
  const c = find(tree.root, "C")
  assert.equal(tree.byId.get(selectionAfterRemoval(tree, c.id)!)?.text, "B")
  assert.equal(tree.byId.get(selectionAfterRemoval(tree, b.id)!)?.text, "A")
})

test("同父重排：把第一个子节点移到第二个之后", () => {
  const tree = parse(["# A", "", "## B", "", "## C", "", "## D"].join("\n"), OPTS)
  const a = find(tree.root, "A")
  const b = find(tree.root, "B")
  const plan = moveSubtree(tree, b.id, a.id, 1, OPTS)
  const out = applyPlan(tree.lines, plan).join("\n")
  const next = parse(out, OPTS)
  assert.deepEqual(shape(next), ["A", ".C", ".B", ".D"])
})

test("把子标题拖成自由根：depth / kind 变成一级标题", () => {
  const tree = parse(["# A", "", "## B", "", "### C", "", "# D"].join("\n"), OPTS)
  const b = find(tree.root, "B")
  const plan = moveSubtree(tree, b.id, null, 0, OPTS)
  const out = applyPlan(tree.lines, plan).join("\n")
  const next = parse(out, OPTS)
  assert.deepEqual(shape(next), ["B", ".C", "A", "D"])
})

test("reconcile：改名后节点 id 与折叠状态仍然跟得住", () => {
  const oldTree = parse(["# A", "", "## 分支B", "", "## C"].join("\n"), OPTS)
  const b = find(oldTree.root, "分支B")
  b.collapsed = true
  const oldId = b.id
  const renamed = ["# A", "", "## 分支B改名", "", "## C"].join("\n")
  const next = reconcile(oldTree, parse(renamed, OPTS))
  const renamedNode = find(next.root, "分支B改名")
  assert.equal(renamedNode.id, oldId)
  assert.equal(renamedNode.collapsed, true)
})

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
