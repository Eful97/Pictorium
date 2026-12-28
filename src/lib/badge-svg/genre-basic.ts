import type { BadgeFont } from "../badge-styles"
import { formatVoteCount } from "../rating-weights"
import { TYPE_ICON_PATHS, TYPE_ICON_INK_W, type TypeIconKind } from "../type-icon-glyphs"
import { GENRE_FONT_WEIGHT, GENRE_PILL_PAD_X_FACTOR, GENRE_PILL_PAD_Y_FACTOR, STAR_GRADIENT_DEF, badgeBoxHeight, escSvg, estimateTextWidth, fontFamilyFor, genreBadgeSafePad, textFitAttrs } from "./core"
import { TOP_SHADOW_FILTER, TOP_SHADOW_PAD, pillStops, satinPillStops } from "./primitives"

type GenreBadgeText = {
  readonly genreName: string
  /** Secondo genere mostrato (solo con `GenreParts.showGenre2`): assente = genere singolo storico. */
  readonly genreName2?: string | null
  readonly voteStr: string
  readonly yearStr: string
}


/**
 * Quali componenti del badge genere/rating mostrare. Default tutti ON:
 * con tutte le parti attive l'output SVG \u00e8 byte-identico al precedente
 * "genere \u2022 \u2605 voto \u2022 anno" (i test di regressione visiva non cambiano).
 */
export type GenreSeparator = "auto" | "dot" | "bar" | "slash" | "none"

export const GENRE_SEPARATORS: readonly GenreSeparator[] = ["auto", "dot", "bar", "slash", "none"]

export function isGenreSeparator(v: unknown): v is GenreSeparator {
  return typeof v === "string" && (GENRE_SEPARATORS as readonly string[]).includes(v)
}

/**
 * Glifo e larghezza del separatore tra segmenti. `auto` = resa storica per stile
 * (barra per `minimal`, puntino per gli altri). `none` = nessun glifo (w 0): lo
 * spazio gap+0+gap resta, cosi il badge non cambia ritmo.
 */
export function genreSeparatorGlyph(sep: GenreSeparator | undefined, style: string | undefined, fs: number): { text: string; w: number } {
  const kind = !sep || sep === "auto" ? (style === "minimal" ? "bar" : "dot") : sep
  if (kind === "bar") return { text: "|", w: Math.round(fs * 0.28) }
  if (kind === "slash") return { text: "/", w: Math.round(fs * 0.4) }
  if (kind === "none") return { text: "", w: 0 }
  return { text: "\u2022", w: Math.round(fs * 0.35) }
}


export type GenreStarTone = "auto" | "mono" | "gold"

export const GENRE_STAR_TONES: readonly GenreStarTone[] = ["auto", "mono", "gold"]

export function isGenreStarTone(v: unknown): v is GenreStarTone {
  return typeof v === "string" && (GENRE_STAR_TONES as readonly string[]).includes(v)
}

/** Def del gradiente oro solo quando serve esplicitamente (`gold`): `auto` resta byte-identico. */
export function starToneDefs(parts: GenreParts | undefined): string {
  return parts?.starTone === "gold" ? STAR_GRADIENT_DEF : ""
}


export interface GenreParts {
  readonly showGenre?: boolean
  /** Secondo genere inline dopo il primo (default OFF = resa storica). */
  readonly showGenre2?: boolean
  readonly showYear?: boolean
  readonly showRating?: boolean
  /** Glifo film/serie inline davanti alla riga (solo glifo, senza sfondo). */
  readonly typeIcon?: TypeIconKind | null
  /** Separatore tra segmenti (default `auto` = resa storica per stile). */
  readonly separator?: GenreSeparator
  /** Colore stella: `auto` = per stile (storico), `mono` = come il testo, `gold` = oro. */
  readonly starTone?: GenreStarTone
  /** Votanti del voto ★, scritti in piccolo dopo il voto. Assente = storico. */
  readonly voteCount?: number | null
}


export function normalizeParts(parts?: GenreParts): Required<GenreParts> {
  return {
    showGenre: parts?.showGenre ?? true,
    showGenre2: parts?.showGenre2 ?? false,
    showYear: parts?.showYear ?? true,
    showRating: parts?.showRating ?? true,
    typeIcon: parts?.typeIcon ?? null,
    separator: parts?.separator ?? "auto",
    starTone: parts?.starTone ?? "auto",
    voteCount: parts?.voteCount ?? null,
  }
}


type GenreTextFlowArgs = GenreBadgeText & {
  readonly fs: number
  readonly centerX: number
  readonly y: number
  readonly parts?: GenreParts
  readonly style?: string
  /** Override del fill stella (default: gradiente oro). */
  readonly starFill?: string
  /** Font dei testi (default "inter" = resa storica). */
  readonly font?: BadgeFont
}


export function genreBadgeSvgDims(fs: number, genreName: string, voteStr: string, yearStr: string, parts?: GenreParts, style?: string, font: BadgeFont = "inter", genreName2?: string | null) {
  const opts = normalizeParts(parts)
  const gap = Math.round(fs / 3)
  const gapStar = Math.round(fs / (style === "soft" ? 4 : 6))
  const bulletW = genreSeparatorGlyph(opts.separator, style, fs).w
  const starW = Math.round(fs * 0.92)
  const genreW = (opts.showGenre && genreName) ? estimateTextWidth(genreName, fs, font) : 0
  const genre2W = (opts.showGenre && opts.showGenre2 && genreName2) ? estimateTextWidth(genreName2, fs, font) : 0
  const scoreW = (opts.showRating && voteStr) ? estimateTextWidth(voteStr, fs, font) : 0
  const countText = scoreW > 0 && opts.voteCount ? formatVoteCount(opts.voteCount) : ""
  const countFs = Math.round(fs * 0.7)
  const countW = countText ? estimateTextWidth(countText, countFs, font) : 0
  const countGap = countText ? Math.round(fs * 0.3) : 0
  const voteW = scoreW + countGap + countW
  const yearW = (opts.showYear && yearStr) ? estimateTextWidth(yearStr, fs, font) : 0
  const buf = Math.round(fs * 0.25)
  // Segmenti condizionali separati da gap+bullet+gap. Con tutti ON questo
  // produce: genreW + (gap+bulletW+gap) + genre2W + (gap+bulletW+gap) +
  // (starW+gapStar+voteW) + (gap+bulletW+gap) + yearW. Senza secondo genere
  // (default) la formula è identica allo storico.
  const segGenre = genreW > 0 ? 1 : 0
  const segGenre2 = genre2W > 0 ? 1 : 0
  const segRating = voteW > 0 ? 1 : 0
  const segYear = yearW > 0 ? 1 : 0
  const segCount = segGenre + segGenre2 + segRating + segYear
  // Glifo tipo inline: larghezza = inchiostro (≈0.8 fs) + spazio verso il testo.
  const iconW = opts.typeIcon ? Math.round(fs * 0.8) : 0
  // Come ogni altro segmento: spazio + puntino + spazio verso il testo.
  const iconGap = opts.typeIcon && segCount > 0 ? gap + bulletW + gap : 0
  const textContentW = (segCount > 0
    ? (genreW + genre2W + (segRating ? starW + gapStar + voteW : 0) + yearW) + (segCount - 1) * (gap + bulletW + gap)
    : 0) + iconW + iconGap
  const totalW = textContentW + buf
  const svgH = badgeBoxHeight(fs)
  return { starW, gap, gapStar, totalW, svgH, genreW, genre2W, voteW, scoreW, countText, countFs, countW, countGap, yearW, bulletW, textContentW, iconW, iconGap }
}


export function buildGenreTextFlow({ genreName, genreName2, voteStr, yearStr, fs, centerX, y, parts, style, starFill, font = "inter" }: GenreTextFlowArgs) {
  const opts = normalizeParts(parts)
  const dims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, opts, style, font, genreName2)
  // Allineamento verticale della stella (tutti gli stili): il path 5 punte ha
  // il centro geometrico in (0,0) ma l'inchiostro e asimmetrico — punta in
  // alto a -R, base delle due punte inferiori a 0.809R — quindi il centro
  // dell'inchiostro cade 0.0955R SOPRA l'origine. Il testo usa
  // `dominant-baseline="central"`, cioe il centro dell'inchiostro sta sulla
  // `y` condivisa (misurato con resvg: <0.5px). Senza compensazione la stella
  // risultava ~4-5px piu bassa della riga (screenshot utente "Animazione •
  // 8.2"); questo spostamento porta il CENTRO INCHIOSTRO della stella sulla
  // stessa Y del testo (~1-2px sul canvas poster), senza toccare baseline,
  // larghezze o altezze di badge.
  const starR = dims.starW / 2
  const starDy = round2(starR * 0.0955)
  const hasGenre = opts.showGenre && !!genreName
  const hasGenre2 = hasGenre && opts.showGenre2 && !!genreName2
  const hasRating = opts.showRating && !!voteStr
  const hasYear = opts.showYear && !!yearStr
  // Famiglia effettiva del flusso (stessa semplificazione storica: decide il
  // genere per l'intero testo). Ebraico/arabo → Rubik anche coi condensed
  // (Barlow/Oswald non hanno quei glifi), come per Inter.
  const flowFamily = fontFamilyFor(genreName, font)
  // Layout a segmenti espliciti, senza dx/dy e senza textLength multi-chunk:
  // Blink e resvg divergono su TUTTI E TRE — Blink include i dx nella misura
  // di text-anchor middle/end (spec) mentre resvg li esclude, e resvg ignora
  // textLength sui flussi multi-tspan (misurato: span invariato con
  // textLength 200 e 100 su resvg 2.6, onorato solo sul testo a tspan singola
  // e in Blink sempre). La vecchia compensazione -totalDx/2 era corretta per
  // resvg ma spostava la riga a sinistra di ~13-18px in Blink, tagliando la
  // prima lettera nei badge senza margine (bordo/vetro) e sforando il corpo
  // pill (vedi badge-genre-ink-clipping.test.ts). Ogni segmento ha il suo
  // <text> ad ancora centrale + textLength = larghezza stimata (tspan singola:
  // onorato da entrambi i renderer) e la stella e un path posizionato dalle
  // stesse stime — i due renderer convergono per costruzione e la riga non
  // puo piu uscire dal contenitore stimato.
  const bulletText = genreSeparatorGlyph(opts.separator, style, fs).text
  const texts: string[] = []
  // `soft`: puntino nello stesso grigio del testo (nessuna attenuazione extra).
  const bulletOpacity = style === "soft" ? undefined : 0.45
  const segText = (text: string, cx: number, w: number, opacity?: number): void => {
    if (!text) return
    const op = opacity !== undefined ? ` fill-opacity="${opacity}"` : ""
    texts.push(`<text x="${round2(cx)}" y="${y}" text-anchor="middle" dominant-baseline="central" font-family="${flowFamily}" font-weight="${GENRE_FONT_WEIGHT}" font-size="${fs}"${textFitAttrs(w)}${op}>${escSvg(text)}</text>`)
  }
  let cursor = centerX - dims.textContentW / 2
  let iconEl = ""
  if (opts.typeIcon) {
    // Inchiostro x 3..21, y 4..20 nel viewBox 24: centrato verticalmente su `y`.
    const s = dims.iconW / TYPE_ICON_INK_W
    iconEl = `<path fill-rule="evenodd" transform="translate(${round2(cursor - 3 * s)},${round2(y - 12 * s)}) scale(${round2(s)})" d="${TYPE_ICON_PATHS[opts.typeIcon]}"/>`
    cursor += dims.iconW
    if (dims.iconGap > 0) {
      cursor += dims.gap
      segText(bulletText, cursor + dims.bulletW / 2, dims.bulletW, bulletOpacity)
      cursor += dims.bulletW + dims.gap
    }
  }
  if (hasGenre) {
    segText(genreName, cursor + dims.genreW / 2, dims.genreW)
    cursor += dims.genreW
    if (hasGenre2) {
      cursor += dims.gap
      segText(bulletText, cursor + dims.bulletW / 2, dims.bulletW, bulletOpacity)
      cursor += dims.bulletW + dims.gap
      segText(genreName2 as string, cursor + dims.genre2W / 2, dims.genre2W)
      cursor += dims.genre2W
    }
    if (hasRating || hasYear) {
      cursor += dims.gap
      segText(bulletText, cursor + dims.bulletW / 2, dims.bulletW, bulletOpacity)
      cursor += dims.bulletW + dims.gap
    }
  }
  let starCx: number | null = null
  if (hasRating) {
    starCx = cursor + dims.starW / 2
    cursor += dims.starW + dims.gapStar
    segText(voteStr, cursor + dims.scoreW / 2, dims.scoreW)
    if (dims.countText) {
      const cx = cursor + dims.scoreW + dims.countGap + dims.countW / 2
      texts.push(`<text x="${round2(cx)}" y="${y}" text-anchor="middle" dominant-baseline="central" font-family="${flowFamily}" font-weight="${GENRE_FONT_WEIGHT}" font-size="${dims.countFs}"${textFitAttrs(dims.countW)} fill-opacity="0.65">${dims.countText}</text>`)
    }
    cursor += dims.voteW
    if (hasYear) {
      cursor += dims.gap
      segText(bulletText, cursor + dims.bulletW / 2, dims.bulletW, bulletOpacity)
      cursor += dims.bulletW + dims.gap
    }
  }
  if (hasYear) {
    segText(yearStr, cursor + dims.yearW / 2, dims.yearW)
    cursor += dims.yearW
  }
  let t = iconEl + texts.join("")
  if (starCx !== null) {
    t += `<g transform="translate(${round2(starCx)},${round2(y + starDy)})" fill="${opts.starTone === "mono" ? "inherit" : opts.starTone === "gold" ? "url(#starg)" : (starFill ?? "url(#starg)")}"><path d="${starPath(starR)}"/></g>`
  }
  return t
}


/** Stella 5 punte centrata in (0,0), raggio esterno R: stesso ingombro del glifo ★. */
export function starPath(R: number): string {
  const inner = R * 0.382
  const pts: string[] = []
  for (let k = 0; k < 10; k++) {
    const ang = ((-90 + k * 36) * Math.PI) / 180
    const r = k % 2 === 0 ? R : inner
    pts.push(`${round2(r * Math.cos(ang))},${round2(r * Math.sin(ang))}`)
  }
  return `M${pts[0]}L${pts.slice(1).join("L")}Z`
}


export function round2(n: number): number {
  return Math.round(n * 100) / 100
}


export function buildGenreBarSvg(genreName: string, voteStr: string, yearStr: string, pw: number, fs: number, textColor: string, bottomLight: boolean, textOffsetX = 0, parts?: GenreParts, starFill?: string, font: BadgeFont = "inter", genreName2?: string | null) {
  const barH = badgeBoxHeight(fs)
  const barR = Math.round(fs * 0.7)
  const textParts = buildGenreTextFlow({ genreName, genreName2, voteStr, yearStr, fs, centerX: pw / 2 + textOffsetX, y: barH / 2, parts, starFill, font })
  const pathD = `M 0,${barH} L 0,${barR} A ${barR},${barR} 0 0,1 ${barR},0 L ${pw - barR},0 A ${barR},${barR} 0 0,1 ${pw},${barR} L ${pw},${barH} Z`
  // Finitura quality-badge: gradiente satinato polarizzato sul fondo (stessa
  // polarità della pill genere), niente alone d'ombra, bordo adattivo 1.5px
  // sul profilo. La metà esterna dello stroke sui bordi full-bleed viene
  // tagliata dal viewport (0.75px, sub-visibile a scala poster).
  const stroke = bottomLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"
  // Ombra 3D sul path: la barra è full-bleed, canvas esatta — le code
  // laterali/bassa tagliate coincidono col bordo poster (invisibili).
  const defs = `<defs>${STAR_GRADIENT_DEF}<linearGradient id="gbg" x1="0" y1="0" x2="0" y2="1">${satinPillStops(bottomLight)}</linearGradient>${TOP_SHADOW_FILTER}</defs>`
  const textEl = `<g fill="${textColor}">${textParts}</g>`
  const inner = `<path d="${pathD}" fill="url(#gbg)" stroke="${stroke}" stroke-width="1.5" filter="url(#tds)"/>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${barH}" viewBox="0 0 ${pw} ${barH}">${defs}${inner}${textEl}</svg>`, w: pw, h: barH }
}


export function buildGenrePillSvg(
  genreName: string,
  voteStr: string,
  yearStr: string,
  fs: number,
  bgColor: string,
  textColor: string,
  textOffsetX = 0,
  parts?: GenreParts,
  topLight = false,
  useSatin = true,
  /** Override fill stella (colored su accent caldo: oro → colore testo). */
  starFill?: string,
  font: BadgeFont = "inter",
  genreName2?: string | null,
) {
  const padX = Math.round(fs * GENRE_PILL_PAD_X_FACTOR)
  const dims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, parts, undefined, font, genreName2)
  const pillW = dims.textContentW + padX * 2
  const pillH = fs + Math.round(fs * GENRE_PILL_PAD_Y_FACTOR) * 2
  const pillR = pillH / 2
  // Padding simmetrico per la coda dell'ombra (la pill sta in basso, mai a
  // filo bordo). Vale anche per colored (tinta piatta + ombra).
  const renderW = pillW + TOP_SHADOW_PAD * 2
  const renderH = pillH + TOP_SHADOW_PAD * 2
  const ox = TOP_SHADOW_PAD
  const oy = TOP_SHADOW_PAD
  const textParts = buildGenreTextFlow({ genreName, genreName2, voteStr, yearStr, fs, centerX: ox + pillW / 2 + textOffsetX, y: oy + pillH / 2, parts, starFill, font })
  const gradDef = useSatin ? `<linearGradient id="gpg" x1="0" y1="0" x2="0" y2="1">${pillStops(topLight)}</linearGradient>` : ""
  const fill = useSatin ? "url(#gpg)" : bgColor
  const stroke = topLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"
  const defs = `<defs>${STAR_GRADIENT_DEF}${gradDef}${TOP_SHADOW_FILTER}</defs>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}<rect x="${ox}" y="${oy}" width="${pillW}" height="${pillH}" rx="${pillR}" fill="${fill}" stroke="${stroke}" stroke-width="1.5" filter="url(#tds)"/><g fill="${textColor}">${textParts}</g></svg>`
  return { svg, w: renderW, h: renderH }
}


/** Shadow filter limited to the badge canvas, plus what blurs back in from its edge: up to a third less raster time than a region of twice the text. */
const shadowArea = (w: number, h: number) => `filterUnits="userSpaceOnUse" x="-6" y="-6" width="${w + 12}" height="${h + 12}"`

export function buildGenreTextSvg(genreName: string, voteStr: string, yearStr: string, fs: number, textColor: string, style: string, textOffsetX = 0, parts?: GenreParts, font: BadgeFont = "inter", genreName2?: string | null) {
  const isMinimal = style === "minimal"
  const dims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, parts, style, font, genreName2)
  const shadowPad = style === "shadow" ? 8 : (isMinimal ? 2 : 0)
  const shadowDrop = style === "shadow" ? 5 : (isMinimal ? 1 : 0)
  const safePad = genreBadgeSafePad(fs)
  const renderW = dims.totalW + shadowPad * 2 + safePad * 2
  const renderH = dims.svgH + shadowDrop
  const textParts = buildGenreTextFlow({ genreName, genreName2, voteStr, yearStr, fs, centerX: renderW / 2 + textOffsetX, y: shadowDrop + (dims.svgH - shadowDrop) / 2, parts, style, font, starFill: style === "soft" ? textColor : undefined })
  let defs = `<defs>${STAR_GRADIENT_DEF}`
  let filterAttr = ""
  if (style === "shadow") {
    defs += `<filter id="sh" ${shadowArea(renderW, renderH)}><feDropShadow dx="0" dy="2" stdDeviation="1.5" flood-color="rgba(0,0,0,0.8)"/><feDropShadow dx="0" dy="5" stdDeviation="4.5" flood-color="rgba(0,0,0,0.55)"/></filter></defs>`
    filterAttr = ' filter="url(#sh)"'
  } else if (isMinimal) {
    defs += `<filter id="sh" ${shadowArea(renderW, renderH)}><feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="rgba(0,0,0,0.7)"/></filter></defs>`
    filterAttr = ' filter="url(#sh)"'
  } else {
    defs += `</defs>`
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}<g fill="${textColor}"${filterAttr}>${textParts}</g></svg>`
  return { svg, w: renderW, h: renderH }
}

/**
 * Stile `corners`: riga a tutta larghezza poster, testo nudo con l'ombra di
 * `shadow`. Gruppo sinistro (icona, genere, secondo genere, anno) ancorato al
 * margine sinistro, voto ★ ancorato al margine destro. Ogni gruppo riusa
 * `buildGenreTextFlow` (segmenti ad ancora centrale + textLength), quindi
 * Blink e resvg convergono come per gli altri stili. Se manca uno dei due
 * gruppi (rating nascosto/separato, genere spento) il gruppo rimasto va al
 * centro: mai un angolo vuoto che sembri un bug.
 */
export function buildGenreCornersSvg(genreName: string, voteStr: string, yearStr: string, pw: number, fs: number, textColor: string, parts?: GenreParts, font: BadgeFont = "inter", genreName2?: string | null) {
  const opts = normalizeParts(parts)
  const hasRight = opts.showRating && !!voteStr
  const leftParts: GenreParts = { ...opts, showRating: false }
  const rightParts: GenreParts = { ...opts, showGenre: false, showGenre2: false, showYear: false, typeIcon: null, showRating: true }
  const leftDims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, leftParts, "corners", font, genreName2)
  const rightDims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, rightParts, "corners", font, genreName2)
  const hasLeft = leftDims.textContentW > 0
  const shadowDrop = 5
  const h = leftDims.svgH + shadowDrop
  const y = shadowDrop + (leftDims.svgH - shadowDrop) / 2
  // Stesso margine laterale degli altri elementi a filo (18 su griglia 380).
  const padX = Math.round(18 * pw / 380)
  const flow = (centerX: number, p: GenreParts) =>
    buildGenreTextFlow({ genreName, genreName2, voteStr, yearStr, fs, centerX, y, parts: p, style: "corners", font })
  let textParts = ""
  if (hasLeft && hasRight) {
    textParts = flow(padX + leftDims.textContentW / 2, leftParts)
      + flow(pw - padX - rightDims.textContentW / 2, rightParts)
  } else if (hasLeft) {
    textParts = flow(pw / 2, leftParts)
  } else if (hasRight) {
    textParts = flow(pw / 2, rightParts)
  }
  const defs = `<defs>${STAR_GRADIENT_DEF}<filter id="sh" x="-5%" y="-50%" width="110%" height="200%"><feDropShadow dx="0" dy="2" stdDeviation="1.5" flood-color="rgba(0,0,0,0.8)"/><feDropShadow dx="0" dy="5" stdDeviation="4.5" flood-color="rgba(0,0,0,0.55)"/></filter></defs>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${h}" viewBox="0 0 ${pw} ${h}">${defs}<g fill="${textColor}" filter="url(#sh)">${textParts}</g></svg>`
  return { svg, w: pw, h }
}

/**
 * Stile `stacked`: testo nudo (ombra di `shadow`) su due righe centrate, genere
 * (+ secondo genere, anno, icona) sopra e ★ voto sotto. Canvas largo quanto il
 * contenuto (come `shadow`), quindi scala, cornice e offset funzionano come
 * per gli altri stili. Con un solo gruppo presente resta una riga.
 */
export function buildGenreStackedSvg(genreName: string, voteStr: string, yearStr: string, fs: number, textColor: string, parts?: GenreParts, font: BadgeFont = "inter", genreName2?: string | null) {
  const opts = normalizeParts(parts)
  const hasRating = opts.showRating && !!voteStr
  const topParts: GenreParts = { ...opts, showRating: false }
  const ratingParts: GenreParts = { ...opts, showGenre: false, showGenre2: false, showYear: false, typeIcon: null, showRating: true }
  const topDims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, topParts, "shadow", font, genreName2)
  const ratingDims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, ratingParts, "shadow", font, genreName2)
  const hasTop = topDims.textContentW > 0
  const shadowPad = 8
  const shadowDrop = 5
  const safePad = genreBadgeSafePad(fs)
  const contentW = Math.max(hasTop ? topDims.textContentW : 0, hasRating ? ratingDims.textContentW : 0)
  const renderW = contentW + Math.round(fs * 0.25) + shadowPad * 2 + safePad * 2
  const rows = hasTop && hasRating ? 2 : 1
  const pitch = Math.round(fs * 1.35)
  const renderH = topDims.svgH + shadowDrop + (rows - 1) * pitch
  const y0 = shadowDrop + (topDims.svgH - shadowDrop) / 2
  const flow = (p: GenreParts, y: number) =>
    buildGenreTextFlow({ genreName, genreName2, voteStr, yearStr, fs, centerX: renderW / 2, y, parts: p, style: "shadow", font })
  const textParts = (hasTop ? flow(topParts, y0) : "") + (hasRating ? flow(ratingParts, y0 + (hasTop ? pitch : 0)) : "")
  const defs = `<defs>${STAR_GRADIENT_DEF}<filter id="sh" ${shadowArea(renderW, renderH)}><feDropShadow dx="0" dy="2" stdDeviation="1.5" flood-color="rgba(0,0,0,0.8)"/><feDropShadow dx="0" dy="5" stdDeviation="4.5" flood-color="rgba(0,0,0,0.55)"/></filter></defs>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}<g fill="${textColor}" filter="url(#sh)">${textParts}</g></svg>`
  return { svg, w: renderW, h: renderH }
}

// --- Genre `ink` (bare accent typography) -----------------------------------
// Stessa geometria/test flow di `shadow` (nessuna placca, nessun bordo): il
// fill dei glifi è l'accento di scena in gradiente orizzontale (accento →
// stessa tinta a L+0.12) sopra un alone scuro 1px, con la sola ombra 3D
// condivisa `tds`. Additivo: nessuno stile esistente cambia.
