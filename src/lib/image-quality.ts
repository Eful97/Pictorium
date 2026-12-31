// Qualità immagini (compressione di poster + miniature episodio), scelta nelle Preferenze del
// client solo senza multi-user (gate
// server in poster-params-hardening.ts). Modulo puro: importabile dal client.
// `medium` = valori storici dei poster (nessun cambio senza scelta esplicita).

export const IMAGE_QUALITIES = ["low", "medium", "high"] as const
export type ImageQuality = (typeof IMAGE_QUALITIES)[number]
export const DEFAULT_IMAGE_QUALITY: ImageQuality = "medium"

export function isImageQuality(v: unknown): v is ImageQuality {
  return typeof v === "string" && (IMAGE_QUALITIES as readonly string[]).includes(v)
}

/** Le miniature hanno un gradino in più (`reduced`, 480px); i poster restano a tre. */
export const THUMBNAIL_QUALITIES = ["low", "reduced", "medium", "high"] as const
export type ThumbnailQuality = (typeof THUMBNAIL_QUALITIES)[number]

export function isThumbnailQuality(v: unknown): v is ThumbnailQuality {
  return typeof v === "string" && (THUMBNAIL_QUALITIES as readonly string[]).includes(v)
}

/** Qualità di codifica per formato (sharp `quality`) dei poster. */
export const POSTER_ENCODE_QUALITY: Record<ImageQuality, { jpeg: number; webp: number; avif: number }> = {
  low: { jpeg: 70, webp: 72, avif: 55 },
  medium: { jpeg: 82, webp: 85, avif: 75 },
  high: { jpeg: 92, webp: 92, avif: 85 },
}

/**
 * Miniature episodio: valori invertiti rispetto ai poster. Qui la scelta cambia
 * anche la larghezza, e più pixel nascondono meglio la compressione: a 320 i
 * difetti si vedono, a 1280 no (e il file pesa circa la metà che a 92).
 */
export const THUMBNAIL_ENCODE_QUALITY: Record<ThumbnailQuality, { jpeg: number; webp: number }> = {
  low: { jpeg: 88, webp: 90 },
  reduced: { jpeg: 85, webp: 87 },
  medium: { jpeg: 82, webp: 85 },
  high: { jpeg: 76, webp: 80 },
}

/** Canvas di riferimento delle miniature (anteprima): gli offset salvati sono px su questa larghezza. */
export const THUMBNAIL_BASE_WIDTH = 320

/** Larghezza fissa delle miniature di `/meta` con il multi-user attivo. */
export const THUMBNAIL_MULTI_USER_WIDTH = 480

/**
 * Larghezza delle miniature emesse da `/meta` per qualità (tutte in
 * `THUMBNAIL_WIDTHS`). Solo i poster restano a canvas fisso: per le miniature
 * la qualità è risoluzione + compressione.
 */
export const THUMBNAIL_QUALITY_WIDTH: Record<ThumbnailQuality, 320 | 480 | 640 | 1280> = {
  low: 320,
  reduced: 480,
  medium: 640,
  high: 1280,
}
