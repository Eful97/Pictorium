import type { BadgeFont } from "../badge-styles"
import { escSvg, fontFamilyFor, textFitAttrs } from "./core"
import { TOP_SHADOW_FILTER, TOP_SHADOW_PAD, badgeTextBox } from "./primitives"
import { AGE_KNOCKOUT_PAD_X_FACTOR } from "./quality-naked"

/** Cornice come frazione dell'altezza box (≈ 5/137 dei PNG). */
const AGE_ARTWORK_BEZEL_FACTOR = 0.036

/** Raggio esterno come frazione dell'altezza box. */
const AGE_ARTWORK_RADIUS_FACTOR = 0.16

/** Lettere (bianco caldo, nessun effetto). */
const AGE_ARTWORK_INK = "#f1f1ef"


/**
 * @param boxH altezza box opzionale (gruppo qualità `artwork`: stessa altezza
 *   degli adesivi PNG, `ARTWORK_HEIGHT_FACTOR`); assente = box età standard.
 */
export function buildAgeArtworkSvg(
  label: string,
  fs: number,
  font: BadgeFont = "inter",
  targetW?: number,
  boxH?: number,
) {
  const { glyphFs, textW, totalW, boxH: stdH } = badgeTextBox(label, fs, AGE_KNOCKOUT_PAD_X_FACTOR, font, targetW)
  const H = boxH ?? stdH
  const W = totalW
  const r = Math.round(H * AGE_ARTWORK_RADIUS_FACTOR)
  const b = Math.max(2, Math.round(H * AGE_ARTWORK_BEZEL_FACTOR))
  const ix = TOP_SHADOW_PAD + b
  const iy = TOP_SHADOW_PAD + b
  const iw = Math.max(1, W - b * 2)
  const ih = Math.max(1, H - b * 2)
  const ir = Math.max(0, r - Math.round(b * 0.8))
  const renderW = W + TOP_SHADOW_PAD * 2
  const renderH = H + TOP_SHADOW_PAD * 2
  const cx = TOP_SHADOW_PAD + W / 2
  const cy = TOP_SHADOW_PAD + H / 2 - H * 0.05
  const lineH = Math.max(1.5, H * 0.018)
  const lineY = TOP_SHADOW_PAD + H - H * 0.22
  const family = fontFamilyFor(label, font)
  const defs =
    `<defs>` +
    `<linearGradient id="awbz" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eceef0"/><stop offset=".4" stop-color="#8d939a"/><stop offset=".65" stop-color="#cfd3d8"/><stop offset="1" stop-color="#6f757d"/></linearGradient>` +
    `<linearGradient id="awbd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#141415"/><stop offset="1" stop-color="#030303"/></linearGradient>` +
    `<radialGradient id="awrd" cx="1" cy="1" r="1" gradientTransform="translate(1 1) scale(.55 .6) translate(-1 -1)"><stop offset="0" stop-color="#ff2a18" stop-opacity=".8"/><stop offset=".45" stop-color="#b00d0d" stop-opacity=".35"/><stop offset="1" stop-color="#660000" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="awgl" cx="0" cy="1" r="1" gradientTransform="translate(0 1) scale(.38 .75) translate(0 -1)"><stop offset="0" stop-color="#ffffff" stop-opacity="1"/><stop offset=".35" stop-color="#ffffff" stop-opacity=".6"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="awln" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8a1414" stop-opacity=".55"/><stop offset=".6" stop-color="#c81c1c" stop-opacity=".9"/><stop offset="1" stop-color="#ff3a22"/></linearGradient>` +
    `<filter id="awdt" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="9"/><feColorMatrix type="matrix" values="0 0 0 0 .75  0 0 0 0 .75  0 0 0 0 .75  0 0 0 9 -5.6"/></filter>` +
    `<filter id="awmt" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".7 .12" numOctaves="3" seed="2" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.4 .85" result="m"/><feComposite in="SourceGraphic" in2="m" operator="arithmetic" k1="0" k2="1" k3="-.25" k4="0" result="g"/><feComposite in="g" in2="SourceGraphic" operator="in"/></filter>` +
    `<clipPath id="awoc"><rect x="${TOP_SHADOW_PAD}" y="${TOP_SHADOW_PAD}" width="${W}" height="${H}" rx="${r}"/></clipPath>` +
    `<clipPath id="awcp"><rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="${ir}"/></clipPath>` +
    `${TOP_SHADOW_FILTER}</defs>`
  const bezel = `<rect x="${TOP_SHADOW_PAD}" y="${TOP_SHADOW_PAD}" width="${W}" height="${H}" rx="${r}" fill="url(#awbz)" filter="url(#awmt)"/>` +
    `<rect x="${TOP_SHADOW_PAD}" y="${TOP_SHADOW_PAD}" width="${W}" height="${H}" fill="url(#awgl)" clip-path="url(#awoc)"/>`
  const plate = `<rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" rx="${ir}" fill="url(#awbd)"/>` +
    `<g clip-path="url(#awcp)">` +
    `<rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="#ffffff" filter="url(#awdt)" opacity=".11"/>` +
    `<rect x="${ix}" y="${iy}" width="${iw}" height="${ih}" fill="url(#awrd)"/>` +
    `<rect x="${ix}" y="${lineY}" width="${iw}" height="${lineH}" fill="url(#awln)"/></g>`
  const text = `<text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-family="${family}" font-weight="700" font-size="${glyphFs}" letter-spacing="0.06em" fill="${AGE_ARTWORK_INK}"${textFitAttrs(textW)}>${escSvg(label)}</text>`
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">${defs}<g filter="url(#tds)">${bezel}${plate}${text}</g></svg>`,
    w: renderW,
    h: renderH,
  }
}

// --- Color helpers (shared native recipes) ---
