import { getExternalIds } from "@/lib/tmdb"

interface ImdbCacheEntry {
  value: string | null
  expiry: number
}

const IMDB_ID_CACHE_MAX = 2000
const imdbIdCache = new Map<string, ImdbCacheEntry>()

// Map bounded FIFO con TTL, condivisa dalle due memo id qui sotto.
function boundedSet(cache: Map<string, ImdbCacheEntry>, max: number, key: string, value: string | null, ttlMs: number): void {
  if (cache.size >= max) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, { value, expiry: Date.now() + ttlMs })
}

export async function resolveImdbId(mediaType: "movie" | "tv", tmdbId: number, apiKey?: string, timeoutMs = 30000, signal?: AbortSignal): Promise<string | null> {
  const cacheKey = `${mediaType}:${tmdbId}`
  const cached = imdbIdCache.get(cacheKey)
  if (cached && Date.now() < cached.expiry) return cached.value
  try {
    const result = await getExternalIds(mediaType, tmdbId, apiKey, signal, timeoutMs).then((r) => r.imdb_id ?? null)
    const ttl = result !== null ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000
    boundedSet(imdbIdCache, IMDB_ID_CACHE_MAX, cacheKey, result, ttl)
    return result
  } catch {
    // Cancellation (budget abort) means "unknown", not "no IMDb id": never
    // freeze a null on an aborted signal, the retry must refetch upstream.
    if (signal?.aborted) return null
    boundedSet(imdbIdCache, IMDB_ID_CACHE_MAX, cacheKey, null, 60_000)
    return null
  }
}

export function __clearImdbCache(): void {
  imdbIdCache.clear()
}
