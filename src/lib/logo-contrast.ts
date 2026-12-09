/**
 * Leggibilità del logo sul poster.
 *
 * I loghi TMDB sono quasi sempre bianchi o quasi neri, e il poster sotto può
 * avere la stessa luminosità: il risultato è un logo che sparisce. Qui si misura
 * il contrasto tra l'inchiostro del logo e la fascia di poster su cui cade, e si
 * usa per due cose: scegliere meglio a parità di lingua, e — quando non c'è
 * scelta — decidere se serve una velatura sotto al logo.
 */

import sharp from "sharp"
import { contrastRatio, relativeLuminance } from "./accent-color"
import { computeRegionStats, STD_H, STD_W } from "./image-utils"

/**
 * Soglia minima: il livello WCAG per testo grande e grafica, che è esattamente
 * quello che un logo rappresenta.
 */
export const LOGO_CONTRAST_MIN = 3.0

/**
 * Luminanza dell'INCHIOSTRO del logo: media sui soli pixel abbastanza opachi.
 * Un logo è quasi tutto trasparente, quindi la media su tutta l'immagine
 * misurerebbe soprattutto il nulla e darebbe sempre lo stesso valore.
 * Ritorna null quando non c'è abbastanza inchiostro per dire qualcosa.
 */
export async function logoInkLuminance(logoBuf: Buffer): Promise<number | null> {
  try {
    const { data, info } = await sharp(logoBuf)
      .resize(120, 120, { fit: "inside" })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    let sum = 0
    let n = 0
    for (let i = 0; i < data.length; i += info.channels) {
      if (data[i + 3] < 128) continue
      sum += relativeLuminance(data[i], data[i + 1], data[i + 2])
      n++
    }
    if (n < 16) return null
    return sum / n
  } catch {
    return null
  }
}

/**
 * Luminanza della fascia di poster su cui il logo verrà composto. Il rettangolo
 * arriva da `computeLogoLayout`, così si misura esattamente ciò che starà dietro
 * al logo e non il poster nel suo insieme.
 */
export async function posterLogoZoneLuminance(
  posterBuf: Buffer,
  zone: { left: number; top: number; width: number; height: number },
): Promise<number | null> {
  const stats = await computeRegionStats(
    posterBuf,
    Math.max(0, zone.left),
    Math.max(0, zone.top),
    Math.min(STD_W, zone.width),
    Math.min(STD_H, zone.height),
  )
  if (!stats) return null
  return relativeLuminance(stats.meanR, stats.meanG, stats.meanB)
}

/**
 * Contrasto WCAG tra logo e fascia. `null` per uno dei due significa "non
 * misurabile": si ritorna la soglia, cioè "non intervenire", perché inventare
 * un valore basso farebbe comparire velature su poster che non ne hanno bisogno.
 */
export function logoContrast(logoLum: number | null, zoneLum: number | null): number {
  if (logoLum === null || zoneLum === null) return LOGO_CONTRAST_MIN
  return contrastRatio(logoLum, zoneLum)
}

/**
 * Quanto deve essere forte la velatura sotto al logo, 0..1, dato il contrasto
 * misurato. Sopra la soglia è esattamente 0 (nessun pixel dipinto); sotto cresce
 * in proporzione a quanto manca, e si ferma a 0.25: un velo leggero che aiuta
 * senza diventare un alone visibile sul fondo.
 */
export const LOGO_SCRIM_MAX = 0.25

export function logoScrimStrength(contrast: number): number {
  if (!Number.isFinite(contrast) || contrast >= LOGO_CONTRAST_MIN) return 0
  const shortfall = (LOGO_CONTRAST_MIN - Math.max(contrast, 1)) / (LOGO_CONTRAST_MIN - 1)
  return Math.min(LOGO_SCRIM_MAX, Math.max(0, shortfall) * LOGO_SCRIM_MAX)
}

/**
 * Memo limitata (FIFO) della velatura rasterizzata.
 *
 * `buildLogoScrim` è pura rispetto alla geometria clampata (w×h), alla
 * polarità dell'inchiostro e alle due alpha già quantizzate con `toFixed(3)`
 * dentro l'SVG. La chiave usa ESATTAMENTE le due stringhe quantizzate del
 * gradiente (centro + stop al 60%): due strength che producono lo stesso SVG
 * condividono il buffer, e un hit restituisce byte identici a una rasterizzazione
 * fresca. La velatura si ripete a ogni render dello stesso titolo (stesse
 * dimensioni logo, stesso contrasto), quindi il raster viene pagato una volta
 * sola. Il buffer è condiviso e i consumer (sharp) lo leggono soltanto.
 *
 * Tetto esplicito con eviction FIFO delete-first (stessa policy di
 * `textLogoBufferCache`/`autoFitCache`): la Map resta limitata per tutta la
 * vita del processo.
 */
const LOGO_SCRIM_CACHE_MAX_ENTRIES = 200
const logoScrimCache = new Map<string, Buffer>()

/**
 * Velatura ellittica sfumata da comporre SOTTO al logo. Il centro è scuro o
 * chiaro a seconda di dove sta l'inchiostro: un logo scuro su poster scuro va
 * schiarito, non ulteriormente scurito.
 */
export async function buildLogoScrim(
  width: number,
  height: number,
  strength: number,
  lightLogo: boolean,
  maxW: number = STD_W,
  maxH: number = STD_H,
): Promise<Buffer | null> {
  if (strength <= 0 || width <= 0 || height <= 0) return null
  // Il riquadro è poco più largo del logo: la sfumatura deve morire fuori dai bordi,
  // altrimenti si vedrebbe l'alone come una macchia con un contorno. Il clamp
  // alla tela non è un dettaglio: un logo a piena larghezza produrrebbe un
  // riquadro più grande del poster, e sharp rifiuta di comporlo.
  const w = Math.min(Math.round(width * 1.2), Math.round(maxW))
  const h = Math.min(Math.round(height * 1.5), Math.round(maxH))
  if (w <= 0 || h <= 0) return null
  const rgb = lightLogo ? "0,0,0" : "255,255,255"
  const qStrength = strength.toFixed(3)
  const qFade = (strength * 0.45).toFixed(3)
  const key = `${w}x${h}\u0000${rgb}\u0000${qStrength}\u0000${qFade}`
  const cached = logoScrimCache.get(key)
  if (cached) return cached
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">`
    + `<defs><radialGradient id="s" cx="50%" cy="50%" r="50%">`
    + `<stop offset="0%" stop-color="rgba(${rgb},${qStrength})"/>`
    + `<stop offset="60%" stop-color="rgba(${rgb},${qFade})"/>`
    + `<stop offset="100%" stop-color="rgba(${rgb},0)"/>`
    + `</radialGradient></defs>`
    + `<rect width="${w}" height="${h}" fill="url(#s)"/></svg>`
  const png = await sharp(Buffer.from(svg)).png().toBuffer()
  if (logoScrimCache.size >= LOGO_SCRIM_CACHE_MAX_ENTRIES) {
    const first = logoScrimCache.keys().next().value
    if (first) logoScrimCache.delete(first)
  }
  logoScrimCache.set(key, png)
  return png
}

/**
 * Ombra portata del logo titolo (opt-in `lsh=1`): sagoma alpha del logo, sfocata,
 * nera a 0.65 (stessa intensità dell'ombra 3D dei badge) e spostata in basso.
 * Il raster dipende solo dal bitmap del logo già ridimensionato, quindi si
 * memoizza per identità del buffer (`resizeLogoCached` restituisce lo stesso
 * buffer per le stesse dimensioni); WeakMap = nessun tetto da gestire.
 */
const LOGO_SHADOW_ALPHA = 0.65
const logoShadowCache = new WeakMap<Buffer, { png: Buffer; pad: number; dy: number }>()

export async function buildLogoShadow(
  logoPng: Buffer,
  logoW: number,
  logoH: number,
): Promise<{ png: Buffer; pad: number; dy: number } | null> {
  if (logoW <= 0 || logoH <= 0) return null
  const hit = logoShadowCache.get(logoPng)
  if (hit) return hit
  const sigma = Math.min(8, Math.max(1.5, Math.min(logoW, logoH) * 0.05))
  const pad = Math.ceil(sigma * 3)
  const dy = Math.max(1, Math.round(sigma * 0.8))
  const W = logoW + pad * 2
  const H = logoH + pad * 2
  const { data } = await sharp(logoPng)
    .ensureAlpha()
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extractChannel(3)
    .blur(sigma)
    .raw()
    .toBuffer({ resolveWithObject: true })
  // Intensità applicata qui: in sharp `linear` agisce sui colori, non sull'alpha.
  for (let i = 0; i < data.length; i++) data[i] = Math.round(data[i] * LOGO_SHADOW_ALPHA)
  const png = await sharp({ create: { width: W, height: H, channels: 3, background: { r: 0, g: 0, b: 0 } } })
    .joinChannel(data, { raw: { width: W, height: H, channels: 1 } })
    .png()
    .toBuffer()
  const out = { png, pad, dy }
  logoShadowCache.set(logoPng, out)
  return out
}
