/**
 * Touching the poster of the title editor: the positions are asked only while
 * somebody is on it, a part opens its page, and dragging writes on the title.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import EditView from "@/components/EditView"
import { renderWithCtx } from "@/__tests__/test-utils"
import { t } from "@/lib/i18n"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { separateBadgeScaleToUI } from "@/lib/badge-styles"
import type { SearchResult } from "@/lib/types"

vi.mock("@/lib/usePosterPreview", () => ({
  usePosterPreview: () => ({ imageError: false, setImageError: () => {}, previewLoading: false, loadProgress: 100, imgSrc: "data:image/png;base64,", retry: () => {} }),
}))

const movie: SearchResult = { id: 550, media_type: "movie", title: "Fight Club", name: "", poster_path: "/fc.jpg", release_date: "1999-10-15" }
const previewPoster = { file_path: "/clean.jpg", iso_639_1: null, vote_average: 0, width: 1000, height: 1500 }
const URL_ = "http://localhost:3000/api/poster/movie/550?rv=9"
const RECT = { x: 0, y: 0, width: 250, height: 375, top: 0, left: 0, right: 250, bottom: 375, toJSON: () => ({}) } as DOMRect
const FAMILIES = {
  rank: { top: 20, left: 190, w: 120, h: 40 },
  extra: { top: 90, left: 190, w: 120, h: 40 },
  genre: { top: 600, left: 100, w: 200, h: 30 },
  separate: { top: 200, left: 20, w: 60, h: 200 },
  quality: { top: 200, left: 420, w: 60, h: 100 },
  network: { top: 380, left: 220, w: 60, h: 40 },
  logo: { top: 450, left: 100, w: 300, h: 80 },
}

/** Geometry requests; `hold` keeps the answer back until it is called. */
function geometry(badges: Record<string, unknown> = {}, hold?: Promise<unknown>) {
  const asked: string[] = []
  vi.stubGlobal("fetch", vi.fn(async (input: unknown) => {
    const url = String(input)
    const isGeometry = url.includes("netgeo=1")
    if (isGeometry) asked.push(url)
    if (isGeometry) await hold
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => (isGeometry ? { network: null, badges: { canvasW: 500, canvasH: 750, kind: "rank", layout: "ranked", families: FAMILIES, fixedX: {}, ...badges } } : {}),
    }
  }))
  return asked
}

function open(previewUrl = URL_) {
  const ref = {} as { ed: PosterEditorCtx }
  function Probe() { ref.ed = usePosterEditor(); return null }
  renderWithCtx(<><EditView /><Probe /></>, { selected: movie, previewPoster, previewUrl, trendRank: 2 })
  return ref
}

const poster = () => screen.getByTestId("editor-touch")
const point = () => fireEvent.pointerEnter(poster(), { pointerType: "mouse" })
const tool = (id: string) => screen.getByTestId(`editor-tool-${id}`)
const heading = () => screen.getByRole("heading", { level: 2 })
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })

async function part(family: string) {
  const handle = await screen.findByTestId(`badge-drag-handle-${family}`)
  vi.spyOn(screen.getByTestId("editor-parts"), "getBoundingClientRect").mockReturnValue(RECT)
  return handle
}
/** Moving is for arranging: the touch poster only opens pages. */
const arrange = async () => { if (screen.getByTestId("editor-arrange").getAttribute("aria-pressed") !== "true") await userEvent.click(screen.getByTestId("editor-arrange")) }
/** Alt: no magnet, the move is exactly the pointer's. */
async function drag(el: HTMLElement, dx: number, dy: number) {
  fireEvent.pointerDown(el, { button: 0, clientX: 100, clientY: 100, pointerId: 1, altKey: true })
  fireEvent.pointerMove(el, { clientX: 100 + dx, clientY: 100 + dy, pointerId: 1, altKey: true })
  fireEvent.pointerUp(el, { clientX: 100 + dx, clientY: 100 + dy, pointerId: 1, altKey: true })
  await settle()
}
/** Drags the bottom-right corner; jsdom needs the drawn box to be told. */
async function pull(family: string, dx: number, dy: number) {
  vi.spyOn(screen.getByTestId(`badge-drag-handle-${family}`), "getBoundingClientRect")
    .mockReturnValue({ ...RECT, left: 50, top: 300, width: 100, height: 20 })
  const corner = screen.getByTestId(`badge-resize-handle-${family}-se`)
  fireEvent.pointerDown(corner, { button: 0, clientX: 150, clientY: 320, pointerId: 2 })
  fireEvent.pointerMove(corner, { clientX: 150 + dx, clientY: 320 + dy, pointerId: 2 })
  fireEvent.pointerUp(corner, { clientX: 150 + dx, clientY: 320 + dy, pointerId: 2 })
  await settle()
}

describe("touching the poster of the title editor", () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  beforeEach(() => { localStorage.clear() })
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it("asks for the positions only when somebody is on the poster, once per poster", async () => {
    const asked = geometry()
    open()
    await settle()
    expect(asked).toHaveLength(0)
    fireEvent.pointerEnter(poster(), { pointerType: "touch" })
    await settle()
    expect(asked).toHaveLength(0)
    point()
    await part("genre")
    fireEvent.pointerLeave(poster())
    point()
    await settle()
    expect(asked).toHaveLength(1)
  })

  it("asks for them when the page of a part is open", async () => {
    const asked = geometry()
    open()
    await userEvent.click(tool("badges"))
    await settle()
    expect(asked).toHaveLength(0)
    await userEvent.click(screen.getByTestId("editor-badge-genre"))
    await waitFor(() => expect(asked).toHaveLength(1))
  })

  it("every part opens its page, the picture opens the image", async () => {
    geometry()
    open()
    point()
    for (const [family, title] of [
      ["rank", "ui.rankFamily"], ["extra", "ui.settingsPartLabels"], ["genre", "ui.settingsPartGenre"], ["separate", "ui.settingsPartRatings"],
      ["quality", "ui.settingsPartQuality"], ["network", "ui.settingsPartNetwork"], ["logo", "ui.settingsPartTitle"],
    ]) {
      fireEvent.click(await part(family))
      expect(heading()).toHaveTextContent(t(title))
    }
    expect(tool("title")).toHaveAttribute("aria-current", "page")
    fireEvent.click(screen.getByTestId("badge-drag-backdrop"))
    expect(tool("image")).toHaveAttribute("aria-current", "page")
  })

  it("a layout with no parts opens the layouts", async () => {
    geometry({ locked: true, families: {} })
    open()
    await userEvent.click(tool("image"))
    point()
    fireEvent.click(await screen.findByTestId("badge-drag-backdrop"))
    expect(tool("layout")).toHaveAttribute("aria-current", "page")
  })

  it("dragging and resizing write on the title, one shape at a time", async () => {
    geometry()
    const ref = open()
    await arrange()
    await settle()
    const before = [ref.ed.defaultGenreBadgeOffsetX, ref.ed.defaultGenreBadgeOffsetY, ref.ed.defaultGenreBadgeScale]
    await drag(await part("genre"), 30, -40)
    const portrait = [ref.ed.genreBadgeOffsetX, ref.ed.genreBadgeOffsetY]
    expect(portrait).toEqual([60, -80])
    await pull("genre", 30, 10)
    expect(ref.ed.genreBadgeScale).toBeGreaterThan(100)
    expect([ref.ed.defaultGenreBadgeOffsetX, ref.ed.defaultGenreBadgeOffsetY, ref.ed.defaultGenreBadgeScale]).toEqual(before)
    const scale = ref.ed.genreBadgeScale

    await userEvent.click(screen.getByRole("button", { name: t("ui.posterShapeLandscape") }))
    await arrange()
    await drag(await part("genre"), 20, -20)
    expect(ref.ed.genreBadgeOffsetY).toBe(-40)
    await userEvent.click(screen.getByRole("button", { name: t("ui.posterShapePortrait") }))
    expect([ref.ed.genreBadgeOffsetX, ref.ed.genreBadgeOffsetY, ref.ed.genreBadgeScale]).toEqual([...portrait, scale])
    await arrange()
    await drag(await part("genre"), 0, -10)
    await userEvent.click(screen.getByRole("button", { name: t("ui.posterShapeLandscape") }))
    expect(ref.ed.genreBadgeOffsetY).toBe(-40)
  })

  it("the size of the separate ratings on the page follows the resize on the poster", async () => {
    geometry()
    const ref = open()
    await userEvent.click(tool("badges"))
    await userEvent.click(screen.getByTestId("editor-badge-ratings"))
    act(() => { ref.ed.setBadgeRating(true); ref.ed.setSeparateRatings(true); ref.ed.setSeparateRatingsStyle("column") })
    await arrange()
    await drag(await part("separate"), 0, 0)
    const before = ref.ed.separateBadgeScale
    await pull("separate", -20, -6)
    expect(ref.ed.separateBadgeScale).toBeLessThan(before)
    expect(within(screen.getByTestId("editor-badge-placement")).getByRole("textbox", { name: t("ui.scale") }))
      .toHaveValue(String(separateBadgeScaleToUI(ref.ed.separateBadgeScale)))
  })

  it("a part held by a frame only opens its page", async () => {
    geometry({ framed: { network: false, quality: false, logo: true } })
    const ref = open()
    point()
    const logo = await part("logo")
    const before = [ref.ed.logoOffsetX, ref.ed.logoOffsetY]
    await drag(logo, 40, 40)
    fireEvent.click(logo)
    expect(tool("title")).toHaveAttribute("aria-current", "page")
    fireEvent.keyDown(logo, { key: "ArrowUp" })
    fireEvent.doubleClick(logo)
    expect([ref.ed.logoOffsetX, ref.ed.logoOffsetY]).toEqual(before)
    expect(screen.queryByTestId("badge-frame-logo")).toBeNull()
    expect(screen.queryAllByTestId(/^badge-resize-handle-/)).toHaveLength(0)
  })

  it("a full-width bar moves only up and down", async () => {
    geometry({ fixedX: { separate: true } })
    const ref = open()
    await arrange()
    const before = ref.ed.separateBadgeOffsetX
    const y = ref.ed.separateBadgeOffsetY
    await drag(await part("separate"), 30, -40)
    expect(ref.ed.separateBadgeOffsetX).toBe(before)
    expect(ref.ed.separateBadgeOffsetY).not.toBe(y)
  })

  it("arranges on the poster itself: groups or single badges, frames and grid, with no window", async () => {
    geometry({ items: [{ key: "quality:4k", box: { top: 200, left: 420, w: 60, h: 30 } }] })
    const ref = open()
    const arrange = screen.getByTestId("editor-arrange")
    await userEvent.click(arrange)
    expect(arrange).toHaveAttribute("aria-pressed", "true")
    const bar = within(screen.getByTestId("editor-arrange-bar"))
    await part("genre")
    // A touch selects, it does not leave for a page.
    fireEvent.click(screen.getByTestId("badge-drag-handle-genre"))
    expect(tool("layout")).toHaveAttribute("aria-current", "page")
    await drag(await part("genre"), 30, -40)
    expect([ref.ed.genreBadgeOffsetX, ref.ed.genreBadgeOffsetY]).toEqual([60, -80])
    expect(await bar.findByTestId("frame-mode-toggle")).toBeInTheDocument()
    await userEvent.click(bar.getByTestId("editor-arrange-grid"))
    expect(screen.getByTestId("badge-drag-grid-overlay")).toBeInTheDocument()
    await userEvent.click(bar.getByTestId("editor-arrange-item"))
    expect(screen.queryByTestId("badge-drag-handle-genre")).toBeNull()
    await userEvent.click(bar.getByTestId("editor-arrange-close"))
    expect(screen.queryByTestId("editor-arrange-bar")).toBeNull()
    expect(arrange).toHaveFocus()
    // Choosing a tool leaves it too.
    await userEvent.click(arrange)
    await userEvent.click(tool("image"))
    expect(screen.queryByTestId("editor-arrange-bar")).toBeNull()
  })

  it("arranging a fixed layout says why nothing moves", async () => {
    geometry({ locked: true, families: {} })
    open()
    await userEvent.click(screen.getByTestId("editor-arrange"))
    expect(await screen.findByText(t("ui.layoutLocked"))).toBeInTheDocument()
    expect(screen.queryByTestId("editor-arrange-item")).toBeNull()
  })

  it("a frozen network only opens its page", async () => {
    geometry({ fixedX: { network: true } })
    const ref = open()
    point()
    const network = await part("network")
    const before = [ref.ed.networkLogoOffsetX, ref.ed.networkLogoOffsetY]
    await drag(network, 40, 40)
    fireEvent.keyDown(network, { key: "ArrowUp" })
    expect([ref.ed.networkLogoOffsetX, ref.ed.networkLogoOffsetY]).toEqual(before)
    fireEvent.click(network)
    expect(heading()).toHaveTextContent(t("ui.settingsPartNetwork"))
  })

  it("a title painted with the fallback profile moves from there and keeps all of it", async () => {
    geometry({ kind: "extra", layout: "fallback" })
    const ref = open(`${URL_}&fbg=${encodeURIComponent("g:120,10,20")}`)
    await arrange()
    const genre = await part("genre")
    await settle()
    await drag(genre, 30, -40)
    expect([ref.ed.genreBadgeScale, ref.ed.genreBadgeOffsetX, ref.ed.genreBadgeOffsetY]).toEqual([120, 70, -60])
  })

  it("a tap that comes before the positions opens the touched part", async () => {
    let release!: () => void
    geometry({}, new Promise<void>((r) => { release = r }))
    open()
    document.elementFromPoint = () => screen.queryByTestId("badge-drag-handle-genre")
    try {
      fireEvent.click(within(poster()).getByRole("button", { name: t("ui.settingsTouchPoster") }), { detail: 1, clientX: 5, clientY: 6 })
      expect(screen.queryByTestId("editor-parts")).toBeNull()
      await act(async () => release())
      await waitFor(() => expect(heading()).toHaveTextContent(t("ui.settingsPartGenre")))
    } finally {
      delete (document as { elementFromPoint?: unknown }).elementFromPoint
    }
  })

  it("pointing leaves the focus where it is, the keyboard takes it to the way back", async () => {
    geometry()
    open()
    point()
    await userEvent.click(await part("genre"))
    expect(heading()).toHaveTextContent(t("ui.settingsPartGenre"))
    expect(document.querySelector(".ed-crumb")).not.toHaveFocus()
    const rank = await part("rank")
    act(() => rank.focus())
    await userEvent.keyboard("{Enter}")
    expect(heading()).toHaveTextContent(t("ui.rankFamily"))
    expect(document.querySelector(".ed-crumb")).toHaveFocus()
  })
})
