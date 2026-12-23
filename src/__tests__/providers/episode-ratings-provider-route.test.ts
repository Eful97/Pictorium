// @vitest-environment node
/**
 * Route wiring of the episode-ratings provider registry.
 *
 * Proves the end-to-end contract of the thumbnail ★:
 * - default = Trakt IMDb rating (`X-Pictorium-Vote-Source: imdb`);
 * - a Trakt miss/error fails open to the TMDB episode vote (`tmdb`);
 * - Cinemeta is never fetched on the episode path;
 * - an unknown provider is served by the default and disclosed as
 *   `imdb-fallback` (never silently labelled `imdb`);
 * - `off` uses the TMDB episode vote without consulting Trakt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { cacheClear } from "@/lib/cache"

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn(async () => ({ ok: true, retAfter: 0 })),
  rateLimitKey: vi.fn(() => "test"),
  rateLimitResponse: vi.fn(() => new Response("rate limited", { status: 429 })),
}))

vi.mock("@/lib/sharp-config", () => ({ initSharp: vi.fn() }))

const upstream = vi.hoisted(() => ({
  traktRating: 9.1 as number | null,
  throwTrakt: false,
  tmdbVote: 6.1,
  renderInputs: [] as { voteAverage: number; voteSource?: string }[],
  traktCalls: 0,
  cinemetaFetches: [] as string[],
}))

vi.mock("@/lib/imdb-cache", () => ({
  resolveImdbId: vi.fn(async () => "tt0903747"),
}))

vi.mock("@/lib/trakt-imdb-ratings", () => ({
  fetchTraktEpisodeImdbRating: vi.fn(async () => {
    upstream.traktCalls++
    if (upstream.throwTrakt) throw new Error("trakt outage")
    return upstream.traktRating
  }),
  fetchTraktImdbTitleRating: vi.fn(async () => null),
}))

vi.mock("@/lib/tmdb", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/tmdb")>()
  return {
    ...mod,
    resolveRouteApiKey: vi.fn(async () => "test-key"),
    getTVEpisodeDetails: vi.fn(async () => ({ vote_average: upstream.tmdbVote })),
  }
})

vi.mock("@/lib/custom-rating", () => ({
  resolveCustomRatingConfig: vi.fn(() => ({ enabled: false })),
  fetchCustomRatings: vi.fn(async () => []),
}))

vi.mock("@/lib/thumbnail-renderer", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/thumbnail-renderer")>()
  return {
    ...mod,
    renderEpisodeThumbnail: vi.fn(async (input: { width: number; voteAverage: number; voteSource?: string }) => {
      upstream.renderInputs.push({ voteAverage: input.voteAverage, voteSource: input.voteSource })
      return {
        png: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"), // 1x1 PNG reale: la route ora la ricodifica
        w: input.width,
        h: 180,
        rendered: { vote: true, custom: false },
        voteSource: input.voteSource ?? "imdb",
        geometry: { left: 8, top: 8, w: 100, h: 30 },
      }
    }),
  }
})

const { GET } = await import("@/app/api/thumbnail/tv/[id]/season/[season]/episode/[episode]/route")

function request(source = "imdb"): NextRequest {
  return new NextRequest(
    `http://localhost:3000/api/thumbnail/tv/1396/season/1/episode/1?still=%2Fstill.jpg&w=320&badges=vote&source=${source}`,
  )
}

const params = () => ({ params: Promise.resolve({ id: "1396", season: "1", episode: "1" }) })

function lastRender() {
  return upstream.renderInputs[upstream.renderInputs.length - 1]!
}

/** No Cinemeta request may escape the episode path, mocked or not. */
function cinemetaFetches(spy: { mock: { calls: unknown[][] } }): string[] {
  return spy.mock.calls
    .map((call) => String(call[0]))
    .filter((url) => url.includes("cinemeta") || url.includes("strem.io"))
}

let globalFetch: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  cacheClear()
  upstream.traktRating = 9.1
  upstream.throwTrakt = false
  upstream.renderInputs = []
  upstream.traktCalls = 0
  upstream.cinemetaFetches = []
  globalFetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({}))
  delete process.env.PICTORIUM_EPISODE_RATINGS_PROVIDER
  process.env.PICTORIUM_TRAKT_CLIENT_ID = "test-client"
})

afterEach(() => {
  vi.restoreAllMocks()
  cacheClear()
  delete process.env.PICTORIUM_EPISODE_RATINGS_PROVIDER
  delete process.env.PICTORIUM_TRAKT_CLIENT_ID
})

describe("thumbnail ★ provider wiring", () => {
  it("defaults to Trakt and draws its 9.1 IMDb poll for S01E01", async () => {
    const res = await GET(request(), params())

    expect(res.status).toBe(200)
    expect(res.headers.get("X-Pictorium-Vote-Source")).toBe("imdb")
    expect(upstream.traktCalls).toBe(1)
    expect(cinemetaFetches(globalFetch)).toEqual([])
    expect(lastRender()).toEqual({ voteAverage: 9.1, voteSource: "imdb" })
  })

  it("fails open to the TMDB episode vote when Trakt misses", async () => {
    upstream.traktRating = null

    const res = await GET(request(), params())

    expect(res.status).toBe(200)
    expect(res.headers.get("X-Pictorium-Vote-Source")).toBe("tmdb")
    expect(upstream.traktCalls).toBe(1)
    expect(cinemetaFetches(globalFetch)).toEqual([])
    expect(lastRender()).toEqual({ voteAverage: 6.1, voteSource: "tmdb" })
  })

  it("fails open to the TMDB episode vote when Trakt throws", async () => {
    upstream.throwTrakt = true

    const res = await GET(request(), params())

    expect(res.status).toBe(200)
    expect(res.headers.get("X-Pictorium-Vote-Source")).toBe("tmdb")
    expect(cinemetaFetches(globalFetch)).toEqual([])
    expect(lastRender()).toEqual({ voteAverage: 6.1, voteSource: "tmdb" })
  })

  it("serves an unknown provider config through Trakt and discloses imdb-fallback", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    process.env.PICTORIUM_EPISODE_RATINGS_PROVIDER = "seriesgraph"

    const res = await GET(request(), params())

    expect(res.status).toBe(200)
    expect(res.headers.get("X-Pictorium-Vote-Source")).toBe("imdb-fallback")
    expect(upstream.traktCalls).toBe(1)
    expect(cinemetaFetches(globalFetch)).toEqual([])
    expect(lastRender()).toEqual({ voteAverage: 9.1, voteSource: "imdb" })
    expect(warn).toHaveBeenCalled()
  })

  it("off never consults Trakt and uses the TMDB episode vote", async () => {
    process.env.PICTORIUM_EPISODE_RATINGS_PROVIDER = "off"

    const res = await GET(request(), params())

    expect(res.status).toBe(200)
    expect(res.headers.get("X-Pictorium-Vote-Source")).toBe("tmdb")
    expect(upstream.traktCalls).toBe(0)
    expect(cinemetaFetches(globalFetch)).toEqual([])
    expect(lastRender()).toEqual({ voteAverage: 6.1, voteSource: "tmdb" })
  })
})

describe("Series Graph vote source", () => {
  it("draws the community rating without consulting the IMDb chain", async () => {
    process.env.PICTORIUM_SERIESGRAPH_API_KEY = "sg_test"
    globalFetch.mockImplementation(async () => Response.json({ episodes: [{ season: 1, episode: 1, rating: 8.6 }] }))

    const res = await GET(request("seriesgraph"), params())

    expect(res.status).toBe(200)
    expect(res.headers.get("X-Pictorium-Vote-Source")).toBe("seriesgraph")
    expect(upstream.traktCalls).toBe(0)
    expect(lastRender()).toEqual({ voteAverage: 8.6, voteSource: "seriesgraph" })
  })

  it("falls back to IMDb, labelled as IMDb and retried soon, without a key", async () => {
    const res = await GET(request("seriesgraph"), params())

    expect(res.headers.get("X-Pictorium-Vote-Source")).toBe("imdb")
    expect(res.headers.get("Cache-Control")).toContain("max-age=1800")
    expect(lastRender()).toEqual({ voteAverage: 9.1, voteSource: "imdb" })
  })

  it("falls back to TMDB when IMDb misses too", async () => {
    upstream.traktRating = null

    const res = await GET(request("seriesgraph"), params())

    expect(res.headers.get("X-Pictorium-Vote-Source")).toBe("tmdb")
    expect(lastRender()).toEqual({ voteAverage: 6.1, voteSource: "tmdb" })
  })
})
