import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { createElement, useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { SettingsPanel } from "@/components/SettingsPanel"
import { drawAgeStyle, drawQualityStyle } from "@/components/settings/BadgeGalleries"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { AGE_BADGE_STYLES, QUALITY_BADGE_STYLES } from "@/lib/badge-styles"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import { __resetAdminTokenForTests } from "@/lib/admin-token"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

let puts: Record<string, unknown>[]

function openPage(page: "ratings" | "quality" | "network" | "genre", setup?: (ctx: PosterEditorCtx) => void) {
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
  __resetAdminTokenForTests()
  resetGuestGuardForTests()
  vi.stubGlobal("fetch", vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
    const ok = String(url).includes("/api/defaults")
    if (init?.method === "PUT" && ok) puts.push(JSON.parse(init.body as string))
    return { ok, status: ok ? 200 : 404, headers: { get: () => null }, json: async () => (String(url).includes("presets") ? { presets: [] } : {}) }
  }))
})

const standard = (ctx: PosterEditorCtx) => {
  ctx.setDefaultPosterLayout("standard")
  ctx.setDefaultPosterLayoutOthers("standard")
}

describe("redesigned page: separate ratings", () => {
  it("turning them on brings the vote back too, then style and place are saved", async () => {
    openPage("ratings", (ctx) => {
      standard(ctx)
      ctx.setDefaultGlobalBadges(false)
      ctx.setDefaultBadgeRating(false)
    })
    expect(screen.queryByTestId("style-family-rings")).toBeNull()
    flip("ui.separateRatings")
    fireEvent.click(screen.getByTestId("style-family-rings"))
    fireEvent.click(screen.getByTestId("style-variant-ring-number"))
    // Same look in the other place.
    press("ui.sepGroupBottom")
    expect(screen.getByTestId("style-variant-bottom-ring-number")).toHaveAttribute("aria-pressed", "true")
    expect(await save()).toMatchObject({ globalBadges: true, badgeRating: true, separateRatings: true, separateRatingsStyle: "bottom-ring-number" })
  })

  it("the sources stay in view and the list tells average from separate", () => {
    openPage("ratings", (ctx) => {
      standard(ctx)
      ctx.setDefaultGlobalBadges(true)
      ctx.setDefaultBadgeRating(true)
      ctx.setDefaultSeparateRatings(false)
      ctx.setDefaultRatingSources(["imdb", "tmdb"])
    })
    const entry = () => screen.getByTestId("settings-page-ratings").textContent
    expect(screen.getByRole("group", { name: "ui.ratingSources" })).toBeTruthy()
    expect(entry()).toContain("ui.settingsRatingAverage")
    flip("ui.separateRatings")
    expect(screen.getByRole("group", { name: "ui.ratingSources" })).toBeTruthy()
    expect(entry()).toContain("ui.settingsRatingSplit")
  })

  it("at least one source stays on", async () => {
    openPage("ratings", (ctx) => {
      standard(ctx)
      ctx.setDefaultRatingSources(["imdb", "tmdb"])
    })
    const sources = within(within(screen.getByTestId("ratings-page")).getByRole("group", { name: "ui.ratingSources" }))
    const on = () => sources.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true")
    fireEvent.click(on()[0])
    expect(on()).toHaveLength(1)
    fireEvent.click(on()[0])
    expect(on()).toHaveLength(1)
    expect(await save()).toMatchObject({ ratingSources: ["tmdb"] })
  })
})

describe("redesigned page: quality and age", () => {
  it("draws every style", () => {
    for (const s of QUALITY_BADGE_STYLES) expect(drawQualityStyle(s).svg, s).toContain("<svg")
    for (const s of AGE_BADGE_STYLES) expect(drawAgeStyle(s).svg, s).toContain("<svg")
  })

  it("the marks go side by side, for every title", async () => {
    openPage("quality", (ctx) => {
      standard(ctx)
      ctx.setDefaultBadgeQuality(true)
    })
    expect(screen.getByRole("button", { name: "ui.qualityGroupLayoutStacked" })).toHaveAttribute("aria-pressed", "true")
    press("ui.qualityGroupLayoutRow")
    expect(await save()).toMatchObject({ qualityGroupLayout: "row" })
  })

  it("the age can take a style of its own and follow the quality again", async () => {
    openPage("quality", (ctx) => {
      standard(ctx)
      ctx.setDefaultGlobalBadges(true)
      ctx.setDefaultBadgeQuality(true)
      ctx.setDefaultAgeBadge(true)
      ctx.setDefaultQualityBadgeStyle("nova")
      ctx.setDefaultAgeBadgeStyle("nova")
    })
    const families = () => screen.getAllByTestId("style-family-notch")
    expect(families()).toHaveLength(1)
    flip("ui.settingsAgeOwnStyle")
    expect(families()).toHaveLength(2)
    fireEvent.click(families()[1])
    const body = await save()
    expect(body).toMatchObject({ qualityBadgeStyle: "nova" })
    expect(String(body.ageBadgeStyle)).toMatch(/notch/)
  })
})

describe("redesigned page: network", () => {
  it("where to watch, one mark off, all saved", async () => {
    openPage("network", (ctx) => {
      standard(ctx)
      ctx.setDefaultNetworkLogo(true)
    })
    const marks = within(within(screen.getByTestId("network-page")).getByRole("group", { name: "Marchi network" }))
    fireEvent.click(marks.getAllByRole("button")[0])
    expect(marks.getAllByRole("button")[0]).toHaveAttribute("aria-pressed", "false")
    press("ui.settingsNetworkWatch")
    const body = await save()
    expect(body).toMatchObject({ watchProviders: true })
    expect(body.disabledNetworks).toHaveLength(1)
  })
})

describe("sliders of position and size", () => {
  const range = (name: string) => screen.getByRole("slider", { name })
  const field = (name: string) => screen.getByRole("textbox", { name })

  it("slide, type by hand past the slider, double click to go back", async () => {
    openPage("genre", standard)
    fireEvent.change(range("ui.scale"), { target: { value: "120" } })
    expect(field("ui.scale")).toHaveValue("120")
    fireEvent.change(field("ui.scale"), { target: { value: "190" } })
    fireEvent.blur(field("ui.scale"))
    expect(field("ui.scale")).toHaveValue("190")
    fireEvent.doubleClick(range("ui.scale"))
    expect(field("ui.scale")).toHaveValue("100")
    press("ui.settingsPrecise")
    fireEvent.change(range("ui.settingsMoveX"), { target: { value: "40" } })
    fireEvent.change(range("ui.settingsMoveY"), { target: { value: "30" } })
    press("ui.reset: ui.settingsMoveY")
    expect(field("ui.settingsMoveY")).toHaveValue("0")
    expect(await save()).toMatchObject({ genreBadgeScale: 100, genreBadgeOffsetX: 40, genreBadgeOffsetY: 0 })
  })

  it("only families with variants carry the arrow", () => {
    openPage("genre", standard)
    const withArrow = screen.getAllByTestId(/^style-family-/).filter((b) => b.hasAttribute("aria-expanded"))
    expect(withArrow.length).toBeGreaterThan(0)
    for (const b of screen.getAllByTestId(/^style-family-/)) {
      expect(!!b.querySelector("svg.lucide-chevron-down")).toBe(withArrow.includes(b))
    }
  })
})
