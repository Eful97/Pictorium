import { describe, expect, it } from "vitest"
import { BETTER_POSTER_VISUAL_DEFAULTS } from "@/lib/default-visual-presets"
import {
  applyPersonalLandscapeIsolated,
  applyPersonalPortraitIsolated,
  captureVisualPreset,
  normalizePersonalPreset,
  personalLandscapeFlatPatch,
  personalPortraitPatch,
  visualPresetValuesSchema,
  type VisualPresetValues,
} from "@/lib/visual-presets"

const base = (): VisualPresetValues => ({ ...BETTER_POSTER_VISUAL_DEFAULTS, landscape: {} })

const owned = (): VisualPresetValues => ({
  ...base(),
  defaultRatingSources: ["imdb", "letterboxd"],
  defaultBadgeGenreShort: true,
  defaultBadgeSkipAnimationGenre: true,
  defaultBadgeSecondGenre: true,
  defaultGenreSeparator: "slash",
  defaultGenreStarTone: "mono",
  defaultUppercaseTop: true,
  defaultSeparateNativeScale: true,
  defaultUppercaseBottom: true,
  defaultGenreTopWhenFree: true,
  defaultAutoWordmark: false,
  defaultSepColor: "black",
  defaultBadgeOverflow: "hide",
  defaultPreEffects: "bg",
  defaultWatchProvidersMax: 5,
  defaultRankTrend: true,
  defaultAwardBadgeStyle: "logo",
  defaultPortraitFitEnabled: false,
  defaultLandscapeFitEnabled: false,
})

const live = (): VisualPresetValues => ({
  ...base(),
  defaultRatingSources: ["tmdb"],
  defaultBadgeGenreShort: false,
  defaultBadgeSkipAnimationGenre: false,
  defaultBadgeSecondGenre: false,
  defaultGenreSeparator: "auto",
  defaultGenreStarTone: "auto",
  defaultUppercaseTop: false,
  defaultSeparateNativeScale: false,
  defaultUppercaseBottom: false,
  defaultGenreTopWhenFree: false,
  defaultAutoWordmark: true,
  defaultSepColor: "white",
  defaultBadgeOverflow: "move",
  defaultPreEffects: "bgl",
  defaultWatchProvidersMax: 2,
  defaultRankTrend: false,
  defaultAwardBadgeStyle: "badge",
  defaultPortraitFitEnabled: true,
  defaultLandscapeFitEnabled: true,
  landscape: {},
})

const GLOBALS = [
  "defaultRatingSources", "defaultSeparateNativeScale", "defaultGenreTopWhenFree", "defaultSepColor",
  "defaultGenreSeparator", "defaultGenreStarTone",
] as const
/** Settings > Poster: personal to the space, never written by a preset apply. */
const POSTER_TAB = ["defaultUppercaseTop", "defaultUppercaseBottom", "defaultAutoWordmark", "defaultPortraitFitEnabled", "defaultLandscapeFitEnabled"] as const
/** Per-shape on the server (`land ?? flat`): flat for portrait, landscape profile for landscape. */
const SHAPE_KEYS: Record<string, string> = {
  defaultBadgeGenreShort: "badgeGenreShort",
  defaultBadgeSkipAnimationGenre: "badgeSkipAnimationGenre",
  defaultBadgeSecondGenre: "badgeSecondGenre",
  defaultBadgeOverflow: "badgeOverflow",
  defaultWatchProvidersMax: "watchProvidersMax",
  defaultPreEffects: "preEffects",
}

describe("personal preset owns global look keys", () => {
  it("schema accepts the new keys and rejects out-of-range values", () => {
    expect(visualPresetValuesSchema.safeParse(owned()).success).toBe(true)
    expect(visualPresetValuesSchema.safeParse({ ...owned(), defaultSepColor: "red" }).success).toBe(false)
    expect(visualPresetValuesSchema.safeParse({ ...owned(), defaultPreEffects: "xyz" }).success).toBe(false)
    expect(visualPresetValuesSchema.safeParse({ ...owned(), defaultWatchProvidersMax: 9 }).success).toBe(false)
    expect(visualPresetValuesSchema.safeParse({ ...owned(), defaultBadgeOverflow: "drop" }).success).toBe(false)
  })

  it("portrait apply writes every global flat and the portrait rank trend", () => {
    const next = applyPersonalPortraitIsolated(live(), owned()) as unknown as Record<string, unknown>
    const want = owned() as unknown as Record<string, unknown>
    for (const key of GLOBALS) expect(next[key], key).toEqual(want[key])
    for (const key of Object.keys(SHAPE_KEYS)) expect(next[key], key).toEqual(want[key])
    for (const key of POSTER_TAB) expect(next[key], key).toEqual((live() as unknown as Record<string, unknown>)[key])
    expect(next.defaultRankTrend).toBe(true)
    expect(next.defaultAwardBadgeStyle).toBe("logo")
    const patch = personalPortraitPatch(owned()) as unknown as Record<string, unknown>
    for (const key of GLOBALS) expect(patch, key).toHaveProperty(key)
  })

  it("landscape apply writes the globals, its own rank trend and a profile award style", () => {
    const next = applyPersonalLandscapeIsolated(live(), owned()) as unknown as Record<string, unknown>
    const want = owned() as unknown as Record<string, unknown>
    for (const key of GLOBALS) expect(next[key], key).toEqual(want[key])
    const land = next.landscape as Record<string, unknown>
    for (const [flat, prof] of Object.entries(SHAPE_KEYS)) {
      expect(land[prof], prof).toEqual(want[flat])
      expect(next[flat], `${flat} portrait flat frozen`).toEqual((live() as unknown as Record<string, unknown>)[flat])
    }
    for (const key of POSTER_TAB) expect(next[key], key).toEqual((live() as unknown as Record<string, unknown>)[key])
    expect(next.defaultRankTrendLandscape).toBe(true)
    expect(next.defaultRankTrend).toBe(false) // portrait flat untouched
    expect((next.landscape as Record<string, unknown>).awardBadgeStyle).toBe("logo")
    expect(next.defaultAwardBadgeStyle).toBe("badge") // portrait flat frozen
  })

  it("legacy presets without the new keys fill factory values, never the live look", () => {
    const legacy: Record<string, unknown> = { ...base() }
    for (const key of [
      "defaultBadgeGenreShort", "defaultBadgeSkipAnimationGenre", "defaultBadgeSecondGenre", "defaultGenreSeparator", "defaultGenreStarTone",
      "defaultSeparateNativeScale", "defaultGenreTopWhenFree", "defaultSepColor", "defaultBadgeOverflow", "defaultPreEffects",
      "defaultWatchProvidersMax", "defaultRankTrend", "defaultAwardBadgeStyle",
    ]) delete legacy[key]
    const filled = normalizePersonalPreset(legacy as unknown as VisualPresetValues) as unknown as Record<string, unknown>
    expect(filled).toMatchObject({
      defaultBadgeGenreShort: false, defaultBadgeSkipAnimationGenre: false, defaultBadgeSecondGenre: false,
      defaultGenreSeparator: "auto", defaultGenreStarTone: "auto", defaultSeparateNativeScale: false,
      defaultGenreTopWhenFree: false, defaultSepColor: "auto",
      defaultBadgeOverflow: "move", defaultPreEffects: "bgl", defaultWatchProvidersMax: 3,
      defaultRankTrend: false, defaultAwardBadgeStyle: "badge",
    })
    const next = applyPersonalPortraitIsolated(owned(), legacy as unknown as VisualPresetValues) as unknown as Record<string, unknown>
    expect(next.defaultSepColor).toBe("auto")
    expect(next.defaultBadgeGenreShort).toBe(false)
    expect(next.defaultBadgeOverflow).toBe("move")
  })

  it("sanitizes untrusted providers and pre-effects at the normalize boundary", () => {
    const hostile = { ...owned(), defaultRatingSources: ["javascript:alert(1)", "<x>"], defaultPreEffects: "lg" }
    const n = normalizePersonalPreset(hostile) as unknown as Record<string, unknown>
    expect(n.defaultRatingSources).toEqual(["imdb"])
    expect(n.defaultPreEffects).toBe("gl")
    const mixed = normalizePersonalPreset({ ...owned(), defaultRatingSources: ["IMDB", "nope", "tmdb"] }) as unknown as Record<string, unknown>
    expect(mixed.defaultRatingSources).toEqual(["imdb", "tmdb"])
  })

  it("personalLandscapeFlatPatch carries what the Presets tab must commit besides the profile", () => {
    const applied = applyPersonalLandscapeIsolated(live(), owned())
    const flat = personalLandscapeFlatPatch(applied)
    expect(flat).toMatchObject({ defaultRankTrendLandscape: true, defaultSepColor: "black", defaultGenreSeparator: "slash" })
    for (const key of POSTER_TAB) expect(flat, key).not.toHaveProperty(key)
    expect(flat).not.toHaveProperty("defaultRankTrend")
  })

  it("never captures the Poster tab: the live editor values do not enter a new preset", () => {
    const captured = captureVisualPreset({ ...owned() } as never) as unknown as Record<string, unknown>
    for (const key of POSTER_TAB) expect(captured, key).not.toHaveProperty(key)
    expect(captured.defaultGenreSeparator).toBe("slash")
    expect(captured).not.toHaveProperty("defaultLogoShadow")
  })

  it("never writes credentials, custom-rating endpoints, region, tags or networks", () => {
    const next = applyPersonalPortraitIsolated(live(), owned()) as unknown as Record<string, unknown>
    for (const key of ["defaultCustomRatingEndpoint", "defaultCustomRatingApiKeyHeader", "defaultRegion", "defaultWatchRegion", "defaultDisabledContentTags", "defaultDisabledNetworks"]) {
      expect(visualPresetValuesSchema.shape, key).not.toHaveProperty(key)
      expect(next, key).not.toHaveProperty(key)
    }
  })
})
