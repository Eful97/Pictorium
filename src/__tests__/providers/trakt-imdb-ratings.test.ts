// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cacheClear } from "@/lib/cache"
import {
  __resetTraktRatingsForTests,
  fetchTraktEpisodeImdbRating,
  fetchTraktImdbTitleRating,
} from "@/lib/trakt-imdb-ratings"

const originalFetch = globalThis.fetch

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } })
}

function mockFetch(handler: (url: string) => Response | Promise<Response>) {
  const spy = vi.fn(async (input: RequestInfo | URL) => handler(String(input)))
  globalThis.fetch = spy as unknown as typeof fetch
  return spy
}

beforeEach(() => {
  cacheClear()
  __resetTraktRatingsForTests()
  process.env.PICTORIUM_TRAKT_CLIENT_ID = "test-client"
})

afterEach(() => {
  globalThis.fetch = originalFetch
  delete process.env.PICTORIUM_TRAKT_CLIENT_ID
  vi.restoreAllMocks()
})

describe("Trakt IMDb ratings", () => {
  it("reads the IMDb rating of an episode and sends the client ID header", async () => {
    const spy = mockFetch(() => json({ rating: 9.4, imdb: { rating: 9.123, votes: 5000 } }))

    await expect(fetchTraktEpisodeImdbRating("tt0903747", 1, 1)).resolves.toBe(9.1)

    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit]
    expect(String(url)).toContain("/shows/tt0903747/seasons/1/episodes/1/ratings?extended=all")
    expect((init.headers as Record<string, string>)["trakt-api-key"]).toBe("test-client")
  })

  it("caches hits and shares one request between concurrent lookups", async () => {
    const spy = mockFetch(() => json({ imdb: { rating: 8.2 } }))

    const [a, b] = await Promise.all([
      fetchTraktEpisodeImdbRating("tt0903747", 2, 3),
      fetchTraktEpisodeImdbRating("tt0903747", 2, 3),
    ])
    await fetchTraktEpisodeImdbRating("tt0903747", 2, 3)

    expect([a, b]).toEqual([8.2, 8.2])
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it("returns null for a null IMDb rating and makes no request without a client ID", async () => {
    const spy = mockFetch(() => json({ imdb: { rating: null, votes: null } }))
    await expect(fetchTraktEpisodeImdbRating("tt0903747", 1, 2)).resolves.toBeNull()
    expect(spy).toHaveBeenCalledTimes(1)

    delete process.env.PICTORIUM_TRAKT_CLIENT_ID
    spy.mockClear()
    await expect(fetchTraktEpisodeImdbRating("tt0903747", 1, 3)).resolves.toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })

  it("rejects malformed ids before any request", async () => {
    const spy = mockFetch(() => json({}))
    await expect(fetchTraktEpisodeImdbRating("../etc", 1, 1)).resolves.toBeNull()
    await expect(fetchTraktImdbTitleRating("1396")).resolves.toBeNull()
    await expect(fetchTraktEpisodeImdbRating("tt1", 1.5, 1)).resolves.toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })

  it("pauses every lookup after a 429 until Retry-After and never caches the failure", async () => {
    const spy = mockFetch(() => json({}, 429, { "Retry-After": "30" }))

    await expect(fetchTraktEpisodeImdbRating("tt0903747", 1, 1)).resolves.toBeNull()
    await expect(fetchTraktEpisodeImdbRating("tt0903747", 1, 2)).resolves.toBeNull()
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it("serves cached ratings while paused by a 429", async () => {
    mockFetch((url) => (url.includes("/episodes/1/") ? json({ imdb: { rating: 7.7 } }) : json({}, 429)))

    await fetchTraktEpisodeImdbRating("tt0903747", 1, 1)
    await fetchTraktEpisodeImdbRating("tt0903747", 1, 2)

    await expect(fetchTraktEpisodeImdbRating("tt0903747", 1, 1)).resolves.toBe(7.7)
  })

  it("does not cache server errors", async () => {
    let calls = 0
    mockFetch(() => (++calls === 1 ? json({}, 500) : json({ imdb: { rating: 7.7 } })))

    await expect(fetchTraktEpisodeImdbRating("tt0903747", 1, 1)).resolves.toBeNull()
    await expect(fetchTraktEpisodeImdbRating("tt0903747", 1, 1)).resolves.toBe(7.7)
  })

  it("tries the other kind when the title is unknown under the first (404 or empty 204)", async () => {
    const spy = mockFetch((url) =>
      url.includes("/movies/") ? new Response(null, { status: 204 }) : json({ imdb: { rating: 8.8 } }),
    )

    await expect(fetchTraktImdbTitleRating("tt0903747", "movie")).resolves.toBe(8.8)
    expect(spy.mock.calls.map((c) => String(c[0]).split("/")[3])).toEqual(["movies", "shows"])
  })
})
