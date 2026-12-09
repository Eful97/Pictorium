/**
 * Cornice `lfr` del logo titolo: contain, centrato in orizzontale e ancorato al fondo (Standard),
 * nessuna cornice = render invariato, e `logoResult` resta il bitmap disegnato.
 */
import sharp from "sharp"
import { describe, it, expect } from "vitest"
import { generatePosterBuffer, type GenerationInput } from "@/lib/poster-service"
import { LAND_W, LAND_H, STD_W, STD_H } from "@/lib/image-utils"
import type { WikidataResult } from "@/lib/awards"
import type { ServerDefaults } from "@/lib/server-defaults"

const dark = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: "#101010" } }).jpeg().toBuffer()
const whiteLogo = (w = 220, h = 100) =>
  sharp({ create: { width: w, height: h, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } }).png().toBuffer()

function baseInput(overrides: Partial<GenerationInput> = {}): GenerationInput {
  return {
    posterBuf: Buffer.alloc(0), logoFetch: null, backdropFetch: null, backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0,
    blurEnabled: false, blurHeight: 50, blurIntensity: 10, blurFade: 10, blurDarkness: 0,
    badgesEnabled: false, rankingEnabled: false, genreName: "Dramma", voteAverage: null, badgeStyle: "shadow",
    rankingBadgeStyle: "default", badgeGenre: true, badgeYear: false, badgeRating: false, topLight: false, targetCenter: 0,
    ribbonSide: "left", logoScale: null, logoOffsetX: null, logoOffsetY: null, topBadgeScale: 100, topBadgeOffsetX: 0,
    topBadgeOffsetY: 0, genreBadgeScale: 100, qualityBadgeScale: 100, separateBadgeScale: 100, networkLogoScale: 100,
    genreBadgeOffsetX: 0, genreBadgeOffsetY: 0, qualityBadgeOffsetX: 0, qualityBadgeOffsetY: 0, networkLogoOffsetX: 0,
    networkLogoOffsetY: 0, mediaType: "movie", finalRank: null, animeRankResult: null, rankingResult: null, mapping: null,
    tmdbNetworks: [], productionCompanies: [], tmdbStudios: [], tvType: null, tvStatus: null, releaseDate: null,
    firstAirDate: null, lastAirDate: null, seasonCount: null, originCountries: [],
    wikidataResult: { awards: [], nominations: [], studios: [], director: null } satisfies WikidataResult,
    tmdbKeywords: [], locale: "it", t: (k: string) => k, qLabel: null, queryExtra: null, qNetLogo: null, networkLogo: false,
    sd: {} satisfies ServerDefaults, accentOverride: null, imdbTop250: false, preRelease: false, shape: "poster",
    ...overrides,
  }
}

/** Bounding box dei pixel chiari (il logo bianco finto è l'unica cosa chiara). */
async function brightBox(buf: Buffer) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let l = info.width, t = info.height, r = -1, b = -1
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * 4
      if (data[i] > 200 && data[i + 1] > 200 && data[i + 2] > 200) {
        if (x < l) l = x
        if (x > r) r = x
        if (y < t) t = y
        if (y > b) b = y
      }
    }
  }
  return { l, t, r, b }
}

describe("logo frame (lfr)", () => {
  it("draws the logo contained and centred in the frame (portrait)", async () => {
    // permille 100,100,400,300 su 500x750 -> px left 50, top 75, 200x225
    const buf = await generatePosterBuffer(baseInput({
      posterBuf: await dark(STD_W, STD_H), logoFetch: await whiteLogo(), frames: { logo: { x: 100, y: 100, w: 400, h: 300 } },
    }))
    const box = await brightBox(buf)
    expect(box.l).toBeGreaterThanOrEqual(48)
    expect(box.r).toBeLessThanOrEqual(252)
    // base ancorata al fondo della cornice (top 75 + h 225 = 300), logo ~91px alto
    expect(box.t).toBeGreaterThanOrEqual(205)
    expect(box.b).toBeLessThanOrEqual(300)
    expect(box.b).toBeGreaterThanOrEqual(296)
    // contain: tocca i lati sinistro/destro (logo piu' largo che alto)
    expect(box.r - box.l).toBeGreaterThan(190)
  }, 60000)

  it("lets the logo grow past the 200% scale cap, up to the frame", async () => {
    const buf = await generatePosterBuffer(baseInput({
      posterBuf: await dark(STD_W, STD_H), logoFetch: await whiteLogo(110, 50), frames: { logo: { x: 0, y: 0, w: 1000, h: 1000 } },
    }))
    const box = await brightBox(buf)
    // sorgente 110x50 con tetto upscale 2 = 220x100, centrata
    expect(box.r - box.l).toBeGreaterThan(210)
    expect(box.r - box.l).toBeLessThanOrEqual(222)
  }, 60000)

  it("no frame renders byte-identical (undefined / empty set)", async () => {
    const common = { posterBuf: await dark(STD_W, STD_H), logoFetch: await whiteLogo() }
    const a = await generatePosterBuffer(baseInput(common))
    const b = await generatePosterBuffer(baseInput({ ...common, frames: {} }))
    expect(b.equals(a)).toBe(true)
  }, 60000)

  it("uses the landscape frame too and ignores it in Fresh", async () => {
    const posterBuf = await dark(LAND_W, LAND_H)
    const logoFetch = await whiteLogo()
    const framed = await generatePosterBuffer(baseInput({
      posterBuf, logoFetch, shape: "landscape", frames: { logo: { x: 500, y: 100, w: 400, h: 400 } },
    }))
    const box = await brightBox(framed)
    // frame landscape: left 384, top 43, 307x173; logo 220x100 -> contain
    expect(box.l).toBeGreaterThanOrEqual(382)
    expect(box.t).toBeGreaterThanOrEqual(43)
    const plain = await generatePosterBuffer(baseInput({ posterBuf: await dark(STD_W, STD_H), logoFetch, posterLayout: "fresh", posterFreshScope: "all" }))
    const freshFramed = await generatePosterBuffer(baseInput({
      posterBuf: await dark(STD_W, STD_H), logoFetch, posterLayout: "fresh", posterFreshScope: "all", frames: { logo: { x: 100, y: 100, w: 400, h: 300 } },
    }))
    expect(freshFramed.equals(plain)).toBe(true)
  }, 60000)
})
