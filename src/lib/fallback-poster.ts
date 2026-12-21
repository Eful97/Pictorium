import { userFetch } from "@/lib/http"

// Settings-only records (an order or a plot saved without a poster) have no
// `posterPath`: the first TMDB poster stands in. One request per title for the
// whole session: rows mount lazily and may remount without refetching.
const posterCache = new Map<string, Promise<string | null>>()

export function loadFallbackPoster(
  tmdbId: number,
  mediaType: "movie" | "tv",
  lang: string | null | undefined,
  tmdbKey: string | null | undefined,
): Promise<string | null> {
  const cacheKey = `${mediaType}:${tmdbId}`
  const hit = posterCache.get(cacheKey)
  if (hit) return hit
  const base = (lang || "en").split("-")[0]
  const request = userFetch(`/api/tmdb/${tmdbId}/images?type=${mediaType}&languages=${encodeURIComponent(`${base},en,null`)}`, {
    headers: tmdbKey ? { "x-api-key": tmdbKey } : undefined,
  })
    .then((res) => res.json())
    .then((data): string | null => data?.posters?.[0]?.file_path ?? null)
    .catch(() => {
      posterCache.delete(cacheKey)
      return null
    })
  posterCache.set(cacheKey, request)
  return request
}
