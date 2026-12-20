/**
 * Regressione: il separatore (`genreSeparator`) deve far parte della cache
 * identity del badge genere. Due render consecutivi con separatori diversi
 * non devono servire lo stesso bitmap in cache (anteprima impostazioni ferma).
 */
import sharp from "sharp"
import { describe, it, expect } from "vitest"
import { generatePosterBuffer, type GenerationInput } from "@/lib/poster-service"
import { STD_W, STD_H } from "@/lib/poster-render-helpers"
import type { WikidataResult } from "@/lib/awards"
import type { ServerDefaults } from "@/lib/server-defaults"

async function darkPoster(): Promise<Buffer> {
  return sharp({
    create: { width: STD_W, height: STD_H, channels: 3, background: "#101010" },
  })
    .jpeg()
    .toBuffer()
}

function baseInput(overrides: Partial<GenerationInput> = {}): GenerationInput {
  return {
    posterBuf: Buffer.alloc(0),
    logoFetch: null,
    backdropFetch: null,
    backdropScale: 100,
    backdropOffsetX: 0,
    backdropOffsetY: 0,
    blurEnabled: false,
    blurHeight: 50,
    blurIntensity: 10,
    blurFade: 10,
    blurDarkness: 0,
    badgesEnabled: true,
    rankingEnabled: false,
    genreName: "Dramma",
    voteAverage: null,
    badgeStyle: "shadow",
    rankingBadgeStyle: "default",
    badgeGenre: true,
    badgeYear: false,
    badgeRating: false,
    topLight: false,
    targetCenter: 0,
    ribbonSide: "left",
    logoScale: null,
    logoOffsetX: null,
    logoOffsetY: null,
    topBadgeScale: 100,
    topBadgeOffsetX: 0,
    topBadgeOffsetY: 0,
    genreBadgeScale: 100,
    qualityBadgeScale: 100,
    separateBadgeScale: 100,
    networkLogoScale: 100,
    genreBadgeOffsetX: 0,
    genreBadgeOffsetY: 0,
    qualityBadgeOffsetX: 0,
    qualityBadgeOffsetY: 0,
    networkLogoOffsetX: 0,
    networkLogoOffsetY: 0,
    mediaType: "movie",
    finalRank: null,
    animeRankResult: null,
    rankingResult: null,
    mapping: null,
    tmdbNetworks: [],
    productionCompanies: [],
    tmdbStudios: [],
    tvType: null,
    tvStatus: null,
    releaseDate: null,
    firstAirDate: null,
    lastAirDate: null,
    seasonCount: null,
    originCountries: [],
    wikidataResult: { awards: [], nominations: [], studios: [], director: null } satisfies WikidataResult,
    tmdbKeywords: [],
    locale: "it",
    t: (k: string) => k,
    qLabel: null,
    queryExtra: null,
    qNetLogo: null,
    networkLogo: false,
    sd: {} satisfies ServerDefaults,
    accentOverride: null,
    imdbTop250: false,
    preRelease: false,
    ...overrides,
  }
}


describe("genre separator vs badge cache", () => {
  it("separatori diversi producono poster diversi (nessun bitmap stantio)", async () => {
    const poster = await darkPoster()
    const render = (genreSeparator: "auto" | "none" | "slash") =>
      generatePosterBuffer(baseInput({ posterBuf: poster, voteAverage: 8.3, badgeYear: true, badgeRating: true, genreSeparator }))
    const a = await render("auto")
    const none = await render("none")
    const slash = await render("slash")
    expect(a.equals(none)).toBe(false)
    expect(a.equals(slash)).toBe(false)
    expect(none.equals(slash)).toBe(false)
  })

  it("il colore stella fa parte della cache identity", async () => {
    const poster = await darkPoster()
    const render = (genreStarTone: "auto" | "mono" | "gold") =>
      generatePosterBuffer(baseInput({ posterBuf: poster, voteAverage: 8.3, badgeRating: true, genreStarTone }))
    const mono = await render("mono")
    const gold = await render("gold")
    expect(mono.equals(gold)).toBe(false)
  })
})
