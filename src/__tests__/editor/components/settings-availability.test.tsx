/**
 * Effective availability + tab ownership (phase 2 slice).
 * - Pure shared gates (SettingsElementAvailability) follow renderer truth:
 *   bottom suppression via resolveSeparateDisplayState, per-shape effective
 *   flags, Card scope "all", custom provider never gated on runtime counts.
 * - Integration: Badge appearance owns genre/extra/separate/age/quality
 *   styles (reachable, no visibility toggles, no duplicate layout);
 *   Transform geometry gates both shapes with active-first DOM order and
 *   completely hidden inactive groups (no disabled disclosure, no hints).
 *   Inactive elements re-appear immediately when enabled in
 *   Information/Rankings with staged tuning preserved. No mock hiding —
 *   real components, real DOM.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import { createElement } from "react"
import { SettingsPanel } from "@/components/SettingsPanel"
import {
  availabilityDisplayState,
  effectiveFlag,
  isBottomActive,
  isCardAllDefaults,
  isCustomRatingsActive,
  isExtraStyleActive,
  isGenreStyleActive,
  isGeometryLocked,
  isNetworkGeometryActive,
  isQualityStyleActive,
  isRankStyleActive,
  isSeparateStyleActive,
  type EffectiveBadgeFlags,
} from "@/components/settings/SettingsElementAvailability"
import { isBottomSeparateActive, resolveSeparateDisplayState } from "@/lib/poster-config"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"
import { openPresetPage, openSettingsPage, setFormatTarget } from "@/__tests__/helpers/settings-pages"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })))
  class FakeXHR {
    onload: (() => void) | null = null
    responseType = ""
    timeout = 0
    status = 0
    response: unknown = null
    open() {}
    send() {}
    abort() {}
    setRequestHeader() {}
  }
  vi.stubGlobal("XMLHttpRequest", FakeXHR as unknown as typeof XMLHttpRequest)
  vi.useFakeTimers()
})

const ON: EffectiveBadgeFlags = {
  globalBadges: true,
  badgeGenre: true,
  badgeYear: true,
  badgeRating: true,
  separateRatings: false,
  separateRatingsStyle: "column",
  rankingBadges: true,
  sashOrder: ["upcoming", "rank", "new", "award", "extra"],
  badgeQuality: true,
  customRatings: true,
  ageBadge: true,
  networkLogo: true,
  preRelease: false,
}

describe("pure effective gates (renderer truth)", () => {
  it("bottom suppression hides genre/year/rating styles but keeps the separate picker", () => {
    const bottom: EffectiveBadgeFlags = {
      ...ON,
      separateRatings: true,
      separateRatingsStyle: "bottom-pills",
    }
    expect(isBottomActive(bottom)).toBe(true)
    expect(isBottomSeparateActive({
      badgesEnabled: true,
      badgeRating: true,
      separateRatings: true,
      separateRatingsStyle: "bottom-pills",
    })).toBe(true)
    // Genre style suppressed (render-suppressed, values kept).
    expect(isGenreStyleActive(bottom)).toBe(false)
    // Column mode: no suppression, genre style live.
    expect(isGenreStyleActive({ ...ON, separateRatings: true, separateRatingsStyle: "column" })).toBe(true)
    // The separate picker stays reachable in bottom (it owns the way back).
    expect(isSeparateStyleActive(bottom)).toBe(true)
    // The custom provider row is suppressed in bottom (renderer truth).
    expect(isCustomRatingsActive(bottom)).toBe(false)
    expect(isCustomRatingsActive({ ...ON, separateRatings: true, separateRatingsStyle: "column" })).toBe(true)
  })

  it("master + sash gate rank/extra (preRelease keeps extra reachable)", () => {
    expect(isRankStyleActive(ON)).toBe(true)
    expect(isExtraStyleActive(ON)).toBe(true)
    // Master off kills both.
    expect(isRankStyleActive({ ...ON, rankingBadges: false })).toBe(false)
    expect(isExtraStyleActive({ ...ON, rankingBadges: false })).toBe(false)
    // Rank bucket off kills rank only.
    const noRank: EffectiveBadgeFlags = { ...ON, sashOrder: ["upcoming", "new", "award", "extra"] }
    expect(isRankStyleActive(noRank)).toBe(false)
    expect(isExtraStyleActive(noRank)).toBe(true)
    // Only rank left (no upcoming/new/award/extra) kills the extra style —
    // unless preRelease (Coming Soon, independent of the rank master).
    const noExtra: EffectiveBadgeFlags = { ...ON, sashOrder: ["rank"] }
    expect(isExtraStyleActive(noExtra)).toBe(false)
    expect(isExtraStyleActive({ ...noExtra, preRelease: true })).toBe(true)
  })

  it("extra style follows upcoming/new/award buckets under the rank master; Coming Soon stays independent", () => {
    // Each non-rank extra-type bucket keeps the extra look reachable.
    for (const only of ["upcoming", "new", "award", "extra"] as const) {
      const order = [only] as unknown as EffectiveBadgeFlags["sashOrder"]
      expect(isExtraStyleActive({ ...ON, sashOrder: order })).toBe(true)
    }
    // Rank alone never styles the extra badge.
    expect(isExtraStyleActive({ ...ON, sashOrder: ["rank"] as unknown as EffectiveBadgeFlags["sashOrder"] })).toBe(false)
    // Coming Soon is independent of the rank master.
    expect(isExtraStyleActive({ ...ON, rankingBadges: false, preRelease: true })).toBe(true)
    expect(isExtraStyleActive({ ...ON, rankingBadges: false, preRelease: false })).toBe(false)
  })

  it("nullable sash preserves the default order; explicit [] stays all-off", () => {
    // Never edited (null/undefined) = canonical default order = extra on.
    expect(isExtraStyleActive({ ...ON, sashOrder: null })).toBe(true)
    expect(isExtraStyleActive({ ...ON, sashOrder: undefined })).toBe(true)
    expect(isRankStyleActive({ ...ON, sashOrder: null })).toBe(true)
    // Explicit [] = everything off, never coerced back to default.
    expect(isExtraStyleActive({ ...ON, sashOrder: [] })).toBe(false)
    expect(isRankStyleActive({ ...ON, sashOrder: [] })).toBe(false)
  })

  it("genre style needs global + unsuppressed + combined-meta or year-only", () => {
    // Combined meta.
    expect(isGenreStyleActive(ON)).toBe(true)
    // Year-only still styles the shared badge.
    expect(isGenreStyleActive({ ...ON, badgeGenre: false, badgeYear: true, badgeRating: false })).toBe(true)
    // All meta off: nothing to style.
    expect(isGenreStyleActive({ ...ON, badgeGenre: false, badgeYear: false, badgeRating: false })).toBe(false)
    // Master off: nothing to style.
    expect(isGenreStyleActive({ ...ON, globalBadges: false })).toBe(false)
    // Separated rating alone does not keep the genre badge alive.
    expect(isGenreStyleActive({
      ...ON,
      badgeGenre: false,
      badgeYear: false,
      badgeRating: true,
      separateRatings: true,
      separateRatingsStyle: "column",
    })).toBe(false)
  })

  it("quality and network do not need the global switch", () => {
    expect(isQualityStyleActive({ ...ON, globalBadges: false })).toBe(true)
    expect(isQualityStyleActive({ ...ON, badgeQuality: false })).toBe(false)
    expect(isNetworkGeometryActive(ON)).toBe(true)
    expect(isNetworkGeometryActive({ ...ON, networkLogo: false })).toBe(false)
  })

  it("unknown runtime providers never disable a potentially active feature", () => {
    const flags = { ...ON, separateRatings: true, separateRatingsStyle: "column" as const }
    // Zero items at settings time: the column cannot render *now*, but the
    // style picker and the custom row stay enabled (provider may resolve).
    const displayZero = resolveSeparateDisplayState({
      badgesEnabled: true,
      badgeGenre: true,
      badgeYear: true,
      badgeRating: true,
      separateRatings: true,
      separateRatingsStyle: "column",
      sepItemCount: 0,
    })
    expect(displayZero.useSeparate).toBe(false)
    expect(isSeparateStyleActive(flags)).toBe(true)
    expect(isCustomRatingsActive(flags)).toBe(true)
    // The shared helper agrees (assumes a potential item, bottom stays exact).
    expect(availabilityDisplayState(flags).bottomActive).toBe(false)
  })

  it("Card locks apply only with scope all; effectiveFlag reads land ?? flat", () => {
    expect(isCardAllDefaults("stremio", "all")).toBe(true)
    expect(isCardAllDefaults("stremio", "ranked")).toBe(false)
    expect(isCardAllDefaults("standard", "all")).toBe(false)
    expect(isGeometryLocked("nuvio", "all")).toBe(true)
    expect(isGeometryLocked("fresh", "all")).toBe(false)
    expect(effectiveFlag(true, false, "landscape")).toBe(false)
    expect(effectiveFlag(true, null, "landscape")).toBe(true)
    expect(effectiveFlag(true, undefined, "landscape")).toBe(true)
    expect(effectiveFlag(true, false, "portrait")).toBe(true)
  })
})

/**
 * The real switches of the settings pages: turning a part off hides its
 * controls only, writes nothing before Save and keeps the tuning behind it.
 */
describe("SettingsPanel real-switch availability (both shapes, staged)", () => {
  let puts: { url: string; body: Record<string, unknown> }[]

  beforeEach(() => {
    vi.useRealTimers()
    puts = []
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1280 })
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
        const u = String(url)
        if (init?.method === "PUT" && u.includes("/api/defaults")) {
          puts.push({ url: u, body: JSON.parse(init.body as string) })
          return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) }
        }
        if (u.includes("/api/defaults/presets")) {
          return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ presets: [] }) }
        }
        if (u.includes("/api/custom-rating/test")) {
          return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ok: true, status: 200, ms: 3, ratings: [] }) }
        }
        return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) }
      }),
    )
  })

  afterEach(() => {
    vi.useFakeTimers()
  })

  function storageSnapshot(): string {
    const out: Record<string, string | null> = {}
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i)!
      if (k.includes("badgeDefaults") || k.includes("pictorium")) out[k] = localStorage.getItem(k)
    }
    return JSON.stringify(out)
  }

  function renderPanel() {
    let ctx: PosterEditorCtx | null = null
    function Probe() {
      ctx = usePosterEditor()
      return null
    }
    renderWithCtx(
      createElement(
        "div",
        null,
        createElement(SettingsPanel, { setSettingsOpen: () => {}, exportData: () => {}, importData: () => {} }),
        createElement(Probe),
      ),
    )
    // Fresh open lands on Preferenze (secondary): these tests drive the
    // primary-only controls (format target + badge defaults), so open Preset.
    openPresetPage()
    return { ctx: () => ctx as unknown as PosterEditorCtx }
  }

  function switchByName(name: string): HTMLElement {
    return screen.getByRole("switch", { name })
  }

  function ensureOn(name: string) {
    const s = switchByName(name)
    if (s.getAttribute("aria-checked") !== "true") fireEvent.click(s)
  }

  function ensureOff(name: string) {
    const s = switchByName(name)
    if (s.getAttribute("aria-checked") !== "false") fireEvent.click(s)
  }

  it.each(["portrait", "landscape"] as const)("%s: the network switch hides its controls, the staged position survives", async (shape) => {
    const { ctx } = renderPanel()
    await screen.findByTestId("presets-panel")
    const before = storageSnapshot()
    setFormatTarget(shape)
    openSettingsPage("network")
    ensureOn("ui.settingsPartNetwork")
    fireEvent.click(screen.getByRole("button", { name: "ui.anchorTL" }))
    ensureOff("ui.settingsPartNetwork")
    expect(screen.queryByTestId("network-page")).toBeNull()
    openSettingsPage("ranking")
    expect(screen.getByTestId("ranking-page")).toBeInTheDocument()
    openSettingsPage("network")
    ensureOn("ui.settingsPartNetwork")
    expect(screen.getByRole("button", { name: "ui.anchorTL" })).toHaveAttribute("aria-pressed", "true")
    expect(puts).toHaveLength(0)
    expect(storageSnapshot()).toBe(before)
    fireEvent.click(screen.getByTestId("settings-save"))
    await screen.findByText("ui.synced")
    expect(puts).toHaveLength(1)
    const saved = shape === "portrait" ? puts[0].body : puts[0].body["landscape"]
    expect(saved).toMatchObject({ networkLogo: true, networkLogoPosition: "tl" })
    if (shape === "landscape") expect(ctx().defaultNetworkLogo).toBe(true)
  })

  it("the age switch saves off without touching storage first", async () => {
    localStorage.setItem("badgeDefaults", JSON.stringify({ defaultAgeBadge: true }))
    renderPanel()
    await screen.findByTestId("presets-panel")
    const before = storageSnapshot()
    openSettingsPage("quality")
    ensureOff("ui.ageBadge")
    expect(puts).toHaveLength(0)
    expect(storageSnapshot()).toBe(before)
    fireEvent.click(screen.getByTestId("settings-save"))
    await screen.findByText("ui.synced")
    expect(puts).toHaveLength(1)
    expect(puts[0].body["ageBadge"]).toBe(false)
  })

  it("separate ratings off hides their styles; the ranking switch leaves the labels alone", async () => {
    localStorage.setItem("badgeDefaults", JSON.stringify({ defaultBadgeRating: true, defaultSeparateRatings: true }))
    renderPanel()
    await screen.findByTestId("presets-panel")
    openSettingsPage("ratings")
    ensureOn("ui.separateRatings")
    expect(screen.getAllByTestId(/^style-family-/).length).toBeGreaterThan(0)
    ensureOff("ui.separateRatings")
    expect(screen.queryAllByTestId(/^style-family-/)).toHaveLength(0)
    openSettingsPage("ranking")
    ensureOff("ui.rankingsToggle")
    expect(screen.queryByTestId("ranking-page")).toBeNull()
    openSettingsPage("labels")
    expect(screen.getAllByTestId(/^style-family-/).length).toBeGreaterThan(0)
    expect(puts).toHaveLength(0)
    fireEvent.click(screen.getByTestId("settings-save"))
    await screen.findByText("ui.synced")
    expect(puts).toHaveLength(1)
    expect(puts[0].body["separateRatings"]).toBe(false)
  })
})
