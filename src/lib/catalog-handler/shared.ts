import { createLogger } from "@/lib/logger"
import { envWithFallback } from "@/lib/env-compat"

export const log = createLogger("catalog")


// Tetto per-titolo TMDB nei cataloghi Stremio (fail-open): oltre il tetto il
// titolo esce con i dati della classifica (nome/anno) invece di appendere
// l'intera risposta oltre la deadline client (~10s). I dettagli poster usano
// 8s (POSTER_TMDB_TIMEOUT_MS): qui meno, perché 10-20 titoli viaggiano in
// parallelo e uno straggler non deve mai costare la risposta.
export const CATALOG_TMDB_TIMEOUT_MS = (() => {
  const raw = envWithFallback("CATALOG_TMDB_TIMEOUT_MS")
  const n = raw ? parseInt(raw, 10) : 2500
  return Number.isFinite(n) && n >= 500 && n <= 15000 ? n : 2500
})()


/** Signal per-titolo nei cataloghi (stesso pattern del tetto loghi a riga ~350). */
export function catalogTimeoutSignal(): AbortSignal | undefined {
  return typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
    ? AbortSignal.timeout(CATALOG_TMDB_TIMEOUT_MS)
    : undefined
}


export interface StremioMeta {
  id: string
  type: string
  name: string
  poster: string | null
  background?: string
  banner?: string
  /** Render landscape con logo baked-in (solo titoli landscape): NuvioTV lo
   *  legge, il `banner` (pulito) resta per gli altri client. Assente = portrait. */
  landscapePoster?: string
  logo?: string
  releaseInfo?: string
  imdbRating?: string
  genres?: string[]
  description?: string
  posterShape?: string
  /** Navigazione video solo film (parità Easy): `behaviorHints` con
   *  `defaultVideoId` = id emesso + `hasScheduledVideos:false`, `videos:[]`.
   *  Assente sulle serie (byte-identiche). */
  behaviorHints?: {
    defaultVideoId?: string
    hasScheduledVideos?: boolean
  }
  videos?: Array<{ id: string }>
}


export type StremioCatalogType = "movie" | "series" | "all"
