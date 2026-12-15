// @vitest-environment node
/**
 * Episode ratings provider registry.
 *
 * With no configuration the thumbnail ★ uses Trakt's per-episode IMDb rating
 * when a client ID is set, then the IMDb dataset, then the TMDB episode vote
 * (the route-owned leg). Cinemeta and the removed ShowGrid are never consulted:
 * their legacy values are aliases of the default and unknown values warn and
 * use it. The IMDb dataset is disabled in tests (`PICTORIUM_IMDB_DATASETS_URL`
 * is `off`), so without a client ID the default is the TMDB leg.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  __resetEpisodeRatingsProviderWarnings,
  getEpisodeRatingsProvider,
  resolveEpisodeRatingsProvider,
  resolveEpisodeVoteProvenance,
} from "@/lib/episode-ratings-provider"
import { thumbnailCacheKey } from "@/lib/thumbnail-renderer"
import { cacheClear } from "@/lib/cache"
import { __resetTraktRatingsForTests } from "@/lib/trakt-imdb-ratings"

const originalFetch = globalThis.fetch

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

function capturedWarnings(spy: { mock: { calls: unknown[][] } }): string {
  return spy.mock.calls.map((call) => call.map(String).join(" ")).join("\n")
}

beforeEach(() => {
  cacheClear()
  __resetEpisodeRatingsProviderWarnings()
  __resetTraktRatingsForTests()
})

afterEach(() => {
  globalThis.fetch = originalFetch
  delete process.env.PICTORIUM_TRAKT_CLIENT_ID
  delete process.env.TRAKT_API_URL
  vi.restoreAllMocks()
})

describe("resolveEpisodeRatingsProvider", () => {
  it("defaults to Trakt with a client ID and treats legacy values as aliases", () => {
    process.env.PICTORIUM_TRAKT_CLIENT_ID = "test-client"
    expect(resolveEpisodeRatingsProvider({})).toEqual({
      provider: "trakt",
      requested: "trakt",
      usedFallback: false,
      reason: null,
    })

    for (const value of ["cinemeta", "imdb", "imdb-cinemeta", "showgrid", " IMDb "]) {
      const selection = resolveEpisodeRatingsProvider({ PICTORIUM_EPISODE_RATINGS_PROVIDER: value })
      expect(selection.provider).toBe("trakt")
      expect(selection.usedFallback).toBe(false)
    }
  })

  it("falls to the TMDB leg without a client ID and without a loaded dataset", () => {
    expect(resolveEpisodeRatingsProvider({}).provider).toBe("tmdb")
    // An explicit `trakt` needs its client ID; without one the default serves.
    expect(resolveEpisodeRatingsProvider({ PICTORIUM_EPISODE_RATINGS_PROVIDER: "trakt" }).provider).toBe("tmdb")
  })

  it("selects the route-owned TMDB leg for tmdb/off without a fallback", () => {
    process.env.PICTORIUM_TRAKT_CLIENT_ID = "test-client"
    for (const value of ["tmdb", "off", " OFF "]) {
      const selection = resolveEpisodeRatingsProvider({ PICTORIUM_EPISODE_RATINGS_PROVIDER: value })
      expect(selection.provider).toBe("tmdb")
      expect(selection.usedFallback).toBe(false)
      expect(selection.reason).toBeNull()
    }
  })

  it("warns and uses the default for an unknown provider value", () => {
    process.env.PICTORIUM_TRAKT_CLIENT_ID = "test-client"
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

    const selection = resolveEpisodeRatingsProvider({ PICTORIUM_EPISODE_RATINGS_PROVIDER: "letterboxd" })

    expect(selection).toEqual({
      provider: "trakt",
      requested: "letterboxd",
      usedFallback: true,
      reason: "unknown-provider",
    })
    expect(capturedWarnings(warn)).toContain("Unknown PICTORIUM_EPISODE_RATINGS_PROVIDER")
  })

  it("treats the removed seriesgraph/dataset values as unknown", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})

    for (const value of ["seriesgraph", "dataset"]) {
      const selection = resolveEpisodeRatingsProvider({ PICTORIUM_EPISODE_RATINGS_PROVIDER: value })
      expect(selection.usedFallback).toBe(true)
      expect(selection.reason).toBe("unknown-provider")
    }
  })
})

describe("provider transports", () => {
  it("serves the Trakt default: IMDb rating hit, then null on a miss", async () => {
    process.env.PICTORIUM_TRAKT_CLIENT_ID = "test-client"
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes("/episodes/1/ratings")
        ? jsonResponse({ rating: 9.4, votes: 1000, imdb: { rating: 9.1, votes: 12345 } })
        : jsonResponse({}, 404),
    )
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const provider = getEpisodeRatingsProvider("trakt")
    expect(provider.id).toBe("trakt")

    await expect(
      provider.fetch({ seriesId: 1396, imdbId: "tt0903747", season: 1, episode: 1 }),
    ).resolves.toBe(9.1)
    const url = String(fetchSpy.mock.calls[0]![0])
    expect(url).toContain("/shows/tt0903747/seasons/1/episodes/1/ratings?extended=all")
    expect(url).not.toContain("cinemeta")

    // Unknown episode = fail-open miss (the route then uses the TMDB vote).
    await expect(
      provider.fetch({ seriesId: 1396, imdbId: "tt0903747", season: 1, episode: 9 }),
    ).resolves.toBeNull()
  })

  it("marks the TMDB provider as route-owned (no fetch, no value)", async () => {
    const fetchSpy = vi.fn()
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    const provider = getEpisodeRatingsProvider("tmdb")
    await expect(
      provider.fetch({ seriesId: 123, imdbId: "tt1234567", season: 1, episode: 2 }),
    ).resolves.toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe("vote provenance", () => {
  const selection = resolveEpisodeRatingsProvider({})
  const fallback = resolveEpisodeRatingsProvider({ PICTORIUM_EPISODE_RATINGS_PROVIDER: "letterboxd" })

  it("reports the value actually drawn, distinguishing the unknown-provider fallback", () => {
    expect(resolveEpisodeVoteProvenance(selection, "imdb")).toBe("imdb")
    expect(resolveEpisodeVoteProvenance(selection, "tmdb")).toBe("tmdb")
    // Unknown provider configured: the pixels come from the default IMDb
    // source, and the header says the configured one did not run.
    expect(resolveEpisodeVoteProvenance(fallback, "imdb")).toBe("imdb-fallback")
    expect(resolveEpisodeVoteProvenance(fallback, "tmdb")).toBe("tmdb")
  })
})

describe("thumbnail cache identity", () => {
  const base = {
    seriesId: 123,
    seasonNumber: 1,
    episodeNumber: 2,
    still: "/still.jpg",
    width: 320 as const,
    badges: "vote" as const,
    languages: "en,null",
    blur: false,
  }

  it("includes the effective provider id, defaulting to `default`", () => {
    expect(thumbnailCacheKey(base)).toBe(thumbnailCacheKey({ ...base, provider: "default" as never }))
    expect(thumbnailCacheKey(base)).toContain(":prdefault:")
    expect(thumbnailCacheKey({ ...base, provider: "tmdb" })).toContain(":prtmdb:")
    expect(thumbnailCacheKey({ ...base, provider: "trakt" })).toContain(":prtrakt:")
    expect(thumbnailCacheKey({ ...base, provider: "tmdb" })).not.toBe(thumbnailCacheKey(base))
  })
})
