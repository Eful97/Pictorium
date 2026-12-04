import sharp from "sharp"
import { describe, it, expect } from "vitest"
import { generatePosterBuffer } from "@/lib/poster-service"
import { LAND_W, LAND_H } from "@/lib/constants"
import type { BadgeFrame } from "@/lib/badge-frame"
import type { WikidataResult } from "@/lib/awards"
import type { ServerDefaults } from "@/lib/server-defaults"
import type { BadgeGeometryReport } from "@/lib/badge-layout"

// Precedenza network in landscape: cornice > coordinate fisse (nox/noy, follow OFF) > follow-title > angolo.

type Rect = { top: number; left: number; w: number; h: number }
type Out = { net: Rect | null; qual: Rect | null }

async function renderLandscape(frames: Partial<Record<"network" | "quality", BadgeFrame>> = {}, extra: Record<string, unknown> = {}): Promise<Out> {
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
    ...extra,
  } as Parameters<typeof generatePosterBuffer>[0])
  const q = geo.families.quality as Rect | undefined
  return { net, qual: q ? { top: q.top, left: q.left, w: q.w, h: q.h } : null }
}


const FRAME: BadgeFrame = { x: 400, y: 600, w: 120, h: 150 }
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1)

describe("landscape network precedence", () => {
  it("frame wins over fixed coordinates (follow OFF + networkFixedX/Y)", async () => {
    const frameOnly = await renderLandscape({ network: FRAME })
    const frameAndFixed = await renderLandscape({ network: FRAME }, { networkLogoFollowTitle: false, networkFixedX: 30, networkFixedY: 30 })
    expect(frameOnly.net).not.toBeNull()
    expect(frameAndFixed.net).not.toBeNull()
    near(frameAndFixed.net!.left, frameOnly.net!.left)
    near(frameAndFixed.net!.top, frameOnly.net!.top)
    // Il box sta dentro la cornice (centro nel rettangolo).
    const cx = frameOnly.net!.left + frameOnly.net!.w / 2
    const cy = frameOnly.net!.top + frameOnly.net!.h / 2
    expect(cx).toBeGreaterThanOrEqual((FRAME.x * LAND_W) / 1000)
    expect(cx).toBeLessThanOrEqual(((FRAME.x + FRAME.w) * LAND_W) / 1000)
    expect(cy).toBeGreaterThanOrEqual((FRAME.y * LAND_H) / 1000)
    expect(cy).toBeLessThanOrEqual(((FRAME.y + FRAME.h) * LAND_H) / 1000)
  })

  it("without a frame the fixed coordinates still move the network away from the frame spot", async () => {
    const framed = await renderLandscape({ network: FRAME })
    const fixed = await renderLandscape({}, { networkLogoFollowTitle: false, networkFixedX: 30, networkFixedY: 30 })
    const corner = await renderLandscape()
    expect(fixed.net).not.toBeNull()
    expect(Math.abs(fixed.net!.left - framed.net!.left) + Math.abs(fixed.net!.top - framed.net!.top)).toBeGreaterThan(5)
    expect(corner.net).not.toBeNull()
  })
})
