/**
 * Resa "Icona" del logo network (`netStyle=icon`): il marchio dentro un
 * riquadro arrotondato con la STESSA area del logo classico (3600 px² a 500 di
 * larghezza), così scala, cornici e posizionamento restano invariati.
 *
 * Colore del riquadro: tabella marchi > colore dominante del logo > quasi nero.
 * I marchi multicolore o con fondo proprio tengono i colori originali
 * (`ORIGINAL_ART`); gli altri diventano una sagoma bianca (scura sui riquadri
 * chiari).
 */

/** "curated" = icona fatta a mano, "bundled" = logo locale, "tmdb" = logo remoto. */
export type NetworkIconSource = "curated" | "bundled" | "tmdb"

type Rgb = readonly [number, number, number]

const DARK: Rgb = [20, 20, 24]
const LIGHT: Rgb = [245, 245, 247]
const INK: Rgb = [18, 18, 22]
const WHITE: Rgb = [255, 255, 255]

/** Lato del riquadro a 500 px di larghezza: √3600, l'area dei loghi classici. */
const ICON_SIDE_AT_500 = 60

/** Colori noti dei marchi i cui file sono bianchi o senza tinta dominante. */
export const NETWORK_ICON_COLORS: Readonly<Record<string, Rgb>> = {
  netflix: DARK,
  prime: [26, 132, 255],
  disney: [12, 40, 110],
  paramount: [0, 84, 230],
  rai: [0, 0, 153],
  sky: [0, 120, 85],
  mediaset: [20, 40, 120],
  tubi: [90, 20, 190],
  cbs: [0, 60, 150],
  warner: [10, 22, 70],
  universal: [18, 38, 74],
  lucasfilm: [14, 50, 36],
  pixar: [60, 120, 180],
  ghibli: [20, 130, 200],
  nbc: DARK,
  studiocanal: WHITE,
  dg_cinema: DARK,
  dc: LIGHT,
  bigtalk: LIGHT,
  batinthesun: DARK,
  gracie: [0, 0, 0],
  anton: LIGHT,
  filmauro: [228, 21, 42],
  bbc: DARK,
  discovery_plus: [2, 23, 116],
  argos: DARK,
  bones: DARK,
  bellanova: DARK,
  paramount_showtime: DARK,
  toei_animation: DARK,
}

/** Marchi che perderebbero senso come sagoma piena: colori originali. */
const ORIGINAL_ART: ReadonlySet<string> = new Set([
  "peacock", "century", "discovery_plus", "warner", "tubi", "netflix", "marvel", "dc", "nbc", "bbc", "sky_cinema", "bandai", "studiocanal",
  "dg_cinema", "bigtalk", "batinthesun", "horrorsection", "gracie", "deseo",
  "anton", "comix_wave", "filmauro", "next_ent", "real_time",
  "argos", "bones", "bellanova", "paramount_showtime", "toei_animation",
])

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: Rgb, b: Rgb): number {
  const x = luminance(a)
  const y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Colore che si perde su un poster scuro (per i grigi la soglia è più alta). */
function isDark(c: Rgb): boolean {
  return luminance(c) < (Math.max(...c) - Math.min(...c) < 45 ? 0.12 : 0.085)
}

/** Settore di tinta da 30° (0–11); null = pixel senza colore. */
function hueBin(r: number, g: number, b: number): number | null {
  const max = Math.max(r, g, b)
  const delta = max - Math.min(r, g, b)
  if (delta < 45 || delta / max < 0.3) return null
  const hue = max === r ? ((g - b) / delta + 6) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  return Math.floor(hue * 2)
}

const hueDistance = (a: number, b: number) => Math.min(Math.abs(a - b), 12 - Math.abs(a - b))

interface LogoStats {
  /** Media dei pixel della tinta più diffusa; null = logo senza colore. */
  dominant: Rgb | null
  /** Quota di pixel opachi: vicino a 1 = logo con fondo pieno. */
  fill: number
  luminance: number
  /** Quote di pixel opachi quasi bianchi e scuri (persi su un poster scuro). */
  white: number
  dark: number
  /** Quota dei pixel colorati lontani (oltre 60°) dalla tinta dominante. */
  otherHues: number
}

/** `data` = RGBA raw. Esportata per i test. */
export function logoStats(data: Uint8Array): LogoStats {
  const hues = new Map<number, [number, number, number, number]>()
  let opaque = 0
  let chromatic = 0
  let lum = 0
  let white = 0
  let dark = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue
    opaque++
    const r = data[i], g = data[i + 1], b = data[i + 2]
    lum += luminance([r, g, b])
    if (isDark([r, g, b])) dark++
    if (Math.min(r, g, b) > 225) white++
    const bin = hueBin(r, g, b)
    if (bin === null) continue
    chromatic++
    const sum = hues.get(bin) ?? [0, 0, 0, 0]
    sum[0]++
    sum[1] += r
    sum[2] += g
    sum[3] += b
    hues.set(bin, sum)
  }
  const stats = { fill: opaque / Math.max(1, data.length / 4), luminance: lum / Math.max(1, opaque), white: white / Math.max(1, opaque), dark: dark / Math.max(1, opaque) }
  if (!opaque || chromatic / opaque < 0.12) return { dominant: null, otherHues: 0, ...stats }
  const [top, [n, r, g, b]] = [...hues.entries()].sort((a, c) => c[1][0] - a[1][0])[0]
  let far = 0
  for (const [bin, [count]] of hues) if (hueDistance(bin, top) > 2) far += count
  return { dominant: [Math.round(r / n), Math.round(g / n), Math.round(b / n)], otherHues: far / chromatic, ...stats }
}

/**
 * Loghi TMDB pensati per fondo bianco: le parti nere o blu notte diventano
 * bianche, i colori vivi restano. Si decide per macchia intera: quella
 * circondata da altri colori (contorno, ombra, fondo di una scritta bianca)
 * resta scura, altrimenti si fonderebbe. Un logo a fondo pieno non cambia.
 */
export async function lightenDarkInk(png: Buffer): Promise<Buffer> {
  const sharp = (await import("sharp")).default
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { dark, dominant, fill, white } = logoStats(data)
  if (dark < 0.02 || fill > 0.85) return png
  // Nero con sfumature di grigio, senza altri colori: tutto bianco.
  const plain = !dominant && dark > 0.6 && white < 0.03
  // La tinta dominante si decide in blocco: sfumature e bordi non si spezzano.
  const mainBin = dominant && hueBin(...dominant)
  const mainDark = !!dominant && isDark(dominant)
  const { width, height } = info
  const EMPTY = 0, COLOR = 1, DARK_INK = 2, SEEN = 3
  const kind = new Uint8Array(width * height)
  for (let p = 0; p < kind.length; p++) {
    if (data[p * 4 + 3] < 40) continue
    const c: Rgb = [data[p * 4], data[p * 4 + 1], data[p * 4 + 2]]
    const bin = hueBin(...c)
    const main = bin !== null && mainBin !== null && hueDistance(bin, mainBin) <= 1
    kind[p] = plain || (main ? mainDark : isDark(c)) ? DARK_INK : COLOR
  }
  for (let start = 0; start < kind.length; start++) {
    if (kind[start] !== DARK_INK) continue
    const blob = [start]
    kind[start] = SEEN
    let edge = 0
    let touching = 0
    for (let k = 0; k < blob.length; k++) {
      const p = blob[k]
      const x = p % width
      for (const n of [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width]) {
        const next = n < 0 || n >= kind.length ? EMPTY : kind[n]
        if (next === DARK_INK) {
          kind[n] = SEEN
          blob.push(n)
        } else if (next !== SEEN) {
          edge++
          if (next === COLOR) touching++
        }
      }
    }
    if (touching > edge * 0.35) continue
    for (const p of blob) data.fill(255, p * 4, p * 4 + 3)
  }
  return sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer()
}

/** Colori di riquadro e marchio. `ink: null` = colori originali del logo. */
export function networkIconColors(networkKey: string, source: NetworkIconSource, stats: LogoStats): { tile: Rgb; ink: Rgb | null } {
  const known = NETWORK_ICON_COLORS[networkKey]
  // Loghi TMDB: forma ignota. Pieni (fondo proprio) = mai ridotti a sagoma.
  if (source === "curated" || (source === "bundled" ? ORIGINAL_ART.has(networkKey) : stats.fill > 0.7)) {
    return { tile: known ?? (stats.luminance > 0.2 ? DARK : LIGHT), ink: null }
  }
  // Loghi TMDB con bianco dentro il colore (la "2" di ZDF): come sagoma la
  // parte bianca sparirebbe. Fondo chiaro se c'è anche dello scuro da leggere.
  if (source === "tmdb" && stats.white > 0.03 && (stats.dominant || stats.dark > 0.05)) {
    return { tile: known ?? (stats.dark > 0.05 ? LIGHT : DARK), ink: null }
  }
  // Loghi TMDB multicolore: i colori sono il marchio.
  if (source === "tmdb" && stats.otherHues > 0.15) return { tile: known ?? DARK, ink: null }
  let tile: Rgb = known ?? stats.dominant ?? DARK
  if (luminance(tile) > 0.45) return { tile, ink: INK }
  while (contrast(tile, WHITE) < 3) tile = [tile[0] * 0.94, tile[1] * 0.94, tile[2] * 0.94]
  return { tile: [Math.round(tile[0]), Math.round(tile[1]), Math.round(tile[2])], ink: WHITE }
}

export async function drawNetworkIcon(
  file: Buffer,
  networkKey: string,
  source: NetworkIconSource,
  pw: number,
): Promise<{ png: Buffer; w: number; h: number }> {
  const sharp = (await import("sharp")).default
  const side = Math.max(16, Math.round((ICON_SIDE_AT_500 * pw) / 500))
  const meta = await sharp(file).metadata()
  // SVG piccoli: densità alta quanto basta, per non ingrandire un raster sfocato.
  const density = meta.format === "svg" ? Math.min(2400, Math.max(72, Math.ceil((72 * side * 2) / (meta.width || 100)))) : 72
  const art = await sharp(file, { density })
    .resize(side * 2, side * 2, { fit: "inside" })
    .ensureAlpha()
    .png()
    .toBuffer()
  // Il margine trasparente del file rimpicciolirebbe il marchio nel riquadro.
  const { data: trimmed, info } = await sharp(art)
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 })
    .png()
    .toBuffer({ resolveWithObject: true })
    .catch(() => sharp(art).png().toBuffer({ resolveWithObject: true }))
  const stats = logoStats(await sharp(trimmed).raw().toBuffer())
  const { tile, ink } = networkIconColors(networkKey, source, stats)

  const aspect = info.width / info.height
  // Icona curata con sfondo (anche già arrotondata: ~4% di angoli vuoti) =
  // riempie il riquadro, come i loghi già quadrati e pieni; ogni altro
  // marchio respira al suo interno.
  const fullBleed = ink === null && stats.fill > (source === "curated" ? 0.9 : 0.98) && aspect > 0.9 && aspect < 1.1
  const box = fullBleed ? side : Math.round(side * (aspect > 2 ? 0.86 : aspect > 1.3 ? 0.76 : 0.66))
  const resized = sharp(trimmed).resize(box, box, { fit: fullBleed ? "cover" : "inside" })
  const mark = await (fullBleed
    ? resized.composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}"><rect width="${side}" height="${side}" rx="${side * 0.22}"/></svg>`), blend: "dest-in" }])
    : resized).png().toBuffer({ resolveWithObject: true })
  const inked = ink
    ? await sharp({ create: { width: mark.info.width, height: mark.info.height, channels: 4, background: { r: ink[0], g: ink[1], b: ink[2], alpha: 1 } } })
        .composite([{ input: mark.data, blend: "dest-in" }])
        .png()
        .toBuffer()
    : source === "tmdb" && tile === DARK ? await lightenDarkInk(mark.data) : mark.data

  // Stessa ombra (e stesso margine di tela) dei loghi classici.
  const blur = Math.max(2, Math.round((3 * pw) / 380))
  const dy = Math.max(1, Math.round((2 * pw) / 380))
  const pad = blur + 1
  const w = side + pad * 2
  const h = side + pad * 2 + dy
  const rx = side * 0.22
  const rect = (extra: string, inset = 0) =>
    `<rect x="${pad + inset}" y="${pad + inset}" width="${side - inset * 2}" height="${side - inset * 2}" rx="${rx}" ${extra}/>`
  const svg = (body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)
  const shadow = await sharp(svg(`<g transform="translate(0 ${dy})">${rect('fill="#000" fill-opacity=".55"')}</g>`)).blur(blur).png().toBuffer()
  const base = svg(
    `<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".14"/><stop offset="1" stop-color="#000" stop-opacity=".16"/></linearGradient></defs>` +
      rect(`fill="rgb(${tile.join(",")})"`) +
      rect('fill="url(#g)" stroke="#fff" stroke-opacity=".2"', 0.5),
  )
  const png = await sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      { input: shadow },
      { input: base },
      {
        input: inked,
        left: pad + Math.round((side - mark.info.width) / 2),
        top: pad + Math.round((side - mark.info.height) / 2),
      },
    ])
    .png()
    .toBuffer()
  return { png, w, h }
}
