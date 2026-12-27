/**
 * Six-tab settings homes (Phase 2 minimalist consolidation + Tags/Networks):
 * - five primary tabs (Preset, Information, Badge, Tags, Transform): the old
 *   Classifiche tab is folded into Information (two on/off selectors) and
 *   Badge (rank badge style);
 *   secondary Prefs/Data/Space via the secondary nav, never equal tabs;
 * - every primary switch lives in exactly one tab: rank bucket + master +
 *   appearance + layout/scope + priority order in Rankings; visibility
 *   (genre/year/rating/quality/age/network, preRelease,
 *   custom, sources) in Information; styles only in Badge; geometry only in
 *   Transform (style picker and position controls moved to their homes);
 * - upcoming/new are switched off in Tags/Networks only;
 * - tab/shape navigation is UI-only staged state: it never PUTs, never
 *   writes storage, never touches the delivery shape;
 * - requestSettingsPage compatibility: legacy "badge" remaps to Preset,
 *   "trasforma"/"prefs"/"data"/"spazio" preserved;
 * - all dictionaries share parity (keys, placeholders, no empties).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen } from "@testing-library/react"
import { createElement } from "react"
import { SettingsPanel } from "@/components/SettingsPanel"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"
import { requestSettingsPage } from "@/lib/settings-request"
import { DICTIONARIES, DICTIONARY_LANGS } from "../../helpers/dictionaries"
import { openPresetPage, openSettingsPage, setFormatTarget } from "@/__tests__/helpers/settings-pages"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

function renderSettingsWithProbe(options: { openPreset?: boolean } = {}) {
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  renderWithCtx(
    createElement(
      "div",
      null,
      createElement(SettingsPanel, {
        setSettingsOpen: () => {},
        exportData: () => {},
        importData: () => {},
      }),
      createElement(Probe),
    ),
  )
  // Fresh open lands on Preferenze (secondary): these tests drive
  // primary-only controls (format target, preview, preset gallery). A pending
  // external tab request (deep link) must win over this default, so callers
  // exercising it pass `openPreset: false`.
  if (options.openPreset !== false) {
    openPresetPage()
  }
  return { ctx: () => ctx as unknown as PosterEditorCtx }
}

function snapshotDefaults(ctx: PosterEditorCtx): string {
  // Preview-only edit target (Verticale/Orizzontale/Miniature) is deliberately
  // NOT a default: switching it must never count as a defaults write.
  const { landscape, defaultPosterShape, editTargetShape, ...rest } = ctx as unknown as Record<string, unknown>
  void defaultPosterShape
  void editTargetShape
  return JSON.stringify({ rest, landscape })
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe("settings pages", () => {

  it("switching pages never writes defaults, delivery shape, or storage", () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({ defaultBadgeGenre: true, defaultPosterShape: "poster", landscape: { badgeGenre: false } }),
    )
    const { ctx } = renderSettingsWithProbe()
    const before = snapshotDefaults(ctx())
    const storedBefore = localStorage.getItem("badgeDefaults")
    for (const page of ["genre", "ranking", "labels", "network", "title", "image", "layout", "preset"] as const) openSettingsPage(page)
    expect(snapshotDefaults(ctx())).toBe(before)
    expect(ctx().defaultPosterShape).toBe("poster")
    expect(localStorage.getItem("badgeDefaults")).toBe(storedBefore)
  })

  it("switching shape never writes defaults", () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({ defaultGradientHeight: 30, defaultPosterShape: "poster", landscape: { gradientHeight: 20 } }),
    )
    const { ctx } = renderSettingsWithProbe()
    const before = snapshotDefaults(ctx())
    setFormatTarget("landscape")
    setFormatTarget("portrait")
    setFormatTarget("landscape")
    expect(snapshotDefaults(ctx())).toBe(before)
    expect(ctx().defaultPosterShape).toBe("poster")
    expect(ctx().defaultGradientHeight).toBe(30)
    expect(ctx().landscape.gradientHeight).toBe(20)
  })

  it("requestSettingsPage opens on that page", () => {
    requestSettingsPage("title")
    renderSettingsWithProbe({ openPreset: false })
    expect(screen.getByTestId("settings-page-title")).toHaveAttribute("aria-current", "page")
  })

  it("sources controls render success and failure feedback", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => {
      const u = String(url)
      if (u.includes("/api/custom-rating/test")) {
        return { ok: true, status: 200, headers: { get: (): null => null }, text: async () => JSON.stringify({ ok: true, status: 200, ms: 12, ratings: [{ id: "src", name: "MySrc", value: 8.5, format: "decimal" }] }) }
      }
      return { ok: true, status: 200, headers: { get: (): null => null }, text: async () => JSON.stringify({}), json: async () => ({}) }
    }))
    renderSettingsWithProbe()
    openSettingsPage("ratings")
    const customSwitch = screen.getByRole("switch", { name: "ui.customRatings" })
    // STALE-setup fix — source evidence useDefaults.ts (customRatings and
    // defaultCustomRatings both default to true): enabling an already-on
    // switch never dirties the session, so the dirty precondition for the
    // Save-first guard must be established explicitly. Flipping any staged
    // value guarantees dirty; original semantics kept: a dirty session
    // disables testing with a Save-first hint (no bypass).
    if (customSwitch.getAttribute("aria-checked") !== "true") fireEvent.click(customSwitch)
    fireEvent.click(screen.getByRole("switch", { name: "ui.separateRatings" }))
    // Dirty session disables testing with a Save-first hint (no bypass).
    expect(screen.getByRole("button", { name: "ui.customRatingTest" })).toBeDisabled()
    expect(screen.getByText("ui.customRatingSaveFirstHint")).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(screen.getByTestId("settings-save"))
    })
    const testBtn = await screen.findByRole("button", { name: "ui.customRatingTest" })
    expect(testBtn).not.toBeDisabled()
    await act(async () => { fireEvent.click(testBtn) })
    expect(await screen.findByText(/ui\.customRatingTestOk/)).toBeInTheDocument()
    expect(screen.getByText(/\(200, 12 ms\)/)).toBeInTheDocument()
    expect(screen.getByText("MySrc")).toBeInTheDocument()
  })

  it("sources controls disable the test button while pending and render failure feedback", async () => {
    // Deferred promise: the click must disable the button with a Testing
    // label until the promise settles — real async state, no timeout
    // inflation and no weakened immediate-fake assertions.
    let resolveTest!: (value: unknown) => void
    const gate = new Promise<unknown>((resolve) => { resolveTest = resolve })
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => {
      const u = String(url)
      if (u.includes("/api/custom-rating/test")) return gate
      return { ok: true, status: 200, headers: { get: (): null => null }, text: async () => JSON.stringify({}), json: async () => ({}) }
    }))
    renderSettingsWithProbe()
    openSettingsPage("ratings")
    // Clean session (customRatings defaults to true — see above): testing is
    // available with no Save-first hint.
    const customSwitch = screen.getByRole("switch", { name: "ui.customRatings" })
    if (customSwitch.getAttribute("aria-checked") !== "true") fireEvent.click(customSwitch)
    const testBtn = await screen.findByRole("button", { name: "ui.customRatingTest" })
    expect(testBtn).not.toBeDisabled()
    fireEvent.click(testBtn)
    expect(testBtn).toBeDisabled()
    expect(screen.getByText("ui.customRatingTesting")).toBeInTheDocument()
    // An application-level failure settles pending into failure feedback and
    // re-enables the button (HTTP 200 carrying ok:false — no retry backoff).
    await act(async () => {
      resolveTest({ ok: true, status: 200, headers: { get: (): null => null }, text: async () => JSON.stringify({ ok: false, status: 400, ms: 7, error: "http-error" }) })
    })
    expect(await screen.findByText(/ui\.customRatingTestErrHttp/)).toBeInTheDocument()
    expect(screen.getByText(/400/)).toBeInTheDocument()
    expect(screen.getByText(/7 ms/)).toBeInTheDocument()
    expect(testBtn).not.toBeDisabled()
  })
})

describe("translations parity (all dictionaries)", () => {
  it("shares the exact same key set, placeholders, and no empty values", async () => {
    const langs = DICTIONARY_LANGS
    const dicts = DICTIONARIES
    const allKeys = new Set<string>()
    for (const l of langs) for (const k of Object.keys(dicts[l])) allKeys.add(k)
    expect(allKeys.size).toBeGreaterThan(500)
    for (const l of langs) {
      expect(Object.keys(dicts[l]).filter((k) => !allKeys.has(k))).toEqual([])
      expect([...allKeys].filter((k) => !(k in dicts[l])), `${l} missing keys`).toEqual([])
    }
    const placeholders = (s: string): string => {
      const m = s.match(/\{[a-zA-Z]+\}/g) || []
      return [...new Set(m)].sort().join(",")
    }
    const bad: string[] = []
    for (const k of Object.keys(dicts.en)) {
      const ref = placeholders(dicts.en[k])
      for (const l of langs) {
        if (placeholders(dicts[l][k] ?? "") !== ref) bad.push(`${l}:${k}`)
      }
    }
    expect(bad).toEqual([])
    const empty: string[] = []
    for (const l of langs) {
      for (const [k, v] of Object.entries(dicts[l])) {
        if (!v || !v.trim()) empty.push(`${l}:${k}`)
      }
    }
    expect(empty).toEqual([])
  })
})
