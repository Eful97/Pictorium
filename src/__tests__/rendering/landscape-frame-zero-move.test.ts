import sharp from "sharp"
import { describe, it, expect } from "vitest"
import { generatePosterBuffer } from "@/lib/poster-service"
import { LAND_W, LAND_H } from "@/lib/constants"
import { frameFromReportedBox, type BadgeFrame } from "@/lib/badge-frame"
import type { WikidataResult } from "@/lib/awards"
import type { ServerDefaults } from "@/lib/server-defaults"
import type { BadgeGeometryReport } from "@/lib/badge-layout"

// Landscape (768x432): cornici network/qualità. Cornice virtuale = box riportato
// (pad 0) => nessuno spostamento (±1px); spostare il network non muove la qualità.

type Rect = { top: number; left: number; w: number; h: number }
type Out = { net: Rect | null; qual: Rect | null }

async function renderLandscape(frames: Partial<Record<"network" | "quality", BadgeFrame>> = {}): Promise<Out> {
  let net: Rect | null = null
  let geo = {} as BadgeGeometryReport
  const posterBuf = await sharp({ create: { width: LAND_W, height: LAND_H, channels: 3, background: "#101010" } }).jpeg().toBuffer()
  await generatePosterBuffer({
    posterBuf, logoFetch: null, backdropFetch: null, shape: "landscape",
    backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0,
    blurEnabled: false, blurHeight: 50, blurIntensity: 10, blurFade: 10, blurDarkness: 0,
    badgesEnabled: true, rankingEnabled: false,
    genreName: null, voteAverage: null,
    badgeStyle: "shadow", rankingBadgeStyle: "default" as never,
    badgeGenre: false, badgeYear: false, badgeRating: false,
    topLight: false, targetCenter: 0, ribbonSide: "left",
    logoScale: 75, logoOffsetX: 0, logoOffsetY: 0,
    topBadgeScale: 100, topBadgeOffsetX: 0, topBadgeOffsetY: 0,
    genreBadgeScale: 100, qualityBadgeScale: 100, separateBadgeScale: 100, networkLogoScale: 100,
    genreBadgeOffsetX: 0, genreBadgeOffsetY: 0, qualityBadgeOffsetX: 0, qualityBadgeOffsetY: 0,
    networkLogoOffsetX: 0, networkLogoOffsetY: 0,
    mediaType: "movie",
    finalRank: null, animeRankResult: null, rankingResult: null, mapping: null,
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
    onBadgeGeometry: (g: BadgeGeometryReport) => { geo = g },
    onNetworkGeometry: (n: Rect | null) => { net = n },
    frames,
  } as Parameters<typeof generatePosterBuffer>[0])
  const q = geo.families.quality as Rect | undefined
  return { net, qual: q ? { top: q.top, left: q.left, w: q.w, h: q.h } : null }
}

/** Cornice virtuale = box riportato in permille del canvas landscape (pad 0). */
const virtualOf = (r: Rect): BadgeFrame => frameFromReportedBox(r, LAND_W, LAND_H, 0)
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1)
const expectSame = (a: Rect | null, b: Rect | null) => {
  expect(a).not.toBeNull()
  expect(b).not.toBeNull()
  near(a!.left, b!.left); near(a!.top, b!.top); near(a!.w, b!.w); near(a!.h, b!.h)
}

describe("landscape frames: zero-move e isolamento fratelli", () => {
  it("network: cornice virtuale riproduce il box non incorniciato (±1px)", async () => {
    const base = await renderLandscape()
    const framed = await renderLandscape({ network: virtualOf(base.net!) })
    expectSame(framed.net, base.net)
  })

  it("qualità: cornice virtuale riproduce il box non incorniciato (±1px)", async () => {
    const base = await renderLandscape()
    const framed = await renderLandscape({ quality: virtualOf(base.qual!) })
    expectSame(framed.qual, base.qual)
  })

  it("incorniciare solo il network non sposta la qualità (fratello non incorniciato)", async () => {
    const base = await renderLandscape()
    const framed = await renderLandscape({ network: virtualOf(base.net!) })
    expectSame(framed.qual, base.qual)
  })

  it("incorniciare solo la qualità non sposta il network (fratello non incorniciato)", async () => {
    const base = await renderLandscape()
    const framed = await renderLandscape({ quality: virtualOf(base.qual!) })
    expectSame(framed.net, base.net)
  })

  it("drag del network: sposta solo il network, la qualità resta ferma", async () => {
    const base = await renderLandscape()
    const v = virtualOf(base.net!)
    const moved = await renderLandscape({ network: { ...v, x: v.x + 50 } })
    expect(moved.net!.left - base.net!.left).toBeGreaterThan(0)
    expect(Math.abs(moved.net!.left - base.net!.left - (50 * LAND_W) / 1000)).toBeLessThanOrEqual(1.5)
    expectSame(moved.qual, base.qual)
  })
})
