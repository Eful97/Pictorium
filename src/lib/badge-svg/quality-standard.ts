import type { BadgeFont } from "../badge-styles"
import { BADGE_BOX_PAD_X_FACTOR, escSvg, fontFamilyFor, textFitAttrs } from "./core"
import { SATIN_PILL_INK_DARK, SATIN_PILL_INK_LIGHT, SATIN_PILL_STROKE_DARK, SATIN_PILL_STROKE_LIGHT, SATIN_PILL_STROKE_WIDTH, TOP_SHADOW_FILTER, TOP_SHADOW_PAD, badgeTextBox, satinPillStops } from "./primitives"

export function buildQualityBadgeSvg(
  quality: string,
  fs: number,
  _textColor: string,
  _bg: string,
  topLight: boolean = false,
  font: BadgeFont = "inter",
  /** Fixed visible box width (group column); absent = natural width. */
  targetW?: number,
) {
  // Crenatura da marchio tecnico: 0.06em per intervallo. Il textLength è
  // pinnato sulla larghezza reale (stima + tracking) così il layout segue e
  // non comprime i glifi.
  const { glyphFs, textW, totalW, boxH } = badgeTextBox(quality, fs, BADGE_BOX_PAD_X_FACTOR, font, targetW)
  const r = Math.round(boxH / 2)
  const stroke = topLight ? SATIN_PILL_STROKE_LIGHT : SATIN_PILL_STROKE_DARK
  const fg = topLight ? SATIN_PILL_INK_LIGHT : SATIN_PILL_INK_DARK
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD * 2
  const ox = TOP_SHADOW_PAD
  const oy = TOP_SHADOW_PAD
  const textEl = `<text x="${ox + totalW / 2}" y="${oy + boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(quality, font)}" font-weight="700" font-size="${glyphFs}" letter-spacing="0.06em" fill="${fg}"${textFitAttrs(textW)}>${escSvg(quality)}</text>`
  const defs = `<defs><linearGradient id="qg" x1="0" y1="0" x2="0" y2="1">${satinPillStops(topLight)}</linearGradient>${TOP_SHADOW_FILTER}</defs>`
  const bgEl = `<rect x="${ox}" y="${oy}" width="${totalW}" height="${boxH}" rx="${r}" fill="url(#qg)" stroke="${stroke}" stroke-width="${SATIN_PILL_STROKE_WIDTH}" filter="url(#tds)"/>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}${bgEl}${textEl}</svg>`, w: renderW, h: renderH }
}

// ---------------------------------------------------------------------------
// `naked` quality (full group): the standard text run with NO plate. Geometry
// is the standard pill box verbatim (`badgeTextBox` with
// `BADGE_BOX_PAD_X_FACTOR`, `badgeBoxHeight`, `TOP_SHADOW_PAD`, same
// natural/pinned width), so w/h, the group column (`markRefWidth`),
// anchor/scale/offset and caps are unchanged; only the gradient rect + its
// stroke are gone.
//
// Ink inverts against the background polarity (black on a light top, white on
// a dark top) — the pill ink would be unreadable without its container, and a
// stroke halo around the glyphs reads as a border (the thing this style must
// NOT have). Readability comes from a single LIGHT drop shadow behind the ink
// instead: no halo, no plate, no stroke, so the box corners stay fully
// transparent and the glyphs get exactly one shadow (never doubled).
// The SAME builder also renders the default age pill in this style (identical
// box). A/V marks reuse the existing bare ink path (`renderBareAvIcon`) in
// `poster-service.ts`: same polarity ink, no plate, no halo; their height is
// the asset aspect, never stretched to the text box.
// ---------------------------------------------------------------------------
