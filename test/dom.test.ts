/**
 * DOM 侧回归测试：阅读视图的剧本标记渲染、行内 Markdown 渲染与可访问性。
 *
 * 用 jsdom 造最小文档；不模拟 Obsidian 宿主，因此只覆盖纯 DOM 输出，
 * 不覆盖 CodeMirror 装饰器、主题样式和真实阅读视图的排版。
 */

import assert from "node:assert/strict"
import { JSDOM } from "jsdom"

const dom = new JSDOM("<!doctype html><html><body></body></html>")
const { window } = dom

;(globalThis as unknown as Record<string, unknown>).window = window
;(globalThis as unknown as Record<string, unknown>).document = window.document
;(globalThis as unknown as Record<string, unknown>).Node = window.Node
;(globalThis as unknown as Record<string, unknown>).HTMLElement = window.HTMLElement

/** Obsidian 给 HTMLElement 加了一组构造辅助方法，jsdom 没有，这里补最小实现。 */
function installDomHelpers(proto: HTMLElement): void {
  const p = proto as unknown as Record<string, unknown>
  p.empty = function (this: HTMLElement) {
    this.textContent = ""
    return this
  }
  p.setText = function (this: HTMLElement, text: string) {
    this.textContent = text
    return this
  }
  p.appendText = function (this: HTMLElement, text: string) {
    this.appendChild(window.document.createTextNode(text))
    return this
  }
  p.addClass = function (this: HTMLElement, ...classes: string[]) {
    this.classList.add(...classes)
    return this
  }
  p.removeClass = function (this: HTMLElement, ...classes: string[]) {
    this.classList.remove(...classes)
    return this
  }
  p.createEl = function (this: HTMLElement, tag: string, info?: unknown) {
    const el = window.document.createElement(tag)
    if (typeof info === "string") el.className = info
    else if (info && typeof info === "object") {
      const options = info as { cls?: string; text?: string; attr?: Record<string, string> }
      if (options.cls) el.className = options.cls
      if (options.text) el.textContent = options.text
      for (const [key, value] of Object.entries(options.attr ?? {})) {
        el.setAttribute(key, value)
      }
    }
    this.appendChild(el)
    return el
  }
  p.createDiv = function (this: HTMLElement, info?: unknown) {
    return (this as unknown as { createEl: (tag: string, info?: unknown) => HTMLElement }).createEl(
      "div",
      info,
    )
  }
  p.createSpan = function (this: HTMLElement, info?: unknown) {
    return (this as unknown as { createEl: (tag: string, info?: unknown) => HTMLElement }).createEl(
      "span",
      info,
    )
  }
}
installDomHelpers(window.HTMLElement.prototype)

import { scriptPostProcessor } from "../src/editor/scriptPostProcess"
import { NodeRenderer } from "../src/omm/view/NodeRenderer"
import { setTagConfig, getTags } from "../src/editor/tagRuntime"
import { DEFAULT_TAG_SETTINGS, resolveTags } from "../src/core/tags"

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

function renderReadingView(html: string): HTMLElement {
  const host = window.document.createElement("div")
  host.innerHTML = html
  scriptPostProcessor(host)
  return host
}

console.log("reading view")

test("普通文本段首 #s 渲染成「场景」徽章并给整行着色", () => {
  const host = renderReadingView("<p>#s 便利店</p>")
  const p = host.querySelector("p")!
  assert.equal(p.querySelector(".ls-marker")!.textContent, "场景")
  assert.ok(p.classList.contains("ls-block-s"))
  assert.equal(p.textContent, "场景便利店")
})

test("Obsidian 把 #s 渲染成独立标签链接时同样替换", () => {
  const host = renderReadingView('<p><a class="tag" href="#s">#s</a> 便利店</p>')
  const p = host.querySelector("p")!
  assert.equal(p.querySelector(".ls-marker")!.textContent, "场景")
  assert.equal(p.textContent, "场景便利店")
  assert.equal(p.querySelector("a"), null)
})

test("#dear 不是标签，原样保留", () => {
  const host = renderReadingView("<p>#dear 不是标签</p>")
  assert.equal(host.querySelector(".ls-marker"), null)
  assert.equal(host.textContent, "#dear 不是标签")
})

test("非行首的 #s 不替换", () => {
  const host = renderReadingView("<p>前面 #s 不是行首</p>")
  assert.equal(host.querySelector(".ls-marker"), null)
})

test("标题与列表项里的 marker 也能替换", () => {
  const heading = renderReadingView("<h2>#e 例子</h2>")
  assert.equal(heading.querySelector(".ls-marker")!.textContent, "例子")
  assert.ok(heading.querySelector("h2")!.classList.contains("ls-block-e"))

  const list = renderReadingView("<ul><li>#a 动作</li></ul>")
  assert.equal(list.querySelector(".ls-marker")!.textContent, "动作")
})

test("自定义标签与开关生效", () => {
  setTagConfig({
    ...DEFAULT_TAG_SETTINGS,
    custom: [{ marker: "#o", label: "观点", color: "#123456", enabled: true }],
  })
  const host = renderReadingView("<p>#o 我的观点</p>")
  assert.equal(host.querySelector(".ls-marker")!.textContent, "观点")

  setTagConfig({ ...DEFAULT_TAG_SETTINGS, scriptEnabled: false })
  const off = renderReadingView("<p>#s 便利店</p>")
  assert.equal(off.querySelector(".ls-marker"), null)
  setTagConfig(DEFAULT_TAG_SETTINGS)
  assert.equal(getTags().some((t) => t.marker === "#s"), true)
})

console.log("inline markdown")

test("行内 Markdown 渲染成真实元素，且不会执行笔记里的 HTML", () => {
  const host = window.document.createElement("div")
  const html = NodeRenderer.renderInline(host, "**粗** *斜* ==高亮== `代码` <script>alert(1)</script>")
  assert.equal(html, false)
  assert.equal(host.querySelector("strong")!.textContent, "粗")
  assert.equal(host.querySelector("em")!.textContent, "斜")
  assert.equal(host.querySelector("mark")!.textContent, "高亮")
  assert.equal(host.querySelector("code")!.textContent, "代码")
  assert.equal(host.querySelector("script"), null)
  assert.match(host.textContent!, /<script>alert\(1\)<\/script>/)
})

test("任务项复选框带 role / aria-checked / 可读名称", () => {
  const host = window.document.createElement("div")
  NodeRenderer.renderTitle(host, "[x] 交稿")
  const box = host.querySelector('[role="checkbox"]')!
  assert.equal(box.getAttribute("aria-checked"), "true")
  assert.equal(box.getAttribute("aria-label"), "交稿")
  assert.equal(host.textContent, "交稿")
})

console.log("tag matching sanity")

test("自定义标签按最长匹配，不会被更短标签截断", () => {
  const tags = resolveTags({
    ...DEFAULT_TAG_SETTINGS,
    custom: [
      { marker: "#ab", label: "AB", color: "#111111", enabled: true },
      { marker: "#abc", label: "ABC", color: "#222222", enabled: true },
    ],
  })
  assert.equal(tags[0]!.marker, "#abc")
})

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
