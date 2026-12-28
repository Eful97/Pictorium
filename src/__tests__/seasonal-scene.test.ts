import { describe, expect, it } from "vitest"
import sharp from "sharp"
import { generatePosterBuffer, type GenerationInput } from "@/lib/poster-service"
import { STD_W, STD_H } from "@/lib/poster-render-helpers"
import { LAND_W, LAND_H } from "@/lib/image-utils"
import { SEASONAL_THEMES } from "@/lib/seasonal-theme"
import { POSTER_LAYOUTS, isPosterLayout } from "@/lib/types"
import type { WikidataResult } from "@/lib/awards"
import type { ServerDefaults } from "@/lib/server-defaults"

/** Seasonal themes: a whole-poster scene that replaces whatever layout is set. */

function posterInput(overrides: Partial<GenerationInput> = {}): GenerationInput {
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
    tintStrength: 20,
    topShade: 50,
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

async function flatPoster(w: number, h: number, hex: string): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 3, background: hex } })
    .jpeg()
    .toBuffer()
}

describe.each(SEASONAL_THEMES)("seasonal scene %s", (theme) => {
  const render = async (over: Partial<GenerationInput>, landscape = false) =>
    generatePosterBuffer(posterInput({
      posterBuf: await (landscape ? flatPoster(LAND_W, LAND_H, "#20406a") : flatPoster(STD_W, STD_H, "#20406a")),
      ...(landscape ? { shape: "landscape" as const } : {}),
      ...over,
    }))

  it("is never a layout the user can pick", () => {
    expect(isPosterLayout(theme)).toBe(false)
  })

  it.each([false, true])("fills the canvas at its size, landscape=%s", async (landscape) => {
    const [plain, themed] = await Promise.all([render({}, landscape), render({ seasonalTheme: theme }, landscape)])
    const meta = await sharp(themed).metadata()
    expect([meta.width, meta.height]).toEqual(landscape ? [LAND_W, LAND_H] : [STD_W, STD_H])
    expect(themed.equals(plain)).toBe(false)
  })

  it("paints the same poster whatever the layout, without a rank", async () => {
    const reference = await render({ seasonalTheme: theme })
    for (const layout of POSTER_LAYOUTS) {
      const same = await render({ seasonalTheme: theme, posterLayout: layout, posterFreshScope: "all" })
      expect(same.equals(reference), layout).toBe(true)
    }
  })
})

it("no theme keeps the poster byte-identical", async () => {
  const posterBuf = await flatPoster(STD_W, STD_H, "#20406a")
  const [absent, none] = await Promise.all([generatePosterBuffer(posterInput({ posterBuf })), generatePosterBuffer(posterInput({ posterBuf, seasonalTheme: null }))])
  expect(absent.equals(none)).toBe(true)
})
