import { act, fireEvent, screen, waitFor } from "@testing-library/react"
import { createElement, useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { SettingsPanel } from "@/components/SettingsPanel"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import type { SettingsPage } from "@/lib/settings-pages"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import { __resetAdminTokenForTests } from "@/lib/admin-token"
import { openSettingsPage, setFormatTarget } from "@/__tests__/helpers/settings-pages"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

let puts: Record<string, unknown>[]

function openPage(page: SettingsPage, setup?: (ctx: PosterEditorCtx) => void) {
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

const type = (name: string, value: string) => {
  const field = screen.getByRole("textbox", { name })
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}
const land = (body: Record<string, unknown>) => body.landscape as Record<string, unknown>

const LAYOUT = { defaultPosterLayout: "standard", defaultPosterLayoutOthers: "standard" }
/** Saved vertical values with no horizontal profile yet: that format still follows them. */
const seed = (values: Record<string, unknown>) =>
  localStorage.setItem("badgeDefaults", JSON.stringify({ ...LAYOUT, landscape: {}, ...values }))

/** What a control writes, and what it must leave alone. */
describe("settings values: ranking and labels", () => {
  it("each master keeps its own place in the order, off and on again", async () => {
    const order = ["upcoming", "new", "award", "extra", "rank"]
    openPage("ranking", (ctx) => {
      standard(ctx)
      ctx.setDefaultSashOrder(order as never)
    })
    flip("ui.rankingsToggle")
    openSettingsPage("labels")
    flip("ui.badgeExtraToggle")
    flip("ui.badgeExtraToggle")
    openSettingsPage("ranking")
    expect(screen.queryByTestId("ranking-page")).toBeNull()
    flip("ui.rankingsToggle")
    expect((await save()).sashOrder).toEqual(order)
  })

  it("the horizontal masters write the profile only", async () => {
    openPage("ranking", standard)
    setFormatTarget("landscape")
    flip("ui.rankingsToggle")
    const body = await save()
    expect(land(body).sashOrder).not.toContain("rank")
    expect(body.sashOrder).toContain("rank")
  })

  it("moving the ranking leaves the labels that followed it where they were", async () => {
    openPage("ranking", (ctx) => {
      standard(ctx)
      ctx.setDefaultTopBadgeScale(140)
      ctx.setDefaultExtraBadgeScale(null)
    })
    type("ui.scale", "90")
    expect(await save()).toMatchObject({ topBadgeScale: 90, extraBadgeScale: 140 })
  })

  it("moving the labels never touches the ranking", async () => {
    openPage("labels", (ctx) => {
      standard(ctx)
      ctx.setDefaultTopBadgeScale(140)
    })
    type("ui.scale", "90")
    expect(await save()).toMatchObject({ topBadgeScale: 140, extraBadgeScale: 90 })
  })
})

describe("settings values: separate ratings", () => {
  const separate = (style: string, scale?: number) => seed({
    defaultGlobalBadges: true,
    defaultBadgeRating: true,
    defaultSeparateRatings: true,
    defaultSeparateRatingsStyle: style,
    ...(scale === undefined ? {} : { defaultSeparateBadgeScale: scale }),
  })

  it("the size reads 100 where the poster uses 130", async () => {
    separate("column", 130)
    openPage("ratings")
    expect(screen.getByRole("textbox", { name: "ui.scale" })).toHaveValue("100")
    type("ui.scale", "120")
    expect((await save()).separateBadgeScale).toBe(156)
  })

  it("the full bar cannot move sideways; horizontal posters show the pills instead", () => {
    separate("bottom-bar")
    openPage("ratings")
    press("ui.settingsPrecise")
    expect(screen.getByRole("slider", { name: "ui.settingsMoveX" })).toBeDisabled()
    expect(screen.getByTestId("style-family-bottom-bar")).toHaveAttribute("aria-pressed", "true")
    setFormatTarget("landscape")
    expect(screen.queryByTestId("style-family-bottom-bar")).toBeNull()
    expect(screen.getByTestId("style-family-bottom-pills")).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("slider", { name: "ui.settingsMoveX" })).toBeEnabled()
  })
})

describe("settings values: per format", () => {
  const moved = () => seed({ defaultGenreBadgeOffsetX: 15, defaultGenreBadgeOffsetY: -40, defaultLogoOffsetX: 12, defaultGenreBadgeScale: 130 })

  it("Fresh starts from neutral positions, sizes and the other format stay", async () => {
    moved()
    openPage("layout")
    fireEvent.click(screen.getByTestId("layout-option-fresh"))
    const body = await save()
    expect(body).toMatchObject({ posterLayout: "fresh", genreBadgeOffsetX: 0, genreBadgeOffsetY: 0, logoOffsetX: null, genreBadgeScale: 130 })
    expect(land(body)).toMatchObject({ posterLayout: "standard", genreBadgeOffsetX: 15, genreBadgeOffsetY: -40, logoOffsetX: 12 })
  })

  it("Fresh on horizontal posters leaves the vertical ones alone", async () => {
    moved()
    openPage("layout")
    setFormatTarget("landscape")
    fireEvent.click(screen.getByTestId("layout-option-fresh"))
    const body = await save()
    expect(body).toMatchObject({ posterLayout: "standard", genreBadgeOffsetX: 15, logoOffsetX: 12 })
    expect(land(body)).toMatchObject({ posterLayout: "fresh", genreBadgeOffsetX: 0, genreBadgeOffsetY: 0 })
  })

  it("age, badge overflow and the country of the providers are saved apart", async () => {
    openPage("quality", (ctx) => {
      standard(ctx)
      ctx.setDefaultAgeBadge(false)
    })
    setFormatTarget("landscape")
    flip("ui.ageBadge")
    openSettingsPage("layout")
    press("ui.badgeOverflowHide")
    openSettingsPage("network")
    press("ui.settingsNetworkWatch")
    fireEvent.change(screen.getByRole("combobox", { name: "Paese streaming" }), { target: { value: "FR" } })
    const body = await save()
    expect(land(body)).toMatchObject({ ageBadge: true, badgeOverflow: "hide", watchRegion: "FR" })
    expect(body).toMatchObject({ ageBadge: false, badgeOverflow: "move", watchProvidersLandscape: true })
    expect(body.watchProviders).not.toBe(true)
    expect(body.watchRegion || null).toBeNull()
  })

  it("a ready look stays marked until one of its values changes", () => {
    openPage("preset")
    fireEvent.click(screen.getByTestId("ready-preset-apple"))
    expect(screen.getByTestId("ready-preset-apple")).toHaveAttribute("aria-pressed", "true")
    // The other format keeps its own look.
    setFormatTarget("landscape")
    expect(screen.getByTestId("ready-preset-apple")).toHaveAttribute("aria-pressed", "false")
    setFormatTarget("portrait")
    openSettingsPage("genre")
    type("ui.scale", "150")
    openSettingsPage("preset")
    expect(screen.getByTestId("ready-preset-apple")).toHaveAttribute("aria-pressed", "false")
  })
})
