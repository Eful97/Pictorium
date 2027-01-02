import sharp from "sharp"
import { registerRedraw, type Redraw } from "./badge-redraw"
import { isCjkText } from "./badge-svg/core"
import { fontFilesFor } from "./fonts"
import type { PreStyle } from "./pre-effects"
import type { FontSubset } from "./fonts"
import { buildQualityBadgeSvg, buildQualityKnockoutSvg, buildQualityNakedSvg, buildAgeKnockoutSvg, buildAgeEmphasisSvg, buildGradientMarkSvg, buildComingSoonRibbonSvg, buildPreLineSvg, buildHouseExtraSvg, buildHouseGenreSvg, buildHouseRankingSvg, buildTextLogoSvg } from "./badge-svg-shared"
import type { AgeEmphasisStyle, TextLogoStyle } from "./badge-svg-shared"
export { buildNetflixRankBadgeSVG } from "./badge-svg-shared"
import type { GenreParts } from "./badge-svg-shared"
import { normalizeBadgeFont } from "./badge-svg-shared"
import type { BadgeStyle, RankingBadgeStyle, BadgeFont, NotchEdge } from "./badge-styles"
import { isRibbonRankingStyle } from "./badge-styles"
import type { BadgeBleed } from "./poster-render-helpers"


// NOTE: i badge risolvono i font via `fontFiles` in renderSVG (fontdb resvg).
// L'embedding @font-face base64 in ogni SVG (wrapSvg) è stato rimosso: resvg
// non applica i data URI e l'output è byte-identico senza (Gate A SHA-256,
// Fase 1).

// D2: il dynamic import di resvg (init WASM) veniva rieseguito a OGNI badge —
// un poster con ~5 badge pagava 5 init. Hoist del promise a module level: il
// primo renderSVG carica l'engine, gli altri riusano il modulo già risolto.
// In caso di errore il promise viene resettato → il prossimo badge riprova.
let resvgModule: Promise<typeof import("@resvg/resvg-js")> | null = null
function loadResvg(): Promise<typeof import("@resvg/resvg-js")> {
  if (!resvgModule) {
    resvgModule = import("@resvg/resvg-js").catch((e) => {
      resvgModule = null
      throw e
    })
  }
  return resvgModule
}

/** Tag di markup: serve solo il TESTO per decidere i font di fallback. */
const SVG_MARKUP_RE = /<[^>]*>/g

/** Stesse fasce di `badge-svg-shared` (`HEBREW_RE`/`ARABIC_RE`), usate qui per
 *  includere Rubik anche se un builder emettesse testo RTL senza dichiararlo. */
const HEBREW_OR_ARABIC_RE = /[\u0590-\u05FF\uFB1D-\uFB4F\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/

/**
 * `true` quando il testo contiene caratteri fuori dalle fasce che Inter (o
 * Rubik per ebraico/arabo) copre con certezza: ASCII, latino esteso, greco,
 * cirillico, ebraico, arabo, latin-extended-additional (polacco, vietnamita) e
 * punteggiatura generale (`•`, `…`, `–`).
 *
 * Regola FAIL-SAFE: un carattere ignoto tiene Noto Symbols2 nel fontdb (un
 * file in più, mai un glifo che sparisce). La stella del badge genere è già un
 * path SVG, quindi il caso comune (genere + voto + anno) non tocca Noto.
 */
function mayNeedSymbolFallback(text: string): boolean {
  for (const char of text) {
    const cp = char.codePointAt(0)!
    if (cp < 0x80) continue
    if (cp >= 0x00a0 && cp <= 0x024f) continue
    if (cp >= 0x0370 && cp <= 0x04ff) continue
    if (cp >= 0x0590 && cp <= 0x06ff) continue
    if (cp >= 0x0750 && cp <= 0x077f) continue
    if (cp >= 0x1e00 && cp <= 0x1eff) continue
    if (cp >= 0x2000 && cp <= 0x206f) continue
    if (cp >= 0xfb50 && cp <= 0xfdff) continue
    if (cp >= 0xfe70 && cp <= 0xfeff) continue
    return true
  }
  return false
}

/**
 * Font di cui QUESTO SVG ha bisogno. Inter c'è sempre (default family di resvg
 * e fallback dei glifi latini); gli altri gruppi solo su evidenza nell'SVG
 * stesso. Nessun SVG senza `<text>` carica font oltre Inter.
 */
function fontSubsetFor(svgStr: string): FontSubset {
  if (!svgStr.includes("<text")) return {}
  const text = svgStr.replace(SVG_MARKUP_RE, " ")
  return {
    // Famiglia dichiarata da `fontFamilyFor` (doppie virgolette, ma il match
    // sul solo nome copre anche eventuali varianti di quoting) oppure testo
    // RTL: il fallback per-glifo di resvg non ripristina il peso, quindi Rubik
    // deve esserci.
    rubik: svgStr.includes("Rubik") || HEBREW_OR_ARABIC_RE.test(text),
    barlow: svgStr.includes("Barlow Condensed"),
    oswald: svgStr.includes("Oswald"),
    symbols: mayNeedSymbolFallback(text),
    cjk: isCjkText(text),
  }
}

// Render sul threadpool libuv (`renderAsync`), mai sull'event loop: il
// costruttore+render sincrono (`new Resvg(...).render()`) teneva il thread
// principale ~10ms per SVG non cachato — con 8 render paralleli a cache badge
// fredda fino a ~80ms di blocco, durante i quali nessuna altra richiesta
// (cache hit, 304, health) veniva servita. Stesso motore, stesse opzioni:
// output byte-identico al render sincrono (SHA-256 dei poster completi
// invariati, testo latino/ebraico/CJK e font Oswald/Barlow inclusi).
async function renderResvg(svgStr: string, w: number) {
  const { renderAsync } = await loadResvg()
  return renderAsync(svgStr, {
    fitTo: { mode: "width", value: w },
    font: {
      // Fontdb per-istanza: solo i gruppi usabili da questo SVG (vedi
      // `fontFilesFor`/`fontSubsetFor`). Con tutti i gruppi attivi l'ordine è
      // quello storico completo di `fontFilesFor` → stesso fontdb, stessi byte.
      fontFiles: fontFilesFor(fontSubsetFor(svgStr)),
      loadSystemFonts: false,
    },
  })
}

async function rasterizeSVG(svgStr: string, w: number): Promise<Buffer> {
  return Buffer.from((await renderResvg(svgStr, w)).asPng())
}

/** Pixel RGBA grezzi con alpha PREMOLTIPLICATO (formato nativo di resvg). */
export interface PremultipliedRaster {
  readonly data: Buffer
  readonly width: number
  readonly height: number
}

/**
 * Pixel di un SVG senza passare dal PNG: su un layer a tutta tela la codifica
 * (~12ms) più la decodifica in sharp costano più del disegno. Niente cache: è
 * per i layer coi testi del singolo titolo, che in `renderSVG` occuperebbero il
 * posto delle grafiche condivise. Da comporre con `premultiplied: true`.
 */
export async function renderSVGPixels(svgStr: string, w: number): Promise<PremultipliedRaster> {
  const rendered = await renderResvg(svgStr, w)
  return { data: Buffer.from(rendered.pixels), width: rendered.width, height: rendered.height }
}

// Ombre, sfumature e numeri del rank producono SVG identici per quasi tutti i
// titoli: senza cache ogni poster li ridisegnava (fino a ~45ms l'uno). La resa
// è pura rispetto a (svg, larghezza), quindi la chiave è il contenuto stesso.
const SVG_CACHE_MAX_BYTES = 16 * 1024 * 1024
const SVG_CACHE_MAX_ENTRIES = 256
/** Un singolo raster grande non deve svuotare la cache. */
const SVG_CACHE_MAX_ITEM_BYTES = 2 * 1024 * 1024
const svgCache = new Map<string, { png: Promise<Buffer>; bytes: number }>()
let svgCacheBytes = 0

function dropSvgEntry(key: string): void {
  const entry = svgCache.get(key)
  if (!entry) return
  svgCache.delete(key)
  svgCacheBytes -= entry.bytes
}

/** Solo per i test. */
export function __svgCacheStats(): { entries: number; bytes: number } {
  return { entries: svgCache.size, bytes: svgCacheBytes }
}

/** Solo per i test. */
export function __resetSvgCache(): void {
  svgCache.clear()
  svgCacheBytes = 0
}

function svgRedraw(svg: string): Redraw {
  return async (w, h) => {
    const drawn = await renderSVG(svg, w)
    // L'altezza di resvg può differire di un pixel dall'arrotondamento richiesto.
    return (await sharp(drawn).metadata()).height === h ? drawn : sharp(drawn).resize(w, h, { fit: "fill" }).toBuffer()
  }
}

/**
 * PNG di un SVG, con LRU limitata in byte. Richieste identiche simultanee
 * condividono un solo raster. Il Buffer è condiviso: mai modificarlo sul posto.
 */
export function renderSVG(svgStr: string, w: number): Promise<Buffer> {
  const key = `${w}|${svgStr}`
  const hit = svgCache.get(key)
  if (hit) {
    svgCache.delete(key)
    svgCache.set(key, hit)
    return hit.png
  }
  const entry = { png: rasterizeSVG(svgStr, w), bytes: 0 }
  svgCache.set(key, entry)
  entry.png.then(
    (png) => {
      registerRedraw(png, w, svgRedraw(svgStr))
      if (svgCache.get(key) !== entry) return
      entry.bytes = png.byteLength + key.length * 2
      svgCacheBytes += entry.bytes
      if (entry.bytes > SVG_CACHE_MAX_ITEM_BYTES) dropSvgEntry(key)
      while (svgCacheBytes > SVG_CACHE_MAX_BYTES || svgCache.size > SVG_CACHE_MAX_ENTRIES) {
        dropSvgEntry(svgCache.keys().next().value!)
      }
    },
    // Un errore non resta in cache: il prossimo render riprova.
    () => { if (svgCache.get(key) === entry) svgCache.delete(key) },
  )
  return entry.png
}

// --- Single-pass composition (Fase 2) ---

/** One standalone badge SVG placed on a shared composed canvas. */
export interface SvgLayerPlacement {
  /** Full standalone SVG (own `<svg>` root, width/height/viewBox). */
  readonly svg: string
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** Inner markup of a standalone SVG (no XML prolog, no root `<svg>` tags). */
function svgInnerMarkup(svg: string): string {
  return svg
    .replace(/<\?xml[^>]*\?>/g, "")
    .replace(/<svg\b[^>]*>/, "")
    .replace(/<\/svg>\s*$/, "")
}

/**
 * Namespace every id defined/referenced by one layer. Badge recipes reuse
 * fixed ids (`tds`, `qg`, `akm`, `avkm`, …); on a shared canvas duplicate ids
 * would make one layer's filter/gradient/mask win over the others, so each
 * layer gets its own prefix. Pure string rewrite: same geometry, same paint,
 * only the ids change.
 */
function namespaceSvgIds(markup: string, prefix: string): string {
  const ids = new Set<string>()
  for (const match of markup.matchAll(/\sid="([^"]+)"/g)) ids.add(match[1])
  if (ids.size === 0) return markup
  return markup
    .replace(/url\(#([^)]+)\)/g, (full, id: string) => (ids.has(id) ? `url(#${prefix}${id})` : full))
    .replace(/(\sxlink:href)="#([^"]+)"/g, (full, attr: string, id: string) => (ids.has(id) ? `${attr}="#${prefix}${id}"` : full))
    .replace(/(\shref)="#([^"]+)"/g, (full, attr: string, id: string) => (ids.has(id) ? `${attr}="#${prefix}${id}"` : full))
    .replace(/(\sid)="([^"]+)"/g, (full, attr: string, id: string) => (ids.has(id) ? `${attr}="${prefix}${id}"` : full))
}

/**
 * Rasterize several badge SVGs as ONE composed canvas with a single resvg
 * instance (one fontdb load instead of one per mark). Each layer keeps its
 * exact intrinsic size/position (nested `<svg>` at 1:1, no scaling), so the
 * composed output is the same stack the per-mark composite would paint.
 */
export async function renderComposedSvg(
  layers: readonly SvgLayerPlacement[],
  width: number,
  height: number,
): Promise<Buffer> {
  const markup = layers
    .map((layer, index) => {
      const inner = namespaceSvgIds(svgInnerMarkup(layer.svg), `l${index}-`)
      return `<svg x="${layer.left}" y="${layer.top}" width="${layer.width}" height="${layer.height}" viewBox="0 0 ${layer.width} ${layer.height}" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`
    })
    .join("")
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${markup}</svg>`
  return renderSVG(svg, width)
}

// --- Text-as-logo (font del bundle, nessun upload) ---

/**
 * Larghezza di render del wordmark: il buffer viene poi ridimensionato al
 * layout del logo (max 25% altezza in portrait, 40% larghezza in landscape),
 * quindi si rasterizza grande per non perdere nitidezza in scala.
 */
export const TEXT_LOGO_RENDER_WIDTH = 1200

/**
 * Cap duro della memo del wordmark: la chiave è il testo già sanitizzato
 * (max 60 caratteri manuale, 30 auto) + font + tracking, quindi le voci
 * possibili restano legate all'input e non a un attaccante con testi unici;
 * il tetto è comunque esplicito. 200 wordmark da 1200px stanno in poche
 * decine di MB, e l'eviction FIFO (delete-first, come `autoFitCache`) tiene
 * la Map limitata per tutta la vita del processo.
 */
const TEXT_LOGO_CACHE_MAX_ENTRIES = 200

/**
 * Memo dell'output resvg del wordmark: la rasterizzazione è pura rispetto a
 * (testo, font normalizzato, tracking effettivo) — nessun font dinamico, i
 * font sono quelli del bundle (`fonts.ts`). Sotto il limiter a 4 slot, le tile
 * concorrenti dello stesso titolo pagavano la stessa rasterizzazione a ogni
 * render; ora la pagano una volta sola. Il buffer è condiviso e i consumer
 * (sharp) lo leggono soltanto: stessi byte, nessun cambio di resa.
 */
const textLogoBufferCache = new Map<string, Buffer>()

function textLogoCacheKey(text: string, font: BadgeFont, style?: TextLogoStyle): string {
  // `trackingEm` esplicito e default producono stringhe SVG diverse (toFixed
  // solo quando esplicito): restano chiavi distinte per non mischiare buffer.
  return `${text}\u0000${normalizeBadgeFont(font)}\u0000${style?.trackingEm != null ? `t${style.trackingEm}` : "d"}`
}

/**
 * Buffer PNG trasparente del logo testuale (input del path logo esistente).
 * Ricetta SVG in badge-svg-shared (`buildTextLogoSvg`): qui solo resvg, con
 * gli stessi font dei badge — nessun font esterno, nessuna dipendenza
 * nuova. `style` distingue la resa del wordmark automatico (tracking) dal
 * logo manuale, sullo stesso builder e sullo stesso path di compositing.
 */
export async function buildTextLogoBuffer(
  text: string,
  font: BadgeFont = "inter",
  style?: TextLogoStyle,
): Promise<Buffer> {
  const key = textLogoCacheKey(text, font, style)
  const cached = textLogoBufferCache.get(key)
  if (cached) return cached
  const { svg } = buildTextLogoSvg(text, font, style)
  const buf = await renderSVG(svg, TEXT_LOGO_RENDER_WIDTH)
  if (textLogoBufferCache.size >= TEXT_LOGO_CACHE_MAX_ENTRIES) {
    const first = textLogoBufferCache.keys().next().value
    if (first) textLogoBufferCache.delete(first)
  }
  textLogoBufferCache.set(key, buf)
  return buf
}

// --- Extra badge (custom text) ---

export async function buildExtraBadgeSVG(
  label: string,
  pw: number,
  topLight?: boolean,
  badgeStyle?: BadgeStyle | RankingBadgeStyle,
  accentColor?: string,
  /** Placca fluttuante con 4 angoli raccordati (badge staccato dal top via toy). */
  detached = false,
  /** Font dei testi (default "inter" = resa storica). */
  font: BadgeFont = "inter",
  /** Bordo a cui si attaccano notch, placca e split (default "top"). */
  attachEdge?: NotchEdge,
): Promise<{ png: Buffer; w: number; h: number; bleed?: BadgeBleed } | null> {
  // Ricetta unica in badge-svg-shared: qui solo resvg.
  const result = buildHouseExtraSvg({ label, pw, topLight, style: badgeStyle, accentColor, detached, font, attachEdge })
  const png = await renderSVG(result.svg, result.w)
  return { png, w: result.w, h: result.h, ...(result.bleed ? { bleed: result.bleed } : {}) }
}

// --- Genre badge ---

export async function buildGenreBadgeSVG(
  genreName: string, voteAverage: number, pw: number,
  year?: string, style?: BadgeStyle, accentColor?: string, bottomLight?: boolean, parts?: GenreParts,
  /** Scala % applicata al font solo per lo stile barra (gli altri scalano via bitmap nel service). */
  scale = 100,
  /** Font dei testi (default "inter" = resa storica). */
  font: BadgeFont = "inter",
  /** Solo `notch-*`: bordo di attacco. Se passato, il risultato porta anche il `bleed` (rect del corpo). */
  notchEdge?: NotchEdge,
  /** Secondo genere mostrato (solo con `parts.showGenre2`): assente = storico. */
  genreName2?: string | null,
  /** Solo `costola`: altezza della colonna verticale; assente = riga orizzontale. */
  columnH?: number,
  /** Solo `notch-*`: placca con le ali appesa al bordo alto. */
  notchFlip?: boolean,
): Promise<{ png: Buffer; w: number; h: number; bleed?: BadgeBleed } | null> {
  // Ricetta unica in badge-svg-shared: qui solo resvg.
  const voteStr = voteAverage ? voteAverage.toFixed(1) : ""
  const yearStr = year || ""
  const result = buildHouseGenreSvg({ genreName, genreName2, voteStr, yearStr, pw, style, accentColor, bottomLight, parts, scale, font, notchEdge, columnH, notchFlip })
  const png = await renderSVG(result.svg, result.w)
  return { png, w: result.w, h: result.h, ...((notchEdge || style === "costola") && result.body ? { bleed: result.body } : {}) }
}

export async function renderGenreBadge(
  genreName: string, voteAverage: number, pw: number,
  year?: string, style?: BadgeStyle, accentColor?: string, bottomLight?: boolean, parts?: GenreParts,
  scale = 100,
  font: BadgeFont = "inter",
  notchEdge?: NotchEdge,
  genreName2?: string | null,
  columnH?: number,
  notchFlip?: boolean,
): Promise<{ png: Buffer; w: number; h: number; bleed?: BadgeBleed }> {
  const r = await buildGenreBadgeSVG(genreName, voteAverage, pw, year, style, accentColor, bottomLight, parts, scale, font, notchEdge, genreName2, columnH, notchFlip)
  if (r) return r
  throw new Error(`SVG genre badge failed: ${genreName}`)
}

// --- Ranking badge ---

export async function buildRankingBadgeSVG(
  rank: number,
  pw: number,
  label?: string,
  topLight?: boolean,
  badgeStyle?: RankingBadgeStyle,
  accentColor?: string,
  side?: "left" | "right",
  isAnime?: boolean,
  /** Placca fluttuante con 4 angoli raccordati (badge staccato dal top via toy). */
  detached = false,
  /** Riempimento piatto accent sul default centrato (degrado "colored" senza nastro). */
  accentFill = false,
  /** Sottotitolo del nastro classifica (stili ribbon); senza = nessun sottotitolo. */
  ribbonLabel?: string,
  /** Font dei testi (default "inter" = resa storica). */
  font: BadgeFont = "inter",
  /** Bordo a cui si attaccano notch, placca e split (default "top"). */
  attachEdge?: NotchEdge,
): Promise<{ png: Buffer; w: number; h: number; bleed?: BadgeBleed } | null> {
  // Ricetta unica in badge-svg-shared: qui solo resvg.
  // I nastri mostrano il sottotitolo periodo (`ribbonLabel`, es. "Oggi") o la
  // label passata per gli anime ("Anime"); senza = nastro senza sottotitolo.
  const result = buildHouseRankingSvg({ rank, label: isRibbonRankingStyle(badgeStyle) ? (ribbonLabel ?? "") : label, pw, topLight, style: badgeStyle, accentColor, side, isAnime, detached, accentFill, font, attachEdge })
  const png = await renderSVG(result.svg, result.w)
  return { png, w: result.w, h: result.h, ...(result.bleed ? { bleed: result.bleed } : {}) }
}

export async function renderRankingBadge(
  rank: number, pw: number, label?: string,
  topLight?: boolean, badgeStyle?: RankingBadgeStyle, accentColor?: string, side?: "left" | "right", isAnime?: boolean,
  detached = false,
  /** Riempimento piatto accent sul default centrato (degrado "colored" senza nastro). */
  accentFill = false,
  /** Sottotitolo del nastro classifica (stili ribbon); senza = nessun sottotitolo. */
  ribbonLabel?: string,
  /** Font dei testi (default "inter" = resa storica). */
  font: BadgeFont = "inter",
  attachEdge?: NotchEdge,
): Promise<{ png: Buffer; w: number; h: number; bleed?: BadgeBleed }> {
  const r = await buildRankingBadgeSVG(rank, pw, label, topLight, badgeStyle, accentColor, side, isAnime, detached, accentFill, ribbonLabel, font, attachEdge)
  if (r) return r
  throw new Error(`SVG ranking badge failed: rank=${rank}`)
}

export async function renderExtraBadge(
  label: string, pw: number, topLight?: boolean,
  badgeStyle?: BadgeStyle | RankingBadgeStyle, accentColor?: string,
  detached = false,
  /** Font dei testi (default "inter" = resa storica). */
  font: BadgeFont = "inter",
  attachEdge?: NotchEdge,
): Promise<{ png: Buffer; w: number; h: number; bleed?: BadgeBleed }> {
  const r = await buildExtraBadgeSVG(label, pw, topLight, badgeStyle, accentColor, detached, font, attachEdge)
  if (r) return r
  throw new Error(`SVG extra badge failed: ${label}`)
}

// --- Coming Soon corner ribbon (pre-digitale) ---
//
// Sticker angolare rosso in alto (a sinistra; speculare a destra con side="right"), la banda sborda
// dai bordi poster (il layer va composto con offset negativo pari a
// `comingSoonRibbonLayout(pw).offset`), così resta visibile solo il
// triangolo d'angolo. Il logo network va impilato sotto `extent` (solo lato sinistro).

export interface ComingSoonRibbonLayout {
  /** Lato del canvas quadrato (px). */
  size: number
  /** Quanto il layer va spostato in negativo su top/left per far sbordare la banda. */
  offset: number
  /** Estensione visibile del nastro dall'angolo (per impilare il logo network sotto). */
  extent: number
}

export function comingSoonRibbonLayout(pw: number, style: PreStyle = "nastro"): ComingSoonRibbonLayout {
  const s = pw / 380
  // Etichette senza diagonale: bitmap a filo canvas, occupano solo la riga alta.
  if (style === "filo" || style === "accende") return { size: Math.round(62 * s), offset: 0, extent: Math.round(54 * s) }
  return {
    size: Math.round(200 * s),
    offset: Math.round(20 * s),
    extent: Math.round(155 * s),
  }
}

export async function renderComingSoonRibbon(
  label: string,
  pw: number,
  side: "left" | "right" = "left",
  /** Font del testo (default "inter" = resa storica). */
  font: BadgeFont = "inter",
  style: PreStyle = "nastro",
  canvasW: number = pw,
): Promise<{ png: Buffer; w: number; h: number }> {
  // Unica ricetta in badge-svg-shared: qui solo resvg.
  const result = style === "filo" || style === "accende"
    ? buildPreLineSvg(label, pw, canvasW, side, normalizeBadgeFont(font), style)
    : buildComingSoonRibbonSvg(label, pw, side, normalizeBadgeFont(font), undefined, style === "vetro")
  const png = await renderSVG(result.svg, result.w)
  return { png, w: result.w, h: result.h }
}

export async function renderQualityBadge(
  quality: string,
  pw: number,
  topLight?: boolean,
  /** Font del testo (default "inter" = resa storica). */
  font: BadgeFont = "inter",
  /** Larghezza visibile fissa (colonna del gruppo); assente = naturale. */
  targetW?: number,
): Promise<{ png: Buffer; w: number; h: number }> {
  // Base 17px (calibrato sul 65% di 26): watermark bilanciato e sobrio in alto a destra, lo slider `qscale` parte da 100.
  const fs = Math.round(Math.max(17 * pw / 380, 10))
  const bg = topLight ? "rgba(0,0,0,0.80)" : "rgba(255,255,255,0.80)"
  const fg = topLight ? "rgba(255,255,255,0.80)" : "rgba(0,0,0,0.80)"
  const built = buildQualityBadgeSvg(quality, fs, fg, bg, !!topLight, normalizeBadgeFont(font), targetW)
  const png = await renderSVG(built.svg, built.w)
  return { png, w: built.w, h: built.h }
}

/**
 * Renders the `naked` quality tier: the SAME text run/box as the standard
 * satin pill (`renderQualityBadge`) with the container removed — no rect, no
 * gradient, no border. Glyph ink inverts against the background polarity
 * (black on a light top, white on a dark top) and a single LIGHT drop shadow
 * (`QUALITY_NAKED_SHADOW_FILTER`) sits strictly behind the ink: no stroke
 * halo (the old border), no plate. Same 17px base and box model, so
 * scale/offset/anchor math downstream is unchanged. Used by the tier AND
 * (as the plate-less default) the age pill when `qbs=naked`; an explicit
 * non-standard age style keeps its own material. A/V marks use the existing
 * bare icon path instead (same ink polarity, no plate).
 */
export async function renderQualityNakedBadge(
  quality: string,
  pw: number,
  topLight?: boolean,
  /** Font del testo (default "inter" = resa storica). */
  font: BadgeFont = "inter",
  /** Larghezza visibile fissa (colonna del gruppo); assente = naturale. */
  targetW?: number,
): Promise<{ png: Buffer; w: number; h: number }> {
  const fs = Math.round(Math.max(17 * pw / 380, 10))
  const built = buildQualityNakedSvg(quality, fs, !!topLight, normalizeBadgeFont(font), targetW)
  const png = await renderSVG(built.svg, built.w)
  return { png, w: built.w, h: built.h }
}

/**
 * Renders the `knockout` quality tag: opaque white rounded tag with the
 * tier glyphs cut out (transparent). Same 17px base and box model as the
 * standard pill, so scale/offset/anchor math downstream is unchanged;
 * the mask glyphs render oversized (1.28x) inside the unchanged box.
 * `targetW` pins the visible box to the group column (glyph font reduced to
 * fit long labels), never stretching the tag.
 */
export async function renderQualityKnockoutBadge(
  quality: string,
  pw: number,
  /** Font del testo (default "inter" = resa storica). */
  font: BadgeFont = "inter",
  /** Larghezza visibile fissa (colonna del gruppo); assente = naturale. */
  targetW?: number,
): Promise<{ png: Buffer; w: number; h: number }> {
  const fs = Math.round(Math.max(17 * pw / 380, 10))
  const result = buildQualityKnockoutSvg(quality, fs, normalizeBadgeFont(font), targetW)
  const png = await renderSVG(result.svg, result.w)
  return { png, w: result.w, h: result.h }
}

/**
 * Renders the age `knockout` style: same recipe as the quality tag with
 * roomier padding (`buildAgeKnockoutSvg`). `targetW` pins the visible box to
 * the group column, reducing the glyph font for long labels.
 */
export async function renderAgeKnockoutBadge(
  label: string,
  pw: number,
  /** Text font (default "inter" = historic look). */
  font: BadgeFont = "inter",
  /** Larghezza visibile fissa (colonna del gruppo); assente = naturale. */
  targetW?: number,
): Promise<{ png: Buffer; w: number; h: number }> {
  const fs = Math.round(Math.max(17 * pw / 380, 10))
  const result = buildAgeKnockoutSvg(label, fs, normalizeBadgeFont(font), targetW)
  const png = await renderSVG(result.svg, result.w)
  return { png, w: result.w, h: result.h }
}

/**
 * Renders the emphasis styles `mono`/`color`/`premium` (shared emphasis
 * recipe). `mono` is ALSO the quality tier material (the `mono` tier calls
 * this wrapper with its real label, so tier and age can never diverge);
 * `color`/`premium` are age-only. `standard`/`knockout` keep their own
 * renderers. One shared recipe (`buildAgeEmphasisSvg` in
 * `badge-svg-shared.ts`) draws the dynamic label on the age family box, so the
 * footprint/anchor math matches the age knockout and the client selector
 * swatches come from the same source. `topLight` only affects `mono`
 * (white/black high-contrast ink); the plates are polarity independent like
 * the quality `color`/`premium` plates. `targetW` pins the visible box to the
 * group column (glyph font reduced to fit the label).
 */
export async function renderAgeEmphasisBadge(
  label: string,
  pw: number,
  style: AgeEmphasisStyle,
  topLight?: boolean,
  /** Text font (default "inter" = historic look). */
  font: BadgeFont = "inter",
  /** Larghezza visibile fissa (colonna del gruppo); assente = naturale. */
  targetW?: number,
): Promise<{ png: Buffer; w: number; h: number }> {
  const fs = Math.round(Math.max(17 * pw / 380, 10))
  const result = buildAgeEmphasisSvg(label, fs, style, !!topLight, normalizeBadgeFont(font), targetW)
  const png = await renderSVG(result.svg, result.w)
  return { png, w: result.w, h: result.h }
}

/**
 * Renders the `gradient` mark: extra-bold glyphs on the shared dark plate
 * (`buildGradientMarkSvg` in `badge-svg-shared.ts`). ONE wrapper for tier
 * (4K/FHD/HD/SD), age (12/PG-13/TV-MA) and the A/V marks: only the ink
 * changes — solid white for tier/age, the per-format horizontal gradient
 * stops (`GRADIENT_MARK_STOPS`) for A/V. The plate is always dark
 * (`GRADIENT_PLATE_BG`, polarity independent). Same 17px base and shared band
 * as the other text recipes, so scale/offset/anchor math downstream is
 * unchanged;
 * `targetW` pins the band to the group column (glyph font reduced to fit,
 * never a stretched label). No raster asset: the label is always a render
 * parameter.
 */
export async function renderGradientMarkBadge(
  label: string,
  pw: number,
  /** Solid hex (tier/age) or horizontal gradient stops (A/V marks). */
  fill: string | readonly string[],
  /** Text font (default "inter" = historic look). */
  font: BadgeFont = "inter",
  /** Larghezza visibile fissa (colonna del gruppo); assente = naturale. */
  targetW?: number,
): Promise<{ png: Buffer; w: number; h: number }> {
  const fs = Math.round(Math.max(17 * pw / 380, 10))
  const result = buildGradientMarkSvg(label, fs, fill, normalizeBadgeFont(font), targetW)
  const png = await renderSVG(result.svg, result.w)
  return { png, w: result.w, h: result.h }
}

