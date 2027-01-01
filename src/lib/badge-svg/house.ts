import { isBarGenreStyle, notchMaterialOf, type BadgeStyle, type RankingBadgeStyle, type BadgeFont, type NotchEdge } from "../badge-styles"
import { isWarmGoldAccent, textColorForBg } from "../accent-color"
import { GENRE_PILL_PAD_X_FACTOR, applyFillOpacity, badgeBoxHeight, escSvg, estimateTextWidth, fontFamilyFor, genreBadgeSafePad, genrePillMaxW, inkStarInkFor, normalizeBadgeFont, starInkFor } from "./core"
import { TOP_TEXT_ONLY, buildCreditsLabelSvg, buildEditorialLabelSvg, buildGenreCreditsSvg, buildGenreEditorialSvg } from "./editorial-credits"
import { buildCostolaExtraSvg, buildCostolaGenreSvg, buildCostolaRankSvg } from "./costola"
import { buildGiganteExtraSvg, buildGiganteGenreSvg, buildGiganteRankSvg, buildMisuraGenreSvg, buildMisuraTopSvg } from "./gigante-misura"
import { GenreParts, buildGenreBarSvg, buildGenreCornersSvg, buildGenreStackedSvg, buildGenrePillSvg, buildGenreTextSvg, genreBadgeSvgDims } from "./genre-basic"
import { buildGenreBorderedSvg, buildGenreGlassSvg, buildGenreGradientBorderSvg, buildGenreInkSvg, buildGenreTintSvg } from "./genre-styles"
import { buildGenreSplitSvg, buildNotchSvg } from "./notch"
import { satinPillStops, PILL_STAR_INK, PILL_TEXT_INK } from "./primitives"
import { buildExtraBorderedSvg, buildExtraDefaultSvg, buildExtraGlassSvg, buildExtraPillSvg, buildRankingBorderedSvg, buildRankingCornerSvg, buildRankingDefaultSvg, buildRankingGlassSvg, buildRankingNumberSvg, buildRankingPillSvg, buildSplitChipSvg, buildTopGradientBorderSvg, buildTopTintSvg, defaultPlateWidth } from "./top-badges"

/**
 * Testo adattivo dei badge traslucidi (vetro/bordo): stesso bianco del badge
 * genere (vedi nota in svg-badge.ts).
 */
export const TRANSLUCENT_BADGE_TEXT = "#e5e7eb"


export interface HouseGenreInput {
  readonly genreName: string
  /** Secondo genere mostrato (solo con `parts.showGenre2`): assente = storico. */
  readonly genreName2?: string | null
  readonly voteStr: string
  readonly yearStr: string
  readonly pw: number
  readonly style?: BadgeStyle
  readonly accentColor?: string
  readonly bottomLight?: boolean
  readonly parts?: GenreParts
  /** Scala % applicata al font solo per lo stile barra (gli altri scalano via bitmap nel service). */
  readonly scale?: number
  /** Dimensione font assoluta (px su griglia 380; senza = base 28.6 della ricetta). */
  readonly fontSize?: number
  /** Fill testo esplicito (rgba già risolto; senza = adattivo della ricetta). */
  readonly textColor?: string
  /** Opacità 0-100 sul fill finale (ricetta o override; senza = ricetta). */
  readonly textOpacity?: number
  /** Font dei testi (default "inter" = resa storica). */
  readonly font?: BadgeFont
  /** Solo stili `notch-*`: bordo a cui si attacca la placca (default "bottom" = resa storica). */
  readonly notchEdge?: NotchEdge
  /** Solo `costola`: altezza della colonna verticale; assente = riga orizzontale. */
  readonly columnH?: number
  /** Solo `notch-*` senza `notchEdge`: placca con le ali appesa al bordo ALTO. */
  readonly notchFlip?: boolean
}


/** Font massimo dentro la barra, in frazione della sua altezza. */
const BAR_MAX_FONT_RATIO = 0.75
/** Barra più bassa del box badge standard (60px su un poster 500x750). */
const BAR_HEIGHT_RATIO = 0.88

export function buildHouseGenreSvg(input: HouseGenreInput): { svg: string; w: number; h: number; body?: { x: number; y: number; w: number; h: number } } {
  const { genreName, genreName2, voteStr, yearStr, pw, accentColor, parts } = input
  const s = input.style || "shadow"
  if (s === "costola") {
    const { bleed, ...r } = buildCostolaGenreSvg({ genreName, genreName2, voteStr, yearStr, pw, accentColor, parts, columnH: input.columnH })
    return { ...r, body: bleed }
  }
  if (s === "gigante") {
    return buildGiganteGenreSvg({ genreName, genreName2, voteStr, yearStr, pw, accentColor, parts, scale: input.fontSize === undefined ? 1 : input.fontSize / 28.6, textColor: input.textColor, textOpacity: input.textOpacity })
  }
  if (s === "misura") {
    const f = normalizeBadgeFont(input.font)
    let size = (input.fontSize ?? 28.6) * pw / 380
    const rowW = genreBadgeSvgDims(size, genreName, voteStr, yearStr, parts, "shadow", f, genreName2).totalW
    if (rowW > pw * 0.8) size = Math.max((pw * 0.8 / rowW) * size, 10)
    const raw = input.textColor ?? "#ffffff"
    const ink = input.textOpacity === undefined ? raw : applyFillOpacity(raw, input.textOpacity)
    return buildMisuraGenreSvg(genreName, voteStr, yearStr, pw, Math.round(size), ink, accentColor, parts, f, genreName2)
  }
  const scale = input.scale ?? 100
  const bottomLight = input.bottomLight
  const font = normalizeBadgeFont(input.font)
  // Base 28.6px (+30% scala nativa): resa bilanciata e leggibile, lo slider `gscale` parte da 100.
  // (La compattezza di pill/colored vive nel padding di buildGenrePillSvg, mai nel font.)
  let finalFs = (input.fontSize ?? (s === "soft" ? 34 : 28.6)) * pw / 380
  // Barra full-width: vedi nota in buildExtraBadgeSVG.
  if (isBarGenreStyle(s)) finalFs = (finalFs * scale) / 100
  const aestheticMaxW = Math.round(pw * 0.86) // 86% per margine estetico
  const isMinimal = s === "minimal"
  let dims = genreBadgeSvgDims(finalFs, genreName, voteStr, yearStr, parts, s, font, genreName2)
  let safePad = genreBadgeSafePad(finalFs)
  // Per shadow, ink e minimal, il builder aggiunge shadowPad*2 al renderW finale
  const extraShadowPad = s === "shadow" || s === "ink" ? 8 : (isMinimal ? 2 : 0)
  const estimatedRenderW = dims.totalW + safePad * 2 + extraShadowPad * 2
  const maxW = aestheticMaxW
  if (estimatedRenderW > maxW) {
    finalFs = Math.max(maxW / estimatedRenderW * finalFs, 10)
    dims = genreBadgeSvgDims(finalFs, genreName, voteStr, yearStr, parts, s, font, genreName2)
    safePad = genreBadgeSafePad(finalFs)
  }
  if (s === "corners" && scale !== 100) {
    // Scala dopo il tetto storico a riga unica (scala 100 invariata): due gruppi
    // agli angoli, quindi può crescere finché sinistro + destro + margini + respiro
    // centrale stanno nella larghezza poster.
    finalFs = (finalFs * scale) / 100
    const need = (f: number) => {
      const left = genreBadgeSvgDims(f, genreName, voteStr, yearStr, { ...parts, showRating: false }, s, font, genreName2)
      const right = genreBadgeSvgDims(f, genreName, voteStr, yearStr, { ...parts, showGenre: false, showGenre2: false, showYear: false, typeIcon: null, showRating: true }, s, font, genreName2)
      return left.textContentW + right.textContentW + Math.round(f * 2) + 2 * Math.round(18 * pw / 380)
    }
    const n = need(finalFs)
    if (n > pw) finalFs = Math.max((pw / n) * finalFs, 10)
    dims = genreBadgeSvgDims(finalFs, genreName, voteStr, yearStr, parts, s, font, genreName2)
    safePad = genreBadgeSafePad(finalFs)
  }

  const notch = notchMaterialOf(s)
  const isPillStyle = s === "pill" || s === "colored" || s === "tinta" || s === "sfumato" || s === "split" || notch !== null
  if (isPillStyle) {
    // Cap anti-sprawl sulla larghezza totale della pill (stesso padX del
    // builder, zero safePad): il bound resta sul totale textContentW + padX*2.
    // Itera al massimo 3 volte (converge subito).
    const maxPillW = genrePillMaxW(pw)
    for (let i = 0; i < 3; i++) {
      const _padX = Math.round(finalFs * GENRE_PILL_PAD_X_FACTOR)
      const _dims = genreBadgeSvgDims(finalFs, genreName, voteStr, yearStr, parts, undefined, font, genreName2)
      const total = _dims.textContentW + _padX * 2
      // Margine 4px: il builder arrotonda per eccesso rispetto alla stima.
      if (total + 4 <= maxPillW) break
      finalFs = Math.max((maxPillW - 4) / total * finalFs, 10)
    }
    dims = genreBadgeSvgDims(finalFs, genreName, voteStr, yearStr, parts, undefined, font, genreName2)
    safePad = genreBadgeSafePad(finalFs)
  }
  let fs = Math.round(finalFs)
  const isPill = s === "pill" || s === "colored"
  const isBar = isBarGenreStyle(s)

  const isTranslucent = s === "vetro" || s === "bordo"
  const recipeText = s === "soft"
    ? "rgba(255,255,255,0.62)"
    : s === "colored"
    ? textColorForBg(accentColor || "")
    : isTranslucent
      ? (bottomLight ? "rgba(0,0,0,0.80)" : TRANSLUCENT_BADGE_TEXT)
      : (isPill
        // Pill satinata: stesso alto contrasto di bar/quality/ranking-default
        // (su fondo chiaro la pill diventa grafite → testo chiaro).
        ? (bottomLight ? "rgba(255,255,255,0.95)" : (s === "pill" ? PILL_TEXT_INK : "rgba(0,0,0,0.88)"))
        : TRANSLUCENT_BADGE_TEXT)
  const textColorRaw = input.textColor ?? recipeText
  const textColor = input.textOpacity !== undefined ? applyFillOpacity(textColorRaw, input.textOpacity) : textColorRaw
  const bgColor = s === "colored"
    ? (accentColor && accentColor !== "#555555" ? accentColor : "rgba(255,255,255,0.80)")
    : (isPill ? "rgba(255,255,255,0.80)" : "rgba(0,0,0,0.80)")

  let result: { svg: string; w: number; h: number; body?: { x: number; y: number; w: number; h: number } }
  if (notch) {
    result = buildNotchSvg(genreName, voteStr, yearStr, fs, accentColor, !!bottomLight, notch, input.notchEdge ?? (input.notchFlip ? "top" : "bottom"), parts, font, input.notchEdge ? 0 : pw)
  } else if (s === "tinta") {
    result = buildGenreTintSvg(genreName, voteStr, yearStr, fs, accentColor, !!bottomLight, parts, font)
  } else if (s === "sfumato") {
    result = buildGenreGradientBorderSvg(genreName, voteStr, yearStr, fs, accentColor, !!bottomLight, parts, font)
  } else if (s === "split") {
    result = buildGenreSplitSvg(genreName, voteStr, yearStr, fs, accentColor, !!bottomLight, parts, font)
  } else if (s === "editoriale") {
    result = buildGenreEditorialSvg(genreName, voteStr, yearStr, fs, parts)
  } else if (s === "credits") {
    result = buildGenreCreditsSvg(genreName, voteStr, yearStr, fs, !!bottomLight, accentColor, pw, parts, font)
  } else if (s === "bordo") {
    // Stella: sul corpo milky (banda chiara) l'oro annega → inchiostro testo.
    result = buildGenreBorderedSvg(genreName, voteStr, yearStr, fs, textColor, bottomLight ?? false, 0, parts, starInkFor(bottomLight, s, textColor), font)
  } else if (s === "vetro") {
    result = buildGenreGlassSvg(genreName, voteStr, yearStr, fs, textColor, bottomLight ?? false, 0, parts, starInkFor(bottomLight, s, textColor), font)
  } else if (s === "stacked") {
    result = buildGenreStackedSvg(genreName, voteStr, yearStr, fs, textColor, parts, font, genreName2)
  } else if (s === "corners") {
    // Testo nudo a tutta larghezza (genere a sinistra, voto a destra).
    result = buildGenreCornersSvg(genreName, voteStr, yearStr, pw, fs, textColor, parts, font, genreName2)
  } else if (isBar) {
    // Barra genere: altezza fissa (ricetta a scala 100), cambia solo il testo.
    const barH = Math.round(badgeBoxHeight(Math.round(28.6 * pw / 380)) * BAR_HEIGHT_RATIO)
    const barFs = Math.min(fs, Math.round(barH * BAR_MAX_FONT_RATIO))
    // `bar-colored`: tinta piatta dell'accento (senza accento, stesso bianco di `colored`).
    const barFill = s === "bar-colored" ? (accentColor && accentColor !== "#555555" ? accentColor : "rgba(255,255,255,0.80)") : undefined
    // `bar` è sempre bianca (niente inversione su banda chiara): testo scuro.
    const barText = input.textColor ?? (barFill ? textColorForBg(accentColor || "") : "rgba(0,0,0,0.88)")
    const barTextFinal = input.textOpacity === undefined ? barText : applyFillOpacity(barText, input.textOpacity)
    // Stella: sulla barra bianca inchiostro testo; su accent caldo l'oro annega, come `colored`.
    const barStar = barFill
      ? (accentColor && isWarmGoldAccent(accentColor) ? barTextFinal : undefined)
      : barTextFinal
    result = buildGenreBarSvg(genreName, voteStr, yearStr, pw, barFs, barTextFinal, false, 0, parts, barStar, font, genreName2, barH, barFill)
  } else if (isPill) {
    // colored: tinta piatta (niente satinatura); pill: satinatura polare.
    // Stella: la pill satinata usa la stessa polarita della barra
    // (`satinPillStops(bottomLight)`), quindi inchiostro testo sul contenitore
    // chiaro e oro sul grafite. colored resta invariata: su accent caldo
    // (oro/ambra) la stella oro annega, fallback in colore testo.
    const useSatin = s !== "colored"
    const starFill = s === "pill"
      ? (bottomLight || input.textColor ? starInkFor(bottomLight, "bar", textColor) : PILL_STAR_INK)
      : (s === "colored" && accentColor && isWarmGoldAccent(accentColor) ? textColor : undefined)
    result = buildGenrePillSvg(genreName, voteStr, yearStr, fs, bgColor, textColor, 0, parts, !!bottomLight, useSatin, starFill, font, genreName2)
  } else {
    // Testo nudo: `shadow`/`minimal` (buildGenreTextSvg) e `ink`
    // (buildGenreInkSvg: accento in gradiente + alone, stessa geometria).
    // L'accento arriva dallo stesso input di `colored` (pipeline per-banda
    // `adaptiveAccentHexForBand`, risolta dal service); senza accento la resa
    // ink resta tipografica nell'inchiostro di ricetta. Nessuna placca/bordo.
    // Stella ink: off-white minimale (adattata sul fondo chiaro), mai oro.
    const inkStarFill = inkStarInkFor(bottomLight, textColor)
    const buildBare = (size: number) => s === "ink"
      ? buildGenreInkSvg(genreName, voteStr, yearStr, size, accentColor, textColor, 0, parts, font, inkStarFill, !!bottomLight)
      : buildGenreTextSvg(genreName, voteStr, yearStr, size, textColor, s, 0, parts, font, genreName2)
    result = buildBare(fs)
    // Per shadow/ink il renderW include shadowPad*2 + safePad*2 aggiuntivi
    // Assicuriamoci che non superi aestheticMaxW
    let attempts = 0
    // Max 3 rebuild (come la pill): la pre-shrink qui sopra porta già la
    // larghezza vicino al target, quindi 3 iterazioni bastano e convergono.
    while (result.w > aestheticMaxW && attempts < 3) {
      // Riduciamo fs proporzionalmente al surplus
      const targetFs = Math.max(Math.round(fs * (aestheticMaxW - 16) / result.w), 10)
      if (targetFs >= fs) { fs = 10 } else { fs = targetFs }
      result = buildBare(fs)
      attempts++
    }
  }
  return result
}


// Testo sotto il numero del nastro Netflix. Per gli anime è l'etichetta fissa
// "anime" (stessa del passato); per film/serie è l'etichetta del rank (es.
// "Oggi", "Today") — stesso sistema del badge anime esteso a tutti i rank.
function netflixSubLabel(isAnime: boolean | undefined, label: string | undefined): string {
  if (label !== undefined) return label
  return isAnime ? "anime" : ""
}


export function buildNetflixRankBadgeSVG(rank: number, pw: number, topLight: boolean, side: "left" | "right" = "left", isAnime?: boolean, label?: string, accentColor?: string, opts?: { fontSize?: number; textColor?: string; font?: BadgeFont; flip?: boolean }) {
  // Default ribbon size: previous 27.6px base + 10%, with proportional geometry.
  // fontSize override assoluto (px su griglia 380, dai preset house).
  const fs = opts?.fontSize !== undefined
    ? Math.max(Math.round(opts.fontSize * pw / 380), 8)
    : Math.round(Math.max(24 * 1.15 * 1.10 * pw / 380, 16))
  const w = Math.round(fs * 2.65)
  // Sottotitolo presente (anime o film/serie con etichetta): nastro allungato
  // verso il basso (h × 1.65) per dare pieno respiro alla scritta sopra la V.
  const subLabel = netflixSubLabel(isAnime, label)
  const hasSub = subLabel.length > 0
  // An explicit empty label hides the subtitle while preserving the full ribbon.
  const h = Math.round(w * (hasSub || label === "" ? 1.65 : 1.35))
  const slant = Math.round(w * 0.066)
  const isDoubleDigit = rank >= 10
  const rankFs = Math.round(w * (isDoubleDigit ? 0.585 : 0.68))
  const topFs = Math.round(w * 0.16)
  const padRight = Math.round(fs * 0.4)
  const padBottom = Math.round(fs * 0.4)
  const totalW = w + padRight
  const totalH = h + padBottom

  const ribbonMidX = w / 2
  const ribbonVNotchY = Math.round(h * 0.91)

  // Periodo in maiuscoletto spaziato. Gli script non latini (arabo, ebraico, CJK)
  // restano senza tracking: spezzerebbe la legatura dei glifi.
  const caption = subLabel.toUpperCase()
  const tracked = /^[\u0000-\u024F]*$/.test(caption)
  const spacingFor = (size: number) => (tracked ? Math.max(Math.round(size * 0.16), 1) : 0)
  // Larghezza reale del trapezio alla base (w - slant) con margine di sicurezza.
  // La stima è tarata su testo misto: il maiuscolo è più largo di circa il 24%.
  const baseSubFs = Math.round(w * 0.15)
  const maxSubW = Math.round((w - slant) * 0.74)
  const widthOf = (line: string) => estimateTextWidth(line, baseSubFs, opts?.font) * 1.24 + spacingFor(baseSubFs) * line.length
  // Etichette lunghe ("Questa settimana"): due righe invece di un corpo illeggibile.
  const cut = caption.lastIndexOf(" ")
  const captionLines = cut > 0 && widthOf(caption) > maxSubW * 1.2
    ? [caption.slice(0, cut), caption.slice(cut + 1)]
    : [caption]
  const widest = Math.max(...captionLines.map(widthOf))
  const subFs = widest > maxSubW ? Math.max(Math.floor(baseSubFs * maxSubW / widest), 8) : baseSubFs

  // Capovolto (attaccato al bordo basso): la V passa in cima, quindi le scritte
  // scendono della sua altezza (più il margine d'ombra, ora in cima) restando in ordine.
  const flip = opts?.flip ?? false
  const textShift = flip ? totalH - ribbonVNotchY + Math.round(h * 0.03) : 0
  const topY = Math.round(h * (hasSub ? 0.145 : label === "" ? 0.19 : 0.175)) + textShift
  const rankY = Math.round(h * (hasSub ? 0.42 : label === "" ? 0.50 : 0.54)) + textShift
  const subY = Math.round(h * 0.74) + textShift

  const isColored = !!(accentColor && accentColor !== "#555555")
  const fill = isColored ? accentColor : "url(#nrg)"
  const recipeText = isColored
    ? textColorForBg(accentColor)
    : (topLight ? "rgba(255,255,255,0.80)" : "rgba(0,0,0,0.80)")
  const textColor = opts?.textColor ?? recipeText

  // Nastro top-left (side="left", default): ancorato al bordo sinistro del poster,
  // lato sinistro dritto e destro inclinato. Modalità Stremio (side="right"): nastro
  // specchiato orizzontalmente, ancorato al bordo destro — lato destro dritto e
  // sinistro inclinato, con il pad (ombra) spostato a sinistra e ombra che cade a sinistra.
  const isRight = side === "right"
  // `Y` specchia la sagoma in verticale quando è capovolta (il margine per
  // l'ombra passa sopra, il lato dritto coincide col fondo della tela).
  const Y = (v: number) => (flip ? totalH - v : v)
  const pathD = isRight
    ? `M ${totalW} ${Y(0)} L ${padRight} ${Y(0)} L ${padRight + slant} ${Y(h)} L ${totalW - ribbonMidX} ${Y(ribbonVNotchY)} L ${totalW} ${Y(h)} Z`
    : `M 0 ${Y(0)} L ${w} ${Y(0)} L ${w - slant} ${Y(h)} L ${ribbonMidX} ${Y(ribbonVNotchY)} L 0 ${Y(h)} Z`
  // Filo interno: segue la sagoma a distanza costante, aperto verso l'alto.
  const inset = Math.round(w * 0.057)
  const x0 = isRight ? padRight : 0
  const leftTop = x0 + inset
  const rightTop = x0 + w - inset
  const leftBottom = leftTop + (isRight ? slant : 0)
  const rightBottom = rightTop - (isRight ? 0 : slant)
  const innerBottom = h - Math.round(w * 0.1)
  const innerD = `M ${leftTop} ${Y(-2)} L ${leftBottom} ${Y(innerBottom)} L ${x0 + ribbonMidX} ${Y(ribbonVNotchY - inset)} L ${rightBottom} ${Y(innerBottom)} L ${rightTop} ${Y(-2)}`
  const textX = isRight ? totalW - ribbonMidX : ribbonMidX
  const shadowDx = isRight ? -1 : 1

  // Il letter-spacing aggiunge spazio anche dopo l'ultimo glifo: mezzo passo
  // a destra ricentra la scritta.
  const textEl = (value: string, y: number, size: number, weight: number, spacing: number, opacity = 1) =>
    `<text x="${textX + spacing / 2}" y="${y}" fill="${textColor}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ""} font-family="${fontFamilyFor(value, opts?.font)}" font-weight="${weight}" font-size="${size}" text-anchor="middle" dominant-baseline="central"${spacing ? ` letter-spacing="${spacing}"` : ""}>${escSvg(value)}</text>`

  const gradDef = isColored
    ? `<linearGradient id="nrd" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffffff" stop-opacity="0.10"/><stop offset="100%" stop-color="#000000" stop-opacity="0.18"/></linearGradient>`
    : `<linearGradient id="nrg" x1="0" y1="0" x2="0" y2="1">${satinPillStops(topLight)}</linearGradient>`

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">
    <defs>
      ${gradDef}
      <filter id="shadow3D" x="-30%" y="-20%" width="170%" height="150%"><feDropShadow dx="${shadowDx}" dy="2" stdDeviation="4" flood-color="#000000" flood-opacity="0.4"/></filter>
    </defs>
    <path d="${pathD}" fill="${fill}" filter="url(#shadow3D)"/>
    ${isColored ? `<path d="${pathD}" fill="url(#nrd)"/>` : ""}
    <path d="${innerD}" fill="none" stroke="${textColor}" stroke-opacity="${isColored ? 0.35 : 0.18}" stroke-width="${Math.max(Math.round(w * 0.011), 1)}"/>
    ${textEl("TOP", topY, topFs, 800, spacingFor(topFs) + 1)}
    ${textEl(String(rank), rankY, rankFs, 900, -Math.round(w * 0.02))}
    ${hasSub ? captionLines.map((line, i) => textEl(line, subY + Math.round((i - (captionLines.length - 1) / 2) * subFs * 1.2), subFs, 700, spacingFor(subFs), isColored ? 1 : 0.85)).join("") : ""}
  </svg>`
  return { svg, w: totalW, h: totalH }
}


/** Badge superiore (rank ed extra): stessa base font (griglia 380) e stesso cap. */
const TOP_BADGE_BASE_FS = 25
const TOP_BADGE_MAX_W_FACTOR = 0.776

export interface HouseRankingInput {
  readonly rank: number
  readonly label?: string
  readonly pw: number
  readonly topLight?: boolean
  readonly style?: RankingBadgeStyle
  readonly accentColor?: string
  readonly side?: "left" | "right"
  readonly isAnime?: boolean
  /** Placca fluttuante con 4 angoli raccordati (badge staccato dal top via toy). */
  readonly detached?: boolean
  /**
   * Nastro top per lo style `colored` (Task P parity gap #1): `false` = placca
   * piatta con tinta accent (nativo `colored`+ribbon OFF via `accentFill`),
   * absent/true = nastro (legacy behavior, storico). Altri stili lo ignorano.
   */
  readonly ribbon?: boolean
  /** Dimensione font assoluta (px su griglia 380; senza = base 25 della ricetta). */
  readonly fontSize?: number
  /** Fill testo esplicito (rgba già risolto; senza = adattivo della ricetta). */
  readonly textColor?: string
  /** Opacità 0-100 sul fill finale (ricetta o override; senza = ricetta). */
  readonly textOpacity?: number
  /**
   * Riempimento piatto con l'accent sul badge default centrato (degrado del
   * "colored" a nastro disattivato): senza nastro deve colorare il badge
   * default. Ininfluente sugli altri stili e col nastro attivo.
   */
  readonly accentFill?: boolean
  /** Font dei testi (default "inter" = resa storica). */
  readonly font?: BadgeFont
  /** Bordo a cui si attaccano notch, placca e split (default "top"). */
  readonly attachEdge?: NotchEdge
}


export function buildHouseRankingSvg(input: HouseRankingInput): { svg: string; w: number; h: number; bleed?: { x: number; y: number; w: number; h: number } } {
  const { rank, pw, topLight, accentColor, side, isAnime } = input
  const s = input.style || "default"
  const detached = input.detached ?? false
  const font = normalizeBadgeFont(input.font)
  const periodText = input.label || "Oggi"
  const fullText = `#${rank} ${periodText}`
  const maxBadgeW = Math.round(pw * TOP_BADGE_MAX_W_FACTOR)
  // Base 25px: placca visibile in alto, lo slider `topBadgeScale` parte da 100.
  let finalFs = (input.fontSize ?? TOP_BADGE_BASE_FS) * pw / 380
  const genericW = estimateTextWidth(fullText, finalFs, font) + Math.round(finalFs * 2) + Math.round(finalFs * 0.6) * 2
  // La placca default ingrandisce il testo: il cap deve misurarla per quello che è.
  const projectedW = s === "default" || s === "colored" || s === "corner" ? Math.max(genericW, defaultPlateWidth(fullText, finalFs, font)) : genericW
  if (projectedW > maxBadgeW) {
    finalFs = Math.max(maxBadgeW / projectedW * finalFs, 10)
  }

  const fs = Math.round(finalFs)
  const notch = notchMaterialOf(s)
  const isColored = s === "colored"
  const ribbonOn = input.ribbon ?? true
  // Legacy `netflix-color` is ribbon-SHAPED for the anchor
  // (`isRibbonRankingStyle` in badge-styles.ts: poster-service anchors it flush
  // to the poster edge and sizes it with the ribbon width) and reads Standard
  // (satin, no accent) in the UI (`resolveRibbonVariant`). It must therefore
  // render the same satin ribbon as `netflix`: with the old exclusion the
  // centered default plate was glued to the left edge (render/anchor mismatch).
  // Stored values are never migrated.
  const isRibbon = s === "netflix" || s === "netflix-color" || (isColored && ribbonOn)
  const coloredBg = isColored && accentColor && accentColor !== "#555555" ? accentColor : undefined
  const bg = coloredBg || (topLight ? "rgba(0,0,0,0.80)" : "rgba(255,255,255,0.80)")
  const recipeFg = isColored
    ? textColorForBg(accentColor || "")
    : (s === "vetro" || s === "plate-vetro" || s === "bordo")
      ? (topLight ? "rgba(0,0,0,0.80)" : TRANSLUCENT_BADGE_TEXT)
      : (topLight ? "rgba(255,255,255,0.95)" : s === "pill" ? PILL_TEXT_INK : "rgba(0,0,0,0.88)")
  const rawFg = input.textColor ?? recipeFg
  const fg = input.textOpacity !== undefined ? applyFillOpacity(rawFg, input.textOpacity) : rawFg

  if (isRibbon) {
    // Il nastro mostra l'etichetta sotto il numero: per gli anime è "anime",
    // per film/serie è il periodo del rank (es. "Oggi") — stesso sistema.
    // Se lo stile è "colored", il nastro prende l'accentColor.
    const ribbonAccent = isColored ? coloredBg : undefined
    return buildNetflixRankBadgeSVG(rank, pw, !!topLight, side, isAnime, input.label ?? periodText, ribbonAccent, {
      fontSize: input.fontSize,
      flip: input.attachEdge === "bottom",
      textColor: input.textOpacity === undefined ? input.textColor : applyFillOpacity(input.textColor ?? (ribbonAccent ? textColorForBg(ribbonAccent) : (topLight ? "rgba(255,255,255,0.80)" : "rgba(0,0,0,0.80)")), input.textOpacity),
      font,
    })
  } else if (s === "split") {
    // Flat two-tone chip (single shared builder): accent cell with the rank
    // numeral + satin cell with the period label. Centered anchor, flush top
    // (like the default plate); `detached` rounds all four corners.
    return buildSplitChipSvg({
      numeral: String(rank),
      label: periodText,
      fs,
      accentColor,
      topLight: !!topLight,
      detached,
      flip: input.attachEdge === "bottom",
      font,
      textColor: fg,
      maxWidth: pw - 20,
    })
  } else if (s === "pill") {
    return buildRankingPillSvg(fullText, fs, fg, bg, !!topLight, true, font)
  } else if (s === "corner") {
    return buildRankingCornerSvg(fullText, fs, accentColor || "#555555", font, !!topLight)
  } else if (s === "number") {
    // Standalone numeral: no plate/label — only the rank digits matter, so
    // the pill-text overflow cap above is irrelevant (fs unused here).
    return buildRankingNumberSvg(rank, pw, font)
  } else if (s === "editoriale") {
    return buildEditorialLabelSvg(fullText, fs)
  } else if (s === "costola") {
    return buildCostolaRankSvg(rank, periodText, pw, accentColor)
  } else if (s === "gigante") {
    return buildGiganteRankSvg(rank, periodText, pw, accentColor, (input.fontSize ?? TOP_BADGE_BASE_FS) / TOP_BADGE_BASE_FS)
  } else if (s === "misura") {
    return buildMisuraTopSvg(fullText, rank, pw, fs, accentColor, font, input.textColor === undefined && input.textOpacity === undefined ? undefined : fg)
  } else if (s === "credits") {
    return buildCreditsLabelSvg(fullText, fs, !!topLight, accentColor, font)
  } else if (s === "tinta") {
    // Anchored like bordo/vetro: flush with the top edge, no gap.
    return buildTopTintSvg(fullText, fs, accentColor, !!topLight, font)
  } else if (s === "sfumato") {
    // Anchored like bordo/vetro: flush with the top edge, no gap.
    return buildTopGradientBorderSvg(fullText, fs, accentColor, !!topLight, font)
  } else if (notch) {
    return buildNotchSvg(fullText, "", "", fs, accentColor, !!topLight, notch, input.attachEdge ?? "top", TOP_TEXT_ONLY, font, pw)
  } else if (s === "vetro") {
    return buildRankingGlassSvg(fullText, fs, fg, bg, !!topLight, font)
  } else if (s === "bordo") {
    return buildRankingBorderedSvg(fullText, fs, fg, !!topLight, font)
  }
  // Senza nastro il "colored" colora il badge default: tinta accent piatta
  // (stesso contratto del builder extra) invece del gradiente satinato.
  // Task P parity: ribbon=false forza la placca anche senza accentFill esterno.
  const accentFlat = (input.accentFill || (isColored && !ribbonOn)) && accentColor && accentColor !== "#555555" ? accentColor : undefined
  return buildRankingDefaultSvg(fullText, fs, accentFlat ? textColorForBg(accentFlat) : fg, bg, !!topLight, accentFlat, detached, font, input.attachEdge === "bottom", s === "plate-vetro")
}


export interface HouseExtraInput {
  readonly label: string
  readonly pw: number
  readonly topLight?: boolean
  readonly style?: BadgeStyle | RankingBadgeStyle
  readonly accentColor?: string
  /** Placca fluttuante con 4 angoli raccordati (badge staccato dal top via toy). */
  readonly detached?: boolean
  /** Dimensione font assoluta (px su griglia 380; senza = base 25 della ricetta, come il ranking). */
  readonly fontSize?: number
  /** Fill testo esplicito (rgba già risolto; senza = adattivo della ricetta). */
  readonly textColor?: string
  /** Opacità 0-100 sul fill finale (ricetta o override; senza = ricetta). */
  readonly textOpacity?: number
  /** Font dei testi (default "inter" = resa storica). */
  readonly font?: BadgeFont
  /** Bordo a cui si attaccano notch, placca e split (default "top"). */
  readonly attachEdge?: NotchEdge
}


/**
 * Shared sync recipe for the extra badge (custom text, no rank digits):
 * the single source used by the native poster path (`buildExtraBadgeSVG` in
 * svg-badge.ts, plus resvg there) and by the Badge Lab house presets
 * (identical inputs → identical SVG, never a copied renderer). Ribbon and
 * numeral styles degrade exactly like the native extra badge (default plate,
 * corner pill) — they stay accepted for backwards compatibility but are not
 * advertised as native extra styles in the Lab gallery.
 */
export function buildHouseExtraSvg(input: HouseExtraInput): { svg: string; w: number; h: number; bleed?: { x: number; y: number; w: number; h: number } } {
  // `split` is RANKING-ONLY (`rs=split`): an extra badge reached through the
  // legacy `rs` fallback (no `xbs`) never renders the two-tone chip — it
  // degrades to the historic default plate. `xbs=split` is not a valid value,
  // so nothing is migrated and no extra-side style changes.
  const rawStyle = input.style || "default"
  const s = rawStyle === "split" ? "default" : rawStyle
  if (s === "costola") return buildCostolaExtraSvg(input.label, input.pw, input.accentColor)
  if (s === "gigante") return buildGiganteExtraSvg(input.label, input.pw, input.accentColor, (input.fontSize ?? TOP_BADGE_BASE_FS) / TOP_BADGE_BASE_FS)
  const notch = notchMaterialOf(s)
  const f = normalizeBadgeFont(input.font)
  // Stessa base e stesso cap del ranking: si rimpiccioliscono solo le label
  // che non ci stanno.
  const maxBadgeW = Math.round(input.pw * TOP_BADGE_MAX_W_FACTOR)
  let finalFs = (input.fontSize ?? TOP_BADGE_BASE_FS) * input.pw / 380
  const genericW = estimateTextWidth(input.label, finalFs, f) + Math.round(finalFs * 2) + Math.round(finalFs * 0.6) * 2
  const projectedW = s === "default" || s === "colored" || s === "plate-vetro" || s === "corner" || s === "number" ? Math.max(genericW, defaultPlateWidth(input.label, finalFs, f)) : genericW
  if (projectedW > maxBadgeW) {
    finalFs = Math.max(maxBadgeW / projectedW * finalFs, 10)
  }

  const fs = Math.round(finalFs)
  const isColored = s === "colored"
  const isGlass = s === "vetro"
  const coloredBg = isColored && input.accentColor && input.accentColor !== "#555555" ? input.accentColor : undefined
  const bg = coloredBg || (input.topLight ? "rgba(0,0,0,0.80)" : "rgba(255,255,255,0.80)")
  const recipeFg = isColored
    ? textColorForBg(input.accentColor || "")
    : (isGlass || s === "plate-vetro" || s === "bordo")
      ? (input.topLight ? "rgba(0,0,0,0.80)" : TRANSLUCENT_BADGE_TEXT)
      : (input.topLight ? "rgba(255,255,255,0.95)" : s === "pill" ? PILL_TEXT_INK : "rgba(0,0,0,0.88)")
  const rawFg = input.textColor ?? recipeFg
  const fg = input.textOpacity !== undefined ? applyFillOpacity(rawFg, input.textOpacity) : rawFg

  let result: { svg: string; w: number; h: number }
  if (s === "misura") {
    result = buildMisuraTopSvg(input.label, null, input.pw, fs, input.accentColor, f, input.textColor === undefined && input.textOpacity === undefined ? undefined : fg)
  } else if (s === "pill") {
    result = buildExtraPillSvg(input.label, fs, fg, bg, !!input.topLight, true, f)
  } else if (s === "corner") {
    // Corner style for every top badge (rank or extra): same flat accent
    // pill as the ranking corner, fed by the extra label. The width cap,
    // font and accent fallback above apply unchanged.
    result = buildRankingCornerSvg(input.label, fs, input.accentColor || "#555555", f, !!input.topLight)
  } else if (s === "number") {
    // An extra badge carries no digits: degrade to the corner flat pill so
    // rank and extra share the same corner anchor under `rs=number`.
    result = buildRankingCornerSvg(input.label, fs, input.accentColor || "#555555", f, !!input.topLight)
  } else if (s === "editoriale") {
    result = buildEditorialLabelSvg(input.label, fs)
  } else if (s === "credits") {
    result = buildCreditsLabelSvg(input.label, fs, !!input.topLight, input.accentColor, f)
  } else if (s === "tinta") {
    result = buildTopTintSvg(input.label, fs, input.accentColor, !!input.topLight, f)
  } else if (s === "sfumato") {
    result = buildTopGradientBorderSvg(input.label, fs, input.accentColor, !!input.topLight, f)
  } else if (notch) {
    result = buildNotchSvg(input.label, "", "", fs, input.accentColor, !!input.topLight, notch, input.attachEdge ?? "top", TOP_TEXT_ONLY, f, input.pw)
  } else if (isGlass) {
    result = buildExtraGlassSvg(input.label, fs, fg, bg, !!input.topLight, f)
  } else if (s === "bordo") {
    result = buildExtraBorderedSvg(input.label, fs, fg, !!input.topLight, f)
  } else {
    // colored: passa la tinta accent come flatBg (resta piatta); default: gradiente satinato.
    result = buildExtraDefaultSvg(input.label, fs, fg, bg, !!input.detached, !!input.topLight, isColored ? bg : undefined, f, input.attachEdge === "bottom", s === "plate-vetro")
  }
  return result
}


/**
 * Corner-ribbon SVG for the pre-digital "coming soon" sticker (pure,
 * sync, single source): the same corner geometry the poster composites
 * with a negative offset (`comingSoonRibbonLayout(pw).offset`), red
 * gradient band + fitted uppercase label + drop shadow. `svg-badge.ts`
 * `renderComingSoonRibbon` rasterizes this builder (no second recipe).
 */
export function buildComingSoonRibbonSvg(
  label: string,
  pw: number,
  side: "left" | "right" = "left",
  font: BadgeFont = "inter",
  /** Optional typography override: absolute font size on the
   *  380 grid, explicit text color/opacity, opt-out of the reference
   *  uppercase. All absent = historic look, byte-identical. */
  typo?: { fontSize?: number; textColor?: string; textOpacity?: number; uppercase?: boolean },
  /** Vetro: banda traslucida (lo sfondo sfocato lo mette il compositore), senza ombra. */
  glass = false,
): { svg: string; w: number; h: number } {
  const s = pw / 380
  const CS = Math.round(200 * s)
  const offset = Math.round(20 * s)
  const c = CS - offset - Math.round(100 * s)
  const cx = side === "right" ? CS - c : c
  const rot = side === "right" ? 45 : -45
  const half = Math.round(140 * s)
  const bandH = Math.round(44 * s)
  const text = typo?.uppercase === false ? label : label.toUpperCase()
  let fs = typo?.fontSize !== undefined
    ? Math.max(8, Math.round(typo.fontSize * s))
    : Math.round(21 * s)
  const ink = typo?.textColor ?? "#ffffff"
  const inkFill = typo?.textOpacity !== undefined ? applyFillOpacity(ink, typo.textOpacity) : ink
  // Il testo deve stare nel segmento visibile (tra i due bordi poster):
  // oltre sborda a metà lettera e sembra rotto, non "nastro da angolo".
  // Tetto stretto (120, non tutta la banda): le parole lunghe
  // ("Prossimamente", "Prochainement"...) respirano invece di toccare i bordi.
  const maxTextW = Math.round(120 * s)
  const textW = estimateTextWidth(text, fs, normalizeBadgeFont(font))
  if (textW > maxTextW) {
    fs = Math.max(12, Math.floor((fs * maxTextW) / textW))
  }
  const labelSvg =
    `<text x="0" y="${Math.round(1 * s)}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(text, normalizeBadgeFont(font))}" font-weight="800" font-size="${fs}" fill="${inkFill}" letter-spacing="0.05em">${escSvg(text)}</text>`
  if (glass) {
    const y = Math.round(-bandH / 2)
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${CS}" height="${CS}" viewBox="0 0 ${CS} ${CS}">` +
      `<g transform="translate(${cx},${c}) rotate(${rot})">` +
      `<rect x="${-half}" y="${y}" width="${half * 2}" height="${bandH}" fill="#e50914" fill-opacity="0.5"/>` +
      `<path d="M${-half} ${y + 0.5}H${half}M${-half} ${y + bandH - 0.5}H${half}" stroke="#ffffff" stroke-opacity="0.35" stroke-width="1"/>` +
      labelSvg +
      `</g></svg>`
    return { svg, w: CS, h: CS }
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CS}" height="${CS}" viewBox="0 0 ${CS} ${CS}">` +
    `<defs>` +
    `<filter id="csShadow" x="-40%" y="-40%" width="180%" height="180%">` +
    `<feDropShadow dx="0" dy="${Math.round(3 * s)}" stdDeviation="${Math.round(4 * s)}" flood-color="#000000" flood-opacity="0.80"/>` +
    `</filter>` +
    `<linearGradient id="csGrad" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0%" stop-color="#e50914"/>` +
    `<stop offset="100%" stop-color="#a30810"/>` +
    `</linearGradient>` +
    `</defs>` +
    `<g transform="translate(${cx},${c}) rotate(${rot})" filter="url(#csShadow)">` +
    `<rect x="${-half}" y="${Math.round(-bandH / 2)}" width="${half * 2}" height="${bandH}" fill="url(#csGrad)"/>` +
    labelSvg +
    `</g></svg>`
  return { svg, w: CS, h: CS }
}

/**
 * Etichetta pre-digitale senza diagonale, larga quanto il canvas: `filo` = riga
 * rossa sul bordo alto + testo, `accende` = barretta rossa + testo.
 */
export function buildPreLineSvg(
  label: string,
  pw: number,
  canvasW: number,
  side: "left" | "right",
  font: BadgeFont,
  style: "filo" | "accende",
): { svg: string; w: number; h: number } {
  const s = pw / 380
  const h = Math.round(62 * s)
  const text = label.toUpperCase()
  const f = normalizeBadgeFont(font)
  let fs = Math.round(18 * s)
  // Il lato opposto resta libero per il logo network.
  const maxW = Math.round(220 * s)
  const textW = estimateTextWidth(text, fs, f) * 1.08
  if (textW > maxW) fs = Math.max(11, Math.floor((fs * maxW) / textW))
  const pad = Math.round(20 * s)
  const y = Math.round(39 * s)
  const right = side === "right"
  const barW = Math.max(2, Math.round(4 * s))
  const barH = Math.round(26 * s)
  const inset = pad + (style === "accende" ? barW + Math.round(8 * s) : 0)
  const mark = style === "filo"
    ? `<rect width="${canvasW}" height="${Math.max(2, Math.round(5 * s))}" fill="#e50914"/>`
    : `<rect x="${right ? canvasW - pad - barW : pad}" y="${y - Math.round(barH / 2)}" width="${barW}" height="${barH}" fill="#e50914"/>`
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${h}" viewBox="0 0 ${canvasW} ${h}">` +
    `<defs><filter id="plShadow" x="-20%" y="-60%" width="140%" height="220%"><feDropShadow dx="0" dy="${Math.max(1, Math.round(s))}" stdDeviation="${(3 * s).toFixed(2)}" flood-color="#000000" flood-opacity="0.75"/></filter></defs>` +
    mark +
    `<text x="${right ? canvasW - inset : inset}" y="${y}" text-anchor="${right ? "end" : "start"}" dominant-baseline="central" font-family="${fontFamilyFor(text, f)}" font-weight="800" font-size="${fs}" fill="#ffffff" letter-spacing="0.08em" filter="url(#plShadow)">${escSvg(text)}</text>` +
    `</svg>`
  return { svg, w: canvasW, h }
}
