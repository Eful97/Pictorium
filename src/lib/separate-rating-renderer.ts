import { resizeBadgePng } from "./badge-redraw"
import fs from "node:fs"
import path from "node:path"
import sharp from "sharp"
import { escSvg, estimateTextWidth, fontFamilyFor, normalizeBadgeFont, satinPillStops, badgeDropShadow, genrePillHeight, notchMaterialSkin, notchPathD, wingedNotchPathD, notchStepPathD, TOP_SHADOW_FILTER, TOP_SHADOW_PAD, applyFillOpacity } from "./badge-svg-shared"
import { renderSVG } from "./svg-badge"
import { formatSeparateValue, MAX_SEPARATE_RATINGS } from "./ratings"
import { formatVoteCount } from "./rating-weights"
import { ratingIconKey } from "./rating-icon"
import type { BadgeFont, NotchMaterial, SeparateBottomVariant } from "./badge-styles"
import { notchMaterialOf, isRingBottomStyle, ringVoteVariantOf, type RingVoteVariant } from "./badge-styles"
import { BADGE_FRAME_REGISTRY } from "./badge-frame"
import {
  applyBadgeItemTransform,
  badgeItemTransform,
  isNeutralBadgeItemTransform,
  RATING_SLOT_MAX,
  ratingItemId,
  ratingSlotItemId,
  type BadgeItemTransform,
  type BadgeItemTransformMap,
} from "./badge-item-transforms"

/** Mappa fonte → asset logo (stesso riuso di RatingSourceIcon: metacriticuser→metacritic, filmwebcritics→filmweb). */
const SEPARATE_RATING_ICON_FILES: Record<string, string> = {
  imdb: "imdb.svg",
  tmdb: "tmdb.svg",
  seriesgraph: "seriesgraph.png",
  mdblist: "mdblist.svg",
  tomatoes: "tomatoes.svg",
  "tomatoes-rotten": "tomatoes-rotten.svg",
  popcorntime: "popcorntime.svg",
  "popcorntime-stale": "popcorntime-stale.svg",
  letterboxd: "letterboxd.svg",
  metacritic: "metacritic.svg",
  metacriticuser: "metacritic.svg",
  trakt: "trakt.svg",
  simkl: "simkl.svg",
  mal: "mal.svg",
  anilist: "anilist.svg",
  kitsu: "kitsu.svg",
  filmweb: "filmweb.svg",
  filmwebcritics: "filmweb.svg",
  rogerebert: "rogerebert.svg",
  tvmaze: "tvmaze.svg",
}

const RATINGS_DIR = path.join(process.cwd(), "public", "rating")

/**
 * Altezza minima del marchio per i provider il cui asset è un WORDMARK su più
 * righe (THE / MOVIE / DB): a `fs × 0.95` una pillola piccola (poster ~165px)
 * lo rende a 13px e le righe si fondono. Misurato sull'asset: sotto ~16px il
 * mark non è più riconoscibile.
 *
 * Il floor si applica SOLO quando il badge è piccolo: è ancorato alla stessa
 * soglia del lockup Dolby (`~20px` di cap) e resta inattivo sui poster grandi
 * (500px), dove il logo è già leggibile e allungare la pillola sposterebbe
 * l'intera colonna senza guadagno. Gli altri provider (una riga o sola icona)
 * restano invariati: il floor si applica a questa lista, mai a tutti.
 */
const WORDMARK_MIN_LOGO_HEIGHT = 16
/** Sotto questa altezza richiesta il wordmark è minacciato (badge piccolo). */
const WORDMARK_FLOOR_MAX_REQUESTED = 14
const WORDMARK_SOURCES: ReadonlySet<string> = new Set(["tmdb"])

function logoHeightFor(source: string, requested: number): number {
  if (!WORDMARK_SOURCES.has(source.toLowerCase())) return requested
  if (requested >= WORDMARK_FLOOR_MAX_REQUESTED) return requested
  return Math.max(requested, WORDMARK_MIN_LOGO_HEIGHT)
}

/**
 * Memo limitata (FIFO) dei raster deterministi dei marchi provider.
 *
 * `loadSeparateRatingLogo`/`loadRoundRatingLogo` sono pure rispetto a
 * (sorgente, altezza/diametro, polarità): gli asset sono file bundlati e la
 * ricetta è fissa, quindi lo stesso raster veniva ripagato per OGNI pill di una
 * colonna, per ogni riga bottom e a ogni iterazione del loop di shrink delle
 * icone Fresh. Il buffer è condiviso e i consumer lo leggono soltanto (embed
 * base64 / resize sharp): stessi byte, nessuna seconda rasterizzazione.
 *
 * Le chiavi sono limitate dalla lista asset fissa × le altezze prodotte dal
 * layout, più un tetto esplicito (eviction FIFO delete-first, stessa policy di
 * `textLogoBufferCache`/`autoFitCache`): la Map resta limitata per tutta la
 * vita del processo.
 */
const SEPARATE_LOGO_CACHE_MAX_ENTRIES = 200
const separateLogoCache = new Map<string, { png: Buffer; w: number; h: number }>()

/** Inserisce un raster riuscito rispettando il tetto FIFO; i miss non sono cachati. */
function cacheSeparateLogo(
  key: string,
  value: { png: Buffer; w: number; h: number } | null,
): { png: Buffer; w: number; h: number } | null {
  if (!value) return null
  if (separateLogoCache.size >= SEPARATE_LOGO_CACHE_MAX_ENTRIES) {
    const first = separateLogoCache.keys().next().value
    if (first) separateLogoCache.delete(first)
  }
  separateLogoCache.set(key, value)
  return value
}

/**
 * Ombra dedicata ai pill separati: più stretta della 3D standard dei badge
 * (dx=3, dy=3, blur 3.5) — su pill da ~40px con gap verticale di 5px
 * l'ombra standard sborda sul pill successivo e agli angoli sembra un
 * blocco squadrato. Con dy=2 + blur 2 l'estensione (~4px) resta nel gap.
 */
const SEPARATE_SHADOW_FILTER = badgeDropShadow("seps")

/**
 * Riserva perimetrale ORIZZONTALE per l'ombra `seps` della colonna rating
 * separati: il canvas non coincide più con l'inchiostro, le celle sono traslate
 * di `SEPARATE_SHADOW_PAD` e la bitmap cresce dello stesso valore per lato, così
 * il filtro (`x=-30% width=160%`) non viene tagliato dal bordo. Stessa idea di
 * `TOP_SHADOW_PAD` dei badge / della riga multi-rating (canvas = contenuto +
 * 2 × pad, corpo in un `<g translate>`): i box di item e slotGhosts sono
 * riportati in questo spazio (bitmap-relative), quindi il mapping dei consumer
 * (`sepLeft + item.left`, `sepTop + item.top`) resta corretto senza modifiche e
 * un'ancora simmetrica (centro colonna) non sposta un pixel.
 *
 * Solo orizzontale: verticalmente il canvas resta `totalH` perché i consumer
 * ancorano l'INTERA bitmap (colonna sotto il badge qualità) e i contratti pixel
 * esistenti misurano l'altezza della bitmap come span dell'inchiostro
 * (`separate-ratings-cap5` refSpan === stack.h, `separate-badge-scale` pillH
 * derivato da stack.h): un pad verticale richiede ancore caller + contratti
 * aggiornati, fuori da questo file. La stessa riserva per `bottom-pills` è
 * bloccata dai suoi contratti pixel (ancoraggio destro landscape ±8, margine
 * basso portrait ≤27, barra full-bleed w === width): follow-up.
 */
export const SEPARATE_SHADOW_PAD = 8

/** Gap verticale tra le pill dello stack. */
export const SEPARATE_STACK_GAP = 5

/**
 * Logo provider a colori brand originali (mai ricolorati, a differenza dei
 * loghi network). Ritorna null se l'asset manca o non rasterizza: la pill
 * viene skippata invece di rompere il render.
 */
export async function loadSeparateRatingLogo(source: string, targetH: number, value?: number): Promise<{ png: Buffer; w: number; h: number } | null> {
  const icon = ratingIconKey(source, value)
  const key = `column\u0000${icon}\u0000${targetH}`
  const cached = separateLogoCache.get(key)
  if (cached) return cached
  return cacheSeparateLogo(key, await buildSeparateRatingLogo(icon, targetH))
}

/**
 * Loghi con inchiostro NERO intrinseco nell'asset (non una scelta di
 * polarità): su una pillola scura il nero sparisce e resta solo la parte
 * colorata. La ricetta ricolora QUEI soli neri in bianco, lasciando intatti
 * i colori brand: nessun asset duplicato, stessa geometria/altezza.
 *
 * `rogerebert.svg` è l'unico caso: il pollice ha il contorno sabbia
 * (`#b99b68`) e il riempimento `#000`.
 */
const INK_OVERRIDE_LIGHT: Readonly<Record<string, readonly string[]>> = {
  rogerebert: ["#000", "#000000"],
}

/**
 * Variante del logo per una piastra SCURA: solo per le sorgenti di
 * `INK_OVERRIDE_LIGHT`, altrimenti identica a `loadSeparateRatingLogo` (stessa
 * cache, stessi byte). La chiave include la polarità perché il raster prodotto
 * qui è diverso.
 */
export async function loadSeparateRatingLogoForPlate(
  source: string,
  targetH: number,
  plateLight: boolean,
  value?: number,
): Promise<{ png: Buffer; w: number; h: number } | null> {
  const id = source.toLowerCase()
  const overrides = INK_OVERRIDE_LIGHT[id]
  if (plateLight || !overrides) return loadSeparateRatingLogo(source, targetH, value)
  const key = `column-dark\u0000${id}\u0000${targetH}`
  const cached = separateLogoCache.get(key)
  if (cached) return cached
  return cacheSeparateLogo(key, await buildSeparateRatingLogo(source, targetH, overrides))
}

/** Ricetta reale del raster (nessuna cache): pura rispetto agli input. */
async function buildSeparateRatingLogo(
  source: string,
  targetH: number,
  /** Fill sostituiti con l'inchiostro leggibile sulla piastra (vedi INK_OVERRIDE_LIGHT). */
  recolorInk?: readonly string[],
): Promise<{ png: Buffer; w: number; h: number } | null> {
  const filename = SEPARATE_RATING_ICON_FILES[source.toLowerCase()]
  if (!filename) return null
  const filePath = path.join(RATINGS_DIR, filename)
  if (!fs.existsSync(filePath)) return null
  try {
    let svgBuffer = await fs.promises.readFile(filePath)
    if (recolorInk && recolorInk.length > 0) {
      let svg = svgBuffer.toString("utf8")
      for (const fill of recolorInk) {
        svg = svg.split(`fill="${fill}"`).join('fill="#ffffff"')
      }
      svgBuffer = Buffer.from(svg)
    }
    const { data, info } = await sharp(svgBuffer, { density: 288 })
      .resize({ height: Math.max(2, targetH * 2) })
      .png()
      .toBuffer({ resolveWithObject: true })
    const w = Math.max(1, Math.round(info.width / 2))
    const h = Math.max(1, Math.round(info.height / 2))
    const png = await resizeBadgePng(data, w, h)
    return { png, w, h }
  } catch {
    return null
  }
}

/** Round marks for the container-free layouts; legacy brand assets stay untouched. */
async function loadRoundRatingLogo(
  source: string,
  diameter: number,
  monochrome: boolean,
  bottomLight: boolean,
  value?: number,
): Promise<{ png: Buffer; w: number; h: number } | null> {
  const id = ratingIconKey(source, value)
  // Chiave = tutti gli input che cambiano i byte del raster (sorgente,
  // diametro clampsato, mono/color, polarità della piastra).
  const key = `round\u0000${id}\u0000${Math.max(2, diameter)}\u0000${monochrome ? 1 : 0}\u0000${bottomLight ? 1 : 0}`
  const cached = separateLogoCache.get(key)
  if (cached) return cached
  return cacheSeparateLogo(key, await buildRoundRatingLogo(id, diameter, monochrome, bottomLight))
}

/** Ricetta reale del raster round (nessuna cache): pura rispetto agli input. */
async function buildRoundRatingLogo(
  id: string,
  diameter: number,
  monochrome: boolean,
  bottomLight: boolean,
): Promise<{ png: Buffer; w: number; h: number } | null> {
  const filename = SEPARATE_RATING_ICON_FILES[id]
  if (!filename) return null
  try {
    let svg = await fs.promises.readFile(path.join(RATINGS_DIR, filename), "utf8")
    // IMDb's existing asset includes a yellow rectangle. Keep only its letters
    // on the new round plate, without changing the column/bar/pill asset.
    if (id === "imdb") svg = svg.replace(/<use\b[^>]*xlink:href="#d1pwhf9wy2"[^>]*\/>/g, "")
    const d = Math.max(2, diameter)
    const naturalTomato = (id === "tomatoes" || id === "tomatoes-rotten") && !monochrome
    const inset = naturalTomato ? 0 : Math.round(d * 0.14)
    const glyphSize = Math.max(1, d - inset * 2)
    const { data, info } = await sharp(Buffer.from(svg), { density: 288 })
      .resize(glyphSize, glyphSize, { fit: "contain", background: "#00000000" })
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const tone = bottomLight ? 32 : 208
    if (monochrome) {
      // Preserve white countershapes (e.g. Metacritic's m) while all brand
      // colours become the same dark ink against the monochrome plate.
      for (let i = 0; i < data.length; i += 4) {
        const white = Math.min(data[i], data[i + 1], data[i + 2]) > 230
        const v = white ? tone : (bottomLight ? 208 : 32)
        data[i] = data[i + 1] = data[i + 2] = v
      }
    }
    const glyph = await sharp(data, { raw: info }).png().toBuffer()
    const plateColor = monochrome ? `rgb(${tone},${tone},${tone})` : id === "imdb" ? "#f6c700" : "#032541"
    const plate = `<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}">` +
      (naturalTomato ? "" : `<circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}" fill="${plateColor}"/>`) +
      `<image href="data:image/png;base64,${glyph.toString("base64")}" x="${inset}" y="${inset}" width="${glyphSize}" height="${glyphSize}"/></svg>`
    return { png: await renderSVG(plate, d), w: d, h: d }
  } catch {
    return null
  }
}

const brandColorCache = new Map<string, string | null>()

/**
 * Primary brand colour of a provider mark, extracted from its own asset: the
 * most frequent saturated, mid-light colour (greys, near-black and near-white
 * are ignored). Null when the asset has no such colour (caller falls back to
 * the score colour). Pure w.r.t. the asset file, cached per provider.
 */
async function brandPrimaryColor(source: string): Promise<string | null> {
  const id = source.toLowerCase()
  if (brandColorCache.has(id)) return brandColorCache.get(id) ?? null
  let result: string | null = null
  const filename = SEPARATE_RATING_ICON_FILES[id]
  if (filename) {
    try {
      const svg = await fs.promises.readFile(path.join(RATINGS_DIR, filename))
      const { data } = await sharp(svg, { density: 144 })
        .resize(64, 64, { fit: "contain", background: "#00000000" })
        .ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      const buckets = new Map<number, { n: number; r: number; g: number; b: number }>()
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 200) continue
        const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255
        const max = Math.max(r, g, b), min = Math.min(r, g, b)
        const l = (max + min) / 2
        const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1))
        if (l < 0.22 || l > 0.88 || sat < 0.4) continue
        const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4)
        const bk = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
        bk.n++; bk.r += data[i]; bk.g += data[i + 1]; bk.b += data[i + 2]
        buckets.set(key, bk)
      }
      let best: { n: number; r: number; g: number; b: number } | null = null
      for (const bk of buckets.values()) if (!best || bk.n > best.n) best = bk
      if (best && best.n >= 8) {
        const hex = (v: number) => Math.round(v / best!.n).toString(16).padStart(2, "0")
        result = `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`
      }
    } catch {
      result = null
    }
  }
  brandColorCache.set(id, result)
  return result
}

/** Ring geometry shared by the column (`rings`) and the bottom row (`bottom-rings`). */
function ringGeometry(fs: number) {
  const ringR = Math.round(fs * 1.25)
  const stroke = Math.max(3, Math.round(fs * 0.28))
  const ringD = 2 * (ringR + stroke + 1)
  // Round brand mark sitting inside the ring track.
  const logoD = Math.max(2, Math.round(2 * (ringR - stroke / 2) * 0.84))
  return { ringR, stroke, ringD, logoD }
}

/** Rendered height of the `bottom-rings` row (same font/scale/cap math as `renderSeparateRatingsBottom`): used to reserve space under a low title logo. */
export function bottomRingsRowHeight(pw: number, scalePct: number = 130, variant: RingVoteVariant | null = null): number {
  const baseFs = Math.round(Math.max(14 * pw / 380, 11))
  const scale = Number.isFinite(scalePct) ? Math.min(Math.max(Math.round(scalePct), 10), 200) : 130
  const fs = scale === 100 ? baseFs : Math.max(1, Math.round(baseFs * scale / 100))
  const g = ringGeometry(fs)
  const h = variant ? ringCellSize(variant, fs, g, "8.8", "inter").h : g.ringD
  return Math.min(h + SEPARATE_SHADOW_PAD * 2, Math.round(pw * 0.22))
}

/** One progress ring (score arc, no number) with the round provider mark inside. Plate polarity follows `light`. */
function ringMarkup(cx: number, cy: number, g: ReturnType<typeof ringGeometry>, value: number, light: boolean, logo: { png: Buffer; w: number; h: number }, brandArc: string | null): string {
  const circ = 2 * Math.PI * g.ringR
  const frac = Math.min(1, Math.max(0, value / 10))
  // L'arco prende il colore primario del marchio (estratto dal suo logo); se il
  // logo non ha un colore utilizzabile, ripiega sul colore per punteggio.
  const arc = ringArcColor(value, brandArc)
  const plate = light ? "rgba(255,255,255,0.82)" : "rgba(8,10,16,0.72)"
  const track = light ? "rgba(0,0,0,0.14)" : "rgba(255,255,255,0.18)"
  return (
    `<circle cx="${cx}" cy="${cy}" r="${g.ringR + g.stroke}" fill="${plate}" stroke="rgba(255,255,255,0.3)" stroke-width="1" filter="url(#seps)"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${g.ringR}" fill="none" stroke="${track}" stroke-width="${g.stroke}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${g.ringR}" fill="none" stroke="${arc}" stroke-width="${g.stroke}" stroke-linecap="round" stroke-dasharray="${(circ * frac).toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>` +
    `<image href="data:image/png;base64,${logo.png.toString("base64")}" x="${Math.round(cx - logo.w / 2)}" y="${Math.round(cy - logo.h / 2)}" width="${logo.w}" height="${logo.h}"/>`
  )
}

/** Green, yellow or red of a score on a 0-10 scale. */
export function scoreTone(value: number): string {
  return value >= 7.5 ? "#22C55E" : value >= 6 ? "#EAB308" : "#EF4444"
}

/**
 * Varianti "con il voto" del ring (mockup B/C/D). Condividono l'anello e il
 * colore brand di `ringMarkup`; cambiano dove vivono voto e logo:
 *
 * - `number`: voto al CENTRO dell'anello, logo in un bollino in basso a destra.
 * - `label`: logo dentro, voto in una pillola a cavallo del bordo inferiore.
 * - `capsule`: capsula con anello+logo a sinistra e voto grande a destra.
 *
 * Il box di ogni cella viene SOLO da `ringCellSize`: layout e disegno
 * (colonna, griglia in cornice, riga bassa) non possono divergere.
 */
function ringArcColor(value: number, brandArc: string | null): string {
  return brandArc ?? scoreTone(value)
}

function ringTrackMarkup(cx: number, cy: number, g: ReturnType<typeof ringGeometry>, value: number, light: boolean, brandArc: string | null, plated = true): string {
  const circ = 2 * Math.PI * g.ringR
  const frac = Math.min(1, Math.max(0, value / 10))
  const plate = light ? "rgba(255,255,255,0.82)" : "rgba(8,10,16,0.72)"
  const track = light ? "rgba(0,0,0,0.14)" : "rgba(255,255,255,0.18)"
  return (
    (plated ? `<circle cx="${cx}" cy="${cy}" r="${g.ringR + g.stroke}" fill="${plate}" stroke="rgba(255,255,255,0.3)" stroke-width="1" filter="url(#seps)"/>` : "") +
    `<circle cx="${cx}" cy="${cy}" r="${g.ringR}" fill="none" stroke="${track}" stroke-width="${g.stroke}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${g.ringR}" fill="none" stroke="${ringArcColor(value, brandArc)}" stroke-width="${g.stroke}" stroke-linecap="round" stroke-dasharray="${(circ * frac).toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>`
  )
}

/** Metriche testo/etichetta delle varianti con voto. */
/** Votanti già formattati e misurati a corpo ridotto; vuoto senza dato. */
function voterText(votes: number | undefined, fs: number, f: BadgeFont): { count: string; countW: number; countFs: number } {
  const countFs = Math.max(6, Math.round(fs * 0.7))
  const count = votes ? formatVoteCount(votes) : ""
  return { count, countFs, countW: count ? Math.round(estimateTextWidth(count, countFs, f)) : 0 }
}

/** Conteggio in linea dopo il voto, attenuato; `x` = bordo sinistro. */
function countSvgAt(x: number, y: number, v: { count?: string; countW?: number; countFs?: number }, fill: string, f: BadgeFont): string {
  return v.count
    ? `<text x="${Math.round(x)}" y="${Math.round(y)}" text-anchor="start" dominant-baseline="central" font-family="${fontFamilyFor(v.count, f)}" font-weight="600" font-size="${v.countFs}" fill="${fill}" fill-opacity="0.65" textLength="${v.countW}" lengthAdjust="spacingAndGlyphs">${v.count}</text>`
    : ""
}

/** Targhetta del conteggio sotto un anello (che non ha posto in linea). */
function ringChipHeight(countFs: number): number {
  return Math.round(countFs * 1.4)
}

function ringChipMarkup(cx: number, top: number, v: { count: string; countW: number; countFs: number }, light: boolean, f: BadgeFont): string {
  if (!v.count) return ""
  const h = ringChipHeight(v.countFs)
  const w = v.countW + Math.round(v.countFs * 0.8)
  return `<rect x="${Math.round(cx - w / 2)}" y="${Math.round(top)}" width="${w}" height="${h}" rx="${h / 2}" fill="${light ? "rgba(255,255,255,0.88)" : "rgba(8,10,16,0.78)"}" filter="url(#seps)"/>` +
    countSvgAt(cx - v.countW / 2, top + h / 2, v, light ? "#000000" : "#ffffff", f)
}

function ringVoteMetrics(variant: RingVoteVariant, fs: number, display: string, f: BadgeFont, ringD?: number) {
  let textFs = Math.round(fs * (variant === "label" ? 0.72 : variant === "number" ? 0.9 : 1.05))
  let textW = Math.max(1, Math.round(estimateTextWidth(display, textFs, f)))
  // "number": il testo sta dentro l'anello (cella larga ringD) — stringhe lunghe (`3.9`) si rimpiccioliscono.
  const maxW = variant === "number" && ringD ? Math.round(ringD * 0.8) : 0
  if (maxW && textW > maxW) {
    textFs = Math.max(6, Math.floor((textFs * maxW) / textW))
    textW = Math.max(1, Math.round(estimateTextWidth(display, textFs, f)))
  }
  return { textFs, textW }
}

/** Box visibile di una cella con voto (senza riserva ombra). */
function ringCellSize(variant: RingVoteVariant, fs: number, g: ReturnType<typeof ringGeometry>, display: string, f: BadgeFont, votes?: number): { w: number; h: number } {
  const { textFs, textW: scoreW } = ringVoteMetrics(variant, fs, display, f, g.ringD)
  const v = voterText(votes, textFs, f)
  if (variant === "number") return { w: Math.max(g.ringD, v.count ? v.countW + Math.round(v.countFs * 0.8) : 0), h: g.ringD + (v.count ? ringChipHeight(v.countFs) : 0) }
  const textW = scoreW + (v.count ? Math.round(textFs * 0.3) + v.countW : 0)
  if (variant === "capsule") return { w: g.ringD + Math.round(fs * 0.3) + textW + Math.round(fs * 0.6), h: g.ringD }
  if (variant === "label") {
    const labelH = Math.round(textFs * 1.45)
    return { w: Math.max(g.ringD, textW + Math.round(fs * 0.6)), h: g.ringD + Math.ceil(labelH / 2) }
  }
  return { w: g.ringD, h: g.ringD }
}

/** B/C/D markup for ONE provider inside the cell box at `left`/`top`, `w` wide. */
function ringVoteMarkup(
  variant: RingVoteVariant,
  left: number,
  top: number,
  w: number,
  g: ReturnType<typeof ringGeometry>,
  value: number,
  display: string,
  light: boolean,
  logo: { png: Buffer; w: number; h: number },
  brandArc: string | null,
  fs: number,
  f: BadgeFont,
  votes?: number,
): string {
  const { textFs, textW } = ringVoteMetrics(variant, fs, display, f, g.ringD)
  const v = voterText(votes, textFs, f)
  const countGap = v.count ? Math.round(textFs * 0.3) : 0
  const fullW = textW + countGap + v.countW
  // Stessa polarità della piastra dell'anello: `light` = piastra chiara.
  const plate = light ? "rgba(255,255,255,0.88)" : "rgba(8,10,16,0.78)"
  const ink = light ? "rgba(0,0,0,0.90)" : "rgba(255,255,255,0.96)"
  const cx = variant === "capsule" ? left + g.ringD / 2 : left + w / 2
  const cy = top + g.ringD / 2
  const img = (x: number, y: number, iw: number, ih: number) =>
    `<image href="data:image/png;base64,${logo.png.toString("base64")}" x="${Math.round(x)}" y="${Math.round(y)}" width="${iw}" height="${ih}"/>`
  const text = (x: number, y: number, fill: string) =>
    `<text x="${Math.round(x)}" y="${Math.round(y)}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(display, f)}" font-weight="800" font-size="${textFs}" fill="${fill}" textLength="${textW}" lengthAdjust="spacingAndGlyphs">${escSvg(display)}</text>`
  if (variant === "number") {
    const badgeD = Math.max(6, Math.round(g.ringD * 0.4))
    const bx = cx + g.ringR * 0.76
    const by = cy + g.ringR * 0.76
    const logoIn = Math.max(2, Math.round(badgeD * 0.9))
    return (
      ringTrackMarkup(cx, cy, g, value, light, brandArc) +
      text(cx, cy, ink) +
      `<circle cx="${Math.round(bx)}" cy="${Math.round(by)}" r="${badgeD / 2}" fill="${plate}" filter="url(#seps)"/>` +
      img(bx - logoIn / 2, by - logoIn / 2, logoIn, logoIn) +
      ringChipMarkup(cx, top + g.ringD, v, light, f)
    )
  }
  if (variant === "label") {
    const labelH = Math.round(textFs * 1.45)
    const labelW = fullW + Math.round(fs * 0.6)
    const ly = top + g.ringD - Math.floor(labelH / 2)
    return (
      ringTrackMarkup(cx, cy, g, value, light, brandArc) +
      img(cx - logo.w / 2, cy - logo.h / 2, logo.w, logo.h) +
      `<rect x="${Math.round(cx - labelW / 2)}" y="${ly}" width="${labelW}" height="${labelH}" rx="${Math.round(labelH / 2)}" fill="${light ? "rgba(12,14,20,0.94)" : "rgba(248,248,250,0.97)"}" filter="url(#seps)"/>` +
      text(cx - (countGap + v.countW) / 2, ly + labelH / 2, light ? "rgba(255,255,255,0.96)" : "rgba(0,0,0,0.90)") +
      countSvgAt(cx - fullW / 2 + textW + countGap, ly + labelH / 2, v, light ? "#ffffff" : "#000000", f)
    )
  }
  return (
    `<rect x="${Math.round(left)}" y="${Math.round(top)}" width="${Math.round(w)}" height="${g.ringD}" rx="${g.ringD / 2}" fill="${plate}" stroke="rgba(255,255,255,0.3)" stroke-width="1" filter="url(#seps)"/>` +
    ringTrackMarkup(cx, cy, g, value, light, brandArc, false) +
    img(cx - logo.w / 2, cy - logo.h / 2, logo.w, logo.h) +
    text(left + g.ringD + Math.round(fs * 0.3) + textW / 2, cy, ink) +
    countSvgAt(left + g.ringD + Math.round(fs * 0.3) + textW + countGap, cy, v, ink, f)
  )
}

export interface SeparateRatingStack {
  readonly png: Buffer
  readonly w: number
  readonly h: number
  /**
   * Visible BODY box (silhouette, without the transparent fillet/shadow pads) in
   * THIS bitmap's space. Consumers that anchor the INK — the notch step glued to
   * the poster edge, like the genre notch pill — use it so the fillets can bleed
   * off-canvas instead of insetting the visible plate.
   */
  readonly body?: { readonly left: number; readonly top: number; readonly w: number; readonly h: number }
  /**
   * Authoritative slot of every painted pill (px, in THIS bitmap's space), by
   * stable provider identity. `png` is present only when the pill is DETACHED
   * (it owns a per-item correction): the caller composites it independently at
   * the transformed position while the other pills keep their automatic slot.
   */
  readonly items?: readonly SeparateRatingItem[]
  /**
   * Box-only placement of every EMPTY rating SLOT of this bitmap (position
   * `painted + 1` … `RATING_SLOT_MAX`), in THIS bitmap's space. No png, never a
   * pixel: they exist so the settings preview can draw a draggable dashed ghost
   * for a slot the preview title does not paint. Computed here (from the
   * painted boxes, never at request time) so a cached group is as complete as a
   * fresh one; the REPORT decides whether to publish them (`?ghosts=1`).
   */
  readonly slotGhosts?: readonly SeparateRatingSlotGhost[]
}

/** One EMPTY separate-rating slot: stable slot identity + box-only placement. */
export interface SeparateRatingSlotGhost {
  /** `rating:slot:<n>` (`badge-item-transforms`), a position, not a provider. */
  readonly id: string
  readonly top: number
  readonly left: number
  readonly w: number
  readonly h: number
}

/**
 * Boxes of the EMPTY slot positions, in the bitmap's own space.
 *
 * The first empty position starts one variant gap past the LAST painted box and
 * every further empty position continues down the same advance, reusing the
 * last painted pill's width/height (nothing is invented: an empty stack paints
 * nothing and reports no ghost). Positions are 1-based, exactly like the slot
 * identities, and stop at the family cap — the same cap the renderer already
 * applies to the painted pills.
 */
function slotGhostBoxes(
  boxes: readonly { readonly top: number; readonly left: number; readonly w: number; readonly h: number }[],
  gap: number,
): SeparateRatingSlotGhost[] {
  const painted = boxes.length
  if (painted === 0 || painted >= RATING_SLOT_MAX) return []
  const last = boxes[painted - 1]
  const advance = Math.max(1, last.h) + Math.max(0, Math.round(gap))
  const out: SeparateRatingSlotGhost[] = []
  for (let n = painted + 1; n <= RATING_SLOT_MAX; n++) {
    const id = ratingSlotItemId(n)
    if (!id) break
    out.push({ id, top: last.top + advance * (n - painted), left: last.left, w: last.w, h: last.h })
  }
  return out
}

/**
 * Stored NON-NEUTRAL correction of one identity (`null` = automatic). Shared by
 * the painted pills and their slots: a neutral entry is indistinguishable from
 * no entry, so an untouched configuration takes the historic path byte for
 * byte.
 */
function storedTransform(
  itemTransforms: BadgeItemTransformMap | null | undefined,
  id: string | null,
): BadgeItemTransform | null {
  if (!id) return null
  const t = badgeItemTransform(itemTransforms ?? null, id)
  return t && !isNeutralBadgeItemTransform(t) ? t : null
}

/**
 * Per-ROW corrections, in paint order: SLOT first (order-based: the n-th
 * painted pill owns `rating:slot:<n>`), then the provider IDENTITY, which the
 * CALLER applies on top of the reported box (`poster-service`). Two separate
 * lists because they are two different features: the slot is the positional
 * tuning of this family, the identity is the per-title nudge.
 */
function rowTransforms(
  rows: readonly { readonly id: string | null }[],
  itemTransforms: BadgeItemTransformMap | null | undefined,
): {
  readonly slots: readonly (BadgeItemTransform | null)[]
  readonly detached: readonly boolean[]
} {
  const slots = rows.map((_, index) => storedTransform(itemTransforms, ratingSlotItemId(index + 1)))
  return {
    slots,
    detached: rows.map((row, index) => !!slots[index] || !!storedTransform(itemTransforms, row.id)),
  }
}

/** One painted rating pill: stable identity + final slot (+ png when detached). */
export interface SeparateRatingItem {
  readonly id: string
  readonly top: number
  readonly left: number
  readonly w: number
  readonly h: number
  readonly png?: Buffer
  /**
   * 1-based PAINTED POSITION of this pill: the slot this renderer applied
   * (`rating:slot:<slot>`) and the one a defaults-preview drag writes. Reported
   * explicitly so the caller never has to re-derive it from the list order.
   */
  readonly slot?: number
}

/**
 * Colonna rating separati in UN solo bitmap: pill verticali (logo sopra,
 * punteggio sotto, centrati) TUTTE della stessa larghezza (la max dei
 * contenuti + padding), così la colonna è dritta e non dentellata.
 * Stile quality-badge (satinato polarizzato, bordo 1.5px, ombra 3D singola).
 * Fonti senza asset logo skippate; se nessuna resta → null.
 */
export async function renderSeparateRatingStack(
  items: readonly { id: string; value: number; native?: boolean; votes?: number }[],
  pw: number,
  topLight = true,
  /** Font dei punteggi (default "inter" = resa storica; i loghi provider restano invariati). */
  font: BadgeFont = "inter",
  /** Scala % della colonna (default 130; esplicito 100 = resa storica byte-identica). */
  scalePct: number = 130,
  /** Per-item corrections by stable provider identity (empty = automatic). */
  itemTransforms?: BadgeItemTransformMap | null,
  /** `rings` = logo tondo dentro un anello di progresso colorato dal voto (stile `rings`). */
  variant: "pill" | "rings" | "bare" | "ticks" = "pill",
  /**
   * Variante B/C/D degli anelli (`rings`): dove vivono voto e logo. `null`/
   * assente = anello storico (solo arco, logo dentro).
   */
  ringVoteVariant: RingVoteVariant | null = null,
  /**
   * Cornice `sfr` in px (stessa unità dei marchi). Presente = i rating si
   * dispongono a griglia con le colonne che li fanno stare più grandi dentro il
   * box (come il gruppo qualità con `frameTarget`). Assente = colonna storica.
   */
  frameTarget?: { w: number; h: number } | null,
): Promise<SeparateRatingStack | null> {
  if (variant === "bare") return renderBareColumn(items, pw, topLight, scalePct)
  if (variant === "ticks") return renderTicksColumn(items, pw, scalePct)
  const isRings = variant === "rings"
  // Pill compatte in stile moderno: proporzioni solide e bilanciate col badge 4K.
  const f = normalizeBadgeFont(font)
  const baseFs = Math.round(Math.max(14 * pw / 380, 11))
  const scale = Number.isFinite(scalePct) ? Math.min(Math.max(Math.round(scalePct), 10), 200) : 130
  // A 100 il font resta l'esatto storico (nessun arrotondamento intermedio):
  // padding, gap, loghi e ombre risultano byte-identici al passato.
  // Cap condiviso: oltre MAX_SEPARATE_RATINGS la colonna mangerebbe il poster
  // (stesso clamp della riga bottom; l'ordine di selezione resta al chiamante).
  const capped = items.slice(0, MAX_SEPARATE_RATINGS)
  const fs = scale === 100 ? baseFs : Math.max(1, Math.round(baseFs * scale / 100))
  const px = Math.round(fs * 0.6)
  const pt = Math.max(2, Math.round(fs * 0.22))
  const gap = Math.max(2, Math.round(fs * 0.18))
  const logoH = Math.round(fs * 0.95)
  // Anello: raggio, spessore e diametro esterno della placca tonda.
  const rg = ringGeometry(fs)
  const ringD = rg.ringD
  const fg = topLight ? "rgba(255,255,255,0.95)" : "rgba(0,0,0,0.88)"
  const stroke = topLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"

  const rows: { id: string | null; logo: { png: Buffer; w: number; h: number }; display: string; textW: number; pillH: number; value: number; arc: string | null; count: string; countW: number; votes?: number; chip: ReturnType<typeof voterText> }[] = []
  // Conteggio sotto il voto (pill) o in targhetta sotto l'anello.
  const countFs = Math.round(fs * 0.66)
  const countH = Math.round(fs * 0.75)
  for (const item of capped) {
    const logo = isRings ? await loadRoundRatingLogo(item.id, rg.logoD, false, topLight, item.value) : await loadSeparateRatingLogoForPlate(item.id, logoHeightFor(item.id, logoH), !topLight, item.value)
    if (!logo) continue
    const rawDisplay = formatSeparateValue(item.id, item.value, item.native)
    const textW = Math.max(estimateTextWidth(rawDisplay, fs, f), 1)
    const chip = voterText(item.votes, fs, f)
    const count = !isRings && item.votes ? formatVoteCount(item.votes) : ""
    const countW = count ? estimateTextWidth(count, countFs, f) : 0
    rows.push({ id: ratingItemId(item.id), logo, display: rawDisplay, textW, count, countW, votes: item.votes, chip, pillH: isRings ? (ringVoteVariant ? ringCellSize(ringVoteVariant, fs, rg, rawDisplay, f, item.votes).h : ringD + (chip.count ? ringChipHeight(chip.countFs) : 0)) : pt + logo.h + gap + fs + (count ? countH : 0) + pt, value: item.value, arc: isRings ? await brandPrimaryColor(ratingIconKey(item.id, item.value)) : null })
  }
  if (rows.length === 0) return null

  // Larghezza UNIFORME: max dei contenuti + padding — la colonna è dritta.
  const colW = isRings
    ? (ringVoteVariant
        ? Math.max(...rows.map((r) => ringCellSize(ringVoteVariant, fs, rg, r.display, f, r.votes).w))
        : Math.max(ringD, ...rows.map((r) => r.logo.w), ...rows.map((r) => r.chip.count ? r.chip.countW + Math.round(r.chip.countFs * 0.8) : 0)) + 2)
    : Math.max(...rows.map((r) => Math.max(r.logo.w, r.textW, r.countW))) + px * 2
  const r = Math.round(Math.max(...rows.map((row) => row.pillH)) * 0.32)
  const totalH = rows.reduce((acc, row) => acc + row.pillH, 0) + SEPARATE_STACK_GAP * (rows.length - 1)
  // Canvas = inchiostro + riserva ombra ORIZZONTALE (vedi SEPARATE_SHADOW_PAD):
  // il corpo resta nelle coordinate del contenuto (0..colW × 0..totalH) e viene
  // traslato nel `<g translate>` del render, così pillSvg/markup non cambiano.
  const canvasW = colW + SEPARATE_SHADOW_PAD * 2

  const defs = `<defs><linearGradient id="sepg" x1="0" y1="0" x2="0" y2="1">${satinPillStops(topLight)}</linearGradient>${SEPARATE_SHADOW_FILTER}</defs>`
  const ringSvg = (row: (typeof rows)[number], y: number, x = 0): string =>
    ringVoteVariant
      ? ringVoteMarkup(ringVoteVariant, x, y, colW, rg, row.value, row.display, topLight, row.logo, row.arc, fs, f, row.votes)
      : ringMarkup(x + colW / 2, y + ringD / 2, rg, row.value, topLight, row.logo, row.arc) + ringChipMarkup(x + colW / 2, y + ringD, row.chip, topLight, f)
  const countSvg = (row: (typeof rows)[number], cx: number, y: number): string =>
    row.count
      ? `<text x="${cx}" y="${y + row.pillH - pt - Math.round(countFs * 0.45)}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(row.count, f)}" font-weight="600" font-size="${countFs}" fill="${fg}" fill-opacity="0.66" textLength="${row.countW}" lengthAdjust="spacingAndGlyphs">${row.count}</text>`
      : ""
  const pillSvg = (row: (typeof rows)[number], y: number): string => {
    if (isRings) return ringSvg(row, y)
    const logoX = Math.round((colW - row.logo.w) / 2)
    const textY = y + pt + row.logo.h + gap + Math.round(fs / 2)
    return (
      `<rect y="${y}" width="${colW}" height="${row.pillH}" rx="${r}" fill="url(#sepg)" stroke="${stroke}" stroke-width="1.5" filter="url(#seps)"/>` +
      `<image href="data:image/png;base64,${row.logo.png.toString("base64")}" x="${logoX}" y="${y + pt}" width="${row.logo.w}" height="${row.logo.h}"/>` +
      `<text x="${colW / 2}" y="${textY}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(row.display, f)}" font-weight="700" font-size="${fs}" fill="${fg}" textLength="${row.textW}" lengthAdjust="spacingAndGlyphs">${escSvg(row.display)}</text>` +
      countSvg(row, colW / 2, y)
    )
  }
  // SLOT (order-based, 1-based painted position) → IDENTITY (applied by the
  // caller on the reported box). Both are `applyBadgeItemTransform` calls, so a
  // slot resizes exactly like an identity correction; with neither stored the
  // automatic box is reported untouched (historic bytes).
  const corrections = rowTransforms(rows, itemTransforms)

  // Griglia quando c'è la cornice: come il gruppo qualità, il numero di colonne
  // è scelto per far stare i marchi più grandi dentro il box. Senza cornice il
  // percorso resta la colonna storica (byte-identica).
  const useGrid = !!frameTarget && rows.length > 1
  if (useGrid) {
    const ft = frameTarget as { w: number; h: number }
    const cellH = Math.max(...rows.map((row) => row.pillH))
    let perRow = 1
    let best = 0
    for (let cols = 1; cols <= rows.length; cols++) {
      const gridRows = Math.ceil(rows.length / cols)
      const gw = cols * colW + SEPARATE_STACK_GAP * (cols - 1) + SEPARATE_SHADOW_PAD * 2
      const gh = gridRows * cellH + SEPARATE_STACK_GAP * (gridRows - 1)
      const visW = gw - SEPARATE_SHADOW_PAD * 2
      const raw = Math.min(ft.w / visW, ft.h / gh)
      const sc = Math.min(raw, BADGE_FRAME_REGISTRY.separate.shapes.poster.maxUpscale) + raw * 1e-3
      if (sc > best * 1.0001) { best = sc; perRow = cols }
    }
    const gridRows = Math.ceil(rows.length / perRow)
    const gridW = perRow * colW + SEPARATE_STACK_GAP * (perRow - 1)
    const gridH = gridRows * cellH + SEPARATE_STACK_GAP * (gridRows - 1)
    const gridCanvasW = gridW + SEPARATE_SHADOW_PAD * 2
    const cellSvg = (row: (typeof rows)[number], x: number, y: number): string => {
      if (isRings) return ringSvg(row, y, x)
      const logoX = Math.round(x + (colW - row.logo.w) / 2)
      const textY = y + pt + row.logo.h + gap + Math.round(fs / 2)
      return (
        `<rect x="${x}" y="${y}" width="${colW}" height="${cellH}" rx="${r}" fill="url(#sepg)" stroke="${stroke}" stroke-width="1.5" filter="url(#seps)"/>` +
        `<image href="data:image/png;base64,${row.logo.png.toString("base64")}" x="${logoX}" y="${y + pt}" width="${row.logo.w}" height="${row.logo.h}"/>` +
        `<text x="${x + colW / 2}" y="${textY}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(row.display, f)}" font-weight="700" font-size="${fs}" fill="${fg}" textLength="${row.textW}" lengthAdjust="spacingAndGlyphs">${escSvg(row.display)}</text>` +
        countSvg(row, x + colW / 2, y)
      )
    }
    const parts: string[] = []
    const stackItems: SeparateRatingItem[] = []
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index]
      const gr = Math.floor(index / perRow)
      const gc = index % perRow
      const countInRow = Math.min(perRow, rows.length - gr * perRow)
      const rowW = countInRow * colW + SEPARATE_STACK_GAP * (countInRow - 1)
      const xStart = Math.round((gridW - rowW) / 2)
      const x = xStart + gc * (colW + SEPARATE_STACK_GAP)
      const y = gr * (cellH + SEPARATE_STACK_GAP)
      const slotBox = applyBadgeItemTransform(
        { top: y, left: x + SEPARATE_SHADOW_PAD, w: colW, h: cellH },
        corrections.slots[index],
      )
      const isDetached = !!corrections.detached[index]
      if (!isDetached) parts.push(cellSvg(row, x + SEPARATE_SHADOW_PAD, y))
      if (row.id) {
        const pillPng = isDetached
          ? await renderSVG(
              `<svg xmlns="http://www.w3.org/2000/svg" width="${gridCanvasW}" height="${cellH}">${defs}<g transform="translate(${x + SEPARATE_SHADOW_PAD},0)">${cellSvg(row, 0, 0)}</g></svg>`,
              gridCanvasW,
            )
          : null
        const png = pillPng
          ? (slotBox.w === colW && slotBox.h === cellH ? pillPng : await resizeBadgePng(pillPng, slotBox.w, slotBox.h))
          : undefined
        stackItems.push({ id: row.id, slot: index + 1, top: slotBox.top, left: slotBox.left, w: slotBox.w, h: slotBox.h, ...(png ? { png } : {}) })
      }
    }
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${gridCanvasW}" height="${gridH}">` +
      defs +
      parts.join("") +
      `</svg>`
    const png = await renderSVG(svg, gridCanvasW)
    return { png, w: gridCanvasW, h: gridH, items: stackItems, slotGhosts: [] }
  }

  let y = 0
  const parts: string[] = []
  const stackItems: SeparateRatingItem[] = []
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]
    // Box della CELLA nello spazio della bitmap restituita: larghezza del
    // canvas (l'inchiostro è centrato, il pad è trasparente ai lati) e altezza
    // dell'inchiostro. Il centro coincide col centro dell'inchiostro, quindi
    // una correzione di slot scala come prima.
    const slotBox = applyBadgeItemTransform(
      { top: y, left: 0, w: canvasW, h: row.pillH },
      corrections.slots[index],
    )
    const isDetached = !!corrections.detached[index]
    if (!isDetached) parts.push(pillSvg(row, y))
    if (row.id) {
      // Bitmap della pill staccata: stesso canvas della cella (pad orizzontale
      // incluso), contenuto traslato, così l'ombra laterale non viene tagliata
      // e il png coincide col box riportato al caller.
      const pillPng = isDetached
        ? await renderSVG(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${row.pillH}">${defs}<g transform="translate(${SEPARATE_SHADOW_PAD},0)">${pillSvg(row, 0)}</g></svg>`,
            canvasW,
          )
        : null
      // The detached bitmap is returned at the box it will be composited in
      // (the SLOT box): the caller only adds the identity scale on top.
      const png = pillPng
        ? (slotBox.w === canvasW && slotBox.h === row.pillH
            ? pillPng
            : await resizeBadgePng(pillPng, slotBox.w, slotBox.h))
        : undefined
      stackItems.push({
        id: row.id,
        slot: index + 1,
        top: slotBox.top,
        left: slotBox.left,
        w: slotBox.w,
        h: slotBox.h,
        ...(png ? { png } : {}),
      })
    }
    y += row.pillH + SEPARATE_STACK_GAP
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${totalH}">` +
    defs +
    `<g transform="translate(${SEPARATE_SHADOW_PAD},0)">` +
    parts.join("") +
    `</g>` +
    `</svg>`
  const png = await renderSVG(svg, canvasW)
  return {
    png,
    w: canvasW,
    h: totalH,
    items: stackItems,
    slotGhosts: slotGhostBoxes(stackItems, SEPARATE_STACK_GAP),
  }
}

/** Scala ottica della linguetta rating rispetto al font della colonna (come il gruppo notch qualità). */
export const SEPARATE_SIDE_NOTCH_SCALE = 0.75

/**
 * Colonna rating separati come UNA linguetta notch laterale (stesso materiale
 * e stesso aggancio al bordo del gruppo qualità notch): una riga per fonte,
 * logo a sinistra e voto a destra in due colonne allineate. Nessuna correzione
 * per-item (come il gruppo qualità notch): `items`/`slotGhosts` vuoti.
 */
export async function renderSeparateRatingsSideNotch(
  items: readonly { id: string; value: number; native?: boolean; votes?: number }[],
  pw: number,
  light: boolean,
  material: NotchMaterial,
  edge: "right" | "left",
  font: BadgeFont = "inter",
  scalePct: number = 130,
): Promise<SeparateRatingStack | null> {
  const f = normalizeBadgeFont(font)
  const scale = Number.isFinite(scalePct) ? Math.min(Math.max(Math.round(scalePct), 10), 200) : 130
  const fs = Math.max(8, Math.round(Math.max(14 * pw / 380, 11) * scale / 100 * SEPARATE_SIDE_NOTCH_SCALE))
  const logoH = Math.round(fs * 0.95)
  const rows: { logo: { png: Buffer; w: number; h: number }; display: string; textW: number; count: string; countW: number; countFs: number }[] = []
  // Inchiostro chiaro = lastra scura: i loghi con nero intrinseco vanno schiariti.
  const darkNotchPlate = /^(#fff|rgba\(255,255,255)/i.test(notchMaterialSkin({ material, light: light, yEdge: 0, yInner: 1 }).ink)
  for (const item of items.slice(0, MAX_SEPARATE_RATINGS)) {
    const logo = await loadSeparateRatingLogoForPlate(item.id, logoH, !darkNotchPlate, item.value)
    if (!logo) continue
    const display = formatSeparateValue(item.id, item.value, item.native)
    rows.push({ logo, display, textW: Math.max(1, Math.round(estimateTextWidth(display, fs, f))), ...voterText(item.votes, fs, f) })
  }
  if (rows.length === 0) return null
  const pad = Math.round(fs * 0.8)
  const gap = Math.round(fs * 0.7)
  const rowH = Math.round(fs * 1.55)
  const padY = Math.round(fs * 0.2)
  const logoW = Math.max(...rows.map((r) => r.logo.w))
  const textW = Math.max(...rows.map((r) => r.textW))
  const countGap = Math.round(fs * 0.3)
  const maxCountW = Math.max(...rows.map((r) => r.countW))
  const countCol = maxCountW ? countGap + maxCountW : 0
  const boxW = pad * 2 + logoW + gap + textW + countCol
  const boxH = rows.length * rowH + padY * 2
  const R = rows.length > 1 ? Math.round(fs * 0.9) : boxH / 2
  const fr = Math.round(Math.min(boxH, R * 2) * 0.8)
  const P = TOP_SHADOW_PAD
  const renderW = boxW + P
  const renderH = boxH + fr * 2 + P * 2
  const bodyX = edge === "right" ? P : 0
  const bodyY = P + fr
  const d = notchPathD({ x: bodyX, boxW, boxH, fr, renderH, edge, renderW, bodyY, radius: R })
  const skin = notchMaterialSkin({ material, light, yEdge: edge === "right" ? renderW : 0, yInner: edge === "right" ? P : boxW, axis: "x", adaptiveVeil: true })
  const parts = rows.map((row, i) => {
    const cy = bodyY + padY + rowH * i + rowH / 2
    // Specchio: sul bordo destro il lato dritto è a destra (raccordo a
    // sinistra) → logo a sinistra, voto a destra. Sul bordo sinistro è il
    // contrario: voto vicino al bordo dritto (sinistra), logo verso il raccordo
    // arrotondato (destra). Il contenuto si ribalta, la placca no.
    const logoSlot = edge === "right"
      ? bodyX + pad
      : bodyX + boxW - pad - logoW
    const lx = logoSlot + (logoW - row.logo.w) / 2
    const textAnchor = edge === "right" ? "end" : "start"
    const tx = edge === "right" ? bodyX + boxW - pad - countCol : bodyX + pad
    const countX = edge === "right" ? tx + countGap : bodyX + pad + textW + countGap
    return `<image href="data:image/png;base64,${row.logo.png.toString("base64")}" x="${Math.round(lx)}" y="${Math.round(cy - row.logo.h / 2)}" width="${row.logo.w}" height="${row.logo.h}"/>`
      + `<text x="${tx}" y="${Math.round(cy)}" text-anchor="${textAnchor}" dominant-baseline="central" font-family="${fontFamilyFor(row.display, f)}" font-weight="700" font-size="${fs}" fill="${skin.ink}" textLength="${row.textW}" lengthAdjust="spacingAndGlyphs">${escSvg(row.display)}</text>`
      + countSvgAt(countX, cy, row, skin.ink, f)
  })
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}"><defs>${skin.defs}${TOP_SHADOW_FILTER}</defs><path d="${d}" fill="${skin.fill}"${skin.stroke}${skin.filter}/>${parts.join("")}</svg>`
  const png = await renderSVG(svg, renderW)
  return { png, w: renderW, h: renderH, body: { left: bodyX, top: bodyY, w: boxW, h: boxH }, items: [], slotGhosts: [] }
}

/**
 * Riga rating separati in basso (modalità bottom): logo provider + valore
 * affiancati in linea, max MAX_SEPARATE_RATINGS (=5, clamp anche su chiamate
 * dirette), vuota → null (mai placeholder senza dati).
 *
 * Quattro varianti in stile Pictorium (mai clone di layout esterni):
 * - `bottom-bar`: fascia satinata a tutta larghezza `width` sul bordo
 *   inferiore, celle equidistanti centrate (logo + valore inline);
 * - `bottom-pills`: 1-5 pill orizzontali satinate con contorno sottile e
 *   ombra coerente, riga centrata di larghezza naturale (max `width`).
 * - `bottom-mono` / `bottom-color`: icone tonde + voto senza pillola/barra
 *   né contenitore (mono = piastra grigia + voto monocolore, color = piastra
 *   brand originale + voto chiaro su scuro); base font 23 (15 per bar/pills).
 *
 * Riuso esistente: loghi brand `loadSeparateRatingLogo`, `formatSeparateValue`
 * (percent per la famiglia percent), `estimateTextWidth`/`fontFamilyFor` per
 * font, `satinPillStops(bottomLight)` + ombra `seps` per i materiali. Materiale
 * satinato adattivo come il badge genere (fondo chiaro → pill scura con testo
 * chiaro, fondo scuro → pill chiara con testo scuro): loghi brand invariati.
 * Scala % nativa via font 10..200 (a 100 percorso
 * identico); se la riga non entra in `width` (valori lunghi tipo `100%`,
 * cinque provider, scala max) fit sul font + shrink proporzionale del bitmap —
 * mai clipping, mai numeri minuscoli a scala 100.
 */
export async function renderSeparateRatingsBottom(
  items: readonly { id: string; value: number; native?: boolean; votes?: number }[],
  pw: number,
  variant: SeparateBottomVariant,
  /** Font dei valori (default "inter"; i loghi provider restano invariati). */
  font: BadgeFont = "inter",
  /** Scala % della riga (default 130, stessi bound della colonna). */
  scalePct: number = 130,
  /**
   * Bar: larghezza della fascia (canvas portrait, contenuto landscape).
   * Pills: larghezza massima della riga. Default `pw`.
   */
  width?: number,
  /**
   * Polarità del materiale (stessa convenzione del badge genere: fondo chiaro
   * → pill scura). Default `true` = resa dark storica (chiamate esistenti invariate).
   */
  bottomLight: boolean = true,
  /** Per-item corrections by stable provider identity (empty = automatic). */
  itemTransforms?: BadgeItemTransformMap | null,
): Promise<SeparateRatingStack | null> {
  const list = items.slice(0, MAX_SEPARATE_RATINGS)
  if (list.length === 0) return null
  if (variant === "bottom-verdict") return renderVerdict(list, pw, scalePct, Math.max(1, Math.round(width ?? pw)))
  if (variant === "bottom-ticks") return renderTicksRow(list, pw, scalePct, Math.max(1, Math.round(width ?? pw)))
  const isBar = variant === "bottom-bar"
  const isBare = variant === "bottom-mono" || variant === "bottom-color"
  const isRings = isRingBottomStyle(variant)
  // La variante con voto viene dallo stile stesso: mai un secondo parametro che possa divergere.
  const ringVoteVariant = ringVoteVariantOf(variant)
  const f = normalizeBadgeFont(font)
  const baseFs = Math.round(Math.max((isRings ? 14 : isBare ? 23 : 15) * pw / 380, 11))
  const scale = Number.isFinite(scalePct) ? Math.min(Math.max(Math.round(scalePct), 10), 200) : 130
  const reqFs = scale === 100 ? baseFs : Math.max(1, Math.round(baseFs * scale / 100))
  // Materiale adattivo (stessa convenzione del badge genere): fondo chiaro →
  // pill scura + testo chiaro, fondo scuro → pill chiara + testo scuro.
  const fg = isBare
    ? (bottomLight ? "#202020" : "#d0d0d0")
    : (bottomLight ? "rgba(255,255,255,0.95)" : "rgba(0,0,0,0.88)")
  const stroke = bottomLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"
  const bandW = Math.max(1, Math.round(width ?? pw))
  const maxW = Math.max(1, Math.round(width ?? pw))
  // Fit sul font (come il loop max-iterazioni delle pill genere): a scala max
  // o con valori lunghi il font scende finché la riga entra — mai overlap tra
  // celle, mai numeri minuscoli a scala 100 (il loop non scatta mai al default
  // su larghezze normali). Ultima rete: shrink proporzionale del bitmap.
  const floorFs = Math.max(8, Math.round(baseFs * 0.55))
  interface BottomRow { value: number; arc: string | null; id: string | null; logo: { png: Buffer; w: number; h: number }; display: string; textW: number; contentW: number; contentH: number; count?: string; countW?: number; countFs?: number; votes?: number }
  const rowW = (rows: BottomRow[], fs: number): number => {
    if (isRings) return rows.reduce((acc, row) => acc + row.contentW, 0) + Math.max(2, Math.round(fs * 0.15)) * (rows.length - 1)
    const px = isBare ? 0 : Math.round(fs * 0.7)
    const pillGap = Math.max(6, Math.round(fs * (isBare ? 0.75 : 0.45)))
    return rows.reduce((acc, row) => acc + row.contentW + px * 2, 0) + pillGap * (rows.length - 1)
  }
  // Costruzione righe a un fs dato (loghi caricati a quell'altezza: misure
  // testo/logo sempre coerenti col font di build).
  const buildRows = async (size: number): Promise<BottomRow[]> => {
    const logoH = Math.round(size * 1.05)
    const gap = Math.max(3, Math.round(size * 0.35))
    const ringG = ringGeometry(size)
    const out: BottomRow[] = []
    for (const item of list) {
      const logo = isRings
        ? await loadRoundRatingLogo(item.id, ringG.logoD, false, bottomLight, item.value)
        : isBare
        ? await loadRoundRatingLogo(item.id, logoH, variant === "bottom-mono", bottomLight, item.value)
        : await loadSeparateRatingLogoForPlate(item.id, logoHeightFor(item.id, logoH), !bottomLight, item.value)
      if (!logo) continue
      const display = formatSeparateValue(item.id, item.value, item.native)
      const textW = Math.max(estimateTextWidth(display, size, f), 1)
      const chip = voterText(item.votes, size, f)
      const cell = ringVoteVariant
        ? ringCellSize(ringVoteVariant, size, ringG, display, f, item.votes)
        : { w: Math.max(ringG.ringD, chip.count ? chip.countW + Math.round(chip.countFs * 0.8) : 0), h: ringG.ringD + (chip.count ? ringChipHeight(chip.countFs) : 0) }
      out.push(isRings
        ? {
          value: item.value, arc: await brandPrimaryColor(ratingIconKey(item.id, item.value)), id: ratingItemId(item.id), logo, display, textW, votes: item.votes,
          // La larghezza entra nel fit: con 4-5 capsule il font scende invece di sforare.
          contentW: cell.w + SEPARATE_SHADOW_PAD * 2,
          contentH: cell.h + SEPARATE_SHADOW_PAD * 2,
        }
          : { value: item.value, arc: null, id: ratingItemId(item.id), logo, display, textW, contentW: logo.w + gap + textW, contentH: Math.max(logo.h, size) })
      // Conteggio in linea (negli anelli è già dentro la cella).
      if (!isRings && item.votes) {
        const row = out[out.length - 1]
        Object.assign(row, voterText(item.votes, size, f))
        row.contentW += gap + (row.countW ?? 0)
      }
    }
    return out
  }
  let fs = reqFs
  let rows: BottomRow[] = []
  let builtFs = -1
  for (let attempt = 0; attempt < 4; attempt++) {
    rows = await buildRows(fs)
    if (rows.length === 0) return null
    builtFs = fs
    const fits = isBar
      ? Math.max(...rows.map((r) => r.contentW)) <= bandW / rows.length - 8
      : rowW(rows, fs) <= maxW
    if (fits || fs <= floorFs) break
    fs = Math.max(floorFs, Math.round(fs * 0.85))
  }
  if (builtFs !== fs) {
    // L'ultimo fs ridotto non ha mai costruito le rows (mismatch testo/loghi):
    // ricostruzione finale coerente prima del raster.
    rows = await buildRows(fs)
    if (rows.length === 0) return null
  }
  const inlineGap = Math.max(3, Math.round(fs * 0.35))
  // Per-item corrections, in paint order: SLOT (order-based: the n-th painted
  // cell owns `rating:slot:<n>`) then the provider IDENTITY, which the caller
  // applies on top of the reported box. A corrected cell is detached from the
  // row bitmap (its automatic slot stays empty, nothing else moves) and
  // returned as its own bitmap, so only that provider moves/resizes.
  const corrections = rowTransforms(rows, itemTransforms)
  // Vertical advance used by the EMPTY slot ghosts of this variant (each
  // variant's own gap, same value its cells already use).
  let slotGap = Math.max(6, Math.round(fs * 0.45))
  // `markup(x)` paints the cell at horizontal offset `x`: the group calls it
  // with the automatic slot, the DETACHED bitmap calls it with 0 so the cell
  // is fully inside its own small canvas.
  interface CellInfo {
    id: string
    left: number
    top: number
    w: number
    h: number
    markup: (x: number) => string
    boxW: number
    boxH: number
    /** 1-based PAINTED POSITION (the applied `rating:slot:<n>`). */
    slot: number
    /** True when the SLOT and/or the identity correction detaches the cell. */
    detached: boolean
  }
  const cellsInfo: CellInfo[] = []
  const defs = `<defs><linearGradient id="sepg" x1="0" y1="0" x2="0" y2="1">${satinPillStops(bottomLight)}</linearGradient>${SEPARATE_SHADOW_FILTER}</defs>`

  let svg: string
  let natW: number
  let natH: number
  let background = ""
  if (isBar) {
    const py = Math.max(4, Math.round(fs * 0.6))
    const contentH = Math.max(...rows.map((r) => r.contentH))
    natW = bandW
    natH = contentH + py * 2
    const cellW = bandW / rows.length
    background = `<rect width="${natW}" height="${natH}" fill="url(#sepg)" stroke="${stroke}" stroke-width="1.5"/>`
    /** Origine del logo: contenuto della cella centrata. */
    const logoX = (i: number, row: BottomRow) =>
      Math.round(i * cellW + (cellW - row.contentW) / 2)
    /** X del valore: centro del valore. */
    const valueX = (i: number, row: BottomRow, startX: number) =>
      startX + row.logo.w + inlineGap + row.textW / 2
    const valueAnchor = "middle"
    /** Box riportato: il contenuto della cella. */
    const cellBox = (startX: number, row: BottomRow) =>
      ({ top: 0, left: startX, w: row.contentW, h: natH })
    rows.forEach((row, i) => {
      const startX = logoX(i, row)
      const logoY = Math.round((natH - row.logo.h) / 2)
      const textY = Math.round(natH / 2)
      // `x` = origine del box riportato: il bitmap staccato usa x=0 e
      // riproduce lo stesso layout.
      const markup = (x: number) => {
        const dx = x - startX
        return `<image href="data:image/png;base64,${row.logo.png.toString("base64")}" x="${startX + dx}" y="${logoY}" width="${row.logo.w}" height="${row.logo.h}"/>` +
          `<text x="${valueX(i, row, startX) + dx}" y="${textY}" text-anchor="${valueAnchor}" dominant-baseline="central" font-family="${fontFamilyFor(row.display, f)}" font-weight="700" font-size="${fs}" fill="${fg}" textLength="${row.textW}" lengthAdjust="spacingAndGlyphs">${escSvg(row.display)}</text>` +
          countSvgAt(startX + dx + row.logo.w + inlineGap + row.textW + inlineGap, textY, row, fg, f)
      }
      if (row.id) {
        const boxSpec = cellBox(startX, row)
        const box = applyBadgeItemTransform(boxSpec, corrections.slots[i])
        cellsInfo.push({ id: row.id, left: box.left, top: box.top, w: box.w, h: box.h, markup, boxW: boxSpec.w, boxH: natH, slot: i + 1, detached: corrections.detached[i] })
      }
    })
    svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${natW}" height="${natH}">` +
      defs +
      background +
      rows.map((row, i) => {
        if (corrections.detached[i]) return ""
        const startX = logoX(i, row)
        const logoY = Math.round((natH - row.logo.h) / 2)
        const textY = Math.round(natH / 2)
        return `<image href="data:image/png;base64,${row.logo.png.toString("base64")}" x="${startX}" y="${logoY}" width="${row.logo.w}" height="${row.logo.h}"/>` +
          `<text x="${valueX(i, row, startX)}" y="${textY}" text-anchor="${valueAnchor}" dominant-baseline="central" font-family="${fontFamilyFor(row.display, f)}" font-weight="700" font-size="${fs}" fill="${fg}" textLength="${row.textW}" lengthAdjust="spacingAndGlyphs">${escSvg(row.display)}</text>` +
          countSvgAt(startX + row.logo.w + inlineGap + row.textW + inlineGap, textY, row, fg, f)
      }).join("") +
      `</svg>`
  } else if (isRings) {
    // Row of progress rings (logo inside, no number): same drawing as the
    // column `rings`; each cell carries its own horizontal shadow pad.
    const g = ringGeometry(fs)
    const cellGap = Math.max(2, Math.round(fs * 0.15))
    slotGap = cellGap
    natH = Math.max(...rows.map((row) => row.contentH))
    natW = rowW(rows, fs)
    // Con una targhetta gli anelli restano allineati in alto, non centrati.
    const ringCy = rows.some((row) => row.votes) ? SEPARATE_SHADOW_PAD + g.ringD / 2 : natH / 2
    let x = 0
    const parts: string[] = []
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      const markup = (cx: number) => ringVoteVariant
        ? ringVoteMarkup(ringVoteVariant, cx + SEPARATE_SHADOW_PAD, SEPARATE_SHADOW_PAD, row.contentW - SEPARATE_SHADOW_PAD * 2, g, row.value, row.display, bottomLight, row.logo, row.arc, fs, f, row.votes)
        : ringMarkup(cx + row.contentW / 2, ringCy, g, row.value, bottomLight, row.logo, row.arc) +
          ringChipMarkup(cx + row.contentW / 2, ringCy + g.ringD / 2, voterText(row.votes, fs, f), bottomLight, f)
      if (row.id) {
        const box = applyBadgeItemTransform({ top: 0, left: x, w: row.contentW, h: natH }, corrections.slots[i])
        cellsInfo.push({ id: row.id, left: box.left, top: box.top, w: box.w, h: box.h, markup, boxW: row.contentW, boxH: natH, slot: i + 1, detached: corrections.detached[i] })
      }
      if (!corrections.detached[i]) parts.push(markup(x))
      x += row.contentW + cellGap
    }
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${natW}" height="${natH}">${defs}${parts.join("")}</svg>`
  } else if (isBare) {
    // No band, pill, border or background behind the values. Only round
    // provider marks + scores, using the existing fit/scale/font pipeline.
    const rowGap = Math.max(6, Math.round(fs * 0.75))
    slotGap = rowGap
    const py = Math.max(2, Math.round(fs * 0.2))
    natH = Math.max(...rows.map((row) => row.contentH)) + py * 2
    natW = rowW(rows, fs)
    let x = 0
    const parts: string[] = []
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      const markup = (cx: number) =>
        `<image href="data:image/png;base64,${row.logo.png.toString("base64")}" x="${cx}" y="${Math.round((natH - row.logo.h) / 2)}" width="${row.logo.w}" height="${row.logo.h}"/>` +
        `<text x="${cx + row.logo.w + inlineGap + row.textW / 2}" y="${Math.round(natH / 2)}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(row.display, f)}" font-weight="700" font-size="${fs}" fill="${fg}" textLength="${row.textW}" lengthAdjust="spacingAndGlyphs">${escSvg(row.display)}</text>` +
        countSvgAt(cx + row.logo.w + inlineGap + row.textW + inlineGap, natH / 2, row, fg, f)
      if (row.id) {
        const box = applyBadgeItemTransform({ top: 0, left: x, w: row.contentW, h: natH }, corrections.slots[i])
        cellsInfo.push({ id: row.id, left: box.left, top: box.top, w: box.w, h: box.h, markup, boxW: row.contentW, boxH: natH, slot: i + 1, detached: corrections.detached[i] })
      }
      if (!corrections.detached[i]) parts.push(markup(x))
      x += row.contentW + rowGap
    }
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${natW}" height="${natH}">${parts.join("")}</svg>`
  } else {
    const px = Math.round(fs * 0.7)
    const py = Math.max(3, Math.round(fs * 0.35))
    const pillGap = Math.max(6, Math.round(fs * 0.45))
    slotGap = pillGap
    const pillH = Math.max(...rows.map((r) => r.contentH)) + py * 2
    const r = Math.round(pillH / 2)
    natH = pillH
    natW = rows.reduce((acc, row) => acc + row.contentW + px * 2, 0) + pillGap * (rows.length - 1)
    let x = 0
    const pills: string[] = []
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      const pillW = row.contentW + px * 2
      const logoY = Math.round((pillH - row.logo.h) / 2)
      const textY = Math.round(pillH / 2)
      const markup = (cx: number) =>
        `<rect x="${cx}" width="${pillW}" height="${pillH}" rx="${r}" fill="url(#sepg)" stroke="${stroke}" stroke-width="1.5" filter="url(#seps)"/>` +
        `<image href="data:image/png;base64,${row.logo.png.toString("base64")}" x="${cx + px}" y="${logoY}" width="${row.logo.w}" height="${row.logo.h}"/>` +
        `<text x="${cx + px + row.logo.w + inlineGap + row.textW / 2}" y="${textY}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(row.display, f)}" font-weight="700" font-size="${fs}" fill="${fg}" textLength="${row.textW}" lengthAdjust="spacingAndGlyphs">${escSvg(row.display)}</text>` +
        countSvgAt(cx + px + row.logo.w + inlineGap + row.textW + inlineGap, textY, row, fg, f)
      if (row.id) {
        const box = applyBadgeItemTransform({ top: 0, left: x, w: pillW, h: pillH }, corrections.slots[i])
        cellsInfo.push({ id: row.id, left: box.left, top: box.top, w: box.w, h: box.h, markup, boxW: pillW, boxH: pillH, slot: i + 1, detached: corrections.detached[i] })
      }
      if (!corrections.detached[i]) pills.push(markup(x))
      x += pillW + pillGap
    }
    svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${natW}" height="${natH}">` +
      defs +
      pills.join("") +
      `</svg>`
  }
  // Ultima rete di sicurezza: se (per arrotondamenti/aspect estremi) la riga
  // eccede ancora `width`, shrink proporzionale del bitmap — mai clipping,
  // aspect preservato, una sola ricampionatura.
  // Rings also respect a height cap (never more than ~22% of the canvas width).
  const capH = isRings ? Math.round(pw * 0.22) : Infinity
  const fitScale = Math.min(natW > maxW ? maxW / natW : 1, natH > capH ? capH / natH : 1)
  const outW = Math.max(1, Math.round(natW * fitScale))
  const outH = Math.max(1, Math.round(natH * fitScale))
  const png = await renderSVG(svg, natW)
  // Item slots are reported in the RETURNED bitmap's space (the proportional
  // fit is applied here once), so the caller only has to map the final
  // placement/scale it already knows.
  const cellItems: SeparateRatingItem[] = []
  for (const cell of cellsInfo) {
    let itemPng: Buffer | undefined
    if (cell.detached) {
      const raw = await renderSVG(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${cell.boxW}" height="${cell.boxH}">${defs}${cell.markup(0)}</svg>`,
        cell.boxW,
      )
      // The detached bitmap is returned at the box it will be composited in
      // (the SLOT box): the caller only adds the identity scale on top.
      itemPng = cell.boxW === cell.w && cell.boxH === cell.h ? raw : await resizeBadgePng(raw, cell.w, cell.h)
    }
    cellItems.push({
      id: cell.id,
      slot: cell.slot,
      left: Math.round(cell.left * fitScale),
      top: Math.round(cell.top * fitScale),
      w: Math.max(1, Math.round(cell.w * fitScale)),
      h: Math.max(1, Math.round(cell.h * fitScale)),
      ...(itemPng ? { png: itemPng } : {}),
    })
  }
  // EMPTY positions (painted + 1 … cap) as box-only ghosts, in the SAME
  // returned space as the items (the proportional fit is applied once).
  const slotGhosts = slotGhostBoxes(
    cellsInfo.map((cell) => ({ top: cell.top, left: cell.left, w: cell.w, h: cell.h })),
    slotGap,
  ).map((ghost) => ({
    ...ghost,
    top: Math.round(ghost.top * fitScale),
    left: Math.round(ghost.left * fitScale),
    w: Math.max(1, Math.round(ghost.w * fitScale)),
    h: Math.max(1, Math.round(ghost.h * fitScale)),
  }))
  if (fitScale === 1) return { png, w: natW, h: natH, items: cellItems, slotGhosts }
  const shrunk = await resizeBadgePng(png, outW, outH)
  return { png: shrunk, w: outW, h: outH, items: cellItems, slotGhosts }
}

// ---------------------------------------------------------------------------
// Stili editoriali: `bottom-verdict`, `column-bare`, `column-ticks`,
// `bottom-ticks`. Sempre Barlow Condensed (il disegno nasce su quel passo) e,
// come la linguetta, un blocco unico: nessuna correzione per-item.
// ---------------------------------------------------------------------------

type EditorialItem = { id: string; value: number; native?: boolean; votes?: number }
type EditorialRow = { logo: { png: Buffer; w: number; h: number }; display: string; value: number; count: string }

const EDITORIAL_FONT: BadgeFont = "barlow-condensed"

/** Unità di disegno: 1 = un pixel del poster 500px a scala 130. */
function editorialUnit(pw: number, scalePct: number): number {
  const scale = Number.isFinite(scalePct) ? Math.min(Math.max(Math.round(scalePct), 10), 200) : 130
  return (Math.max(14 * pw / 380, 11) * scale) / 100 / 24
}

/** Altezza da riservare sotto il logo titolo per gli stili editoriali in basso (0 = altro stile). */
export function editorialBottomReserve(pw: number, scalePct: number, style: string, hasVotes = false): number {
  const u = editorialUnit(pw, scalePct)
  if (style === "bottom-verdict") return Math.round((hasVotes ? 172 : 150) * u)
  if (style === "bottom-ticks") return Math.round((hasVotes ? 120 : 100) * u) + Math.round(32 * pw / 500)
  return 0
}

async function editorialRows(items: readonly EditorialItem[], logoH: number, whiteWordmarks: boolean): Promise<EditorialRow[]> {
  const rows: EditorialRow[] = []
  for (const item of items.slice(0, MAX_SEPARATE_RATINGS)) {
    const logo = await loadSeparateRatingLogoForPlate(item.id, logoHeightFor(item.id, logoH), false, item.value)
    if (!logo) continue
    // Il wordmark azzurro a tre righe sparisce senza lastra: in bianco.
    const png = whiteWordmarks && WORDMARK_SOURCES.has(item.id.toLowerCase())
      ? await sharp(logo.png).ensureAlpha().linear([0, 0, 0, 1], [255, 255, 255, 0]).png().toBuffer()
      : logo.png
    rows.push({ logo: { ...logo, png }, display: formatSeparateValue(item.id, item.value, item.native), value: item.value, count: item.votes ? formatVoteCount(item.votes) : "" })
  }
  return rows
}

const editorialLogo = (logo: EditorialRow["logo"], cx: number, cy: number): string =>
  `<image href="data:image/png;base64,${logo.png.toString("base64")}" x="${Math.round(cx - logo.w / 2)}" y="${Math.round(cy - logo.h / 2)}" width="${logo.w}" height="${logo.h}"/>`

const editorialText = (x: number, y: number, text: string, size: number, anchor: "start" | "middle" | "end" = "middle", extra = ""): string =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${fontFamilyFor(text, EDITORIAL_FONT)}" font-weight="700" font-size="${size}" fill="#fff" textLength="${editorialWidth(text, size)}" lengthAdjust="spacingAndGlyphs"${extra}>${escSvg(text)}</text>`

const editorialWidth = (text: string, size: number): number => Math.ceil(estimateTextWidth(text, size, EDITORIAL_FONT))

/** Votanti: stessa famiglia del voto, più piccoli e attenuati. */
const editorialCount = (x: number, y: number, text: string, size: number, anchor: "start" | "middle" | "end" = "middle"): string =>
  text ? editorialText(x, y, text, size, anchor, ' fill-opacity="0.7"') : ""

/** Cinque tacche (scala 10): piene fino al voto, colore per fascia come gli anelli. */
function ticksMarkup(x: number, y: number, value: number, w: number, h: number, step: number): string {
  return [0, 1, 2, 3, 4].map((i) => {
    const fill = Math.max(0, Math.min(1, value / 2 - i))
    const nx = x + i * step
    return `<rect x="${nx}" y="${y}" width="${w}" height="${h}" rx="2" fill="#fff" fill-opacity="0.2"/>` +
      (fill > 0 ? `<rect x="${nx}" y="${y}" width="${w * fill}" height="${h}" rx="2" fill="${scoreTone(value)}"/>` : "")
  }).join("")
}

async function editorialStack(body: string, w: number, h: number, fit: number): Promise<SeparateRatingStack> {
  const png = await renderSVG(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`, w)
  if (fit >= 1) return { png, w, h, items: [], slotGhosts: [] }
  const outW = Math.max(1, Math.round(w * fit))
  const outH = Math.max(1, Math.round(h * fit))
  return { png: await resizeBadgePng(png, outW, outH), w: outW, h: outH, items: [], slotGhosts: [] }
}

/** Numeri grandi senza contenitore, logo sopra, filetti tra una fonte e l'altra. */
async function renderBareColumn(items: readonly EditorialItem[], pw: number, topLight: boolean, scalePct: number): Promise<SeparateRatingStack | null> {
  const u = editorialUnit(pw, scalePct)
  const rows = await editorialRows(items, Math.round(19 * u), true)
  if (rows.length === 0) return null
  const fs = Math.round(48 * u)
  const hasVotes = rows.some((r) => r.count)
  const countFs = Math.round(21 * u)
  const extra = hasVotes ? Math.round(22 * u) : 0
  const step = Math.round(90 * u) + extra
  const bodyW = Math.ceil(Math.max(56 * u, ...rows.map((r) => Math.max(r.logo.w, editorialWidth(r.display, fs)))))
  const w = bodyW + SEPARATE_SHADOW_PAD * 2
  const h = step * (rows.length - 1) + Math.round(78 * u) + extra
  const cx = w / 2
  // Sfondo chiaro (`topLight`): alone ellittico che si spegne dentro la bitmap, senza bordi.
  const halo = topLight
    ? `<radialGradient id="halo"><stop offset="0" stop-color="#000" stop-opacity="0.5"/><stop offset="0.6" stop-color="#000" stop-opacity="0.3"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient><ellipse cx="${cx}" cy="${h / 2}" rx="${cx}" ry="${h / 2}" fill="url(#halo)"/>`
    : ""
  const glow = `<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="1" stdDeviation="${(4 * u).toFixed(1)}" flood-color="#000" flood-opacity="${topLight ? 0.95 : 0.8}"/></filter>`
  const cells = rows.map((row, i) => {
    const y = step * i
    const line = i < rows.length - 1
      ? `<rect x="${cx - 17 * u}" y="${y + Math.round(80 * u) + extra}" width="${34 * u}" height="1" fill="#fff" fill-opacity="0.4"/>`
      : ""
    return `<g filter="url(#glow)">${editorialLogo(row.logo, cx, y + 14 * u)}${editorialText(cx, y + Math.round(68 * u), row.display, fs, "middle")}${editorialCount(cx, y + Math.round(90 * u), row.count, countFs)}</g>${line}`
  }).join("")
  return editorialStack(halo + glow + cells, w, h, 1)
}

/** Una lastra scura: logo, cinque tacche, voto. */
async function renderTicksColumn(items: readonly EditorialItem[], pw: number, scalePct: number): Promise<SeparateRatingStack | null> {
  const u = editorialUnit(pw, scalePct)
  const rows = await editorialRows(items, Math.round(19 * u), false)
  if (rows.length === 0) return null
  const fs = Math.round(26 * u)
  const step = Math.round(38 * u)
  const pad = Math.round(12 * u)
  const gap = Math.round(10 * u)
  const tickW = Math.round(8 * u)
  const tickStep = tickW + Math.round(3 * u)
  const ticksW = tickStep * 4 + tickW
  const logoW = Math.max(...rows.map((r) => r.logo.w))
  const textW = Math.max(...rows.map((r) => editorialWidth(r.display, fs)))
  const countFs = Math.round(19 * u)
  const countW = Math.max(0, ...rows.map((r) => (r.count ? editorialWidth(r.count, countFs) : 0)))
  const countCol = countW ? countW + Math.round(8 * u) : 0
  const bodyW = pad * 2 + logoW + gap + ticksW + gap + textW + countCol
  const h = step * rows.length + pad
  const left = SEPARATE_SHADOW_PAD
  const cells = rows.map((row, i) => {
    const cy = pad / 2 + step * i + step / 2
    const tx = left + pad + logoW + gap
    return editorialLogo(row.logo, left + pad + logoW / 2, cy) +
      ticksMarkup(tx, cy - 6.5 * u, row.value, tickW, 13 * u, tickStep) +
      editorialText(left + bodyW - pad - countCol, Math.round(cy + fs * 0.36), row.display, fs, "end") +
      editorialCount(left + bodyW - pad, Math.round(cy + fs * 0.36), row.count, countFs, "end")
  }).join("")
  const slab = `<rect x="${left}" width="${bodyW}" height="${h}" rx="${Math.round(16 * u)}" fill="#0d0f12" fill-opacity="0.86"/>`
  return editorialStack(slab + cells, bodyW + left * 2, h, 1)
}

/** La stessa lastra in riga: celle con logo, voto e tacche. */
async function renderTicksRow(items: readonly EditorialItem[], pw: number, scalePct: number, maxW: number): Promise<SeparateRatingStack | null> {
  const u = editorialUnit(pw, scalePct)
  const rows = await editorialRows(items, Math.round(18 * u), false)
  if (rows.length === 0) return null
  const fs = Math.round(33 * u)
  const cell = Math.round(118 * u)
  const hasVotes = rows.some((r) => r.count)
  const h = Math.round((hasVotes ? 116 : 96) * u)
  const w = cell * rows.length
  const tickW = 12 * u
  const tickStep = tickW + 3 * u
  const cells = rows.map((row, i) => {
    const cx = cell * i + cell / 2
    const rule = i ? `<rect x="${cell * i}" y="${15 * u}" width="1" height="${h - 30 * u}" fill="#fff" fill-opacity="0.16"/>` : ""
    return rule + editorialLogo(row.logo, cx, 21 * u) +
      editorialText(cx, Math.round(69 * u), row.display, fs) +
      ticksMarkup(cx - (tickStep * 4 + tickW) / 2, 79 * u, row.value, tickW, 7 * u, tickStep) +
      editorialCount(cx, Math.round(106 * u), row.count, Math.round(19 * u))
  }).join("")
  const slab = `<rect width="${w}" height="${h}" rx="${Math.round(18 * u)}" fill="#0d0f12" fill-opacity="0.86"/>`
  return editorialStack(slab + cells, w, h, maxW / w)
}

/**
 * La prima fonte scelta in grande, le altre in una riga piccola. Con `width`
 * pari al canvas (portrait) la sfumatura è a tutta larghezza; più stretto
 * (landscape, ancorato a destra) diventa un alone senza bordi.
 */
async function renderVerdict(items: readonly EditorialItem[], pw: number, scalePct: number, width: number): Promise<SeparateRatingStack | null> {
  const u = editorialUnit(pw, scalePct)
  const rows = await editorialRows(items, Math.round(18 * u), false)
  if (rows.length === 0) return null
  const [lead, ...rest] = rows
  const big = Math.round(76 * u)
  const small = Math.round(23 * u)
  const inner = Math.round(6 * u)
  const gap = Math.round(18 * u)
  const countFs = Math.round(17 * u)
  const hasVotes = rows.some((r) => r.count)
  const extra = hasVotes ? Math.round(22 * u) : 0
  const countSpan = (r: EditorialRow) => (r.count ? inner + editorialWidth(r.count, countFs) : 0)
  const widths = rest.map((r) => r.logo.w + inner + editorialWidth(r.display, small) + countSpan(r))
  const restW = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, rest.length - 1)
  const contentW = Math.ceil(Math.max(240 * u, restW, editorialWidth(lead.display, big)))
  const full = width >= pw
  const w = full ? width : Math.min(width, contentW + Math.round(60 * u))
  const h = Math.round((rest.length ? 200 : 170) * u) + extra
  const cx = w / 2
  const base = h - Math.round((rest.length ? 17 : 14) * u)
  const leadBase = (rest.length ? base - Math.round(43 * u) : base) - extra
  const shade = full
    ? `<linearGradient id="vf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="0.55" stop-color="#000" stop-opacity="0.66"/><stop offset="1" stop-color="#000" stop-opacity="0.92"/></linearGradient><rect width="${w}" height="${h}" fill="url(#vf)"/>`
    : `<radialGradient id="vf"><stop offset="0" stop-color="#000" stop-opacity="0.8"/><stop offset="0.65" stop-color="#000" stop-opacity="0.55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient><ellipse cx="${cx}" cy="${h * 0.6}" rx="${cx}" ry="${h * 0.6}" fill="url(#vf)"/>`
  let body = shade +
    editorialLogo(lead.logo, cx, leadBase - 68 * u) +
    editorialText(cx, leadBase, lead.display, big) +
    editorialCount(cx, leadBase + Math.round(20 * u), lead.count, countFs)
  if (rest.length) {
    // La riga piccola si stringe solo se non entra (5 fonti, canvas piccolo).
    const k = Math.min(1, (w - 8) / restW)
    let x = cx - (restW * k) / 2
    const cells = rest.map((row, i) => {
      const cell = editorialLogo(row.logo, (x - cx) / k + cx + row.logo.w / 2, base - 8 * u) +
        editorialText((x - cx) / k + cx + row.logo.w + inner, base, row.display, small, "start") +
        editorialCount((x - cx) / k + cx + row.logo.w + inner * 2 + editorialWidth(row.display, small), base, row.count, countFs, "start")
      x += (widths[i] + gap) * k
      return cell
    }).join("")
    body += `<rect x="${cx - 120 * u}" y="${base - Math.round(31 * u)}" width="${240 * u}" height="1" fill="#fff" fill-opacity="0.3"/>` +
      `<g transform="translate(${cx} ${base}) scale(${k}) translate(${-cx} ${-base})">${cells}</g>`
  }
  return editorialStack(body, w, h, 1)
}

// ---------------------------------------------------------------------------
// Layout "gradino" (fase 2 della pillola a notch): due livelli in UNA sagoma,
// a filo del bordo inferiore.
// ---------------------------------------------------------------------------

/** Altezza del gradino basso (rating) in em di `fs`: contenuto (logo/valore) + padding. */
export const NOTCH_STEP_BOTTOM_H_FACTOR = 2.3
/** Altezza del gradino alto (genere) in em di `fs`: basso e discreto, come il mockup (~0.65 del gradino basso). */
export const NOTCH_STEP_TOP_H_FACTOR = 1.5
/** Font dell'etichetta genere sul gradino alto, in frazione di `fs` (maiuscoletto spaziato). */
export const NOTCH_STEP_LABEL_FS_FACTOR = 0.68
/** Font dell'etichetta quando il gradino alto è da solo (0 rating): pillola singola leggibile. */
export const NOTCH_STEP_SOLO_LABEL_FS_FACTOR = 0.7
/** Spaziatura lettere dell'etichetta, in em del suo font. */
export const NOTCH_STEP_LABEL_TRACKING = 0.14
/** Apertura del raccordo alla giuntura, in frazione dell'altezza del gradino alto (morbido, mai uno scalino netto). */
export const NOTCH_STEP_JOINT_FILLET_FACTOR = 0.6
/** Apertura del raccordo al bordo poster, in frazione dell'altezza del gradino basso (come la pillola). */
export const NOTCH_STEP_EDGE_FILLET_FACTOR = 0.8

/** Font del gradino per canvas/scala (stessa base della riga bottom, 15 → 500). */
export function notchStepFontSize(pw: number, scalePct: number): number {
  const baseFs = Math.round(Math.max(15 * Math.max(1, pw) / 380, 11))
  const scale = Number.isFinite(scalePct) ? Math.min(Math.max(Math.round(scalePct), 10), 200) : 130
  return scale === 100 ? baseFs : Math.max(1, Math.round(baseFs * scale / 100))
}

/**
 * Altezza d'inchiostro del gradino (senza il pad ombra): è la riserva vera che
 * il logo titolo deve lasciare libera sul bordo basso in portrait. I due
 * livelli si contano separatamente: con 0 rating resta il solo gradino alto,
 * senza genere/anno il solo gradino basso.
 */
export function notchSeparateStepBodyHeight(
  pw: number,
  scalePct: number,
  parts: { bottom: boolean; top: boolean },
): number {
  const fs = notchStepFontSize(pw, scalePct)
  return (parts.bottom ? Math.round(fs * NOTCH_STEP_BOTTOM_H_FACTOR) : 0) + (parts.top ? notchStepTopHeight(fs, parts.bottom) : 0)
}

/**
 * Floor del font dell'etichetta sul gradino alto. A 165px di poster il fattore
 * 0.5 dava 7px con tracking 0.24em: maiuscoletto spaziato a quella misura non
 * si legge. 9px è il minimo in cui resta riconoscibile sopra i rating.
 */
const NOTCH_STEP_LABEL_MIN_FS = 11

/** Font dell'etichetta del gradino alto (più piccolo sopra i rating, più grande da solo). */
function notchStepLabelFs(fs: number, withBottom: boolean): number {
  return Math.max(withBottom ? NOTCH_STEP_LABEL_MIN_FS : 7, Math.round(fs * (withBottom ? NOTCH_STEP_LABEL_FS_FACTOR : NOTCH_STEP_SOLO_LABEL_FS_FACTOR)))
}

/** Altezza del gradino alto: basso sopra i rating, pillola genere piena da solo. */
function notchStepTopHeight(fs: number, withBottom: boolean): number {
  return withBottom ? Math.round(fs * NOTCH_STEP_TOP_H_FACTOR) : genrePillHeight(notchStepLabelFs(fs, false))
}

/** Contenuto del gradino alto: genere/anno con il punto medio (mai la stella). */
export interface NotchSeparateStepLabel {
  readonly genre?: string | null
  readonly year?: string | null
}

/** Testo del gradino alto ("Genere • Anno", senza voto medio). */
export function notchSeparateStepText(label: NotchSeparateStepLabel | null | undefined): string {
  const parts: string[] = []
  if (label?.genre) parts.push(label.genre)
  if (label?.year) parts.push(label.year)
  return parts.join(" • ")
}

/**
 * Rating separati, layout "gradino" (stili `notch-*`): UNA bitmap, due livelli
 * a filo del bordo inferiore.
 *
 * - gradino basso (largo): logo provider + voto per ogni rating (max 5) con
 *   divisori sottili;
 * - gradino alto (più stretto, appoggiato sopra): "Genere • Anno" (niente
 *   stella, niente voto medio). Il gradino basso si allarga per contenerlo;
 *   senza rating resta il solo gradino alto, senza testo resta il solo basso,
 *   senza entrambi → `null`.
 *
 * Riuso esistente: `notchMaterialSkin`/`notchStepPathD` (stessa ricetta e
 * stesso contorno della pillola), `loadSeparateRatingLogo`,
 * `formatSeparateValue`, `estimateTextWidth`/`fontFamilyFor`, `sepscale` come
 * font nativo. Vetro: nessuna ombra (il blur reale arriva dal service).
 * Il numero di votanti qui non si disegna: ruberebbe spazio ai voti.
 * Le correzioni per-item non si applicano a una sagoma unica (limite
 * dichiarato): il bitmap non riporta `items`/`slotGhosts`.
 */
export async function renderSeparateRatingsNotch(
  items: readonly { id: string; value: number; native?: boolean; votes?: number }[],
  pw: number,
  variant: SeparateBottomVariant,
  /** Font dei valori (default "inter"; i loghi provider restano invariati). */
  font: BadgeFont = "inter",
  /** Scala % del gruppo (default 130, stessi bound della riga bottom). */
  scalePct: number = 130,
  /** Larghezza massima del gruppo (canvas di consegna). Default `pw`. */
  width?: number,
  /**
   * Polarità della banda (stessa convenzione del badge genere: fondo chiaro →
   * velo/materiale per inchiostro chiaro). Default `true` = storico.
   */
  bottomLight: boolean = true,
  /** Genere/anno del gradino alto (flag RAW dell'utente, mai quelli soppressi). */
  label?: NotchSeparateStepLabel | null,
  /** Tinta di scena per crema/inchiostro/sfumato (come la notch genere); null = palette neutra. */
  accentColor: string | null = null,
  /** Larghezza punta a punta delle ali; 0 = sagoma compatta. */
  wingSpan: number = 0,
): Promise<SeparateRatingStack | null> {
  const material: NotchMaterial = notchMaterialOf(variant) ?? "vetro"
  const darkNotchPlate = /^(#fff|rgba\(255,255,255)/i.test(notchMaterialSkin({ material, accentColor, light: bottomLight, yEdge: 0, yInner: 1 }).ink)
  const list = items.slice(0, MAX_SEPARATE_RATINGS)
  const f = normalizeBadgeFont(font)
  const labelText = notchSeparateStepText(label)
  const labelUpper = labelText.toLocaleUpperCase()
  if (list.length === 0 && !labelText) return null
  const maxW = Math.max(1, Math.round(width ?? pw))
  const baseFs = Math.round(Math.max(15 * Math.max(1, pw) / 380, 11))
  const floorFs = Math.max(8, Math.round(baseFs * 0.55))

  interface Row { logo: { png: Buffer; w: number; h: number }; display: string; textW: number; contentW: number; contentH: number; value: string }
  const buildRows = async (fs: number, src: typeof list = list): Promise<Row[]> => {
    const logoH = Math.round(fs * 1.05)
    const gap = Math.max(3, Math.round(fs * 0.35))
    const out: Row[] = []
    for (const item of src) {
      const logo = await loadSeparateRatingLogoForPlate(item.id, logoH, !darkNotchPlate, item.value)
      if (!logo) continue
      const display = formatSeparateValue(item.id, item.value, item.native)
      const textW = Math.max(estimateTextWidth(display, fs, f), 1)
      out.push({ logo, display, textW, contentW: logo.w + gap + textW, contentH: Math.max(logo.h, fs), value: escSvg(display) })
    }
    return out
  }
  interface Geo {
    fs: number
    labelFs: number
    rows: Row[]
    /** Gradino basso dipinto (rating presenti). */
    hasBottom: boolean
    /** Gradino alto dipinto (genere/anno presenti). */
    hasTop: boolean
    bottomH: number
    topH: number
    topTextW: number
    topW: number
    /** Larghezza del corpo visibile a filo del bordo. */
    bottomW: number
    /** Altezza del corpo visibile a filo del bordo. */
    bodyH: number
    fr: number
    frTop: number
    renderW: number
    renderH: number
  }
  const geometry = (fs: number, rows: Row[]): Geo => {
    const hasBottom = rows.length > 0
    const hasTop = labelText.length > 0
    const bottomH = hasBottom ? Math.round(fs * NOTCH_STEP_BOTTOM_H_FACTOR) : 0
    const topH = hasTop ? notchStepTopHeight(fs, hasBottom) : 0
    const labelFs = notchStepLabelFs(fs, hasBottom)
    const tracking = labelFs * NOTCH_STEP_LABEL_TRACKING
    const topTextW = hasTop ? Math.max(estimateTextWidth(labelUpper, labelFs, f) + tracking * Math.max(0, [...labelUpper].length - 1), 1) : 0
    const topPadX = hasTop ? Math.round(Math.max(labelFs * 1.6, (topH / 2) * 0.9)) : 0
    const topW = hasTop ? topTextW + topPadX * 2 : 0
    const padX = Math.round(fs * 0.7)
    const dividerGap = Math.max(5, Math.round(fs * 0.45))
    const dividerW = 1 + dividerGap * 2
    const cellsW = rows.reduce((acc, r) => acc + r.contentW, 0) + dividerW * Math.max(0, rows.length - 1)
    const natW = cellsW + padX * 2
    const frTop = Math.round(topH * NOTCH_STEP_JOINT_FILLET_FACTOR)
    // Con i rating il gradino basso contiene sempre il gradino alto (raccordi
    // compresi): forma valida, mai due livelli che si staccano. Con 0 rating
    // resta il solo gradino alto, che è una pillola notch singola (nessun
    // corpo basso vuoto).
    const minSide = Math.round(fs * 0.6)
    const winged = wingSpan > 0
    const bodyH = hasBottom ? bottomH : topH
    // Con le ali il fondo tondo ha raggio bodyH/2: il gradino alto poggia sul piatto.
    const side = winged ? Math.ceil(bodyH * 0.575) : minSide
    const bottomW = hasBottom
      ? Math.max(1, natW, hasTop ? topW + frTop * 2 + side * 2 : 0)
      : Math.max(1, topW)
    // Con le ali la larghezza è ESATTAMENTE quella richiesta: 1px in più
    // (arrotondamento) farebbe rimpicciolire il font.
    const fr = winged ? (Math.max(wingSpan, Math.ceil(bottomW)) - bottomW) / 2 : Math.round(bodyH * NOTCH_STEP_EDGE_FILLET_FACTOR)
    const P = TOP_SHADOW_PAD
    return {
      fs, labelFs, rows, hasBottom, hasTop, bottomH, topH, topTextW, topW, bottomW, bodyH, fr, frTop,
      renderW: winged ? Math.max(wingSpan, Math.ceil(bottomW)) : bottomW + fr * 2 + P * 2,
      renderH: bottomH + topH + P,
    }
  }
  let fs = notchStepFontSize(pw, scalePct)
  // Con le ali la misura è la stessa da 1 a 5 rating: quella che regge una riga
  // di riferimento da cinque. Il loop sotto resta per le righe ancora più larghe.
  if (wingSpan > 0 && list.length > 0) {
    const full = ["imdb", "tmdb", "tomatoes", "letterboxd", "trakt"].map((id) => ({ id, value: 8.8 }))
    while (fs > floorFs && geometry(fs, await buildRows(fs, full)).renderW > maxW) fs--
  }
  let rows = await buildRows(fs)
  if (rows.length === 0 && !labelText) return null
  let geo = geometry(fs, rows)
  for (let attempt = 0; attempt < 4 && geo.renderW > maxW && fs > floorFs; attempt++) {
    fs = Math.max(floorFs, Math.round(fs * 0.85))
    rows = await buildRows(fs)
    if (rows.length === 0 && !labelText) return null
    geo = geometry(fs, rows)
  }
  const { labelFs, hasBottom, hasTop, bottomH, topH, topW, topTextW, bottomW, bodyH, fr, frTop, renderW, renderH } = geo
  const P = TOP_SHADOW_PAD
  const sidePad = wingSpan > 0 ? 0 : P
  const x = sidePad + fr
  const topX = x + Math.round((bottomW - topW) / 2)
  const Y = (v: number) => renderH - v
  // UN solo materiale su tutta la sagoma (come il mockup): il gradino alto non
  // si ridipinge, così la giuntura resta morbida e senza stacco di tono. I
  // gradienti (rim vetro, sfumato) corrono dal bordo poster alla cima del gradino alto.
  const skin = notchMaterialSkin({
    material, accentColor, light: bottomLight,
    yEdge: Y(0), yInner: Y(bottomH + topH), adaptiveVeil: material === "vetro",
  })
  const d = wingSpan > 0
    ? wingedNotchPathD(fr, bottomW, bodyH, renderH, hasBottom && hasTop ? { x: topX, w: topW, h: topH, fr: frTop } : undefined)
    : hasBottom && hasTop
    ? notchStepPathD({ x, boxW: bottomW, boxH: bottomH, topX, topW, topH, fr, frTop, renderH })
    : notchPathD({ x, boxW: bottomW, boxH: bodyH, fr, renderH, edge: "bottom" })

  // Celle del gradino basso: spaziatura uniforme del contenuto nel corpo
  // (un solo provider resta centrato, il genere largo non lo decentra).
  const padX = Math.round(fs * 0.7)
  const dividerGap = Math.max(5, Math.round(fs * 0.45))
  const dividerW = 1 + dividerGap * 2
  const cellsW = rows.reduce((acc, r) => acc + r.contentW, 0) + dividerW * Math.max(0, rows.length - 1)
  const extra = Math.max(0, bottomW - padX * 2 - cellsW)
  const extraPerGap = rows.length > 1 ? extra / (rows.length - 1) : 0
  const midY = Y(bottomH / 2)
  const cellParts: string[] = []
  let cursor = rows.length > 1 ? x + padX : x + padX + Math.round(extra / 2)
  rows.forEach((row, index) => {
    cellParts.push(
      `<image href="data:image/png;base64,${row.logo.png.toString("base64")}" x="${cursor}" y="${Math.round(midY - row.logo.h / 2)}" width="${row.logo.w}" height="${row.logo.h}"/>` +
      `<text x="${cursor + row.logo.w + Math.max(3, Math.round(fs * 0.35)) + row.textW / 2}" y="${midY}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(row.display, f)}" font-weight="700" font-size="${fs}" fill="${skin.ink}" textLength="${row.textW}" lengthAdjust="spacingAndGlyphs">${row.value}</text>`,
    )
    cursor += row.contentW
    if (index < rows.length - 1) {
      const lineX = Math.round(cursor + (dividerW + extraPerGap) / 2)
      const lineH = Math.max(2, Math.round(bottomH * 0.42))
      cellParts.push(`<rect x="${lineX}" y="${Math.round(midY - lineH / 2)}" width="1" height="${lineH}" fill="${applyFillOpacity(skin.ink, 30)}"/>`)
      cursor += dividerW + extraPerGap
    }
  })
  // Gradino alto: etichetta in maiuscoletto spaziato, più piccola e attenuata
  // dei voti (informazione secondaria, come il mockup).
  const labelY = Y((hasBottom ? bottomH : 0) + topH / 2)
  const labelEl = hasTop
    ? `<text x="${x + bottomW / 2}" y="${labelY}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(labelUpper, f)}" font-weight="700" font-size="${labelFs}" fill="${skin.ink}" fill-opacity="${hasBottom ? 0.75 : 0.9}" textLength="${topTextW}" lengthAdjust="spacing">${escSvg(labelUpper)}</text>`
    : ""
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}">` +
    `<defs>${TOP_SHADOW_FILTER}${skin.defs}</defs>` +
    `<path d="${d}" fill="${skin.fill}"${skin.stroke}${skin.filter}/>` +
    cellParts.join("") +
    labelEl +
    `</svg>`
  const png = await renderSVG(svg, renderW)
  const fitScale = renderW > maxW ? maxW / renderW : 1
  const body = {
    left: Math.round(x * fitScale),
    top: Math.round(P * fitScale),
    w: Math.max(1, Math.round(bottomW * fitScale)),
    h: Math.max(1, Math.round((bottomH + topH) * fitScale)),
  }
  if (fitScale === 1) return { png, w: renderW, h: renderH, body }
  const outW = Math.max(1, Math.round(renderW * fitScale))
  const outH = Math.max(1, Math.round(renderH * fitScale))
  return { png: await resizeBadgePng(png, outW, outH), w: outW, h: outH, body }
}

