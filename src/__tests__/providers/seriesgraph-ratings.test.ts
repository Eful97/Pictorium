// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cacheClear } from "@/lib/cache"
import { __resetSeriesGraphForTests, fetchSeriesGraphShow, seriesGraphLink } from "@/lib/seriesgraph-ratings"

const originalFetch = globalThis.fetch
const LINK = "https://seriesgraph.com/show/1396-breaking-bad?utm_source=api"

function mockFetch(body: unknown, status = 200, headers: Record<string, string> = {}) {
  const spy = vi.fn(async () => new Response(JSON.stringify(body), { status, headers }))
  globalThis.fetch = spy as unknown as typeof fetch
  return spy
}

beforeEach(() => {
  cacheClear()
  __resetSeriesGraphForTests()
  process.env.PICTORIUM_SERIESGRAPH_API_KEY = "sg_test"
})

afterEach(() => {
  globalThis.fetch = originalFetch
  delete process.env.PICTORIUM_SERIESGRAPH_API_KEY
})

describe("Series Graph community ratings", () => {
  it("shares one keyed request between the episodes of a show and drops invalid entries", async () => {
    const spy = mockFetch({
      episodes: [
        { season: 1, episode: 1, rating: 9, votes: 10 },
        { season: 1, episode: 2, rating: 8.7, votes: 10 },
        { season: 1, episode: 3, rating: null },
        { season: 1, episode: 4, rating: 42 },
        null,
      ],
      attribution: { url: LINK },
    })
    const [a] = await Promise.all([fetchSeriesGraphShow(1396), fetchSeriesGraphShow(1396)])
    await fetchSeriesGraphShow(1396)

    expect(a).toEqual({ ratings: { "1:1": 9, "1:2": 8.7 }, url: LINK })
    expect(spy).toHaveBeenCalledTimes(1)
    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe("https://api.seriesgraph.com/v1/shows/1396/episodes")
    expect((init.headers as Record<string, string>)["X-API-Key"]).toBe("sg_test")
    await expect(seriesGraphLink(1396)).resolves.toBe(LINK)
  })

  it("makes no request and gives no link without a key", async () => {
    delete process.env.PICTORIUM_SERIESGRAPH_API_KEY
    const spy = mockFetch({})
    await expect(fetchSeriesGraphShow(1396)).resolves.toBeNull()
    await expect(seriesGraphLink(1396)).resolves.toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })

  it("caches a 404 as a show without votes, with no link", async () => {
    const spy = mockFetch({ error: { code: "not_found" } }, 404)
    await expect(seriesGraphLink(1)).resolves.toBeNull()
    await fetchSeriesGraphShow(1)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it("pauses after a 429 and still links to the show page", async () => {
    const spy = mockFetch({}, 429, { "Retry-After": "30" })
    await expect(fetchSeriesGraphShow(1396)).resolves.toBeNull()
    await expect(seriesGraphLink(1396)).resolves.toBe("https://seriesgraph.com/show/1396")
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it("never trusts an attribution link on another host", async () => {
    mockFetch({ episodes: [{ season: 1, episode: 1, rating: 9 }], attribution: { url: "https://evil.example/x" } })
    await expect(seriesGraphLink(1396)).resolves.toBe("https://seriesgraph.com/show/1396")
  })
})
