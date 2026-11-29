import { describe, it, expect } from "vitest"
import { applyUppercase } from "../../lib/text-case"
import { resolvePosterRenderConfig, resolveUppercaseFlag } from "../../lib/poster-config"
import { normalizePosterCacheParams } from "../../lib/poster-runtime-cache"
import { buildPreviewUrl, buildDefaultsPreviewUrl } from "../../lib/poster-url"
import { buildStremioPosterSearchParams } from "../../lib/stremio-poster-params"

const sp = (q: string) => new URLSearchParams(q)

describe("applyUppercase", () => {
  it("is a no-op when off or for empty/nullish input", () => {
    expect(applyUppercase("Azione", false)).toBe("Azione")
    expect(applyUppercase("", true)).toBe("")
    expect(applyUppercase(null, true)).toBeNull()
    expect(applyUppercase(undefined, true)).toBeUndefined()
  })

  it("uppercases and keeps surrounding whitespace (rank-trend trailing space)", () => {
    expect(applyUppercase("Nuova stagione ", true, "it")).toBe("NUOVA STAGIONE ")
    expect(applyUppercase("Tratto da una storia vera", true, "it")).toBe("TRATTO DA UNA STORIA VERA")
  })

  it("honours the poster locale (Turkish dotted İ) and survives an invalid tag", () => {
    expect(applyUppercase("içerik", true, "tr")).toBe("İÇERİK")
    expect(applyUppercase("içerik", true, "not a locale!!")).toBe("IÇERIK")
  })
})

describe("resolveUppercaseFlag chain: query > config token > server defaults > false", () => {
  it("defaults to OFF (historic render)", () => {
    expect(resolveUppercaseFlag(sp(""), "ucaseb", undefined, undefined)).toBe(false)
  })
  it("config token beats server defaults", () => {
    expect(resolveUppercaseFlag(sp(""), "ucaseb", undefined, true)).toBe(true)
    expect(resolveUppercaseFlag(sp(""), "ucaseb", false, true)).toBe(false)
    expect(resolveUppercaseFlag(sp(""), "ucaset", true, undefined)).toBe(true)
  })
  it("explicit query 1/0 beats everything; garbage counts as absent", () => {
    expect(resolveUppercaseFlag(sp("ucaseb=0"), "ucaseb", true, true)).toBe(false)
    expect(resolveUppercaseFlag(sp("ucaset=1"), "ucaset", undefined, undefined)).toBe(true)
    expect(resolveUppercaseFlag(sp("ucaseb=yes"), "ucaseb", undefined, true)).toBe(true)
    expect(resolveUppercaseFlag(sp("ucaseb="), "ucaseb", undefined, undefined)).toBe(false)
  })
  it("the two keys are independent", () => {
    expect(resolveUppercaseFlag(sp("ucaseb=1"), "ucaset", undefined, undefined)).toBe(false)
  })
  it("is exposed by the resolved render config", () => {
    const cfg = resolvePosterRenderConfig({
      searchParams: sp("ucaseb=1&ucaset=0"),
      mapping: null,
      configOverride: null,
      sd: {},
      hasQuery: true,
      showBadges: true,
      rankingBadges: true,
      animeRank: null,
      rankingResult: null,
      finalRank: null,
    })
    expect(cfg.uppercaseBottom).toBe(true)
    expect(cfg.uppercaseTop).toBe(false)
  })
})

describe("cache key normalization", () => {
  it("keeps only explicit 1/0; anything else collapses onto absent", () => {
    for (const key of ["ucaseb", "ucaset"]) {
      expect(normalizePosterCacheParams(sp(`${key}=1`)).get(key)).toBe("1")
      expect(normalizePosterCacheParams(sp(`${key}=0`)).get(key)).toBe("0")
      expect(normalizePosterCacheParams(sp(`${key}=$RANDOM`)).has(key)).toBe(false)
      expect(normalizePosterCacheParams(sp(`${key}=`)).has(key)).toBe(false)
    }
  })
})

describe("URL transport", () => {
  const ps = {
    selected: { id: 1, media_type: "movie", poster_path: "/p.jpg" },
    previewPoster: { file_path: "/p.jpg", iso_639_1: "it", vote_average: 7.8, width: 500, height: 750 },
    selectedLogo: null,
    selectedBackdrop: null,
    logoScale: 60, logoOffsetX: 0, logoOffsetY: 0,
    backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0,
    metaInfo: { genres: [{ id: 1, name: "Action" }], voteAverage: 7.8 },
    trendRank: null, mdblistAnimeList: [],
    topEdgeColor: null, accentColor: null, autoAccentColor: null,
    lang: "it", tmdbKey: "",
  }
  const bp = {
    globalBadges: true, rankingBadges: false,
    badgeStyle: "shadow", rankingBadgeStyle: "default",
    customBadge: null,
    gradientHeight: 30, blurIntensity: 20, blurFade: 50, blurDarkness: 30, blurEnabled: true,
    topBadgeScale: 100, topBadgeOffsetX: 0, topBadgeOffsetY: 0,
    genreBadgeScale: 100, genreBadgeOffsetX: 0, genreBadgeOffsetY: 0,
    qualityBadgeScale: 100, qualityBadgeOffsetX: 0, qualityBadgeOffsetY: 0,
    networkLogoScale: 100, networkLogoOffsetX: 0, networkLogoOffsetY: 0,
  }

  it("preview URLs are always explicit (1/0) so an unsaved OFF can override a saved ON default", () => {
    const on = buildPreviewUrl(ps as never, { ...bp, uppercaseBottom: true } as never)
    expect(on).toContain("ucaseb=1")
    expect(on).toContain("ucaset=0")
    const top = buildPreviewUrl(ps as never, { ...bp, uppercaseTop: true } as never)
    expect(top).toContain("ucaseb=0")
    expect(top).toContain("ucaset=1")
    const defOn = buildDefaultsPreviewUrl({ defaultUppercaseBottom: true, defaultUppercaseTop: true })
    expect(defOn).toContain("ucaseb=1")
    expect(defOn).toContain("ucaset=1")
    const defOff = buildDefaultsPreviewUrl({})
    expect(defOff).toContain("ucaseb=0")
    expect(defOff).toContain("ucaset=0")
  })

  it("Stremio URLs emit ucaseb/ucaset=1 only when ON (existing URLs byte-identical)", () => {
    const both = buildStremioPosterSearchParams({ uppercaseBottom: true, uppercaseTop: true })
    expect(both.get("ucaseb")).toBe("1")
    expect(both.get("ucaset")).toBe("1")
    const topOnly = buildStremioPosterSearchParams({ uppercaseTop: true })
    expect(topOnly.has("ucaseb")).toBe(false)
    expect(topOnly.get("ucaset")).toBe("1")
    const off = buildStremioPosterSearchParams({ uppercaseBottom: false, uppercaseTop: false })
    expect(off.has("ucaseb")).toBe(false)
    expect(off.has("ucaset")).toBe(false)
    expect(buildStremioPosterSearchParams({}).has("ucaseb")).toBe(false)
  })
})
