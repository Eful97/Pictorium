/**
 * IMDb ratings through the Trakt API (`GET /<kind>/<id>/ratings?extended=all`
 * returns `imdb: { rating, votes, link }` next to the Trakt, TMDB, Metascore and
 * Rotten Tomatoes scores). Only the instance client ID is needed (no user
 * login); without one every function is a no-op that makes no request.
 *
 * Fail-open everywhere: any transport/HTTP/parse error, a 429 or a `null` IMDb
 * rating resolves to `null` so the caller falls back to its next source.
 * Successes are cached 12 h, genuine "no value" answers 30 min, failures never.
 * A 429 pauses every Trakt rating call until `Retry-After` (capped) instead of
 * hammering the Standard limit (500 GET / 5 min per client ID + IP).
 */
import { cacheGet, cacheSet } from "./cache"
import { timedFetch } from "./outbound-stats"
import { combineAbortSignals } from "@/lib/abort-signal"
import { createLogger } from "@/lib/logger"
import { getTraktClientId, traktApiBase, traktHeaders } from "@/lib/trakt-api"

const log = createLogger("trakt-ratings")

const TIMEOUT_MS = 3_000
const HIT_TTL_MS = 12 * 60 * 60 * 1000
const MISS_TTL_MS = 30 * 60 * 1000
const DEFAULT_PAUSE_MS = 60_000
const MAX_PAUSE_MS = 5 * 60_000
const CACHE_TAG = "trakt-ratings"
const IMDB_ID_RE = /^tt\d+$/

interface Outcome {
  rating: number | null
  /** The id is unknown to Trakt under this kind (try the other one). */
  notFound: boolean
}

const NONE: Outcome = { rating: null, notFound: false }
const inflight = new Map<string, Promise<Outcome>>()
let pausedUntil = 0
let rateLimited = 0

/** Process-local counters for the status page. */
export function traktRatingsRuntimeInfo() {
  return { configured: !!getTraktClientId(), paused: Date.now() < pausedUntil, rateLimited }
}

function parseImdbRating(data: unknown): number | null {
  const imdb = (data as { imdb?: { rating?: unknown } } | null)?.imdb
  const raw = imdb?.rating
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? parseFloat(raw) : NaN
  return Number.isFinite(n) && n > 0 && n <= 10 ? Math.round(n * 10) / 10 : null
}

function retryAfterMs(res: Response): number {
  const seconds = Number(res.headers.get("retry-after"))
  const ms = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_PAUSE_MS
  return Math.min(ms, MAX_PAUSE_MS)
}

async function request(path: string, clientId: string, signal?: AbortSignal): Promise<Outcome> {
  try {
    const res = await timedFetch(`${traktApiBase()}${path}?extended=all`, {
      headers: traktHeaders(clientId),
      signal: combineAbortSignals(signal, TIMEOUT_MS),
    })
    if (res.status === 429) {
      rateLimited++
      pausedUntil = Date.now() + retryAfterMs(res)
      log.warn("Trakt rate limited, pausing rating lookups", { until: new Date(pausedUntil).toISOString() })
      return NONE
    }
    // 404 / 204 (empty body): the id is not a resource of this kind.
    if (res.status === 404 || res.status === 204) {
      cacheSet(`trakt:imdb:${path}`, { rating: null }, [CACHE_TAG], MISS_TTL_MS)
      return { rating: null, notFound: true }
    }
    if (!res.ok) {
      log.warn("Trakt ratings request rejected", { status: res.status })
      return NONE
    }
    const rating = parseImdbRating(await res.json())
    cacheSet(`trakt:imdb:${path}`, { rating }, [CACHE_TAG], rating === null ? MISS_TTL_MS : HIT_TTL_MS)
    return { rating, notFound: false }
  } catch {
    // Timeout, abort, network or JSON error: never cached.
    return NONE
  }
}

async function lookup(path: string, signal?: AbortSignal): Promise<Outcome> {
  const clientId = getTraktClientId()
  if (!clientId) return NONE
  // Cached answers cost no request, so they are served during a 429 pause too.
  const cached = cacheGet<{ rating: number | null }>(`trakt:imdb:${path}`)
  if (cached) return { rating: cached.rating, notFound: false }
  if (Date.now() < pausedUntil) return NONE
  // Concurrent lookups of one resource share a single request.
  let pending = inflight.get(path)
  if (!pending) {
    pending = request(path, clientId, signal).finally(() => inflight.delete(path))
    inflight.set(path, pending)
  }
  return pending
}

/** IMDb rating (0-10) of a movie or series, by IMDb id. */
export async function fetchTraktImdbTitleRating(
  imdbId: string | null | undefined,
  mediaType?: string | null,
  signal?: AbortSignal,
): Promise<number | null> {
  if (typeof imdbId !== "string" || !IMDB_ID_RE.test(imdbId)) return null
  const primary = mediaType === "tv" || mediaType === "series" ? "shows" : "movies"
  const secondary = primary === "movies" ? "shows" : "movies"
  const first = await lookup(`/${primary}/${imdbId}/ratings`, signal)
  if (first.rating !== null || !first.notFound) return first.rating
  return (await lookup(`/${secondary}/${imdbId}/ratings`, signal)).rating
}

/** IMDb rating (0-10) of one episode, by the series IMDb id. */
export async function fetchTraktEpisodeImdbRating(
  imdbId: string | null | undefined,
  season: number,
  episode: number,
  signal?: AbortSignal,
): Promise<number | null> {
  if (typeof imdbId !== "string" || !IMDB_ID_RE.test(imdbId)) return null
  if (!Number.isInteger(season) || !Number.isInteger(episode) || season < 0 || episode < 0) return null
  return (await lookup(`/shows/${imdbId}/seasons/${season}/episodes/${episode}/ratings`, signal)).rating
}

export function __resetTraktRatingsForTests(): void {
  inflight.clear()
  pausedUntil = 0
}
