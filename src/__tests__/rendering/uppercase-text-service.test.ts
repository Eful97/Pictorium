/**
 * Maiuscolo badge sotto/sopra (`uppercaseBottom`/`uppercaseTop`): il service trasforma le stringhe
 * SORGENTE prima dei builder — genere, label del badge top (extra), caption.
 * Qui si osservano gli argomenti passati ai renderer badge (mockati): ciò che
 * i builder misurano e rasterizzano è esattamente il testo maiuscolo.
 */
import sharp from "sharp"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { generatePosterBuffer, type GenerationInput } from "@/lib/poster-service"
import { STD_W, STD_H } from "@/lib/poster-render-helpers"
import type { WikidataResult } from "@/lib/awards"
import { renderGenreBadge, renderExtraBadge } from "@/lib/svg-badge"
import { cacheClear } from "@/lib/cache"

vi.mock("@/lib/svg-badge", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/svg-badge")>()
  const tiny = await sharp({ create: { width: 8, height: 8, channels: 4, background: "#ffffff" } }).png().toBuffer()
  const png = () => ({ png: tiny, w: 8, h: 8 })
  return {
    ...mod,
    renderGenreBadge: vi.fn(async () => png()),
    renderExtraBadge: vi.fn(async () => png()),
  }
})

async function darkPoster(): Promise<Buffer> {
  return sharp({ create: { width: STD_W, height: STD_H, channels: 3, background: "#101010" } }).jpeg().toBuffer()
}

function posterInput(overrides: Partial<GenerationInput>): GenerationInput {
  return {
    posterBuf: Buffer.alloc(0), logoFetch: null, backdropFetch: null,
    backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0,
    blurEnabled: false, blurHeight: 50, blurIntensity: 10, blurFade: 10, blurDarkness: 0,
    badgesEnabled: true, rankingEnabled: true,
    genreName: "Dramma", voteAverage: null,
    badgeStyle: "shadow", rankingBadgeStyle: "default",
    badgeGenre: true, badgeYear: false, badgeRating: false,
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
    qLabel: null, queryExtra: "Nuova serie", qNetLogo: null, networkLogo: false,
    sd: {}, accentOverride: null, imdbTop250: false, preRelease: false,
    ...overrides,
  }
}

describe("generatePosterBuffer uppercaseBottom / uppercaseTop", () => {
  beforeEach(() => {
    // La cache badge è chiave-per-label: senza reset un test riusa il bitmap del precedente.
    cacheClear()
    vi.mocked(renderGenreBadge).mockClear()
    vi.mocked(renderExtraBadge).mockClear()
  })

  it("OFF (default): genre and extra labels reach the renderers unchanged", async () => {
    await generatePosterBuffer(posterInput({ posterBuf: await darkPoster() }))
    expect(vi.mocked(renderGenreBadge).mock.calls[0]?.[0]).toBe("Dramma")
    expect(vi.mocked(renderExtraBadge).mock.calls[0]?.[0]).toBe("Nuova serie")
  })

  it("bottom ON only: genre uppercased, top extra label untouched", async () => {
    await generatePosterBuffer(posterInput({ posterBuf: await darkPoster(), uppercaseBottom: true }))
    expect(vi.mocked(renderGenreBadge).mock.calls[0]?.[0]).toBe("DRAMMA")
    expect(vi.mocked(renderExtraBadge).mock.calls[0]?.[0]).toBe("Nuova serie")
  })

  it("top ON only: extra label uppercased, genre untouched", async () => {
    await generatePosterBuffer(posterInput({ posterBuf: await darkPoster(), uppercaseTop: true }))
    expect(vi.mocked(renderGenreBadge).mock.calls[0]?.[0]).toBe("Dramma")
    expect(vi.mocked(renderExtraBadge).mock.calls[0]?.[0]).toBe("NUOVA SERIE")
  })

  it("both ON: genre and extra labels uppercased", async () => {
    await generatePosterBuffer(posterInput({ posterBuf: await darkPoster(), uppercaseBottom: true, uppercaseTop: true }))
    expect(vi.mocked(renderGenreBadge).mock.calls[0]?.[0]).toBe("DRAMMA")
    expect(vi.mocked(renderExtraBadge).mock.calls[0]?.[0]).toBe("NUOVA SERIE")
  })
})
