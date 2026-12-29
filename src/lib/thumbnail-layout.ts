import { escSvg, estimateTextWidth, fontFamilyFor } from "./badge-svg/core"
import type { ThumbnailLayout } from "./badge-styles"
import { formatSeparateValue } from "./ratings"
import { scenePalette } from "./scene-layout"
import { loadSeparateRatingLogo, scoreTone } from "./separate-rating-renderer"
import { renderSVG } from "./svg-badge"

/**
 * Whole-thumbnail layouts (`tlayout=voto|segnalibro|filo|angolo|tacche`): the episode
 * vote and the filler label drawn as one fixed composition in the top-left.
 *
 * Why only there: Nuvio writes episode number, title, plot and date over the
 * lower part of the still and Stremio writes them next to it, while the watched
 * check of both sits top-right. So a layout never draws a number or a title and
 * stays inside the box below.
 *
 * Coordinates live on a 640x360 grid scaled to the canvas in one place.
 */
const GRID_W = 640
const GRID_H = 360
/** Horizontal safe margin: 26px on the 320 reference (`THUMBNAIL_BADGE_SAFE_MARGIN_X`). */
const LEFT = 52
/** The watched check of Nuvio starts right after this x. */
const RIGHT = 536
const GOLD = "#FCD34D"

export interface ThumbnailLayoutVote { readonly source: string; readonly value: number }
export interface ThumbnailLayoutInput {
  readonly layout: Exclude<ThumbnailLayout, "standard">
  /** The still as delivered (already resized and blurred). */
  readonly artwork: Buffer
  readonly width: number
  /** Episode votes, at most two. */
  readonly votes: readonly ThumbnailLayoutVote[]
  readonly filler: { readonly label: string; readonly color: string } | null
}

interface Unit { value: number; text: string; logo: { uri: string; ratio: number; rounded: boolean } | null }
interface Drawn { svg: string; /** First free x on the vote row. */ right: number; /** Lowest drawn y. */ bottom: number; chipY: number }

const f1 = (n: number) => n.toFixed(1)
const measure = (s: string, fs: number, font = "inter") => estimateTextWidth(s, fs, font)

/** Text pinned to its estimated width, so every rasterizer gives the same box. */
function text(x: number, y: number, fs: number, fill: string, s: string, font = "inter", weight = 700): string {
  return `<text x="${f1(x)}" y="${f1(y)}" font-family="${fontFamilyFor(s, font)}" font-weight="${weight}" font-size="${f1(fs)}" fill="${fill}" ` +
    `textLength="${f1(measure(s, fs, font))}" lengthAdjust="spacingAndGlyphs">${escSvg(s)}</text>`
}

function star(cx: number, cy: number, r: number): string {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const q = i % 2 ? r * 0.42 : r
    return `${f1(cx + q * Math.cos(a))},${f1(cy + q * Math.sin(a))}`
  })
  return `<polygon points="${pts.join(" ")}" fill="${GOLD}"/>`
}

/** Mark of a vote inside a `w`x`h` box centred on (cx, cy): brand logo, or the neutral star. */
function mark(u: Unit, cx: number, cy: number, w: number, h: number): string {
  if (!u.logo) return star(cx, cy + h * 0.04, h * 0.58)
  const { w: lw, h: lh } = logoSize(u, w, h)
  const box = `x="${f1(cx - lw / 2)}" y="${f1(cy - lh / 2)}" width="${f1(lw)}" height="${f1(lh)}"`
  const image = `<image ${box} href="${u.logo.uri}"`
  // Same rounded crop as the standard Series Graph badge.
  return u.logo.rounded ? `<clipPath id="tlr"><rect ${box} rx="${f1(lh / 4)}"/></clipPath>${image} clip-path="url(#tlr)"/>` : `${image}/>`
}
function logoSize(u: Unit, w: number, h: number): { w: number; h: number } {
  if (!u.logo) return { w: h * 1.16, h }
  const lh = Math.min(h, w / u.logo.ratio)
  return { w: lh * u.logo.ratio, h: lh }
}

/**
 * One vote shows the neutral star, two show their brands. Series Graph always
 * shows its icon (attribution is mandatory), and draws nothing without it.
 */
async function voteUnits(votes: readonly ThumbnailLayoutVote[]): Promise<Unit[]> {
  const usable = votes.filter((v) => Number.isFinite(v.value) && v.value > 0).slice(0, 2)
  const units = await Promise.all(usable.map(async (v): Promise<Unit | null> => {
    const branded = usable.length > 1 || v.source === "seriesgraph"
    const logo = branded ? await loadSeparateRatingLogo(v.source, 96, v.value) : null
    if (v.source === "seriesgraph" && !logo) return null
    return {
      value: v.value,
      text: formatSeparateValue("imdb", v.value).replace(/^10\.0$/, "10"),
      logo: logo ? { uri: `data:image/png;base64,${logo.png.toString("base64")}`, ratio: logo.w / logo.h, rounded: v.source === "seriesgraph" } : null,
    }
  }))
  return units.filter((u): u is Unit => u !== null)
}

const SHADE = `<defs><linearGradient id="tls" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".78"/><stop offset=".5" stop-color="#000" stop-opacity=".35"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient></defs>`
const shade = (h: number) => `${SHADE}<rect width="${GRID_W}" height="${h}" fill="url(#tls)"/>`

/** Big condensed score, its mark on the upper right like an exponent. */
function drawVoto(units: readonly Unit[]): Drawn {
  const fs = 98
  let x = LEFT
  let svg = shade(180)
  for (const u of units) {
    const w = measure(u.text, fs, "barlow-condensed")
    const m = logoSize(u, 46, u.logo ? 24 : 32)
    svg += text(x - 3, 92, fs, "#fff", u.text, "barlow-condensed", 900) + mark(u, x + w + 8 + m.w / 2, 37, 46, u.logo ? 24 : 32)
    x += w + 8 + m.w + 26
  }
  return { svg, right: x - 6, bottom: 94, chipY: 24 }
}

/** Ribbons in the still's own dark tone, hanging from the top edge. */
function drawSegnalibro(units: readonly Unit[], dark: string): Drawn {
  const w = 82
  let x = LEFT
  let svg = ""
  for (const u of units) {
    const tw = measure(u.text, 34)
    svg += `<path d="M${x} 0H${x + w}V96L${x + w / 2} 80L${x} 96Z" fill="${dark}" fill-opacity=".94"/>` +
      mark(u, x + w / 2, 24, 52, 24) + text(x + (w - tw) / 2, 69, 34, "#fff", u.text)
    x += w + 10
  }
  return { svg, right: x + 6, bottom: 96, chipY: 18 }
}

/** Score row; the thin line that closes it is added after the filler label. */
function drawFilo(units: readonly Unit[]): Drawn {
  const fs = 38
  let x = LEFT
  let svg = shade(170)
  units.forEach((u, i) => {
    if (i > 0) x += 22
    const m = logoSize(u, 60, 30)
    svg += mark(u, x + m.w / 2, 48, 60, 30)
    x += m.w + 9
    svg += text(x, 62, fs, "#fff", u.text)
    x += measure(u.text, fs)
  })
  return { svg, right: x + 18, bottom: 64, chipY: 32 }
}

/** Quarter disc in the still's tone with a fine outer ring. */
function drawAngolo(units: readonly Unit[], dark: string, light: string): Drawn {
  const two = units.length > 1
  const r = two ? 170 : 148
  const disc = `<circle cx="0" cy="0" r="${r}" fill="${dark}" fill-opacity=".95"/><circle cx="0" cy="0" r="${r + 8}" fill="none" stroke="${light}" stroke-width="2.5" stroke-opacity=".8"/>`
  const svg = two
    ? units.map((u, i) => mark(u, LEFT + 20, 33 + i * 35, 40, 20) + text(LEFT + 47, 43 + i * 35, 27, "#fff", u.text)).join("")
    : text(LEFT - 2, 60, 43, "#fff", units[0]!.text, "inter", 900) + mark(units[0]!, LEFT + 15, 88, 34, 24)
  return { svg: disc + svg, right: r + 24, bottom: r + 8, chipY: 22 }
}

/** Ten bars filled up to the score, in its green/yellow/red; a second vote gets its own row. */
function drawTacche(units: readonly Unit[]): Drawn {
  const fs = 42
  const [barW, step, barH, rowH] = [13, 19, 33, 46]
  // A lone neutral vote needs no mark: the bars already say it is a score.
  const marks = units.map((u) => (u.logo ? logoSize(u, 56, 26) : { w: 0, h: 0 }))
  const markW = Math.max(...marks.map((m) => m.w))
  const textX = LEFT + (markW > 0 ? markW + 12 : 0)
  const barX = textX + Math.max(...units.map((u) => measure(u.text, fs))) + 16
  let svg = shade(170)
  units.forEach((u, i) => {
    const top = 32 + i * rowH
    if (u.logo) svg += mark(u, LEFT + markW / 2, top + barH / 2, 56, 26)
    svg += text(textX, top + barH / 2 + fs * 0.36, fs, "#fff", u.text)
    for (let b = 0; b < 10; b++) {
      const x = barX + b * step
      const fill = Math.min(1, Math.max(0, u.value - b))
      svg += `<rect x="${f1(x)}" y="${top}" width="${barW}" height="${barH}" rx="3" fill="#fff" fill-opacity=".28"/>`
      if (fill > 0) svg += `<clipPath id="b${i}${b}"><rect x="${f1(x)}" y="${f1(top + barH * (1 - fill))}" width="${barW}" height="${f1(barH * fill)}"/></clipPath><rect x="${f1(x)}" y="${top}" width="${barW}" height="${barH}" rx="3" fill="${scoreTone(u.value)}" clip-path="url(#b${i}${b})"/>`
    }
  })
  return { svg, right: barX + 9 * step + barW + 20, bottom: 32 + (units.length - 1) * rowH + barH, chipY: 32 }
}

const CHIP_H = 34
/** Filler label: beside the votes, or on its own row when a long one would get unreadable. */
function chip(filler: NonNullable<ThumbnailLayoutInput["filler"]>, d: Drawn): { svg: string; right: number; beside: boolean } {
  const label = filler.label.toUpperCase()
  const full = measure(label, 21) + 26
  const beside = d.right + full * 0.72 <= RIGHT
  const x = beside ? d.right : LEFT
  const y = beside ? d.chipY : d.bottom + 10
  const w = Math.min(full, RIGHT - x)
  const fs = Math.min(21, (21 * (w - 26)) / (full - 26))
  return {
    svg: `<rect x="${f1(x)}" y="${y}" width="${f1(w)}" height="${CHIP_H}" rx="10" fill="${filler.color}"/>` +
      text(x + 13, y + CHIP_H / 2 + fs * 0.36, fs, "rgba(0,0,0,0.88)", label),
    right: x + w,
    beside,
  }
}

/** Transparent overlay of a layout, or null when the episode has neither a vote nor a label. */
export async function renderThumbnailLayout(input: ThumbnailLayoutInput): Promise<{ png: Buffer; votes: number } | null> {
  const units = await voteUnits(input.votes)
  if (units.length === 0 && !input.filler) return null
  let d: Drawn = { svg: "", right: LEFT, bottom: 0, chipY: 24 }
  if (units.length > 0) {
    if (input.layout === "voto") d = drawVoto(units)
    else if (input.layout === "filo") d = drawFilo(units)
    else if (input.layout === "tacche") d = drawTacche(units)
    else {
      const { dark, light } = await scenePalette(input.artwork)
      d = input.layout === "segnalibro" ? drawSegnalibro(units, dark) : drawAngolo(units, dark, light)
    }
  }
  const label = input.filler ? chip(input.filler, d) : null
  let body = d.svg + (label?.svg ?? "")
  if (input.layout === "filo" && units.length > 0) {
    const from = label?.beside ? label.right + 18 : d.right
    if (from < 460) body += `<path d="M${f1(from)} 49H500" stroke="#fff" stroke-width="2.5" stroke-opacity=".85"/>`
  }
  const height = Math.round((input.width * GRID_H) / GRID_W)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${input.width}" height="${height}" viewBox="0 0 ${GRID_W} ${GRID_H}">${body}</svg>`
  return { png: await renderSVG(svg, input.width), votes: units.length }
}
