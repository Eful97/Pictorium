/**
 * Cornici rank (`rfr`), extra (`xfr`) e genere (`gfr`): primo contatto senza
 * spostamento (cornice virtuale = box riportato, pad 0) renderizza identico,
 * lo spostamento è reale, Fresh/Card e landscape ignorano le cornici.
 */
import sharp from "sharp"
import { describe, expect, it } from "vitest"
import { frameFromReportedBox, moveFrame, type BadgeFrames } from "@/lib/badge-frame"
import { STD_W, STD_H } from "@/lib/poster-render-helpers"
import { LAND_W, LAND_H } from "@/lib/image-utils"
import { generatePosterBuffer } from "@/lib/poster-service"

type Box = { left: number; top: number; w: number; h: number }
type Geo = { families: Record<string, Box>; frameFamilies?: Record<string, Box>; framed?: Record<string, boolean> }

async function render(opts: { frames?: BadgeFrames; rank?: boolean; network?: boolean; layout?: "fresh"; shape?: "poster" | "landscape" } = {}) {
  let geo: Geo = { families: {} }
  const posterBuf = await sharp({ create: { width: opts.shape === "landscape" ? LAND_W : STD_W, height: opts.shape === "landscape" ? LAND_H : STD_H, channels: 3, background: "#101010" } }).jpeg().toBuffer()
  const buf = await generatePosterBuffer({
    posterBuf, logoFetch: null, backdropFetch: null, shape: opts.shape ?? "poster", backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0,
    blurEnabled: false, blurHeight: 50, blurIntensity: 10, blurFade: 10, blurDarkness: 0, badgesEnabled: true, rankingEnabled: opts.rank === true,
    genreName: "Dramma", voteAverage: 8.1, badgeStyle: "shadow", rankingBadgeStyle: "default" as never, badgeGenre: true, badgeYear: true, badgeRating: true,
    topLight: false, targetCenter: 0, ribbonSide: "left", logoScale: 75, logoOffsetX: 0, logoOffsetY: 0, topBadgeScale: 100, topBadgeOffsetX: 0, topBadgeOffsetY: 0,
    genreBadgeScale: 100, qualityBadgeScale: 100, separateBadgeScale: 100, networkLogoScale: 100, genreBadgeOffsetX: 0, genreBadgeOffsetY: 0,
    qualityBadgeOffsetX: 0, qualityBadgeOffsetY: 0, networkLogoOffsetX: 0, networkLogoOffsetY: 0, mediaType: "movie", finalRank: opts.rank ? 3 : null,
    animeRankResult: null, rankingResult: null, mapping: null, tmdbNetworks: opts.network ? ["Netflix"] : [], productionCompanies: [], tmdbStudios: [],
    tvType: null, tvStatus: null, releaseDate: null, firstAirDate: null, lastAirDate: null, seasonCount: null, originCountries: [],
    wikidataResult: { awards: [], nominations: [], studios: [], director: null }, tmdbKeywords: [], locale: "it", t: (k: string) => k,
    qLabel: null, queryExtra: null, qNetLogo: null, networkLogo: opts.network === true, sd: { networkLogo: opts.network === true }, accentOverride: null, imdbTop250: false, preRelease: false,
    quality: null, qualityBadgeStyle: null, ...(opts.layout ? { posterLayout: opts.layout, posterFreshScope: "all" } : {}),
    frames: opts.frames ?? {}, onBadgeGeometry: (g: Geo) => { geo = g },
  } as unknown as Parameters<typeof generatePosterBuffer>[0])
  return { buf, geo }
}

const virtualOf = (b: Box) => frameFromReportedBox(b, STD_W, STD_H, 0)

describe("genre frame (gfr)", () => {
  it("zero-move virtual frame renders byte-identical and reports framed.genre", async () => {
    const base = await render()
    expect(base.geo.families.genre).toBeTruthy()
    const framed = await render({ frames: { genre: virtualOf(base.geo.families.genre) } })
    expect(framed.geo.framed?.genre).toBe(true)
    expect(framed.buf.equals(base.buf)).toBe(true)
  }, 60000)
  it("a real move changes the poster; Fresh ignores the frame", async () => {
    const base = await render()
    const v = virtualOf(base.geo.families.genre)
    const moved = await render({ frames: { genre: moveFrame(v, 0, -200) } })
    expect(moved.buf.equals(base.buf)).toBe(false)
    expect(moved.geo.families.genre.top).toBeLessThan(base.geo.families.genre.top)
    const fBase = await render({ layout: "fresh" })
    const fFramed = await render({ layout: "fresh", frames: { genre: moveFrame(v, 0, -200) } })
    expect(fFramed.buf.equals(fBase.buf)).toBe(true)
  }, 120000)
})

describe("rank frame (rfr)", () => {
  it("zero-move virtual frame renders byte-identical", async () => {
    const base = await render({ rank: true })
    const box = base.geo.families.rank
    expect(box).toBeTruthy()
    const framed = await render({ rank: true, frames: { rank: virtualOf(box) } })
    expect(framed.geo.framed?.rank).toBe(true)
    expect(framed.buf.equals(base.buf)).toBe(true)
  }, 60000)
  it("moves the rank badge into the frame", async () => {
    const base = await render({ rank: true })
    const v = virtualOf(base.geo.families.rank)
    const moved = await render({ rank: true, frames: { rank: moveFrame(v, 0, 300) } })
    expect(moved.geo.families.rank.top).toBeGreaterThan(base.geo.families.rank.top + 100)
  }, 120000)
  it("vertical align in a tall frame: a absent = middle (byte-identical to a=1), 0 = top, 2 = bottom", async () => {
    const tall = { x: 300, y: 300, w: 400, h: 400 }
    const mid = await render({ rank: true, frames: { rank: tall } })
    const explicitMid = await render({ rank: true, frames: { rank: { ...tall, a: 1 } } })
    const top = await render({ rank: true, frames: { rank: { ...tall, a: 0 } } })
    const bottom = await render({ rank: true, frames: { rank: { ...tall, a: 2 } } })
    expect(explicitMid.buf.equals(mid.buf)).toBe(true)
    expect(top.geo.families.rank.top).toBeLessThan(mid.geo.families.rank.top)
    expect(bottom.geo.families.rank.top).toBeGreaterThan(mid.geo.families.rank.top)
  }, 120000)
})

describe("rank frame leaves the network logo alone", () => {
  it("lowering the framed rank badge never drags the network logo along", async () => {
    const base = await render({ rank: true, network: true })
    const v = virtualOf(base.geo.families.rank)
    const baseNet = base.geo.families.network
    for (const dy of [0, 50, 100, 400]) {
      const g = await render({ rank: true, network: true, frames: { rank: moveFrame(v, 0, dy) } })
      expect(g.geo.families.network.top).toBe(baseNet.top)
    }
  }, 120000)
})

describe("landscape frames (rfr/gfr)", () => {
  const lv = (b: Box) => frameFromReportedBox(b, LAND_W, LAND_H, 0)
  it("rank: zero-move virtual frame is byte-identical, a move is real", async () => {
    const base = await render({ rank: true, shape: "landscape" })
    const box = base.geo.families.rank
    expect(box).toBeTruthy()
    const framed = await render({ rank: true, shape: "landscape", frames: { rank: lv(box) } })
    expect(framed.geo.framed?.rank).toBe(true)
    expect(framed.buf.equals(base.buf)).toBe(true)
    const moved = await render({ rank: true, shape: "landscape", frames: { rank: moveFrame(lv(box), 0, 400) } })
    expect(moved.geo.families.rank.top).toBeGreaterThan(box.top + 80)
  }, 120000)
  it("genre: zero-move virtual frame is byte-identical, a move is real", async () => {
    const base = await render({ shape: "landscape" })
    const box = base.geo.families.genre
    const framed = await render({ shape: "landscape", frames: { genre: lv(box) } })
    expect(framed.geo.framed?.genre).toBe(true)
    expect(framed.buf.equals(base.buf)).toBe(true)
    const moved = await render({ shape: "landscape", frames: { genre: moveFrame(lv(box), -300, -300) } })
    expect(moved.geo.families.genre.left).toBeLessThan(box.left - 100)
  }, 120000)
})
