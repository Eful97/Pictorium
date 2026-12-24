import sharp, { type OverlayOptions, type Raw, type Sharp } from "sharp"
import { escSvg, estimateTextWidth, fontFamilyFor } from "./badge-svg/core"
import type { FreshMetaRow } from "./fresh-layout"
import { qualityMarkAspect, qualityMarkIconPath, qualityMarkLabel, qualityMarkMode } from "./quality-badge-pack"
import { loadQualityAssetDataUri, loadQualityIconSvg } from "./quality-badges"
import { loadSeparateRatingLogoForPlate } from "./separate-rating-renderer"
import { cacheGet, cacheSet } from "./cache"
import { createPromiseLru } from "./promise-lru"
import { renderSVG, renderSVGPixels } from "./svg-badge"
import type { SceneLayout } from "./types"

/**
 * Whole-poster "scene" layouts (`layout=player|museo|trittico|arco|manifesto|
 * pellicola`): fixed compositions that work with and without a chart rank.
 * They replace the standard chrome entirely, so badge styles, positions and
 * the bottom blur do not apply; content toggles do.
 *
 * Coordinates live on a design grid (760x1140 portrait, 1168x657 landscape)
 * scaled to the canvas in one place.
 */
export interface SceneInput {
  readonly layout: SceneLayout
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
}

const INK = "#15120e"
const GOLD = "#FCD34D"
const MAX_RATINGS = 5

interface Palette { deep: string; dark: string; mid: string; light: string }
interface TextOpts { w?: number; ls?: number; a?: "start" | "middle" | "end"; max?: number; op?: number }
interface Rating { text: string; icon: { uri: string; w: number; h: number } | null; star: boolean }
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
    light: fromHsl(h, Math.min(0.8, s + 0.15), 0.74),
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
  })
  return { svg, w: cx - x }
}

/** Ratings inside `max`: one line, or two when four or more would get too small. */
function ratingBlock(ratings: readonly Rating[], max: number, fs: number, fill: string, starFill: string) {
  const line = (r: readonly Rating[]) => ratingUnits(r, 0, 0, fs, fill, starFill)
  const half = Math.ceil(ratings.length / 2)
  const lines = ratings.length > 3 && line(ratings).w > max * 1.25 ? [line(ratings.slice(0, half)), line(ratings.slice(half))] : [line(ratings)]
  const k = Math.min(1, max / Math.max(1, ...lines.map((l) => l.w)))
  return {
    lines: lines.length,
    draw: (x: number, y: number, a: "start" | "end" = "start") =>
      lines.map((l, i) => `<g transform="translate(${a === "end" ? x - l.w * k : x} ${y + i * fs * 1.2}) scale(${k})">${l.svg}</g>`).join(""),
  }
}

/** True when genre, year and scores need two lines to stay readable inside `max`. */
function metaWraps(d: SceneData, fs: number, max: number): boolean {
  const words = [d.genre, d.year].filter(Boolean).reduce((w, t) => w + width(t, fs, fs * 0.05) + fs * 0.6, 0)
  return words > 0 && words + ratingUnits(d.ratings, 0, 0, fs, "", "").w > max * 1.25
}

/** `GENRE  YEAR  ★ 8.2` on one line, shrunk as a unit to `max`; the scores go on a line of their own when it would get too small. */
function metaLine(d: SceneData, x: number, y: number, fs: number, c1: string, c2: string, max: number, align: "start" | "middle" = "start", starFill = GOLD): string {
  if (metaWraps(d, fs, max)) {
    return metaLine({ ...d, ratings: [] }, x, y - fs * 1.25, fs, c1, c2, max, align, starFill) + metaLine({ ...d, genre: "", year: "" }, x, y, fs, c1, c2, max, align, starFill)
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
    if (d.ratings.length > 0) {
      if (cx > x0) cx += gap
      const u = ratingUnits(d.ratings, cx, y, size, c1, starFill)
      svg += u.svg
      cx += u.w
    }
    return { svg, w: cx - x0 }
  }
  const natural = build(fs, 0).w
  const size = natural > max ? (fs * max) / natural : fs
  return build(size, align === "middle" ? x - Math.min(natural, max) / 2 : x).svg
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
      const w = Math.min(cap, h * art.ratio)
      const ih = w / art.ratio
      return { w, draw: (x, y) => `<image x="${x}" y="${y + (h - ih) / 2}" width="${w}" height="${ih}" href="${art.uri}"/>` }
    }),
    ...(age ? [boxed(age)] : []),
  ]
}

/** Quality logos on one centred line, shrunk to `max`. */
async function logoLine(input: SceneInput, cx: number, y: number, max: number): Promise<string> {
  const gap = 20
  const items = await markItems(input, 40, 92)
  const total = items.reduce((w, i) => w + i.w, gap * (items.length - 1))
  const k = Math.min(1, max / Math.max(1, total))
  let x = 0
  const svg = items.map((i) => { const part = i.draw(x, -20); x += i.w + gap; return part }).join("")
  return `<g transform="translate(${cx - (total * k) / 2} ${y}) scale(${k})">${svg}</g>`
}

/** Quality logos in the top right corner of `box`: one line, wrapping inside `max`. `drop` leaves room for a tag above. */
async function logoRow(input: SceneInput, box: Box, max: number, drop = 0): Promise<string> {
  const count = markCount(input)
  if (count === 0) return ""
  const [h, cap, gap] = count <= 3 ? [46, 104, 20] : [38, 88, 18]
  const items = await markItems(input, h, cap)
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
function rankLabel(d: SceneData, x: number, y: number, fs: number, fill: string, a: "start" | "middle" | "end", max: number): string {
  if (!d.rank) return ""
  const size = fitSize(d.rank.label, fs, 3, max)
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

// Right edge of the big Manifesto number, in design units. It depends on the
// characters only, and the possible numbers are few (ranks, scores, years).
const inkRightMemo = createPromiseLru<number>(1024)

class Stage {
  private readonly layers: Promise<OverlayOptions>[] = []
  readonly k: number
  constructor(readonly input: SceneInput, readonly DW: number, readonly DH: number) {
    this.k = input.width / DW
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
    const { width: w, height: h } = this.input
    this.push(renderSVGPixels(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${this.DW} ${this.DH}" preserveAspectRatio="none">${body}</svg>`, w)
      .then((r) => ({ input: r.data, raw: { width: r.width, height: r.height, channels: 4 }, premultiplied: true, left: 0, top: 0 })))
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
  fit(png: Buffer | null, x: number, y: number, w: number, h: number, ax: number, ay: number): Promise<number> {
    if (!png) return Promise.resolve(y + h)
    const layer = pixels(sharp(png).resize(this.px(w), this.px(h), { fit: "inside" })).then(({ data, info }) => ({
      input: data,
      raw: info,
      left: Math.round(x * this.k + (this.px(w) - info.width) * ax),
      top: Math.round(y * this.k + (this.px(h) - info.height) * ay),
    }))
    this.push(layer)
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

/** Trimmed title logo; near-black ink turns white because every scene sets it on a dark ground. */
async function prepareTitleLogo(png: Buffer | null, src?: string | null): Promise<Buffer | null> {
  if (!png) return null
  const key = src ? `scene-logo:${src}` : null
  const cached = key ? cacheGet<Buffer>(key) : null
  if (cached) return cached
  try {
    // Decoded once here: `trim` on the encoded file would decode it twice.
    const { data, info } = await fromRaw(await pixels(sharp(png).ensureAlpha().toColourspace("srgb"))).trim().raw().toBuffer({ resolveWithObject: true })
    let lum = 0
    let alpha = 0
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3]
      lum += a * (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2])
      alpha += a
    }
    if (alpha === 0) return null
    if (lum / alpha < 45) for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 255
    const out = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png({ compressionLevel: 1 }).toBuffer()
    if (key) cacheSet(key, out, ["poster-extract"], LOGO_CACHE_TTL)
    return out
  } catch {
    return png
  }
}

async function sceneData(input: SceneInput, plateLight: boolean): Promise<SceneData> {
  const ratingRows = input.rows.filter((r) => r.kind === "rating" || r.kind === "separate" || r.kind === "custom").slice(0, MAX_RATINGS)
  const ratings = await Promise.all(ratingRows.map(async (r): Promise<Rating> => {
    const logo = r.source ? await loadSeparateRatingLogoForPlate(r.source, 48, plateLight).catch(() => null) : null
    return {
      text: r.source && !logo ? `${r.text} ${r.source.toUpperCase()}` : r.text,
      star: r.star,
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
  s.svg(`<defs><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="20"/></filter></defs><rect x="${x}" y="${y + 16}" width="${w}" height="${h}" rx="40" fill="#000" fill-opacity="0.6" filter="url(#s)"/>`)
  s.art(x, y, w, h, landscape ? "subject" : "top", `<rect width="${w}" height="${h}" rx="40" fill="#fff"/>`)
  if (network) {
    s.svg(`<defs>${vShade("t", "#000", 0.5, 0)}<clipPath id="c"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="40"/></clipPath></defs><rect x="${x}" y="${y}" width="${w}" height="150" fill="url(#t)" clip-path="url(#c)"/>`)
    s.fit(network.png, x + 28, y + 24, 170, 50, 0, 0.5)
  }
  if (landscape) s.fit(logo, ix, d.rank ? 200 : 130, iw, 190, 0, d.rank ? 0.5 : 1)
  else s.fit(logo, ix, 790, d.rank ? 410 : iw, d.tag ? 130 : 160, 0, 0.5)
  const share = d.ratings.length > 0 && s.input.scoreShare != null ? Math.min(1, Math.max(0, s.input.scoreShare)) : null
  const uw = Math.min(units.w, wraps ? iw : iw * 0.55)
  const us = units.w > 0 ? uw / units.w : 1
  s.svg(
    (share === null ? "" :
      `<rect x="${ix}" y="${bar}" width="${iw}" height="10" rx="5" fill="#fff" fill-opacity="0.28"/><rect x="${ix}" y="${bar}" width="${iw * share}" height="10" rx="5" fill="${c.light}"/><circle cx="${ix + iw * share}" cy="${bar + 5}" r="15" fill="#fff"/>`) +
    text(ix, bar + 66, 36, "#fff", words, { ls: 2, max: wraps ? iw : iw - uw - 24 }) +
    `<g transform="translate(${wraps ? ix : ix + iw - uw} ${bar + (wraps ? 116 : 66)}) scale(${us})">${units.svg}</g>` +
    (d.rank
      ? (landscape
        ? text(ix, 160, 116, "#fff", `#${d.rank.n}`, { w: 700 }) + rankLabel(d, ix + width(`#${d.rank.n}`, 116) + 18, 158, 30, c.light, "start", 160)
        : text(ix + iw, 890, 116, "#fff", `#${d.rank.n}`, { w: 700, a: "end", max: 170 }) + rankLabel(d, ix + iw, 934, 24, c.light, "end", 150))
      : text(ix, landscape ? 400 : bar - 26, 30, c.light, d.tag, { ls: 2, max: iw })) +
    await logoRow(s.input, { x, y, w, h, rx: 40 }, w - 226),
  )
}

/** Framed print on cream paper with a museum caption. */
const museo: Scene = async (s, d, _c, logo) => {
  const { landscape, network } = s.input
  const [x, y, w, h] = landscape ? [48, 48, 740, 561] : [74, 74, 612, 812]
  s.svg(`<defs><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F6F1E7"/><stop offset="1" stop-color="#E9E0CF"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#p)"/><rect x="${x - 14}" y="${y - 14}" width="${w + 28}" height="${h + 28}" fill="#fff"/><path d="M${x - 14} ${y + h + 14}V${y - 14}H${x + w + 14}" fill="none" stroke="#000" stroke-opacity="0.28" stroke-width="3"/>`)
  s.art(x, y, w, h, landscape ? "subject" : "centre")
  s.svg(`<defs>${vShade("v", "#000", 0, 0.8)}${vShade("t", "#000", 0.5, 0)}</defs><rect x="${x}" y="${y + h - 330}" width="${w}" height="330" fill="url(#v)"/>${network ? `<rect x="${x}" y="${y}" width="${w}" height="130" fill="url(#t)"/>` : ""}`)
  if (network) s.fit(network.png, x + 24, y + 22, 170, 50, 0, 0.5)
  s.fit(logo, x + (w - 460) / 2, y + h - 214, 460, 180, 0.5, 1)
  const cx = landscape ? 834 : x - 10
  const cw = landscape ? 286 : d.rank || d.tag ? 330 : w + 20
  const scores = ratingBlock(d.ratings, cw, 34, "#1d1812", "#B8862D")
  const by = landscape ? 420 : scores.lines > 1 ? 966 : 984
  s.svg(
    text(cx, by, 46, "#1d1812", d.genre, { ls: 3, max: cw }) +
    text(cx, by + 50, 32, "#6d6252", d.year, { ls: 2, w: 400, max: cw }) +
    scores.draw(cx, by + (scores.lines > 1 ? 98 : 105)) +
    (landscape
      ? (d.rank
        ? text(cx - 4, 190, 170, "#1d1812", d.rank.n, { w: 700, max: cw }) + rankLabel(d, cx, 236, 28, "#6d6252", "start", cw - 40)
        : text(cx, 90, 34, "#8a6a2a", d.tag, { ls: 2, max: cw }))
      : (d.rank
        ? text(x + w + 10, 1048, 138, "#1d1812", d.rank.n, { w: 700, a: "end", max: 250 }) + rankLabel(d, x + w + 10, 1092, 26, "#6d6252", "end", 220)
        : text(x + w + 10, 984, 34, "#8a6a2a", d.tag, { ls: 2, a: "end", max: 270 }))) +
    await logoRow(s.input, { x, y, w, h, rx: 0 }, w - 226),
  )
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
  if (network) s.fit(network.png, g * 2 + pw + (pw - 160) / 2, spans[1][0] + 20, 160, 48, 0.5, 0.5)
  const base = landscape ? 566 : 1030
  const logoTop = await s.fit(logo, (DW - 600) / 2, base - 170, 600, metaWraps(d, 40, DW - 60) ? 122 : 170, 0.5, 1)
  s.svg(
    (d.rank ? text(g + 22, spans[0][0] + 118, 110, "#fff", d.rank.n, { w: 700, max: pw - 44 }) + rankLabel(d, g + 24, spans[0][0] + 156, 24, "#fff", "start", pw - 70) : text(DW / 2, logoTop - 20, 30, c.light, d.tag, { a: "middle", ls: 2, max: DW - 120 })) +
    metaLine(d, DW / 2, landscape ? 622 : 1098, 40, "#fff", c.light, DW - 60, "middle") +
    await logoRow(s.input, { x: g + 2 * (pw + g), y: spans[2][0], w: pw, h: spans[2][1], rx: 18 }, pw - 36),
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
    s.svg(`<defs>${vShade("v", "#000", 0, 0.75)}</defs><rect x="${x}" y="${y + h - sh}" width="${w}" height="${sh}" fill="url(#v)"/>${await logoLine(s.input, x + w / 2, y + h - 46, w - 48)}`)
  }
  if (network) s.fit(network.png, x + (w - 170) / 2, y + h - (marks ? 138 : 76), 170, 50, 0.5, 0.5)
  if (landscape) {
    s.fit(logo, 56, 200, 470, 210, 0, 0.5)
    s.svg(
      metaLine(d, 56, metaWraps(d, 38, 470) ? 528 : 480, 38, "#fff", c.light, 470) +
      (d.rank ? text(54, 152, 116, c.light, d.rank.n, { w: 700 }) + rankLabel(d, 54 + width(d.rank.n, 116) + 18, 150, 28, "#fff", "start", 200) : text(56, 110, 30, c.light, d.tag, { ls: 2, max: 440 })),
    )
    return
  }
  s.fit(logo, (DW - 500) / 2, 884, 500, metaWraps(d, 38, DW - 80) ? 108 : 146, 0.5, 0.5)
  s.svg(
    metaLine(d, DW / 2, 1094, 38, "#fff", c.light, DW - 80, "middle") +
    (d.rank ? text(36, 132, 104, c.light, d.rank.n, { w: 700, max: 130 }) + rankLabel(d, 38, 166, 22, "#fff", "start", 110) : cornerTag(d.tag, 36, 62, c.light)),
  )
}

/** Tag in a tight corner: one word per line, so it stays legible beside the arch. */
function cornerTag(tag: string, x: number, y: number, fill: string): string {
  const words = tag.split(/\s+/).filter(Boolean)
  const lines = words.length <= 3 ? words : [words.slice(0, 2).join(" "), words.slice(2).join(" ")]
  return lines.map((l, i) => text(x, y + i * 32, 26, fill, l, { ls: 1.5, max: 175 - i * 28 })).join("")
}

/** Star or source logo that turns the big Manifesto number into a score, standing on `bottom`. */
function sourceMark(r: Rating, x: number, bottom: number, ink: string): string {
  if (r.star) return star(x + 28, bottom - 25, 30, ink)
  if (!r.icon) return ""
  const h = Math.min(48, (110 * r.icon.h) / r.icon.w)
  return `<image x="${x}" y="${bottom - h}" width="${(h * r.icon.w) / r.icon.h}" height="${h}" href="${r.icon.uri}"/>`
}

/** Swiss poster: one huge number, "#8" on a black band for a chart, the score with its source on a light one. */
const manifesto: Scene = async (s, d, c, logo) => {
  const { landscape, network } = s.input
  const { DW, DH } = s
  // Without a rank the number is the first score in its own scale, then the year.
  const big = d.rank ? `#${d.rank.n}` : d.ratings[0]?.text ?? d.year
  const score = d.rank ? undefined : d.ratings[0]
  const [ink, paper] = d.rank ? [c.light, INK] : [INK, c.light]
  const rest: SceneData = { ...d, ratings: d.rank ? d.ratings : d.ratings.slice(1), year: big === d.year && !d.rank ? "" : d.year }
  const [x, y] = landscape ? [400, 0] : [40, 300]
  const [w, h] = [DW - x, DH - y]
  s.svg(`<rect width="100%" height="100%" fill="${paper}"/>`)
  s.art(x, y, w, h, landscape ? "subject" : "top")
  s.svg(`<defs>${vShade("v", "#000", 0, 0.85)}${vShade("t", "#000", 0.5, 0)}</defs><rect x="${x}" y="${DH - 400}" width="${w}" height="400" fill="url(#v)"/>${network ? `<rect x="${x}" y="${y}" width="${w}" height="140" fill="url(#t)"/>` : ""}`)
  if (network) s.fit(network.png, x + 26, y + 24, 170, 50, 0, 0.5)
  s.fit(logo, x + (w - 520) / 2, DH - 248, 520, 200, 0.5, 1)
  const lines: string[] = []
  const colX = landscape ? 40 : DW - 40
  const a = landscape ? "start" as const : "end" as const
  const max = landscape ? 320 : 300
  const scores = ratingBlock(rest.ratings, max, 38, ink, ink)
  // Two lines of scores sit tighter, so the column still ends above the caption.
  const tight = !landscape && scores.lines > 1
  let ly = landscape ? (d.rank || score ? 404 : 370) : tight ? 80 : 92
  const push = (svg: string, step: number) => { lines.push(svg); ly += step }
  if (rest.genre) push(text(colX, ly, 44, ink, rest.genre, { a, w: 700, ls: 1, max }), tight ? 44 : 48)
  if (rest.year) push(text(colX, ly, 40, ink, rest.year, { a, w: 400, ls: 1, max }), tight ? 45 : 50)
  if (rest.ratings.length > 0) push(scores.draw(colX, ly, a), 0)
  const tag = d.tag ? Math.min(width(d.tag, 28, 2), 420) : 0
  // Beside the number, on its baseline: tells a chart position from a score.
  const number = text(32, 268, 262, ink, big, { w: 700, ls: -6, max: landscape ? 330 : 390 })
  const labelX = landscape ? 40 : (await s.inkRight(big, number, 340)) + 16
  const labelEnd = DW - 40 - (d.rank?.trend ? 44 : 0)
  s.svg(
    `<path d="M40 28H${landscape ? 360 : DW - 40}" stroke="${ink}" stroke-width="8"/>` +
    number +
    (landscape ? rankLabel(d, 40, 322, 40, ink, "start", 260) : rankLabel(d, labelX, 268, 40, ink, "start", Math.max(60, labelEnd - labelX))) +
    (score ? sourceMark(score, labelX, landscape ? 334 : 268, ink) : "") +
    lines.join("") +
    (tag ? `<rect x="${DW - tag - 64}" y="${y + 24}" width="${tag + 40}" height="50" fill="${ink}"/>${text(DW - 44, y + 59, 28, paper, d.tag, { a: "end", ls: 2, max: 420 })}` : "") +
    await logoRow(s.input, { x, y, w, h, rx: 0 }, w - 226, tag ? 66 : 0),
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
  if (network) s.fit(network.png, x + 26, y + 24, 170, 50, 0, 0.5)
  s.fit(logo, x + (w - 480) / 2, y + h - 230, 480, 190, 0.5, 1)
  const units = ratingUnits(d.ratings, 0, 0, 38, amber, amber)
  const marks = await logoRow(s.input, { x, y, w, h, rx: 14 }, w - 226)
  if (landscape) {
    const [ix, iw] = [836, 296]
    const scores = ratingBlock(d.ratings, iw, 38, amber, amber)
    s.svg(
      (d.rank ? text(ix, 220, 150, "#fff", d.rank.n, { w: 700, max: iw }) + rankLabel(d, ix, 264, 30, amber, "start", iw - 40) : text(ix, 130, 32, amber, d.tag, { ls: 2, max: iw })) +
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
  s.svg(
    (d.rank ? text(x + 4, 62, 38, amber, head, { ls: 2 }) + rankLabel(d, x + 4 + width(head, 38, 2) + 16, 62, 26, amber, "start", 220) : text(x + 4, 62, 32, amber, d.tag, { ls: 2, max: 400 })) +
    marks +
    text(DW / 2, 1018, 54, "#fff", d.genre, { a: "middle", ls: 6, max: w }) +
    `<g transform="translate(${DW / 2 - (total * k) / 2} 1090) scale(${k})">${units.svg}${d.year ? text(units.w > 0 ? units.w + 28 : 0, 0, 38, amber, d.year, { w: 400 }) : ""}</g>`,
  )
}

const SCENES: Record<SceneLayout, Scene> = { player, museo, trittico, arco, manifesto, pellicola }

/** Renders the finished scene as opaque RGB pixels at canvas size. */
export async function renderSceneLayout(input: SceneInput): Promise<RawImage> {
  const stage = input.landscape ? new Stage(input, 1168, 657) : new Stage(input, 760, 1140)
  const light = input.layout === "museo" || (input.layout === "manifesto" && !input.rank)
  const [data, palette, logo] = await Promise.all([
    sceneData(input, light),
    scenePalette(input.artwork, input.accent),
    prepareTitleLogo(input.titleLogo, input.titleLogoSrc),
  ])
  await SCENES[input.layout](stage, data, palette, logo)
  return stage.flatten()
}
