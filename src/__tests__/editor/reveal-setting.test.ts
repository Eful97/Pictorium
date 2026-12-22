// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { revealSetting } from "@/lib/reveal-setting"

describe("revealSetting", () => {
  const scrolled: Element[] = []
  beforeEach(() => {
    scrolled.length = 0
    // jsdom has no layout: "visible" = not inside a [hidden] subtree.
    vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
      return (this.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList
    })
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this) }
  })
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ""
  })
  const mount = (html: string) => {
    document.body.innerHTML = html
    return document.body
  }

  it("skips hidden twins and focuses the control of the matching row", () => {
    const root = mount(`
      <div hidden><span>Region</span><select id="twin"></select></div>
      <div><span>Other</span><button id="other"></button></div>
      <div><span id="label">Region<b>badge</b></span><select id="target"></select></div>`)
    expect(revealSetting(root, "Region")).toBe(true)
    expect(scrolled[0].id).toBe("label")
    expect(document.activeElement?.id).toBe("target")
  })

  it("falls back to a label with a suffix; false when nothing is visible", () => {
    const root = mount('<div><span id="q">Quality · Portrait</span><button id="b"></button></div>')
    expect(revealSetting(root, "Quality")).toBe(true)
    expect(document.activeElement?.id).toBe("b")
    expect(revealSetting(root, "Missing")).toBe(false)
  })
})
