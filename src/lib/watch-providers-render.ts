/**
 * Fila "Dove guardare": icone provider quadrate arrotondate (il chiamante
 * ha già troncato a `wpm`; nessun chip "+N"). Bitmap `{png,w,h}`
 * come gli altri badge network, così il layout esistente la tratta da logo.
 * Mai throw: nessun logo caricabile → null (il poster resta invariato).
 */

import { MAX_WATCH_MAX } from "@/lib/regions"
import type { WatchProvider } from "@/lib/watch-providers"


const TMDB_IMG_BASE = process.env.TMDB_IMG_URL || "https://image.tmdb.org/t/p"
const LOGO_SIZE = "w92"
const SAFE_LOGO_PATH = /^\/[A-Za-z0-9_.-]{1,80}$/

export type WatchLogoLoader = (logoPath: string, signal?: AbortSignal) => Promise<Buffer | null>

const logoCache = new Map<string, Buffer>()
const LOGO_CACHE_MAX = 100

/** Loader di default: path validato (mai interpolato libero), cache in memoria. */
export const loadWatchProviderLogo: WatchLogoLoader = async (logoPath, signal) => {
  if (!SAFE_LOGO_PATH.test(logoPath)) return null
  const hit = logoCache.get(logoPath)
  if (hit) return hit
  try {
    const { fetchImg } = await import("./poster-render-helpers")
    const buf = await fetchImg(`${TMDB_IMG_BASE}/${LOGO_SIZE}${logoPath}`, signal)
    if (logoCache.size >= LOGO_CACHE_MAX) logoCache.delete(logoCache.keys().next().value!)
    logoCache.set(logoPath, buf)
    return buf
  } catch {
    return null
  }
}

export async function renderWatchProviderRow(
  providers: readonly WatchProvider[],
  iconPx: number,
  loadLogo: WatchLogoLoader = loadWatchProviderLogo,
  signal?: AbortSignal,
  /**
   * Forma (solo il rapporto) della cornice network: le icone si dispongono a
   * griglia con le colonne che le fanno stare più grandi nella cornice
   * (1 = colonna, N = riga). Assente = fila singola storica.
   */
  frameTarget?: { w: number; h: number } | null,
): Promise<{ png: Buffer; w: number; h: number } | null> {
  if (providers.length === 0 || iconPx < 8) return null
  try {
    const sharp = (await import("sharp")).default
    const radius = Math.round(iconPx * 0.22)
    const mask = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${iconPx}" height="${iconPx}"><rect width="${iconPx}" height="${iconPx}" rx="${radius}" fill="#fff"/></svg>`,
    )
    const shown = providers.slice(0, MAX_WATCH_MAX)
    const loaded: Array<Buffer | null> = await Promise.all(
      shown.map(async (p) => {
        const buf = await loadLogo(p.logoPath, signal)
        if (!buf) return null
        return sharp(buf)
          .resize(iconPx, iconPx, { fit: "cover" })
          .ensureAlpha()
          .composite([{ input: mask, blend: "dest-in" }])
          .png()
          .toBuffer()
      }),
    )
    const icons: Buffer[] = loaded.filter((b) => b !== null)
    if (icons.length === 0) return null

    const slots = icons
    const gap = Math.round(iconPx * 0.18)
    const n = slots.length
    let cols = n
    if (frameTarget && frameTarget.w > 0 && frameTarget.h > 0) {
      let best = 0
      for (let c = 1; c <= n; c++) {
        const rows = Math.ceil(n / c)
        const gw = c * iconPx + (c - 1) * gap
        const gh = rows * iconPx + (rows - 1) * gap
        const scale = Math.min(frameTarget.w / gw, frameTarget.h / gh)
        if (scale > best * 1.001) { best = scale; cols = c }
      }
    }
    const rows = Math.ceil(n / cols)
    const w = cols * iconPx + (cols - 1) * gap
    const h = rows * iconPx + (rows - 1) * gap
    const png = await sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite(slots.map((input, i) => ({ input, left: (i % cols) * (iconPx + gap), top: Math.floor(i / cols) * (iconPx + gap) })))
      .png()
      .toBuffer()
    return { png, w, h }
  } catch {
    return null
  }
}
