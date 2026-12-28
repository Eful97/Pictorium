// Stili qualità `gerarchia` e `filetto`: solo testo Oswald, nessuna placca.
// Un bitmap per elemento (maniglie e home come gli altri stili); la
// disposizione in righe la decide `renderQualityBadgeGroup`.
import { escSvg, estimateTextWidth, fontFamilyFor } from "./core"
import { TOP_SHADOW_PAD, bareInkShadow } from "./primitives"

export type QualityListStyle = "gerarchia" | "filetto"

export function isQualityListStyle(style: string | null | undefined): style is QualityListStyle {
  return style === "gerarchia" || style === "filetto"
}

/** Etichette estese dei marchi Dolby (scritte, non loghi). */
export const QUALITY_LIST_DOLBY_LABELS: Readonly<Record<string, string>> = {
  combo: "DOLBY VISION · ATMOS",
  dv: "DOLBY VISION",
  atmos: "DOLBY ATMOS",
}

export function buildQualityListSvg(
  label: string,
  fs: number,
  style: QualityListStyle,
  /** `true` = il tier (grande); gli altri marchi sono righe piccole. */
  isTier: boolean,
  topLight: boolean,
  /** Lato dell'asta di `filetto`. */
  side: "left" | "right" = "right",
) {
  const text = label.toLocaleUpperCase()
  const gerarchia = style === "gerarchia"
  const efs = Math.round(fs * (isTier ? (gerarchia ? 3 : 2.4) : 0.95))
  const ls = isTier ? 0 : Math.round(efs * (gerarchia ? 0.08 : 0.16) * 100) / 100
  // Margine sulla stima: resvg ignora `textLength` e le maiuscole tracciate
  // sono più larghe della media.
  const textW = Math.round(estimateTextWidth(text, efs, "oswald") * (isTier ? 1 : 1.18) + ls * [...text].length)
  const underline = gerarchia && isTier
  const textH = Math.round(efs * (isTier ? 1.15 : 1.35))
  const boxH = textH + (underline ? Math.round(fs * 0.45) : 0)
  // Filetto: asta sul bordo interno della scatola, a tutta altezza, così le
  // scatole impilate senza spazio compongono un'asta continua.
  const ruleW = style === "filetto" ? Math.max(2, Math.round(fs * 0.18)) : 0
  const ruleSpace = ruleW ? ruleW + Math.round(fs * 0.55) : 0
  const totalW = textW + ruleSpace
  const renderW = totalW + TOP_SHADOW_PAD * 2
  const renderH = boxH + TOP_SHADOW_PAD * 2
  // Ancorato al lato del poster: l'errore della stima cade verso l'interno.
  const tx = TOP_SHADOW_PAD + (side === "left" ? ruleSpace : 0)
  const textX = side === "left" ? tx : tx + textW
  const ink = topLight ? "#111111" : "#ffffff"
  const parts = [
    `<text x="${textX}" text-anchor="${side === "left" ? "start" : "end"}" y="${TOP_SHADOW_PAD + textH / 2}" dominant-baseline="central" font-family="${fontFamilyFor(text, "oswald")}" font-weight="${isTier ? 700 : 600}" font-size="${efs}" letter-spacing="${ls}">${escSvg(text)}</text>`,
  ]
  if (underline) parts.push(`<rect x="${tx}" y="${TOP_SHADOW_PAD + textH}" width="${textW}" height="${Math.max(2, Math.round(fs * 0.16))}"/>`)
  // Asta senza ombra: l'alone di una scatola non sporca il tratto di quella sopra.
  const rule = ruleW ? `<rect x="${side === "left" ? TOP_SHADOW_PAD : TOP_SHADOW_PAD + totalW - ruleW}" y="${TOP_SHADOW_PAD}" width="${ruleW}" height="${boxH}"/>` : ""
  const shadow = topLight ? "" : bareInkShadow("qls")
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}"><defs>${shadow}</defs><g fill="${ink}"${topLight ? "" : ` filter="url(#qls)"`}>${parts.join("")}</g><g fill="${ink}">${rule}</g></svg>`
  return { svg, w: renderW, h: renderH }
}
