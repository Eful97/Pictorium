import { act, fireEvent, screen } from "@testing-library/react"
import { createElement } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { GenrePage } from "@/components/settings/GenrePage"
import { KeywordChips } from "@/components/SeasonalKeywordsSection"
import type { PaintedPart } from "@/components/settings/usePaintedPlacement"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"

let ctx: PosterEditorCtx

function mount(painted: PaintedPart, setup: () => void) {
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  renderWithCtx(createElement("div", null, createElement(Probe), createElement(GenrePage, { shape: "portrait", onOpenLayout: () => {}, painted })))
  act(setup)
}
const sizeSlider = () => screen.getAllByRole("slider")[0] as HTMLInputElement

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) })))
})

describe("placement of the part shown on the stage", () => {
  it("a title outside the rankings with a place of its own: the slider moves that one", () => {
    mount({ layout: "fallback", frame: null }, () => {
      ctx.setDefaultGenreBadgeScale(100)
      ctx.setDefaultFallbackGeometry("g:80,10,20")
    })
    expect(sizeSlider().value).toBe("80")
    fireEvent.change(sizeSlider(), { target: { value: "120" } })
    expect(ctx.defaultFallbackGeometry).toBe("g:120,10,20")
    expect(ctx.defaultGenreBadgeScale).toBe(100)
  })

  it("a title in a ranking: the slider moves the common place", () => {
    mount({ layout: "ranked", frame: null }, () => {
      ctx.setDefaultGenreBadgeScale(100)
      ctx.setDefaultFallbackGeometry("g:80,10,20")
    })
    expect(sizeSlider().value).toBe("100")
    fireEvent.change(sizeSlider(), { target: { value: "120" } })
    expect(ctx.defaultGenreBadgeScale).toBe(120)
    expect(ctx.defaultFallbackGeometry).toBe("g:80,10,20")
  })

  it("a saved frame shows its reset in place of the controls", () => {
    mount({ layout: "ranked", frame: "standard" }, () => ctx.setDefaultFrame("genre", "100,800,800,100", "poster", "standard"))
    expect(screen.queryAllByRole("slider")).toHaveLength(0)
    fireEvent.click(screen.getByTestId("placement-frame-reset"))
    expect(ctx.defaultGenreFrame).toBeNull()
  })
})

describe("seasonal words", () => {
  it("the Enter that confirms a composition adds nothing", () => {
    const onCommit = vi.fn()
    renderWithCtx(createElement(KeywordChips, { id: "w", label: "Words", value: [], onCommit }))
    const input = screen.getByRole("textbox")
    fireEvent.change(input, { target: { value: "はろうぃん" } })
    fireEvent.keyDown(input, { key: "Enter", isComposing: true })
    expect(onCommit).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: "Enter" })
    expect(onCommit).toHaveBeenCalledTimes(1)
  })
})
