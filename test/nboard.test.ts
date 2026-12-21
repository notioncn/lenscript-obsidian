/**
 * 嵌套白板格式层测试：.nboard 信封、嵌套 boardRef 卡、.nestmind 树与级联删除。
 * 只覆盖纯函数；渲染、拖拽、保存时序在 Obsidian 内才能验证。
 */

import assert from "node:assert/strict"
import {
  NBOARD_SPEC,
  cardText,
  createBoardRefCard,
  createNBoard,
  createNoteCard,
  findCard,
  parseNBoard,
  removeCard,
  stringifyNBoard,
  touchNBoard,
} from "../src/core/format/nboard"
import {
  addMindChild,
  createNestMind,
  flattenMind,
  mindChildren,
  parseNestMind,
  removeMindNode,
  stringifyNestMind,
} from "../src/core/format/nestmind"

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

console.log("nboard")

test("新建画布 -> 加卡片 -> 序列化 -> 解析，结构与未知字段都不丢", () => {
  const board = createNBoard({ title: "分镜板" })
  const note = createNoteCard(board, "## 镜头 1", { x: 40, y: 60, title: "备注" })
  const nested = createBoardRefCard(board, "子画布.nboard", { x: 400, y: 60 })
  board.cards.push(note, nested)
  board.edges.push({
    id: "e1",
    from: { cardId: note.id, side: "right" },
    to: { cardId: nested.id, side: "left" },
    fromEnd: "none",
    toEnd: "arrow",
    style: "dashed",
    color: "3",
    label: "引出",
    routing: "curve",
  })
  board.groups.push({ id: "g1", cardIds: [note.id, nested.id], label: "第一组" })
  board.meta.extraField = { keep: true }
  ;(board as unknown as Record<string, unknown>).future = "x"

  const parsed = parseNBoard(stringifyNBoard(board))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  const value = parsed.value
  assert.equal(value.cards.length, 2)
  assert.equal(findCard(value, nested.id)!.type, "boardRef")
  assert.equal(cardText(findCard(value, nested.id)!, "path"), "子画布.nboard")
  assert.equal(value.edges[0]!.toEnd, "arrow")
  assert.equal(value.edges[0]!.routing, "curve")
  assert.equal(value.edges[0]!.label, "引出")
  assert.deepEqual(value.groups[0]!.cardIds, [note.id, nested.id])
  assert.deepEqual(value.meta.extraField, { keep: true })
  assert.equal((value as unknown as Record<string, unknown>).future, "x")
})

test("非 nboard 文件 / 坏 JSON / 缺 cards 都会返回错误而不是抛异常", () => {
  assert.equal(parseNBoard("{").ok, false)
  assert.equal(parseNBoard(JSON.stringify({ spec: "other/1", cards: [] })).ok, false)
  assert.equal(parseNBoard(JSON.stringify({ spec: NBOARD_SPEC })).ok, false)
  assert.equal(parseNBoard("[]").ok, false)
})

test("删除卡片会清掉相关连线与分组引用", () => {
  const board = createNBoard()
  const a = createNoteCard(board, "a")
  const b = createNoteCard(board, "b")
  board.cards.push(a, b)
  board.edges.push({
    id: "e1",
    from: { cardId: a.id, side: null },
    to: { cardId: b.id, side: null },
  })
  board.groups.push({ id: "g1", cardIds: [a.id, b.id], label: "组" })
  removeCard(board, a.id)
  assert.equal(findCard(board, a.id), undefined)
  assert.equal(board.edges.length, 0)
  assert.deepEqual(board.groups[0]!.cardIds, [b.id])
})

test("touch 递增 revision 并刷新 updatedAt", () => {
  const board = createNBoard()
  const before = board.meta.updatedAt
  board.revision = 4
  touchNBoard(board)
  assert.equal(board.revision, 5)
  assert.ok(board.meta.updatedAt >= before)
})

console.log("nestmind")

test("新建脑图 -> 加子节点：parent / order / 折叠可见性正确", () => {
  const mind = createNestMind("脑图", "根")
  const first = addMindChild(mind, mind.rootId, "一")
  const second = addMindChild(mind, mind.rootId, "二")
  const leaf = addMindChild(mind, first.id, "一.1")
  assert.deepEqual(
    mindChildren(mind, mind.rootId).map((n) => n.text),
    ["一", "二"],
  )
  assert.equal(leaf.parentId, first.id)
  assert.deepEqual(flattenMind(mind).map((n) => n.text), ["根", "一", "一.1", "二"])
  first.collapsed = true
  assert.deepEqual(flattenMind(mind, false).map((n) => n.text), ["根", "一", "二"])
  assert.ok(second.order > first.order)
})

test("删除节点级联删除后代和相关关联线", () => {
  const mind = createNestMind()
  const a = addMindChild(mind, mind.rootId, "A")
  const b = addMindChild(mind, a.id, "B")
  const c = addMindChild(mind, mind.rootId, "C")
  mind.links = [
    { id: "l1", from: a.id, to: c.id },
    { id: "l2", from: c.id, to: b.id },
  ]
  removeMindNode(mind, a.id)
  assert.equal(mind.nodes.some((n) => n.id === a.id || n.id === b.id), false)
  assert.deepEqual(mind.links.map((l) => l.id), [])
  // 根节点不可删
  removeMindNode(mind, mind.rootId)
  assert.ok(mind.nodes.some((n) => n.id === mind.rootId))
})

test(".nestmind 序列化往返 + rootId 兜底 + 空 id 节点过滤", () => {
  const mind = createNestMind("往返", "根")
  addMindChild(mind, mind.rootId, "子")
  const text = stringifyNestMind(mind)
  const parsed = parseNestMind(text)
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.value.rootId, mind.rootId)
  assert.equal(parsed.value.nodes.length, mind.nodes.length)

  const broken = parseNestMind(
    JSON.stringify({
      spec: "nestmind/1",
      nodes: [
        { id: "", text: "空" },
        { id: "a", text: "A", parentId: null },
        { id: "b", text: "B", parentId: "a" },
      ],
    }),
  )
  assert.equal(broken.ok, true)
  if (!broken.ok) return
  assert.equal(broken.value.nodes.length, 2)
  assert.equal(broken.value.rootId, "a")
})

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
