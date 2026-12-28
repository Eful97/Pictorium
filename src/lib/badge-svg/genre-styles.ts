import type { BadgeFont } from "../badge-styles"
import { escSvg, BADGE_BOX_PAD_X_FACTOR, GENRE_INK_STAR_INK, GENRE_PILL_PAD_X_FACTOR, STAR_GRADIENT_DEF, genreBadgeSafePad, genrePillHeight } from "./core"
import { GenreParts, buildGenreTextFlow, genreBadgeSvgDims, starToneDefs } from "./genre-basic"
import { TEXT_LOGO_HALO, TOP_SHADOW_FILTER, TOP_SHADOW_PAD, glassStops } from "./primitives"

/** Spessore VISIBILE dell'alone ink (px sul box): lo stroke è centrato
 *  sull'edge del glifo, quindi `stroke-width` = 2 × questo valore (stessa
 *  ricetta del wordmark, `buildTextLogoSvg`). */
export const GENRE_INK_HALO_WIDTH = 1


/** Delta di lightness HSL del secondo stop del gradiente ink. */
export const GENRE_INK_LIGHTNESS_STEP = 0.12


/**
 * Contrasto minimo (WCAG 2, testo normale) del glifo ink contro la banda del
 * poster. Sotto questa soglia l'accento viene schiarito mantenendo hue e
 * saturazione: gli accenti blu/viola profondi (`#032541` su una banda scura
 * misura 1.59:1) restano illeggibili con il solo gradiente storico.
 */
export const INK_MIN_GLYPH_CONTRAST = 4.5

/** Passo della ricerca di lightness; bound superiore come i solver accento. */
const INK_LIGHTNESS_SEARCH_STEP = 0.02
const INK_LIGHTNESS_MAX = 0.94


function hexChannels(hex: string): [number, number, number] | null {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return null
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
}


/** RGB [0,255] → HSL (H 0-360, S/L 0-1). Copia locale delle equazioni di
 *  `accent-color.ts` (foglia che le tiene private): nessuna seconda pipeline
 *  di accento, solo la conversione necessaria a derivare lo stop chiaro. */
function hslFromRgb(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255, gn = g / 255, bn = b / 255
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn)
  const l = (max + min) / 2, d = max - min
  if (d === 0) return { h: 0, s: 0, l }
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === rn) h = ((gn - bn) / d) % 6
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  h *= 60
  if (h < 0) h += 360
  return { h, s, l }
}


function rgbFromHsl(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let r1 = 0, g1 = 0, b1 = 0
  if (h < 60) { r1 = c; g1 = x }
  else if (h < 120) { r1 = x; g1 = c }
  else if (h < 180) { g1 = c; b1 = x }
  else if (h < 240) { g1 = x; b1 = c }
  else if (h < 300) { r1 = x; b1 = c }
  else { r1 = c; b1 = x }
  return [
    Math.max(0, Math.min(255, Math.round((r1 + m) * 255))),
    Math.max(0, Math.min(255, Math.round((g1 + m) * 255))),
    Math.max(0, Math.min(255, Math.round((b1 + m) * 255))),
  ]
}


function toHex2(n: number): string {
  return n.toString(16).padStart(2, "0")
}


/**
 * Secondo stop del gradiente ink: stesso hue/saturazione dell'accento a
 * L + `GENRE_INK_LIGHTNESS_STEP` (clamp 0..1). Non-hex/malformato → null
 * (nessun colore inventato: il builder ricade sull'inchiostro di ricetta).
 */
export function accentInkLightHex(hex: string | null | undefined, step = GENRE_INK_LIGHTNESS_STEP): string | null {
  if (!hex) return null
  const ch = hexChannels(hex)
  if (!ch) return null
  const { h, s, l } = hslFromRgb(ch[0], ch[1], ch[2])
  const [r, g, b] = rgbFromHsl(h, s, Math.max(0, Math.min(1, l + step)))
  return `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`
}


function relativeLuminance(r: number, g: number, b: number): number {
  const f = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}


function contrastRatio(a: number[], b: number[]): number {
  const l1 = relativeLuminance(a[0], a[1], a[2])
  const l2 = relativeLuminance(b[0], b[1], b[2])
  const hi = Math.max(l1, l2), lo = Math.min(l1, l2)
  return (hi + 0.05) / (lo + 0.05)
}


/**
 * Accento ink leggibile su una banda di polarità nota: hue e saturazione
 * restano quelli dell'accento, la lightness si muove solo quanto serve per
 * raggiungere `INK_MIN_GLYPH_CONTRAST` contro il fondo rappresentativo di
 * quella polarità. Un accento già leggibile è restituito INTATTO (stessa
 * stringa: i byte storici non cambiano). Senza `bandLight` il comportamento è
 * quello storico (solo il gradiente `accentInkLightHex`).
 *
 * Il fondo rappresentativo è volutamente conservativo: `#141821` per la banda
 * scura e `#D8D8D8` per la chiara, cioè gli stessi valori su cui sono misurati
 * i contrasti nei test. Non è un campione per-immagine: la pipeline accento
 * per-banda resta quella di `adaptiveAccentHexForBand`.
 */
const INK_BAND_DARK: readonly [number, number, number] = [20, 24, 33]
const INK_BAND_LIGHT: readonly [number, number, number] = [216, 216, 216]

export function accessibleInkHex(
  hex: string | null | undefined,
  bandLight: boolean | undefined,
  step = GENRE_INK_LIGHTNESS_STEP,
): { readonly base: string | null; readonly light: string | null } {
  const light = accentInkLightHex(hex, step)
  if (!hex || bandLight === undefined || !light) return { base: light, light }
  const ch = hexChannels(hex)
  if (!ch) return { base: light, light }
  const band = [...(bandLight ? INK_BAND_LIGHT : INK_BAND_DARK)]
  if (contrastRatio(ch, band) >= INK_MIN_GLYPH_CONTRAST) return { base: hex, light }
  const { h, s, l } = hslFromRgb(ch[0], ch[1], ch[2])
  // Banda scura: si schiarisce. Banda chiara: si scurisce. Mai entrambe.
  const direction = bandLight ? -1 : 1
  for (let k = 1; k <= 40; k++) {
    const lift = l + direction * INK_LIGHTNESS_SEARCH_STEP * k
    if (lift < 0 || lift > INK_LIGHTNESS_MAX) break
    const rgb = rgbFromHsl(h, s, lift)
    if (contrastRatio(rgb, band) < INK_MIN_GLYPH_CONTRAST) continue
    const base = `#${toHex2(rgb[0])}${toHex2(rgb[1])}${toHex2(rgb[2])}`
    const [lr, lg, lb] = rgbFromHsl(h, s, Math.max(0, Math.min(1, lift + step)))
    return { base, light: `#${toHex2(lr)}${toHex2(lg)}${toHex2(lb)}` }
  }
  return { base: hex, light }
}


/**
 * Stile `ink` (badge genere/rating): tipografia NUDA come `shadow` (stessa
 * geometria, stesso text flow a segmenti, safe pad e shadow pad), fill dei
 * glifi = accento risolto in gradiente orizzontale (accento → L+0.12) e alone
 * scuro 1px sotto (stessa ricetta del wordmark, `TEXT_LOGO_HALO`) con la sola
 * ombra 3D condivisa `tds`. Nessuna placca/bordo/satinatura. Accento
 * assente/invalido → inchiostro di ricetta (`fallbackInk`), mai un colore
 * inventato. La stella NON segue i glifi: resta off-white minimale
 * (`GENRE_INK_STAR_INK`, adattato sul fondo chiaro da `inkStarInkFor`), mai il
 * gradiente oro degli altri stili, anche sopra l'alone.
 */
const GENRE_INK_PALE = 0.55

export function buildGenreInkSvg(
  genreName: string,
  voteStr: string,
  yearStr: string,
  fs: number,
  accentColor: string | null | undefined,
  fallbackInk: string,
  textOffsetX = 0,
  parts?: GenreParts,
  font: BadgeFont = "inter",
  /** Override fill stella (default: off-white minimale, mai oro). */
  starFill?: string,
  /**
   * Polarità della banda locale sotto il badge (stessa bandiera già usata dal
   * chiamante per il testo). Presente = l'accento viene schiarito/scurito
   * quanto basta a raggiungere `INK_MIN_GLYPH_CONTRAST` sul fondo
   * rappresentativo di quella polarità; assente = solo il gradiente storico
   * (byte-identico).
   */
  bandLight?: boolean,
) {
  // Geometria identica a `shadow` (bare typography, nessun contenitore).
  const dims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, parts, undefined, font)
  const shadowPad = 8
  const shadowDrop = 5
  const safePad = genreBadgeSafePad(fs)
  const renderW = dims.totalW + shadowPad * 2 + safePad * 2
  const renderH = dims.svgH + shadowDrop
  const textParts = buildGenreTextFlow({
    genreName,
    voteStr,
    yearStr,
    fs,
    centerX: renderW / 2 + textOffsetX,
    y: shadowDrop + (dims.svgH - shadowDrop) / 2,
    parts,
    starFill: starFill ?? GENRE_INK_STAR_INK,
    font,
  })
  const lifted = accessibleInkHex(accentColor, bandLight)
  const baseHex = bandLight !== undefined ? lifted.base : accentColor
  const lightHex = bandLight !== undefined ? lifted.light : accentInkLightHex(accentColor)
  // Su banda scura l'accento va schiarito verso il bianco: da pieno si leggeva poco.
  const pale = (hex: string | null | undefined) => (hex && !bandLight ? mixHex(hex, GENRE_INK_PALE) : hex)
  const inkFill = baseHex && lightHex ? "url(#gik)" : fallbackInk
  const gradDef = inkFill === "url(#gik)"
    ? `<linearGradient id="gik" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${pale(baseHex)}"/><stop offset="100%" stop-color="${pale(lightHex)}"/></linearGradient>`
    : ""
  const defs = `<defs>${gradDef}${starToneDefs(parts)}${TOP_SHADOW_FILTER}</defs>`
  // Due passate: alone scuro (solo stroke, `fill="none"`) sotto, inchiostro
  // sopra. Gli attributi inline dei segmenti (fill-opacity del bullet, fill
  // della stella) restano quelli del text flow: la stella si porta il proprio
  // fill (off-white minimale) anche nel layer d'alone. Nessun gradiente oro
  // (`starg`) nel ink: la stella non e mai dorata in questa modalita.
  const haloEl = `<g fill="none" stroke="${TEXT_LOGO_HALO}" stroke-width="${GENRE_INK_HALO_WIDTH * 2}" stroke-linejoin="round">${textParts}</g>`
  // Voto in bianco (solo nel layer d'inchiostro: nell'alone resta `fill="none"`).
  const inkParts = !bandLight && inkFill === "url(#gik)" && voteStr
    ? textParts.replace(new RegExp(`<text ([^>]*>${escSvg(voteStr).replace(".", "\\.")}</text>)`), `<text fill="#ffffff" $1`)
    : textParts
  const inkEl = `<g fill="${inkFill}">${inkParts}</g>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}<g filter="url(#tds)">${haloEl}${inkEl}</g></svg>`
  return { svg, w: renderW, h: renderH }
}


export function buildGenreBorderedSvg(genreName: string, voteStr: string, yearStr: string, fs: number, textColor: string, topLight: boolean, textOffsetX = 0, parts?: GenreParts, starFill?: string, font: BadgeFont = "inter") {
  const dims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, parts, undefined, font)
  const padX = Math.round(fs * BADGE_BOX_PAD_X_FACTOR)
  const borderW = 2
  const renderW = dims.textContentW + padX * 2
  const boxH = dims.svgH
  const r = Math.round(fs * 0.55)
  const borderColor = topLight ? "rgba(0,0,0,0.50)" : "rgba(255,255,255,0.60)"
  const bgFill = topLight ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.32)"
  const textParts = buildGenreTextFlow({ genreName, voteStr, yearStr, fs, centerX: renderW / 2 + textOffsetX, y: boxH / 2, parts, starFill, font })
  const defs = `<defs>${STAR_GRADIENT_DEF}</defs>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${boxH}" viewBox="0 0 ${renderW} ${boxH}">${defs}<rect x="${borderW / 2}" y="${borderW / 2}" width="${renderW - borderW}" height="${boxH - borderW}" rx="${r}" fill="${bgFill}" stroke="${borderColor}" stroke-width="${borderW}"/><g fill="${textColor}">${textParts}</g></svg>`
  return { svg, w: renderW, h: boxH }
}


export function buildGenreGlassSvg(genreName: string, voteStr: string, yearStr: string, fs: number, textColor: string, topLight: boolean, textOffsetX = 0, parts?: GenreParts, starFill?: string, font: BadgeFont = "inter") {
  const dims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, parts, undefined, font)
  const padX = Math.round(fs * BADGE_BOX_PAD_X_FACTOR)
  const renderW = dims.textContentW + padX * 2
  const boxH = dims.svgH
  const r = Math.round(fs * 0.6)
  const stops = glassStops(topLight)
  const borderColor = topLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.22)"
  const textParts = buildGenreTextFlow({ genreName, voteStr, yearStr, fs, centerX: renderW / 2 + textOffsetX, y: boxH / 2, parts, starFill, font })
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${boxH}" viewBox="0 0 ${renderW} ${boxH}"><defs>${STAR_GRADIENT_DEF}<linearGradient id="gg" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient></defs><rect width="${renderW}" height="${boxH}" rx="${r}" fill="url(#gg)" stroke="${borderColor}" stroke-width="1.5"/><g fill="${textColor}">${textParts}</g></svg>`
  return { svg, w: renderW, h: boxH }
}


/** Accent usabile per i materiali tonali: hex valido e non il neutro `#555555`. */
export function usableAccent(accent: string | null | undefined): string | null {
  return accent && /^#[0-9a-fA-F]{6}$/.test(accent) && accent.toLowerCase() !== "#555555" ? accent : null
}


/** Miscela lineare RGB di un hex verso bianco (`w>0`) o nero (`w<0`). */
export function mixHex(hex: string, w: number): string {
  const n = parseInt(hex.slice(1), 16)
  const target = w >= 0 ? 255 : 0
  const k = Math.abs(w)
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (target - v) * k))
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`
}


/**
 * Stile `tinta` (genere/rating): pill tonale — velo neutro sotto (leggibilità
 * su artwork qualsiasi) + accent al 32% con bordo accent al 60%; testo e
 * stella nella versione chiara dell'accent (banda chiara: versione scura).
 * Accent assente → stessa ricetta in bianco neutro, mai un colore inventato.
 */
export function buildGenreTintSvg(genreName: string, voteStr: string, yearStr: string, fs: number, accentColor: string | null | undefined, bottomLight: boolean, parts?: GenreParts, font: BadgeFont = "inter", padTop = 0) {
  const dims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, parts, undefined, font)
  // Genere (padTop 0) = metriche della pill genere (stessa altezza/linea
  // visiva, mai più alta verso il logo); top badge = metriche box classifica.
  const padX = Math.round(fs * (padTop ? BADGE_BOX_PAD_X_FACTOR : GENRE_PILL_PAD_X_FACTOR))
  const boxW = dims.textContentW + padX * 2
  const boxH = padTop ? dims.svgH : genrePillHeight(fs)
  const renderW = boxW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD + padTop
  const oy = padTop
  const ox = TOP_SHADOW_PAD
  const a = usableAccent(accentColor) ?? "#ffffff"
  const ink = bottomLight ? mixHex(a, -0.65) : mixHex(a, 0.78)
  const veil = bottomLight ? "rgba(255,255,255,0.62)" : "rgba(0,0,0,0.50)"
  const textParts = buildGenreTextFlow({ genreName, voteStr, yearStr, fs, centerX: ox + boxW / 2, y: oy + boxH / 2, parts, starFill: ink, font })
  const r = boxH / 2
  const body = `<rect x="${ox}" y="${oy}" width="${boxW}" height="${boxH}" rx="${r}" fill="${veil}" filter="url(#tds)"/>` +
    `<rect x="${ox + 0.6}" y="${oy + 0.6}" width="${boxW - 1.2}" height="${boxH - 1.2}" rx="${r}" fill="${a}" fill-opacity="0.32" stroke="${a}" stroke-opacity="0.6" stroke-width="1.2"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}"><defs>${starToneDefs(parts)}${TOP_SHADOW_FILTER}</defs>${body}<g fill="${ink}">${textParts}</g></svg>`
  return { svg, w: renderW, h: renderH }
}


/**
 * Stile `sfumato` (genere/rating): placca scura (banda chiara: placca chiara)
 * con cornice in gradiente diagonale bianco → accent → bianco tenue. Testo ad
 * alto contrasto, stella oro. Accent assente → cornice solo bianca.
 */
export function buildGenreGradientBorderSvg(genreName: string, voteStr: string, yearStr: string, fs: number, accentColor: string | null | undefined, bottomLight: boolean, parts?: GenreParts, font: BadgeFont = "inter", padTop = 0) {
  const dims = genreBadgeSvgDims(fs, genreName, voteStr, yearStr, parts, undefined, font)
  // Genere (padTop 0) = metriche della pill genere (stessa altezza/linea
  // visiva, mai più alta verso il logo); top badge = metriche box classifica.
  const padX = Math.round(fs * (padTop ? BADGE_BOX_PAD_X_FACTOR : GENRE_PILL_PAD_X_FACTOR))
  const boxW = dims.textContentW + padX * 2
  const boxH = padTop ? dims.svgH : genrePillHeight(fs)
  const renderW = boxW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD + padTop
  const oy = padTop
  const ox = TOP_SHADOW_PAD
  const a = usableAccent(accentColor) ?? "#ffffff"
  const plate = bottomLight ? "rgba(255,255,255,0.80)" : "rgba(10,14,24,0.74)"
  const ink = bottomLight ? "rgba(0,0,0,0.85)" : "rgba(255,255,255,0.95)"
  const edge = bottomLight ? "#000000" : "#ffffff"
  const textParts = buildGenreTextFlow({ genreName, voteStr, yearStr, fs, centerX: ox + boxW / 2, y: oy + boxH / 2, parts, font })
  const defs = `<defs>${STAR_GRADIENT_DEF}<linearGradient id="gsf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${edge}" stop-opacity="0.9"/><stop offset="0.5" stop-color="${a}"/><stop offset="1" stop-color="${edge}" stop-opacity="0.25"/></linearGradient>${TOP_SHADOW_FILTER}</defs>`
  const body = `<rect x="${ox + 0.8}" y="${oy + 0.8}" width="${boxW - 1.6}" height="${boxH - 1.6}" rx="${boxH / 2}" fill="${plate}" stroke="url(#gsf)" stroke-width="1.6" filter="url(#tds)"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}${body}<g fill="${ink}">${textParts}</g></svg>`
  return { svg, w: renderW, h: renderH }
}
