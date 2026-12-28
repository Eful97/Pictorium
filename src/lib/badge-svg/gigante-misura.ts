import type { BadgeFont } from "../badge-styles"
import { formatVoteCount } from "../rating-weights"
import { TYPE_ICON_PATHS, TYPE_ICON_INK_W } from "../type-icon-glyphs"
import { applyFillOpacity, escSvg, estimateTextWidth, fontFamilyFor, textFitAttrs } from "./core"
import { type GenreParts, buildGenreTextSvg, genreBadgeSvgDims, normalizeParts, round2 } from "./genre-basic"
import { accessibleInkHex, usableAccent } from "./genre-styles"

/**
 * Stili `gigante` e `misura`, nudi (nessuna placca), per genere, classifica ed
 * extra. `gigante`: numero grande, filetto d'accento e due righe in Barlow
 * Condensed (parte dello stile; ebraico/arabo in Rubik). `misura`: riga di testo
 * con sotto una misura (voto su 10, posizione in classifica su dieci tacche).
 *
 * Misure sulla griglia portrait 500 px (`pw / 500`).
 */

const INK = "#ffffff"
const FONT: BadgeFont = "barlow-condensed"
/** Altezza maiuscole/cifre di Barlow Condensed (em). */
const CAP = 0.7
const MAX_W_FACTOR = 0.86

type Box = { svg: string; w: number; h: number }

function accentInk(accentColor: string | undefined): string {
  return accessibleInkHex(usableAccent(accentColor), false).light ?? INK
}

/** Tela con ombra: `k` scala il disegno, `top` è l'aria sopra il corpo (badge a filo alto). */
function wrap(inner: string, bodyW: number, bodyH: number, k: number, top: number, bottom = 12): Box {
  const side = 12
  const w = Math.ceil(bodyW * k) + side * 2
  const h = Math.ceil(bodyH * k + top + bottom)
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><filter id="gms" x="-20%" y="-30%" width="140%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#000000" flood-opacity="0.75"/></filter></defs><g filter="url(#gms)"><g transform="translate(${side},${round2(top)}) scale(${round2(k * 1000) / 1000})">${inner}</g></g></svg>`,
    w,
    h,
  }
}

function textEl(text: string, x: number, y: number, fs: number, w: number, opts: { weight?: number; fill?: string; opacity?: number; font?: BadgeFont } = {}): string {
  const op = opts.opacity === undefined ? "" : ` fill-opacity="${opts.opacity}"`
  return `<text x="${round2(x)}" y="${round2(y)}" font-family="${fontFamilyFor(text, opts.font ?? FONT)}" font-weight="${opts.weight ?? 700}" font-size="${round2(fs)}" fill="${opts.fill ?? INK}"${op}${textFitAttrs(w)}>${escSvg(text)}</text>`
}

/** Avanzamento delle cifre Barlow Condensed Black (em). */
function numeralWidth(text: string, fs: number): number {
  let em = 0
  for (const c of text) em += c === "1" ? 0.34 : c === "." || c === "," ? 0.23 : 0.49
  return em * fs
}

interface Lockup {
  readonly num: string
  readonly line1: string
  readonly line2: string
  readonly accent: string
  readonly ink: string
  /** Glifo film/serie davanti alla prima riga. */
  readonly icon?: string
}

/** Numero grande | filetto | due righe. Corpo alto 62 unità a `s = 1`. */
function lockup(l: Lockup, s: number): { inner: string; w: number; h: number } {
  const h = 62 * s
  const numFs = (h / CAP) * (l.num.length > 3 ? 0.8 : 1)
  const numW = l.num ? numeralWidth(l.num, numFs) : 0
  const lines = [l.line1, l.line2].filter(Boolean)
  const fs = [32 * s, (l.line1 ? 30 : 32) * s]
  const iconW = l.icon ? 30 * s : 0
  const widths = lines.map((t, i) => estimateTextWidth(t, fs[i], FONT))
  const textW = Math.max(0, ...widths.map((w, i) => w + (i === 0 ? iconW : 0)))
  const ruleW = l.num && lines.length ? 39 * s : 0
  const textX = numW + ruleW
  let inner = ""
  if (l.num) inner += textEl(l.num, 0, h, numFs, numW, { weight: 900, fill: l.ink })
  if (ruleW) inner += `<rect x="${round2(numW + 17 * s)}" y="0" width="${round2(5 * s)}" height="${round2(h)}" rx="${round2(2.5 * s)}" fill="${l.accent}"/>`
  lines.forEach((t, i) => {
    // Due righe: prima in alto, seconda sulla base del numero; una riga: centrata.
    const y = lines.length === 1 ? (h + fs[i] * CAP) / 2 : i === 0 ? fs[0] * CAP + 2 * s : h
    inner += textEl(t, textX + (i === 0 ? iconW : 0), y, fs[i], widths[i], i === 0 ? { fill: l.ink } : { weight: 400, fill: l.ink, opacity: 0.75 })
    if (i === 0 && l.icon) {
      const k = (24 * s) / TYPE_ICON_INK_W
      inner += `<path fill-rule="evenodd" fill="${l.ink}" transform="translate(${round2(textX - 3 * k)},${round2(y - (fs[0] * CAP) / 2 - 12 * k)}) scale(${round2(k)})" d="${l.icon}"/>`
    }
  })
  return { inner, w: textX + textW, h }
}

/** Parola grande centrata con il trattino d'accento sotto. */
function word(text: string, s: number, accent: string): { inner: string; w: number; h: number } {
  const fs = 44 * s
  const w = estimateTextWidth(text, fs, FONT)
  const boxW = Math.max(w, 56 * s)
  return {
    inner: textEl(text, (boxW - w) / 2, fs * CAP, fs, w, { weight: 900 })
      + `<rect x="${round2((boxW - 56 * s) / 2)}" y="${round2(fs * CAP + 11 * s)}" width="${round2(56 * s)}" height="${round2(5 * s)}" rx="${round2(2.5 * s)}" fill="${accent}"/>`,
    w: boxW,
    h: fs * CAP + 16 * s,
  }
}

function fitTop(body: { inner: string; w: number; h: number }, pw: number): Box {
  return wrap(body.inner, body.w, body.h, Math.min(1, (pw * MAX_W_FACTOR - 24) / body.w), 24 * (pw / 500))
}

const upper = (t: string) => t.trim().toLocaleUpperCase()

export function buildGiganteRankSvg(rank: number, label: string, pw: number, accentColor?: string, scale = 1): Box {
  return fitTop(lockup({ num: String(rank), line1: rank <= 10 ? "TOP 10" : "TOP", line2: upper(label), accent: accentInk(accentColor), ink: INK }, (pw / 500) * scale), pw)
}

export function buildGiganteExtraSvg(label: string, pw: number, accentColor?: string, scale = 1): Box {
  const s = (pw / 500) * scale
  const accent = accentInk(accentColor)
  // "7 nomination Oscar" → numero grande; il resto su due righe.
  const counted = /^(\d+)\s+(.+)$/.exec(label.trim())
  if (!counted) return fitTop(word(upper(label), s, accent), pw)
  const words = upper(counted[2]).split(/\s+/)
  const last = words.length > 1 ? words.pop()! : ""
  return fitTop(lockup({ num: counted[1], line1: words.join(" "), line2: last, accent, ink: INK }, s), pw)
}

export interface GiganteGenreInput {
  readonly genreName: string
  readonly genreName2?: string | null
  readonly voteStr: string
  readonly yearStr: string
  readonly pw: number
  readonly accentColor?: string
  readonly parts?: GenreParts
  /** 1 = misura base (dimensione font dei preset / 28.6). */
  readonly scale?: number
  readonly textColor?: string
  readonly textOpacity?: number
}

export function buildGiganteGenreSvg(input: GiganteGenreInput): Box {
  const { genreName, genreName2, voteStr, yearStr, pw } = input
  const opts = normalizeParts(input.parts)
  const genre = opts.showGenre && genreName ? upper(genreName) + (opts.showGenre2 && genreName2 ? ` · ${upper(genreName2)}` : "") : ""
  const num = opts.showRating ? voteStr : ""
  const votes = num && opts.voteCount ? formatVoteCount(opts.voteCount) : ""
  const rawInk = input.textColor ?? INK
  const body = lockup({
    num,
    line1: genre,
    line2: [opts.showYear ? yearStr : "", votes].filter(Boolean).join(" · "),
    accent: accentInk(input.accentColor),
    ink: input.textOpacity === undefined ? rawInk : applyFillOpacity(rawInk, input.textOpacity),
    icon: opts.typeIcon && genre ? TYPE_ICON_PATHS[opts.typeIcon] : undefined,
  }, (pw / 500) * (input.scale ?? 1))
  return wrap(body.inner, body.w, body.h, Math.min(1, (pw * MAX_W_FACTOR - 24) / Math.max(1, body.w)), 8 * (pw / 500), 22 * (pw / 500))
}

/** Dieci tacche accese dalla posizione (#1 tutte); fuori dalla top 10 o extra: trattino. */
function measureMarks(rank: number | null, w: number, y: number, s: number, accent: string): string {
  const h = round2(6 * s)
  if (rank === null || rank < 1 || rank > 10) {
    return `<rect x="${round2(w / 2 - 40 * s)}" y="${round2(y)}" width="${round2(80 * s)}" height="${h}" rx="${round2(h / 2)}" fill="${accent}"/>`
  }
  const gap = 6 * s
  const cell = (w - gap * 9) / 10
  return Array.from({ length: 10 }, (_, i) => `<rect x="${round2(i * (cell + gap))}" y="${round2(y)}" width="${round2(cell)}" height="${h}" rx="${round2(h / 2)}" fill="${i <= 10 - rank ? accent : INK}"${i <= 10 - rank ? "" : ` fill-opacity="0.3"`}/>`).join("")
}

/** Classifica (`rank`) o extra (`rank` null) dello stile `misura`. `fs` = dimensione della riga. */
export function buildMisuraTopSvg(text: string, rank: number | null, pw: number, fs: number, accentColor?: string, font: BadgeFont = "inter", textColor = INK): Box {
  const s = pw / 500
  const textW = estimateTextWidth(text, fs, font)
  const w = Math.max(textW, rank === null ? 80 * s : 300 * s)
  const markY = fs * 0.73 + 12 * s
  const inner = textEl(text, (w - textW) / 2, fs * 0.73, fs, textW, { font, fill: textColor })
    + measureMarks(rank, w, markY, s, accentInk(accentColor))
  return fitTop({ inner, w, h: markY + 6 * s }, pw)
}

/** Genere `misura`: la riga di `shadow` con sotto la barra del voto. */
export function buildMisuraGenreSvg(genreName: string, voteStr: string, yearStr: string, pw: number, fs: number, textColor: string, accentColor?: string, parts?: GenreParts, font: BadgeFont = "inter", genreName2?: string | null): Box {
  const s = pw / 500
  const line = buildGenreTextSvg(genreName, voteStr, yearStr, fs, textColor, "shadow", 0, parts, font, genreName2)
  const dims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, parts, "shadow", font, genreName2)
  const vote = normalizeParts(parts).showRating ? Number(voteStr) : 0
  const barW = vote > 0 ? Math.max(dims.textContentW, 220 * s) : 80 * s
  const barH = round2(5 * s)
  const w = Math.ceil(Math.max(line.w, barW + 16))
  const barY = line.h - 2 * s
  const h = Math.ceil(barY + barH + 8 + 14 * s)
  const x = (w - barW) / 2
  const fill = vote > 0 ? (barW * Math.min(10, vote)) / 10 : barW
  const bar = (width: number, attrs: string) => `<rect x="${round2(x)}" y="${round2(barY)}" width="${round2(width)}" height="${barH}" rx="${round2(barH / 2)}" ${attrs}/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + line.svg.replace("<svg ", `<svg x="${round2((w - line.w) / 2)}" `)
    + (vote > 0 ? bar(barW, `fill="${INK}" fill-opacity="0.25"`) : "")
    + bar(fill, `fill="${accentInk(accentColor)}"`)
    + `</svg>`
  return { svg, w, h }
}
