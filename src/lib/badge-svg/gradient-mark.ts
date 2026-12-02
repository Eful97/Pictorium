import type { BadgeFont } from "../badge-styles"
import { AV_PLATE_RADIUS_FACTOR, AV_PLATE_STROKE_WIDTH, GRADIENT_PLATE_BG, GRADIENT_PLATE_STROKE } from "../quality-badge-styles"
import { BADGE_BOX_PAD_X_FACTOR, escSvg, fontFamilyFor, textFitAttrs } from "./core"
import { TOP_SHADOW_FILTER, TOP_SHADOW_PAD, badgeTextBox } from "./primitives"

/** Peso dei glifi `gradient` (extra-bold: è l'unico inchiostro della resa). */
export const GRADIENT_MARK_FONT_WEIGHT = 900


/** Id del gradiente orizzontale dentro l'SVG del singolo marchio (ogni badge
 *  è un documento SVG a sé, rasterizzato separatamente: nessun conflitto). */
export const GRADIENT_MARK_GRADIENT_ID = "gmg"


/**
 * Marchio `gradient`: testo extra-bold su una placca scura traslucida.
 *
 * Geometria CONDIVISA con la colonna qualità/età (`badgeTextBox` +
 * `badgeBoxHeight(fs)` come banda verticale, padding simmetrico
 * `TOP_SHADOW_PAD`, tracking tecnico `0.06em` con `textLength` pinnato sulla
 * stima `textFitAttrs`), così stack/offset/scale/cap e correzioni per-item a
 * valle restano quelli di ogni altro stile. La placca di fondo è un unico
 * `<rect>` col raggio condiviso delle placche A/V
 * (`AV_PLATE_RADIUS_FACTOR`), sempre scuro
 * (`GRADIENT_PLATE_BG`: indipendente da `topLight`, come
 * premium/knockout/nova). L'ombra 3D condivisa (`TOP_SHADOW_FILTER`) avvolge
 * l'intero lockup (placca + testo), come le altre placche. `fill` è un hex
 * solido (tier/età) oppure la lista di stop di un gradiente ORIZZONTALE
 * (`x1="0" y1="0" x2="1" y2="0"`, primo stop a sinistra, ultimo a destra) per
 * i marchi A/V. `targetW` (colonna del gruppo) pinna la banda alla larghezza
 * visibile del 4K riducendo il font (`fitBadgeGlyphFs`), mai stirando i
 * glifi; senza `targetW` resta la larghezza naturale.
 */
export function buildGradientMarkSvg(
  label: string,
  fs: number,
  /** Hex solido oppure stop del gradiente orizzontale. */
  fill: string | readonly string[],
  font: BadgeFont = "inter",
  /** Fixed visible box width (group column); absent = natural width. */
  targetW?: number,
) {
  const { glyphFs, textW, totalW, boxH } = badgeTextBox(label, fs, BADGE_BOX_PAD_X_FACTOR, font, targetW)
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD * 2
  const ox = TOP_SHADOW_PAD
  const oy = TOP_SHADOW_PAD
  const stops = typeof fill === "string" || fill.length === 0 ? null : fill
  // Un array vuoto non è un gradiente valido: si ricade sull'hex passato.
  const ink = stops
    ? `url(#${GRADIENT_MARK_GRADIENT_ID})`
    : typeof fill === "string"
      ? fill
      : "#ffffff"
  const gradDef = stops
    ? `<linearGradient id="${GRADIENT_MARK_GRADIENT_ID}" x1="0" y1="0" x2="1" y2="0">${stops
        .map((stop, i) => `<stop offset="${stops.length > 1 ? Math.round((i * 100) / (stops.length - 1)) : 0}%" stop-color="${stop}"/>`)
        .join("")}</linearGradient>`
    : ""
  const defs = `<defs>${gradDef}${TOP_SHADOW_FILTER}</defs>`
  // Placca scura dietro i glifi (rettangolo arrotondato) col raggio condiviso
  // delle placche A/V, così bordo esterno sulla colonna e glifo dentro valgono
  // anche qui. Bordo hairline della famiglia (`GRADIENT_PLATE_STROKE`, come le
  // placche A/V): lo stroke è centrato sulla path, quindi il rect è inset di
  // metà spessore (0.75px) e il bordo esterno visibile resta ESATTAMENTE sul
  // box storico — footprint invariato, nessuna geometria mossa.
  const plateR = Math.round(boxH * AV_PLATE_RADIUS_FACTOR)
  const plateStrokeW = AV_PLATE_STROKE_WIDTH
  const plateEl = `<rect x="${ox + plateStrokeW / 2}" y="${oy + plateStrokeW / 2}" width="${Math.max(1, totalW - plateStrokeW)}" height="${Math.max(1, boxH - plateStrokeW)}" rx="${plateR}" fill="${GRADIENT_PLATE_BG}" stroke="${GRADIENT_PLATE_STROKE}" stroke-width="${plateStrokeW}"/>`
  const textEl = `<text x="${ox + totalW / 2}" y="${oy + boxH / 2}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(label, font)}" font-weight="${GRADIENT_MARK_FONT_WEIGHT}" font-size="${glyphFs}" letter-spacing="0.06em" fill="${ink}"${textFitAttrs(textW)}>${escSvg(label)}</text>`
  // Un'ombra sola sull'intero lockup (placca + glifi), come le altre placche.
  const bodyEl = `<g filter="url(#tds)">${plateEl}${textEl}</g>`
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}${bodyEl}</svg>`, w: renderW, h: renderH }
}

// ---------------------------------------------------------------------------
// `strip`: ONE merged plate for the whole quality group (tier · age · A/V
// marks). Additive layout selected by the `strip` quality style; never a
// second renderer — it reuses the shared box recipe (`badgeTextBox`,
// `badgeBoxHeight`, `fitBadgeGlyphFs`, `TOP_SHADOW_FILTER`) and the plate
// material of the `gradient` family (`GRADIENT_PLATE_BG`/stroke/radius).
//
// Every segment is its own glyph run (one `<text>` per label, `textLength`
// pinned on the shared estimate) joined by a `·` separator drawn at 0.45
// opacity. The whole lockup is a single SVG/raster with ONE 3D shadow filter,
// so the historic 1 bitmap per mark (6 resvg + 6 filters for a full stack)
// collapses to 1 + 1. Segment boxes are returned in bitmap coordinates so the
// per-item report keeps the stable identities (`quality:tier`, `quality:age`,
// `quality:combo:dv-atmos`, `quality:format:<fmt>`) and the existing
// anchor/scale/offset chain.
// ---------------------------------------------------------------------------
