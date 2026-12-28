import { formatVoteCount } from "../rating-weights"
import { TYPE_ICON_PATHS, TYPE_ICON_INK_W } from "../type-icon-glyphs"
import { escSvg, estimateTextWidth, fontFamilyFor } from "./core"
import { type GenreParts, normalizeParts, round2 } from "./genre-basic"
import { accessibleInkHex, usableAccent } from "./genre-styles"

/**
 * Stile `costola`: testi in verticale lungo il bordo sinistro, come il dorso di
 * un libro. Nessuna placca: la leggibilità viene dalla velatura laterale
 * (`buildCostolaScrimSvg`) più un'ombra morbida. Usa sempre Oswald (è parte
 * dello stile, come `editoriale`), salvo ebraico/arabo in Rubik.
 *
 * Tutte le misure sono sulla griglia portrait 500 px (`pw / 500`).
 */

/** Margine della colonna dal bordo del poster. */
export const COSTOLA_MARGIN = 24
/** Asse verticale dei testi ruotati, dal bordo sinistro. */
const COSTOLA_AXIS = 41
/** Dove inizia lo spazio del titolo quando il genere occupa la colonna. */
export const COSTOLA_TITLE_LEFT = 88
/** Altezza massima del titolo alla scala 100. */
export const COSTOLA_TITLE_MAX_H = 120
/** Fascia bassa riservata alla riga orizzontale sotto il titolo (landscape). */
export const COSTOLA_ROW_RESERVE = 62
/** Fattore dei badge superiori in landscape (canvas 768×432). */
export const COSTOLA_LANDSCAPE_FACTOR = 0.78
/** Lunghezza massima dell'etichetta extra in verticale. */
const EXTRA_MAX_LEN = 330
/** Respiro tra badge superiore e genere nella stessa colonna. */
export const COSTOLA_GAP = 30

const INK = "#ffffff"
/** Altezza maiuscole/cifre di Oswald (em). */
const CAP_EM = 0.82
/** Riserva di tela attorno al corpo per l'ombra. */
const PAD = 12
const SHADOW = `<filter id="cst" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.7"/></filter>`

type Bleed = { x: number; y: number; w: number; h: number }
type CostolaSvg = { svg: string; w: number; h: number; bleed: Bleed }

/** Accento schiarito quanto basta sul fondo scuro della velatura; assente = bianco. */
function accentInk(accentColor: string | undefined): string {
  return accessibleInkHex(usableAccent(accentColor), false).light ?? INK
}

/** Avanzamento delle cifre Oswald Bold misurato con resvg (em). */
function numeralWidth(text: string, fs: number): number {
  let em = 0
  for (const c of text) em += c === "1" ? 0.36 : c === "." || c === "," ? 0.22 : 0.52
  return Math.round(em * fs)
}

function spacedWidth(text: string, fs: number, ls: number): number {
  return estimateTextWidth(text, fs, "oswald") + ls * Math.max(0, [...text].length - 1)
}

/** Tracking: mai su ebraico/arabo (romperebbe le legature arabe). */
function trackingFor(text: string, ls: number): number {
  return fontFamilyFor(text, "oswald") === "Rubik" ? 0 : ls
}

/** Testo con linea di base calcolata dal centro delle maiuscole. */
function textEl(text: string, x: number, cy: number, fs: number, opts: { weight?: number; ls?: number; fill?: string; w?: number } = {}): string {
  const fit = opts.w ? ` textLength="${Math.max(1, Math.round(opts.w))}" lengthAdjust="spacing"` : ""
  return `<text x="${round2(x)}" y="${round2(cy + (fs * CAP_EM) / 2)}" font-family="${fontFamilyFor(text, "oswald")}" font-weight="${opts.weight ?? 700}" font-size="${round2(fs)}" letter-spacing="${round2(opts.ls ?? 0)}" fill="${opts.fill ?? INK}"${fit}>${escSvg(text)}</text>`
}

/** Gruppo ruotato: il testo parte da (x, y) e sale. */
function upward(inner: string, x: number, y: number): string {
  return `<g transform="translate(${round2(x)},${round2(y)}) rotate(-90)">${inner}</g>`
}

/** Tela con ombra attorno al corpo; `flush` = corpo a filo in alto a sinistra. */
function wrap(inner: string, bodyW: number, bodyH: number, flush = false): CostolaSvg {
  const pad = flush ? 0 : PAD
  const w = Math.ceil(bodyW) + pad + PAD
  const h = Math.ceil(bodyH) + pad + PAD
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${SHADOW}</defs><g transform="translate(${pad},${pad})" filter="url(#cst)">${inner}</g></svg>`,
    w,
    h,
    bleed: { x: pad, y: pad, w: Math.ceil(bodyW), h: Math.ceil(bodyH) },
  }
}

/** Classifica: numero grande con il periodo in verticale al suo fianco. */
export function buildCostolaRankSvg(rank: number, label: string, pw: number, accentColor?: string): CostolaSvg {
  const s = pw / 500
  const num = String(rank)
  const fs = (num.length > 2 ? 66 : num.length > 1 ? 92 : 118) * s
  const numW = numeralWidth(num, fs)
  const numH = fs * CAP_EM
  const text = label.trim().toLocaleUpperCase()
  let labelFs = 23 * s
  let ls = trackingFor(text, 3 * s)
  let len = spacedWidth(text, labelFs, ls)
  // Periodi lunghi ("Questa settimana"): al massimo 1,7 volte il numero di base.
  const maxLen = 165 * s
  if (len > maxLen) {
    const k = Math.max(maxLen / len, 0.6)
    labelFs *= k
    ls *= k
    len = spacedWidth(text, labelFs, ls)
  }
  const labelX = numW + 10 * s + (labelFs * CAP_EM) / 2
  const inner = textEl(num, 0, numH / 2, fs, { fill: accentInk(accentColor), w: num.length > 1 ? numW : undefined })
    + (text ? upward(textEl(text, 0, 0, labelFs, { ls, w: len }), labelX, len) : "")
  return wrap(inner, text ? labelX + (labelFs * CAP_EM) / 2 : numW, Math.max(numH, text ? len : 0))
}

/** Extra: etichetta in verticale con la barra d'accento a filo del bordo. */
export function buildCostolaExtraSvg(label: string, pw: number, accentColor?: string): CostolaSvg {
  const s = pw / 500
  const text = label.trim().toLocaleUpperCase()
  let fs = 36 * s
  let ls = trackingFor(text, 2 * s)
  let len = spacedWidth(text, fs, ls)
  const maxLen = EXTRA_MAX_LEN * s
  if (len > maxLen) {
    const k = maxLen / len
    fs *= k
    ls *= k
    len = spacedWidth(text, fs, ls)
  }
  const top = COSTOLA_MARGIN * s
  const h = top + len + 10 * s
  const x = COSTOLA_AXIS * s
  const inner = `<rect x="0" y="0" width="${round2(9 * s)}" height="${round2(h)}" fill="${accentInk(accentColor)}"/>`
    + upward(textEl(text, 0, 0, fs, { ls, w: len }), x, top + len)
  return wrap(inner, x + (fs * CAP_EM) / 2, h, true)
}

export interface CostolaGenreInput {
  readonly genreName: string
  readonly genreName2?: string | null
  readonly voteStr: string
  readonly yearStr: string
  readonly pw: number
  readonly accentColor?: string
  readonly parts?: GenreParts
  /** Altezza disponibile della colonna (px); assente = riga orizzontale. */
  readonly columnH?: number
}

interface Piece { text: string; weight: number }

/** Genere/anno/voto: colonna verticale (portrait) o riga orizzontale (landscape). */
export function buildCostolaGenreSvg(input: CostolaGenreInput): CostolaSvg {
  const opts = normalizeParts(input.parts)
  const s = input.pw / 500
  const vote = opts.showRating ? input.voteStr : ""
  const genre = opts.showGenre ? input.genreName.trim().toLocaleUpperCase() : ""
  const genre2 = opts.showGenre2 && input.genreName2 ? input.genreName2.trim().toLocaleUpperCase() : ""
  const year = opts.showYear ? input.yearStr : ""
  let pieces: Piece[] = [
    ...(genre ? [{ text: genre, weight: 700 }] : []),
    ...(genre2 ? [{ text: genre2, weight: 700 }] : []),
    ...(year ? [{ text: year, weight: 400 }] : []),
  ]
  const accent = accentInk(input.accentColor)
  const count = vote && opts.voteCount ? formatVoteCount(opts.voteCount) : ""
  const column = input.columnH !== undefined
  const lineLen = (fs: number, ls: number) =>
    pieces.reduce((n, p) => n + spacedWidth(p.text, fs, trackingFor(p.text, ls)), 0) + fs * 0.6 * Math.max(0, pieces.length - 1)
  const line = (fs: number, ls: number, x0: number, cy: number) => {
    let x = x0
    return pieces.map((p) => {
      const pls = trackingFor(p.text, ls)
      const w = spacedWidth(p.text, fs, pls)
      const el = textEl(p.text, x, cy, fs, { weight: p.weight, ls: pls, w })
      x += w + fs * 0.6
      return el
    }).join("")
  }
  const icon = (size: number, x: number, cy: number) => {
    if (!opts.typeIcon) return ""
    const k = size / TYPE_ICON_INK_W
    return `<path fill="${INK}" fill-rule="evenodd" transform="translate(${round2(x - 3 * k)},${round2(cy - 12 * k)}) scale(${round2(k)})" d="${TYPE_ICON_PATHS[opts.typeIcon]}"/>`
  }

  if (!column) {
    // Riga sotto il titolo: voto in accento, poi genere e anno.
    let fs = 22 * s
    const voteFs = 29 * s
    const gap = 13 * s
    const iconW = opts.typeIcon ? 20 * s : 0
    const voteW = vote ? numeralWidth(vote, voteFs) : 0
    const maxW = 440 * s
    const countFs = 19 * s
    const countW = count ? spacedWidth(count, countFs, 0) : 0
    const countGap = count ? 7 * s : 0
    const fixed = (iconW ? iconW + gap : 0) + (voteW ? voteW + countGap + countW + gap : 0)
    while (fixed + lineLen(fs, fs * 0.08) > maxW && fs > 12 * s) fs -= 0.5
    const h = voteFs * CAP_EM
    let x = 0
    let inner = ""
    if (iconW) { inner += icon(iconW, x, h / 2); x += iconW + gap }
    if (voteW) {
      inner += textEl(vote, x, h / 2, voteFs, { fill: accent, w: voteW })
      if (count) inner += textEl(count, x + voteW + countGap, h / 2, countFs, { weight: 400, w: countW })
      x += voteW + countGap + countW + gap
    }
    const len = lineLen(fs, fs * 0.08)
    inner += line(fs, fs * 0.08, x, h / 2)
    return wrap(inner, Math.max(1, pieces.length ? x + len : x - gap), h)
  }

  // Colonna: dal basso, voto diritto → icona → genere e anno che salgono.
  const voteFs = 43 * s
  const voteW = vote ? numeralWidth(vote, voteFs) : 0
  const iconW = opts.typeIcon ? 28 * s : 0
  // In colonna il conteggio sta sotto il voto.
  const countFs = 22 * s
  const countW = count ? spacedWidth(count, countFs, 0) : 0
  const countH = count ? countFs * CAP_EM + 8 * s : 0
  const below = (vote ? voteFs * CAP_EM + countH : 0) + (iconW ? iconW + (vote ? 16 * s : 0) : 0)
  const gap = below > 0 && pieces.length > 0 ? 20 * s : 0
  const avail = Math.max(60 * s, (input.columnH as number) - below - gap)
  let fs = 30 * s
  const minFs = 23 * s
  const fits = () => lineLen(fs, fs * 0.1) <= avail
  const shrinkTo = (floor: number) => { while (!fits() && fs > floor) fs -= 0.5 }
  shrinkTo(minFs)
  // Non basta il corpo minimo: via l'anno, poi il secondo genere, poi si stringe.
  while (!fits() && pieces.length > 1) {
    pieces = pieces.slice(0, -1)
    fs = 30 * s
    shrinkTo(minFs)
  }
  shrinkTo(8 * s)
  const len = pieces.length ? Math.min(lineLen(fs, fs * 0.1), avail) : 0
  const h = len + gap + below
  const axis = (COSTOLA_AXIS - COSTOLA_MARGIN) * s
  let inner = pieces.length ? upward(line(fs, fs * 0.1, 0, 0), axis, len) : ""
  if (iconW) inner += icon(iconW, axis - iconW / 2, len + gap + iconW / 2)
  if (vote) inner += textEl(vote, 0, h - countH - (voteFs * CAP_EM) / 2, voteFs, { fill: accent, w: voteW })
  if (count) inner += textEl(count, 0, h - (countFs * CAP_EM) / 2, countFs, { weight: 400, w: countW })
  return wrap(inner, Math.max(voteW, countW, axis + 15 * s), Math.max(1, h))
}

/** Velatura: fascia laterale (portrait) o alone nell'angolo (landscape), tinta `rgb`. */
export function buildCostolaScrimSvg(shape: "column" | "corner", rgb: readonly [number, number, number], canvasH: number): { svg: string; w: number; h: number } {
  const c = `rgb(${rgb.join(",")})`
  const [w, h] = shape === "column" ? [124, canvasH] : [252, 198]
  const grad = shape === "column"
    ? `<linearGradient id="cs"><stop offset="0" stop-color="${c}" stop-opacity="0.9"/><stop offset="0.45" stop-color="${c}" stop-opacity="0.66"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient>`
    : `<radialGradient id="cs" cx="0" cy="0" r="1"><stop offset="0" stop-color="${c}" stop-opacity="0.85"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${grad}</defs><rect width="${w}" height="${h}" fill="url(#cs)"/></svg>`, w, h }
}
