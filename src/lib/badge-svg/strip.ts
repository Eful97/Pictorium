import type { BadgeFont } from "../badge-styles"
import { AV_PLATE_RADIUS_FACTOR, AV_PLATE_STROKE_WIDTH, GRADIENT_PLATE_BG, GRADIENT_PLATE_STROKE } from "../quality-badge-styles"
import { badgeBoxHeight, escSvg, fontFamilyFor, textFitAttrs } from "./core"
import { TOP_SHADOW_FILTER, TOP_SHADOW_PAD, badgeTextBox, fitBadgeGlyphFs, pinnedBadgeTextWidth } from "./primitives"

/** Separator glyph between strip segments (single source). */
export const QUALITY_STRIP_SEPARATOR = "·"

/** Separator paint opacity (user requirement: 0.45). */
export const QUALITY_STRIP_SEPARATOR_OPACITY = 0.45

/**
 * Lateral plate padding of the strip, as a fraction of the glyph size. Airier
 * than the shared `BADGE_BOX_PAD_X_FACTOR` (0.75): a merged plate needs visible
 * breathing room at both ends, so the border never hugs the first/last glyph.
 * Strip-only — every other badge keeps the shared padding.
 */
export const QUALITY_STRIP_PAD_X_FACTOR = 1.05

/**
 * Max segments on one strip line. Two glyph runs per line keep the plate
 * compact, so a third segment already wraps onto the next, centered line of
 * the SAME plate (`tier · age` / `mark`). Rows are filled row-major two by
 * two, so a wrapped strip reads 2+1, 2+2, 2+2+1, …
 */
export const QUALITY_STRIP_MAX_SEGMENTS_PER_ROW = 2

/** Vertical gap between the two lines of a wrapped strip (fraction of `fs`). */
export const QUALITY_STRIP_ROW_GAP_FACTOR = 0.12


/**
 * Max badges per line in the `row` quality-group layout. Same 2-rule as the
 * merged strip (single source): row-major 2+1, 2+2, 2+2+1 with the shorter
 * last line centred. The `stacked` layout never wraps (one per line).
 *
 * @alias
 */
export const QUALITY_GROUP_ROW_MAX_ITEMS = QUALITY_STRIP_MAX_SEGMENTS_PER_ROW


/** One painted segment box, in the returned bitmap's own coordinates. */
export interface StripBadgeSegmentBox {
  readonly top: number
  readonly left: number
  readonly w: number
  readonly h: number
}


export interface StripBadgeSvgResult {
  readonly svg: string
  readonly w: number
  readonly h: number
  /** One box per non-empty input label, in the same order. */
  readonly segments: readonly StripBadgeSegmentBox[]
}


/**
 * Merged `strip` plate: one dark plate, one glyph run per segment and a `·`
 * at `QUALITY_STRIP_SEPARATOR_OPACITY` between them. Up to
 * `QUALITY_STRIP_MAX_SEGMENTS_PER_ROW` segments share one line; a longer set
 * fills the next, centered line of the SAME plate two by two (row-major: 3 →
 * 2+1, 4 → 2+2, 5 → 2+2+1), so the old single overlong run never happens and
 * the odd last row is centered under the full one (one rect, one shadow
 * filter). `maxW` (optional visible width cap) shrinks the glyph size through
 * `fitBadgeGlyphFs` — never stretch, never clip — while every line keeps the
 * `badgeBoxHeight(fs)` band (the common group band, so the anchor/scale chain
 * is unchanged; every extra row adds one band plus
 * `QUALITY_STRIP_ROW_GAP_FACTOR`).
 */
/** Optional non-text strip segment (e.g. a logo): its width at a glyph size
 *  and its SVG centred on (cx, cy); null = the label stays text. */
export type StripSegmentGlyph = (
  label: string,
  glyphFs: number,
) => { readonly w: number; readonly render: (cx: number, cy: number) => string } | null


export function buildStripBadgeSvg(
  labels: readonly string[],
  fs: number,
  font: BadgeFont = "inter",
  maxW?: number,
  segmentGlyph?: StripSegmentGlyph,
): StripBadgeSvgResult {
  const texts = labels.map((label) => label.trim()).filter((label) => label !== "")
  const boxH = badgeBoxHeight(fs)
  const limit = maxW != null && maxW > 0 ? Math.round(maxW) : undefined
  /**
   * Segment split: `QUALITY_STRIP_MAX_SEGMENTS_PER_ROW` segments per line,
   * filled row-major (3 → 2+1, 4 → 2+2, 5 → 2+2+1). Identities are never
   * reordered and each row is centered inside the shared plate below.
   */
  const lines = (all: readonly string[]): string[][] => {
    const rows: string[][] = []
    for (let i = 0; i < all.length; i += QUALITY_STRIP_MAX_SEGMENTS_PER_ROW) {
      rows.push(all.slice(i, i + QUALITY_STRIP_MAX_SEGMENTS_PER_ROW))
    }
    return rows.length > 0 ? rows : [[]]
  }
  const measure = (glyphFs: number) => {
    // `badgeTextBox` with padXFactor 0 = natural shared run (tracking and
    // `textLength` estimate); the plate padding is applied ONCE below.
    const sepFs = Math.max(1, Math.round(glyphFs * 0.9))
    const sepW = pinnedBadgeTextWidth(QUALITY_STRIP_SEPARATOR, sepFs, font)
    const sepGap = Math.max(2, Math.round(glyphFs * 0.30))
    // Strip-only airier lateral padding (the shared recipe stays 0.75).
    const padX = Math.round(glyphFs * QUALITY_STRIP_PAD_X_FACTOR)
    const rowGap = Math.max(2, Math.round(glyphFs * QUALITY_STRIP_ROW_GAP_FACTOR))
    const rows = lines(texts).map((row) => {
      const segW = row.map((text) => segmentGlyph?.(text, glyphFs)?.w ?? badgeTextBox(text, glyphFs, 0, font).textW)
      const contentW =
        segW.reduce((sum, w) => sum + w, 0) +
        (row.length > 0 ? (row.length - 1) * (sepW + sepGap * 2) : 0)
      return { texts: row, segW, contentW, w: contentW + padX * 2 }
    })
    const plateW = Math.max(1, ...rows.map((row) => row.w))
    const plateH = rows.length * boxH + (rows.length - 1) * rowGap
    return { rows, sepFs, sepW, sepGap, padX, rowGap, plateW, plateH }
  }
  // Fit the run inside the visible cap. A single line keeps the shared
  // one-label estimate fast path; a wrapped strip starts from the natural
  // size (the joined estimate of two lines would over-shrink) and is trimmed
  // by the bounded loop below.
  let glyphFs =
    texts.length > 0 && texts.length <= QUALITY_STRIP_MAX_SEGMENTS_PER_ROW && limit != null
      ? fitBadgeGlyphFs(texts.join(` ${QUALITY_STRIP_SEPARATOR} `), fs, limit, QUALITY_STRIP_PAD_X_FACTOR, font)
      : fs
  let metrics = measure(glyphFs)
  if (limit != null) {
    for (let guard = 0; metrics.plateW > limit && glyphFs > 4 && guard < 16; guard++) {
      glyphFs -= 1
      metrics = measure(glyphFs)
    }
  }
  const totalW = Math.max(1, metrics.plateW)
  const plateH = Math.max(1, metrics.plateH)
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = plateH + TOP_SHADOW_PAD * 2
  const ox = TOP_SHADOW_PAD
  const oy = TOP_SHADOW_PAD
  const plateR = Math.round(boxH * AV_PLATE_RADIUS_FACTOR)
  const plateStrokeW = AV_PLATE_STROKE_WIDTH
  // Same plate recipe as the `gradient` family: stroke centred on the path,
  // the rect inset by half the width so the visible border sits on the box.
  const plateEl =
    `<rect x="${ox + plateStrokeW / 2}" y="${oy + plateStrokeW / 2}" width="${Math.max(1, totalW - plateStrokeW)}" height="${Math.max(1, plateH - plateStrokeW)}" rx="${plateR}" fill="${GRADIENT_PLATE_BG}" stroke="${GRADIENT_PLATE_STROKE}" stroke-width="${plateStrokeW}"/>`
  const segments: StripBadgeSegmentBox[] = []
  const runs: string[] = []
  metrics.rows.forEach((row, rowIndex) => {
    const rowTop = oy + rowIndex * (boxH + metrics.rowGap)
    const rowCenterY = rowTop + boxH / 2
    // Each line is centred inside the same plate: a shorter second line never
    // hangs off one edge.
    let cursor = ox + Math.round((totalW - row.w) / 2) + metrics.padX
    for (let i = 0; i < row.texts.length; i++) {
      const textW = row.segW[i]
      const text = row.texts[i]
      segments.push({ top: rowTop, left: cursor, w: textW, h: boxH })
      const custom = segmentGlyph?.(text, glyphFs)
      if (custom) runs.push(custom.render(cursor + textW / 2, rowCenterY))
      else runs.push(
        `<text x="${cursor + textW / 2}" y="${rowCenterY}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(text, font)}" font-weight="700" font-size="${glyphFs}" letter-spacing="0.06em" fill="#ffffff"${textFitAttrs(textW)}>${escSvg(text)}</text>`,
      )
      cursor += textW
      if (i < row.texts.length - 1) {
        runs.push(
          `<text x="${cursor + metrics.sepGap + metrics.sepW / 2}" y="${rowCenterY}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(QUALITY_STRIP_SEPARATOR, font)}" font-weight="700" font-size="${metrics.sepFs}" fill="#ffffff" opacity="${QUALITY_STRIP_SEPARATOR_OPACITY}"${textFitAttrs(metrics.sepW)}>${QUALITY_STRIP_SEPARATOR}</text>`,
        )
        cursor += metrics.sepGap * 2 + metrics.sepW
      }
    }
  })
  const defs = `<defs>${TOP_SHADOW_FILTER}</defs>`
  // ONE 3D shadow for the whole lockup (plate + every glyph run).
  const body = `<g filter="url(#tds)">${plateEl}${runs.join("")}</g>`
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}${body}</svg>`,
    w: renderW,
    h: renderH,
    segments,
  }
}

// ---------------------------------------------------------------------------
// Emphasis `mono` / `color` / `premium` / `nova`: the same visual vocabulary as
// the quality tier, applied to the DYNAMIC certification label
// (12/PG-13/TV-MA — no bundled numeric asset, the label is always a parameter).
// `mono` is shared with the quality tier: the quality `mono` tier renders its
// real label (4K/FHD/HD/SD) through this SAME builder, so tier and age can
// never diverge into two mono materials. `nova` is shared the same way with the
// quality tier AND the A/V marks (one dynamic material, zero raster assets).
// `color`/`premium` are age-only.
//
// Geometry is IDENTICAL to the age `knockout` tag for every label (same
// `AGE_KNOCKOUT_PAD_X_FACTOR` padding, `AGE_KNOCKOUT_RADIUS_FACTOR` radius,
// `badgeBoxHeight(fs)` height, base-`fs` glyphs with the shared technical
// tracking), so the top-right stack/offset/scale math and the per-item
// corrections are unchanged across age styles. Colors/frames reuse the
// EXISTING quality palettes (`quality-badge-styles.ts`): no new asset, no
// invented official age color. `standard`/`knockout` never pass through here.
// ---------------------------------------------------------------------------
