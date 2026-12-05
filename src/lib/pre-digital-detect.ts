import * as tmdbApi from "@/lib/tmdb"
import { hasJWOffers } from "@/lib/justwatch"
import {
  extractDigitalReleaseDate,
  extractProviderAvailability,
  resolveTheatricalPhase,
  type TheatricalPhase,
} from "@/lib/pre-release"

/**
 * Rilevatore pre-digitale condiviso (poster + filtro cataloghi): stessa
 * precedenza JustWatch > TMDB release_dates (type 4) > TMDB watch providers,
 * quindi "Al cinema" sul poster e "nascosto" nel catalogo concordano sempre.
 * Il tetto di tempo resta al chiamante (ognuno ha il proprio budget).
 * Ogni errore è fail-open: il verdetto resta com'è, mai un flip per un buco dati.
 */
export interface PreDigitalDetection {
  phase: TheatricalPhase | null
  digitalDate: string | null
  jwAvailable: boolean | null
}

export interface PreDigitalDetectInput {
  tmdbId: number
  /** Titolo per la ricerca JW (senza, il match per tmdbId fallisce quasi sempre). */
  title: string | null
  /** Data teatrale TMDB `YYYY-MM-DD` o null. */
  theatricalDate: string | null
  regionCode: string
  apiKey?: string
  signal?: AbortSignal
  timeoutMs: number
}

export async function detectPreDigital(input: PreDigitalDetectInput): Promise<PreDigitalDetection> {
  const { tmdbId, title, theatricalDate, regionCode, apiKey, signal, timeoutMs } = input
  const [relDates, jw] = await Promise.all([
    tmdbApi.getReleaseDates("movie", tmdbId, apiKey, signal, timeoutMs).catch(() => null),
    hasJWOffers(tmdbId, "MOVIE", title, regionCode, signal).catch(() => null),
  ])
  const digitalDate = relDates ? extractDigitalReleaseDate(relDates, regionCode) : null
  // JW non ha risposto/trovato il titolo (ricerca per titolo, top 5): secondo
  // parere per tmdbId dai watch providers TMDB della regione. Solo un esito
  // positivo cambia il verdetto.
  let jwAvailable = jw
  if (jwAvailable !== true) {
    try {
      const wp = await tmdbApi.getWatchProviders("movie", tmdbId, apiKey, signal, timeoutMs)
      if (extractProviderAvailability(wp, regionCode) === true) jwAvailable = true
    } catch { /* fail-open: verdetto invariato */ }
  }
  const phase = resolveTheatricalPhase({ mediaType: "movie", theatricalDate, digitalDate, jwAvailable })
  return { phase, digitalDate, jwAvailable }
}
