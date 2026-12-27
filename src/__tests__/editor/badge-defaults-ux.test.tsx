/**
 * T5a defaults UX: Classifica vs Informazioni vs Valutazioni vs Qualita.
 * - Rank toggle is a surgical sashOrder bucket (never the rankingBadges master).
 * - Single rank appearance (Nastro/Numero/Badge) writes canonical rs+ribbon;
 *   no duplicated ribbon switch lives in the Classifica card.
 * - Extra style (xbs) is independent from rs; null legacy is never migrated
 *   on mount/read (inherited hint shown); the first user rank change freezes
 *   the legacy extra look into xbs so extras keep their pixels.
 * - Landscape edits touch only the profile; delivery shape + portrait flats
 *   stay intact. Priorities (sash order) survive master off/on.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act } from "@testing-library/react"
import { createElement } from "react"
import { DefaultsPosterPreview } from "@/components/settings/DefaultsPosterPreview"
import {
  resolveRankingAppearance,
  resolveRankVariant,
  resolveRibbonVariant,
  rankingAppearanceValue,
  rankVariantValue,
  ribbonVariantValue,
  legacyExtraStyleForRank,
} from "@/components/RankingAppearanceSelector"
import { resolvePosterRenderConfig, type PosterRenderConfigInput } from "@/lib/poster-config"
import { renderWithCtx } from "@/__tests__/test-utils"
import { DICTIONARIES, DICTIONARY_LANGS } from "../helpers/dictionaries"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })))
  vi.useFakeTimers()
})

describe("single rank appearance", () => {

  it("pure mapping helpers stay canonical (renderer truth)", () => {
    // Ribbon styles (netflix/netflix-color/colored) read Nastro with the
    // ribbon on — colored included — and Badge with it off.
    expect(resolveRankingAppearance({ rankingBadgeStyle: "default", ribbonEnabled: true })).toBe("nastro")
    expect(resolveRankingAppearance({ rankingBadgeStyle: "default", ribbonEnabled: false })).toBe("badge")
    expect(resolveRankingAppearance({ rankingBadgeStyle: "netflix", ribbonEnabled: true })).toBe("nastro")
    expect(resolveRankingAppearance({ rankingBadgeStyle: "netflix", ribbonEnabled: false })).toBe("badge")
    expect(resolveRankingAppearance({ rankingBadgeStyle: "netflix-color", ribbonEnabled: true })).toBe("nastro")
    expect(resolveRankingAppearance({ rankingBadgeStyle: "netflix-color", ribbonEnabled: false })).toBe("badge")
    expect(resolveRankingAppearance({ rankingBadgeStyle: "colored", ribbonEnabled: true })).toBe("nastro")
    expect(resolveRankingAppearance({ rankingBadgeStyle: "colored", ribbonEnabled: false })).toBe("badge")
    expect(resolveRankingAppearance({ rankingBadgeStyle: "number", ribbonEnabled: false })).toBe("numero")
    expect(resolveRankingAppearance({ rankingBadgeStyle: "pill", ribbonEnabled: false })).toBe("badge")
    expect(resolveRankingAppearance({ rankingBadgeStyle: "corner", ribbonEnabled: true })).toBe("badge")
    expect(rankingAppearanceValue("nastro")).toEqual({ rankingBadgeStyle: "netflix", ribbonEnabled: true })
    expect(rankingAppearanceValue("numero")).toEqual({ rankingBadgeStyle: "number", ribbonEnabled: true })
    expect(rankingAppearanceValue("badge")).toEqual({ rankingBadgeStyle: "pill", ribbonEnabled: true })
    // Variant reads: explicit centered styles read themselves, legacy
    // ribbon-shaped/default values read standard (never a false pill).
    expect(resolveRankVariant("pill")).toBe("pill")
    expect(resolveRankVariant("colored")).toBe("colored")
    expect(resolveRankVariant("bordo")).toBe("bordo")
    expect(resolveRankVariant("vetro")).toBe("vetro")
    expect(resolveRankVariant("corner")).toBe("corner")
    expect(resolveRankVariant("default")).toBe("standard")
    expect(resolveRankVariant("netflix")).toBe("standard")
    expect(resolveRankVariant("netflix-color")).toBe("standard")
    expect(resolveRankVariant(null)).toBe("standard")
    // Variant writes: colored/standard switch the ribbon off (otherwise the
    // renderer would raise the Nastro); opaque centered variants keep it on.
    expect(rankVariantValue("pill")).toEqual({ rankingBadgeStyle: "pill", ribbonEnabled: true })
    expect(rankVariantValue("bordo")).toEqual({ rankingBadgeStyle: "bordo", ribbonEnabled: true })
    expect(rankVariantValue("vetro")).toEqual({ rankingBadgeStyle: "vetro", ribbonEnabled: true })
    expect(rankVariantValue("corner")).toEqual({ rankingBadgeStyle: "corner", ribbonEnabled: true })
    expect(rankVariantValue("colored")).toEqual({ rankingBadgeStyle: "colored", ribbonEnabled: false })
    expect(rankVariantValue("standard")).toEqual({ rankingBadgeStyle: "default", ribbonEnabled: false })
    // Legacy extra look frozen bitmap-equivalently.
    expect(legacyExtraStyleForRank("default")).toBe("default")
    expect(legacyExtraStyleForRank("netflix")).toBe("default")
    expect(legacyExtraStyleForRank("number")).toBe("corner")
    expect(legacyExtraStyleForRank("pill")).toBe("pill")
  })
})

describe("roundtrip UI -> resolvePosterRenderConfig (rank present)", () => {
  function effective(rs: string, ribbon: boolean): { style: string; accent: boolean } {
    const input: PosterRenderConfigInput = {
      searchParams: new URLSearchParams({ rank: "3" }),
      mapping: null,
      configOverride: null,
      sd: { rankingBadgeStyle: rs as never, ribbonEnabled: ribbon },
      hasQuery: true,
      showBadges: true,
      rankingBadges: true,
      animeRank: null,
      rankingResult: null,
      finalRank: null,
    }
    const r = resolvePosterRenderConfig(input)
    return { style: r.rankingBadgeStyle, accent: r.rankingBadgeAccent }
  }

  it("every appearance writes an effective style that matches what it shows", () => {
    // Nastro -> satin ribbon; Numero -> standalone numeral.
    expect(effective(...Object.values(rankingAppearanceValue("nastro")) as [string, boolean])).toEqual({ style: "netflix", accent: false })
    expect(effective(...Object.values(rankingAppearanceValue("numero")) as [string, boolean])).toEqual({ style: "number", accent: false })
    // Badge variants -> centered plates; colored keeps the accent tint.
    expect(effective(...Object.values(rankVariantValue("pill")) as [string, boolean])).toEqual({ style: "pill", accent: false })
    expect(effective(...Object.values(rankVariantValue("bordo")) as [string, boolean])).toEqual({ style: "bordo", accent: false })
    expect(effective(...Object.values(rankVariantValue("vetro")) as [string, boolean])).toEqual({ style: "vetro", accent: false })
    expect(effective(...Object.values(rankVariantValue("corner")) as [string, boolean])).toEqual({ style: "corner", accent: false })
    expect(effective(...Object.values(rankVariantValue("colored")) as [string, boolean])).toEqual({ style: "default", accent: true })
    expect(effective(...Object.values(rankVariantValue("standard")) as [string, boolean])).toEqual({ style: "default", accent: false })
  })

  it("legacy pairs resolve without writes (colored + ribbon reads Nastro)", () => {
    expect(effective("default", true)).toEqual({ style: "netflix", accent: false })
    expect(effective("default", false)).toEqual({ style: "default", accent: false })
    expect(effective("netflix", true)).toEqual({ style: "netflix", accent: false })
    expect(effective("netflix", false)).toEqual({ style: "default", accent: false })
    expect(effective("netflix-color", true)).toEqual({ style: "netflix-color", accent: false })
    expect(effective("netflix-color", false)).toEqual({ style: "default", accent: false })
    expect(effective("colored", true)).toEqual({ style: "colored", accent: false })
    expect(effective("colored", false)).toEqual({ style: "default", accent: true })
  })
})

describe("extra/category gating (independent from the genre master)", () => {

  it("preview extra rendering is unaffected by the genre master", async () => {
    const opened: string[] = []
    class FakeXHR {
      onload: (() => void) | null = null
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
    localStorage.setItem("badgeDefaults", JSON.stringify({ defaultExtraBadgeStyle: "corner", defaultGlobalBadges: false }))
    renderWithCtx(createElement(DefaultsPosterPreview, { previewShape: "portrait" }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(opened.length).toBeGreaterThan(0)
    expect(new URL(opened[opened.length - 1]).searchParams.get("xbs")).toBe("corner")
    // Config level: the effective extra style ignores the genre master.
    const r = resolvePosterRenderConfig({
      searchParams: new URLSearchParams(),
      mapping: null,
      configOverride: null,
      sd: { globalBadges: false, rankingBadges: true, extraBadgeStyle: "corner" },
      hasQuery: true,
      showBadges: false,
      rankingBadges: true,
      animeRank: null,
      rankingResult: null,
      finalRank: null,
    })
    expect(r.extraBadgeStyle).toBe("corner")
  })
})

describe("nastro standard/colorato (U1)", () => {
  function effective(rs: string, ribbon: boolean): { style: string; accent: boolean } {
    const input: PosterRenderConfigInput = {
      searchParams: new URLSearchParams({ rank: "3" }),
      mapping: null,
      configOverride: null,
      sd: { rankingBadgeStyle: rs as never, ribbonEnabled: ribbon },
      hasQuery: true,
      showBadges: true,
      rankingBadges: true,
      animeRank: null,
      rankingResult: null,
      finalRank: null,
    }
    const r = resolvePosterRenderConfig(input)
    return { style: r.rankingBadgeStyle, accent: r.rankingBadgeAccent }
  }

  it("pure ribbon helpers stay canonical (renderer truth)", () => {
    // Only explicit colored reads Colorato; netflix + legacy default +
    // legacy netflix-color read Standard (no migration, stored value kept).
    expect(resolveRibbonVariant("colored")).toBe("colored")
    expect(resolveRibbonVariant("netflix")).toBe("standard")
    expect(resolveRibbonVariant("netflix-color")).toBe("standard")
    expect(resolveRibbonVariant("default")).toBe("standard")
    expect(resolveRibbonVariant(null)).toBe("standard")
    // Canonical writes: Standard rs=netflix, Colorato rs=colored, ribbon on.
    expect(ribbonVariantValue("standard")).toEqual({ rankingBadgeStyle: "netflix", ribbonEnabled: true })
    expect(ribbonVariantValue("colored")).toEqual({ rankingBadgeStyle: "colored", ribbonEnabled: true })
  })

  it("ribbon variants roundtrip through the actual render config", () => {
    // Standard -> satin ribbon; Colorato -> accent ribbon (accent comes from
    // the scene/accent color at render time, not from a new param).
    expect(effective(...Object.values(ribbonVariantValue("standard")) as [string, boolean])).toEqual({ style: "netflix", accent: false })
    expect(effective(...Object.values(ribbonVariantValue("colored")) as [string, boolean])).toEqual({ style: "colored", accent: false })
  })

  it("u1 i18n (tutte le lingue): ribbon group + options reuse existing keys", async () => {
    const langs = DICTIONARY_LANGS
    const mods = langs.map((l) => DICTIONARIES[l])
    const keys = ["ui.ribbon","ui.qbsStandard","ui.colored"] as const
    mods.forEach((mod, i) => {
      const dict = mod
      for (const key of keys) {
        expect(dict[key]?.trim(), `${langs[i]}:${key}`).toBeTruthy()
      }
    })
  })
})
