import type { BadgeFont } from "../badge-styles"
import { BADGE_BOX_PAD_X_FACTOR, escSvg, estimateTextWidth, fontFamilyFor, textFitAttrs } from "./core"
import { TOP_SHADOW_FILTER, TOP_SHADOW_PAD, badgeTextBox } from "./primitives"
import { KNOCKOUT_INK_OPACITY, KNOCKOUT_SHADOW_FILTER, knockoutOuterShadow } from "./top-badges"

/** Glyph ink of the `naked` tier on a LIGHT top (dark ink). */
export const QUALITY_NAKED_INK_LIGHT = "#000000"

/** Glyph ink of the `naked` tier on a DARK top (light ink). */
export const QUALITY_NAKED_INK_DARK = "#ffffff"


/**
 * Light drop shadow of the `naked` style (tier AND default age pill): the
 * glyphs have no plate and no halo, so the shadow must sit strictly BEHIND
 * the ink and stay subtle. `TOP_SHADOW_FILTER` (dx3/dy3/blur3.5/alpha0.65) is
 * the plate shadow and reads as a heavy box on bare text, so this dedicated
 * tight variant (same recipe as `KNOCKOUT_SHADOW_FILTER`) keeps the text
 * readable on busy artwork without drawing a border. One group filter = one
 * shadow, never a double pass.
 */
export const QUALITY_NAKED_SHADOW_FILTER = `<filter id="qks" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1" stdDeviation="2" flood-color="#000000" flood-opacity="0.35"/></filter>`


/** Contained radius (x box height) of the `knockout` tags, tier and age. */
export const KNOCKOUT_RADIUS_FACTOR = 0.18

/** Slightly warm white body shared by the `knockout` tags, tier and age. */
export const KNOCKOUT_BG = "#f5f1ee"

/** Tier glyph size on the `knockout` tag (x the box font). */
const KNOCKOUT_GLYPH_FACTOR = 1.28

export function buildQualityNakedSvg(
  quality: string,
  fs: number,
  topLight: boolean = false,
  font: BadgeFont = "inter",
  /** Fixed visible box width (group column); absent = natural width. */
  targetW?: number,
) {
  const { glyphFs, textW, totalW, boxH } = badgeTextBox(quality, fs, BADGE_BOX_PAD_X_FACTOR, font, targetW)
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD * 2
  const ox = TOP_SHADOW_PAD
  const oy = TOP_SHADOW_PAD
  const cx = ox + totalW / 2
  const cy = oy + boxH / 2
  const ink = topLight ? QUALITY_NAKED_INK_LIGHT : QUALITY_NAKED_INK_DARK
  const attributes = `x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(quality, font)}" font-weight="700" font-size="${glyphFs}" letter-spacing="0.06em"${textFitAttrs(textW)}`
  // Single ink pass, no stroke underlay: the old background-tone halo drew a
  // border around the glyphs. Readability is the light shadow behind the ink.
  const inkEl = `<text ${attributes} fill="${ink}">${escSvg(quality)}</text>`
  const defs = `<defs>${QUALITY_NAKED_SHADOW_FILTER}</defs>`
  const bodyEl = `<g filter="url(#qks)">${inkEl}</g>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}${bodyEl}</svg>`, w: renderW, h: renderH }
}


/**
 * Knockout tag for the `knockout` quality style: opaque warm-white
 * rounded tag (contained radius, not a full pill) with the tier glyphs cut
 * out via SVG mask, so the poster shows through the letters. The tag box
 * keeps the standard pill metrics (same totalW/boxH from the base `fs`),
 * while the mask glyphs render extra-bold at `KNOCKOUT_GLYPH_FACTOR` x `fs`
 * with no tracking, so the label reads as one compact mark. With `targetW` (group column) the visible box
 * is pinned to the canonical 4K width and the box font is reduced to fit the
 * label (`fitBadgeGlyphFs`), so the same tag recipe serves every tier without
 * changing the column band. The shared translucent 3D shadow stays on the
 * masked rect (hole edges only) plus a LIGHT outer ring from
 * `knockoutOuterShadow`, strictly outside the tag box. The cut-out letters
 * carry the `KNOCKOUT_INK_OPACITY` black ink drawn OVER the artwork that
 * shows through them: the glyph reads as dark ink while the artwork keeps
 * the rest of the color (no stroke, no opaque fill that would hide the poster).
 */
export function buildQualityKnockoutSvg(
  quality: string,
  fs: number,
  font: BadgeFont = "inter",
  /** Fixed visible box width (group column); absent = natural width. */
  targetW?: number,
  /** Horizontal box padding (x the box font). */
  padXFactor: number = BADGE_BOX_PAD_X_FACTOR,
) {
  const { glyphFs, totalW, boxH } = badgeTextBox(quality, fs, padXFactor, font, targetW)
  const r = Math.round(boxH * KNOCKOUT_RADIUS_FACTOR)
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD * 2
  const ox = TOP_SHADOW_PAD
  const oy = TOP_SHADOW_PAD
  const cx = ox + totalW / 2
  const cy = oy + boxH / 2
  const family = fontFamilyFor(quality, font)
  // Oversized mask glyphs inside the unchanged box: more ink width/height
  // than the box font, clamped to the interior with a small margin so
  // resvg never clips (all tiers/fonts).
  const maskFs = Math.round(glyphFs * KNOCKOUT_GLYPH_FACTOR)
  const maskNatural = Math.max(estimateTextWidth(quality, maskFs, font), maskFs)
  const maskMargin = Math.max(2, Math.round(glyphFs * 0.15))
  const maskTextW = Math.min(maskNatural, Math.max(totalW - maskMargin * 2, maskFs))
  const fit = textFitAttrs(maskTextW)
  const shadow = knockoutOuterShadow("qko", renderW, renderH, { x: ox, y: oy, w: totalW, h: boxH, r })
  // One glyph geometry feeds BOTH the mask (black = hole) and the ink layer:
  // any drift between the two would leave an ink fringe on the white body or
  // an un-inked hole.
  const glyphAttrs = `x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-family="${family}" font-weight="900" font-size="${maskFs}"${fit}`
  const defs = `<defs><mask id="qkm"><rect x="${ox}" y="${oy}" width="${totalW}" height="${boxH}" rx="${r}" fill="#ffffff"/><text ${glyphAttrs} fill="#000000">${escSvg(quality)}</text></mask>${shadow.defs}${TOP_SHADOW_FILTER}${KNOCKOUT_SHADOW_FILTER}</defs>`
  const bgEl = `<rect x="${ox}" y="${oy}" width="${totalW}" height="${boxH}" rx="${r}" fill="${KNOCKOUT_BG}" mask="url(#qkm)" filter="url(#tds)"/>`
  // Ink above the masked tag: inside the cut-outs the white body is
  // transparent, so a group-opacity layer composites the black over the
  // artwork instead of over the white tag.
  const inkEl = `<g opacity="${KNOCKOUT_INK_OPACITY}"><text ${glyphAttrs} fill="#000000">${escSvg(quality)}</text></g>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}${shadow.layer}${bgEl}${inkEl}</svg>`, w: renderW, h: renderH }
}


/**
 * Horizontal padding of the age `knockout` tag (sober alternative style,
 * age ONLY): roomier than the shared quality builder for long labels
 * (VM14/PG-13/TV-MA).
 */
export const AGE_KNOCKOUT_PAD_X_FACTOR = 1.0


/** Contained radius of the age plates (emphasis family; the `knockout` tag
 *  uses `KNOCKOUT_RADIUS_FACTOR`). */
export const AGE_KNOCKOUT_RADIUS_FACTOR = 0.30


/**
 * Age `knockout` tag: the SAME recipe as the quality tier tag (body, radius,
 * extra-bold cut-out glyphs, ink layer, shadow), with roomier padding for the
 * longer labels (VM14/PG-13/TV-MA).
 */
export function buildAgeKnockoutSvg(
  label: string,
  fs: number,
  font: BadgeFont = "inter",
  /** Fixed visible box width (group column); absent = natural width. */
  targetW?: number,
) {
  return buildQualityKnockoutSvg(label, fs, font, targetW, AGE_KNOCKOUT_PAD_X_FACTOR)
}

// ---------------------------------------------------------------------------
// Stile `gradient`: glifi extra-bold su una PLACCA scura traslucida. Un solo
// builder per tier (4K/FHD/HD/SD), età (12/PG-13/TV-MA) e marchi A/V
// (DV/ATMOS/IMAX/HDR/HDR10+/combo DV+ATMOS): cambia solo il fill dei glifi —
// bianco pieno per tier ed età, gradiente orizzontale per formato
// (`GRADIENT_MARK_STOPS` in `quality-badge-styles.ts`). Zero asset raster:
// l'etichetta è sempre un parametro di render.
// ---------------------------------------------------------------------------
