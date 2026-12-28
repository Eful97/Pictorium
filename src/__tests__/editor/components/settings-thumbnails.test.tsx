import { act, fireEvent, screen, waitFor } from "@testing-library/react"
import { createElement, useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { SettingsPanel } from "@/components/SettingsPanel"
import { drawThumbnailStyle } from "@/components/settings/ThumbnailPages"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { THUMBNAIL_BADGE_STYLES } from "@/lib/badge-styles"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import { __resetAdminTokenForTests } from "@/lib/admin-token"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

let puts: Record<string, unknown>[]
let status: Record<string, unknown>

function openPage(page: "thumbnails" | "thumbImage" | "thumbVote" | "thumbFiller", setup?: (ctx: PosterEditorCtx) => void) {
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  const panel = () => createElement(SettingsPanel, { setSettingsOpen: () => {}, exportData: () => {}, importData: () => {} })
  let show: (v: boolean) => void = () => {}
  function Host() {
    const [open, setOpen] = useState(false)
    show = setOpen
    return open ? panel() : null
  }
  renderWithCtx(createElement("div", null, createElement(Probe), createElement(Host)))
  if (setup) act(() => setup(ctx as unknown as PosterEditorCtx))
  act(() => show(true))
  fireEvent.click(screen.getByTestId("format-target-thumbnail"))
  fireEvent.click(screen.getByTestId(`settings-page-${page}`))
}

async function save() {
  fireEvent.click(screen.getByTestId("settings-save"))
  await waitFor(() => expect(puts).toHaveLength(1))
  return puts[0]
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }))
const flip = (name: string) => fireEvent.click(screen.getByRole("switch", { name }))

beforeEach(() => {
  localStorage.clear()
  puts = []
  status = {}
  __resetAdminTokenForTests()
  resetGuestGuardForTests()
  vi.stubGlobal("fetch", vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
    const ok = /\/api\/(defaults|status)/.test(String(url))
    if (init?.method === "PUT" && ok) puts.push(JSON.parse(init.body as string))
    return { ok, status: ok ? 200 : 404, headers: { get: () => null }, json: async () => (String(url).includes("/api/status") ? status : String(url).includes("presets") ? { presets: [] } : {}) }
  }))
})

describe("settings: pages of the episode thumbnails", () => {
  it("off: every page offers the switch and nothing else", async () => {
    openPage("thumbVote", (ctx) => ctx.setDefaultEpisodeThumbnails(false))
    expect(screen.queryByTestId("thumbnail-provider-imdb")).toBeNull()
    flip("ui.episodeThumbnails")
    expect(screen.getByTestId("thumbnail-provider-imdb")).toBeInTheDocument()
    expect(await save()).toMatchObject({ episodeThumbnails: true })
  })

  it("layout: a fixed one decides the style and the place of the vote", async () => {
    openPage("thumbnails", (ctx) => ctx.setDefaultEpisodeThumbnails(true))
    fireEvent.click(screen.getByTestId("thumbnail-layout-tacche"))
    expect(screen.getByTestId("settings-page-thumbnails")).toHaveTextContent("ui.thumbnailLayoutTacche")
    fireEvent.click(screen.getByTestId("settings-page-thumbVote"))
    expect(screen.queryByTestId("style-family-pill")).toBeNull()
    expect(screen.queryByText("ui.settingsPlacement")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "ui.settingsChangeLayout" }))
    expect(screen.getByTestId("settings-page-thumbnails")).toHaveAttribute("aria-current", "page")
    expect(await save()).toMatchObject({ thumbnailLayout: "tacche" })
  })

  it("picture: blur", async () => {
    openPage("thumbImage", (ctx) => ctx.setDefaultEpisodeThumbnails(true))
    flip("ui.settingsThumbBlur")
    expect(await save()).toMatchObject({ thumbnailBlur: true })
  })

  it("vote: source, style with its variants, corner", async () => {
    openPage("thumbVote", (ctx) => {
      ctx.setDefaultEpisodeThumbnails(true)
      ctx.setDefaultThumbnailLayout("standard")
      ctx.setDefaultThumbnailStackFrame(null)
      ctx.setThumbnailBadgeOffsetX(40)
    })
    fireEvent.click(screen.getByTestId("thumbnail-provider-both"))
    fireEvent.click(screen.getByTestId("style-family-rings"))
    fireEvent.click(screen.getByTestId("style-variant-ring-label"))
    fireEvent.click(screen.getByRole("button", { name: "ui.anchorBL" }))
    expect(await save()).toMatchObject({
      thumbnailVoteSource: "both",
      thumbnailBadgeStyle: "ring-label",
      thumbnailAnchor: "bl",
      thumbnailOffsetX: 0,
    })
  })

  it("vote: Series Graph draws its own badge, so there is no style to pick", async () => {
    status = { seriesGraph: true }
    openPage("thumbVote", (ctx) => {
      ctx.setDefaultEpisodeThumbnails(true)
      ctx.setDefaultThumbnailLayout("standard")
    })
    // Let the server defaults land first: the settings draft rebases on them, and
    // a click in the same instant is overwritten.
    await act(() => new Promise((r) => setTimeout(r, 0)))
    await waitFor(() => expect(screen.getByTestId("thumbnail-provider-seriesgraph")).toBeEnabled())
    fireEvent.click(screen.getByTestId("thumbnail-provider-seriesgraph"))
    await waitFor(() => expect(screen.queryByTestId("style-family-pill")).toBeNull())
    expect(screen.getByTestId("thumbnail-seriesgraph-credit")).toHaveAttribute("href", "https://seriesgraph.com/")
  })

  it("vote: a frame gives way to the automatic place", async () => {
    openPage("thumbVote", (ctx) => {
      ctx.setDefaultEpisodeThumbnails(true)
      ctx.setDefaultThumbnailLayout("standard")
      ctx.setDefaultThumbnailStackFrame("100,100,400,200")
    })
    fireEvent.click(screen.getByTestId("thumbnail-stack-frame-reset"))
    expect(screen.getByText("ui.settingsPlacement")).toBeInTheDocument()
  })

  it("filler banner: on, with its style", async () => {
    openPage("thumbFiller", (ctx) => {
      ctx.setDefaultEpisodeThumbnails(true)
      ctx.setDefaultThumbnailLayout("standard")
      ctx.setDefaultThumbnailFillerBadge(false)
    })
    expect(screen.queryByRole("button", { name: "Barra" })).toBeNull()
    flip("Banner filler")
    press("Barra")
    expect(await save()).toMatchObject({ thumbnailFillerBadge: true, thumbnailFillerStyle: "strip" })
  })

  it("has a drawing for every vote style", () => {
    for (const style of THUMBNAIL_BADGE_STYLES) {
      const { svg, w } = drawThumbnailStyle(style)
      expect(svg, style).toContain("<svg")
      expect(w, style).toBeGreaterThan(0)
    }
  })

  it("phone: the search of the settings opens from the poster side", () => {
    openPage("thumbnails")
    const open = screen.getByTestId("settings-search-open")
    fireEvent.click(open)
    expect(open).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByPlaceholderText("ui.settingsSearchPlaceholder")).toHaveFocus()
    fireEvent.click(screen.getByTestId("settings-page-thumbImage"))
    expect(open).toHaveAttribute("aria-expanded", "false")
  })
})
