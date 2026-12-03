/**
 * Ancora manuale della colonna rating separati (`sepanc`), renderer Standard.
 *
 * Contratto:
 * - absent / `auto` / garbage / `above` → buffer identico al percorso storico;
 * - `tl` (manuale) → box colonna fisso: invariato al variare dei marchi qualità,
 *   della presenza del badge qualità e del nastro Netflix a destra;
 * - `sepox`/`sepoy` spostano il box esattamente di quella quantità.
 */
import sharp from "sharp"
import { describe, it, expect } from "vitest"
import { generatePosterBuffer, type GenerationInput } from "@/lib/poster-service"
import { STD_W, STD_H } from "@/lib/poster-render-helpers"
import type { WikidataResult } from "@/lib/awards"
import type { BadgeGeometryReport } from "@/lib/badge-layout"

const ITEMS = [
  { id: "imdb", value: 8.7 },
  { id: "tmdb", value: 7.3 },
  { id: "tomatoes", value: 8.8 },
] as const

async function darkPoster(): Promise<Buffer> {
  return sharp({ create: { width: STD_W, height: STD_H, channels: 3, background: "#101010" } }).jpeg().toBuffer()
}

interface Opts {
  sepanc?: unknown
  quality?: string | null
  videoFormats?: string[]
  netflixRibbon?: boolean
  sepox?: number
  sepoy?: number
  style?: string
}

type Rect = { top: number; left: number; w: number; h: number }

async function render(o: Opts): Promise<{ buf: Buffer; separate: Rect | null }> {
  const netflix = o.netflixRibbon === true
  let geo: BadgeGeometryReport | null = null
  const input: GenerationInput = {
    posterBuf: await darkPoster(),
    logoFetch: null,
    backdropFetch: null,
    backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0,
    blurEnabled: false, blurHeight: 50, blurIntensity: 10, blurFade: 10, blurDarkness: 0,
    badgesEnabled: true, rankingEnabled: netflix,
    genreName: null, voteAverage: 7.8,
    badgeStyle: "shadow", rankingBadgeStyle: netflix ? "netflix" : "default",
    badgeGenre: false, badgeYear: false, badgeRating: true, badgeQuality: o.quality != null,
    topLight: false, targetCenter: 0, ribbonSide: "right",
    logoScale: null, logoOffsetX: null, logoOffsetY: null,
    topBadgeScale: 100, topBadgeOffsetX: 0, topBadgeOffsetY: 0,
    genreBadgeScale: 100, qualityBadgeScale: 100, separateBadgeScale: 100, networkLogoScale: 100,
    genreBadgeOffsetX: 0, genreBadgeOffsetY: 0, qualityBadgeOffsetX: 0, qualityBadgeOffsetY: 0,
    networkLogoOffsetX: 0, networkLogoOffsetY: 0,
    separateBadgeOffsetX: o.sepox ?? 0,
    separateBadgeOffsetY: o.sepoy ?? 0,
    mediaType: "movie",
    finalRank: netflix ? 3 : null, animeRankResult: null, rankingResult: null, mapping: null,
    tmdbNetworks: netflix ? ["Netflix"] : [], productionCompanies: [], tmdbStudios: [],
    tvType: null, tvStatus: null, releaseDate: null, firstAirDate: null, lastAirDate: null, seasonCount: null,
    originCountries: [],
    wikidataResult: { awards: [], nominations: [], studios: [], director: null } satisfies WikidataResult,
    tmdbKeywords: [], locale: "it", t: (k: string) => k,
    qLabel: null, queryExtra: null, qNetLogo: null,
    networkLogo: netflix, sd: {},
    accentOverride: null, imdbTop250: false, preRelease: false,
    shape: "poster",
    separateRatingsStyle: (o.style ?? "column") as never,
    separateRatings: [...ITEMS],
    quality: o.quality ?? null,
    videoFormats: o.videoFormats ?? null,
    ...(o.sepanc !== undefined ? { separateAnchor: o.sepanc as never } : {}),
    onBadgeGeometry: (g: BadgeGeometryReport) => { geo = g },
  } as GenerationInput
  const buf = await generatePosterBuffer(input)
  const sep = (geo as BadgeGeometryReport | null)?.families?.separate as Rect | undefined
  return { buf, separate: sep ? { top: sep.top, left: sep.left, w: sep.w, h: sep.h } : null }
}

describe("sepanc: auto / assente / garbage = percorso storico", () => {
  it("absent, auto, garbage e above producono lo stesso buffer", async () => {
    const base = await render({})
    for (const v of ["auto", "xx", "", "above", "below", 42]) {
      const r = await render({ sepanc: v })
      expect(r.buf.equals(base.buf), `sepanc=${String(v)}`).toBe(true)
    }
  })
})

describe("sepanc=tl: colonna fissa", () => {
  it("il box colonna non dipende da marchi qualità, badge qualità o nastro Netflix", async () => {
    const ref = await render({ sepanc: "tl" })
    expect(ref.separate).not.toBeNull()
    // Anti-falso-positivo: la colonna sta davvero in alto a sinistra e non è quella auto.
    expect(ref.separate!.left).toBeLessThan(STD_W / 2)
    const auto = await render({})
    expect(auto.separate).not.toEqual(ref.separate)
    const variants: Opts[] = [
      { quality: "4K", videoFormats: ["4K"] },
      { quality: "4K", videoFormats: ["4K", "HDR", "Dolby Vision"] },
      { quality: null },
      { netflixRibbon: true },
      { netflixRibbon: true, quality: "4K", videoFormats: ["4K", "HDR", "Dolby Vision"] },
    ]
    for (const v of variants) {
      const r = await render({ sepanc: "tl", ...v })
      expect(r.separate, JSON.stringify(v)).toEqual(ref.separate)
      // Anti-falso-positivo per variante: in auto la colonna si muove con la qualità/nastro.
      const autoV = await render({ ...v })
      expect(autoV.separate, `auto ${JSON.stringify(v)}`).not.toEqual(ref.separate)
    }
  })

  it("sepox/sepoy spostano il box esattamente di quella quantità", async () => {
    const ref = await render({ sepanc: "tl" })
    const moved = await render({ sepanc: "tl", sepox: 30, sepoy: -20 })
    expect(moved.separate).not.toBeNull()
    expect(moved.separate!.left - ref.separate!.left).toBe(30)
    expect(moved.separate!.top - ref.separate!.top).toBe(-20)
  })
})

describe("sepanc: ancora sul box visibile", () => {
  const CW = STD_W
  const CH = STD_H
  const netPadX = Math.round(18 * CW / 380)
  const netBaseTop = Math.round(18 * CH / 570)

  it("linguetta column-notch-vetro + tr: corpo della lastra sul margine alto netBaseTop", async () => {
    const r = await render({ sepanc: "tr", style: "column-notch-vetro" })
    expect(r.separate).not.toBeNull()
    expect(r.separate!.top).toBe(netBaseTop)
    // Linguetta agganciata al bordo destro (ancora r).
    expect(r.separate!.left + r.separate!.w).toBe(CW)
  })

  it("colonna pill: box visibile a netPadX dal bordo per tl e tr", async () => {
    const tl = await render({ sepanc: "tl" })
    expect(tl.separate!.left).toBe(netPadX)
    expect(tl.separate!.top).toBe(netBaseTop)
    const tr = await render({ sepanc: "tr" })
    expect(tr.separate!.left + tr.separate!.w).toBe(CW - netPadX)
    expect(tr.separate!.top).toBe(netBaseTop)
  })
})
