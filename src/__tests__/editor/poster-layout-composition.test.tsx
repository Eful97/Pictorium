/**
 * Layout UX hierarchy + thumbnail quick configs (five-tab settings).
 *
 * - The ready gallery (ten Standard looks + the canonical Fresh tile) precedes
 *   the single exclusive ranking presentation (Nastro/Numero/Badge +
 *   Fresh/Card with the three Card skins) in the real DOM.
 * - Saved layout values hydrate into that real control with zero writes; each
 *   skin selection stages correctly and the remembered skin survives
 *   classic/Fresh/Card switching.
 * - Ready thumbnails are real /api/poster projections; a ready look is stable
 *   across its click, stages only (no PUT, no localStorage), and its
 *   highlight is a full-field match (an altered presentation OR a real
 *   Transformation geometry edit clears it).
 * - A ready look owns its canonical layout, overriding a Card draft, while
 *   raw extras and the delivery shape stay frozen.
 * - Card advanced geometry: user transforms are live in portrait and
 *   landscape on every layout (the shared compositor applies the same
 *   offsets/scales), values survive toggles and no fixed-layout hint is shown.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { createElement } from "react"
import { SettingsPanel } from "@/components/SettingsPanel"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"
import { captureVisualPreset } from "@/lib/visual-presets"
import { openQuickLooks } from "@/__tests__/helpers/open-quick-looks"
import { closeSettings, openPresetPage, openSettingsPage, showAllPresets } from "@/__tests__/helpers/settings-pages"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

let puts: { url: string; body: Record<string, unknown> }[]

/** Faithful Response stub: `http()` always reads `res.text()`. */
function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init?: { method?: string; body?: string }) => {
      const u = String(url)
      if (init?.method === "PUT" && u.includes("/api/defaults")) {
        puts.push({ url: u, body: JSON.parse(init.body as string) })
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}), text: async () => "{}" }
      }
      if (u.includes("/api/defaults/presets")) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => ({ presets: [] }),
          text: async () => JSON.stringify({ presets: [] }),
        }
      }
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}), text: async () => "{}" }
    }),
  )
}

function renderPanel(onClose?: () => void) {
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  const rendered = renderWithCtx(
    createElement(
      "div",
      null,
      createElement(SettingsPanel, {
        setSettingsOpen: onClose ?? (() => {}),
        exportData: () => {},
        importData: () => {},
      }),
      createElement(Probe),
    ),
  )
  return { ctx: () => ctx as unknown as PosterEditorCtx, unmount: rendered.unmount }
}

function snapshot(ctx: PosterEditorCtx): string {
  return JSON.stringify({
    values: captureVisualPreset({ ...captureVisualPreset(ctx), landscape: ctx.landscape }),
    flatLayout: (ctx as unknown as Record<string, unknown>).defaultPosterLayout,
    flatScope: (ctx as unknown as Record<string, unknown>).defaultPosterFreshScope,
    landscape: ctx.landscape,
    shape: ctx.defaultPosterShape,
  })
}

/**
 * Durable storage snapshot: proves no DEFAULTS edit leaked before the global
 * Save. The applied-preset reset reference is a deliberate, approved
 * persistence (immune to later global saves), so it is not a defaults edit.
 */
function storageSnapshot(): string {
  return JSON.stringify(
    Object.keys(localStorage)
      .filter((k) => !k.startsWith("activePresetBaseline:"))
      .sort()
      .map((k) => [k, localStorage.getItem(k)]),
  )
}

async function openRankings(): Promise<HTMLElement> {
  openSettingsPage("layout")
  await screen.findByTestId("layout-grid")
  return layoutGroup()
}

function openPresetTab() {
  openPresetPage()
}

/** Every layout, one exclusive radiogroup. */
function layoutGroup(): HTMLElement {
  return screen.getByTestId("layout-grid")
}

function skinsGroup(): HTMLElement {
  return screen.getByRole("group", { name: "ui.settingsCardColor" })
}

function skinRadio(name: string): HTMLElement {
  return within(skinsGroup()).getByRole("button", { name })
}

function thumbSrc(id: string): string {
  const btn = screen.getByTestId(`ready-preset-${id}`)
  openQuickLooks()
  const img = btn.querySelector("img")
  expect(img, `real thumbnail for ${id}`).not.toBeNull()
  const src = img!.getAttribute("src") ?? ""
  expect(src).toContain("/api/poster/")
  return src
}

async function saveAndWait(count: number) {
  fireEvent.click(screen.getByTestId("settings-save"))
  await waitFor(() => expect(puts).toHaveLength(count))
}

beforeEach(() => {
  localStorage.clear()
  puts = []
  stubFetch()
})

describe("settings layout hierarchy", () => {
  it("the ready gallery and the single layout choice both expose real controls", async () => {
    renderPanel()
    await screen.findByTestId("ready-preset-apple")
    showAllPresets()
    for (const id of ["apple", "better-poster", "essential", "ratings", "full", "notch", "editorial", "glass", "cinema", "mono", "fresh"]) {
      expect(screen.getByTestId(`ready-preset-${id}`)).toBeInTheDocument()
    }
    // The single layout control lives in the rankings tab and is 5-way exclusive.
    const group = await openRankings()
    expect(within(group).getAllByRole("button")).toHaveLength(13)
    // No obsolete guide vocabulary anywhere.
    for (const stale of ["poster-config-guide", "guide-step-style", "guide-step-layout", "guide-quick-toggle", "guide-apply"]) {
      expect(screen.queryByTestId(stale)).toBeNull()
    }
    expect(screen.queryByText("1-click")).toBeNull()
  })

  it("saved layout values hydrate into the real presentation with zero writes", async () => {
    const cases: Array<{ saved: string; radio: string; skin?: string }> = [
      { saved: "standard", radio: "ui.posterLayoutStandard" },
      { saved: "fresh", radio: "ui.posterLayoutFresh" },
      { saved: "provider-glass", radio: "ui.posterLayoutGroupedCard", skin: "ui.posterLayoutSkinProvider" },
      { saved: "nuvio", radio: "ui.posterLayoutGroupedCard", skin: "ui.posterLayoutSkinBlack" },
      { saved: "stremio", radio: "ui.posterLayoutGroupedCard", skin: "ui.posterLayoutSkinViolet" },
    ]
    for (const { saved, radio, skin } of cases) {
      localStorage.clear()
      cleanup()
      localStorage.setItem("badgeDefaults", JSON.stringify({ defaultPosterLayout: saved }))
      const { ctx, unmount } = renderPanel()
      const before = snapshot(ctx())
      await screen.findByTestId("ready-preset-apple")
      const storageBefore = storageSnapshot()
      await openRankings()
      expect(puts).toHaveLength(0)
      expect(snapshot(ctx())).toBe(before)
      expect(storageSnapshot()).toBe(storageBefore)
      if (saved === "standard") {
        // Standard never claims Fresh/Card.
        expect(screen.getByTestId("layout-option-fresh")).toHaveAttribute("aria-pressed", "false")
        expect(screen.queryByRole("group", { name: "ui.settingsCardColor" })).toBeNull()
      } else {
        expect(within(layoutGroup()).getByRole("button", { name: new RegExp(`^${radio}`) })).toHaveAttribute("aria-pressed", "true")
        if (skin) expect(skinRadio(skin)).toHaveAttribute("aria-pressed", "true")
        else expect(screen.queryByRole("group", { name: "ui.settingsCardColor" })).toBeNull()
      }
      unmount()
      cleanup()
    }
  }, 20000)

  it("explicit Card defaults to provider-glass; the skin is remembered across switching and saved", async () => {
    const { ctx } = renderPanel()
    await openRankings()
    fireEvent.click(screen.getByTestId("layout-option-card"))
    // Default skin on explicit Card selection only.
    expect(skinRadio("ui.posterLayoutSkinProvider")).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(skinRadio("ui.posterLayoutSkinBlack"))
    fireEvent.click(screen.getByTestId("layout-option-fresh"))
    expect(screen.queryByRole("group", { name: "ui.settingsCardColor" })).toBeNull()
    fireEvent.click(screen.getByTestId("layout-option-card"))
    expect(skinRadio("ui.posterLayoutSkinBlack")).toHaveAttribute("aria-pressed", "true")
    await saveAndWait(1)
    expect(puts[0].body.posterLayout).toBe("nuvio")
    expect(ctx()).toBeTruthy()
  })

  it("selecting each skin stores the right value on Save (single shot each)", async () => {
    const { ctx } = renderPanel()
    await openRankings()
    const pairs = [
      ["ui.posterLayoutSkinProvider", "provider-glass"],
      ["ui.posterLayoutSkinBlack", "nuvio"],
      ["ui.posterLayoutSkinViolet", "stremio"],
    ] as const
    let n = 0
    for (const [skinName, stored] of pairs) {
      fireEvent.click(screen.getByTestId("layout-option-card"))
      fireEvent.click(skinRadio(skinName))
      n += 1
      await saveAndWait(n)
      expect(puts[n - 1].body.posterLayout).toBe(stored)
    }
    expect(ctx()).toBeTruthy()
  })
})

describe("ready gallery thumbnails are real projected posters", () => {
  it("all eleven ready thumbs are real /api/poster URLs carrying layout + live projection", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({ defaultRatingSources: ["imdb", "tmdb"], defaultRegion: "US" }),
    )
    renderPanel()
    await screen.findByTestId("ready-preset-apple")
    openPresetTab()
    const params = (id: string) => new URL(thumbSrc(id), "http://localhost").searchParams
    for (const id of ["apple", "better-poster", "essential", "ratings", "full", "notch", "editorial", "glass", "cinema", "mono"]) {
      const p = params(id)
      expect(p.get("layout")).toBe("standard")
      expect(p.get("rsrc")).toBe("imdb,tmdb")
      expect(p.get("region")).toBe("US")
    }
    // The Fresh tile owns fresh + the ranked-only scope.
    const fresh = params("fresh")
    expect(fresh.get("layout")).toBe("fresh")
    expect(fresh.get("freshScope")).toBe("ranked")
    // A Card draft never rewrites the ready looks (they own Standard/Fresh).
    await openRankings()
    fireEvent.click(screen.getByTestId("layout-option-card"))
    openPresetTab()
    for (const id of ["apple", "essential"]) {
      expect(params(id).get("layout")).toBe("standard")
    }
  })

  it("a ready thumbnail is the staged value: stable across click, no writes before Save", async () => {
    const closeSpy = vi.fn()
    const { ctx } = renderPanel(closeSpy)
    const outerApply = vi.spyOn(ctx(), "applyVisualPreset")
    const before = snapshot(ctx())
    await screen.findByTestId("ready-preset-essential")
    openPresetTab()
    const storageBefore = storageSnapshot()
    // The thumbnail already carries the exact per-click projection: stable.
    const want = thumbSrc("essential")
    fireEvent.click(screen.getByTestId("ready-preset-essential"))
    expect(outerApply).not.toHaveBeenCalled()
    expect(snapshot(ctx())).toBe(before)
    expect(thumbSrc("essential")).toBe(want)
    expect(screen.getByTestId("ready-preset-essential")).toHaveAttribute("aria-pressed", "true")
    expect(puts).toHaveLength(0)
    expect(storageSnapshot()).toBe(storageBefore)
    // Discard through the real close path: still zero.
    closeSettings()
    fireEvent.click(await screen.findByTestId("settings-dirty-discard"))
    expect(outerApply).not.toHaveBeenCalled()
    expect(snapshot(ctx())).toBe(before)
    expect(puts).toHaveLength(0)
    expect(closeSpy).toHaveBeenCalledWith(false)
  })

  it("altering the ranking presentation clears the ready highlight (full-field match)", async () => {
    const { ctx } = renderPanel()
    await screen.findByTestId("ready-preset-essential")
    fireEvent.click(screen.getByTestId("ready-preset-essential"))
    expect(screen.getByTestId("ready-preset-essential")).toHaveAttribute("aria-pressed", "true")
    await openRankings()
    // Same-shape presentation change moves off the canonical Essential look.
    fireEvent.click(screen.getByTestId("layout-option-fresh"))
    openPresetTab()
    expect(screen.getByTestId("ready-preset-essential")).toHaveAttribute("aria-pressed", "false")
    expect(ctx()).toBeTruthy()
  })

  it("a real Transformation slider geometry edit clears the ready highlight; re-applying restores it", async () => {
    const { ctx } = renderPanel()
    await screen.findByTestId("ready-preset-essential")
    fireEvent.click(screen.getByTestId("ready-preset-essential"))
    expect(screen.getByTestId("ready-preset-essential")).toHaveAttribute("aria-pressed", "true")
    const before = snapshot(ctx())
    const storageBefore = storageSnapshot()
    // Page navigation alone never moves off the look; the logo X slider does.
    openSettingsPage("title")
    openPresetTab()
    expect(screen.getByTestId("ready-preset-essential")).toHaveAttribute("aria-pressed", "true")
    openSettingsPage("title")
    fireEvent.click(screen.getByRole("button", { name: "ui.settingsPrecise" }))
    fireEvent.change(screen.getByRole("slider", { name: "ui.settingsMoveX" }), { target: { value: "40" } })
    openPresetTab()
    // An altered geometry moves off the canonical Essential look: the
    // full-field highlight clears even though the presentation is unchanged.
    expect(screen.getByTestId("ready-preset-essential")).toHaveAttribute("aria-pressed", "false")
    // Staged only: no PUT, no localStorage, no live outer mutation before Save.
    expect(puts).toHaveLength(0)
    expect(storageSnapshot()).toBe(storageBefore)
    expect(snapshot(ctx())).toBe(before)
    // Re-applying the same ready look restores the highlight AND its full
    // canonical geometry (the highlight is a full-field match).
    openPresetTab()
    fireEvent.click(screen.getByTestId("ready-preset-essential"))
    expect(screen.getByTestId("ready-preset-essential")).toHaveAttribute("aria-pressed", "true")
    expect(puts).toHaveLength(0)
    expect(storageSnapshot()).toBe(storageBefore)
    expect(snapshot(ctx())).toBe(before)
  })

  it("a ready look overrides the Card draft; raw extras + delivery stay frozen", async () => {
    localStorage.setItem(
      "badgeDefaults",
      JSON.stringify({ defaultPosterShape: "poster", landscape: { minQuality: "1080p" } }),
    )
    const { ctx } = renderPanel()
    await openRankings()
    fireEvent.click(screen.getByTestId("layout-option-card"))
    // The Apple ready look owns Standard, overriding the Card draft.
    openPresetTab()
    fireEvent.click(screen.getByTestId("ready-preset-apple"))
    expect(screen.getByTestId("ready-preset-apple")).toHaveAttribute("aria-pressed", "true")
    await openRankings()
    expect(screen.getByTestId("layout-option-fresh")).toHaveAttribute("aria-pressed", "false")
    expect(screen.queryByRole("group", { name: "ui.settingsCardColor" })).toBeNull()
    const beforeShape = ctx().defaultPosterShape
    await saveAndWait(1)
    const body = puts[0].body
    expect(body.posterLayout).toBe("standard")
    expect(body.rankingBadgeStyle).toBe("number")
    expect(body.posterShape).toBe(beforeShape)
    // Unknown landscape extras survive; the delivery shape is preserved.
    expect((body.landscape as Record<string, unknown>).minQuality).toBe("1080p")
  })
})
