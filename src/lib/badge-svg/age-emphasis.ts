import type { BadgeFont } from "../badge-styles"
import { AV_PLATE_STROKE_WIDTH, COLOR_MARK_GLYPH, COLOR_MARK_PLATE_BG, COLOR_MARK_PLATE_STROKE, PREMIUM_PLATE_BG, PREMIUM_PLATE_STROKE, QUALITY_TIER_ICON_RADIUS_RATIO, premiumAccentHex } from "../quality-badge-styles"
import { escSvg, fontFamilyFor, textFitAttrs } from "./core"
import { SATIN_PILL_INK_DARK, SATIN_PILL_INK_LIGHT, TOP_SHADOW_FILTER, TOP_SHADOW_PAD, badgeTextBox } from "./primitives"
import { AGE_KNOCKOUT_PAD_X_FACTOR, AGE_KNOCKOUT_RADIUS_FACTOR } from "./quality-naked"

/** Shared emphasis style family. `mono` is shared by the quality tier/AV
 *  marks, `nova` by the quality tier/AV marks/every age badge (one material,
 *  see below); `color`/`premium` stay age-only; `outline` is shared by the
 *  quality tier, the age badge and every A/V mark (one wireframe material). */
export type AgeEmphasisStyle = "mono" | "color" | "premium" | "nova" | "outline" | "cinema"

// ---------------------------------------------------------------------------
// `cinema` (age-only): black home-video plate with a metallic rim, white
// glyphs lifted slightly up and a glowing accent bar under them whose colour
// encodes the age severity parsed from the dynamic label (no per-label asset).
// ---------------------------------------------------------------------------

/** Cinema body gradient (top → bottom). */
export const AGE_CINEMA_BODY_TOP = "#1a1a1c"

export const AGE_CINEMA_BODY_BOTTOM = "#000000"

/** Cinema metallic rim stops (top-left → bottom-right). */
export const AGE_CINEMA_RIM_STOPS = ["#f4f4f6", "#9a9aa0", "#e6e6ea", "#7a7a80"] as const

/** Severity accents: all ages → adults, plus neutral for unknown labels. */
export const AGE_CINEMA_ACCENTS = {
  all: "#34c759",
  guidance: "#00c7be",
  teen: "#ffcc00",
  teenPlus: "#ffb020",
  mature: "#ff8a00",
  adult: "#ff3b30",
  unknown: "#8e8e93",
} as const

const AGE_CINEMA_ALL = new Set(["G", "U", "L", "AL", "T", "TV-Y", "TV-G", "E"])
const AGE_CINEMA_GUIDANCE = new Set(["PG", "TV-PG"])
const AGE_CINEMA_ADULT = new Set(["R", "NC-17", "X", "TV-MA"])

/**
 * Accent colour for an age label. Known letter ratings win first (NC-17 is
 * adult, not "17"), then the first number in the label (VM14, FSK 16, R18+,
 * MA15+, TV-Y7). A bare "A" stays unknown: adults-only in India, all ages
 * elsewhere.
 */
export function ageCinemaAccent(label: string): string {
  const key = label.trim().toUpperCase()
  if (AGE_CINEMA_ALL.has(key)) return AGE_CINEMA_ACCENTS.all
  if (AGE_CINEMA_GUIDANCE.has(key)) return AGE_CINEMA_ACCENTS.guidance
  if (AGE_CINEMA_ADULT.has(key)) return AGE_CINEMA_ACCENTS.adult
  const m = key.match(/\d+/)
  if (!m) return AGE_CINEMA_ACCENTS.unknown
  const n = Number(m[0])
  if (n === 0) return AGE_CINEMA_ACCENTS.all
  if (n < 12) return AGE_CINEMA_ACCENTS.guidance
  if (n < 14) return AGE_CINEMA_ACCENTS.teen
  if (n < 16) return AGE_CINEMA_ACCENTS.teenPlus
  if (n < 18) return AGE_CINEMA_ACCENTS.mature
  return AGE_CINEMA_ACCENTS.adult
}


/** High-contrast mono ink on a dark top (white, like the mono tier marks). */
export const AGE_MONO_INK_DARK = "#ffffff"


/** High-contrast mono ink on a light top (black, like the mono tier marks). */
export const AGE_MONO_INK_LIGHT = "#000000"


/** Mono frame stroke as a fraction of `fs`: ~7% of the box height, in the
 *  same optical range as the shipped mono tier asset frame (~8%). */
export const AGE_MONO_STROKE_FACTOR = 0.12


/** Minimum mono frame stroke (px): never a sub-pixel hairline at badge sizes. */
export const AGE_MONO_STROKE_MIN = 2

// ---------------------------------------------------------------------------
// `nova`: ONE dynamic material for every tech text badge — quality tier
// (4K/FHD/HD/SD), age certification (12/PG-13/TV-MA) and the A/V marks
// (DV/ATMOS/IMAX/HDR/HDR10+/merged DV+ATMOS). Near-black bluish plate with a
// metallic grey border gradient, an inner top highlight and bold white italic
// glyphs. No raster asset, no CDN, no per-format artwork: the label is always
// a render parameter.
// ---------------------------------------------------------------------------


/** Nova body gradient (top → bottom): near-black with a bluish cast. */
export const AGE_NOVA_BODY_TOP = "#0D1526"

export const AGE_NOVA_BODY_BOTTOM = "#0B1220"


/** Nova metallic border gradient (top-left → bottom-right). */
export const AGE_NOVA_BORDER_TOP = "#D6DCE5"

export const AGE_NOVA_BORDER_BOTTOM = "#6B7280"


/** Border thickness inside the box (px): kept inside so the visible footprint
 *  stays the age-family box. */
export const AGE_NOVA_BORDER_WIDTH = 1.5


/** Glyph fill (bold white, polarity-independent). */
export const AGE_NOVA_INK = "#ffffff"


/** Italic look: skewX in degrees, around the text centre (no new font file). */
export const AGE_NOVA_SKEW_X = -8


/** Inner top highlight (sheen) of the plate: white fade over the upper band. */
export const AGE_NOVA_HIGHLIGHT_TOP = 0.16

export const AGE_NOVA_HIGHLIGHT_END = 55

// ---------------------------------------------------------------------------
// `outline` (wireframe): the SAME dynamic material for quality tier, age badge
// and every A/V mark. A stroked rounded rect with no fill, an inner contrast
// scrim (so the glyphs stay readable on busy artwork) and satin-pill ink
// glyphs. No raster asset, no per-format artwork: the label is a parameter.
// ---------------------------------------------------------------------------


/** Outline stroke on a LIGHT top (dark wireframe, like the satin pill rule). */
export const AGE_OUTLINE_STROKE_LIGHT = "rgba(0,0,0,0.62)"

/** Outline stroke on a DARK top (light wireframe). */
export const AGE_OUTLINE_STROKE_DARK = "rgba(255,255,255,0.72)"

/** Stroke width as a fraction of `fs` (grows with the badge). */
export const AGE_OUTLINE_STROKE_FACTOR = 0.09

/** Minimum outline stroke (px): never a sub-pixel hairline at badge sizes. */
export const AGE_OUTLINE_STROKE_MIN = 1.5

/** Inner scrim on a LIGHT top (dark protective veil under the white ink). */
export const AGE_OUTLINE_SCRIM_LIGHT = "rgba(0,0,0,0.22)"

/** Inner scrim on a DARK top (light protective veil under the dark ink). */
export const AGE_OUTLINE_SCRIM_DARK = "rgba(255,255,255,0.55)"


/**
 * Emphasis tag (`mono`/`color`/`premium`/`nova`). One shared recipe:
 * the box is the age family box (byte-identical footprint to the age
 * knockout), only the ink/plate changes (`mono`/`nova` are ALSO the quality
 * tier material — see below):
 *
 * - `mono`: bare monochrome frame + glyphs in high-contrast white/black by
 *   top polarity, NO satin fill/plate. This is the SINGLE mono material: the
 *   quality `mono` tier renders its real label (4K/FHD/HD/SD) through the
 *   same builder, so tier and age can never diverge.
 * - `color`: white glyph (`COLOR_MARK_GLYPH`) on the dark tier plate with
 *   the yellow tier border (`COLOR_MARK_PLATE_*`, palette sampled from the
 *   shipped `quality-badges/color` tier asset).
 * - `premium`: gold design accent (`premiumAccentHex("gold")`) on the compact
 *   neutral dark premium plate (`PREMIUM_PLATE_*`).
 * - `nova`: near-black bluish body, metallic grey border gradient, inner top
 *   highlight and bold white glyphs with a `skewX` italic feel. Polarity
 *   independent (the plate is always dark). This is the SINGLE Nova material:
 *   the quality tier (4K/FHD/HD/SD) and every A/V mark (DV/ATMOS/IMAX/HDR/
 *   HDR10+/merged DV+ATMOS) render their real label through this same branch,
 *   so tier, age and formats can never diverge into two Nova looks.
 * - `outline`: wireframe rounded rect with `fill="none"`, a polarity-adaptive
 *   stroke (`AGE_OUTLINE_STROKE_*`, width `max(1.5, 0.09 × fs)`) and an inner
 *   contrast scrim (`AGE_OUTLINE_SCRIM_*`) under satin-pill ink glyphs. Also
 *   the SINGLE wireframe material for the quality tier and every A/V mark.
 *
 * Plate borders stay INSIDE the box (shared AV plate rule) so the visible
 * footprint is the same as the age knockout for the same label. With
 * `targetW` (group column) the box is pinned to the canonical 4K width and
 * long labels reduce the glyph font (`fitBadgeGlyphFs`) instead of growing
 * the column; height/radius remain those of the base `fs`. Without `targetW`
 * the box still grows with the pinned text estimate (standalone history).
 * Only the shared 3D shadow is applied (`TOP_SHADOW_FILTER`).
 */
export function buildAgeEmphasisSvg(
  label: string,
  fs: number,
  style: AgeEmphasisStyle,
  topLight: boolean = false,
  font: BadgeFont = "inter",
  /** Fixed visible box width (group column); absent = natural width. */
  targetW?: number,
) {
  const { glyphFs, textW, totalW, boxH } = badgeTextBox(label, fs, AGE_KNOCKOUT_PAD_X_FACTOR, font, targetW)
  // Age family radius: same contained rectangle as the age knockout tag.
  const r = Math.round(boxH * AGE_KNOCKOUT_RADIUS_FACTOR)
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD * 2
  const ox = TOP_SHADOW_PAD
  const oy = TOP_SHADOW_PAD
  const cx = ox + totalW / 2
  const cy = oy + boxH / 2
  const family = fontFamilyFor(label, font)
  if (style === "nova") {
    // Metal ring (border gradient) under a near-black body, a soft top sheen
    // for depth, then the white italic glyph run: one shadow over the lockup.
    // No stroke on the body (the ring IS the border) and no raster artwork.
    const bw = AGE_NOVA_BORDER_WIDTH
    const innerW = Math.max(1, totalW - bw * 2)
    const innerH = Math.max(1, boxH - bw * 2)
    const innerR = Math.max(0, r - bw)
    const defs = `<defs><linearGradient id="anvg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${AGE_NOVA_BODY_TOP}"/><stop offset="100%" stop-color="${AGE_NOVA_BODY_BOTTOM}"/></linearGradient><linearGradient id="anbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${AGE_NOVA_BORDER_TOP}"/><stop offset="100%" stop-color="${AGE_NOVA_BORDER_BOTTOM}"/></linearGradient><linearGradient id="anvh" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffffff" stop-opacity="${AGE_NOVA_HIGHLIGHT_TOP}"/><stop offset="${AGE_NOVA_HIGHLIGHT_END}%" stop-color="#ffffff" stop-opacity="0"/></linearGradient>${TOP_SHADOW_FILTER}</defs>`
    const borderEl = `<rect x="${ox}" y="${oy}" width="${totalW}" height="${boxH}" rx="${r}" fill="url(#anbg)"/>`
    const bodyEl = `<rect x="${ox + bw}" y="${oy + bw}" width="${innerW}" height="${innerH}" rx="${innerR}" fill="url(#anvg)"/>`
    const sheenEl = `<rect x="${ox + bw}" y="${oy + bw}" width="${innerW}" height="${innerH}" rx="${innerR}" fill="url(#anvh)"/>`
    // Italic feel without a new font: the run is skewed around its own centre,
    // so the label stays optically centred. The age-family padding (~1.0 × fs
    // per side) is far larger than the skew displacement at any size → the
    // glyphs never clip the plate.
    const textEl = `<g transform="translate(${cx} ${cy}) skewX(${AGE_NOVA_SKEW_X}) translate(${-cx} ${-cy})"><text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-family="${family}" font-weight="700" font-size="${glyphFs}" letter-spacing="0.06em" fill="${AGE_NOVA_INK}"${textFitAttrs(textW)}>${escSvg(label)}</text></g>`
    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}<g filter="url(#tds)">${borderEl}${bodyEl}${sheenEl}${textEl}</g></svg>`,
      w: renderW,
      h: renderH,
    }
  }
  if (style === "cinema") {
    // Metallic rim ring under a black body; glyphs lifted by ~0.14 × fs so
    // the severity bar fits under them inside the box (footprint unchanged).
    // The bar is drawn twice: a blurred copy for the glow, a crisp one on top.
    const bw = Math.max(1.5, Math.round(fs * 0.06 * 2) / 2)
    const innerW = Math.max(1, totalW - bw * 2)
    const innerH = Math.max(1, boxH - bw * 2)
    const innerR = Math.max(0, r - bw)
    const accent = ageCinemaAccent(label)
    const textCy = cy - fs * 0.14
    const barH = Math.max(2, Math.round(fs * 0.14 * 2) / 2)
    const barW = Math.max(1, Math.min(textW, innerW - fs * 0.6))
    const barX = cx - barW / 2
    const barY = cy + fs * 0.4
    const rimStops = AGE_CINEMA_RIM_STOPS.map((c, i) => `<stop offset="${Math.round((i / (AGE_CINEMA_RIM_STOPS.length - 1)) * 100)}%" stop-color="${c}"/>`).join("")
    const defs = `<defs><linearGradient id="acmb" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${AGE_CINEMA_BODY_TOP}"/><stop offset="100%" stop-color="${AGE_CINEMA_BODY_BOTTOM}"/></linearGradient><linearGradient id="acmr" x1="0" y1="0" x2="1" y2="1">${rimStops}</linearGradient><filter id="acmg" x="-20%" y="-300%" width="140%" height="700%"><feGaussianBlur stdDeviation="${Math.max(0.8, fs * 0.06)}"/></filter>${TOP_SHADOW_FILTER}</defs>`
    const rimEl = `<rect x="${ox}" y="${oy}" width="${totalW}" height="${boxH}" rx="${r}" fill="url(#acmr)"/>`
    const bodyEl = `<rect x="${ox + bw}" y="${oy + bw}" width="${innerW}" height="${innerH}" rx="${innerR}" fill="url(#acmb)"/>`
    const bar = `x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="${barH / 2}" fill="${accent}"`
    const barEls = `<rect ${bar} filter="url(#acmg)" opacity="0.8"/><rect ${bar}/>`
    const textEl = `<text x="${cx}" y="${textCy}" text-anchor="middle" dominant-baseline="central" font-family="${family}" font-weight="800" font-size="${glyphFs}" letter-spacing="0.06em" fill="#ffffff"${textFitAttrs(textW)}>${escSvg(label)}</text>`
    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}<g filter="url(#tds)">${rimEl}${bodyEl}</g>${barEls}${textEl}</svg>`,
      w: renderW,
      h: renderH,
    }
  }
  if (style === "outline") {
    // Wireframe material: a stroked rounded rect with NO fill (stroke centered
    // on the path and kept inside the box, so the visible footprint is the
    // age family box), an inner contrast scrim that protects the glyphs from
    // busy artwork and satin-pill ink glyphs (same polarity rule as the
    // `standard` pill: light top → dark scrim + white ink, dark top → light
    // scrim + dark ink). One shadow over the whole lockup.
    const sw = Math.max(AGE_OUTLINE_STROKE_MIN, Math.round(fs * AGE_OUTLINE_STROKE_FACTOR))
    const stroke = topLight ? AGE_OUTLINE_STROKE_LIGHT : AGE_OUTLINE_STROKE_DARK
    const scrim = topLight ? AGE_OUTLINE_SCRIM_LIGHT : AGE_OUTLINE_SCRIM_DARK
    const ink = topLight ? SATIN_PILL_INK_LIGHT : SATIN_PILL_INK_DARK
    const outerX = ox + sw / 2
    const outerY = oy + sw / 2
    const outerW = Math.max(1, totalW - sw)
    const outerH = Math.max(1, boxH - sw)
    const innerX = ox + sw
    const innerY = oy + sw
    const innerW = Math.max(1, totalW - sw * 2)
    const innerH = Math.max(1, boxH - sw * 2)
    const innerR = Math.max(0, r - sw)
    const frameEl = `<rect x="${outerX}" y="${outerY}" width="${outerW}" height="${outerH}" rx="${r}" fill="none" stroke="${stroke}" stroke-width="${sw}"/>`
    const scrimEl = `<rect x="${innerX}" y="${innerY}" width="${innerW}" height="${innerH}" rx="${innerR}" fill="${scrim}"/>`
    const textEl = `<text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-family="${family}" font-weight="700" font-size="${glyphFs}" letter-spacing="0.06em" fill="${ink}"${textFitAttrs(textW)}>${escSvg(label)}</text>`
    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}"><defs>${TOP_SHADOW_FILTER}</defs><g filter="url(#tds)">${frameEl}${scrimEl}${textEl}</g></svg>`,
      w: renderW,
      h: renderH,
    }
  }
  const monoInk = topLight ? AGE_MONO_INK_LIGHT : AGE_MONO_INK_DARK
  const plateBg = style === "color" ? COLOR_MARK_PLATE_BG : PREMIUM_PLATE_BG
  const plateStroke = style === "color" ? COLOR_MARK_PLATE_STROKE : PREMIUM_PLATE_STROKE
  const glyphFill = style === "color"
    ? COLOR_MARK_GLYPH
    : style === "premium"
      ? premiumAccentHex("gold")
      : monoInk
  const textEl = `<text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-family="${family}" font-weight="700" font-size="${glyphFs}" letter-spacing="0.06em" fill="${glyphFill}"${textFitAttrs(textW)}>${escSvg(label)}</text>`
  // Border stroke centered on the path is kept INSIDE the box (same rule as
  // the AV plates): the visible outer edge lands on the age family box.
  const strokeW = style === "mono" ? Math.max(AGE_MONO_STROKE_MIN, Math.round(fs * AGE_MONO_STROKE_FACTOR)) : AV_PLATE_STROKE_WIDTH
  const rectW = Math.max(1, totalW - strokeW)
  const rectH = Math.max(1, boxH - strokeW)
  const rectX = ox + strokeW / 2
  const rectY = oy + strokeW / 2
  const shapeEl = style === "mono"
    ? `<rect x="${rectX}" y="${rectY}" width="${rectW}" height="${rectH}" rx="${r}" fill="none" stroke="${monoInk}" stroke-width="${strokeW}"/>`
    : `<rect x="${rectX}" y="${rectY}" width="${rectW}" height="${rectH}" rx="${Math.round(boxH * QUALITY_TIER_ICON_RADIUS_RATIO)}" fill="${plateBg}" stroke="${plateStroke}" stroke-width="${strokeW}"/>`
  // One shadow over the whole lockup (frame/plate + glyphs), like the plates.
  const bodyEl = `<g filter="url(#tds)">${shapeEl}${textEl}</g>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}"><defs>${TOP_SHADOW_FILTER}</defs>${bodyEl}</svg>`, w: renderW, h: renderH }
}

// ---------------------------------------------------------------------------
// Età `artwork`: adesivo dinamico nello stesso linguaggio dei PNG
// `quality-badges/artwork/*` (cornice argento, piastra nera, filo + bagliore
// rosso in basso a destra, lettere bianche pulite). L'etichetta è un parametro
// (testo libero, vedi certification.ts): nessun asset. Builder SEPARATO da
// `buildAgeEmphasisSvg` perché gli altri stili non possano finire per errore
// nel suo fallback premium. Polvere solo sulla piastra nera (clipPath), seed
// fisso → output deterministico. Gli id usano il prefisso `aw` e sono
// riscritti da `namespaceSvgIds`.
// ---------------------------------------------------------------------------
