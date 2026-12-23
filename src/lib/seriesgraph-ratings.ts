/**
 * Series Graph community episode ratings (https://seriesgraph.com/developers).
 *
 * These are votes of Series Graph members, NOT IMDb/TMDB votes. One request per
 * show returns every episode, so all thumbnails of a series share it. Needs the
 * instance key `PICTORIUM_SERIESGRAPH_API_KEY`; without one nothing is requested.
 *
 * API terms: icon + name next to every rating, a link to `attribution.url`, and
 * at most 12 h of caching. (Thumbnails draw the icon only, by project choice.) Data (6 h) + rendered thumbnail (4 h) + HTTP copy
 * (1 h + 1 h stale) stay inside that limit: raise one only by lowering another.
 */
import { cacheGet, cacheSet } from "./cache"
import { timedFetch } from "./outbound-stats"
import { envWithFallback } from "@/lib/env-compat"
import { createLogger } from "@/lib/logger"

const log = createLogger("seriesgraph")

const API_BASE = "https://api.seriesgraph.com/v1"
const TIMEOUT_MS = 3_000
const HIT_TTL_MS = 6 * 60 * 60 * 1000
const MISS_TTL_MS = 30 * 60 * 1000
/** Render-cache lifetime of a thumbnail that shows a Series Graph rating. */
export const SERIESGRAPH_RENDER_TTL_MS = 4 * 60 * 60 * 1000
const DEFAULT_PAUSE_MS = 1_000
const MAX_PAUSE_MS = 60_000
const CACHE_TAG = "seriesgraph"

export interface SeriesGraphShow {
  /** `season:episode` (TMDB numbering) → 0-10 rating. Empty = no community votes. */
  readonly ratings: Readonly<Record<string, number>>
  /** Attribution link to show wherever the ratings appear. */
  readonly url: string
}

const inflight = new Map<number, Promise<SeriesGraphShow | null>>()
let pausedUntil = 0

export function getSeriesGraphApiKey(): string | undefined {
  return envWithFallback("SERIESGRAPH_API_KEY")?.trim() || undefined
}

function attributionUrl(raw: unknown, seriesId: number): string {
  if (typeof raw === "string") {
    try {
      const url = new URL(raw)
      if (url.protocol === "https:" && url.hostname === "seriesgraph.com") return url.href
    } catch {
      // Malformed upstream value: use the canonical show page below.
    }
  }
  return `https://seriesgraph.com/show/${seriesId}`
}

function parseShow(data: unknown, seriesId: number): SeriesGraphShow {
  const body = data as { episodes?: unknown; attribution?: { url?: unknown } } | null
  const ratings: Record<string, number> = {}
  for (const item of Array.isArray(body?.episodes) ? body.episodes : []) {
    const { season, episode, rating } = (item ?? {}) as Record<string, unknown>
    if (!Number.isInteger(season) || !Number.isInteger(episode)) continue
    if (typeof rating !== "number" || !(rating > 0 && rating <= 10)) continue
    ratings[`${season}:${episode}`] = rating
  }
  return { ratings, url: attributionUrl(body?.attribution?.url, seriesId) }
}

async function request(seriesId: number, apiKey: string): Promise<SeriesGraphShow | null> {
  try {
    // Own timeout only: the request is shared, so one caller's abort must not
    // cancel it for the others.
    const res = await timedFetch(`${API_BASE}/shows/${seriesId}/episodes`, {
      headers: { "X-API-Key": apiKey, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.status === 429) {
      const seconds = Number(res.headers.get("retry-after"))
      pausedUntil = Date.now() + Math.min(seconds > 0 ? seconds * 1000 : DEFAULT_PAUSE_MS, MAX_PAUSE_MS)
      return null
    }
    // 404: unknown show or no community ratings yet.
    if (!res.ok && res.status !== 404) {
      log.warn("Series Graph request rejected", { status: res.status })
      return null
    }
    const show = parseShow(res.ok ? await res.json() : null, seriesId)
    const hasRatings = Object.keys(show.ratings).length > 0
    cacheSet(`seriesgraph:${seriesId}`, show, [CACHE_TAG], hasRatings ? HIT_TTL_MS : MISS_TTL_MS)
    return show
  } catch {
    // Timeout, network or JSON error: never cached.
    return null
  }
}

/** Every community episode rating of a show, or `null` without a key / on failure. */
export async function fetchSeriesGraphShow(seriesId: number): Promise<SeriesGraphShow | null> {
  const apiKey = getSeriesGraphApiKey()
  if (!apiKey || !Number.isInteger(seriesId) || seriesId <= 0) return null
  const cached = cacheGet<SeriesGraphShow>(`seriesgraph:${seriesId}`)
  if (cached) return cached
  if (Date.now() < pausedUntil) return null
  let pending = inflight.get(seriesId)
  if (!pending) {
    pending = request(seriesId, apiKey).finally(() => inflight.delete(seriesId))
    inflight.set(seriesId, pending)
  }
  return pending
}

/**
 * Attribution link for the show's page in Stremio, or `null` when no Series
 * Graph rating can appear (no key, no votes). A failed lookup still returns the
 * show page: its thumbnails may be served from cache with a rating on them.
 */
export async function seriesGraphLink(seriesId: number): Promise<string | null> {
  if (!getSeriesGraphApiKey()) return null
  const show = await fetchSeriesGraphShow(seriesId)
  if (!show) return attributionUrl(null, seriesId)
  return Object.keys(show.ratings).length > 0 ? show.url : null
}

export function __resetSeriesGraphForTests(): void {
  inflight.clear()
  pausedUntil = 0
}
