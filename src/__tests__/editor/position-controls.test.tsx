import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, within } from "@testing-library/react"
import EditView from "@/components/EditView"
import { BadgePartPage } from "@/components/edit-view/BadgesTool"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import type { EditorBadgePart } from "@/lib/editor-pages"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

const SELECTED = { id: 1, media_type: "movie", title: "T", poster_path: "/p.jpg" }
const PREVIEW = { file_path: "/p.jpg", iso_639_1: null, vote_average: 0, width: 500, height: 750 }
const LOGO = { file_path: "/l.png", iso_639_1: "en", vote_average: 0, width: 800, height: 300 }
const ON = { globalBadges: true, rankingBadges: true, badgeGenre: true, badgeYear: false, badgeRating: false, customRatings: false, badgeQuality: true, networkLogo: false }

async function mount(part: EditorBadgePart, seed: Record<string, unknown> = {}) {
  localStorage.setItem("badgeDefaults", JSON.stringify({ ...ON, ...seed }))
  const ref = {} as { ed: PosterEditorCtx }
  function Probe() { ref.ed = usePosterEditor(); return null }
  const view = renderWithCtx(<><BadgePartPage part={part} onLayout={() => {}} /><Probe /></>, { selected: SELECTED as never })
  await act(async () => {})
  return { ref, ...view }
}

const positionGrid = () => screen.queryByRole("group", { name: "ui.position" })
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }))

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })))
})

describe("per-title positions", () => {
  it.each([
    ["quality", { badgeQuality: false }],
    ["ranking", { rankingBadges: false }],
    ["labels", { rankingBadges: false }],
    ["genre", { badgeGenre: false }],
    ["network", {}],
  ] as const)("%s: no position for an element that is switched off", async (part, seed) => {
    await mount(part, seed)
    expect(positionGrid()).toBeNull()
  })

  it.each(["quality", "genre", "ranking", "labels"] as const)("%s: position offered in standard layout", async (part) => {
    await mount(part)
    expect(positionGrid()).toBeInTheDocument()
  })

  it("network position only when the network logo is enabled", async () => {
    await mount("network", { networkLogo: true })
    expect(positionGrid()).toBeInTheDocument()
  })

  it("no title position without a logo", async () => {
    renderWithCtx(<EditView />, { selected: SELECTED as never, previewPoster: PREVIEW as never })
    fireEvent.click(screen.getByTestId("editor-tool-title"))
    expect(screen.queryByTestId("editor-title-placement")).toBeNull()
  })

  it("picking a logo position resets logo offsets", async () => {
    const ref = {} as { ed: PosterEditorCtx }
    function Probe() { ref.ed = usePosterEditor(); return null }
    renderWithCtx(<><EditView /><Probe /></>, { selected: SELECTED as never, previewPoster: PREVIEW as never, logos: [LOGO] as never, selectedLogo: LOGO as never })
    fireEvent.click(screen.getByTestId("editor-tool-title"))
    act(() => { ref.ed.setLogoOffsetX(12); ref.ed.setLogoOffsetY(-7) })
    fireEvent.click(within(await screen.findByTestId("editor-title-placement")).getByRole("button", { name: "ui.anchorTL" }))
    expect([ref.ed.logoAnchor, ref.ed.logoOffsetX, ref.ed.logoOffsetY]).toEqual(["tl", 0, 0])
  })

  it("picking a label position resets its offsets", async () => {
    const { ref } = await mount("labels")
    act(() => { ref.ed.setExtraBadgeOffsetX(12); ref.ed.setExtraBadgeOffsetY(-7) })
    click("ui.anchorBR")
    expect([ref.ed.extraBadgeAnchor, ref.ed.extraBadgeOffsetX, ref.ed.extraBadgeOffsetY]).toEqual(["br", 0, 0])
  })

  it("ranking position is hidden outside standard layout", async () => {
    await mount("ranking", { posterLayout: "provider-glass" })
    expect(positionGrid()).toBeNull()
  })
})
