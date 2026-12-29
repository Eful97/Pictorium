import { cacheGet, cacheGetShared, cacheSet } from "./cache"
import { timedFetch } from "./outbound-stats"
import { createLogger } from "@/lib/logger"
import { createCircuitBreaker, parseRetryAfterMs } from "@/lib/circuit-breaker"
import { raceWithAbort } from "@/lib/abort-signal"
import { hashMdbKeyForQuota } from "@/lib/mdblist-quota"

const log = createLogger("omdb")

/** Fonti che OMDb può fornire, con gli stessi id usati in `rsrc`. */
export const OMDB_SOURCES = ["imdb", "tomatoes", "metacritic"] as const
export type OmdbSource = (typeof OMDB_SOURCES)[number]

export interface OmdbRatings {
  /** Voti in decimi (0-10), solo quelli presenti. */
  sources: Partial<Record<OmdbSource, number>>
  imdbVotes: number | null
  /** Trama breve di IMDb, solo in inglese. */
  plot: string | null
}

/** `ratings` null = titolo sconosciuto; `failed` = esito temporaneo, da non congelare in cache. */
export interface OmdbResult {
  ratings: OmdbRatings | null
  failed: boolean
}

const FAILED: OmdbResult = { ratings: null, failed: true }
const TIMEOUT_MS = 1500
const SUCCESS_TTL_MS = 24 * 60 * 60 * 1000
const MISS_TTL_MS = 2 * 60 * 60 * 1000
// Chiave rifiutata o quota giornaliera esaurita (OMDb risponde 401 a entrambe):
// si ferma solo quella chiave. Finestra breve: le chiavi nuove funzionano solo
// dopo la conferma via email.
const KEY_PARK_MS = 15 * 60 * 1000
const KEY_PARK_MAX = 500

const breaker = createCircuitBreaker({ name: "omdb", failureThreshold: 3, backoffMs: 30_000 })
const parkedUntil = new Map<string, number>()
const inflight = new Map<string, Promise<OmdbResult>>()

export function __resetOmdbForTest(): void {
  breaker.reset()
  parkedUntil.clear()
  inflight.clear()
}

function parkKey(keyHash: string, ms: number): void {
  parkedUntil.delete(keyHash)
  if (parkedUntil.size >= KEY_PARK_MAX) parkedUntil.delete(parkedUntil.keys().next().value!)
  parkedUntil.set(keyHash, Date.now() + ms)
}

/** "8.7", "89%", "82/100", "82" → decimi; "N/A", fuori scala o zero → null. */
function toTenths(raw: unknown, max: 10 | 100): number | null {
  const m = typeof raw === "string" ? /^(\d+(?:\.\d+)?)(?:%|\/100?)?$/.exec(raw.trim()) : null
  if (!m) return null
  const n = Number(m[1])
  if (n <= 0 || n > max) return null
  return Math.round((n * 100) / max) / 10
}

export function parseOmdbRatings(data: Record<string, unknown>): OmdbRatings {
  const list = Array.isArray(data.Ratings) ? (data.Ratings as Array<{ Source?: unknown; Value?: unknown } | null>) : []
  const sources: OmdbRatings["sources"] = {}
  const imdb = toTenths(data.imdbRating, 10)
  const tomatoes = toTenths(list.find((r) => r?.Source === "Rotten Tomatoes")?.Value, 100)
  const metacritic = toTenths(data.Metascore, 100)
  if (imdb !== null) sources.imdb = imdb
  if (tomatoes !== null) sources.tomatoes = tomatoes
  if (metacritic !== null) sources.metacritic = metacritic
  const votes = typeof data.imdbVotes === "string" ? data.imdbVotes.replaceAll(",", "") : ""
  const plot = typeof data.Plot === "string" ? data.Plot.trim() : ""
  return { sources, imdbVotes: /^\d+$/.test(votes) ? Number(votes) : null, plot: plot && plot !== "N/A" ? plot : null }
}

async function fetchUpstream(imdbId: string, key: string, keyHash: string, cacheKey: string): Promise<OmdbResult> {
  if (breaker.isOpen()) return FAILED
  try {
    const base = (process.env.OMDB_API_URL || "https://www.omdbapi.com").replace(/\/+$/, "")
    const res = await timedFetch(
      `${base}/?i=${encodeURIComponent(imdbId)}&apikey=${encodeURIComponent(key)}`,
      { signal: AbortSignal.timeout(TIMEOUT_MS) },
    )
    if (res.status >= 500) {
      breaker.recordFailure(parseRetryAfterMs((n) => res.headers.get(n)))
      return FAILED
    }
    if (!res.ok) {
      breaker.recordSuccess()
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        parkKey(keyHash, parseRetryAfterMs((n) => res.headers.get(n)) ?? KEY_PARK_MS)
      }
      return FAILED
    }
    const data = (await res.json()) as Record<string, unknown> | null
    breaker.recordSuccess()
    if (data?.Response === "True") {
      const ratings = parseOmdbRatings(data)
      cacheSet(cacheKey, { ratings, failed: false }, ["omdb"], SUCCESS_TTL_MS)
      return { ratings, failed: false }
    }
    // Solo "titolo sconosciuto" è un miss vero; gli altri errori sono temporanei.
    if (typeof data?.Error === "string" && /not found|incorrect imdb id/i.test(data.Error)) {
      const miss: OmdbResult = { ratings: null, failed: false }
      cacheSet(cacheKey, miss, ["omdb"], MISS_TTL_MS)
      return miss
    }
    return FAILED
  } catch (e) {
    breaker.recordFailure()
    log.warn("OMDb fetch failed", { error: e instanceof Error ? e.message : String(e) })
    return FAILED
  }
}

/**
 * Voti e trama OMDb per un id IMDb (BYOK: senza chiave il chiamante non deve arrivare
 * qui). La cache è per titolo: i dati non dipendono dalla chiave. L'inflight
 * invece la include, così una chiave non valida non fa fallire chi ne ha una
 * buona. Il trasporto ha solo il timeout interno: se un chiamante abbandona,
 * la risposta già pagata in quota finisce comunque in cache. Mai reject.
 */
export async function fetchOmdbRatings(imdbId: string, key: string, signal?: AbortSignal): Promise<OmdbResult> {
  const cacheKey = `omdb:ratings:v2:${imdbId}`
  const cached = cacheGet<OmdbResult>(cacheKey)
  if (cached) return cached
  const keyHash = hashMdbKeyForQuota(key)
  if ((parkedUntil.get(keyHash) ?? 0) > Date.now()) return FAILED
  const flightKey = `${imdbId}:${keyHash}`
  let flight = inflight.get(flightKey)
  if (!flight) {
    // Riavvio o replica: la risposta già pagata è in KV.
    flight = cacheGetShared<OmdbResult>(cacheKey, ["omdb"])
      .then((shared) => shared ?? fetchUpstream(imdbId, key, keyHash, cacheKey))
      .finally(() => inflight.delete(flightKey))
    inflight.set(flightKey, flight)
  }
  return raceWithAbort(flight, signal).catch(() => FAILED)
}
