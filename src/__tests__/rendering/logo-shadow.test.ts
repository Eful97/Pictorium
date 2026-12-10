/**
 * Ombra portata del logo titolo (`logoShadow`, query `lsh=1`): spenta = render
 * byte-identico, accesa = alone scuro sotto/attorno al logo senza muoverlo.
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


const lightBg = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: "#909090" } }).jpeg().toBuffer()

async function lumaAt(buf: Buffer, x: number, y: number) {
  const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const i = (y * info.width + x) * 3
  return (data[i] + data[i + 1] + data[i + 2]) / 3
}

describe("logo shadow (lsh)", () => {
  const frame = { logo: { x: 100, y: 100, w: 400, h: 300 } }
  it("off (undefined/false) is byte-identical", async () => {
    const mk = async (extra: Partial<GenerationInput>) => generatePosterBuffer(baseInput({
      posterBuf: await lightBg(STD_W, STD_H), logoFetch: await whiteLogo(), frames: frame, ...extra,
    }))
    const a = await mk({})
    const b = await mk({ logoShadow: false })
    expect(b.equals(a)).toBe(true)
  }, 60000)

  it("on darkens the area under the logo and keeps the logo pixels", async () => {
    const mk = async (extra: Partial<GenerationInput>) => generatePosterBuffer(baseInput({
      posterBuf: await lightBg(STD_W, STD_H), logoFetch: await whiteLogo(), frames: frame, ...extra,
    }))
    const off = await mk({})
    const on = await mk({ logoShadow: true })
    expect(on.equals(off)).toBe(false)
    const box = await brightBox(off)
    // pixel appena sotto il bordo inferiore del logo, al centro
    const x = Math.round((box.l + box.r) / 2)
    const below = box.b + 3
    expect(await lumaAt(on, x, below)).toBeLessThan(await lumaAt(off, x, below) - 8)
    // dentro il logo nulla cambia
    expect(await lumaAt(on, x, Math.round((box.t + box.b) / 2))).toBe(await lumaAt(off, x, Math.round((box.t + box.b) / 2)))
  }, 60000)

  it("clips cleanly when the logo sits on the bottom edge (no throw, shadow kept)", async () => {
    const mk = async (extra: Partial<GenerationInput>) => generatePosterBuffer(baseInput({
      posterBuf: await lightBg(STD_W, STD_H), logoFetch: await whiteLogo(), frames: { logo: { x: 100, y: 800, w: 400, h: 200 } }, ...extra,
    }))
    const off = await mk({})
    const on = await mk({ logoShadow: true })
    expect(on.equals(off)).toBe(false)
  }, 60000)
})
