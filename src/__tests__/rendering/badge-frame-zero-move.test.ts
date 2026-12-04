import { describe, expect, it } from "vitest"
import { frameFromReportedBox, moveFrame, parseBadgeFrame } from "@/lib/badge-frame"
import { STD_W, STD_H } from "@/lib/poster-render-helpers"
import { generatePosterBuffer } from "@/lib/poster-service"
import sharp from "sharp"

// Primo contatto senza spostamento: la cornice virtuale (box riportato, pad 0)
// deve rendere IDENTICO al poster non incorniciato.

/** Test shim: la chiave flat `qualityFrame` diventa la mappa `frames` (absent = none). */
function withFrameMap(o: Record<string, unknown>): Record<string, unknown> {
  const { qualityFrame, ...rest } = o
  const frames: Record<string, unknown> = {}
  if (qualityFrame) frames.quality = qualityFrame
  return { ...rest, frames }
}

async function render(extra: Record<string, unknown>, opts: { network?: boolean; quality?: string | null } = {}) {
  let geo: { families: Record<string, { left: number; top: number; w: number; h: number }>; frameFamilies?: Record<string, { left: number; top: number; w: number; h: number }> } = { families: {} }
  let net: { left: number; top: number; w: number; h: number } | null = null
  const posterBuf = await sharp({ create: { width: STD_W, height: STD_H, channels: 3, background: "#101010" } }).jpeg().toBuffer()
  const buf = await generatePosterBuffer({
    posterBuf, logoFetch: null, backdropFetch: null, shape: "poster", backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0,
    blurEnabled: false, blurHeight: 50, blurIntensity: 10, blurFade: 10, blurDarkness: 0, badgesEnabled: true, rankingEnabled: false,
    genreName: null, voteAverage: null, badgeStyle: "shadow", rankingBadgeStyle: "default" as never, badgeGenre: false, badgeYear: false, badgeRating: false,
    topLight: false, targetCenter: 0, ribbonSide: "left", logoScale: 75, logoOffsetX: 0, logoOffsetY: 0, topBadgeScale: 100, topBadgeOffsetX: 0, topBadgeOffsetY: 0,
    genreBadgeScale: 100, qualityBadgeScale: 100, separateBadgeScale: 100, networkLogoScale: 100, genreBadgeOffsetX: 0, genreBadgeOffsetY: 0,
    qualityBadgeOffsetX: 0, qualityBadgeOffsetY: 0, networkLogoOffsetX: 0, networkLogoOffsetY: 0, mediaType: "movie", finalRank: null,
    animeRankResult: null, rankingResult: null, mapping: null, tmdbNetworks: opts.network ? ["Netflix"] : [], productionCompanies: [], tmdbStudios: [],
    tvType: null, tvStatus: null, releaseDate: null, firstAirDate: null, lastAirDate: null, seasonCount: null, originCountries: [],
    wikidataResult: { awards: [], nominations: [], studios: [], director: null }, tmdbKeywords: [], locale: "it", t: (k: string) => k,
    qLabel: null, queryExtra: null, qNetLogo: null, networkLogo: opts.network === true, sd: { networkLogo: opts.network === true },
    accentOverride: null, imdbTop250: false, preRelease: false, quality: opts.quality ?? null, qualityBadgeStyle: null,
    onBadgeGeometry: (g: typeof geo) => { geo = g }, onNetworkGeometry: (n: typeof net) => { net = n }, ...withFrameMap(extra),
  } as Parameters<typeof generatePosterBuffer>[0])
  return { buf, geo, net }
}

describe("badge frame: zero-move virtual commit is byte-identical", () => {
  it("quality: tight virtual frame of the reported box renders the same poster", async () => {
    const base = await render({}, { quality: "4K" })
    // Stessa sorgente della UI: box cornice (bitmap - padding) se presente, altrimenti il box riportato.
    const qb = base.geo.frameFamilies?.quality ?? base.geo.families.quality!
    const virtual = frameFromReportedBox(qb, STD_W, STD_H, 0)
    const framed = await render({ qualityFrame: parseBadgeFrame(`${virtual.x},${virtual.y},${virtual.w},${virtual.h}`) }, { quality: "4K" })
    expect(framed.buf.equals(base.buf)).toBe(true)
  })
  it("a 5 permille nudge is a real move (buffers differ), not a resample of the same box", async () => {
    const base = await render({}, { quality: "4K" })
    const qb = base.geo.frameFamilies?.quality ?? base.geo.families.quality!
    const virtual = frameFromReportedBox(qb, STD_W, STD_H, 0)
    const moved = moveFrame(virtual, 5, 0)
    const framed = await render({ qualityFrame: moved }, { quality: "4K" })
    expect(framed.buf.equals(base.buf)).toBe(false)
  })
})
