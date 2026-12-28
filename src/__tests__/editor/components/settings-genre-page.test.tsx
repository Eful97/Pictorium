import { act, fireEvent, screen, waitFor } from "@testing-library/react"
import { drawGenreStyle } from "@/components/settings/BadgeGalleries"
import { createElement, useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { SettingsPanel } from "@/components/SettingsPanel"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { GENRE_STYLE_GROUPS } from "@/lib/badge-style-groups"
import { BADGE_STYLES } from "@/lib/badge-styles"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import { __resetAdminTokenForTests } from "@/lib/admin-token"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

let puts: Record<string, unknown>[]

function openPage(setup?: (ctx: PosterEditorCtx) => void) {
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
  fireEvent.click(screen.getByTestId("settings-page-genre"))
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
  __resetAdminTokenForTests()
  resetGuestGuardForTests()
  vi.stubGlobal("fetch", vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
    const ok = String(url).includes("/api/defaults")
    if (init?.method === "PUT" && ok) puts.push(JSON.parse(init.body as string))
    return { ok, status: ok ? 200 : 404, headers: { get: () => null }, json: async () => (String(url).includes("presets") ? { presets: [] } : {}) }
  }))
})

describe("redesigned page: genre, rating and year", () => {
  it("draws each of the genre styles", () => {
    for (const style of BADGE_STYLES) {
      const d = drawGenreStyle(style, { genre: "Drama", font: "inter", separator: "auto", starTone: "auto" })
      expect(d.svg, style).toContain("<svg")
      expect(d.w, style).toBeGreaterThan(0)
    }
  })

  it("a family opens its variants; coming back finds the variant left there", () => {
    openPage()
    fireEvent.click(screen.getByTestId("style-family-text"))
    fireEvent.click(screen.getByTestId("style-variant-ink"))
    fireEvent.click(screen.getByTestId("style-family-bar"))
    expect(screen.queryByTestId("style-variant-ink")).toBeNull()
    fireEvent.click(screen.getByTestId("style-family-text"))
    const text = GENRE_STYLE_GROUPS.find((g) => g.id === "text")
    for (const s of text?.members ?? []) expect(screen.getByTestId(`style-variant-${s}`)).toBeInTheDocument()
    expect(screen.getByTestId("style-variant-ink")).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByTestId("settings-page-genre")).toHaveTextContent("ui.styleGroupText, ui.ink")
  })

  it("drawings on the same page never share an id", () => {
    openPage()
    fireEvent.click(screen.getByTestId("style-family-pill"))
    const ids = [...screen.getByTestId("genre-page").querySelectorAll("svg [id]")].map((e) => e.id)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("saves what the controls say", async () => {
    openPage()
    fireEvent.click(screen.getByTestId("style-family-frame"))
    fireEvent.click(screen.getByTestId("style-variant-vetro"))
    press("ui.badgeYear")
    press("ui.anchorAboveLogo")
    press("/")
    press("ui.genreStarMono")
    for (const k of ["ui.badgeSecondGenre", "ui.badgeGenreShort", "ui.typeIconLabel", "ui.uppercaseBottom", "ui.genreTopWhenFree"]) flip(k)
    press("ui.settingsPrecise")
    const x = screen.getByRole("textbox", { name: /ui\.settingsMoveX/ })
    fireEvent.change(x, { target: { value: "-12" } })
    fireEvent.blur(x)
    fireEvent.change(screen.getByRole("slider", { name: "ui.scale" }), { target: { value: "120" } })
    expect(await save()).toMatchObject({
      badgeStyle: "vetro",
      badgeYear: false,
      bottomAnchor: "above",
      genreSeparator: "slash",
      genreStarTone: "mono",
      badgeSecondGenre: true,
      badgeGenreShort: true,
      typeIcon: true,
      uppercaseBottom: true,
      genreTopWhenFree: true,
      genreBadgeOffsetX: -12,
      genreBadgeScale: 120,
    })
  })

  it("a text that is not a number leaves the value alone", () => {
    openPage()
    press("ui.settingsPrecise")
    const y = screen.getByRole("textbox", { name: /ui\.settingsMoveY/ })
    const before = (y as HTMLInputElement).value
    fireEvent.change(y, { target: { value: "abc" } })
    fireEvent.blur(y)
    expect(y).toHaveValue(before)
  })

  it("the horizontal format is edited on its own", async () => {
    openPage()
    fireEvent.click(screen.getByTestId("format-target-landscape"))
    fireEvent.click(screen.getByTestId("style-family-bar"))
    expect(screen.queryByRole("switch", { name: "ui.genreTopWhenFree" })).toBeNull()
    const body = await save()
    expect((body.landscape as Record<string, unknown>).badgeStyle).toBe("bar")
    expect(body.badgeStyle).not.toBe("bar")
  })

  it("the switch of the part hides everything else", () => {
    openPage()
    flip("ui.genreRatingBadge")
    expect(screen.queryByTestId("genre-page")).toBeNull()
    expect(screen.getByText("ui.settingsTurnOn")).toBeInTheDocument()
    expect(screen.getByTestId("settings-page-genre")).toHaveTextContent("ui.settingsOff")
  })

  it("a layout with its own look leaves only what to show", () => {
    openPage((ctx) => {
      ctx.setDefaultPosterLayout("strappo")
      ctx.setDefaultPosterLayoutOthers("strappo")
    })
    expect(screen.queryByTestId("style-family-text")).toBeNull()
    expect(screen.queryByText("ui.settingsPlacement")).toBeNull()
    expect(screen.getByRole("button", { name: "ui.badgeGenre" })).toBeEnabled()
    press("ui.settingsChangeLayout")
    expect(screen.getByTestId("settings-page-layout")).toHaveAttribute("aria-current", "page")
  })

  it("notch separate ratings keep genre and year, without a size of their own", () => {
    openPage((ctx) => {
      ctx.setDefaultSeparateRatings(true)
      ctx.setDefaultSeparateRatingsStyle("notch-crema")
    })
    expect(screen.getByRole("button", { name: "ui.badgeGenre" })).toBeEnabled()
    expect(screen.getByRole("group", { name: "ui.bottomAnchor" })).toBeInTheDocument()
    expect(screen.queryByRole("slider", { name: "ui.scale" })).toBeNull()
  })

  it("separate ratings at the bottom lock genre and year", () => {
    openPage((ctx) => {
      ctx.setDefaultSeparateRatings(true)
      ctx.setDefaultSeparateRatingsStyle("bottom-pills")
    })
    expect(screen.getByRole("button", { name: "ui.badgeGenre" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "ui.badgeRating" })).toBeEnabled()
    expect(screen.queryByTestId("style-family-text")).toBeNull()
  })
})
