import * as tmdbApi from "@/lib/tmdb"
import { hasJWOffers } from "@/lib/justwatch"
import { lookupTheatrical } from "@/lib/theatrical-remote"
import {
  availabilityProbeCanMatter,
  extractDigitalReleaseDate,
  extractProviderAvailability,
  extractTheatricalReleaseDate,
  isWithinDetectionWindow,
  resolveTheatricalPhase,
  type TheatricalPhase,
} from "@/lib/pre-release"

/**
 * Rilevatore pre-digitale condiviso (poster + filtro cataloghi), così "Al
 * cinema" sul poster e "nascosto" nel catalogo concordano sempre.
 *
 * Ordine delle fonti:
 * 1. Snapshot giornaliero `pictorium-theatrical-database` (memoria, zero rete):
 *    titolo in lista = prova positiva di "non ancora digitale"; titolo assente
 *    (regione coperta e completa) = poster normale; assente da una regione
 *    troncata = dato ignoto, si passa al punto 2. Per i soli titoli in lista un controllo
 *    TMDB leggero fa da uscita anticipata se nel frattempo è diventato digitale.
 * 2. Senza snapshot utilizzabile (non caricato, scaduto, regione assente):
 *    TMDB release_dates (type 4) + watch providers, e JustWatch solo se il
 *    verdetto può ancora cambiare (`availabilityProbeCanMatter`). La data al
 *    cinema è quella regionale (type 2/3), con `release_date` come riserva.
 *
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

/** Fail-open: ogni errore (anche sincrono) diventa null, mai un'eccezione. */
async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn()
  } catch {
    return null
  }
}

/**
 * Gate dei chiamanti: un titolo presente nello snapshot va rilevato anche se la
 * `release_date` principale è fuori finestra (uscita regionale molto successiva).
 */
export function shouldDetectPreDigital(tmdbId: number, regionCode: string, releaseDate: string | null): boolean {
  return !!lookupTheatrical(tmdbId, regionCode).entry || isWithinDetectionWindow(releaseDate)
}

export async function detectPreDigital(input: PreDigitalDetectInput): Promise<PreDigitalDetection> {
  const snap = lookupTheatrical(input.tmdbId, input.regionCode)
  if (!snap.covered) return detectLive(input)
  // Regione coperta, id assente: verdetto DECISO "non pre-digitale". `jwAvailable`
  // resta un valore noto (false, non null): null significa "indeciso" e farebbe
  // scadere il poster con TTL effimero (poster-freshness) per ogni titolo.
  if (!snap.entry) return { phase: null, digitalDate: null, jwAvailable: false }
  return detectListed(input, snap.entry)
}

/** Titolo in lista nello snapshot: prova positiva, con uscita anticipata via TMDB. */
async function detectListed(
  input: PreDigitalDetectInput,
  entry: { theatrical: string | null; digital: string | null },
): Promise<PreDigitalDetection> {
  const { tmdbId, theatricalDate, regionCode, apiKey, signal, timeoutMs } = input
  const [relDates, wp] = await Promise.all([
    safe(() => tmdbApi.getReleaseDates("movie", tmdbId, apiKey, signal, timeoutMs)),
    safe(() => tmdbApi.getWatchProviders("movie", tmdbId, apiKey, signal, timeoutMs)),
  ])
  const digitalDate = (relDates ? extractDigitalReleaseDate(relDates, regionCode) : null) ?? entry.digital
  const jwAvailable = extractProviderAvailability(wp, regionCode) === true
  const phase = resolveTheatricalPhase({
    mediaType: "movie",
    theatricalDate: entry.theatrical ?? theatricalDate,
    digitalDate,
    jwAvailable,
  })
  return { phase, digitalDate, jwAvailable }
}

/** Fallback live: TMDB prima, JustWatch solo nei casi dubbi. */
async function detectLive(input: PreDigitalDetectInput): Promise<PreDigitalDetection> {
  const { tmdbId, title, theatricalDate, regionCode, apiKey, signal, timeoutMs } = input
  const [relDates, wp] = await Promise.all([
    safe(() => tmdbApi.getReleaseDates("movie", tmdbId, apiKey, signal, timeoutMs)),
    safe(() => tmdbApi.getWatchProviders("movie", tmdbId, apiKey, signal, timeoutMs)),
  ])
  const digitalDate = relDates ? extractDigitalReleaseDate(relDates, regionCode) : null
  const regional = relDates ? extractTheatricalReleaseDate(relDates, regionCode) : null
  const theatrical = regional ?? theatricalDate
  // Solo un esito positivo dei watch providers cambia il verdetto (l'assenza è
  // dato ignoto, mai false).
  let jwAvailable: boolean | null = extractProviderAvailability(wp, regionCode) === true ? true : null
  if (jwAvailable !== true) {
    if (availabilityProbeCanMatter(theatrical, digitalDate)) {
      const jw = await safe(() => hasJWOffers(tmdbId, "MOVIE", title, regionCode, signal))
      if (jw !== null) jwAvailable = jw
    } else {
      // Verdetto già deciso senza JW (data digitale passata / film fuori finestra):
      // valore noto, così la freschezza non lo tratta come indeciso (TTL effimero).
      jwAvailable = false
    }
  }
  // Uscita regionale futura senza data digitale né offerte: "Prossimamente"
  // anche se JW non risponde. Non vale per la riserva `release_date`.
  const regionalUpcoming = !!regional && Date.parse(regional) > Date.now() && !digitalDate && jwAvailable !== true
  const phase = regionalUpcoming
    ? "upcoming"
    : resolveTheatricalPhase({ mediaType: "movie", theatricalDate: theatrical, digitalDate, jwAvailable })
  return { phase, digitalDate, jwAvailable }
}
