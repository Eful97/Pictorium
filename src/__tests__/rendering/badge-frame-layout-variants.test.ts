/**
 * Cornici per layout: Fresh e Card hanno una cornice propria (network + qualità),
 * scelta dal layout EFFETTIVAMENTE renderizzato (fallback Standard = cornice Standard).
 */
import sharp from "sharp"
import { describe, it, expect } from "vitest"
import { parseBadgeFrame } from "@/lib/badge-frame"
import { generatePosterBuffer } from "@/lib/poster-service"
import { STD_W, STD_H } from "@/lib/poster-render-helpers"
import type { WikidataResult } from "@/lib/awards"
import type { ServerDefaults } from "@/lib/server-defaults"
import type { BadgeGeometryReport } from "@/lib/badge-layout"

type FrameKey = "quality" | "network"
type Cfg = {
  layout: "fresh" | "nuvio" | "stremio"
  rank: number | null
  scope?: string
  frames?: Partial<Record<FrameKey, string>>
  framesFresh?: Partial<Record<FrameKey, string>>
  framesCard?: Partial<Record<FrameKey, string>>
}
type Args = Parameters<typeof generatePosterBuffer>[0]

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
    posterFreshScope: c.scope ?? "all",
  }
  const parse = (rec?: Partial<Record<FrameKey, string>>) => {
const out: Partial<Record<FrameKey, ReturnType<typeof parseBadgeFrame>>> = {}
for (const [key, value] of Object.entries(rec ?? {}) as [FrameKey, string][]) {
const parsed = parseBadgeFrame(value)
if (parsed) out[key] = parsed
}
return out
}
if (!withFrames) return base as unknown as Args
return { ...base, frames: parse(c.frames), framesFresh: parse(c.framesFresh), framesCard: parse(c.framesCard) } as unknown as Args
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


const NET = "100,450,500,200"
const QUAL = "60,700,400,80"
const inside = (box: { left: number; top: number; w: number; h: number } | undefined, frame: string, CW: number, CH: number) => {
expect(box).toBeDefined()
const [x, y, w, h] = frame.split(",").map(Number)
const L = (x * CW) / 1000, T = (y * CH) / 1000, R = ((x + w) * CW) / 1000, B = ((y + h) * CH) / 1000
expect(box!.left).toBeGreaterThanOrEqual(L - 2)
expect(box!.top).toBeGreaterThanOrEqual(T - 2)
expect(box!.left + box!.w).toBeLessThanOrEqual(R + 2)
expect(box!.top + box!.h).toBeLessThanOrEqual(B + 2)
}

describe("per-layout frames (Fresh `nfrf`/`qfrf`, Card `nfrc`/`qfrc`)", () => {
for (const c of [
{ layout: "fresh", rank: 1, framesFresh: { network: NET, quality: QUAL } },
{ layout: "fresh", rank: null, framesFresh: { network: NET, quality: QUAL } },
{ layout: "nuvio", rank: 7, framesCard: { network: NET, quality: QUAL } },
{ layout: "stremio", rank: 3, framesCard: { network: NET, quality: QUAL } },
] as Cfg[]) {
it(`${c.layout} rank=${c.rank}: the layout frame applies (network placed inside its box)`, async () => {
const r = await render(c, true)
expect(r.geo.framed?.network).toBe(true)
expect(r.geo.framed?.quality).toBe(true)
inside(r.geo.families.network, NET, r.geo.canvasW, r.geo.canvasH)
const plain = await render(c, false)
expect(r.buf.equals(plain.buf)).toBe(false)
})
}

it("Fresh ignores the Card frame and vice versa", async () => {
const fresh = await render({ layout: "fresh", rank: 1, framesCard: { network: NET, quality: QUAL } }, true)
expect(fresh.geo.framed?.network).not.toBe(true)
expect(fresh.geo.framed?.quality).not.toBe(true)
const card = await render({ layout: "nuvio", rank: 7, framesFresh: { network: NET, quality: QUAL } }, true)
expect(card.geo.framed?.network).not.toBe(true)
expect(card.geo.framed?.quality).not.toBe(true)
})

it("Standard frame ignored in Fresh/Card", async () => {
const r = await render({ layout: "fresh", rank: 1, frames: { network: NET, quality: QUAL } }, true)
expect(r.geo.framed?.quality).not.toBe(true)
expect(r.geo.framed?.network).not.toBe(true)
})

it("Fresh configured but fallen back to Standard (no rank, scope ranked) uses the Standard frame", async () => {
const c: Cfg = { layout: "fresh", rank: null, scope: "ranked", frames: { quality: QUAL }, framesFresh: { quality: "0,0,200,50" } }
const r = await render(c, true)
expect(r.geo.layout).not.toBe("ranked")
expect(r.geo.framed?.quality).toBe(true)
inside(r.geo.families.quality, QUAL, r.geo.canvasW, r.geo.canvasH)
})
})
