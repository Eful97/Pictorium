import { isBadgeFont, type BadgeFont } from "../badge-styles"

const TEXT_SAFE_PAD = 1.15

const GENRE_PILL_MAX_RATIO = 0.78

export const GENRE_FONT_WEIGHT = 600

export const RANKING_FONT_WEIGHT = 700


export const BADGE_BOX_PAD_Y_FACTOR = 0.40

export const BADGE_BOX_PAD_X_FACTOR = 0.75


/** Cornice compatta della pill genere (pill + colored): solo padding, mai il
 *  font — il testo resta a base piena, si stringe solo la scatola. */
export const GENRE_PILL_PAD_X_FACTOR = 0.55

export const GENRE_PILL_PAD_Y_FACTOR = 0.30


/**
 * Altezza della pill genere COMPATTA (`buildGenrePillSvg`, e i materiali che ne
 * condividono la scatola: notch, split, tinta/sfumato genere).
 *
 * Perché due altezze e non una: `genrePillHeight` (padding Y 0.30×fs) è il box
 * "stretto" che vive nella fascia bassa del poster accanto al logo titolo,
 * dove ogni pixel di altezza ruba spazio al badge; `badgeBoxHeight` (0.40×fs)
 * è il box dei badge CENTRALI superiori (rank/extra, qualità), che non hanno
 * quel vincolo e hanno bisogno di aria sopra/sotto le maiuscole.
 *
 * Non unificarle: la differenza è di ruolo, non una svista. Se un domani un
 * badge passa da una famiglia all'altra deve cambiare anche la funzione
 * chiamata, non il fattore.
 */
export function genrePillHeight(fs: number): number {
  return fs + Math.round(fs * GENRE_PILL_PAD_Y_FACTOR) * 2
}


/**
 * Forma dello stile `corner`, condivisa con `bordo`, `vetro` e `sfumato`
 * (badge superiore e genere): corpo testo, fianchi, altezza e raggio.
 * Il genere usa `textScale` 1 e l'altezza degli altri stili genere.
 */
export function cornerShape(baseFs: number, textScale = 1.08) {
  const fs = Math.round(baseFs * textScale)
  return {
    fs,
    padX: Math.round(fs * 0.65),
    boxH: fs + Math.round(fs * 0.44) * 2,
    r: Math.round(fs * 0.45),
  }
}

/**
 * Altezza del box dei badge centrali (qualità, rank/extra, pill età): vedi
 * `genrePillHeight` per il perché resta distinta dalla pill compatta.
 */
export function badgeBoxHeight(fs: number): number {
  return fs + Math.round(fs * BADGE_BOX_PAD_Y_FACTOR) * 2
}


export const STAR_GRADIENT_DEF = `<linearGradient id="starg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#FCD34D"/><stop offset="100%" stop-color="#F59E0B"/></linearGradient>`


/**
 * Fill della stella del badge genere/rating sui contenitori CHIARI.
 *
 * La stella vive sul contenitore del badge, non sulla banda del poster: per
 * `bordo`/`vetro` il corpo e chiaro quando la banda e chiara (`bottomLight`,
 * velo milky), per la `bar` e l'opposto (`satinPillStops` inverte la polarita:
 * banda scura → barra bianca satinata, banda chiara → barra grafite). Sul
 * contenitore chiaro il gradiente oro storico (#FCD34D → #F59E0B) misura
 * ~1.4:1 sul bianco e annega mentre il testo resta near-black: la stella
 * prende allora lo STESSO inchiostro del testo (parita per costruzione,
 * nessuna misura contro artwork traslucido arbitrario sotto al velo) — la
 * stessa scelta gia fatta dall'accent caldo della pill `colored`. Sul
 * contenitore scuro l'oro storico resta leggibile: `undefined` = `url(#starg)`,
 * byte-identico al passato. Nessuna geometria toccata (solo il fill).
 */
export function starInkFor(
  bandLight: boolean | undefined,
  style: string | undefined,
  textInk: string,
): string | undefined {
  const lightContainer = style === "bar" ? !bandLight : !!bandLight
  return lightContainer ? textInk : undefined
}


/**
 * Stella dello stile `ink`: off-white MINIMALE (mai bianco puro, mai il
 * gradiente oro) sulla banda scura. L'`ink` e tipografia nuda sopra l'artwork:
 * il gradiente oro storico non appartiene alla modalita (nessun accent, nessun
 * materiale) e il bianco puro risulterebbe troppo duro accanto ai glifi.
 */
export const GENRE_INK_STAR_INK = "rgba(243,244,246,0.92)"


/**
 * Fill della stella nello stile `ink`.
 *
 * Su banda scura la stella e l'off-white minimale `GENRE_INK_STAR_INK`; su
 * banda chiara prende l'inchiostro del testo al 85% (stessa parita per
 * costruzione di `starInkFor`, l'alone scuro dell'ink resta la garanzia di
 * contrasto sul fondo chiaro), cosi resta leggibile su entrambe le polarita.
 * Il gradiente oro non compare MAI in modalita ink.
 */
export function inkStarInkFor(bandLight: boolean | undefined, textInk: string): string {
  return bandLight ? applyFillOpacity(textInk, 85) : GENRE_INK_STAR_INK
}


export function genreBadgeSafePad(fs: number): number {
  return Math.round(fs * TEXT_SAFE_PAD)
}


export function genrePillMaxW(containerW: number): number {
  return Math.min(containerW - 20, Math.round(containerW * GENRE_PILL_MAX_RATIO))
}


export function escSvg(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}


/**
 * Applica un'opacità 0-100 a un fill già risolto (hex o rgba/rgb): gli
 * override house lavorano sul colore finale della ricetta, mai su un
 * secondo canale. Formati ignoti → invariato (fail-safe, mai 500).
 */
export function applyFillOpacity(color: string, opacityPct: number): string {
  const a = Math.min(Math.max(Math.round(opacityPct) / 100, 0), 1)
  const hex = color.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/)
  if (hex) return presetHexToRgba(hex[0], Math.round(a * 100))
  const rgba = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/)
  if (rgba) {
    const base = Number(rgba[4] ?? 1)
    const out = Math.round(Math.min(Math.max(base * a, 0), 1) * 1000) / 1000
    return `rgba(${rgba[1]},${rgba[2]},${rgba[3]},${out})`
  }
  return color
}


/** Ebraico (blocco base + presentation forms). */
const HEBREW_RE = /[\u0590-\u05FF\uFB1D-\uFB4F]/


/** Arabo (base U+0600-06FF + supplemento U+0750-077F + presentation forms):
 *  stringhe verificate su TMDB ar-SA (generi, status) — Rubik copre tutti
 *  questi glifi in tutti i pesi (Regular/Bold/Black, vedi lib/fonts). */
const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/


/** Segni arabi a larghezza zero: tashkeel + marchi direzionali (RLM/LRM/ALM).
 *  Non avanzano il cursore — contarli allargherebbe la pill via `textLength`. */
const ARABIC_ZEROWIDTH_RE = /[\u064B-\u0652\u0670\u200E\u200F\u061C]/


/** True se il testo contiene ebraico o arabo (serve il font Rubik). */
function needsRubik(text: string): boolean {
  return HEBREW_RE.test(text) || ARABIC_RE.test(text)
}


/** Chinese, Japanese and Korean: full-width glyphs, only in the CJK font. */
export function isCjkText(text: string): boolean {
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)
}

/**
 * Famiglia da dichiarare per un testo di badge. Inter non ha glifi ebraici
 * ne' arabi:
 * resvg li recupera per-glifo da Rubik (presente nel fontdb, vedi lib/fonts),
 * ma quel fallback ignora il `font-weight` richiesto e ripiega sempre sul
 * regular — un badge in grassetto verrebbe reso sottile. Dichiarando "Rubik"
 * quando il testo contiene ebraico o arabo il peso torna corretto.
 *
 * Barlow Condensed e Oswald non coprono ebraico/arabo: anche con `font`
 * diverso il ramo Rubik resta prioritario (stesso peso dichiarato).
 * Per i testi latini con font "inter" l'SVG emesso resta byte-identico a
 * prima, quindi gli snapshot visivi non si muovono.
 */
export function fontFamilyFor(text: string, font: BadgeFont | string | null | undefined = "inter"): string {
  if (needsRubik(text)) return "Rubik"
  if (isCjkText(text)) return "Noto Sans CJK TC"
  if (font === "barlow-condensed") return "Barlow Condensed"
  if (font === "oswald") return "Oswald"
  return "Inter"
}


/** Normalizza un valore libero al font badge (assente/invalido → "inter"). */
export function normalizeBadgeFont(font: string | null | undefined): BadgeFont {
  return isBadgeFont(font) ? font : "inter"
}


function charWidthFactor(char: string): number {
  if (ARABIC_ZEROWIDTH_RE.test(char)) return 0
  if (char === " ") return 0.33
  if (isCjkText(char)) return 1
  // Rubik: le lettere ebraiche hanno avanzamento ~0.55em, uniforme (niente
  // maiuscole/minuscole). Col default 0.62 la stima sforava del ~12% e
  // `lengthAdjust="spacingAndGlyphs"` allargava visibilmente i glifi.
  if (HEBREW_RE.test(char)) return 0.55
  // Arabo in Rubik: avanzamento ~0.55-0.60em (simile all'ebraico, lettere
  // mediamente un filo piu larghe per i tratti discendenti/ascendenti).
  if (ARABIC_RE.test(char)) return 0.58
  if ("iIl.,:;!'|`".includes(char)) return 0.28
  if ("-–_".includes(char)) return 0.36
  if ("fjrt".includes(char.toLowerCase())) return 0.45
  if ("mw".includes(char.toLowerCase())) return 0.86
  if ("#%&@".includes(char)) return 0.75
  if (/\d/.test(char)) return 0.58
  if (/[A-Z]/.test(char)) return 0.68
  return 0.62
}


/** Misura messa in cache (testo+font → unità grezze e fattore condensed). */
const WIDTH_UNITS_CACHE = new Map<string, { units: number; condensed: number }>()

const WIDTH_UNITS_CACHE_MAX = 500


/**
 * Unità di larghezza per testo+font, memorizzate in una Map FIFO bounded
 * (cap ~500, l'eviction più vecchia). La somma per glifo è il costo dominante
 * quando lo shrink loop e i builder ricostruiscono lo stesso testo decine di
 * volte: la cache conserva gli stessi float, quindi il risultato arrotondato
 * resta identico al calcolo diretto (nessun cambio di resa o di cache key).
 */
function widthUnitsFor(text: string, font: BadgeFont | string | null | undefined): { units: number; condensed: number } {
  const key = `${font}\u0000${text}`
  const cached = WIDTH_UNITS_CACHE.get(key)
  if (cached) return cached
  let units = 0
  for (const char of text) units += charWidthFactor(char)
  // Larghezza ottica misurata con resvg su 10 stringhe badge × pesi
  // 600/700/900 (ink bbox, fs=100): Barlow Condensed ≈ 0.73× Inter,
  // Oswald ≈ 0.80×. Senza, `textLength` pinnerebbe sulla larghezza Inter e
  // `spacingAndGlyphs` stirerebbe i glifi condensed fino al +45%.
  // Nessuna scala per ebraico/arabo: quei glifi escono sempre in Rubik
  // (fontFamilyFor) con avanzamenti propri, non Inter.
  const condensed = needsRubik(text) ? 1 : font === "barlow-condensed" ? 0.73 : font === "oswald" ? 0.80 : 1
  if (WIDTH_UNITS_CACHE.size >= WIDTH_UNITS_CACHE_MAX) {
    const oldest = WIDTH_UNITS_CACHE.keys().next().value
    if (oldest !== undefined) WIDTH_UNITS_CACHE.delete(oldest)
  }
  const entry = { units, condensed }
  WIDTH_UNITS_CACHE.set(key, entry)
  return entry
}


export function estimateTextWidth(text: string, fs: number, font: BadgeFont | string | null | undefined = "inter"): number {
  const { units, condensed } = widthUnitsFor(text, font)
  const w = Math.max(units * fs, fs * 0.35)
  return Math.round(w * condensed)
}


export function textFitAttrs(width: number): string {
  return ` textLength="${Math.max(Math.round(width), 1)}" lengthAdjust="spacingAndGlyphs"`
}


/** `#RGB/#RRGGBB/#RRGGBBAA` + opacity 0-100 → `rgba(...)` deterministico. */
export function presetHexToRgba(hex: string, opacityPct: number): string {
  let h = hex.replace("#", "")
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]
  const r = parseInt(h.slice(0, 2), 16)
  const g = parseInt(h.slice(2, 4), 16)
  const b = parseInt(h.slice(4, 6), 16)
  const hexAlpha = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
  const a = Math.min(Math.max(hexAlpha * (opacityPct / 100), 0), 1)
  const as = String(Math.round(a * 1000) / 1000)
  return `rgba(${r},${g},${b},${as})`
}

// --- House badge dispatch (single source of truth) ---------------------------
// Pure SVG builders for the real poster styles. The server selectors in
// svg-badge.ts delegate here (plus resvg): native preview and Stremio poster
// share the same recipe and cannot diverge.
