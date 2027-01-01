/**
 * `genreTopWhenFree` (query `gtop`): portrait Standard only — with no top
 * badge painted the genre/rating badge takes the top slot; otherwise (option
 * off, a top badge present, `corners`) it stays at the bottom.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import sharp from "sharp"
import { generatePosterBuffer, type GenerationInput } from "@/lib/poster-service"
import { STD_W, STD_H } from "@/lib/poster-render-helpers"
import type { ServerDefaults } from "@/lib/server-defaults"
import type { BadgeGeometryReport } from "@/lib/badge-layout"
import type { WikidataResult } from "@/lib/awards"

async function genreFamily(overrides: Partial<GenerationInput>): Promise<{ top: number } | null | undefined> {
  const { families } = await geometry(overrides)
  return families.genre
}

async function genreTop(overrides: Partial<GenerationInput>): Promise<{ top: number; kind: BadgeGeometryReport["kind"] }> {
  const report = await geometry(overrides)
  expect(report.families.genre).toBeTruthy()
  return { top: report.families.genre!.top, kind: report.kind }
}

async function geometry(overrides: Partial<GenerationInput>): Promise<BadgeGeometryReport> {
  const posterBuf = await sharp({ create: { width: STD_W, height: STD_H, channels: 3, background: "#101010" } }).jpeg().toBuffer()
  let geo: BadgeGeometryReport | null = null
  await generatePosterBuffer({
    posterBuf, logoFetch: null, backdropFetch: null,
    backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0,
    blurEnabled: false, blurHeight: 50, blurIntensity: 10, blurFade: 10, blurDarkness: 0,
    badgesEnabled: true, rankingEnabled: true,
    genreName: "Drama", voteAverage: 7.5, year: "2024",
    badgeStyle: "pill", rankingBadgeStyle: "default",
    badgeGenre: true, badgeYear: true, badgeRating: true, badgeQuality: false,
    quality: null, qualityBadgeStyle: "standard", videoFormats: [], separateRatings: [],
    topLight: false, targetCenter: 0, ribbonSide: "left",
    logoScale: null, logoOffsetX: null, logoOffsetY: null,
    topBadgeScale: 100, topBadgeOffsetX: 0, topBadgeOffsetY: 0,
    genreBadgeScale: 100, qualityBadgeScale: 100, separateBadgeScale: 100, networkLogoScale: 100,
    genreBadgeOffsetX: 0, genreBadgeOffsetY: 0, qualityBadgeOffsetX: 0, qualityBadgeOffsetY: 0,
    networkLogoOffsetX: 0, networkLogoOffsetY: 0,
    mediaType: "movie", finalRank: null, animeRankResult: null, rankingResult: null, mapping: null,
    tmdbNetworks: [], productionCompanies: [], tmdbStudios: [],
    tvType: null, tvStatus: null, releaseDate: null, firstAirDate: null, lastAirDate: null, seasonCount: null,
    originCountries: [],
    wikidataResult: { awards: [], nominations: [], studios: [], director: null } satisfies WikidataResult,
    tmdbKeywords: [], locale: "it", t: (k: string) => k,
    qLabel: null, queryExtra: null, qNetLogo: null, networkLogo: false,
    sd: {} satisfies ServerDefaults, accentOverride: null, imdbTop250: false, preRelease: false,
    onBadgeGeometry: (g) => { geo = g },
    ...overrides,
  } as GenerationInput)
  return geo as unknown as BadgeGeometryReport
}

describe("genreTopWhenFree", () => {
  it("off: genre stays at the bottom", async () => {
    const { top } = await genreTop({})
    expect(top).toBeGreaterThan(STD_H / 2)
  })

  it("on + free top slot: genre moves to the top", async () => {
    const { top, kind } = await genreTop({ genreTopWhenFree: true })
    expect(kind).toBeNull()
    expect(top).toBeLessThan(STD_H / 4)
  })

  it("on + extra badge painted: genre stays at the bottom", async () => {
    const { top, kind } = await genreTop({ genreTopWhenFree: true, queryExtra: "Nuovo" })
    expect(kind).toBe("extra")
    expect(top).toBeGreaterThan(STD_H / 2)
  })

  it.each(["bar", "bar-colored"] as const)("on + %s: the bar sits flush on the top edge", async (badgeStyle) => {
    const { top } = await genreTop({ genreTopWhenFree: true, badgeStyle })
    expect(top).toBe(0)
  })

  it("bar + top position: on top even with a top badge", async () => {
    const { top } = await genreTop({ badgeStyle: "bar", bottomAnchor: "tc", queryExtra: "Nuovo" })
    expect(top).toBe(0)
  })

  it("on + corners: genre stays at the bottom", async () => {
    const { top } = await genreTop({ genreTopWhenFree: true, badgeStyle: "corners" })
    expect(top).toBeGreaterThan(STD_H / 2)
  })
})

describe("PICTORIUM_TANISH (top only)", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("env=1 + on + extra badge painted: genre is not drawn", async () => {
    vi.stubEnv("PICTORIUM_TANISH", "1")
    expect(await genreFamily({ genreTopWhenFree: true, queryExtra: "Nuovo" })).toBeFalsy()
  })

  it("env=1 + on + free top slot: genre at the top", async () => {
    vi.stubEnv("PICTORIUM_TANISH", "1")
    expect((await genreFamily({ genreTopWhenFree: true }))!.top).toBeLessThan(STD_H / 4)
  })

  it("env=1 + toggle off + extra badge: genre stays at the bottom", async () => {
    vi.stubEnv("PICTORIUM_TANISH", "1")
    expect((await genreFamily({ queryExtra: "Nuovo" }))!.top).toBeGreaterThan(STD_H / 2)
  })

  it("env=0 + on + extra badge: genre stays at the bottom", async () => {
    vi.stubEnv("PICTORIUM_TANISH", "0")
    expect((await genreFamily({ genreTopWhenFree: true, queryExtra: "Nuovo" }))!.top).toBeGreaterThan(STD_H / 2)
  })
})
