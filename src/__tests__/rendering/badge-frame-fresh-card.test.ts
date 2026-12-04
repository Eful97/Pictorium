/**
 * Fresh e Card: il server ignora la cornice qualità (`qfr`) in portrait
 * Fresh/Card (qui si verifica solo che la cornice non si applichi).
 *
 * Contratto verificato (render reale via generatePosterBuffer):
 * - output Fresh/Card IDENTICO AI BYTE con e senza cornice;
 * - nessuna cornice riportata (`framed.quality` non true).
 */
import sharp from "sharp"
import { describe, it, expect } from "vitest"
import { parseBadgeFrame } from "@/lib/badge-frame"
import { generatePosterBuffer } from "@/lib/poster-service"
import { STD_W, STD_H } from "@/lib/poster-render-helpers"
import type { WikidataResult } from "@/lib/awards"
import type { ServerDefaults } from "@/lib/server-defaults"
import type { BadgeGeometryReport } from "@/lib/badge-layout"

type FrameKey = "quality"
type Cfg = {
  layout: "fresh" | "nuvio"
  rank: number | null
  frames?: Partial<Record<FrameKey, string>>
}
type Args = Parameters<typeof generatePosterBuffer>[0]

const ALL_FRAMES: Partial<Record<FrameKey, string>> = {
  quality: "60,600,300,90",
}

async function buildArgs(c: Cfg, withFrames: boolean): Promise<Args> {
  const posterBuf = await sharp({ create: { width: STD_W, height: STD_H, channels: 3, background: "#101010" } }).jpeg().toBuffer()
  const base = {
    posterBuf, logoFetch: null, backdropFetch: null, shape: "poster",
    backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0,
    blurEnabled: false, blurHeight: 50, blurIntensity: 10, blurFade: 10, blurDarkness: 0,
    badgesEnabled: true, rankingEnabled: c.rank !== null,
    genreName: "Drama", voteAverage: null,
    badgeStyle: "shadow", rankingBadgeStyle: "default" as never,
    badgeGenre: true, badgeYear: false, badgeRating: false,
    topLight: false, targetCenter: 0, ribbonSide: "left",
    logoScale: 75, logoOffsetX: 0, logoOffsetY: 0,
    topBadgeScale: 100, topBadgeOffsetX: 0, topBadgeOffsetY: 0,
    genreBadgeScale: 100, qualityBadgeScale: 100, separateBadgeScale: 100, networkLogoScale: 100,
    genreBadgeOffsetX: 0, genreBadgeOffsetY: 0, qualityBadgeOffsetX: 0, qualityBadgeOffsetY: 0,
    networkLogoOffsetX: 0, networkLogoOffsetY: 0,
    mediaType: "movie",
    finalRank: c.rank, animeRankResult: null, rankingResult: null, mapping: null,
    tmdbNetworks: ["Netflix"], productionCompanies: [], tmdbStudios: [],
    tvType: null, tvStatus: null, releaseDate: null, firstAirDate: null, lastAirDate: null, seasonCount: null,
    originCountries: [],
    wikidataResult: { awards: [], nominations: [], studios: [], director: null } satisfies WikidataResult,
    tmdbKeywords: [], locale: "it", t: (k: string) => k,
    qLabel: null, queryExtra: null, qNetLogo: null,
    networkLogo: true, sd: { networkLogo: true } satisfies ServerDefaults,
    accentOverride: null, imdbTop250: false, preRelease: false,
    quality: "4K",
    qualityBadgeStyle: null,
    posterLayout: c.layout,
    posterFreshScope: "all",
  }
  if (!withFrames) return base as unknown as Args
  const frames: Partial<Record<FrameKey, ReturnType<typeof parseBadgeFrame>>> = {}
  for (const [key, value] of Object.entries({ ...ALL_FRAMES, ...(c.frames ?? {}) }) as [FrameKey, string][]) {
    const parsed = parseBadgeFrame(value)
    if (parsed) frames[key] = parsed
  }
  return { ...base, frames } as unknown as Args
}

async function render(c: Cfg, withFrames: boolean): Promise<{ buf: Buffer; geo: BadgeGeometryReport }> {
  let geo = {} as BadgeGeometryReport
  const args = await buildArgs(c, withFrames)
  const buf = await generatePosterBuffer({
    ...args,
    onBadgeGeometry: (g: BadgeGeometryReport) => { geo = g },
  } as Args)
  return { buf, geo }
}

describe("Fresh and Card: the quality frame never applies (portrait)", () => {
  const CASES: Cfg[] = [
    { layout: "fresh", rank: 1 },
    { layout: "fresh", rank: null },
    { layout: "nuvio", rank: 7 },
  ]

  for (const c of CASES) {
    it(`${c.layout} rank=${c.rank}: output is byte-identical with and without qfr`, async () => {
      const plain = await render(c, false)
      const framed = await render(c, true)
      expect(framed.buf.equals(plain.buf)).toBe(true)
    })

    it(`${c.layout} rank=${c.rank}: no frame is reported`, async () => {
      const framed = await render(c, true)
      const flags = (framed.geo.framed ?? {}) as Partial<Record<FrameKey, boolean>>
      for (const key of Object.keys(ALL_FRAMES) as FrameKey[]) {
        expect(flags[key], key).not.toBe(true)
      }
    })
  }
})
