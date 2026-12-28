import type { BadgeFont } from "../badge-styles"
import { badgeBoxHeight, estimateTextWidth } from "./core"

export function glassStops(topLight: boolean): string {
  return topLight
    ? `<stop offset="0%" stop-color="rgba(255,255,255,0.92)"/><stop offset="12%" stop-color="rgba(255,255,255,0.62)"/><stop offset="50%" stop-color="rgba(255,255,255,0.55)"/><stop offset="100%" stop-color="rgba(255,255,255,0.38)"/>`
    // Banda scura: velo leggero sopra lo sfondo sfocato reale (vedi
    // `insertFrostedGlassUnderlays`), riflesso in alto e lieve scurimento
    // in basso per il testo chiaro.
    : `<stop offset="0%" stop-color="rgba(255,255,255,0.34)"/><stop offset="10%" stop-color="rgba(255,255,255,0.14)"/><stop offset="50%" stop-color="rgba(0,0,0,0.12)"/><stop offset="100%" stop-color="rgba(0,0,0,0.30)"/>`
}


/**
 * Ombra 3D singola per i badge centrali superiori (default/pill ranking ed
 * extra, colored incluso via builder): stessa ricetta del nastro Netflix
 * (dx=3, dy=3, blur 3.5, 0.65), canvas = box esatta come il nastro — la coda
 * oltre il viewport viene tagliata, come lì. Solo sul contenitore, mai sul testo.
 */
/**
 * Ombra badge condivisa (token unico): morbida e verticale, niente offset
 * diagonale. `dx` serve solo al nastro (cade leggermente verso il centro).
 * Estensione max dy + 3·blur = 11px ≤ `TOP_SHADOW_PAD`.
 */
export function badgeDropShadow(id: string, dx = 0): string {
  return `<filter id="${id}" x="-20%" y="-20%" width="180%" height="180%"><feDropShadow dx="${dx}" dy="2" stdDeviation="3" flood-color="#000000" flood-opacity="0.5"/></filter>`
}

export const TOP_SHADOW_FILTER = badgeDropShadow("tds")


/**
 * Ombra dell'inchiostro SENZA placca (qualità `naked`/`editoriale`): bordo
 * stretto che stacca i glifi dalle zone chiare + alone morbido. Nessun contorno.
 */
export function bareInkShadow(id: string): string {
  return `<filter id="${id}" x="-20%" y="-40%" width="140%" height="180%"><feDropShadow dx="0" dy="0.5" stdDeviation="0.9" flood-color="#000000" flood-opacity="0.7"/><feDropShadow dx="0" dy="1" stdDeviation="3" flood-color="#000000" flood-opacity="0.65"/></filter>`
}


/**
 * Padding per la coda dell'ombra 3D (dx=3, dy=3, blur 3.5 → ~14px): senza,
 * il viewport taglia di netto l'alone e gli angoli sembrano quadrati.
 * Solo lati e basso: in alto la placca resta a filo del bordo poster (l'ombra
 * cade verso il basso, la coda superiore tagliata è invisibile).
 */
export const TOP_SHADOW_PAD = 14

// ---------------------------------------------------------------------------
// Text-as-logo: wordmark trasparente ricavato dal testo digitato, con i soli
// font del bundle (stesso enum dei badge). Sostituisce il logo TMDB quando il
// titolo non ne ha uno: il buffer PNG entra nel path di compositing logo
// esistente (posizione/scala/velatura invariati), quindi preview e poster
// Stremio restano lo stesso renderer.
// ---------------------------------------------------------------------------


/** Alone scuro dietro ai glifi (spessore = frazione di `fs`): stacca il
 *  wordmark dal chiaro senza cambiare il colore dell'inchiostro. */
export const TEXT_LOGO_HALO = "rgba(0,0,0,0.55)"

/**
 * Gradiente satinato per i badge a convenzione "pill" (pill chiara + testo
 * scuro su poster scuro, pill scura + testo chiaro su poster chiaro):
 * ranking-default, nastro netflix, qualità.
 *
 * Polarità opposta a `glassStops` (disegnato per testo sempre chiaro):
 * su poster scuro la pill resta chiara e luminosa (il rank deve emergere),
 * su poster chiaro diventa grafite scura. Solo rgba traslucidi, mai opachi.
 */
export function satinPillStops(topLight: boolean): string {
  return topLight
    ? `<stop offset="0%" stop-color="rgba(30,33,40,0.92)"/><stop offset="100%" stop-color="rgba(20,22,28,0.90)"/>`
    : `<stop offset="0%" stop-color="rgba(255,255,255,0.96)"/><stop offset="100%" stop-color="rgba(255,255,255,0.86)"/>`
}


/** Technical-mark tracking: 0.06em per gap (shared text metrics). */
export const BADGE_TEXT_TRACK_FACTOR = 0.06


/** Pinned glyph-run width (shared estimate + tracking) used by `textLength`. */
export function pinnedBadgeTextWidth(text: string, fs: number, font: BadgeFont = "inter"): number {
  const track = text.length > 1 ? Math.round(BADGE_TEXT_TRACK_FACTOR * fs * (text.length - 1)) : 0
  return Math.max(estimateTextWidth(text, fs, font) + track, fs)
}


/**
 * Largest glyph size `fs <= baseFs` whose pinned run plus the recipe's
 * horizontal padding (`padXFactor × fs`) fits a fixed `targetW`. The low floor
 * guarantees a pathological label still fits the shared box.
 */
export function fitBadgeGlyphFs(
  text: string,
  baseFs: number,
  targetW: number,
  padXFactor: number,
  font: BadgeFont = "inter",
  minFs: number = 4,
): number {
  const floor = Math.max(1, Math.round(minFs))
  for (let fs = Math.max(floor, Math.round(baseFs)); fs > floor; fs--) {
    if (pinnedBadgeTextWidth(text, fs, font) + Math.round(fs * padXFactor) * 2 <= targetW) return fs
  }
  return floor
}


interface BadgeTextBox {
  /** Glyph size (base `fs`, reduced only when a fixed target is pinned). */
  readonly glyphFs: number
  /** Pinned glyph-run width (`textLength`), never wider than the box interior. */
  readonly textW: number
  /** Visible box width (the shared target when pinned, natural otherwise). */
  readonly totalW: number
  /** Visible box height from the BASE `fs`: the common column band. */
  readonly boxH: number
}

// ---------------------------------------------------------------------------
// Satin pill frame of the `standard` family (tier pill, age pill and framed
// A/V marks): one polarity rule for every box in the column.
// ---------------------------------------------------------------------------


/** Pill border 1.5px (shared by every satin frame in the column). */
export const SATIN_PILL_STROKE_WIDTH = 1.5

/** Satin border on a DARK top: light pill, so a light hairline. */
export const SATIN_PILL_STROKE_DARK = "rgba(255,255,255,0.22)"

/** Satin border on a LIGHT top: dark pill, so a dark hairline. */
export const SATIN_PILL_STROKE_LIGHT = "rgba(0,0,0,0.12)"

/** Pill/glyph ink on a LIGHT top (dark pill → white ink). */
export const SATIN_PILL_INK_LIGHT = "rgba(255,255,255,0.95)"

/** Pill/glyph ink on a DARK top (light pill → dark ink). */
export const SATIN_PILL_INK_DARK = "rgba(0,0,0,0.88)"


/** Shared text box of the quality/age recipes (natural or pinned width). */
export function badgeTextBox(
  text: string,
  baseFs: number,
  padXFactor: number,
  font: BadgeFont,
  targetW?: number,
): BadgeTextBox {
  const boxH = badgeBoxHeight(baseFs)
  if (targetW == null) {
    const textW = pinnedBadgeTextWidth(text, baseFs, font)
    return { glyphFs: baseFs, textW, totalW: textW + Math.round(baseFs * padXFactor) * 2, boxH }
  }
  const boxW = Math.max(1, Math.round(targetW))
  const glyphFs = fitBadgeGlyphFs(text, baseFs, boxW, padXFactor, font)
  const px = Math.round(glyphFs * padXFactor)
  // Safety clamp (pathological labels only): the run never spills out of the
  // shared box; `textLength` pins it without changing the box width.
  const textW = Math.min(pinnedBadgeTextWidth(text, glyphFs, font), Math.max(1, boxW - px * 2))
  return { glyphFs, textW, totalW: boxW, boxH }
}

/** Stile `pill` (genere, classifica, extra): bianco caldo spento; su banda chiara resta la grafite di `satinPillStops`. */
export const PILL_TEXT_INK = "#17222a"
export const PILL_STAR_INK = "#8a5a00"
export function pillStops(light: boolean): string {
  return light ? satinPillStops(true) : `<stop offset="0%" stop-color="#e6e3da" stop-opacity="0.92"/><stop offset="100%" stop-color="#d6d2c8" stop-opacity="0.92"/>`
}
