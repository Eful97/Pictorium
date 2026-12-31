import sharp, { type OverlayOptions, type Raw, type Sharp } from "sharp"
import type { BadgeGeometryBox, BadgeGeometryFamily } from "./badge-layout"
import { escSvg, estimateTextWidth, fontFamilyFor } from "./badge-svg/core"
import type { FreshMetaRow } from "./fresh-layout"
import { qualityMarkAspect, qualityMarkIconPath, qualityMarkLabel, qualityMarkMode } from "./quality-badge-pack"
import { loadQualityAssetDataUri, loadQualityIconSvg } from "./quality-badges"
import { loadSeparateRatingLogoForPlate } from "./separate-rating-renderer"
import { cacheGet, cacheSet } from "./cache"
import { createPromiseLru } from "./promise-lru"
import { renderSVG, renderSVGPixels } from "./svg-badge"
import type { PreStyle } from "./pre-effects"
import { PARCEL_PAPER, PARCEL_TAG, PARCEL_TWINE, SWEETS_BAG, SWEETS_TAG, type TagPlace } from "./seasonal-scene-art"
import type { SeasonalTheme } from "./seasonal-theme"
import type { SceneLayout } from "./types"

/**
 * Whole-poster "scene" layouts (`layout=player|museo|trittico|arco|manifesto|
 * pellicola|francobollo|strappo|vinile|albo`): fixed compositions that work with and
 * without a chart rank. `museo` draws the newspaper front page: it kept the id of
 * the 2.0.7 museum layout it replaced, so saved settings and installed URLs move over.
 * They replace the standard chrome entirely, so badge styles, positions and
 * the bottom blur do not apply; content toggles do.
 *
 * The seasonal themes (`halloween`, `christmas`) are two more scenes, painted in
 * place of whatever layout is set. They are never a layout choice.
 *
 * Coordinates live on a design grid (760x1140 portrait, 1168x657 landscape)
 * scaled to the canvas in one place.
 */
export interface SceneInput {
  readonly layout: SceneLayout | SeasonalTheme
  readonly artwork: Buffer
  readonly width: number
  readonly height: number
  readonly landscape: boolean
  readonly titleLogo: Buffer | null
  /** Immutable source of the title logo: lets the trimmed bitmap be reused across renders. */
  readonly titleLogoSrc?: string | null
  readonly network: { readonly png: Buffer } | null
  readonly rank: { readonly value: number; readonly label: string; readonly trend?: "up" | "down" | null } | null
  /** Extra badge text (award, new, coming soon): only without a rank. */
  readonly tag: string | null
  readonly rows: readonly FreshMetaRow[]
  /** First score as 0..1 of its own scale (Player bar). */
  readonly scoreShare: number | null
  /** Quality marks, already filtered by their toggles: boxed texts around every format id. */
  readonly logos?: { readonly tier: string | null; readonly formats: readonly string[]; readonly age: string | null }
  /** Manual accent; otherwise the dominant hue of the artwork. */
  readonly accent?: string | null
  /** Title not out yet: the tag takes the red pre-digital style and stays in colour when `gray` drains the scene. */
  readonly pre?: { readonly style: PreStyle; readonly gray: boolean } | null
}

const INK = "#15120e"
const GOLD = "#FCD34D"
const MAX_RATINGS = 5

interface Palette { deep: string; dark: string; mid: string; rich: string; light: string; pale: string }
interface TextOpts { w?: number; ls?: number; a?: "start" | "middle" | "end"; max?: number; op?: number }
interface Rating { text: string; icon: { uri: string; w: number; h: number } | null; star: boolean; source?: string; value?: number; votes?: string }
/** Decoded pixels: intermediates never go through an encode/decode round trip. */
export interface RawImage { readonly data: Buffer; readonly info: Raw }

// ---------------------------------------------------------------- colour

function toHsl(r: number, g: number, b: number): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255]
  const max = Math.max(R, G, B)
  const min = Math.min(R, G, B)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l]
  const h = max === R ? ((G - B) / d + 6) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l]
}

function fromHsl(h: number, s: number, l: number): string {
  const ch = (n: number) => {
    const k = (n + h / 30) % 12
    const v = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(v * 255).toString(16).padStart(2, "0")
  }
  return `#${ch(0)}${ch(8)}${ch(4)}`
}

function paletteOf(h: number, s: number): Palette {
  return {
    deep: fromHsl(h, s * 0.8, 0.07),
    dark: fromHsl(h, s * 0.8, 0.13),
    mid: fromHsl(h, s, 0.24),
    rich: fromHsl(h, s, 0.34),
    light: fromHsl(h, Math.min(0.8, s + 0.15), 0.74),
    pale: fromHsl(h, s, 0.9),
  }
}

/** Most present hue, weighted by chroma (a grey poster stays grey). */
export async function scenePalette(artwork: Buffer, accent?: string | null): Promise<Palette> {
  if (accent && /^#[0-9a-f]{6}$/i.test(accent)) {
    const n = parseInt(accent.slice(1), 16)
    const [h, s] = toHsl(n >> 16, (n >> 8) & 255, n & 255)
    return paletteOf(h, Math.min(0.65, s))
  }
  const { data, info } = await sharp(artwork).resize(60, 60, { fit: "fill" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true })
  const weight = new Array<number>(24).fill(0)
  const sat = new Array<number>(24).fill(0)
  let chroma = 0
  for (let i = 0; i + 2 < data.length; i += info.channels) {
    const [h, s, l] = toHsl(data[i], data[i + 1], data[i + 2])
    const w = s * (1 - Math.abs(2 * l - 1))
    const bin = Math.min(23, Math.floor(h / 15))
    weight[bin] += w
    sat[bin] += w * s
    chroma += w
  }
  const best = weight.indexOf(Math.max(...weight))
  if (weight[best] === 0) return paletteOf(0, 0)
  const presence = Math.min(1, chroma / (data.length / info.channels) / 0.06)
  return paletteOf(best * 15 + 7, Math.min(0.65, sat[best] / weight[best]) * presence)
}

// ------------------------------------------------------------------ text

// The shared estimator runs short on "%": without the slack a score leaves its column.
const width = (s: string, fs: number, ls = 0) => estimateTextWidth(s, fs, "oswald") + (s.includes("%") ? fs * 0.46 : 0) + ls * Math.max(0, [...s].length - 1)

/** Font size that keeps `s` inside `max` (tracking shrinks along). */
function fitSize(s: string, fs: number, ls: number, max: number | undefined): number {
  const w = width(s, fs, ls)
  return max && w > max ? (fs * max) / w : fs
}

function text(x: number, y: number, fs: number, fill: string, s: string, o: TextOpts = {}): string {
  if (!s) return ""
  const size = fitSize(s, fs, o.ls ?? 0, o.max)
  const ls = ((o.ls ?? 0) * size) / fs
  // Tracking is appended after the last glyph too: shift it out of the anchor.
  const dx = o.a === "end" ? ls : o.a === "middle" ? ls / 2 : 0
  return `<text x="${(x + dx).toFixed(1)}" y="${y.toFixed(1)}" font-family="${fontFamilyFor(s, "oswald")}" font-weight="${o.w ?? 600}" font-size="${size.toFixed(1)}"` +
    ` letter-spacing="${ls.toFixed(2)}" text-anchor="${o.a ?? "start"}" fill="${fill}"${o.op === undefined ? "" : ` fill-opacity="${o.op}"`}>${escSvg(s)}</text>`
}

function star(cx: number, cy: number, r: number, fill: string): string {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const q = i % 2 ? r * 0.42 : r
    return `${(cx + q * Math.cos(a)).toFixed(1)},${(cy + q * Math.sin(a)).toFixed(1)}`
  })
  return `<polygon points="${pts.join(" ")}" fill="${fill}"/>`
}

const vShade = (id: string, color: string, from: number, to: number) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity="${from}"/><stop offset="1" stop-color="${color}" stop-opacity="${to}"/></linearGradient>`

/** Ratings as icon/star + score units; returns the markup and its width. */
function ratingUnits(ratings: readonly Rating[], x: number, y: number, fs: number, fill: string, starFill: string): { svg: string; w: number } {
  let cx = x
  let svg = ""
  ratings.forEach((r, i) => {
    if (i > 0) cx += fs * 0.55
    if (r.star) {
      svg += star(cx + fs * 0.4, y - fs * 0.38, fs * 0.42, starFill)
      cx += fs * 0.98
    } else if (r.icon) {
      const h = fs * 0.84
      const w = (r.icon.w / r.icon.h) * h
      svg += `<image x="${cx.toFixed(1)}" y="${(y - fs * 0.8).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" href="${r.icon.uri}"/>`
      cx += w + fs * 0.22
    }
    svg += text(cx, y, fs, fill, r.text)
    cx += width(r.text, fs)
    if (r.votes) {
      cx += fs * 0.22
      svg += text(cx, y, fs * 0.66, fill, r.votes, { op: 0.65 })
      cx += width(r.votes, fs * 0.66)
    }
  })
  return { svg, w: cx - x }
}

/** Ratings inside `max`: one line, or two when four or more would get too small. */
function ratingBlock(s: Stage, ratings: readonly Rating[], max: number, fs: number, fill: string, starFill: string) {
  const line = (r: readonly Rating[]) => ratingUnits(r, 0, 0, fs, fill, starFill)
  const half = Math.ceil(ratings.length / 2)
  const lines = ratings.length > 3 && line(ratings).w > max * 1.25 ? [line(ratings.slice(0, half)), line(ratings.slice(half))] : [line(ratings)]
  const k = Math.min(1, max / Math.max(1, ...lines.map((l) => l.w)))
  return {
    lines: lines.length,
    draw: (x: number, y: number, a: "start" | "end" = "start") => {
      const w = Math.max(...lines.map((l) => l.w)) * k
      if (w > 0) s.part("separate", a === "end" ? x - w : x, y - fs * 0.85, w, fs * (1.2 * lines.length - 0.1))
      return lines.map((l, i) => `<g transform="translate(${a === "end" ? x - l.w * k : x} ${y + i * fs * 1.2}) scale(${k})">${l.svg}</g>`).join("")
    },
  }
}

/** True when genre, year and scores need two lines to stay readable inside `max`. */
function metaWraps(d: SceneData, fs: number, max: number): boolean {
  const words = [d.genre, d.year].filter(Boolean).reduce((w, t) => w + width(t, fs, fs * 0.05) + fs * 0.6, 0)
  return words > 0 && d.ratings.length > 0 && words + ratingUnits(d.ratings, 0, 0, fs, "", "").w > max * 1.25
}

/** `GENRE  YEAR  ★ 8.2` on one line, shrunk as a unit to `max`; the scores go on a line of their own when it would get too small. */
function metaLine(s: Stage, d: SceneData, x: number, y: number, fs: number, c1: string, c2: string, max: number, align: "start" | "middle" | "end" = "start", starFill = GOLD): string {
  if (metaWraps(d, fs, max)) {
    return metaLine(s, { ...d, ratings: [] }, x, y - fs * 1.25, fs, c1, c2, max, align, starFill) + metaLine(s, { ...d, genre: "", year: "" }, x, y, fs, c1, c2, max, align, starFill)
  }
  const build = (size: number, x0: number) => {
    let cx = x0
    let svg = ""
    const gap = size * 0.6
    const put = (s: string, fill: string, w: number) => {
      if (!s) return
      if (cx > x0) cx += gap
      svg += text(cx, y, size, fill, s, { w, ls: size * 0.05 })
      cx += width(s, size, size * 0.05)
    }
    put(d.genre, c1, 600)
    put(d.year, c2, 400)
    const words = cx - x0
    if (d.ratings.length > 0) {
      if (cx > x0) cx += gap
      const u = ratingUnits(d.ratings, cx, y, size, c1, starFill)
      svg += u.svg
      cx += u.w
    }
    return { svg, w: cx - x0, words }
  }
  const natural = build(fs, 0).w
  const size = natural > max ? (fs * max) / natural : fs
  const left = align === "start" ? x : x - Math.min(natural, max) / (align === "middle" ? 2 : 1)
  const line = build(size, left)
  if (line.words > 0) s.part("genre", left, y - size * 0.85, line.words, size)
  if (d.ratings.length > 0) {
    const from = line.words > 0 ? line.words + size * 0.6 : 0
    s.part(s.ratingFamily, left + from, y - size * 0.85, line.w - from, size)
  }
  return line.svg
}

interface MarkArt { uri: string; ratio: number }
const markMemo = new Map<string, Promise<MarkArt | null>>()

/** White glyph of a quality format trimmed to its ink (finished artwork stays as it is). */
function markArt(id: string): Promise<MarkArt | null> {
  const memo = markMemo.get(id)
  if (memo) return memo
  const art = (async (): Promise<MarkArt | null> => {
    const icon = qualityMarkIconPath(id)
    if (!icon) return null
    if (qualityMarkMode(id) === "opaque") {
      const uri = await loadQualityAssetDataUri(icon)
      return uri ? { uri, ratio: qualityMarkAspect(id) ?? 2 } : null
    }
    const svg = await loadQualityIconSvg(icon)
    if (!svg) return null
    const { data, info } = await sharp(await renderSVG(svg.replace(/currentColor/g, "#fff"), 480)).trim().png().toBuffer({ resolveWithObject: true })
    return { uri: `data:image/png;base64,${data.toString("base64")}`, ratio: info.width / info.height }
  })().catch(() => null)
  markMemo.set(id, art)
  return art
}

interface Box { x: number; y: number; w: number; h: number; rx: number }

const markCount = ({ logos }: SceneInput) => (logos ? logos.formats.length + (logos.tier ? 1 : 0) + (logos.age ? 1 : 0) : 0)

interface MarkItem { w: number; draw: (x: number, y: number) => string }

/** Every quality mark as something `h` tall: boxed text, or the logo no wider than `cap`. */
async function markItems(input: SceneInput, h: number, cap: number): Promise<MarkItem[]> {
  const { tier = null, formats = [], age = null } = input.logos ?? {}
  const arts = await Promise.all(formats.map(markArt))
  const boxed = (s: string): MarkItem => {
    const fs = h * 0.58
    const w = Math.max(h * 1.24, width(s, fs, 1) + h * 0.5)
    return { w, draw: (x, y) => `<rect x="${x + 1.5}" y="${y + 1.5}" width="${w - 3}" height="${h - 3}" rx="${h * 0.2}" fill="none" stroke="#fff" stroke-width="3"/>${text(x + w / 2, y + h / 2 + fs * 0.41, fs, "#fff", s, { a: "middle", w: 700, ls: 1 })}` }
  }
  return [
    ...(tier ? [boxed(tier)] : []),
    ...formats.map((id, i): MarkItem => {
      const art = arts[i]
      if (!art) return boxed(qualityMarkLabel(id).toUpperCase())
      // `HDR` è solo lettering: a tutta altezza sovrasta i marchi incorniciati.
      const w = Math.min(cap, h * art.ratio) * (id === "hdr" ? 0.7 : 1)
      const ih = w / art.ratio
      return { w, draw: (x, y) => `<image x="${x}" y="${y + (h - ih) / 2}" width="${w}" height="${ih}" href="${art.uri}"/>` }
    }),
    ...(age ? [boxed(age)] : []),
  ]
}

/** Quality logos on one line, shrunk to `max`; with `wrap`, on two when one would get too small. */
async function logoLine(s: Stage, x0: number, y: number, max: number, align: "start" | "middle" = "middle", wrap = false): Promise<string> {
  const { input } = s
  const items = await markItems(input, 40, 92)
  if (wrap && items.reduce((w, i) => w + i.w + 20, 0) > max * 1.25) {
    const half = Math.ceil(items.length / 2)
    return markLine(s, items.slice(0, half), x0, y - 26, max, align) + markLine(s, items.slice(half), x0, y + 26, max, align)
  }
  return markLine(s, items, x0, y, max, align)
}

function markLine(s: Stage, items: readonly MarkItem[], x0: number, y: number, max: number, align: "start" | "middle"): string {
  const gap = 20
  const total = items.reduce((w, i) => w + i.w, gap * (items.length - 1))
  const k = Math.min(1, max / Math.max(1, total))
  if (items.length > 0) s.part("quality", align === "start" ? x0 : x0 - (total * k) / 2, y - 20 * k, total * k, 40 * k)
  let x = 0
  const svg = items.map((i) => { const part = i.draw(x, -20); x += i.w + gap; return part }).join("")
  return `<g transform="translate(${align === "start" ? x0 : x0 - (total * k) / 2} ${y}) scale(${k})">${svg}</g>`
}

/** Quality logos in the top right corner of `box`: one line, wrapping inside `max`. `drop` leaves room for a tag above. */
async function logoRow(s: Stage, box: Box, max: number, drop = 0): Promise<string> {
  const { input } = s
  const count = markCount(input)
  if (count === 0) return ""
  let [h, cap, gap] = count <= 3 ? [46, 104, 20] : [38, 88, 18]
  let items = await markItems(input, h, cap)
  // Di poco troppo larga: si stringe su una riga, mai un marchio a capo da solo.
  const fit = max / (items.reduce((w, i) => w + i.w, 0) + gap * (items.length - 1))
  if (fit < 1 && fit >= 0.78) {
    ;[h, cap, gap] = [h * fit * 0.99, cap * fit * 0.99, gap * fit * 0.99]
    items = await markItems(input, h, cap)
  }
  const lines: { w: number; items: MarkItem[] }[] = []
  for (const item of items) {
    const line = lines.at(-1)
    if (line && line.w + gap + item.w <= max) {
      line.w += gap + item.w
      line.items.push(item)
    } else lines.push({ w: item.w, items: [item] })
  }
  const inset = 22
  const step = h + 14
  const [sw, sh] = [Math.max(...lines.map((l) => l.w)) + inset, lines.length * step + inset + drop]
  const right = box.x + box.w - inset
  s.part("quality", right - (sw - inset), box.y + inset + drop, sw - inset, lines.length * step - 14)
  let svg = `<defs><filter id="lb" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="30"/></filter><clipPath id="lc"><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${box.rx}"/></clipPath></defs>` +
    `<g clip-path="url(#lc)"><rect x="${box.x + box.w - sw - 10}" y="${box.y - 40}" width="${sw + 60}" height="${sh + 40}" fill="#000" fill-opacity="0.72" filter="url(#lb)"/></g>`
  lines.forEach((line, i) => {
    let x = right - line.w
    for (const item of line.items) {
      svg += item.draw(x, box.y + inset + drop + i * step)
      x += item.w + gap
    }
  })
  return svg
}

/** Small caption of the rank ("TODAY") with the optional trend arrow. */
function rankLabel(s: Stage, d: SceneData, x: number, y: number, fs: number, fill: string, a: "start" | "middle" | "end", max: number): string {
  if (!d.rank) return ""
  const size = fitSize(d.rank.label, fs, 3, max)
  s.ink("rank", d.rank.label, x, y, fs, { a, ls: 3, max })
  const svg = text(x, y, fs, fill, d.rank.label, { a, ls: 3, max })
  if (!d.rank.trend) return svg
  const w = width(d.rank.label, size, 3)
  const cx = (a === "start" ? x + w : a === "middle" ? x + w / 2 : x - w - size) + size * 0.55
  const [t, b] = [y - size * 0.72, y - size * 0.08]
  const up = d.rank.trend === "up"
  const pts = up ? `${cx - size * 0.32},${b} ${cx + size * 0.32},${b} ${cx},${t}` : `${cx - size * 0.32},${t} ${cx + size * 0.32},${t} ${cx},${b}`
  return `${svg}<polygon points="${pts}" fill="${up ? "#22c55e" : "#ef4444"}"/>`
}

// ----------------------------------------------------------------- stage

interface SceneData {
  genre: string
  year: string
  ratings: Rating[]
  rank: { n: string; label: string; trend: "up" | "down" | null } | null
  tag: string
}

/** Runs a pipeline down to raw pixels. */
async function pixels(img: Sharp): Promise<RawImage> {
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true })
  return { data, info: { width: info.width, height: info.height, channels: info.channels } }
}
const fromRaw = (img: RawImage) => sharp(img.data, { raw: img.info })

/** Grey pixels kept on three channels: raw greyscale output has one, and colour composited over it is lost. */
async function greyRgb(img: RawImage): Promise<RawImage> {
  const grey = await fromRaw(img).greyscale().toColourspace("b-w").extractChannel(0).raw().toBuffer()
  const data = Buffer.allocUnsafe(grey.length * 3)
  for (let i = 0; i < grey.length; i++) data.fill(grey[i], i * 3, i * 3 + 3)
  return { data, info: { width: img.info.width, height: img.info.height, channels: 3 } }
}

// Right edge of the big Manifesto number, in design units. It depends on the
// characters only, and the possible numbers are few (ranks, scores, years).
const inkRightMemo = createPromiseLru<number>(1024)

// Wide blurred shadows are the slowest part of a scene and never depend on the
// title. Few entries on purpose: each one is a full canvas of raw pixels.
const fixedLayerMemo = createPromiseLru<OverlayOptions>(12)

class Stage {
  private readonly layers: Promise<OverlayOptions>[] = []
  readonly k: number
  /** Painted last, over the finished (maybe grey) scene. */
  preTag = ""
  /** Where each part was drawn, in design units: the editor's touch boxes. */
  readonly parts: Partial<Record<BadgeGeometryFamily, BadgeGeometryBox>> = {}
  constructor(readonly input: SceneInput, readonly DW: number, readonly DH: number) {
    this.k = input.width / DW
  }

  /** Grows the box of `family` around one more thing drawn for it. */
  part(family: BadgeGeometryFamily, x: number, y: number, w: number, h: number): void {
    const old = this.parts[family]
    const [left, top] = [Math.min(x, old?.left ?? x), Math.min(y, old?.top ?? y)]
    this.parts[family] = { left, top, w: Math.max(x + w, old ? old.left + old.w : 0) - left, h: Math.max(y + h, old ? old.top + old.h : 0) - top }
  }

  /** `part` for a string placed like `text`. */
  ink(family: BadgeGeometryFamily, str: string, x: number, y: number, fs: number, o: TextOpts = {}): void {
    if (!str) return
    const size = fitSize(str, fs, o.ls ?? 0, o.max)
    const w = width(str, size, ((o.ls ?? 0) * size) / fs)
    this.part(family, o.a === "end" ? x - w : o.a === "middle" ? x - w / 2 : x, y - size * 0.85, w, size)
  }

  get ratingFamily(): "separate" | "genre" {
    return this.input.rows.some((r) => r.kind === "separate") ? "separate" : "genre"
  }

  /** The family of the one huge number: rank, else score, else year. A score set apart from the genre line gets its own box. */
  bigFamily(d: SceneData): BadgeGeometryFamily {
    return d.rank ? "rank" : d.ratings.length > 0 ? "separate" : "genre"
  }

  px(n: number): number {
    return Math.max(1, Math.round(n * this.k))
  }

  /** Layers paint in call order but are prepared in parallel: nothing here needs an `await` in between. */
  private push(layer: Promise<OverlayOptions>): void {
    // A scene can fail before `flatten` reads this promise: never an unhandled rejection.
    layer.catch(() => {})
    this.layers.push(layer)
  }

  image(img: Sharp | Promise<Sharp>, left: number, top: number): void {
    this.push(Promise.resolve(img).then(pixels).then(({ data, info }) => ({ input: data, raw: info, left, top })))
  }

  /** Right edge of the painted ink: estimated text widths are too loose to put something beside a huge number. */
  inkRight(key: string, body: string, height: number): Promise<number> {
    return inkRightMemo(key, async () => {
      const { data, width } = await renderSVGPixels(`<svg xmlns="http://www.w3.org/2000/svg" width="${this.DW}" height="${height}" viewBox="0 0 ${this.DW} ${height}">${body}</svg>`, this.DW)
      let right = 0
      for (let i = 3; i < data.length; i += 4) if (data[i] > 10) right = Math.max(right, ((i >> 2) % width) + 1)
      return right
    })
  }

  svg(body: string): void {
    this.push(this.raster(body))
  }

  /** Like `svg`, kept for the next posters: only for a body that is the same for every title. */
  fixedSvg(body: string): void {
    this.push(fixedLayerMemo(`${this.input.width}x${this.input.height}|${body}`, () => this.raster(body)))
  }

  private raster(body: string): Promise<OverlayOptions> {
    const { width: w, height: h } = this.input
    return renderSVGPixels(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${this.DW} ${this.DH}" preserveAspectRatio="none">${body}</svg>`, w)
      .then((r) => ({ input: r.data, raw: { width: r.width, height: r.height, channels: 4 }, premultiplied: true, left: 0, top: 0 }))
  }

  /** Artwork cropped to a box, optionally clipped by a shape drawn in box units. */
  art(x: number, y: number, w: number, h: number, position: "top" | "centre" | "subject", clip?: string): void {
    const [pw, ph] = [this.px(w), this.px(h)]
    const crop = async (): Promise<Sharp> => {
      const img = position === "subject" ? await this.subjectCrop(pw, ph) : sharp(this.input.artwork).resize(pw, ph, { fit: "cover", position })
      if (!clip) return img
      const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${clip}</svg>`)
      return img.ensureAlpha().composite([{ input: mask, blend: "dest-in" }])
    }
    this.image(crop(), Math.round(x * this.k), Math.round(y * this.k))
  }

  /**
   * Halfway between the centred crop and libvips' attention crop: attention
   * alone can follow a bright wall and cut the actor out, centre alone cuts
   * off-centre subjects.
   */
  private async subjectCrop(pw: number, ph: number): Promise<Sharp> {
    const scale = Math.max(pw / this.input.width, ph / this.input.height)
    const [fw, fh] = [Math.max(pw, Math.round(this.input.width * scale)), Math.max(ph, Math.round(this.input.height * scale))]
    const full = await pixels(sharp(this.input.artwork).resize(fw, fh, { fit: "fill" }))
    const { info } = await fromRaw(full).resize(pw, ph, { fit: "cover", position: sharp.strategy.attention }).raw().toBuffer({ resolveWithObject: true })
    const mid = (max: number, offset: number | undefined) => Math.max(0, Math.min(max, Math.round((max / 2 + Math.abs(offset ?? max / 2)) / 2)))
    return fromRaw(full).extract({ left: mid(fw - pw, info.cropOffsetLeft), top: mid(fh - ph, info.cropOffsetTop), width: pw, height: ph })
  }

  /** Contain-fit inside a box, aligned `ax`/`ay` (0 start, 0.5 centre, 1 end). Resolves to the used box top. */
  fit(png: Buffer | null, x: number, y: number, w: number, h: number, ax: number, ay: number, family?: BadgeGeometryFamily): Promise<number> {
    if (!png) return Promise.resolve(y + h)
    const layer = pixels(sharp(png).resize(this.px(w), this.px(h), { fit: "inside" })).then(({ data, info }) => ({
      input: data,
      raw: info,
      left: Math.round(x * this.k + (this.px(w) - info.width) * ax),
      top: Math.round(y * this.k + (this.px(h) - info.height) * ay),
    }))
    this.push(layer)
    // The painted size, not the slot: known once the bitmap is resized, before `flatten` returns.
    if (family) layer.then((l) => this.part(family, l.left / this.k, l.top / this.k, l.raw.width / this.k, l.raw.height / this.k), () => {})
    const usedTop = layer.then((l) => l.top / this.k)
    // Most callers ignore it; the failure still surfaces from `flatten`.
    usedTop.catch(() => {})
    return usedTop
  }

  async flatten(): Promise<RawImage> {
    const { width, height } = this.input
    return pixels(sharp({ create: { width, height, channels: 3, background: "#000" } }).composite(await Promise.all(this.layers)).removeAlpha())
  }
}

const LOGO_CACHE_TTL = 24 * 60 * 60 * 1000

const ramp = (v: number, from: number, to: number) => Math.min(1, Math.max(0, (v - from) / (to - from)))

/**
 * Light ink of a logo turned dark for paper, in two passes: neutral shapes that
 * touch the transparent ground, then light coloured ones (gold, yellow, pale
 * blue) when that ground runs along most of their edges, taken together so one
 * word never mixes two inks. White letters inside a box and colours held by a
 * dark outline already read as they are, and so does a light plate (disc, box,
 * rim) that carries its own lettering.
 */
function inkForPaper(data: Buffer, w: number, h: number): void {
  inkShapes(data, w, h, false, (lum, chroma) => ramp(lum, 120, 160) * ramp(-chroma, -95, -55))
  inkShapes(data, w, h, true, (lum, chroma) => (chroma < 20 ? 0 : ramp(lum, 105, 130)))
}

/** Pixels within `radius` of transparency, where the ink found is an outline or a shadow. */
function nearGround(data: Buffer, w: number, h: number, radius: number): Uint8Array {
  const across = new Uint8Array(w * h)
  const near = new Uint8Array(w * h)
  // Two passes per axis: spread each marked pixel forwards, then backwards.
  const spread = (out: Uint8Array, marked: (p: number) => boolean, lines: number, length: number, at: (line: number, i: number) => number) => {
    for (let line = 0; line < lines; line++) {
      for (let i = 0, last = -Infinity; i < length; i++) {
        const p = at(line, i)
        if (marked(p)) last = i
        if (i - last <= radius) out[p] = 1
      }
      for (let i = length - 1, last = Infinity; i >= 0; i--) {
        const p = at(line, i)
        if (marked(p)) last = i
        if (last - i <= radius) out[p] = 1
      }
    }
  }
  spread(across, (p) => data[p * 4 + 3] < 200, h, w, (y, x) => y * w + x)
  spread(near, (p) => across[p] === 1, w, h, (x, y) => y * w + x)
  return near
}

/**
 * True when a light shape is the ground of other ink: solid pixels of another
 * tone lie within both its row and its column extents, away from transparency,
 * and amount to a fifth of the shape.
 */
function carriesInk(shape: Int32Array, size: number, shade: Float32Array, data: Buffer, near: Uint8Array, w: number): boolean {
  const rows = new Map<number, [number, number]>()
  const cols = new Map<number, [number, number]>()
  const span = (map: Map<number, [number, number]>, key: number, value: number) => {
    const s = map.get(key)
    if (!s) map.set(key, [value, value])
    else if (value < s[0]) s[0] = value
    else if (value > s[1]) s[1] = value
  }
  for (let q = 0; q < size; q++) {
    const x = shape[q] % w
    const y = (shape[q] - x) / w
    span(rows, y, x)
    span(cols, x, y)
  }
  let carried = 0
  for (const [y, [x0, x1]] of rows) {
    for (let x = x0; x <= x1; x++) {
      const p = y * w + x
      const col = cols.get(x)
      if (col && y >= col[0] && y <= col[1] && shade[p] === 0 && data[p * 4 + 3] >= 200 && !near[p]) carried++
    }
  }
  return carried > 0.2 * size
}

/** Darkens the connected shapes picked by `pick`: each one that touches the transparent ground, or with `together` all or none by their total edge. */
function inkShapes(data: Buffer, w: number, h: number, together: boolean, pick: (lum: number, chroma: number) => number): void {
  const n = w * h
  const shade = new Float32Array(n)
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    if (data[i + 3] === 0) continue
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
    shade[p] = pick(0.2126 * r + 0.7152 * g + 0.0722 * b, Math.max(r, g, b) - Math.min(r, g, b))
  }
  const seen = new Uint8Array(n)
  const shape = new Int32Array(n)
  let edge = 0
  let near: Uint8Array | null = null
  for (let start = 0; start < n; start++) {
    if (shade[start] === 0 || seen[start]) continue
    let size = 0
    let open = 0
    shape[size++] = start
    seen[start] = 1
    for (let q = 0; q < size; q++) {
      const p = shape[q]
      const x = p % w
      for (const next of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        // The image border is open ground too.
        if (next < 0 || next >= n) { open++; edge++; continue }
        // A soft shadow is no outline: it does not hold light ink on paper.
        if (data[next * 4 + 3] < 200) { open++; edge++ }
        else if (shade[next] === 0) edge--
        if (shade[next] > 0 && !seen[next]) {
          seen[next] = 1
          shape[size++] = next
        }
      }
    }
    // Together: the shape stays picked, the total decides below.
    if (together) continue
    if (open === 0 || carriesInk(shape, size, shade, data, near ??= nearGround(data, w, h, Math.round(h * 0.03)), w)) {
      for (let q = 0; q < size; q++) shade[shape[q]] = 0
    }
  }
  if (together && edge <= 0) return
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const t = shade[p]
    if (t === 0) continue
    data[i] = Math.round(data[i] * (1 - t) + 21 * t)
    data[i + 1] = Math.round(data[i + 1] * (1 - t) + 18 * t)
    data[i + 2] = Math.round(data[i + 2] * (1 - t) + 14 * t)
  }
}

/**
 * Logo on the orange bag: when most of its ink melts into orange (red, orange,
 * mid tones) it goes to greys stretched up to white, so inner shapes survive.
 */
function inkForOrange(data: Buffer): void {
  const lums: number[] = []
  let melts = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    lums.push(lum)
    if (lum > 45 && lum < 185) melts++
  }
  if (melts <= lums.length / 2) return
  const top = Math.max(1, lums.sort((a, b) => a - b)[Math.floor(lums.length / 2)])
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    data[i] = data[i + 1] = data[i + 2] = Math.min(255, Math.round((lum * 255) / top))
  }
}

type Ground = "dark" | "paper" | "orange"

/** Trimmed title logo, readable on the ground of the scene: near-black ink turns white on dark, light ink turns dark on paper. */
async function prepareTitleLogo(png: Buffer | null, src: string | null | undefined, ground: Ground): Promise<Buffer | null> {
  if (!png) return null
  const key = src ? `scene-logo:${ground === "dark" ? "" : `${ground}:`}${src}` : null
  const cached = key ? cacheGet<Buffer>(key) : null
  if (cached) return cached
  try {
    const { data, info: { width: w, height: h } } = await pixels(sharp(png).ensureAlpha().toColourspace("srgb"))
    let lum = 0
    let alpha = 0
    // Margins go by transparency: sharp's `trim` takes the colour of the first
    // pixel as ground and cuts a letter that starts right in that corner.
    let [left, top, right, bottom] = [w, h, -1, -1]
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const a = data[i + 3]
      lum += a * (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2])
      alpha += a
      if (a <= 10) continue
      const x = p % w
      if (x < left) left = x
      if (x > right) right = x
      if (p < top * w) top = Math.floor(p / w)
      bottom = Math.floor(p / w)
    }
    if (right < 0) return null
    if (ground === "paper") inkForPaper(data, w, h)
    else if (lum / alpha < 45) for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 255
    else if (ground === "orange") inkForOrange(data)
    const out = await sharp(data, { raw: { width: w, height: h, channels: 4 } }).extract({ left, top, width: right - left + 1, height: bottom - top + 1 }).png({ compressionLevel: 1 }).toBuffer()
    if (key) cacheSet(key, out, ["poster-extract"], LOGO_CACHE_TTL)
    return out
  } catch {
    return png
  }
}

async function sceneData(input: SceneInput, plateLight: boolean): Promise<SceneData> {
  const ratingRows = input.rows.filter((r) => r.kind === "rating" || r.kind === "separate" || r.kind === "custom").slice(0, MAX_RATINGS)
  const ratings = await Promise.all(ratingRows.map(async (r): Promise<Rating> => {
    const logo = r.source ? await loadSeparateRatingLogoForPlate(r.source, 48, plateLight, r.value).catch(() => null) : null
    return {
      text: r.source && !logo ? `${r.text} ${r.source.toUpperCase()}` : r.text,
      star: r.star,
      value: r.value,
      votes: r.count,
      source: r.source,
      icon: logo ? { uri: `data:image/png;base64,${logo.png.toString("base64")}`, w: logo.w, h: logo.h } : null,
    }
  }))
  return {
    genre: input.rows.find((r) => r.kind === "genre")?.text ?? "",
    year: input.rows.find((r) => r.kind === "year")?.text ?? "",
    ratings,
    rank: input.rank ? { n: String(input.rank.value), label: input.rank.label.toUpperCase(), trend: input.rank.trend ?? null } : null,
    tag: input.rank ? "" : (input.tag ?? "").toUpperCase(),
  }
}

// ---------------------------------------------------------------- scenes

type Scene = (s: Stage, d: SceneData, c: Palette, logo: Buffer | null) => Promise<void>

/** Rounded cover over its own blurred artwork, score on a progress bar. */
const player: Scene = async (s, d, c, logo) => {
  const { landscape, artwork, width: W, height: H, network } = s.input
  // A blur this wide leaves no fine detail: done at a quarter of the size it looks the same and costs a fraction.
  const soft = pixels(sharp(artwork).resize(Math.round(W / 4), Math.round(H / 4), { fit: "cover" }).blur(Math.max(1, W / 80)))
  s.image(soft.then((img) => fromRaw(img).resize(W, H, { fit: "fill" }).modulate({ brightness: 0.45 })), 0, 0)
  const [x, y, w, h] = landscape ? [56, 56, 620, 545] : [82, 72, 596, 690]
  const [ix, iw] = landscape ? [724, 388] : [82, 596]
  // Many scores: they take a line of their own under genre and year.
  const words = [d.genre, d.year].filter(Boolean).join("  ")
  const units = ratingUnits(d.ratings, 0, 0, 36, "#fff", GOLD)
  const wraps = words !== "" && units.w > iw * 0.7
  const bar = (landscape ? 520 : 1000) - (wraps ? 24 : 0)
  s.fixedSvg(`<defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="20"/></filter></defs><rect x="${x}" y="${y + 16}" width="${w}" height="${h}" rx="40" fill="#000" fill-opacity="0.6" filter="url(#s)"/>`)
  s.art(x, y, w, h, landscape ? "subject" : "top", `<rect width="${w}" height="${h}" rx="40" fill="#fff"/>`)
  if (network) {
    s.svg(`<defs>${vShade("t", "#000", 0.5, 0)}<clipPath id="c"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="40"/></clipPath></defs><rect x="${x}" y="${y}" width="${w}" height="150" fill="url(#t)" clip-path="url(#c)"/>`)
    s.fit(network.png, x + 28, y + 24, 170, 50, 0, 0.5, "network")
  }
  if (landscape) s.fit(logo, ix, d.rank ? 200 : 130, iw, 190, 0, d.rank ? 0.5 : 1, "logo")
  else s.fit(logo, ix, 790, d.rank ? 410 : iw, d.tag ? 130 : 160, 0, 0.5, "logo")
  const share = d.ratings.length > 0 && s.input.scoreShare != null ? Math.min(1, Math.max(0, s.input.scoreShare)) : null
  const uw = Math.min(units.w, wraps ? iw : iw * 0.55)
  const us = units.w > 0 ? uw / units.w : 1
  s.ink("genre", words, ix, bar + 66, 36, { ls: 2, max: wraps ? iw : iw - uw - 24 })
  if (uw > 0) s.part(s.ratingFamily, wraps ? ix : ix + iw - uw, bar + (wraps ? 116 : 66) - 36 * us, uw, 36 * us * 1.2)
  if (d.rank) s.ink("rank", `#${d.rank.n}`, landscape ? ix : ix + iw, landscape ? 160 : 890, 116, landscape ? {} : { a: "end", max: 170 })
  s.svg(
    (share === null ? "" :
      `<rect x="${ix}" y="${bar}" width="${iw}" height="10" rx="5" fill="#fff" fill-opacity="0.28"/><rect x="${ix}" y="${bar}" width="${iw * share}" height="10" rx="5" fill="${c.light}"/><circle cx="${ix + iw * share}" cy="${bar + 5}" r="15" fill="#fff"/>`) +
    text(ix, bar + 66, 36, "#fff", words, { ls: 2, max: wraps ? iw : iw - uw - 24 }) +
    `<g transform="translate(${wraps ? ix : ix + iw - uw} ${bar + (wraps ? 116 : 66)}) scale(${us})">${units.svg}</g>` +
    (d.rank
      ? (landscape
        ? text(ix, 160, 116, "#fff", `#${d.rank.n}`, { w: 700 }) + rankLabel(s, d, ix + width(`#${d.rank.n}`, 116) + 18, 158, 30, c.light, "start", 160)
        : text(ix + iw, 890, 116, "#fff", `#${d.rank.n}`, { w: 700, a: "end", max: 170 }) + rankLabel(s, d, ix + iw, 934, 24, c.light, "end", 150))
      : tagText(s, d.tag, ix, (landscape ? 400 : bar - 26) - (s.input.pre ? 6 : 0), 30, c.light, { ls: 2, max: iw })) +
    await logoRow(s, { x, y, w, h, rx: 40 }, w - 226),
  )
}

/** The one huge number of a scene: the rank, else the first score in its own scale, else the year. `rest` is what is left to print. */
function headline(d: SceneData): { big: string; score: Rating | undefined; rest: SceneData } {
  if (d.rank) return { big: d.rank.n, score: undefined, rest: d }
  const score = d.ratings[0]
  return { big: score?.text ?? d.year, score, rest: { ...d, ratings: d.ratings.slice(1), year: score ? d.year : "" } }
}

/** The tag as text on baseline `y`; for a title not out yet, the red label of the chosen style in the same spot. */
function tagText(s: Stage, tag: string, x: number, y: number, fs: number, fill: string, o: TextOpts): string {
  s.ink("extra", tag, x, y, fs, o)
  if (!s.input.pre || !tag) return text(x, y, fs, fill, tag, o)
  s.preTag += preLabel(s.input.pre.style, [tag], x, y, o.a ?? "start", o.max ?? 420, s.DW)
  return ""
}

function preLabel(style: PreStyle, lines: string[], x: number, y: number, a: "start" | "middle" | "end", max: number, DW: number): string {
  const plate = style === "nastro" || style === "vetro"
  // Room beside the text: plate padding on both sides, or the bar and its gap on the left.
  const before = plate ? 20 : style === "accende" ? 18 : 0
  const after = plate ? 20 : 0
  const inner = max - before - after
  const w = Math.min(inner, Math.max(...lines.map((l) => width(l, 28, 2)))) + before + after
  const left = a === "end" ? x - w : a === "middle" ? x - w / 2 : x
  const top = y - 35
  const h = 50 + (lines.length - 1) * 32
  const back = style === "nastro" ? `<rect x="${left}" y="${top}" width="${w}" height="${h}" fill="#d00a15"/>`
    : style === "vetro" ? `<rect x="${left}" y="${top}" width="${w}" height="${h}" fill="#e50914" fill-opacity="0.55" stroke="#fff" stroke-opacity="0.4" stroke-width="1.5"/>`
    : style === "filo" ? `<rect width="${DW}" height="10" fill="#e50914"/>`
    : `<rect x="${left}" y="${top + 8}" width="7" height="${h - 14}" fill="#e50914"/>`
  return back + lines.map((l, i) => text(left + before, y + i * 32, 28, "#fff", l, { ls: 2, max: inner })).join("")
}

/** Award, new or coming soon on a solid label, right-aligned to `right`. */
function tagPlate(s: Stage, tag: string, right: number, y: number, fill: string, ink: string): string {
  if (!tag) return ""
  if (s.input.pre) return tagText(s, tag, right, y + 35, 28, ink, { a: "end", max: 460 })
  const w = Math.min(width(tag, 28, 2), 420)
  s.part("extra", right - w - 40, y, w + 40, 50)
  return `<rect x="${right - w - 40}" y="${y}" width="${w + 40}" height="50" fill="${fill}"/>${text(right - 20, y + 35, 28, ink, tag, { a: "end", ls: 2, max: 420 })}`
}

const PAPER = `<defs><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F5EEDF"/><stop offset="1" stop-color="#EAE0CB"/></linearGradient></defs>`
const PAPER_INK = "#1d1712"
const PAPER_SOFT = "#6d6252"
const RUST = "#B4532F"

/** Network, quality logos and tag on the artwork, over a soft shade. */
async function artChrome(s: Stage, d: SceneData, box: Box, networkX = box.x + 26): Promise<void> {
  const { network } = s.input
  const { x, y, w } = box
  s.svg((network ? `<defs>${vShade("t", "#000", 0.5, 0)}</defs><rect x="${x}" y="${y}" width="${w}" height="140" fill="url(#t)"/>` : "") +
    await logoRow(s, box, w - (networkX - x) - 200, d.tag ? 66 : 0) + tagPlate(s, d.tag, x + w - 24, y + 24, PAPER_INK, "#F5EEDF"))
  if (network) s.fit(network.png, networkX, y + 24, 170, 50, 0, 0.5, "network")
}

/** Newspaper front page: the title as masthead, photo and headline number below. */
const museo: Scene = async (s, d, _c, logo) => {
  const { landscape } = s.input
  const { big, score, rest } = headline(d)
  const [L, R] = landscape ? [40, 1128] : [42, 718]
  const [x, y, w, h] = landscape ? [L, 202, 760, 425] : [L, 262, R - L, 654]
  const rule = (ry: number, from = L) => `<path d="M${from} ${ry}H${R}" stroke="${PAPER_INK}" stroke-width="3"/>`
  const [r1, r2] = landscape ? [132, 184] : [180, 242]
  s.svg(`${PAPER}<rect width="100%" height="100%" fill="url(#p)"/>${rule(r1)}${rule(r1 + 7)}${rule(r2)}` +
    text(L + 2, r2 - 14, 32, PAPER_INK, rest.genre, { ls: 1.5, max: (R - L) * 0.7 }) + text(R - 2, r2 - 14, 32, PAPER_INK, rest.year, { w: 400, a: "end" }))
  s.ink("genre", rest.genre, L + 2, r2 - 14, 32, { ls: 1.5, max: (R - L) * 0.7 })
  s.ink("genre", rest.year, R - 2, r2 - 14, 32, { a: "end" })
  if (landscape) s.fit(logo, 220, 20, 728, 98, 0.5, 0.5, "logo")
  else s.fit(logo, 60, 28, 640, 134, 0.5, 0.5, "logo")
  s.art(x, y, w, h, landscape ? "subject" : "top")
  await artChrome(s, d, { x, y, w, h, rx: 0 })
  if (landscape) {
    const [ix, iw] = [846, 282]
    const scores = ratingBlock(s, rest.ratings, iw, 38, PAPER_INK, RUST)
    s.ink(s.bigFamily(d), big, ix - 4, 384, d.rank ? 220 : 180, { ls: -3, max: iw - 34 })
    s.svg(`<path d="M824 ${y}V${y + h}" stroke="${PAPER_INK}" stroke-width="2"/>` +
      text(ix - 4, 384, d.rank ? 220 : 180, PAPER_INK, big, { w: 700, ls: -3, max: iw - 34 }) + rule(416, ix) +
      rankLabel(s, d, ix, 474, 40, PAPER_INK, "start", iw - 50) + (score ? sourceMark(score, ix, 486, RUST) : "") +
      scores.draw(ix, scores.lines > 1 ? 556 : 580))
    return
  }
  s.ink(s.bigFamily(d), big, L - 4, 1100, 182, { ls: -3, max: 330 })
  const number = text(L - 4, 1100, 182, PAPER_INK, big, { w: 700, ls: -3, max: 330 })
  const ix = (await s.inkRight(`p${big}`, number, 1140)) + 54
  const scores = ratingBlock(s, rest.ratings, R - ix, 40, PAPER_INK, RUST)
  const side = !!d.rank || rest.ratings.length > 0 || !!score
  s.svg(rule(938) + number +
    (side ? `<path d="M${ix - 28} 962V1106" stroke="${PAPER_INK}" stroke-width="2"/>` : "") +
    rankLabel(s, d, ix, 1000, 40, PAPER_INK, "start", R - ix - 50) + (score ? sourceMark(score, ix, rest.ratings.length > 0 ? 1010 : 1058, RUST) : "") +
    scores.draw(ix, scores.lines > 1 ? 1054 : 1078))
}

/** The mark of a big score set on a ground of the other tone than the rest of the scene. */
async function markOn(r: Rating, light: boolean): Promise<Rating> {
  if (!r.source) return r
  const logo = await loadSeparateRatingLogoForPlate(r.source, 48, light, r.value).catch(() => null)
  return logo ? { ...r, icon: { uri: `data:image/png;base64,${logo.png.toString("base64")}`, w: logo.w, h: logo.h } } : r
}

/** Perforated postage stamp: the headline number is its face value. */
const francobollo: Scene = async (s, d, c, logo) => {
  const { landscape, network } = s.input
  const { DW, DH } = s
  const { big, score, rest } = headline(d)
  const m = landscape ? 24 : 32
  const [x, y, w, h] = landscape ? [58, 58, 1052, 436] : [76, 76, 608, 790]
  let holes = ""
  const [nx, ny] = [Math.round((DW - m * 2) / 28), Math.round((DH - m * 2) / 28)]
  for (let i = 0; i <= nx; i++) for (const cy of [m, DH - m]) holes += `<circle cx="${(m + (i * (DW - m * 2)) / nx).toFixed(1)}" cy="${cy}" r="9.5"/>`
  for (let i = 1; i < ny; i++) for (const cx of [m, DW - m]) holes += `<circle cx="${cx}" cy="${(m + (i * (DH - m * 2)) / ny).toFixed(1)}" r="9.5"/>`
  s.svg(`${PAPER}<rect width="100%" height="100%" fill="${c.dark}"/><rect x="${m}" y="${m}" width="${DW - m * 2}" height="${DH - m * 2}" fill="url(#p)"/><g fill="${c.dark}">${holes}</g>`)
  // Both windows cut the bottom of the artwork only, so heads stay in.
  s.art(x, y, w, h, "top")
  const [nyb, nf] = landscape ? [200, d.rank ? 156 : 132] : [226, d.rank ? 172 : 146]
  s.svg(`<defs><radialGradient id="n" cx="0" cy="0" r="1"><stop offset="0" stop-color="#000" stop-opacity="0.8"/><stop offset="0.5" stop-color="#000" stop-opacity="0.55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>${vShade("v", "#000", 0, 0.65)}</defs><rect x="${x}" y="${y}" width="440" height="350" fill="url(#n)"/>` +
    (network ? `<rect x="${x}" y="${y + h - 130}" width="${w}" height="130" fill="url(#v)"/>` : "") +
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${c.rich}" stroke-width="3"/>`)
  if (network) s.fit(network.png, x + 24, y + h - 70, 170, 50, 0, 0.5, "network")
  const wraps = metaWraps(rest, 34, landscape ? 540 : w)
  if (landscape) s.fit(logo, x + 2, 510, 470, 88, 0, 0.5, "logo")
  else s.fit(logo, 120, 884, 520, wraps ? 88 : 112, 0.5, 0.5, "logo")
  s.ink(s.bigFamily(d), big, x + 24, nyb, nf, { ls: -2, max: 220 })
  s.svg(
    (landscape ? metaLine(s, rest, x + w, wraps ? 592 : 568, 34, PAPER_INK, PAPER_SOFT, 540, "end", RUST) : metaLine(s, rest, DW / 2, wraps ? 1070 : 1058, 34, PAPER_INK, PAPER_SOFT, w, "middle", RUST)) +
    await logoRow(s, { x, y, w, h, rx: 0 }, w - 310, d.tag ? 66 : 0) +
    text(x + 24, nyb, nf, "#fff", big, { w: 700, ls: -2, max: 220 }) +
    rankLabel(s, d, x + 28, nyb + 44, 30, "#fff", "start", 170) + (score ? sourceMark(await markOn(score, false), x + 26, nyb + 66, GOLD) : "") +
    tagPlate(s, d.tag, x + w - 24, y + 24, PAPER_INK, "#F5EEDF"),
  )
}

/** Torn edge from (0, from) to (length, to): always the same tear, so equal requests give equal posters. */
function tear(length: number, from: number, to: number, amp: number): { edge: [number, number][]; rim: [number, number][] } {
  let seed = 11
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  let pts: [number, number][] = [[0, from], [length, to]]
  for (let k = 0, a = amp; k < 7; k++, a *= 0.62) {
    pts = pts.flatMap((p, i): [number, number][] => i === 0 ? [p] : [[(pts[i - 1][0] + p[0]) / 2, (pts[i - 1][1] + p[1]) / 2 + (rnd() - 0.5) * a], p])
  }
  return { edge: pts, rim: pts.map(([t, v]) => [t, v + 10 + rnd() * 13]) }
}
const TEAR_PORTRAIT = tear(760, 280, 366, 70)
const TEAR_LANDSCAPE = tear(657, 395, 470, 58)

/** Artwork torn away over a sheet of paper that carries number, title and data. */
const strappo: Scene = async (s, d, _c, logo) => {
  const { landscape } = s.input
  const { DW, DH } = s
  const { big, score, rest } = headline(d)
  const shape = (pts: [number, number][]) => landscape
    ? `M${pts.map(([t, v]) => `${v.toFixed(1)} ${t.toFixed(1)}`).join("L")}L0 ${DH}L0 0Z`
    : `M${pts.map(([t, v]) => `${t.toFixed(1)} ${(DH - v).toFixed(1)}`).join("L")}L${DW} ${DH}L0 ${DH}Z`
  const { edge, rim } = landscape ? TEAR_LANDSCAPE : TEAR_PORTRAIT
  const [x, y, w, h] = landscape ? [380, 0, DW - 380, DH] : [0, 0, DW, 900]
  s.art(x, y, w, h, landscape ? "subject" : "top")
  await artChrome(s, d, { x, y, w, h, rx: 0 }, landscape ? 510 : 30)
  s.fixedSvg(`<defs><filter id="ts" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="11"/></filter></defs><path d="${shape(rim)}" fill="#000" fill-opacity="0.6" filter="url(#ts)"/><path d="${shape(rim)}" fill="#fff"/>`)
  s.svg(`${PAPER}<path d="${shape(edge)}" fill="url(#p)"/>`)
  if (landscape) {
    const [ix, iw] = [46, 330]
    const scores = ratingBlock(s, rest.ratings, iw, 38, PAPER_INK, RUST)
    const by = rest.ratings.length === 0 ? 600 : scores.lines > 1 ? 512 : 548
    s.fit(logo, ix, 322, iw, 140, 0, 0.5, "logo")
    s.ink(s.bigFamily(d), big, ix - 4, 218, d.rank ? 214 : 176, { ls: -4, max: iw - 50 })
    s.svg(text(ix - 4, 218, d.rank ? 214 : 176, PAPER_INK, big, { w: 700, ls: -4, max: iw - 50 }) +
      rankLabel(s, d, ix, 270, 34, PAPER_INK, "start", 250) + (score ? sourceMark(score, ix, 290, RUST) : "") +
      metaLine(s, { ...rest, ratings: [] }, ix, by, 34, PAPER_INK, PAPER_SOFT, iw) + scores.draw(ix, by + 56))
    return
  }
  s.ink(s.bigFamily(d), big, 36, 1068, d.rank ? 206 : 168, { ls: -4, max: 270 })
  const number = text(36, 1068, d.rank ? 206 : 168, PAPER_INK, big, { w: 700, ls: -4, max: 270 })
  const caption = d.rank ? Math.min(150, width(d.rank.label, 30, 3)) + (d.rank.trend ? 34 : 0) : 0
  const ix = Math.max((await s.inkRight(`s${big}`, number, 1140)) + 34, 42 + caption + 30)
  const iw = DW - 40 - ix
  const scores = ratingBlock(s, rest.ratings, iw, 38, PAPER_INK, RUST)
  const by = rest.ratings.length === 0 ? 1100 : scores.lines > 1 ? 1018 : 1050
  s.fit(logo, ix, 872, iw, by - 48 - 872, 0, 0.5, "logo")
  s.svg(number + rankLabel(s, d, 42, 1110, 30, PAPER_INK, "start", 150) + (score ? sourceMark(score, 42, 1124, RUST) : "") +
    metaLine(s, { ...rest, ratings: [] }, ix, by, 36, PAPER_INK, PAPER_SOFT, iw) + scores.draw(ix, by + 52))
}

/** Picture disc: the artwork is the label of a record, rank or score its price sticker. */
const vinile: Scene = async (s, d, c, logo) => {
  const { landscape, network } = s.input
  const { DW } = s
  const { big, score, rest } = headline(d)
  const [cx, cy, r, ar] = landscape ? [334, 328, 302, 226] : [380, 398, 366, 274]
  const step = (r - ar - 10) / 22
  const grooves = Array.from({ length: 22 }, (_, i) => `<circle cx="${cx}" cy="${cy}" r="${(ar + 6 + i * step).toFixed(1)}" stroke-opacity="${i % 6 === 5 ? 0.32 : 0.12}"/>`).join("")
  const at = (deg: number) => `${(cx + r * Math.cos((deg * Math.PI) / 180)).toFixed(1)} ${(cy + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)}`
  const shine = (a: number) => `<path d="M${cx} ${cy}L${at(a)}A${r} ${r} 0 0 1 ${at(a + 20)}Z" fill="#fff" fill-opacity="0.09"/>`
  s.svg(`<defs><linearGradient id="g" x1="0" y1="0" x2="${landscape ? 1 : 0}" y2="1"><stop offset="0" stop-color="${c.rich}"/><stop offset="1" stop-color="${c.dark}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>`)
  s.fixedSvg(`<defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter></defs><circle cx="${cx}" cy="${cy + 8}" r="${r}" fill="#000" fill-opacity="0.5" filter="url(#s)"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="#0c0b0d"/><g fill="none" stroke="#fff" stroke-width="1.5">${grooves}</g>${shine(231)}${shine(51)}`)
  s.art(cx - ar, cy - ar, ar * 2, ar * 2, landscape ? "subject" : "top", `<circle cx="${ar}" cy="${ar}" r="${ar}" fill="#fff"/>`)
  const [sx, sy, sr] = landscape ? [560, 540, 78] : [630, 672, 88]
  const mark = score ? await markOn(score, true) : null
  if (big) s.part(s.bigFamily(d), sx - sr, sy - sr, sr * 2, sr * 2)
  const sticker = big
    ? `<g transform="rotate(-8 ${sx} ${sy})"><circle cx="${sx}" cy="${sy + 5}" r="${sr + 2}" fill="#000" fill-opacity="0.35"/><circle cx="${sx}" cy="${sy}" r="${sr}" fill="#F6D67A"/>` +
      text(sx, sy + sr * 0.24, sr * (d.rank ? 1.08 : 0.84), INK, big, { w: 700, a: "middle", max: sr * 1.55 }) +
      rankLabel(s, { ...d, rank: d.rank && { ...d.rank, trend: null } }, sx, sy + sr * 0.62, sr * 0.29, INK, "middle", sr * 1.35) +
      (mark ? smallMark(mark, sx, sy + sr * 0.72) : "") + `</g>`
    : ""
  if (landscape) {
    const [ix, iw] = [700, 420]
    const scores = ratingBlock(s, rest.ratings, iw, 42, "#fff", GOLD)
    if (network) s.fit(network.png, ix, 48, 190, 56, 0, 0.5, "network")
    s.fit(logo, ix, 150, iw, 200, 0, 0.5, "logo")
    const by = rest.ratings.length === 0 ? 540 : 500
    s.svg(sticker + tagText(s, d.tag, ix, s.input.pre ? 150 : 134, 30, c.light, { ls: 2, max: iw }) +
      (markCount(s.input) > 0 ? await logoLine(s, ix, 408, iw, "start", true) : "") +
      metaLine(s, { ...rest, ratings: [] }, ix, by, 38, "#fff", c.light, iw) + scores.draw(ix, by + 62))
    return
  }
  const marks = markCount(s.input) > 0
  // Up to seven logos always hold on one line; more take two and need the room.
  const marksY = markCount(s.input) > 7 ? 948 : 984
  if (network) s.fit(network.png, 26, 24, 136, 44, 0, 0, "network")
  s.fit(logo, 70, d.tag ? 830 : 790, DW - 140, (marks ? (marksY < 984 ? 886 : 926) : 985) - (d.tag ? 830 : 790), 0.5, 0.5, "logo")
  s.svg(sticker + tagText(s, d.tag, DW / 2, 806, 30, c.light, { a: "middle", ls: 2, max: 460 }) +
    (marks ? await logoLine(s, DW / 2, marksY, DW - 120, "middle", true) : "") +
    metaLine(s, rest, DW / 2, metaWraps(rest, 38, DW - 100) ? 1100 : 1080, 38, "#fff", c.light, DW - 100, "middle"))
}

/** One artwork split over three staggered panels. */
const trittico: Scene = async (s, d, c, logo) => {
  const { landscape, network, artwork } = s.input
  const { DW, DH } = s
  const g = 16
  const pw = (DW - g * 4) / 3
  const fullH = landscape ? DH : 960
  // Portrait art is anchored to the top so faces keep their headroom.
  const full = await pixels(sharp(artwork).resize(s.px(DW), s.px(fullH), { fit: "cover", position: "top" }))
  const spans = landscape ? [[44, 470], [16, 530], [72, 470]] : [[70, 840], [24, 900], [116, 840]]
  s.svg(`<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.deep}"/><stop offset="1" stop-color="${c.dark}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>`)
  for (let i = 0; i < 3; i++) {
    const x = g + i * (pw + g)
    const [y, h] = spans[i]
    const [w1, h1] = [s.px(pw), s.px(h)]
    const top = Math.min(Math.round((y - spans[1][0]) * s.k), s.px(fullH) - h1)
    const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w1}" height="${h1}"><rect width="${w1}" height="${h1}" rx="${s.px(18)}" fill="#fff"/></svg>`)
    s.image(fromRaw(full).extract({ left: Math.round(x * s.k), top, width: w1, height: h1 }).ensureAlpha().composite([{ input: mask, blend: "dest-in" }]), Math.round(x * s.k), Math.round(y * s.k))
  }
  const fade = landscape ? 270 : 640
  s.svg(`<defs><linearGradient id="v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.dark}" stop-opacity="0"/><stop offset="0.7" stop-color="${c.dark}"/></linearGradient>${vShade("t", "#000", 0.5, 0)}</defs><rect y="${fade}" width="100%" height="${DH - fade}" fill="url(#v)"/>` +
    (d.rank ? `<rect x="${g}" y="${spans[0][0]}" width="${pw}" height="170" rx="18" fill="url(#t)"/>` : "") +
    (network ? `<rect x="${g * 2 + pw}" y="${spans[1][0]}" width="${pw}" height="140" rx="18" fill="url(#t)"/>` : ""))
  if (network) s.fit(network.png, g * 2 + pw + (pw - 160) / 2, spans[1][0] + 20, 160, 48, 0.5, 0.5, "network")
  const base = landscape ? 566 : 1030
  const logoTop = await s.fit(logo, (DW - 600) / 2, base - 170, 600, metaWraps(d, 40, DW - 60) ? 122 : 170, 0.5, 1, "logo")
  if (d.rank) s.ink("rank", d.rank.n, g + 22, spans[0][0] + 118, 110, { max: pw - 44 })
  s.svg(
    (d.rank ? text(g + 22, spans[0][0] + 118, 110, "#fff", d.rank.n, { w: 700, max: pw - 44 }) + rankLabel(s, d, g + 24, spans[0][0] + 156, 24, "#fff", "start", pw - 70) : tagText(s, d.tag, DW / 2, logoTop - 20, 30, c.light, { a: "middle", ls: 2, max: DW - 120 })) +
    metaLine(s, d, DW / 2, landscape ? 622 : 1098, 40, "#fff", c.light, DW - 60, "middle") +
    await logoRow(s, { x: g + 2 * (pw + g), y: spans[2][0], w: pw, h: spans[2][1], rx: 18 }, pw - 36),
  )
}

/** Arched window with a double hairline in the poster colour. */
const arco: Scene = async (s, d, c, logo) => {
  const { landscape, network } = s.input
  const { DW } = s
  const [x, y, w, h] = landscape ? [600, 62, 500, 595] : [84, 70, 592, 760]
  const r = w / 2
  const outline = (o: number) => `M${x - o} ${y + h + o}V${y + r}A${r + o} ${r + o} 0 0 1 ${x + w + o} ${y + r}V${y + h + o}Z`
  s.svg(`<defs><radialGradient id="g" cx="0.5" cy="0.4" r="0.8"><stop offset="0" stop-color="${c.mid}"/><stop offset="1" stop-color="${c.deep}"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><path d="${outline(18)}" fill="none" stroke="${c.light}" stroke-width="3"/><path d="${outline(32)}" fill="none" stroke="${c.light}" stroke-opacity="0.4" stroke-width="2"/>`)
  s.art(x, y, w, h, landscape ? "subject" : "top", `<path d="M0 ${h}V${r}A${r} ${r} 0 0 1 ${w} ${r}V${h}Z" fill="#fff"/>`)
  const marks = markCount(s.input) > 0
  if (network || marks) {
    const sh = network && marks ? 230 : 170
    s.svg(`<defs>${vShade("v", "#000", 0, 0.75)}</defs><rect x="${x}" y="${y + h - sh}" width="${w}" height="${sh}" fill="url(#v)"/>${await logoLine(s, x + w / 2, y + h - 46, w - 48)}`)
  }
  if (network) s.fit(network.png, x + (w - 170) / 2, y + h - (marks ? 138 : 76), 170, 50, 0.5, 0.5, "network")
  if (landscape) {
    s.fit(logo, 56, 200, 470, 210, 0, 0.5, "logo")
    if (d.rank) s.ink("rank", d.rank.n, 54, 152, 116)
    s.svg(
      metaLine(s, d, 56, metaWraps(d, 38, 470) ? 528 : 480, 38, "#fff", c.light, 470) +
      (d.rank ? text(54, 152, 116, "#fff", d.rank.n, { w: 700 }) + rankLabel(s, d, 54 + width(d.rank.n, 116) + 18, 150, 28, "#fff", "start", 200) : tagText(s, d.tag, 56, 110, 30, "#fff", { ls: 2, max: 440 })),
    )
    return
  }
  s.fit(logo, (DW - 500) / 2, 884, 500, metaWraps(d, 38, DW - 80) ? 108 : 146, 0.5, 0.5, "logo")
  if (d.rank) s.ink("rank", d.rank.n, 36, 132, 104, { max: 130 })
  s.svg(
    metaLine(s, d, DW / 2, 1094, 38, "#fff", c.light, DW - 80, "middle") +
    (d.rank ? text(36, 132, 104, "#fff", d.rank.n, { w: 700, max: 130 }) + rankLabel(s, d, 38, 166, 22, "#fff", "start", 110) : cornerTag(s, d.tag, 36, 62, "#fff")),
  )
}

/** Tag in a tight corner: one word per line, so it stays legible beside the arch. */
function cornerTag(s: Stage, tag: string, x: number, y: number, fill: string): string {
  const words = tag.split(/\s+/).filter(Boolean)
  const lines = words.length <= 3 ? words : [words.slice(0, 2).join(" "), words.slice(2).join(" ")]
  lines.forEach((l, i) => s.ink("extra", l, x, y + i * 32, 26, { ls: 1.5, max: 175 - i * 28 }))
  if (s.input.pre && tag) {
    s.preTag += preLabel(s.input.pre.style, lines, x - 12, y, "start", 190, s.DW)
    return ""
  }
  return lines.map((l, i) => text(x, y + i * 32, 26, fill, l, { ls: 1.5, max: 175 - i * 28 })).join("")
}

/** Star or source logo that turns the big Manifesto number into a score, standing on `bottom`. */
function sourceMark(r: Rating, x: number, bottom: number, ink: string): string {
  // Sotto il numero grande il conteggio sta accanto al marchio della fonte.
  const votes = (markW: number) => (r.votes ? text(x + markW + 12, bottom - 10, 34, ink, r.votes, { op: 0.7 }) : "")
  if (r.star) return star(x + 28, bottom - 25, 30, ink) + votes(58)
  if (!r.icon) return votes(-12)
  const h = Math.min(48, (110 * r.icon.h) / r.icon.w)
  const w = (h * r.icon.w) / r.icon.h
  return `<image x="${x}" y="${bottom - h}" width="${w}" height="${h}" href="${r.icon.uri}"/>` + votes(w)
}

/** The same mark at sticker size, centred on `cx`. */
function smallMark(r: Rating, cx: number, bottom: number): string {
  const w = r.icon && !r.star ? (Math.min(48, (110 * r.icon.h) / r.icon.w) * r.icon.w) / r.icon.h : 56
  return `<g transform="translate(${cx - w * 0.3} ${bottom}) scale(0.6)">${sourceMark(r, 0, 0, INK)}</g>`
}

/**
 * Swiss poster: one huge number, "#8" on a black band for a chart, the score with its source on a
 * dark one. `manifesto-light` prints a chart on the ivory sheet of the other paper layouts and a
 * score on a pale tint of the poster colour.
 */
const manifesto: Scene = async (s, d, c, logo) => {
  const { landscape, network } = s.input
  const { DW, DH } = s
  const { score, rest, ...head } = headline(d)
  const big = d.rank ? `#${d.rank.n}` : head.big
  const light = s.input.layout === "manifesto-light"
  const [ink, paper] = light ? [PAPER_INK, d.rank ? "#F5EEDF" : c.pale] : ["#fff", d.rank ? INK : c.dark]
  const starInk = light ? RUST : ink
  const [x, y] = landscape ? [400, 0] : [40, 300]
  const [w, h] = [DW - x, DH - y]
  s.svg(light && d.rank ? `${PAPER}<rect width="100%" height="100%" fill="url(#p)"/>` : `<rect width="100%" height="100%" fill="${paper}"/>`)
  s.art(x, y, w, h, landscape ? "subject" : "top")
  s.svg(`<defs>${vShade("v", "#000", 0, 0.85)}${vShade("t", "#000", 0.5, 0)}</defs><rect x="${x}" y="${DH - 400}" width="${w}" height="400" fill="url(#v)"/>${network ? `<rect x="${x}" y="${y}" width="${w}" height="140" fill="url(#t)"/>` : ""}`)
  if (network) s.fit(network.png, x + 26, y + 24, 170, 50, 0, 0.5, "network")
  s.fit(logo, x + (w - 520) / 2, DH - 248, 520, 200, 0.5, 1, "logo")
  const lines: string[] = []
  const colX = landscape ? 40 : DW - 40
  const a = landscape ? "start" as const : "end" as const
  const max = landscape ? 320 : 300
  const scores = ratingBlock(s, rest.ratings, max, 38, ink, starInk)
  // Two lines of scores sit tighter, so the column still ends above the caption.
  const tight = !landscape && scores.lines > 1
  let ly = landscape ? (d.rank || score ? 404 : 370) : tight ? 80 : 92
  const push = (svg: string, step: number) => { lines.push(svg); ly += step }
  s.ink("genre", rest.genre, colX, ly, 44, { a, ls: 1, max })
  if (rest.genre) push(text(colX, ly, 44, ink, rest.genre, { a, w: 700, ls: 1, max }), tight ? 44 : 48)
  s.ink("genre", rest.year, colX, ly, 40, { a, ls: 1, max })
  if (rest.year) push(text(colX, ly, 40, ink, rest.year, { a, w: 400, ls: 1, max }), tight ? 45 : 50)
  if (rest.ratings.length > 0) push(scores.draw(colX, ly, a), 0)
  // Beside the number, on its baseline: tells a chart position from a score.
  const number = text(32, 268, 262, ink, big, { w: 700, ls: -6, max: landscape ? 330 : 390 })
  const labelX = landscape ? 40 : (await s.inkRight(big, number, 340)) + 16
  s.ink(s.bigFamily(d), big, 32, 268, 262, { ls: -6, max: landscape ? 330 : 390 })
  const labelEnd = DW - 40 - (d.rank?.trend ? 44 : 0)
  s.svg(
    `<path d="M40 28H${landscape ? 360 : DW - 40}" stroke="${ink}" stroke-width="8"/>` +
    number +
    (landscape ? rankLabel(s, d, 40, 322, 40, ink, "start", 260) : rankLabel(s, d, labelX, 268, 40, ink, "start", Math.max(60, labelEnd - labelX))) +
    (score ? sourceMark(score, labelX, landscape ? 334 : 268, starInk) : "") +
    lines.join("") +
    await logoRow(s, { x, y, w, h, rx: 0 }, w - 226, d.tag ? 66 : 0) +
    tagPlate(s, d.tag, DW - 24, y + 24, ink, paper),
  )
}

/** Film frame between two rows of perforations, amber edge print. */
const pellicola: Scene = async (s, d, _c, logo) => {
  const { landscape, network } = s.input
  const { DW, DH } = s
  const amber = "#F2A33A"
  let holes = ""
  if (landscape) for (let x = 20; x < DW; x += 62) for (const y of [14, DH - 48]) holes += `<rect x="${x}" y="${y}" width="40" height="34" rx="8" fill="#f3ead8"/>`
  else for (let y = 26; y < DH; y += 70) for (const x of [16, DW - 50]) holes += `<rect x="${x}" y="${y}" width="34" height="44" rx="8" fill="#f3ead8"/>`
  s.svg(`<rect width="100%" height="100%" fill="#14110d"/>${holes}`)
  const [x, y, w, h] = landscape ? [36, 64, 760, 529] : [66, 88, 628, 846]
  s.art(x, y, w, h, "centre", `<rect width="${w}" height="${h}" rx="14" fill="#fff"/>`)
  s.svg(`<defs>${vShade("v", "#000", 0, 0.85)}${vShade("t", "#000", 0.5, 0)}<clipPath id="c"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14"/></clipPath></defs><g clip-path="url(#c)"><rect x="${x}" y="${y + h - 360}" width="${w}" height="360" fill="url(#v)"/>${network ? `<rect x="${x}" y="${y}" width="${w}" height="140" fill="url(#t)"/>` : ""}</g>`)
  if (network) s.fit(network.png, x + 26, y + 24, 170, 50, 0, 0.5, "network")
  s.fit(logo, x + (w - 480) / 2, y + h - 230, 480, 190, 0.5, 1, "logo")
  const units = ratingUnits(d.ratings, 0, 0, 38, amber, amber)
  const marks = await logoRow(s, { x, y, w, h, rx: 14 }, w - 226)
  if (landscape) {
    const [ix, iw] = [836, 296]
    const scores = ratingBlock(s, d.ratings, iw, 38, amber, amber)
    if (d.rank) s.ink("rank", d.rank.n, ix, 220, 150, { max: iw })
    s.ink("genre", d.genre, ix, 400, 46, { ls: 4, max: iw })
    s.ink("genre", d.year, ix, 454, 36, { ls: 2 })
    s.svg(
      (d.rank ? text(ix, 220, 150, "#fff", d.rank.n, { w: 700, max: iw }) + rankLabel(s, d, ix, 264, 30, amber, "start", iw - 40) : tagText(s, d.tag, ix, 130, 32, amber, { ls: 2, max: iw })) +
      text(ix, 400, 46, "#fff", d.genre, { ls: 4, max: iw }) +
      text(ix, 454, 36, amber, d.year, { w: 400, ls: 2 }) +
      scores.draw(ix, 512) +
      marks,
    )
    return
  }
  const head = d.rank ? `N. ${d.rank.n}` : ""
  const yearW = d.year ? width(d.year, 38) + 28 : 0
  const total = units.w + yearW
  const k = Math.min(1, (w - 20) / Math.max(1, total))
  if (d.rank) s.ink("rank", head, x + 4, 62, 38, { ls: 2 })
  s.ink("genre", d.genre, DW / 2, 1018, 54, { a: "middle", ls: 6, max: w })
  if (units.w > 0) s.part(s.ratingFamily, DW / 2 - (total * k) / 2, 1090 - 38 * k, units.w * k, 38 * k * 1.2)
  if (d.year) s.ink("genre", d.year, DW / 2 - (total * k) / 2 + (units.w > 0 ? units.w + 28 : 0) * k, 1090, 38 * k)
  s.svg(
    (d.rank ? text(x + 4, 62, 38, amber, head, { ls: 2 }) + rankLabel(s, d, x + 4 + width(head, 38, 2) + 16, 62, 26, amber, "start", 220) : tagText(s, d.tag, x + 4, 62, 32, amber, { ls: 2, max: 400 })) +
    marks +
    text(DW / 2, 1018, 54, "#fff", d.genre, { a: "middle", ls: 6, max: w }) +
    `<g transform="translate(${DW / 2 - (total * k) / 2} 1090) scale(${k})">${units.svg}${d.year ? text(units.w > 0 ? units.w + 28 : 0, 0, 38, amber, d.year, { w: 400 }) : ""}</g>`,
  )
}

/** Rank (or score with its source) printed on a hanging price tag. */
async function onTag(s: Stage, d: SceneData, t: TagPlace, fill: string): Promise<string> {
  const { big, score } = headline(d)
  if (big) s.part(s.bigFamily(d), t.x - 50 * t.scale, t.y + 40 * t.scale, 100 * t.scale, 130 * t.scale)
  const words = d.rank?.label.split(/\s+/) ?? []
  const cut = Math.ceil(words.length / 2)
  // "THIS WEEK" and longer would be unreadable on one line.
  const label = d.rank && fitSize(d.rank.label, 24, 3, 88) < 16 && words.length > 1 ? [words.slice(0, cut).join(" "), words.slice(cut).join(" ")] : [d.rank?.label ?? ""]
  return `<g transform="translate(${t.x} ${t.y}) rotate(${t.rotate}) scale(${t.scale})">` +
    text(0, label.length > 1 ? 114 : 122, label.length > 1 ? 76 : 84, fill, big, { w: 700, a: "middle", max: 88 }) +
    (label.length > 1 ? label.map((l, i) => text(0, 142 + i * 22, 20, INK, l, { a: "middle", ls: 1, max: 92 })).join("") : text(0, 156, 24, INK, label[0], { a: "middle", ls: 3, max: 88 })) +
    (score ? smallMark(await markOn(score, true), 0, 160) : "") + `</g>`
}

/** Halloween: the artwork over an open bag of sweets. */
const halloween: Scene = async (s, d, _c, logo) => {
  const { landscape } = s.input
  const side = landscape ? "landscape" : "portrait"
  const { rest } = headline(d)
  const [w, h] = landscape ? [740, 657] : [760, 885]
  s.art(0, 0, w, h, landscape ? "subject" : "top")
  await artChrome(s, d, { x: 0, y: 0, w: landscape ? 715 : w, h, rx: 0 })
  s.fixedSvg(SWEETS_BAG[side])
  const [x, max] = landscape ? [942, 340] : [44, 510]
  const wraps = metaWraps(rest, 38, max)
  if (landscape) s.fit(logo, 777, 52, 330, 190, 0.5, 0.5, "logo")
  else s.fit(logo, 44, 910, 430, wraps ? 92 : 126, 0, 0.5, "logo")
  s.svg(metaLine(s, rest, x, landscape ? (wraps ? 354 : 318) : 1100, 38, "#fff", "#ffe6b8", max, landscape ? "middle" : "start", "#fff2a8") + await onTag(s, d, SWEETS_TAG[side], "#e05a10"))
}

/** Christmas: the artwork wrapped as a parcel, kraft paper and twine. */
const christmas: Scene = async (s, d, _c, logo) => {
  const { landscape } = s.input
  const side = landscape ? "landscape" : "portrait"
  const { rest } = headline(d)
  const [w, h] = landscape ? [700, 657] : [760, 850]
  s.fixedSvg(PARCEL_PAPER[side])
  s.art(0, 0, w, h, landscape ? "subject" : "top")
  // Left of the vertical twine, which then covers the edge of the shade.
  await artChrome(s, d, { x: 0, y: 0, w: landscape ? 690 : 610, h, rx: 0 })
  s.fixedSvg(PARCEL_TWINE[side])
  const [x, max] = landscape ? [945, 380] : [42, 500]
  const wraps = metaWraps(rest, 38, max)
  if (landscape) s.fit(logo, 770, 46, 350, 190, 0.5, 0.5, "logo")
  else s.fit(logo, 40, 904, 480, wraps ? 98 : 132, 0, 0.5, "logo")
  s.svg(metaLine(s, rest, x, landscape ? (wraps ? 346 : 306) : 1098, 38, "#2c1a0b", "#6d4520", max, landscape ? "middle" : "start", "#b01f2b") + await onTag(s, d, PARCEL_TAG[side], "#b01f2b"))
}

/** Speckles of old newsprint and the halftone of its inks: the same on every title. */
function newsprint(w: number, h: number, art: Omit<Box, "rx">): string {
  let seed = 11
  const next = () => (seed = (seed * 48271) % 2147483647)
  const specks = Array.from({ length: 700 }, () => `<circle cx="${next() % w}" cy="${next() % h}" r="${1 + (seed % 2)}"/>`).join("")
  return `<defs><pattern id="d" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><circle cx="7" cy="7" r="3.5" fill-opacity="0.16"/></pattern></defs><rect x="${art.x}" y="${art.y}" width="${art.w}" height="${art.h}" fill="url(#d)"/><g fill="#8a6a3a" fill-opacity="0.35">${specks}</g>`
}

const COMIC_INK = "#111111"
const COMIC_YELLOW = "#ffd91a"
const COMIC_RED = "#e02424"

/** Vintage comic book: the chart position is the issue number, the score bursts out of the cover. */
const albo: Scene = async (s, d, _c, logo) => {
  const { landscape, network } = s.input
  const { DW, DH } = s
  const head = headline(d)
  // With a chart the first score bursts out of the artwork, without one it is the issue number.
  const burst = d.rank ? d.ratings[0] : undefined
  const rest = d.rank ? { ...d, ratings: d.ratings.slice(1) } : head.rest
  const big = d.rank ? `#${d.rank.n}` : head.big
  const max = landscape ? 376 : 692
  const wraps = metaWraps(rest, 34, max)
  const art = landscape ? { x: 24, y: 24, w: 720, h: 609 } : { x: 34, y: 270, w: 692, h: wraps ? 752 : 800 }
  const [cx, cy, cw, ch] = landscape ? [768, 24, 376, 208] : [34, 30, 142, 216]
  const [lx, ly, lw, lh] = landscape ? [768, 252, 376, wraps ? 272 : 316] : [176, 30, 550, 216]
  const box = (x: number, y: number, w: number, h: number, fill: string, sw = 7) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${COMIC_INK}" stroke-width="${sw}"/>`

  s.svg(`<rect width="100%" height="100%" fill="#efe2bd"/>`)
  s.art(art.x, art.y, art.w, art.h, landscape ? "subject" : "top")
  s.fixedSvg(newsprint(DW, DH, art))
  s.svg(box(art.x, art.y, art.w, art.h, "none") + box(lx, ly, lw, lh, COMIC_YELLOW) + box(cx, cy, cw, ch, "#fff") +
    (network ? `<defs>${vShade("t", "#000", 0.6, 0)}</defs><rect x="${art.x + 4}" y="${art.y + 4}" width="${art.w - 8}" height="130" fill="url(#t)"/>` : ""))
  if (network) s.fit(network.png, art.x + 22, art.y + 22, 170, 50, 0, 0.5, "network")
  s.fit(logo, lx + 22, ly + 18, lw - 44, lh - 36, 0.5, 0.5, "logo")

  // Issue box: publisher, number, and what the number is.
  const mid = cx + cw / 2
  const [ny, nf] = landscape ? [cy + 154, 96] : [cy + 156, 72]
  s.ink(s.bigFamily(d), big, mid, ny, nf, { a: "middle", max: cw - 18 })
  // The narrow portrait box takes the publisher on two lines.
  const publisher = landscape
    ? text(mid, cy + 38, 26, COMIC_INK, "PICTORIUM COMICS", { a: "middle", w: 700, ls: 2, max: cw - 30 })
    : text(mid, cy + 34, 23, COMIC_INK, "PICTORIUM", { a: "middle", w: 700, ls: 1, max: cw - 30 }) +
      text(mid, cy + 60, 23, COMIC_INK, "COMICS", { a: "middle", w: 700, ls: 4, max: cw - 30 })
  const issue = publisher +
    `<path d="M${cx + 12} ${cy + (landscape ? 52 : 74)}H${cx + cw - 12}" stroke="${COMIC_INK}" stroke-width="4"/>` +
    text(mid, ny, nf, COMIC_RED, big, { a: "middle", w: 700, max: cw - 18 }) +
    rankLabel(s, d, mid - (d.rank?.trend ? 11 : 0), cy + ch - 18, 22, COMIC_INK, "middle", cw - (d.rank?.trend ? 46 : 18)) +
    (!d.rank && head.score ? `<g transform="translate(${mid - 26} ${cy + ch - (landscape ? 16 : 14)}) scale(${landscape ? 0.55 : 0.72})">${sourceMark({ ...head.score, votes: undefined }, 0, 0, COMIC_INK)}</g>` : "")

  let star16 = ""
  let score = ""
  if (burst) {
    const [bx, by] = [art.x + art.w - 104, art.y + 104]
    const points = Array.from({ length: 32 }, (_, i) => {
      const a = (i * Math.PI) / 16
      const r = i % 2 ? 80 : 108
      return `${(bx + r * Math.cos(a)).toFixed(1)},${(by + r * Math.sin(a)).toFixed(1)}`
    })
    star16 = `<polygon points="${points.join(" ")}" fill="${COMIC_RED}" stroke="${COMIC_INK}" stroke-width="6"/>`
    const mark = await markOn(burst, false)
    s.part("separate", bx - 80, by - 80, 160, 160)
    score = `<g transform="translate(${bx - 21} ${by - 10}) scale(0.72)">${sourceMark({ ...mark, votes: undefined }, 0, 0, "#fff")}</g>` +
      text(bx, by + 46, 60, COMIC_YELLOW, burst.text, { a: "middle", w: 700, max: 130 }) +
      (burst.votes ? text(bx, by + 68, 20, "#fff", burst.votes, { a: "middle", max: 100 }) : "")
  }

  // Strips at the foot of the cover: quality marks on black, award or "new" as the caption on white.
  let strips = ""
  let bottom = art.y + art.h - 22
  if (markCount(s.input) > 0) {
    strips += `<rect x="${art.x + 24}" y="${bottom - 64}" width="${art.w - 48}" height="64" fill="${COMIC_INK}"/>` + (await logoLine(s, art.x + art.w / 2, bottom - 32, art.w - 80))
    bottom -= 92
  }
  if (d.tag) {
    // Stuck on slightly askew, like a caption pasted onto the cover.
    const tilt = `rotate(-2 ${art.x + art.w / 2} ${bottom - 36})`
    const before = s.preTag.length
    const words = tagText(s, d.tag, art.x + art.w / 2, bottom - 22, 36, COMIC_INK, { a: "middle", ls: 2, max: art.w - 90 })
    strips += s.input.pre ? words : `<g transform="${tilt}">${box(art.x + 24, bottom - 72, art.w - 48, 72, "#fff", 6)}${words}</g>`
    // The "filo" style is a rule across the whole poster: it stays level.
    if (s.input.pre && s.input.pre.style !== "filo") s.preTag = `${s.preTag.slice(0, before)}<g transform="${tilt}">${s.preTag.slice(before)}</g>`
  }

  const foot = landscape
    ? metaLine(s, rest, cx + cw / 2, 614, 34, PAPER_INK, PAPER_SOFT, max, "middle", COMIC_RED)
    : metaLine(s, rest, DW / 2, 1114, 34, PAPER_INK, PAPER_SOFT, max, "middle", COMIC_RED)
  s.svg(issue + star16 + score + strips + foot)
}

const SCENES: Record<SceneInput["layout"], Scene> = { player, museo, trittico, arco, manifesto, "manifesto-light": manifesto, pellicola, francobollo, strappo, vinile, albo, halloween, christmas }

/** Renders the finished scene as opaque RGB pixels at canvas size. */
export async function renderSceneLayout(input: SceneInput): Promise<RawImage & { readonly parts: Partial<Record<BadgeGeometryFamily, BadgeGeometryBox>> }> {
  const stage = input.landscape ? new Stage(input, 1168, 657) : new Stage(input, 760, 1140)
  const paper = input.layout === "albo" || input.layout === "museo" || input.layout === "francobollo" || input.layout === "strappo" || input.layout === "christmas"
  const [data, palette, logo] = await Promise.all([
    sceneData(input, paper),
    scenePalette(input.artwork, input.accent),
    prepareTitleLogo(input.titleLogo, input.titleLogoSrc, paper ? "paper" : input.layout === "halloween" ? "orange" : "dark"),
  ])
  await SCENES[input.layout](stage, data, palette, logo)
  const scene = await stage.flatten()
  const px = (v: number) => Math.round(v * stage.k)
  const parts = Object.fromEntries(Object.entries(stage.parts).map(([family, b]) => [family, { left: px(b.left), top: px(b.top), w: px(b.w), h: px(b.h) }]))
  if (!input.pre) return { ...scene, parts }
  const { width: w, height: h } = input
  const toned = input.pre.gray ? await greyRgb(scene) : scene
  if (!stage.preTag) return { ...toned, parts }
  const tag = await renderSVG(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${stage.DW} ${stage.DH}" preserveAspectRatio="none">${stage.preTag}</svg>`, w)
  return { ...(await pixels(fromRaw(toned).composite([{ input: tag, left: 0, top: 0 }]).removeAlpha())), parts }
}
