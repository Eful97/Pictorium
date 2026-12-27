import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { createElement, useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { SettingsPanel } from "@/components/SettingsPanel"
import { drawExtraStyle } from "@/components/settings/LabelsPage"
import { drawRankLook, RANK_LOOKS } from "@/components/settings/RankingPage"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { EXTRA_BADGE_STYLES } from "@/lib/badge-styles"
import { resetGuestGuardForTests } from "@/lib/guest-guard"
import { __resetAdminTokenForTests } from "@/lib/admin-token"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

let puts: Record<string, unknown>[]

function openPage(page: "ranking" | "labels", setup?: (ctx: PosterEditorCtx) => void) {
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

describe("redesigned page: ranking", () => {
  it("draws each look of the number", () => {
    for (const look of RANK_LOOKS) {
      const d = drawRankLook(look, "Today", "inter")
      expect(d.svg, look).toContain("<svg")
      expect(d.w, look).toBeGreaterThan(0)
    }
  })

  it("saves the ribbon with its side and the arrow", async () => {
    openPage("ranking", standard)
    fireEvent.click(screen.getByTestId("style-family-ribbon"))
    fireEvent.click(screen.getByTestId("style-variant-ribbon-colored"))
    press("ui.sideRight")
    flip("ui.rankTrendLabel")
    const body = await save()
    expect(body).toMatchObject({ ribbonEnabled: true, ribbonSide: "right", rankTrend: true })
    expect(screen.getByTestId("settings-page-ranking")).toHaveTextContent("ui.ribbon")
  })

  it("saves a badge without the ribbon; only ribbon and number have a side", async () => {
    openPage("ranking", standard)
    fireEvent.click(screen.getByTestId("style-family-number"))
    expect(screen.getByRole("button", { name: "ui.sideLeft" })).toBeInTheDocument()
    fireEvent.click(screen.getByTestId("style-family-frame"))
    fireEvent.click(screen.getByTestId("style-variant-vetro"))
    expect(screen.queryByRole("button", { name: "ui.sideLeft" })).toBeNull()
    expect(await save()).toMatchObject({ rankingBadgeStyle: "vetro" })
  })

  it("the plain number shows where it really is and saves the stored value", async () => {
    openPage("ranking", standard)
    fireEvent.click(screen.getByTestId("style-family-number"))
    press("ui.settingsPrecise")
    const x = screen.getByRole("textbox", { name: /ui\.settingsMoveX/ })
    expect(x).toHaveValue("-20")
    fireEvent.change(x, { target: { value: "-5" } })
    fireEvent.blur(x)
    expect(await save()).toMatchObject({ rankingBadgeStyle: "number", topBadgeOffsetX: 15 })
  })

  it("a layout with its own badge replaces the styles, the arrow stays", () => {
    openPage("ranking", (ctx) => ctx.setDefaultPosterLayout("strappo"))
    expect(screen.getByTestId("style-fixed")).toBeInTheDocument()
    expect(screen.queryByTestId("style-family-number")).toBeNull()
    expect(screen.getByRole("switch", { name: "ui.rankTrendLabel" })).toBeInTheDocument()
    press("ui.settingsChangeLayout")
    expect(screen.getByTestId("settings-page-layout")).toHaveAttribute("aria-current", "page")
  })

  it("off and on again keeps the place in the order", () => {
    openPage("ranking", (ctx) => {
      standard(ctx)
      ctx.setDefaultSashOrder(["new", "rank", "award"])
    })
    flip("ui.rankingsToggle")
    expect(screen.queryByTestId("ranking-page")).toBeNull()
    expect(screen.getByTestId("settings-page-ranking")).toHaveTextContent("ui.settingsOff")
    expect(screen.getByTestId("settings-save")).toBeInTheDocument()
    flip("ui.rankingsToggle")
    // Same order as before: nothing left to save.
    expect(screen.getByTestId("settings-save")).toBeDisabled()
  })
})

describe("redesigned page: labels and awards", () => {
  it("draws each label style", () => {
    for (const style of EXTRA_BADGE_STYLES) expect(drawExtraStyle(style, "New", "inter").svg, style).toContain("<svg")
  })

  it("order, style, award and coming-soon effect are saved", async () => {
    openPage("labels", (ctx) => {
      standard(ctx)
      ctx.setDefaultSashOrder(["upcoming", "rank", "new", "award", "extra"])
      ctx.setDefaultPreRelease(false)
    })
    press("ui.sash_new: ui.moveUp")
    fireEvent.keyDown(screen.getByRole("button", { name: "ui.sash_award: ui.dragOne" }), { key: "ArrowDown" })
    flip("ui.sash_upcoming")
    fireEvent.click(screen.getByTestId("style-family-pill"))
    fireEvent.click(screen.getByTestId("style-variant-tinta"))
    press("ui.awardModeLaurel")
    flip("ui.preRelease")
    fireEvent.click(within(screen.getByTestId("labels-page")).getByTestId("pre-style-filo"))
    const body = await save()
    expect(body).toMatchObject({ sashOrder: ["new", "rank", "extra", "award"], extraBadgeStyle: "tinta", awardBadgeStyle: "laurel", preRelease: true })
    expect(body.preEffects).toBe("bglf")
  })

  it("dropping a row on another one moves it there", async () => {
    openPage("labels", (ctx) => {
      standard(ctx)
      ctx.setDefaultSashOrder(["upcoming", "rank", "new"])
    })
    fireEvent.dragStart(screen.getByTestId("label-kind-new"))
    fireEvent.drop(screen.getByTestId("label-kind-upcoming"))
    expect((await save()).sashOrder).toEqual(["new", "upcoming", "rank"])
  })

  it("one by one: finds a label, turns it off, turns off a whole group", async () => {
    openPage("labels", standard)
    press("ui.settingsOneByOne")
    fireEvent.change(screen.getByRole("searchbox", { name: "ui.settingsFindLabel" }), { target: { value: "zzz" } })
    expect(screen.getByText(/ui\.settingsSearchEmpty/)).toBeInTheDocument()
    fireEvent.change(screen.getByRole("searchbox", { name: "ui.settingsFindLabel" }), { target: { value: "" } })
    press("Nomination")
    press("ui.sash_upcoming: ui.disableAll")
    press("Indietro")
    expect(screen.getByText("ui.settingsTagsOff")).toBeInTheDocument()
    const tags = (await save()).disabledContentTags as string[]
    expect(tags.length).toBeGreaterThan(2)
  })

  it("landscape: own style, the one of the ranking or the one of portrait", async () => {
    openPage("labels", (ctx) => ctx.setLandscape({ posterLayout: "standard", posterLayoutOthers: "standard" }))
    press("ui.posterShapeLandscape")
    fireEvent.click(screen.getByTestId("settings-page-labels"))
    const follow = within(screen.getByRole("group", { name: "ui.settingsSameStyleAs" }))
    const pressed = () => follow.getAllByRole("button").map((b) => b.getAttribute("aria-pressed"))
    fireEvent.click(follow.getByRole("button", { name: "ui.posterShapePortrait" }))
    expect(pressed()).toEqual(["false", "true"])
    fireEvent.click(follow.getByRole("button", { name: "ui.rankFamily" }))
    expect(pressed()).toEqual(["true", "false"])
    expect((await save()).landscape).toMatchObject({ extraBadgeStyle: "follow-rank" })
  })

  it("the switch turns off every label but not the ranking", async () => {
    openPage("labels", (ctx) => {
      standard(ctx)
      ctx.setDefaultSashOrder(["upcoming", "rank", "new"])
    })
    flip("ui.badgeExtraToggle")
    expect((await save()).sashOrder).toEqual(["rank"])
  })
})
