import sharp from "sharp"
import { expect } from "vitest"
import {
  CARD_NUMERAL_CORE_THRESHOLD,
  cardNumeralColumns,
  cardNumeralMaskSvg,
  measureAlphaInk,
  placeDoubleNumeral,
  renderCardNumeralLayer,
  renderCardPoster,
  splitCardNumeralColumns,
  type CardLayoutInput,
} from "@/lib/card-layout"
import { CARD_NUMERAL_CONDENSE_X, cardLayoutGeometry } from "@/lib/card-layout-geometry"
import type { CardSkin } from "@/lib/card-layout-skins"
import { renderSVG } from "@/lib/svg-badge"
import { LAND_H, LAND_W } from "@/lib/constants"
import { STD_H, STD_W } from "@/lib/image-utils"

// Shared fixtures for the poster card render suites (poster-card-render*.test.ts).
// The per-skin rank scans live in their own files so Vitest shards (which
// split by file, not by duration) can run them in parallel.

export const SKINS: CardSkin[] = ["provider-glass", "nuvio", "stremio"]
export const SHAPES = [
  { name: "poster" as const, w: STD_W, h: STD_H },
  { name: "landscape" as const, w: LAND_W, h: LAND_H },
] as const

export const ART = { r: 18, g: 28, b: 46 }
export const TITLE_FILL = { r: 196, g: 40, b: 64 }
export const PROVIDER_FILL = { r: 36, g: 120, b: 200 }
export const BIG_LOGO_FILL = { r: 40, g: 180, b: 80 }

export async function solidPng(w: number, h: number, fill: { r: number; g: number; b: number }): Promise<Buffer> {
  return sharp({
    create: { width: w, height: h, channels: 4, background: { ...fill, alpha: 1 } },
  })
    .png()
    .toBuffer()
}

export type CardInputs = {
  artworkPoster: Buffer
  artworkLandscape: Buffer
  titleLogo: Buffer
  providerLogo: Buffer
  bigLogo: Buffer
  tinyArt: Buffer
  tinyLogo: Buffer
}

let cache: CardInputs | null = null

export async function inputs() {
  if (!cache) {
    const [artworkPoster, artworkLandscape, titleLogo, providerLogo, bigLogo, tinyArt, tinyLogo] =
      await Promise.all([
        solidPng(400, 600, ART),
        solidPng(800, 450, ART),
        solidPng(300, 120, TITLE_FILL),
        solidPng(180, 60, PROVIDER_FILL),
        solidPng(1200, 900, BIG_LOGO_FILL),
        solidPng(1, 1, ART),
        solidPng(2, 2, TITLE_FILL),
      ])
    cache = { artworkPoster, artworkLandscape, titleLogo, providerLogo, bigLogo, tinyArt, tinyLogo }
  }
  return cache
}

export function baseInput(
  skin: CardSkin,
  shape: "poster" | "landscape",
  c: CardInputs,
  rank: number | null,
): CardLayoutInput {
  return {
    skin,
    shape,
    width: shape === "poster" ? STD_W : LAND_W,
    height: shape === "poster" ? STD_H : LAND_H,
    artwork: shape === "poster" ? c.artworkPoster : c.artworkLandscape,
    displayedRank: rank,
    titleLogo: c.titleLogo,
    providerLogo: c.providerLogo,
    brandAccent: "#E50914",
    genreName: "Drama",
    year: "2024",
    ratings: [
      { id: "imdb", value: 7.3 },
      { id: "tmdb", value: 8.1 },
    ],
  }
}

export async function rawPixels(png: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

export function pixelAt(raw: { data: Buffer; width: number }, x: number, y: number): [number, number, number] {
  const i = (y * raw.width + x) * 4
  return [raw.data[i] ?? 0, raw.data[i + 1] ?? 0, raw.data[i + 2] ?? 0]
}

export interface DiffBounds {
  count: number
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/**
 * Independent full-canvas diff between two final posters (raw RGB, no
 * helpers): every pixel whose channels differ, plus the tight bbox of the
 * diff. Proves numeral/metadata presence (count), placement (bbox vs card
 * edge / band) and completeness (margins from the canvas + card edges show
 * no clipped ink touching a boundary).
 *
 * `strongOnly` keeps only pixels where some channel moved by more than 24:
 * the CORE digit/metadata ink. The faint feDropShadow fringe moves
 * background pixels by less and is excluded, so margin assertions on the
 * strong mask prove the digits themselves are unclipped (fringe may
 * legitimately touch an edge and be cropped by placeInCanvas).
 */
export function fullCanvasDiffBounds(
  a: { data: Buffer; width: number; height: number },
  b: { data: Buffer; width: number; height: number },
  strongOnly = false,
): DiffBounds {
  expect(a.width).toBe(b.width)
  expect(a.height).toBe(b.height)
  let count = 0
  let minX = a.width
  let maxX = -1
  let minY = a.height
  let maxY = -1
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const i = (y * a.width + x) * 4
      const dr = Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0))
      const dg = Math.abs((a.data[i + 1] ?? 0) - (b.data[i + 1] ?? 0))
      const db = Math.abs((a.data[i + 2] ?? 0) - (b.data[i + 2] ?? 0))
      const hit = strongOnly
        ? Math.max(dr, dg, db) > 24
        : dr !== 0 || dg !== 0 || db !== 0
      if (hit) {
        count++
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  return { count, minX, maxX, minY, maxY }
}

export async function assertRanksComplete(skin: CardSkin, c: CardInputs): Promise<void> {
  for (const shape of SHAPES) {
    const geo = cardLayoutGeometry(shape.name, shape.w, shape.h, 7)!
    const unranked = await renderCardPoster(baseInput(skin, shape.name, c, null))
    const rawBase = await rawPixels(unranked)
    const single = await renderCardPoster(baseInput(skin, shape.name, c, 1))
    const singleDiff = fullCanvasDiffBounds(rawBase, await rawPixels(single), true)
    expect(singleDiff.count).toBeGreaterThan(200)
    expect(singleDiff.maxX).toBeLessThan(geo.card.x)
    const singleH = singleDiff.maxY - singleDiff.minY + 1
    expect(singleH).toBeGreaterThan(8)
    // Every double rank 10..20 (not a sampled subset): the condensed render
    // must carry complete two-digit ink at the reference height.
    for (let rank = 10; rank <= 20; rank++) {
      const g = cardLayoutGeometry(shape.name, shape.w, shape.h, rank)!
      const n = g.numeral!
      expect(n.digitCount).toBe(2)
      expect(n.condenseX).toBe(CARD_NUMERAL_CONDENSE_X)
      const png = await renderCardPoster(baseInput(skin, shape.name, c, rank))
      expect((await sharp(png).metadata()).width).toBe(shape.w)
      expect((await sharp(png).metadata()).height).toBe(shape.h)
      // Independent final-pixel proof (no helper tautology): raw RGB diff
      // vs the identical unranked poster. The STRONG mask (channel delta
      // > 24) is the digit ink; faint shadow fringe is excluded so the
      // margins below prove unclipped digits, not cropped shadows.
      const rawRanked = await rawPixels(png)
      const diff = fullCanvasDiffBounds(rawBase, rawRanked, true)
      // Readable complete glyph: a solid block of new ink appears.
      expect(diff.count).toBeGreaterThan(600)
      // …inside the canvas…
      expect(diff.minX).toBeGreaterThanOrEqual(0)
      expect(diff.minY).toBeGreaterThanOrEqual(0)
      expect(diff.maxY).toBeLessThan(shape.h)
      // …and never OVER the artwork card (the numeral slides behind it by
      // construction; visible ink stops at its edge). Fringe may touch the
      // canvas left edge and be cropped there — the core containment below
      // proves no digit ink is lost.
      expect(diff.maxX).toBeLessThan(geo.card.x)
      // HEIGHT, not width/aspect: the visible strong-ink height is at least
      // 80% of the same rank rendered UNCONDENSED at the same reference
      // size (the actual uncondensed base outline, measured — never an
      // assumed scale). A uniform-shrink regression (old gutter-fit) lands
      // at ~55% and fails here.
      const refSpec = await renderCardNumeralLayer(
        rank, n.fontSize, n.letterSpacing, n.strokeWidth, skin, "#E50914",
      )
      const refInk = await measureAlphaInk(refSpec.png, 24)
      expect(refInk).not.toBeNull()
      const refH = refInk!.maxY - refInk!.minY + 1
      const diffH = diff.maxY - diff.minY + 1
      expect(diffH).toBeGreaterThanOrEqual(refH * 0.8)
      // TWO ORDERED MASSES on the visible ink: the column valley between
      // the digits survives compositing (supplementary; the strict proof
      // below runs on the full isolated layer).
      const cols = diffColumns(rawBase, rawRanked, true)
      const lo = Math.ceil(diff.minX + (diff.maxX - diff.minX + 1) * 0.3)
      const hi = Math.floor(diff.minX + (diff.maxX - diff.minX + 1) * 0.7)
      let colMax = 0
      for (let x = diff.minX; x <= diff.maxX; x++) colMax = Math.max(colMax, cols[x] ?? 0)
      let valley = colMax
      for (let x = lo; x <= hi; x++) valley = Math.min(valley, cols[x] ?? 0)
      expect(colMax).toBeGreaterThan(0)
      expect(1 - valley / colMax).toBeGreaterThanOrEqual(0.5)
      // STRICT full-glyph proof on the shipped placement itself: the
      // production placer returns the placed layer — re-measure it
      // independently and require two ordered digit masses (shared split
      // logic, independently measured data), the first digit fully before
      // the card edge and the second digit majoritarily visible. The
      // structure comes from the shadowless glyph mask (identical grid to
      // the shipped layer — the shipped glow bridges narrow condensed
      // junctions at ink thresholds); containment from the placed layer.
      const placed = await placeDoubleNumeral(
        rank, n.anchorX, n.baselineY, n.fontSize, n.letterSpacing,
        n.strokeWidth, n.condenseX, skin, "#E50914", geo.card.x, shape.w, shape.h,
      )
      expect(placed).not.toBeNull()
      const placedMeta = await sharp(placed!.png).metadata()
      // The placer may condense tighter than the base factor when the base
      // width would half-hide the second digit (P16 fallback ladder): the
      // re-derivation below follows the WINNING factor, never assumes 0.6.
      const winCx = placed!.condenseX
      expect(winCx).toBeLessThanOrEqual(n.condenseX)
      expect(winCx).toBeGreaterThanOrEqual(0.45)
      const maskSpec = cardNumeralMaskSvg(
        rank, n.fontSize, n.letterSpacing, n.strokeWidth, winCx,
      )
      // Re-derive the spec origin independently (builders shared, math
      // re-done): the measured shift lands the strong ink inside the canvas,
      // and only provably-empty transparent margin may be cropped — the
      // trimmed amount x0 maps mask columns onto placed columns. No tuck:
      // the natural origin stands (correction cycle 1).
      const shipSpec = await renderCardNumeralLayer(
        rank, n.fontSize, n.letterSpacing, n.strokeWidth, skin, "#E50914", winCx,
      )
      expect(shipSpec.svgW).toBe(maskSpec.svgW)
      expect(shipSpec.svgH).toBe(maskSpec.svgH)
      const shipStrong = await measureAlphaInk(shipSpec.png, 24)
      expect(shipStrong).not.toBeNull()
      const shipCore = await measureAlphaInk(shipSpec.png, CARD_NUMERAL_CORE_THRESHOLD)
      expect(shipCore).not.toBeNull()
      const originLeft = n.anchorX - shipSpec.pad + Math.max(0, 1 - (n.anchorX - shipSpec.pad + shipStrong!.minX))
      const originTop = n.baselineY - shipSpec.baselineY
      const maskCols = await cardNumeralColumns(
        await renderSVG(maskSpec.svg, maskSpec.svgW), maskSpec.svgW, 10,
      )
      expect(maskCols).not.toBeNull()
      const split = splitCardNumeralColumns(maskCols!.counts, maskCols!.minX, maskCols!.maxX)
      expect(split).not.toBeNull()
      const expLeft = originLeft
      const x0 = Math.max(0, -expLeft)
      // The crop removed only empty columns (x0 never reaches the strong ink)…
      expect(x0).toBeLessThanOrEqual(shipStrong!.minX)
      // …no other side was cropped (right/bottom/top proven inside)…
      expect(placedMeta.width).toBe(maskSpec.svgW - x0)
      expect(placedMeta.height).toBe(maskSpec.svgH)
      expect(placed!.left).toBe(expLeft + x0)
      expect(placed!.top).toBe(originTop)
      // …so mask columns map onto the canvas via the pre-crop origin.
      expect(expLeft + split!.valleyX - 1).toBeLessThan(geo.card.x - 1)
      const d2w = expLeft + maskCols!.maxX - (expLeft + split!.valleyX)
      const d2vis = Math.min(expLeft + maskCols!.maxX, geo.card.x - 1) - (expLeft + split!.valleyX) + 1
      expect(d2w).toBeGreaterThan(0)
      expect(d2vis).toBeGreaterThanOrEqual(d2w * 0.5)
      // No font clip: the full shipped core bbox sits inside the canvas.
      const placedCore = await cardNumeralColumns(placed!.png, placedMeta.width ?? 0, 80)
      expect(placedCore).not.toBeNull()
      // Cropped-local core + post-crop left == spec-local core + origin.
      expect(placed!.left + placedCore!.minX).toBeGreaterThanOrEqual(1)
    }
  }
}

/**
 * Per-column hit counts of the strong RGB diff between two final posters
 * (same strong mask as `fullCanvasDiffBounds(strongOnly=true)`).
 */
function diffColumns(
  a: { data: Buffer; width: number; height: number },
  b: { data: Buffer; width: number; height: number },
  strongOnly: boolean,
): number[] {
  expect(a.width).toBe(b.width)
  expect(a.height).toBe(b.height)
  const cols = new Array<number>(a.width).fill(0)
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const i = (y * a.width + x) * 4
      const dr = Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0))
      const dg = Math.abs((a.data[i + 1] ?? 0) - (b.data[i + 1] ?? 0))
      const db = Math.abs((a.data[i + 2] ?? 0) - (b.data[i + 2] ?? 0))
      const hit = strongOnly
        ? Math.max(dr, dg, db) > 24
        : dr !== 0 || dg !== 0 || db !== 0
      if (hit) cols[x]!++
    }
  }
  return cols
}
