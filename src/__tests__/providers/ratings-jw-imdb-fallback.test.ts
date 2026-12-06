import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fetchAggregatedRating, __resetMdblistBreaker, __resetRatingsNullForTest } from "@/lib/ratings"
import { __resetCinemetaBreaker, __resetCinemetaNullForTest } from "@/lib/cinemeta"
import { __resetJWRankingsCache, getJWImdbScore, parseJWImdbScore } from "@/lib/justwatch"
import { cacheClear } from "@/lib/cache"

function ok(body: unknown) {
  return { ok: true, json: async () => body }
}

function jwEdges(imdbId: string, tmdbId: number, scoring: unknown) {
  return { data: { popularTitles: { edges: [{ node: { content: { externalIds: { imdbId, tmdbId: String(tmdbId) }, scoring } } }] } } }
}

/** Fetch mock: Cinemeta (/meta/), JustWatch (graphql), MDBList (resto). */
function stubFetch(handlers: { cinemeta?: unknown; jw?: () => Response | Promise<Response>; mdb?: unknown }) {
  const seen: string[] = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      seen.push(url)
      if (url.includes("/meta/")) return ok(handlers.cinemeta ?? { meta: {} })
      if (url.includes("justwatch.com")) return handlers.jw ? handlers.jw() : Response.json({ data: { popularTitles: { edges: [] } } })
      return ok(handlers.mdb ?? { ratings: [] })
    }),
  )
  return seen
}

const has = (seen: string[], part: string) => seen.some((u) => u.includes(part))

beforeEach(() => {
  __resetMdblistBreaker()
  __resetRatingsNullForTest()
  __resetCinemetaBreaker()
  __resetCinemetaNullForTest()
  __resetJWRankingsCache()
  cacheClear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe("fallback IMDb: Cinemeta → JustWatch → MDBList", () => {
  const base = { requestedSources: ["imdb"], ratingWaitMs: 1500, mediaType: "movie" as const, jwTitle: "Clashing Through the Snow" }

  it("Cinemeta miss + JW hit: voto JW, zero MDBList", async () => {
    const seen = stubFetch({ jw: () => Response.json(jwEdges("tt39316936", 1611767, { imdbScore: 5.7, imdbVotes: 6279 })) })
    const r = await fetchAggregatedRating("tt39316936", undefined, undefined, { ...base, tmdbId: 1611767 })
    expect(r?.sources.imdb).toBe(5.7)
    expect(has(seen, "/meta/")).toBe(true)
    expect(has(seen, "justwatch.com")).toBe(true)
    expect(has(seen, "mdblist.com")).toBe(false)
  })

  it("Cinemeta hit: JustWatch mai chiamato", async () => {
    const seen = stubFetch({ cinemeta: { meta: { imdbRating: "8.4" } } })
    const r = await fetchAggregatedRating("tt_jw_cin_hit", undefined, undefined, base)
    expect(r?.sources.imdb).toBe(8.4)
    expect(has(seen, "justwatch.com")).toBe(false)
  })

  it("JW con id diverso (no match stretto): scartato, cade su MDBList", async () => {
    const seen = stubFetch({
      jw: () => Response.json(jwEdges("tt0000001", 999, { imdbScore: 9.9, imdbVotes: 1000 })),
      mdb: { ratings: [{ source: "imdb", value: 61, score: 61 }] },
    })
    const r = await fetchAggregatedRating("tt_jw_mismatch", "k", undefined, { ...base, tmdbId: 123 })
    expect(r?.sources.imdb).toBe(6.1)
    expect(has(seen, "mdblist.com")).toBe(true)
  })

  it("senza jwTitle: JustWatch saltato, resta il fallback MDBList", async () => {
    const seen = stubFetch({ mdb: { ratings: [{ source: "imdb", value: 70, score: 70 }] } })
    const r = await fetchAggregatedRating("tt_jw_notitle", "k", undefined, { ...base, jwTitle: null })
    expect(r?.sources.imdb).toBe(7)
    expect(has(seen, "justwatch.com")).toBe(false)
  })

  it("JW 500: fail-open su MDBList", async () => {
    const seen = stubFetch({
      jw: () => new Response("err", { status: 500 }),
      mdb: { ratings: [{ source: "imdb", value: 55, score: 55 }] },
    })
    const r = await fetchAggregatedRating("tt_jw_500", "k", undefined, base)
    expect(r?.sources.imdb).toBe(5.5)
    expect(has(seen, "mdblist.com")).toBe(true)
  })
})

describe("getJWImdbScore", () => {
  it("parse: scarta score fuori range, arrotonda a 1 decimale", () => {
    expect(parseJWImdbScore({ imdbScore: 5.74, imdbVotes: 10.4 })).toEqual({ score: 5.7, votes: 10 })
    expect(parseJWImdbScore({ imdbScore: 0 })).toBeNull()
    expect(parseJWImdbScore({ imdbScore: 11 })).toBeNull()
    expect(parseJWImdbScore({ imdbScore: "7" })).toBeNull()
    expect(parseJWImdbScore(null)).toBeNull()
  })

  it("niente titolo o niente id: zero rete", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
    expect(await getJWImdbScore({ imdbId: "tt1", objectType: "MOVIE", searchTitle: "" })).toBeNull()
    expect(await getJWImdbScore({ objectType: "MOVIE", searchTitle: "X" })).toBeNull()
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it("richieste identiche concorrenti = 1 POST, secondo giro dalla cache", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => Response.json(jwEdges("tt39316936", 1611767, { imdbScore: 5.7, imdbVotes: 6279 })))
    const args = { imdbId: "tt39316936", tmdbId: 1611767, objectType: "MOVIE" as const, searchTitle: "Clashing Through the Snow" }
    const [a, b] = await Promise.all([getJWImdbScore(args), getJWImdbScore(args)])
    expect(a?.score).toBe(5.7)
    expect(b?.score).toBe(5.7)
    await getJWImdbScore(args)
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })

  it("miss genuino cachato brevemente: nessun secondo POST", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => Response.json({ data: { popularTitles: { edges: [] } } }))
    const args = { imdbId: "tt_miss", objectType: "SHOW" as const, searchTitle: "Nope" }
    expect(await getJWImdbScore(args)).toBeNull()
    expect(await getJWImdbScore(args)).toBeNull()
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })
})
