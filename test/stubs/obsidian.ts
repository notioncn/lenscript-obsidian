/**
 * 测试用 obsidian 桩：只提供被测试模块在 Node 下真正会碰到的名字。
 * 不是对 Obsidian API 的模拟，只为让纯逻辑/内核单测能跑。
 */

export class TFile {
  path: string
  basename: string
  extension: string
  parent: { path: string } | null = null

  constructor(path: string) {
    this.path = path
    const name = path.split("/").pop() ?? path
    const dot = name.lastIndexOf(".")
    this.basename = dot > 0 ? name.slice(0, dot) : name
    this.extension = dot > 0 ? name.slice(dot + 1) : ""
  }
}

export function renderMath(source: string, _display: boolean): HTMLElement {
  const el = document.createElement("span")
  el.className = "math"
  el.textContent = source
  return el
}

export function finishRenderMath(): Promise<void> {
  return Promise.resolve()
}

export const Platform = { isMobile: false }
