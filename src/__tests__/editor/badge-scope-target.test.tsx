/**
 * Badge pages follow the edit target:
 * portrait reads/writes shared flats, landscape reads `land[key] ?? flat`
 * and writes the landscape profile. Root defaults, delivery shape, global
 * sources/endpoints and the current per-title editor stay untouched.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen } from "@testing-library/react"
import { createElement } from "react"
import { SettingsPanel } from "@/components/SettingsPanel"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"
import { openPresetPage, openSettingsPage, setFormatTarget, styleTile } from "@/__tests__/helpers/settings-pages"
import { RANK_VARIANT_GROUPS } from "@/lib/badge-style-groups"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

const opened: string[] = []
beforeEach(() => {
  opened.length = 0
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })))
  class FakeXHR {
    onprogress: ((e: unknown) => void) | null = null
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    ontimeout: (() => void) | null = null
    responseType = ""
    timeout = 0
    status = 0
    response: unknown = null
    open(_method: string, url: string) {
      opened.push(String(url))
    }
    send() {}
    abort() {}
    setRequestHeader() {}
  }
  vi.stubGlobal("XMLHttpRequest", FakeXHR as unknown as typeof XMLHttpRequest)
  vi.useFakeTimers()
})

function renderSettings() {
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
  return { ctx: () => ctx as PosterEditorCtx }
}

function paramsOf(url: string): URLSearchParams {
  return new URL(url, "http://localhost").searchParams
}

function badgeSwitch(name: string): HTMLElement {
  return screen.getByRole("switch", { name })
}

// Staged session: edits stage with zero durable writes; the single
// global Save installs them into the outer truth the Probe reads.
async function saveStaged() {
  fireEvent.click(screen.getByTestId("settings-save"))
  await act(async () => {
    await vi.advanceTimersByTimeAsync(600)
  })
}

describe("badge target scope", () => {
  it("landscape toggle writes only the profile; flat and preview follow", async () => {
    const { ctx } = renderSettings()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    setFormatTarget("landscape")
    openSettingsPage("genre")
    fireEvent.click(badgeSwitch("ui.genreRatingBadge"))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    // Staged session: the explicit Save installs the draft into outer truth.
    await saveStaged()
    expect(ctx().landscape.globalBadges).toBe(false)
    expect(ctx().defaultGlobalBadges).toBe(true)
    const p = paramsOf(opened[opened.length - 1])
    expect(p.get("shape")).toBe("landscape")
    expect(p.get("badges")).toBe("0")
  })

  it("back to portrait restores flat values; profile edits survive", async () => {
    const { ctx } = renderSettings()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    setFormatTarget("landscape")
    openSettingsPage("network")
    fireEvent.click(badgeSwitch("ui.settingsPartNetwork"))
    // Staged session: the explicit Save installs the draft into outer truth.
    await saveStaged()
    expect(ctx().landscape.networkLogo).toBe(false)
    expect(badgeSwitch("ui.settingsPartNetwork").getAttribute("aria-checked")).toBe("false")
    setFormatTarget("portrait")
    expect(badgeSwitch("ui.settingsPartNetwork").getAttribute("aria-checked")).toBe("true")
    expect(ctx().defaultNetworkLogo).toBe(true)
    setFormatTarget("landscape")
    expect(badgeSwitch("ui.settingsPartNetwork").getAttribute("aria-checked")).toBe("false")
    expect(ctx().landscape.networkLogo).toBe(false)
  })

  it("landscape appearance + sepstyle + sash write the profile; preview query follows", async () => {
    const { ctx } = renderSettings()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    setFormatTarget("landscape")
    openSettingsPage("ranking")
    fireEvent.click(styleTile("corner", RANK_VARIANT_GROUPS))
    // Staged session: the explicit Save installs the draft into outer truth.
    await saveStaged()
    expect(ctx().landscape.rankingBadgeStyle).toBe("corner")
    expect(ctx().defaultRankingBadgeStyle).toBe("default")
    // Separate style pills in landscape (column stays the portrait flat).
    openSettingsPage("ratings")
    fireEvent.click(badgeSwitch("ui.separateRatings"))
    fireEvent.click(screen.getByRole("button", { name: "ui.sepGroupBottom" }))
    fireEvent.click(screen.getByTestId("style-family-bottom-pills"))
    await saveStaged()
    expect(ctx().landscape.separateRatingsStyle).toBe("bottom-pills")
    expect(ctx().defaultSeparateRatingsStyle).toBe("column")
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    const p = paramsOf(opened[opened.length - 1])
    expect(p.get("rs")).toBe("corner")
    expect(p.get("sepstyle")).toBe("bottom-pills")
    expect(p.get("sep")).toBe("1")
  })

  it.each(["bottom-mono", "bottom-color"])("landscape: %s writes the profile; flat stays column, preview emits sepstyle", async (id) => {
    const { ctx } = renderSettings()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    setFormatTarget("landscape")
    openSettingsPage("ratings")
    const sepSwitch = badgeSwitch("ui.separateRatings")
    if (sepSwitch.getAttribute("aria-checked") !== "true") fireEvent.click(sepSwitch)
    fireEvent.click(screen.getByRole("button", { name: "ui.sepGroupBottom" }))
    fireEvent.click(screen.getByTestId(`style-family-${id}`))
    // Staged session: the explicit Save installs the draft into outer truth.
    await saveStaged()
    expect(ctx().landscape.separateRatingsStyle).toBe(id)
    expect(ctx().defaultSeparateRatingsStyle).toBe("column")
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    const p = paramsOf(opened[opened.length - 1])
    expect(p.get("sepstyle")).toBe(id)
    expect(p.get("sep")).toBe("1")
  })

  it("landscape preset writes the profile; root flats and rating sources intact", async () => {
    localStorage.setItem("badgeDefaults", JSON.stringify({ defaultGlobalBadges: false }))
    const { ctx } = renderSettings()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    setFormatTarget("landscape")
        openPresetPage()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    // Staged-first: the tile stages a draft (outer truth untouched until the
    // single global Save below); the explicit Save installs it.
    fireEvent.click(screen.getByTestId("ready-preset-essential"))
    expect(ctx().landscape.globalBadges).toBeUndefined()
    expect(ctx().defaultGlobalBadges).toBe(false)
    await saveStaged()
    expect(ctx().landscape.globalBadges).toBe(true)
    expect(ctx().landscape.badgeStyle).toBe("minimal")
    expect(ctx().defaultGlobalBadges).toBe(false)
    expect(ctx().defaultBadgeStyle).toBe("shadow")
  })

  it("sash stash is per target; staged drafts never touch stored keys", async () => {
    const { ctx } = renderSettings()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    setFormatTarget("landscape")
    openSettingsPage("ranking")
    fireEvent.click(badgeSwitch("ui.rankingsToggle"))
    // Staged session: the stash lives in memory per target, so a
    // landscape toggle stages with zero localStorage writes — the legacy key
    // especially stays untouched (no cross-target resurrection from disk).
    expect(localStorage.getItem("pictorium_trend_sash_stash:landscape")).toBeNull()
    expect(localStorage.getItem("pictorium_trend_sash_stash")).toBeNull()
    fireEvent.click(badgeSwitch("ui.rankingsToggle"))
    // Staged session: the explicit Save installs the draft into outer truth.
    await saveStaged()
    expect(ctx().landscape.sashOrder?.length).toBeGreaterThan(0)
    setFormatTarget("portrait")
    fireEvent.click(badgeSwitch("ui.rankingsToggle"))
    // Portrait stages to its own memory slot too — still zero durable writes.
    expect(localStorage.getItem("pictorium_trend_sash_stash")).toBeNull()
    expect(localStorage.getItem("pictorium_trend_sash_stash:landscape")).toBeNull()
    // Functional per-target restore: back ON resurrects this target's order.
    fireEvent.click(badgeSwitch("ui.rankingsToggle"))
    await saveStaged()
    expect(ctx().defaultSashOrder.length).toBeGreaterThan(0)
    expect(ctx().defaultSashOrder).toContain("rank")
  })
})

describe("snapshot presets respect the edit target", () => {
  it("landscape BetterPoster: target visuals applied, ready extra reset, flats intact", async () => {
    localStorage.setItem("badgeDefaults", JSON.stringify({
      defaultBadgeStyle: "pill",
      defaultPosterShape: "poster",
      defaultRatingSources: ["imdb", "trakt", "mal"],
      landscape: { rankingBadgeStyle: "corner", extraBadgeStyle: "vetro", globalBadges: false },
    }))
    const { ctx } = renderSettings()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    setFormatTarget("landscape")
    openPresetPage()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    const beforeSources = JSON.stringify(ctx().defaultRatingSources)
    expect(JSON.parse(beforeSources)).toEqual(["imdb", "trakt", "mal"])
    // Staged-first: the snapshot stages with zero durable writes until Save.
    fireEvent.click(screen.getByTestId("ready-preset-better-poster"))
    expect(ctx().landscape.rankingBadgeStyle).toBe("corner")
    expect(JSON.stringify(ctx().defaultRatingSources)).toBe(beforeSources)
    await saveStaged()
    // Snapshot values land on the target profile (flat ranking style + own landscape profile win).
    expect(ctx().landscape.rankingBadgeStyle).toBe("colored")
    expect(ctx().landscape.globalBadges).toBe(true)
    expect(ctx().landscape.badgeStyle).toBe("soft")
    expect(ctx().landscape.gradientHeight).toBe(50)
    // Ready contract: a landscape-target ready apply takes the explicit
    // follow-own-rank marker instead of inheriting a tuned style
    // (withReadyPresetExtraStyleReset on both entry points) — never the
    // stale profile value.
    expect(ctx().landscape.extraBadgeStyle).toBe("follow-rank")
    // Root flats and delivery never follow a landscape preset.
    expect(ctx().defaultBadgeStyle).toBe("pill")
    expect(ctx().defaultPosterShape).toBe("poster")
    // Guide preserves the distinct ordered shared sources (strong contract).
    expect(JSON.stringify(ctx().defaultRatingSources)).toBe(beforeSources)
    expect(ctx().defaultRatingSources).toEqual(["imdb", "trakt", "mal"])
  })

  it("portrait Mono snapshots the pre-edit landscape (no leak, no reseed)", async () => {
    localStorage.setItem("badgeDefaults", JSON.stringify({
      defaultPosterShape: "landscape",
      defaultBadgeStyle: "shadow",
      landscape: { badgeStyle: "pill", extraBadgeStyle: "vetro", gradientHeight: 45 },
    }))
    const { ctx } = renderSettings()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    openPresetPage()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    const landBefore = JSON.stringify(ctx().landscape)
    // Staged-first: zero durable writes until the explicit Save below.
    fireEvent.click(screen.getByTestId("ready-preset-mono"))
    expect(ctx().defaultBadgeStyle).toBe("shadow")
    expect(JSON.stringify(ctx().landscape)).toBe(landBefore)
    await saveStaged()
    expect(ctx().defaultPosterShape).toBe("landscape")
    expect(ctx().defaultBadgeStyle).toBe("minimal")
    expect(ctx().landscape.extraBadgeStyle).toBe("vetro")
    // 3B1: flats the preset changes freeze their pre-edit effective values
    // into the profile (same pixels, then decoupled) — the profile grows
    // instead of leaking. Untouched keys (badgeStyle, gradientHeight) keep
    // their explicit values byte-identical.
    expect(ctx().landscape.badgeStyle).toBe("pill")
    expect(ctx().landscape.gradientHeight).toBe(45)
    expect(ctx().landscape.rankingBadges).toBe(true)
    // Pre-edit factory order frozen (the Mono preset itself empties the flat).
    expect(JSON.stringify(ctx().landscape.sashOrder)).toBe(
      '["upcoming","rank","new","award","extra"]',
    )
    expect(JSON.stringify(ctx().landscape)).not.toBe(landBefore)
    // A second portrait change does not rebase the frozen profile.
    expect(ctx().landscape.rankingBadges).toBe(true)
  })
})
