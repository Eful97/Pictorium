/**
 * The drag layer on the small poster of the redesigned settings: touching a
 * part opens its page and the open page decides what is selected. Nothing moves
 * or resizes there: that is for the enlarged editor.
 */
import { createElement } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor } from "@testing-library/react"
import { PosterBadgeDragLayer, type PosterStage } from "@/components/settings/PosterBadgeDragLayer"
import { renderWithCtx } from "@/__tests__/test-utils"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

const URL_ = "http://localhost:3000/api/poster/movie/1?rv=9&scale=60"
const RECT = { x: 0, y: 0, width: 250, height: 375, top: 0, left: 0, right: 250, bottom: 375, toJSON: () => ({}) } as DOMRect
const FAMILIES = {
  genre: { top: 600, left: 150, w: 200, h: 30 },
  logo: { top: 450, left: 100, w: 300, h: 80 },
  rank: { top: 20, left: 190, w: 120, h: 40 },
  network: { top: 380, left: 220, w: 60, h: 40 },
}

function open(badges: Record<string, unknown> = {}, family: PosterStage["family"] = null, url = URL_, extra: Partial<PosterStage> = {}) {
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ network: null, badges: { canvasW: 500, canvasH: 750, kind: "rank", layout: "ranked", families: FAMILIES, fixedX: {}, ...badges } }),
  })))
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  const onPick = vi.fn()
  renderWithCtx(createElement("div", null,
    createElement(PosterBadgeDragLayer, { previewUrl: url, shape: "poster", enabled: true, modeSlot: null, stage: { family, onPick, ...extra } }),
    createElement(Probe),
  ))
  return { onPick, ctx: () => ctx as unknown as PosterEditorCtx }
}

const part = async (family: string) => {
  const handle = await screen.findByTestId(`badge-drag-handle-${family}`)
  vi.spyOn(screen.getByTestId("badge-drag-layer"), "getBoundingClientRect").mockReturnValue(RECT)
  return handle
}
const drag = (el: HTMLElement, dx: number, dy: number, extra: Record<string, unknown> = {}) => {
  fireEvent.pointerDown(el, { button: 0, clientX: 100, clientY: 100, pointerId: 1, ...extra })
  fireEvent.pointerMove(el, { clientX: 100 + dx, clientY: 100 + dy, pointerId: 1, ...extra })
  fireEvent.pointerUp(el, { clientX: 100 + dx, clientY: 100 + dy, pointerId: 1, ...extra })
}

describe("parts of the poster on the settings stage", () => {
  beforeEach(() => localStorage.clear())

  it("a touch opens the page and never moves, even with an unsteady finger", async () => {
    const { onPick, ctx } = open()
    const genre = await part("genre")
    const before = ctx().defaultGenreBadgeOffsetY
    drag(genre, 2, 3)
    fireEvent.click(genre)
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onPick).toHaveBeenCalledWith("genre")
    expect(ctx().defaultGenreBadgeOffsetY).toBe(before)
  })

  it("dragging never moves the part and there are no corners", async () => {
    const { ctx } = open({}, "logo")
    const logo = await part("logo")
    drag(logo, 6, -40)
    fireEvent.keyDown(logo, { key: "ArrowUp" })
    fireEvent.doubleClick(logo)
    expect(ctx().defaultLogoOffsetY).toBeNull()
    expect(logo.getAttribute("aria-pressed")).toBe("true")
    expect(screen.queryAllByTestId(/^badge-resize-handle-/)).toHaveLength(0)
    expect(screen.queryByTestId("badge-drag-rejoin-bar")).toBeNull()
  })

  it("keyboard: Tab does not change page, Enter opens it", async () => {
    const { onPick } = open()
    const logo = await part("logo")
    fireEvent.focus(logo)
    expect(onPick).not.toHaveBeenCalled()
    fireEvent.keyDown(logo, { key: "Enter" })
    expect(onPick).toHaveBeenCalledWith("logo")
  })

  it("the empty picture opens the image page", async () => {
    const { onPick } = open()
    await part("logo")
    fireEvent.click(screen.getByTestId("badge-drag-backdrop"))
    expect(onPick).toHaveBeenCalledWith("image")
  })

  it("Fresh and Card: the parts open their page but do not move", async () => {
    const { onPick, ctx } = open({ locked: true }, "logo")
    const logo = await part("logo")
    drag(logo, 40, 40)
    fireEvent.keyDown(logo, { key: "ArrowUp" })
    fireEvent.click(logo)
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(ctx().defaultLogoOffsetY).toBeNull()
    expect(screen.queryAllByTestId(/^badge-resize-handle-/)).toHaveLength(0)
  })

  it("a layout that reports no parts opens the layout page", async () => {
    const { onPick } = open({ locked: true, families: {} })
    fireEvent.click(await screen.findByTestId("badge-drag-backdrop"))
    expect(onPick).toHaveBeenCalledWith("layout")
  })

  it("the ranking ribbon can be touched on its side, not moved", async () => {
    const { onPick } = open({ families: { logo: FAMILIES.logo } }, "rank", `${URL_}&side=right`)
    const rank = await part("rank")
    expect(rank.style.left).toContain("79%")
    fireEvent.click(rank)
    expect(onPick).toHaveBeenCalledWith("rank")
    expect(screen.queryAllByTestId(/^badge-resize-handle-/)).toHaveLength(0)
  })

  it("a framed part keeps its own box, with no frame to move", async () => {
    localStorage.setItem("badgeDefaults", JSON.stringify({ logoFrame: "200,600,600,107" }))
    const onReady = vi.fn()
    const { onPick } = open({ framed: { network: false, quality: false, logo: true } }, "logo", URL_, { onReady })
    const logo = await part("logo")
    expect(screen.queryByTestId("badge-frame-logo")).toBeNull()
    fireEvent.click(logo)
    expect(onPick).toHaveBeenCalledWith("logo")
    expect(onReady).toHaveBeenCalledTimes(1)
  })
})
