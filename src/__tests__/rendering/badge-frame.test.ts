/**
 * Cornice chrome `qfr` (qualità, badge età incluso): solo portrait.
 * Pure math/parsing + render (contain-down + centrato, legacy byte-identico
 * quando assenti, ignorate in landscape e con linguetta).
 */
import sharp from "sharp"
import { describe, it, expect } from "vitest"
import {
  BADGE_FRAME_MIN_SIZE,
  canonicalBadgeFrameParam,
  canonicalizeBadgeFrame,
  containScale,
  frameFromReportedBox,
  frameToPx,
  moveFrame,
  notchFrameToEdge,
  frameShapeApplies,
  BADGE_FRAME_REGISTRY,
  parseBadgeFrame,
  resolveFrameParam,
  serializeBadgeFrame,
} from "@/lib/badge-frame"
import { hardenPosterSearchParams } from "@/lib/poster-params-hardening"
import { POSTER_CACHE_ALLOWLIST } from "@/lib/poster-params-hardening"
import { generatePosterBuffer } from "@/lib/poster-service"
import { STD_W, STD_H } from "@/lib/poster-render-helpers"
import { LAND_W, LAND_H } from "@/lib/constants"
import type { WikidataResult } from "@/lib/awards"
import type { ServerDefaults } from "@/lib/server-defaults"
import type { BadgeGeometryReport } from "@/lib/badge-layout"

describe("badge-frame: parsing e canonicalizzazione", () => {
  it("parse: vuoto, 0 e garbage = nessuna cornice", () => {
    expect(parseBadgeFrame(null)).toBeNull()
    expect(parseBadgeFrame("")).toBeNull()
    expect(parseBadgeFrame("0")).toBeNull()
    expect(parseBadgeFrame("1,2,3")).toBeNull()
    expect(parseBadgeFrame("a,b,c,d")).toBeNull()
    expect(parseBadgeFrame("1.5,2,30,30")).toBeNull()
  })

  it("clamp: w/h in [20,1000], x in [0,1000-w], y in [0,1000-h]", () => {
    expect(canonicalizeBadgeFrame("-50,-10,5,5")).toEqual({ x: 0, y: 0, w: BADGE_FRAME_MIN_SIZE, h: BADGE_FRAME_MIN_SIZE })
    expect(canonicalizeBadgeFrame("900,900,300,300")).toEqual({ x: 700, y: 700, w: 300, h: 300 })
    expect(canonicalizeBadgeFrame("5,5,5000,40")).toEqual({ x: 0, y: 5, w: 1000, h: 40 })
    expect(canonicalizeBadgeFrame("100,20,200,60")).toEqual({ x: 100, y: 20, w: 200, h: 60 })
  })

  it("canonicalBadgeFrameParam: none esplicito, forma canonica, invalido = null", () => {
    expect(canonicalBadgeFrameParam("0")).toBe("0")
    expect(canonicalBadgeFrameParam("")).toBe("0")
    expect(canonicalBadgeFrameParam("900,900,300,300")).toBe("700,700,300,300")
    expect(canonicalBadgeFrameParam("nope")).toBeNull()
    // idempotente
    const once = canonicalBadgeFrameParam("-1,2,3000,4")!
    expect(canonicalBadgeFrameParam(once)).toBe(once)
    expect(serializeBadgeFrame(parseBadgeFrame(once)!)).toBe(once)
  })

  it("landscape: network e quality hanno una cornice in entrambe le shape", () => {
    expect(frameShapeApplies("quality", "poster")).toBe(true)
    expect(frameShapeApplies("quality", undefined)).toBe(true)
    expect(frameShapeApplies("quality", "landscape")).toBe(true)
    expect(frameShapeApplies("network", "landscape")).toBe(true)
    expect(frameShapeApplies("network", "poster")).toBe(true)
  })
})

describe("badge-frame: contain + centro (matematica)", () => {
  it("frameToPx arrotonda su canvas portrait", () => {
    expect(frameToPx({ x: 100, y: 20, w: 200, h: 60 }, STD_W, STD_H)).toEqual({ left: 50, top: 15, w: 100, h: 45 })
  })

  it("containScale riempie la cornice (anche ingrandendo) e sceglie il lato che tocca prima", () => {
    expect(containScale(50, 50, 100, 100)).toBe(2)
    expect(containScale(200, 100, 100, 100)).toBe(0.5)
    expect(containScale(100, 400, 100, 100)).toBe(0.25)
    expect(containScale(400, 400, 100, 50)).toBe(0.125)
    expect(containScale(100, 50, 300, 200)).toBe(3)
  })

  it("containScale applica il tetto di upscale e fallisce chiuso su dimensioni nulle", () => {
    expect(containScale(50, 50, 400, 400, 2.5)).toBe(2.5)
    expect(containScale(50, 50, 400, 400, BADGE_FRAME_REGISTRY.quality.shapes.poster.maxUpscale)).toBe(1.1)
    expect(containScale(0, 50, 100, 100)).toBe(1)
    expect(containScale(50, 50, 0, 100)).toBe(1)
  })

  it("resolveFrameParam: stessa regola per preview e Stremio (titolo > default, none, shape)", () => {
    const B = "100,200,300,400"
    expect(resolveFrameParam("quality", "landscape", B, B)).toEqual(parseBadgeFrame(B))
    expect(resolveFrameParam("quality", "poster", null, null)).toBeUndefined()
    expect(resolveFrameParam("quality", "poster", null, B)).toEqual({ x: 100, y: 200, w: 300, h: 400 })
    expect(resolveFrameParam("quality", "poster", "10,20,30,40", B)).toEqual({ x: 10, y: 20, w: 30, h: 40 })
    expect(resolveFrameParam("quality", "poster", "0", B)).toBeNull()
    // "0" senza default server: nessun parametro (equivalente a none).
    expect(resolveFrameParam("quality", "poster", "0", null)).toBeUndefined()
  })
})

// --- render -----------------------------------------------------------------

type Cfg = {
  landscape?: boolean
  network?: boolean
  quality?: string | null
  qualityBadgeStyle?: string
  separateRatings?: ReadonlyArray<{ id: string; value: number }>
  separateRatingsStyle?: string
  extra?: Record<string, unknown>
}
type Rect = { top: number; left: number; w: number; h: number }
type NetRect = Rect | null


/** Test shim: la chiave flat `qualityFrame` diventa la mappa `frames` (absent = none). */
function withFrameMap(o: Record<string, unknown>): Record<string, unknown> {
  const { qualityFrame, networkFrame, separateFrame, ...rest } = o
  const frames: Record<string, unknown> = {}
  if (qualityFrame) frames.quality = qualityFrame
  if (networkFrame) frames.network = networkFrame
  if (separateFrame) frames.separate = separateFrame
  return { ...rest, frames }
}

async function render(c: Cfg): Promise<{ buf: Buffer; geo: BadgeGeometryReport; net: NetRect }> {
  let net: NetRect = null
  let geo = {} as BadgeGeometryReport
  const W = c.landscape ? LAND_W : STD_W
  const H = c.landscape ? LAND_H : STD_H
  const posterBuf = await sharp({ create: { width: W, height: H, channels: 3, background: "#101010" } }).jpeg().toBuffer()
  const network = c.network === true
  const buf = await generatePosterBuffer({
    posterBuf, logoFetch: null, backdropFetch: null, shape: c.landscape ? "landscape" : "poster",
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
    tmdbNetworks: network ? ["Netflix"] : [], productionCompanies: [], tmdbStudios: [],
    tvType: null, tvStatus: null, releaseDate: null, firstAirDate: null, lastAirDate: null, seasonCount: null,
    originCountries: [],
    wikidataResult: { awards: [], nominations: [], studios: [], director: null } satisfies WikidataResult,
    tmdbKeywords: [], locale: "it", t: (k: string) => k,
    qLabel: null, queryExtra: null, qNetLogo: null,
    networkLogo: network, sd: { networkLogo: network } satisfies ServerDefaults,
    accentOverride: null, imdbTop250: false, preRelease: false,
    quality: c.quality ?? null,
    qualityBadgeStyle: c.qualityBadgeStyle ?? null,
    ...(c.separateRatings ? { separateRatings: [...c.separateRatings] } : {}),
    ...(c.separateRatingsStyle ? { separateRatingsStyle: c.separateRatingsStyle } : {}),
    onBadgeGeometry: (g: BadgeGeometryReport) => { geo = g },
    onNetworkGeometry: (n: NetRect) => { net = n },
    ...withFrameMap(c.extra ?? {}),
  } as Parameters<typeof generatePosterBuffer>[0])
  return { buf, geo, net }
}

const centre = (r: Rect) => ({ x: r.left + r.w / 2, y: r.top + r.h / 2 })
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(2)

describe("badge-frame: render", () => {
  it("assente / null => output identico (nessun effetto del plumbing)", async () => {
    const legacy = await render({ network: true, quality: "4K" })
    const nulls = await render({ network: true, quality: "4K", extra: { qualityFrame: null } })
    expect(nulls.buf.equals(legacy.buf)).toBe(true)
  })

  it("landscape: qfr applicata (gruppo qualità centrato nella cornice landscape)", async () => {
    const legacy = await render({ landscape: true, network: true, quality: "4K" })
    const framed = await render({
      landscape: true, network: true, quality: "4K",
      extra: { qualityFrame: parseBadgeFrame("600,850,300,100") },
    })
    expect(framed.buf.equals(legacy.buf)).toBe(false)
    // 600,850,300,100 su 768x432 -> box 461,367 230x43, centro (576,389).
    const q = framed.geo.families.quality!
    near(centre(q).x, 576)
    near(centre(q).y, 389)
    expect(framed.geo.framed?.quality).toBe(true)
  })

  it("qfr con linguetta (groupNotch): la cornice sceglie lato e altezza, il bordo resta agganciato", async () => {
    const notch = await render({ quality: "4K", qualityBadgeStyle: "notch-vetro" })
    // Cornice a sinistra (centro < metà): la linguetta passa al bordo sinistro.
    const left = await render({
      quality: "4K", qualityBadgeStyle: "notch-vetro",
      extra: { qualityFrame: parseBadgeFrame("0,500,300,100") },
    })
    expect(left.buf.equals(notch.buf)).toBe(false)
    expect(left.geo.framed?.quality).toBe(true)
    const q = left.geo.families.quality!
    expect(q.left).toBeLessThanOrEqual(1)
  })

  it("qfr presa dal box riportato: la linguetta cambia lato senza cambiare misura", async () => {
    for (const landscape of [false, true]) {
      const cfg = { landscape, quality: "4K", qualityBadgeStyle: "notch-vetro" }
      const plain = await render(cfg)
      const box = plain.geo.frameFamilies?.quality ?? plain.geo.families.quality!
      const [W, H] = landscape ? [LAND_W, LAND_H] : [STD_W, STD_H]
      const frame = notchFrameToEdge(frameFromReportedBox(box, W, H, 0), "left")
      const moved = await render({ ...cfg, extra: { qualityFrame: frame } })
      const after = moved.geo.frameFamilies?.quality ?? moved.geo.families.quality!
      near(after.w, box.w)
      near(after.h, box.h)
      near(after.top, box.top)
    }
  })

  it("qfr sulla linguetta non sposta la colonna rating separati", async () => {
    const cfg = {
      quality: "4K", qualityBadgeStyle: "notch-vetro",
      separateRatings: [{ id: "imdb", value: 8.1 }, { id: "tmdb", value: 7.4 }],
    }
    for (const separateRatingsStyle of ["column", "column-notch-vetro"]) for (const network of [false, true]) {
      const plain = await render({ ...cfg, network, separateRatingsStyle })
      const moved = await render({ ...cfg, network, separateRatingsStyle, extra: { qualityFrame: parseBadgeFrame("0,600,300,100") } })
      expect(plain.geo.families.separate).toBeDefined()
      expect(moved.geo.families.separate).toEqual(plain.geo.families.separate)
    }
  })

  it("qfr: box visibile contenuto e centrato nella cornice", async () => {
    // Cornice piccola (20x15 px): il pill qualità naturale deve scendere di scala.
    const f = parseBadgeFrame("700,850,40,20")!
    const box = frameToPx(f, STD_W, STD_H)
    const natural = await render({ quality: "4K" })
    const r = await render({ quality: "4K", extra: { qualityFrame: f } })
    const q = r.geo.families.quality as Rect
    expect(q.w).toBeLessThan(natural.geo.families.quality!.w)
    const c = centre(q)
    near(c.x, box.left + box.w / 2)
    near(c.y, box.top + box.h / 2)
  })
})

describe("badge-frame: hardening e cache allowlist", () => {
  const BASE = { presets: true, preview: false, anonymous: true, publicInstance: true, hasMapping: false }

  it("hardening: canonicalizza qfr e rimuove garbage", () => {
    const out = hardenPosterSearchParams(new URLSearchParams("qfr=900,900,300,300&x=1"), BASE)
    expect(out.get("qfr")).toBe("700,700,300,300")
    expect(hardenPosterSearchParams(new URLSearchParams("qfr=0"), BASE).get("qfr")).toBe("0")
    expect(hardenPosterSearchParams(new URLSearchParams("qfr=garbage"), BASE).has("qfr")).toBe(false)
    expect(hardenPosterSearchParams(new URLSearchParams("qfr="), BASE).get("qfr")).toBe("0")
  })

  it("cache allowlist contiene qfr", () => {
    expect(POSTER_CACHE_ALLOWLIST.has("qfr")).toBe(true)
  })
})

describe("badge-frame: Fresh/Card and landscape ignore qfr", () => {
  // Fresh/Card: qfr non si applica (buffer identico).
  // Dettaglio per rank/meta/banda in badge-frame-fresh-card.test.ts.
  const framed = { qualityFrame: parseBadgeFrame("600,850,300,100") }
  // Card = skin (provider-glass / nuvio / stremio), gate isEffectiveCardLayout.
  for (const layout of ["fresh", "nuvio", "provider-glass"] as const) {
    it(`${layout}: qfr ignorata, buffer identico (portrait)`, async () => {
      // posterFreshScope "all": Fresh/Card restano fissi anche senza rank.
      const plain = await render({ network: true, quality: "4K", extra: { posterLayout: layout, posterFreshScope: "all" } })
      const withFrames = await render({ network: true, quality: "4K", extra: { posterLayout: layout, posterFreshScope: "all", ...framed } })
      expect(withFrames.buf.equals(plain.buf)).toBe(true)
    })
  }
  it("landscape: nfr/qfr applicate (non ignorate come in Fresh/Card)", async () => {
    const plain = await render({ landscape: true, network: true, quality: "4K" })
    const withFrames = await render({ landscape: true, network: true, quality: "4K", extra: framed })
    expect(withFrames.buf.equals(plain.buf)).toBe(false)
  })
})

describe("badge-frame: virtual frame is a no-op until touched", () => {
  // Cornice virtuale = box riportato, pad 0. Primo contatto (move 5 permille):
  // il contenuto deve seguire il delta senza cambiare dimensione (±1 px).

  it("quality: tight virtual frame keeps the group box, and a 5 permille move does not rescale it", async () => {
    const base = await render({ quality: "4K" })
    const qb = base.geo.families.quality!
    const virtual = frameFromReportedBox(qb, STD_W, STD_H, 0)
    const framed = await render({ quality: "4K", extra: { qualityFrame: virtual } })
    const fq = framed.geo.families.quality!
    expect(Math.abs(fq.w - qb.w)).toBeLessThanOrEqual(1)
    expect(Math.abs(fq.h - qb.h)).toBeLessThanOrEqual(1)
    const moved = await render({ quality: "4K", extra: { qualityFrame: moveFrame(virtual, 5, 0) } })
    const mq = moved.geo.families.quality!
    expect(Math.abs(mq.w - qb.w)).toBeLessThanOrEqual(1)
    expect(Math.abs(mq.h - qb.h)).toBeLessThanOrEqual(1)
  })
})

describe("badge-frame: quality frame neutralises per-item corrections (C4)", () => {
  // Geometria riportata (non pixel): la correzione per-item sposta quality:tier
  // solo senza cornice; con qfr deve essere neutra (stessa geometria di qfr solo).
  const correction = { "quality:tier": { scale: 100, offsetX: 0, offsetY: 60 } }
  const tierOf = (geo: BadgeGeometryReport) => geo.items.find((i) => i.id === "quality:tier")!
  it("control: without a frame the correction moves the tier item", async () => {
    const plain = await render({ quality: "4K" })
    const tuned = await render({ quality: "4K", extra: { badgeItemTransforms: correction } })
    expect(tierOf(tuned.geo).top).not.toBe(tierOf(plain.geo).top)
  })
  it("with qfr set the same correction is neutral (geometry equals qfr alone)", async () => {
    const qfr = parseBadgeFrame("60,600,880,80")
    const alone = await render({ quality: "4K", extra: { qualityFrame: qfr } })
    const withItem = await render({ quality: "4K", extra: { qualityFrame: qfr, badgeItemTransforms: correction } })
    expect(tierOf(withItem.geo)).toEqual(tierOf(alone.geo))
  })
})

describe("badge-frame: network frame (nfr) render", () => {
  it("nfr: contain + centro nel box, mai ingrandito", async () => {
    const box = frameToPx(parseBadgeFrame("100,20,200,60")!, STD_W, STD_H)
    const r = await render({ network: true, extra: { networkFrame: parseBadgeFrame("100,20,200,60") } })
    expect(r.net).not.toBeNull()
    const n = r.net as Rect
    expect(n.w).toBeLessThanOrEqual(box.w)
    expect(n.h).toBeLessThanOrEqual(box.h)
    const c = centre(n)
    near(c.x, box.left + box.w / 2)
    near(c.y, box.top + box.h / 2)
    // Cornice reported come obstacle manuale (netGeo + badgeGeo.network).
    expect(r.geo.families.network).toBeDefined()
  })

  it("nfr grande: il contenuto cresce fino al tetto di upscale (3x sul fitted), non oltre", async () => {
    const natural = await render({ network: true })
    const big = await render({ network: true, extra: { networkFrame: parseBadgeFrame("0,0,1000,1000") } })
    expect(big.net!.w).toBeGreaterThan(natural.net!.w)
    expect(big.net!.w).toBeLessThanOrEqual(Math.round(natural.net!.w * BADGE_FRAME_REGISTRY.network.shapes.poster.maxUpscale) + 1)
  })
  it("nfr + qfr insieme: entrambe le cornici rispettate", async () => {
    const nf = parseBadgeFrame("100,20,200,60")!
    const qf = parseBadgeFrame("600,850,300,100")!
    const r = await render({ network: true, quality: "4K", extra: { networkFrame: nf, qualityFrame: qf } })
    const nb = frameToPx(nf, STD_W, STD_H)
    const qb = frameToPx(qf, STD_W, STD_H)
    const nc = centre(r.net as Rect)
    near(nc.x, nb.left + nb.w / 2)
    near(nc.y, nb.top + nb.h / 2)
    const qc = centre(r.geo.families.quality as Rect)
    near(qc.x, qb.left + qb.w / 2)
    near(qc.y, qb.top + qb.h / 2)
  })
  it("network: tight virtual frame keeps size/position, and a 5 permille move shifts by the delta", async () => {
    const base = await render({ network: true })
    const nb = base.net!
    const virtual = frameFromReportedBox(nb, STD_W, STD_H, 0)
    const framed = await render({ network: true, extra: { networkFrame: virtual } })
    expect(Math.abs(framed.net!.w - nb.w)).toBeLessThanOrEqual(1)
    expect(Math.abs(framed.net!.h - nb.h)).toBeLessThanOrEqual(1)
    expect(Math.abs(framed.net!.left - nb.left)).toBeLessThanOrEqual(1)
    expect(Math.abs(framed.net!.top - nb.top)).toBeLessThanOrEqual(1)
    const moved = await render({ network: true, extra: { networkFrame: moveFrame(virtual, 5, 0) } })
    expect(Math.abs(moved.net!.w - nb.w)).toBeLessThanOrEqual(1)
    expect(Math.abs(moved.net!.left - nb.left - (5 * STD_W) / 1000)).toBeLessThanOrEqual(1.5)
  })

  it("nfr wins over fixed coordinates (follow off): position comes from the frame", async () => {
    const nf = parseBadgeFrame("100,20,200,60")!
    const nb = frameToPx(nf, STD_W, STD_H)
    const r = await render({ network: true, extra: { networkFrame: nf, networkLogoFollowTitle: false, networkFixedX: 400, networkFixedY: 600 } })
    const nc = centre(r.net as Rect)
    near(nc.x, nb.left + nb.w / 2)
    near(nc.y, nb.top + nb.h / 2)
    expect((r.net as { followTitle?: boolean }).followTitle).toBe(false)
    expect(r.geo.framed?.network).toBe(true)
  })
})

describe("badge-frame: separate ratings frame (sfr) render", () => {
  const SEP = [
    { id: "imdb", value: 8.1 },
    { id: "rt", value: 92 },
    { id: "tmdb", value: 7.4 },
  ]
  const sepOf = (geo: BadgeGeometryReport) => geo.families.separate

  it("portrait: the column is contain-fit and centred in the box (never larger)", async () => {
    const nf = parseBadgeFrame("780,120,160,460")!
    const box = frameToPx(nf, STD_W, STD_H)
    const r = await render({ separateRatings: SEP, extra: { separateFrame: nf } })
    expect(r.geo.framed?.separate).toBe(true)
    const s = sepOf(r.geo)!
    // Il bitmap include il pad ombra laterale: tolleranza di 2px sul box visibile.
    expect(s.w).toBeLessThanOrEqual(box.w + 2)
    expect(s.h).toBeLessThanOrEqual(box.h + 2)
    near(centre(s).x, box.left + box.w / 2)
    near(centre(s).y, box.top + box.h / 2)
  })

  it("portrait: without a frame the legacy column placement is unchanged (null is byte-identical)", async () => {
    const legacy = await render({ separateRatings: SEP })
    const nulls = await render({ separateRatings: SEP, extra: { separateFrame: null } })
    expect(nulls.buf.equals(legacy.buf)).toBe(true)
    expect(legacy.geo.framed?.separate).not.toBe(true)
  })

  it("landscape: the frame applies on the landscape canvas", async () => {
    const nf = parseBadgeFrame("300,100,200,300")!
    const box = frameToPx(nf, LAND_W, LAND_H)
    const r = await render({ landscape: true, separateRatings: SEP, extra: { separateFrame: nf } })
    expect(r.geo.framed?.separate).toBe(true)
    const s = sepOf(r.geo)!
    near(centre(s).x, box.left + box.w / 2)
    near(centre(s).y, box.top + box.h / 2)
  })

  it("frame wins over the manual column anchor", async () => {
    const nf = parseBadgeFrame("780,120,160,460")!
    const box = frameToPx(nf, STD_W, STD_H)
    const r = await render({ separateRatings: SEP, extra: { separateFrame: nf, separateAnchor: "tl", separateBadgeOffsetX: 40, separateBadgeOffsetY: 40 } })
    const s = sepOf(r.geo)!
    near(centre(s).x, box.left + box.w / 2)
    near(centre(s).y, box.top + box.h / 2)
  })

  it("a wide frame reflows the ratings into columns (grid, like the quality group)", async () => {
    // Box largo e basso: la griglia orizzontale rende i marchi più grandi
    // della colonna singola (che resterebbe stretta e altissima).
    const nf = parseBadgeFrame("40,600,920,120")!
    const r = await render({ separateRatings: SEP, extra: { separateFrame: nf } })
    const s = sepOf(r.geo)!
    // La griglia larga è più larga che alta; la colonna storica sarebbe il contrario.
    expect(s.w).toBeGreaterThan(s.h)
    const wide = await render({ separateRatings: SEP })
    expect(wide.geo.families.separate!.w).toBeLessThan(wide.geo.families.separate!.h)
  })
})

describe("badge-frame: separate notch moves only on the vertical edges", () => {
  const SEP = [
    { id: "imdb", value: 8.1 },
    { id: "tmdb", value: 7.4 },
  ]
  it("notchFrameToEdge pins X to the poster edge and keeps Y/size", () => {
    const base = { x: 300, y: 120, w: 200, h: 300 }
    expect(notchFrameToEdge(base, "right")).toEqual({ x: 800, y: 120, w: 200, h: 300 })
    expect(notchFrameToEdge(base, "left")).toEqual({ x: 0, y: 120, w: 200, h: 300 })
  })
  it("notch render: the plate sits on the chosen edge and slides along it with the frame Y", async () => {
    const right = await render({ separateRatings: SEP, separateRatingsStyle: "column-notch-crema", extra: { separateFrame: parseBadgeFrame("500,100,200,200") } })
    const left = await render({ separateRatings: SEP, separateRatingsStyle: "column-notch-crema", extra: { separateFrame: parseBadgeFrame("0,100,200,200") } })
    const rightBox = right.geo.families.separate!
    const leftBox = left.geo.families.separate!
    // Centro a destra del canvas (500 px largo) per la cornice a destra, a sinistra per quella a sinistra.
    expect(rightBox.left + rightBox.w / 2).toBeGreaterThan(250)
    expect(leftBox.left + leftBox.w / 2).toBeLessThan(250)
    // La Y della cornice scorre la linguetta lungo il bordo: più in basso = top maggiore.
    const lower = await render({ separateRatings: SEP, separateRatingsStyle: "column-notch-crema", extra: { separateFrame: parseBadgeFrame("500,600,200,200") } })
    expect(lower.geo.families.separate!.top).toBeGreaterThan(rightBox.top + 50)
    // Lo stesso bordo (destra) in entrambi i casi.
    expect(lower.geo.families.separate!.left).toBe(rightBox.left)
  })
  it("notch left mirrors the content: the plate hugs the left edge", async () => {
    const left = await render({ separateRatings: SEP, separateRatingsStyle: "column-notch-crema", extra: { separateFrame: parseBadgeFrame("0,10,200,300") } })
    const b = left.geo.families.separate!
    expect(b.left).toBeLessThan(20)
  })
})

describe("allineamento logo (5° componente `a`)", () => {
  it("round-trip: 0 alto, 1 centro, 2 = basso = nessun suffisso", async () => {
    const m = await import("@/lib/badge-frame")
    expect(m.canonicalBadgeFrameParam("10,20,300,200,0")).toBe("10,20,300,200,0")
    expect(m.canonicalBadgeFrameParam("10,20,300,200,1")).toBe("10,20,300,200,1")
    expect(m.canonicalBadgeFrameParam("10,20,300,200,2")).toBe("10,20,300,200")
    expect(m.canonicalBadgeFrameParam("10,20,300,200,3")).toBeNull()
    expect(m.canonicalBadgeFrameParam("10,20,300,200,1,1")).toBeNull()
  })
  it("scartato fuori dalla famiglia logo (nessuna chiave cache superflua)", async () => {
    const m = await import("@/lib/badge-frame")
    const p = new URLSearchParams("nfr=10,20,300,200,1&lfr=10,20,300,200,1&nfrf=10,20,300,200,0")
    m.canonicalizeFrameParams(p, false)
    expect(p.get("nfr")).toBe("10,20,300,200")
    expect(p.get("lfr")).toBe("10,20,300,200,1")
    expect(p.get("nfrf")).toBe("10,20,300,200")
  })
  it("rank/extra: stesso significato assoluto, il centro (default storico) non scrive suffisso", async () => {
    const m = await import("@/lib/badge-frame")
    const p = new URLSearchParams("rfr=10,20,300,200,1&xfr=10,20,300,200,0&lfr=10,20,300,200,2&gfr=10,20,300,200,0")
    m.canonicalizeFrameParams(p, false)
    expect(p.get("rfr")).toBe("10,20,300,200")
    expect(p.get("xfr")).toBe("10,20,300,200,0")
    expect(p.get("lfr")).toBe("10,20,300,200")
    expect(p.get("gfr")).toBe("10,20,300,200")
    const q = new URLSearchParams("rfr=10,20,300,200,2")
    m.canonicalizeFrameParams(q, false)
    expect(q.get("rfr")).toBe("10,20,300,200,2")
  })
  it("frameAlignY / frameWithAlignY: default per famiglia, nessun suffisso al default", async () => {
    const m = await import("@/lib/badge-frame")
    const f = { x: 1, y: 2, w: 30, h: 40 }
    expect(m.frameAlignY("logo", f)).toBe("bottom")
    expect(m.frameAlignY("rank", f)).toBe("middle")
    expect(m.frameWithAlignY("rank", f, "middle")).toEqual(f)
    expect(m.frameWithAlignY("rank", f, "top").a).toBe(0)
    expect(m.frameWithAlignY("rank", f, "bottom").a).toBe(2)
    expect(m.frameWithAlignY("logo", f, "bottom")).toEqual(f)
    expect(m.frameWithAlignY("logo", f, "middle").a).toBe(1)
  })
  it("move/resize/notch/clamp preservano `a`", async () => {
    const m = await import("@/lib/badge-frame")
    const f = { x: 100, y: 100, w: 300, h: 200, a: 1 as const }
    expect(m.moveFrame(f, 10, 10).a).toBe(1)
    expect(m.resizeFrame(f, "se", 10, 10).a).toBe(1)
    expect(m.notchFrameToEdge(f, "right").a).toBe(1)
    expect(m.clampBadgeFrame(f).a).toBe(1)
    expect(m.serializeBadgeFrame({ x: 1, y: 2, w: 30, h: 40 })).toBe("1,2,30,40")
  })
})
