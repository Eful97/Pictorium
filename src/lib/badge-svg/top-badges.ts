import type { BadgeFont } from "../badge-styles"
import { textColorForBg } from "../accent-color"
import { BADGE_BOX_PAD_X_FACTOR, RANKING_FONT_WEIGHT, badgeBoxHeight, escSvg, estimateTextWidth, fontFamilyFor, normalizeBadgeFont, textFitAttrs } from "./core"
import { mixHex, usableAccent } from "./genre-styles"
import { pillStops, TOP_SHADOW_FILTER, TOP_SHADOW_PAD, glassStops, satinPillStops } from "./primitives"

/**
 * Leggera ombra esterna dei tag `knockout` (tier qualità e marchi A/V):
 * alone morbido, senza offset 3D e con alpha bassa, quanto basta a staccare
 * il tag bianco da un artwork chiaro. Non sostituisce `TOP_SHADOW_FILTER`
 * (che resta sul rect mascherato del tag): vedi `knockoutOuterShadow` per il
 * perché serve un layer separato.
 */
export const KNOCKOUT_SHADOW_FILTER = `<filter id="kos" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1" stdDeviation="2" flood-color="#000000" flood-opacity="0.35"/></filter>`


/**
 * Ink opacity of the `knockout` glyphs (quality tier):
 * black painted OVER the artwork that stays visible through the tag cut-out.
 * Painting it on the opaque white body instead would only blend with white,
 * losing every artwork contribution; this way the letters read as stable dark
 * ink while the poster still contributes the remaining 45% of the final color.
 */
export const KNOCKOUT_INK_OPACITY = 0.55


/** Box del tag `knockout` su cui disegnare l'alone esterno. */
export interface KnockoutShadowBox {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly r: number
}


/**
 * Layer di ombra LEGGERA esterna per i tag `knockout` (tier qualità e marchi
 * A/V) — la mask tiene l'alone rigorosamente FUORI dal box del tag.
 *
 * Perché un layer separato: la mask del tag viene applicata DOPO il filtro,
 * quindi `TOP_SHADOW_FILTER` sul rect mascherato non lascia nessun alone
 * fuori dal tag (misurato a raster: zero pixel non trasparenti nel pad). Il
 * tag bianco resta perciò senza stacco su artwork chiaro. L'alone è
 * disegnato SOTTO il tag e la mask copre l'INTERO box (rettangolo pieno,
 * angoli compresi): nessuna ombra entra nelle tacche degli angoli né nei
 * ritagli delle lettere (lì passa solo l'artwork, sotto l'inchiostro del
 * builder) e la geometria del tag non cambia. Il caster mantiene il raggio reale del tag,
 * così l'alone fuori dal box segue la sagoma arrotondata.
 */
export function knockoutOuterShadow(
  maskId: string,
  renderW: number,
  renderH: number,
  box: KnockoutShadowBox,
): { defs: string; layer: string } {
  // Blocker SENZA raggio: deve coprire anche le tacche degli angoli dentro il
  // box (lì il tag è trasparente, ma un'ombra lì sembrerebbe un angolo
  // quadrato — la vecchia regressione che i test pinnano).
  const defs = `<mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="${renderW}" height="${renderH}"><rect x="0" y="0" width="${renderW}" height="${renderH}" fill="#ffffff"/><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="#000000"/></mask>`
  const layer = `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${box.r}" fill="#ffffff" mask="url(#${maskId})" filter="url(#kos)"/>`
  return { defs, layer }
}


/**
 * Raggio angoli placca ranking/extra default: squadrata ma non a spigolo
 * vivo (0.45 × fs ≈ 11px a fs 24). Vale solo per lo stile default; la pill
 * resta full-round per identità di stile.
 */
export const RANKING_DEFAULT_RADIUS_FACTOR = 0.45
const RANKING_DEFAULT_PAD_X_FACTOR = 0.9
const RANKING_DEFAULT_PAD_Y_FACTOR = 0.44
const RANKING_DEFAULT_TEXT_SCALE = 1.08
/** L'angolo divide la riga con i badge qualità: fianchi più stretti del centrale. */
const RANKING_CORNER_PAD_X_FACTOR = 0.65

/** Larghezza visibile della placca default (rank/extra): serve al cap di larghezza in `house.ts`. */
export function defaultPlateWidth(text: string, fs: number, font: BadgeFont): number {
  const scaled = fs * RANKING_DEFAULT_TEXT_SCALE
  return estimateTextWidth(text, scaled, font) + scaled * RANKING_DEFAULT_PAD_X_FACTOR * 2
}


export function buildRankingDefaultSvg(fullText: string, fs: number, textColor: string, _bg: string, topLight = false, flatBg?: string, detached = false, font: BadgeFont = "inter") {
  fs = Math.round(fs * RANKING_DEFAULT_TEXT_SCALE)
  const px = Math.round(fs * RANKING_DEFAULT_PAD_X_FACTOR)
  const textW = estimateTextWidth(fullText, fs, font)
  const totalW = textW + px * 2
  const boxH = fs + Math.round(fs * RANKING_DEFAULT_PAD_Y_FACTOR) * 2
  const r = Math.round(fs * RANKING_DEFAULT_RADIUS_FACTOR)
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD
  const ox = TOP_SHADOW_PAD
  const oy = 0
  const pathD = detached
    ? `M ${ox + r},${oy} L ${ox + totalW - r},${oy} A ${r},${r} 0 0,1 ${ox + totalW},${oy + r} L ${ox + totalW},${oy + boxH - r} A ${r},${r} 0 0,1 ${ox + totalW - r},${oy + boxH} L ${ox + r},${oy + boxH} A ${r},${r} 0 0,1 ${ox},${oy + boxH - r} L ${ox},${oy + r} A ${r},${r} 0 0,1 ${ox + r},${oy} Z`
    : `M ${ox},${oy} L ${ox + totalW},${oy} L ${ox + totalW},${oy + boxH - r} A ${r},${r} 0 0,1 ${ox + totalW - r},${oy + boxH} L ${ox + r},${oy + boxH} A ${r},${r} 0 0,1 ${ox},${oy + boxH - r} Z`
  const centerX = ox + totalW / 2
  const centerY = oy + boxH / 2
  // Placca accent su artwork scuro: fondo schiarito per staccare (nessun contorno).
  const lift = !!flatBg && !topLight
  const flat = lift ? mixHex(flatBg, 0.1) : flatBg
  const defs = `<defs><linearGradient id="rdg" x1="0" y1="0" x2="0" y2="1">${satinPillStops(topLight)}</linearGradient>${TOP_SHADOW_FILTER}</defs>`
  const textEl = `<text x="${centerX}" y="${centerY}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(fullText, font)}" font-weight="${RANKING_FONT_WEIGHT}" font-size="${fs}" fill="${textColor}"${textFitAttrs(textW)}>${escSvg(fullText)}</text>`
  // colored: tinta accent piatta (contratto storico); default: gradiente satinato.
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}<path d="${pathD}" fill="${flat ?? "url(#rdg)"}" filter="url(#tds)"/>${textEl}</svg>`, w: renderW, h: renderH }
}


/** `split` chip: left accent cell numeral size (em of the badge `fs`). */
export const SPLIT_NUMERAL_FS_FACTOR = 0.9

/** `split` chip: right satin cell label size (em of the badge `fs`). */
export const SPLIT_LABEL_FS_FACTOR = 0.72

/** `split` chip: auto-fit floor for the label (em of `fs`, never clipped). */
export const SPLIT_LABEL_MIN_FS_FACTOR = 0.55

/** `split` chip: contained rounded-rectangle radius (`0.30 × boxH`). */
export const SPLIT_RADIUS_FACTOR = 0.30

/** `split` chip: 1px inner divider between the two cells. */
export const SPLIT_DIVIDER_WIDTH = 1

/** `split` chip: optical gap on each side of the divider (em of `fs`). */
export const SPLIT_DIVIDER_GAP_FACTOR = 0.30

/**
 * `split` chip: FIXED mockup yellow for the numeral cell (`ac=`/scene accent
 * never tints it — the chip must always be the same recognizable mark).
 */
export const SPLIT_ACCENT_YELLOW = "#FCD34D"

/** `split` chip: numeral ink on the fixed yellow cell (measured 12.07:1). */
export const SPLIT_NUMERAL_INK = "#1a1a1a"

/** `split` chip: extra padding on the numeral cell for DOUBLE digits (+10%). */
export const SPLIT_DOUBLE_CELL_PAD_FACTOR = 1.1

/**
 * `split` chip: ink-bearing compensation of the numeral anchor (em of the
 * numeral font size, to the right, FRACTIONAL — never rounded to a whole
 * pixel). The advance-box center of Inter digits sits slightly right of the
 * rasterized ink center (~0.5px at 27px, ~1px on double digits): this keeps
 * the actual ink optically centered in the yellow cell. Calibrated on the
 * rendered PNG (ink margins symmetric within ±1px on "1"/"3"/"9"/"11"/"12"/
 * "20" at the badge base size).
 */
export const SPLIT_NUMERAL_INK_SHIFT_FACTOR = 0.018
/** Legacy neutral accent (kept for compatibility; the split chip is fixed yellow). */


export interface SplitChipInput {
  /** Rank numeral (left accent cell). */
  readonly numeral: string
  /** Period label (right satin cell). */
  readonly label: string
  readonly fs: number
  /**
   * Scene accent (or `ac=` override). Tints the numeral cell; falls back to
   * SPLIT_ACCENT_YELLOW when absent/neutral/invalid.
   */
  readonly accentColor?: string
  readonly topLight?: boolean
  /** Four rounded corners (badge detached from the top edge by `toy`). */
  readonly detached?: boolean
  readonly font?: BadgeFont
  /** Resolved satin-cell ink (already opacity-applied); absent = recipe. */
  readonly textColor?: string
  /**
   * Rendering width cap (poster px, same `pw - 20` aesthetic cap as the
   * ranking badge): the period label auto-fits down to
   * `SPLIT_LABEL_MIN_FS_FACTOR` instead of growing the chip past this width.
   */
  readonly maxWidth?: number
}


/**
 * `split` top badge (RANKING-ONLY, `rs=split`): ONE flat two-tone chip behind
 * the existing dispatcher (`buildHouseRankingSvg`), never a second renderer.
 *
 * - visible box: `textW + numeralPadX + 0.75fs` wide (numeral cell padding is
 *   +10% for double digits), `badgeBoxHeight(fs)` tall, radius `0.30 × boxH`
 *   (contained rounded rectangle, not a full pill);
 * - left cell: flat accent (`usableAccent(input.accentColor)` ?? `SPLIT_ACCENT_YELLOW`),
 *   rank numeral at `0.9em` / weight 900 with ink `textColorForBg(accent)` (or
 *   `SPLIT_NUMERAL_INK` on the yellow fallback), optically centered on the
 *   accent cell's ink box (`leftCellW / 2` plus the shared ink-bearing
 *   compensation `SPLIT_NUMERAL_INK_SHIFT_FACTOR`);
 *   double digits keep the +10% cell padding (box contract) and center the
 *   same way, single and double digits alike;
 * - 1px inner divider (polarity-adaptive) between the cells;
 * - right cell: the shared satin pill gradient (polarity from `topLight`)
 *   with the period label at `0.72em` / weight 600, auto-fit down to the
 *   `0.55em` floor for long localized words (never clipped, never past the
 *   `maxWidth` cap).
 *
 * Geometry/economy contract: one `<filter id="tds">` on the chip body and one
 * extra `<rect>` (the accent cell, clipped to the chip shape). The outline is
 * re-stroked above the accent rect so the 1.5px polarized border survives on
 * the covered edge. Extras never reach this builder: `xbs=split` is invalid
 * and the legacy `rs=split` fallback degrades to the default plate in
 * `buildHouseExtraSvg`.
 * `t`/`tl`/scale/offset stay the existing ones (bitmap resize downstream).
 */
export function buildSplitChipSvg(input: SplitChipInput): { svg: string; w: number; h: number } {
  const { fs, label } = input
  const numeral = input.numeral.trim()
  const font = normalizeBadgeFont(input.font)
  const topLight = input.topLight ?? false
  const detached = input.detached ?? false
  const px = Math.round(fs * BADGE_BOX_PAD_X_FACTOR)
  const numeralFs = Math.max(1, Math.round(fs * SPLIT_NUMERAL_FS_FACTOR))
  const numeralW = Math.max(estimateTextWidth(numeral, numeralFs, font), Math.round(numeralFs * 0.35))
  const cellGap = Math.max(2, Math.round(fs * SPLIT_DIVIDER_GAP_FACTOR))
  const dividerW = SPLIT_DIVIDER_WIDTH
  // Double digits keep the historical +10% numeral-cell padding (box
  // contract, unchanged), but the numeral is no longer anchored on the padded
  // advance box: that inset is asymmetric (`numeralPadX` on the left, the
  // divider gap `cellGap` on the right), so it read off-center. The anchor is
  // the accent cell's own center (`leftCellW / 2`) plus a small
  // em-proportional ink-bearing compensation, so the rasterized glyphs sit
  // optically centered (single and double digits alike).
  const doubleDigit = numeral.length >= 2
  const numeralPadX = doubleDigit ? Math.round(px * SPLIT_DOUBLE_CELL_PAD_FACTOR) : px
  const inkShift = numeralFs * SPLIT_NUMERAL_INK_SHIFT_FACTOR
  // Period label: 0.72em default, auto-fit down to the 0.55em floor when a
  // localized label (Aujourd'hui/Heute/…) would push the chip past the cap.
  // `textFitAttrs` pins the run to the measured width, so the label never
  // clips; the chip only grows with its real ink, never past `maxWidth` when
  // one is supplied (same `pw - 20` cap idiom as the ranking badge).
  const labelFloorFs = Math.max(1, Math.ceil(fs * SPLIT_LABEL_MIN_FS_FACTOR))
  let labelFs = Math.max(1, Math.round(fs * SPLIT_LABEL_FS_FACTOR))
  let labelW = label ? Math.max(estimateTextWidth(label, labelFs, font), Math.round(labelFs * 0.35)) : 0
  const maxCap = input.maxWidth && input.maxWidth > 0 ? input.maxWidth : Number.POSITIVE_INFINITY
  const chipW = (lw: number): number => Math.max(1, numeralW + lw + cellGap * 2 + dividerW + numeralPadX + px)
  while (label && labelFs > labelFloorFs && chipW(labelW) > maxCap) {
    labelFs -= 1
    labelW = Math.max(estimateTextWidth(label, labelFs, font), Math.round(labelFs * 0.35))
  }
  // Chip ink run = numeral + label + inner gaps + divider; padding is
  // `numeralPadX` (left cell) + `px` (right cell), see `chipW`.
  const totalW = chipW(labelW)
  const boxH = badgeBoxHeight(fs)
  const r = Math.round(boxH * SPLIT_RADIUS_FACTOR)
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD
  const ox = TOP_SHADOW_PAD
  const oy = 0
  const leftCellW = numeralPadX + numeralW + cellGap
  const pathD = detached
    ? `M ${ox + r},${oy} L ${ox + totalW - r},${oy} A ${r},${r} 0 0,1 ${ox + totalW},${oy + r} L ${ox + totalW},${oy + boxH - r} A ${r},${r} 0 0,1 ${ox + totalW - r},${oy + boxH} L ${ox + r},${oy + boxH} A ${r},${r} 0 0,1 ${ox},${oy + boxH - r} L ${ox},${oy + r} A ${r},${r} 0 0,1 ${ox + r},${oy} Z`
    : `M ${ox},${oy} L ${ox + totalW},${oy} L ${ox + totalW},${oy + boxH - r} A ${r},${r} 0 0,1 ${ox + totalW - r},${oy + boxH} L ${ox + r},${oy + boxH} A ${r},${r} 0 0,1 ${ox},${oy + boxH - r} Z`
  const centerY = oy + boxH / 2
  const stroke = topLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"
  const usable = usableAccent(input.accentColor)
  const accent = usable ?? SPLIT_ACCENT_YELLOW
  const numeralInk = usable ? textColorForBg(usable) : SPLIT_NUMERAL_INK
  const labelInk = input.textColor ?? (topLight ? "rgba(255,255,255,0.95)" : "rgba(0,0,0,0.88)")
  const defs = `<defs><linearGradient id="splg" x1="0" y1="0" x2="0" y2="1">${satinPillStops(topLight)}</linearGradient><clipPath id="splc"><path d="${pathD}"/></clipPath>${TOP_SHADOW_FILTER}</defs>`
  // Chip body: satin fill + polarized border + the single shared 3D shadow.
  const bodyEl = `<path d="${pathD}" fill="url(#splg)" stroke="${stroke}" stroke-width="1.5" filter="url(#tds)"/>`
  const dividerX = ox + leftCellW
  const inset = Math.round(fs * 0.16)
  const accentEl = `<rect x="${ox}" y="${oy}" width="${Math.max(1, leftCellW)}" height="${boxH}" fill="${accent}" clip-path="url(#splc)"/>`
  const dividerEl = `<line x1="${dividerX + dividerW / 2}" y1="${oy + inset}" x2="${dividerX + dividerW / 2}" y2="${oy + boxH - inset}" stroke="${topLight ? "rgba(0,0,0,0.20)" : "rgba(255,255,255,0.32)"}" stroke-width="${dividerW}"/>`
  // The accent rect covers the inner half of the chip stroke on its cell:
  // re-stroke the exact outline above it (same width/polarity, footprint
  // unchanged). The shadow already bleeds from the body path underneath.
  const outlineEl = `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="1.5"/>`
  const numeralX = ox + leftCellW / 2 + inkShift
  const numeralEl = `<text x="${numeralX}" y="${centerY}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(numeral, font)}" font-weight="900" font-size="${numeralFs}" fill="${numeralInk}"${textFitAttrs(numeralW)}>${escSvg(numeral)}</text>`
  const labelCenterX = ox + leftCellW + dividerW + cellGap + labelW / 2
  const labelEl = label
    ? `<text x="${labelCenterX}" y="${centerY}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(label, font)}" font-weight="600" font-size="${labelFs}" fill="${labelInk}"${textFitAttrs(labelW)}>${escSvg(label)}</text>`
    : ""
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}${bodyEl}${accentEl}${dividerEl}${outlineEl}${numeralEl}${labelEl}</svg>`,
    w: renderW,
    h: renderH,
  }
}


export function buildRankingPillSvg(fullText: string, fs: number, textColor: string, bg: string, topLight = false, useSatin = true, font: BadgeFont = "inter") {
  const px = Math.round(fs * BADGE_BOX_PAD_X_FACTOR)
  const textW = Math.max(estimateTextWidth(fullText, fs, font), fs)
  const totalW = textW + px * 2
  const boxH = badgeBoxHeight(fs)
  const r = boxH / 2
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD * 2
  const ox = TOP_SHADOW_PAD
  const oy = TOP_SHADOW_PAD
  const gradDef = useSatin ? `<linearGradient id="rpg" x1="0" y1="0" x2="0" y2="1">${pillStops(topLight)}</linearGradient>` : ""
  const fill = useSatin ? "url(#rpg)" : bg
  const stroke = topLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"
  const defs = gradDef ? `<defs>${gradDef}${TOP_SHADOW_FILTER}</defs>` : ""
  const filterAttr = useSatin ? ' filter="url(#tds)"' : ""
  const textEl = `<text x="${ox + totalW / 2}" y="${oy + boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(fullText, font)}" font-weight="700" font-size="${fs}" fill="${textColor}"${textFitAttrs(textW)}>${escSvg(fullText)}</text>`
  const bgEl = `<rect x="${ox}" y="${oy}" width="${totalW}" height="${boxH}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"${filterAttr}/>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}${bgEl}${textEl}</svg>`, w: renderW, h: renderH }
}


/**
 * Flat accent pill for the ranking `corner` style (top-left anchor):
 * same box model as the satin pill but flat-filled with `accentColorRank`
 * (already-resolved scene tint or `ac=` override), readability-preferred
 * text via `textColorForBg` (APCA: first candidate wins with a small Lc bias,
 * see COLORED_BADGE_LIGHT_TEXT_LC_BIAS).
 * No satin gradient, no stroke — only the shared 3D shadow.
 */
export function buildRankingCornerSvg(fullText: string, fs: number, accentColor: string, font: BadgeFont = "inter", topLight = false) {
  // Stessa geometria e stesso fondo della placca default (uniformità centro/angolo).
  fs = Math.round(fs * RANKING_DEFAULT_TEXT_SCALE)
  const px = Math.round(fs * RANKING_CORNER_PAD_X_FACTOR)
  const textW = Math.max(estimateTextWidth(fullText, fs, font), fs)
  const totalW = textW + px * 2
  const boxH = fs + Math.round(fs * RANKING_DEFAULT_PAD_Y_FACTOR) * 2
  const r = Math.round(fs * RANKING_DEFAULT_RADIUS_FACTOR)
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD * 2
  const ox = TOP_SHADOW_PAD
  const oy = TOP_SHADOW_PAD
  const textColor = textColorForBg(accentColor || "")
  const defs = `<defs>${TOP_SHADOW_FILTER}</defs>`
  const textEl = `<text x="${ox + totalW / 2}" y="${oy + boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(fullText, font)}" font-weight="700" font-size="${fs}" fill="${textColor}"${textFitAttrs(textW)}>${escSvg(fullText)}</text>`
  const bgEl = `<rect x="${ox}" y="${oy}" width="${totalW}" height="${boxH}" rx="${r}" fill="${topLight ? accentColor : mixHex(accentColor, 0.1)}" filter="url(#tds)"/>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}${bgEl}${textEl}</svg>`, w: renderW, h: renderH }
}


/**
 * Big standalone rank numeral for the ranking `number` style (look inspired
 * by PostersPlus `trending_rank.py`, independent SVG/resvg implementation):
 * bare Inter Bold digits with a vertical white→silver gradient and a soft
 * drop shadow. No plate, no ribbon, no "#" and no label — the number sits
 * directly on the artwork in the top corner (placement lives in
 * `poster-service.ts`, same anchor as `corner`, mirrored with `side=right`).
 * Sized as a fraction of the render width so it scales with `pw` like every
 * other badge; `topBadgeScale` applies downstream as a bitmap resize.
 */
/**
 * Correzione ottica dei numerali che hanno molto spazio vuoto a destra
 * dell'avanzamento: il `1` (e quindi `11`, `21`… quando è in coda) viene
 * centrato sull'AVANZAMENTO ma il suo inchiostro vive a sinistra dentro quella
 * cella, così il numero sembra spostato verso il bordo. Misurato sul render a
 * 1x, in frazioni di `fs`: Inter -0.035, Oswald -0.035, Barlow Condensed
 * -0.020 (il suo `1` ha un bearing diverso). Ogni altro digit sta entro
 * 0.01·fs, quindi resta byte-identico: la correzione si applica solo al `1`
 * finale.
 */
const NUMBER_ONE_OPTICAL_SHIFT_FACTOR: Readonly<Record<BadgeFont, number>> = {
  inter: 0.035,
  oswald: 0.035,
  "barlow-condensed": 0.02,
}

export function buildRankingNumberSvg(rank: number, pw: number, font: BadgeFont = "inter") {
  const digits = String(rank)
  // Digit ink height ≈ 0.145 × pw (era 0.19: troppo dominante, spingeva giù
  // il logo); Inter Bold digit cap height is ≈ 0.72em, so fs ≈ 0.145/0.72 × pw.
  // Tight tracking like display numerals at large sizes.
  const fs = Math.max(Math.round(pw * 0.2), 10)
  const track = -Math.round(fs * 0.03)
  const advances = [...digits].map((ch) => estimateTextWidth(ch, fs, font))
  const textW = Math.max(
    advances.reduce((a, b) => a + b, 0) + track * Math.max(0, digits.length - 1),
    fs * 0.35,
  )
  // Il `1` in coda trascina l'inchiostro a sinistra della cella di avanzamento.
  const opticalShift = digits.endsWith("1") ? Math.round(fs * NUMBER_ONE_OPTICAL_SHIFT_FACTOR[font]) : 0
  const inkH = Math.round(fs * 0.72)
  // Room for the soft shadow blur + offset on every side (no plate).
  const pad = Math.max(8, Math.round(pw * 0.03))
  const renderW = Math.ceil(textW) + pad * 2
  const renderH = inkH + pad * 2
  const blur = Math.max(2, Math.round(pw * 0.012))
  const off = Math.max(1, Math.round(pw * 0.004))
  const gradId = "ranknumg"
  const shadowId = "ranknumsh"
  const defs =
    `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0%" stop-color="#FFFFFF"/><stop offset="100%" stop-color="#E5E7EB"/></linearGradient>` +
    `<filter id="${shadowId}" x="-40%" y="-40%" width="180%" height="180%">` +
    `<feDropShadow dx="0" dy="${off}" stdDeviation="${blur}" flood-color="#000000" flood-opacity="0.59"/>` +
    `</filter></defs>`
  const textEl =
    `<text x="${pad + textW / 2 + opticalShift}" y="${renderH / 2}" text-anchor="middle" dominant-baseline="central" ` +
    `font-family="${fontFamilyFor(digits, font)}" font-weight="${RANKING_FONT_WEIGHT}" font-size="${fs}" ` +
    `fill="url(#${gradId})" filter="url(#${shadowId})"${textFitAttrs(textW)}>${escSvg(digits)}</text>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}${textEl}</svg>`, w: renderW, h: renderH }
}


export function buildRankingGlassSvg(fullText: string, fs: number, textColor: string, _bg: string, topLight: boolean, font: BadgeFont = "inter") {
  const px = Math.round(fs * BADGE_BOX_PAD_X_FACTOR)
  const textW = Math.max(estimateTextWidth(fullText, fs, font), fs)
  const totalW = textW + px * 2
  const boxH = badgeBoxHeight(fs)
  const r = Math.round(fs * 0.6)
  const stops = glassStops(topLight)
  const borderColor = topLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"
  const textEl = `<text x="${totalW / 2}" y="${boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(fullText, font)}" font-weight="700" font-size="${fs}" fill="${textColor}"${textFitAttrs(textW)}>${escSvg(fullText)}</text>`
  const defs = `<defs><linearGradient id="rg" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient></defs>`
  const bgEl = `<rect x="0" y="0" width="${totalW}" height="${boxH}" rx="${r}" fill="url(#rg)" stroke="${borderColor}" stroke-width="1.5"/>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${boxH}" viewBox="0 0 ${totalW} ${boxH}">${defs}${bgEl}${textEl}</svg>`, w: totalW, h: boxH }
}


export function buildRankingBorderedSvg(fullText: string, fs: number, textColor: string, topLight: boolean, font: BadgeFont = "inter") {
  const px = Math.round(fs * BADGE_BOX_PAD_X_FACTOR)
  const textW = Math.max(estimateTextWidth(fullText, fs, font), fs)
  const totalW = textW + px * 2
  const boxH = badgeBoxHeight(fs)
  const r = Math.round(fs * 0.55)
  const borderW = 2
  const borderColor = topLight ? "rgba(0,0,0,0.50)" : "rgba(255,255,255,0.60)"
  const bgFill = topLight ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.32)"
  const textEl = `<text x="${totalW / 2}" y="${boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(fullText, font)}" font-weight="700" font-size="${fs}" fill="${textColor}"${textFitAttrs(textW)}>${escSvg(fullText)}</text>`
  const bgEl = `<rect x="${borderW / 2}" y="${borderW / 2}" width="${totalW - borderW}" height="${boxH - borderW}" rx="${r}" fill="${bgFill}" stroke="${borderColor}" stroke-width="${borderW}"/>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${boxH}" viewBox="0 0 ${totalW} ${boxH}">${bgEl}${textEl}</svg>`, w: totalW, h: boxH }
}


export function buildExtraDefaultSvg(label: string, fs: number, textColor: string, _bg: string, detached = false, topLight = false, flatBg?: string, font: BadgeFont = "inter") {
  // Stessa geometria e stesso fondo del ranking default (uniformità rank/extra).
  fs = Math.round(fs * RANKING_DEFAULT_TEXT_SCALE)
  const px = Math.round(fs * RANKING_DEFAULT_PAD_X_FACTOR)
  const textW = Math.max(estimateTextWidth(label, fs, font), fs)
  const totalW = textW + px * 2
  const boxH = fs + Math.round(fs * RANKING_DEFAULT_PAD_Y_FACTOR) * 2
  const r = Math.round(fs * RANKING_DEFAULT_RADIUS_FACTOR)
  // Come il ranking default: canvas = box + padding per la coda dell'ombra
  // (solo lati/basso: in alto la placca resta a filo), bordo sagomato
  // polarizzato 1.5px. I nuovi parametri restano in coda per non rompere le
  // chiamate posizionali esistenti.
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD
  const ox = TOP_SHADOW_PAD
  const oy = 0
  const pathD = detached
    ? `M ${ox + r},${oy} L ${ox + totalW - r},${oy} A ${r},${r} 0 0,1 ${ox + totalW},${oy + r} L ${ox + totalW},${oy + boxH - r} A ${r},${r} 0 0,1 ${ox + totalW - r},${oy + boxH} L ${ox + r},${oy + boxH} A ${r},${r} 0 0,1 ${ox},${oy + boxH - r} L ${ox},${oy + r} A ${r},${r} 0 0,1 ${ox + r},${oy} Z`
    : `M ${ox},${oy} L ${ox + totalW},${oy} L ${ox + totalW},${oy + boxH - r} A ${r},${r} 0 0,1 ${ox + totalW - r},${oy + boxH} L ${ox + r},${oy + boxH} A ${r},${r} 0 0,1 ${ox},${oy + boxH - r} Z`
  const centerX = ox + totalW / 2
  const centerY = oy + boxH / 2
  const lift = !!flatBg && !topLight
  const flat = lift ? mixHex(flatBg, 0.1) : flatBg
  const defs = `<defs><linearGradient id="edg" x1="0" y1="0" x2="0" y2="1">${satinPillStops(topLight)}</linearGradient>${TOP_SHADOW_FILTER}</defs>`
  const textEl = `<text x="${centerX}" y="${centerY}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(label, font)}" font-weight="700" font-size="${fs}" fill="${textColor}"${textFitAttrs(textW)}>${escSvg(label)}</text>`
  // colored: tinta accent piatta (contratto storico); default: gradiente satinato.
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}<path d="${pathD}" fill="${flat ?? "url(#edg)"}" filter="url(#tds)"/>${textEl}</svg>`, w: renderW, h: renderH }
}


export function buildExtraPillSvg(label: string, fs: number, textColor: string, bg: string, topLight = false, useSatin = true, font: BadgeFont = "inter") {
  const px = Math.round(fs * BADGE_BOX_PAD_X_FACTOR)
  const textW = Math.max(estimateTextWidth(label, fs, font), fs)
  const totalW = textW + px * 2
  const boxH = badgeBoxHeight(fs)
  const r = boxH / 2
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD * 2
  const ox = TOP_SHADOW_PAD
  const oy = TOP_SHADOW_PAD
  const gradDef = useSatin ? `<linearGradient id="epg" x1="0" y1="0" x2="0" y2="1">${pillStops(topLight)}</linearGradient>` : ""
  const fill = useSatin ? "url(#epg)" : bg
  const stroke = topLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"
  const defs = gradDef ? `<defs>${gradDef}${TOP_SHADOW_FILTER}</defs>` : ""
  const filterAttr = useSatin ? ' filter="url(#tds)"' : ""
  const textEl = `<text x="${ox + totalW / 2}" y="${oy + boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(label, font)}" font-weight="700" font-size="${fs}" fill="${textColor}"${textFitAttrs(textW)}>${escSvg(label)}</text>`
  const bgEl = `<rect x="${ox}" y="${oy}" width="${totalW}" height="${boxH}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"${filterAttr}/>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}${bgEl}${textEl}</svg>`, w: renderW, h: renderH }
}


export function buildExtraGlassSvg(label: string, fs: number, textColor: string, _bg: string, topLight: boolean, font: BadgeFont = "inter") {
  const px = Math.round(fs * BADGE_BOX_PAD_X_FACTOR)
  const textW = Math.max(estimateTextWidth(label, fs, font), fs)
  const totalW = textW + px * 2
  const boxH = badgeBoxHeight(fs)
  const r = Math.round(fs * 0.6)
  const stops = glassStops(topLight)
  const borderColor = topLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"
  const textEl = `<text x="${totalW / 2}" y="${boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(label, font)}" font-weight="700" font-size="${fs}" fill="${textColor}"${textFitAttrs(textW)}>${escSvg(label)}</text>`
  const defs = `<defs><linearGradient id="eg" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient></defs>`
  const bgEl = `<rect x="0" y="0" width="${totalW}" height="${boxH}" rx="${r}" fill="url(#eg)" stroke="${borderColor}" stroke-width="1.5"/>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${boxH}" viewBox="0 0 ${totalW} ${boxH}">${defs}${bgEl}${textEl}</svg>`, w: totalW, h: boxH }
}


export function buildExtraBorderedSvg(label: string, fs: number, textColor: string, topLight: boolean, font: BadgeFont = "inter") {
  const px = Math.round(fs * BADGE_BOX_PAD_X_FACTOR)
  const textW = Math.max(estimateTextWidth(label, fs, font), fs)
  const totalW = textW + px * 2
  const boxH = badgeBoxHeight(fs)
  const r = Math.round(fs * 0.55)
  const borderW = 2
  const borderColor = topLight ? "rgba(0,0,0,0.50)" : "rgba(255,255,255,0.60)"
  const bgFill = topLight ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.32)"
  const textEl = `<text x="${totalW / 2}" y="${boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(label, font)}" font-weight="700" font-size="${fs}" fill="${textColor}"${textFitAttrs(textW)}>${escSvg(label)}</text>`
  const bgEl = `<rect x="${borderW / 2}" y="${borderW / 2}" width="${totalW - borderW}" height="${boxH - borderW}" rx="${r}" fill="${bgFill}" stroke="${borderColor}" stroke-width="${borderW}"/>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${boxH}" viewBox="0 0 ${totalW} ${boxH}">${bgEl}${textEl}</svg>`, w: totalW, h: boxH }
}


/**
 * `sfumato` per il badge superiore (rank/extra): stessa ricetta materiale di
 * `buildGenreGradientBorderSvg` (placca scura/chiara + cornice a gradiente
 * bianco → accent → bianco tenue) e stessa FORMA del genere: capsula piena
 * (`rx = boxH / 2`) con l'ombra 3D condivisa. Id gradiente `gsf`.
 *
 * Il canvas include `TOP_SHADOW_PAD` su tre lati (come la pill centrata) ma
 * NON in alto: il badge resta a filo del bordo del poster, quindi la coda
 * dell'ombra cade verso il basso e non viene tagliata.
 */
export function buildTopGradientBorderSvg(label: string, fs: number, accentColor: string | null | undefined, topLight: boolean, font: BadgeFont = "inter") {
  const px = Math.round(fs * BADGE_BOX_PAD_X_FACTOR)
  const textW = Math.max(estimateTextWidth(label, fs, font), fs)
  const totalW = textW + px * 2
  const boxH = badgeBoxHeight(fs)
  const r = boxH / 2
  const bw = 1.6
  const a = usableAccent(accentColor) ?? "#ffffff"
  const plate = topLight ? "rgba(255,255,255,0.80)" : "rgba(10,14,24,0.74)"
  const ink = topLight ? "rgba(0,0,0,0.85)" : "rgba(255,255,255,0.95)"
  const edge = topLight ? "#000000" : "#ffffff"
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD
  const ox = TOP_SHADOW_PAD
  const defs = `<defs><linearGradient id="gsf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${edge}" stop-opacity="0.9"/><stop offset="0.5" stop-color="${a}"/><stop offset="1" stop-color="${edge}" stop-opacity="0.25"/></linearGradient>${TOP_SHADOW_FILTER}</defs>`
  const bgEl = `<rect x="${ox + bw / 2}" y="${bw / 2}" width="${totalW - bw}" height="${boxH - bw}" rx="${r}" fill="${plate}" stroke="url(#gsf)" stroke-width="${bw}" filter="url(#tds)"/>`
  const textEl = `<text x="${ox + totalW / 2}" y="${boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(label, font)}" font-weight="700" font-size="${fs}" fill="${ink}"${textFitAttrs(textW)}>${escSvg(label)}</text>`
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}${bgEl}${textEl}</svg>`,
    w: renderW,
    h: renderH,
    bleed: { x: ox, y: 0, w: totalW, h: boxH },
  }
}


/**
 * `tinta` per il badge superiore (rank/extra): stessa ricetta materiale di
 * `buildGenreTintSvg` (velo neutro + accent 25% con bordo accent 60%, testo =
 * accent schiarito/scurito) e stessa FORMA del genere: capsula piena con
 * l'ombra 3D condivisa. Canvas con `TOP_SHADOW_PAD` su tre lati, badge a filo
 * del bordo alto (la coda dell'ombra non viene tagliata).
 */
export function buildTopTintSvg(label: string, fs: number, accentColor: string | null | undefined, topLight: boolean, font: BadgeFont = "inter") {
  const px = Math.round(fs * BADGE_BOX_PAD_X_FACTOR)
  const textW = Math.max(estimateTextWidth(label, fs, font), fs)
  const totalW = textW + px * 2
  const boxH = badgeBoxHeight(fs)
  const r = boxH / 2
  const a = usableAccent(accentColor) ?? "#ffffff"
  const ink = topLight ? mixHex(a, -0.65) : mixHex(a, 0.78)
  const veil = topLight ? "rgba(255,255,255,0.62)" : "rgba(0,0,0,0.50)"
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD
  const ox = TOP_SHADOW_PAD
  const bgEl = `<rect x="${ox}" y="0" width="${totalW}" height="${boxH}" rx="${r}" fill="${veil}" filter="url(#tds)"/>` +
    `<rect x="${ox + 0.6}" y="0.6" width="${totalW - 1.2}" height="${boxH - 1.2}" rx="${r}" fill="${a}" fill-opacity="0.32" stroke="${a}" stroke-opacity="0.6" stroke-width="1.2"/>`
  const textEl = `<text x="${ox + totalW / 2}" y="${boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(label, font)}" font-weight="700" font-size="${fs}" fill="${ink}"${textFitAttrs(textW)}>${escSvg(label)}</text>`
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}"><defs>${TOP_SHADOW_FILTER}</defs>${bgEl}${textEl}</svg>`,
    w: renderW,
    h: renderH,
    bleed: { x: ox, y: 0, w: totalW, h: boxH },
  }
}

// ---------------------------------------------------------------------------
// Common VISIBLE box of the quality/age/formats column.
//
// Every TEXT element of the column can be rendered inside a FIXED visible
// width (`targetW`): the group uses the visible width of the canonical 4K
// mark of the active style, so tier, age and A/V marks really share one box
// (not just the same transparent canvas). Glyphs are NEVER stretched: if the
// label (FHD, PG-13, TV-MA…) is wider than the column the FONT shrinks
// (`fitBadgeGlyphFs`, same shared metrics/kerning), while height, radius and
// recipe padding stay those of the base `fs` — the column band never changes.
// Without `targetW` every builder keeps its historic natural geometry (the
// standalone path is untouched).
// ---------------------------------------------------------------------------
