import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Ratings = typeof import("@/lib/ratings")

const OMDB_OK = {
  Response: "True",
  imdbRating: "8.7",
  imdbVotes: "2,100,000",
  Metascore: "73",
  Ratings: [{ Source: "Rotten Tomatoes", Value: "83%" }],
}

let omdbCalls: string[]
let omdbReply: () => Response | Promise<Response>
let mdbReply: () => Response

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

async function load(): Promise<Ratings> {
  vi.resetModules()
  return import("@/lib/ratings")
}

beforeEach(() => {
  omdbCalls = []
  omdbReply = () => json(OMDB_OK)
  mdbReply = () => json({ ratings: [] }, 404)
  vi.stubEnv("OMDB_API_URL", "https://omdb.test")
  vi.stubGlobal("fetch", vi.fn(async (input: unknown) => {
    const url = String(input)
    const { hostname } = new URL(url)
    if (hostname === "omdb.test") {
      omdbCalls.push(url)
      return omdbReply()
    }
    if (hostname === "mdblist.com" || hostname.endsWith(".mdblist.com")) return mdbReply()
    return new Response("{}", { status: 404 })
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const SEL = ["imdb", "tomatoes", "metacritic"]
const opts = (over: object = {}) => ({ omdbKey: "ok-key", mediaType: "movie" as const, requestedSources: SEL, ...over })

describe("OMDb gap filling", () => {
  it("fills imdb, tomatoes and metacritic with a single request", async () => {
    const r = await (await load()).fetchAggregatedRating("tt0133093", undefined, undefined, opts())
    expect(r?.sources).toEqual({ imdb: 8.7, tomatoes: 8.3, metacritic: 7.3 })
    expect(r?.partial).toBeUndefined()
    expect(omdbCalls).toHaveLength(1)
  })

  it("never overwrites a value another source returned", async () => {
    mdbReply = () => json({ ratings: [{ source: "tomatoes", value: 50, score: 50, votes: 100 }] })
    const r = await (await load()).fetchAggregatedRating("tt0133093", "mdb", undefined, opts())
    expect(r?.sources.tomatoes).toBe(5)
    expect(r?.sources.metacritic).toBe(7.3)
  })

  it("makes no request without a key, without an IMDb id, or when nothing it serves is requested", async () => {
    const { fetchAggregatedRating } = await load()
    await fetchAggregatedRating("tt0133093", undefined, undefined, opts({ omdbKey: "" }))
    await fetchAggregatedRating(null, undefined, undefined, opts({ tmdbId: 603 }))
    await fetchAggregatedRating("tt0133093", undefined, undefined, opts({ requestedSources: ["letterboxd"] }))
    expect(omdbCalls).toHaveLength(0)
  })

  it("is the last resort for an imdb-only selection", async () => {
    const r = await (await load()).fetchAggregatedRating("tt0133093", undefined, undefined, opts({ requestedSources: ["imdb"] }))
    expect(r?.sources).toEqual({ imdb: 8.7 })
  })

  it("marks the result partial on a temporary failure and recovers after the short TTL", async () => {
    mdbReply = () => json({ ratings: [{ source: "tomatoes", value: 50, score: 50, votes: 100 }] })
    omdbReply = () => json({}, 503)
    const { fetchAggregatedRating, RATINGS_PARTIAL_TTL_MS } = await load()
    const first = await fetchAggregatedRating("tt0133093", "mdb", undefined, opts())
    expect(first?.partial).toBe(true)
    omdbReply = () => json(OMDB_OK)
    const now = Date.now()
    const spy = vi.spyOn(Date, "now").mockReturnValue(now + RATINGS_PARTIAL_TTL_MS + 1000)
    const second = await fetchAggregatedRating("tt0133093", "mdb", undefined, opts())
    spy.mockRestore()
    expect(second?.partial).toBeUndefined()
    expect(second?.sources.metacritic).toBe(7.3)
  })

  it("applies the minimum-votes policy to the IMDb rating", async () => {
    omdbReply = () => json({ ...OMDB_OK, imdbVotes: "3" })
    const r = await (await load()).fetchAggregatedRating("tt0133093", undefined, undefined, opts())
    expect(r?.sources).toEqual({ tomatoes: 8.3, metacritic: 7.3 })
  })
})

describe("fetchOmdbRatings", () => {
  async function client() {
    vi.resetModules()
    return import("@/lib/omdb")
  }

  it("parks only the rejected key", async () => {
    const { fetchOmdbRatings } = await client()
    omdbReply = () => json({ Response: "False", Error: "Invalid API key!" }, 401)
    expect(await fetchOmdbRatings("tt1", "bad")).toEqual({ ratings: null, failed: true })
    omdbReply = () => json(OMDB_OK)
    expect((await fetchOmdbRatings("tt2", "bad")).failed).toBe(true)
    expect(omdbCalls).toHaveLength(1)
    expect((await fetchOmdbRatings("tt2", "good")).failed).toBe(false)
  })

  it("does not let a bad key fail a concurrent request with a good one", async () => {
    const { fetchOmdbRatings } = await client()
    omdbReply = () => omdbCalls.at(-1)!.includes("apikey=bad") ? json({}, 401) : json(OMDB_OK)
    const [bad, good] = await Promise.all([fetchOmdbRatings("tt3", "bad"), fetchOmdbRatings("tt3", "good")])
    expect(bad.failed).toBe(true)
    expect(good.failed).toBe(false)
  })

  it("caches unknown titles but not generic errors", async () => {
    const { fetchOmdbRatings } = await client()
    omdbReply = () => json({ Response: "False", Error: "Error getting data." })
    expect((await fetchOmdbRatings("tt4", "k")).failed).toBe(true)
    omdbReply = () => json({ Response: "False", Error: "Incorrect IMDb ID." })
    expect((await fetchOmdbRatings("tt4", "k")).failed).toBe(false)
    await fetchOmdbRatings("tt4", "k")
    expect(omdbCalls).toHaveLength(2)
  })

  it("treats N/A as missing", async () => {
    const { parseOmdbRatings } = await client()
    expect(parseOmdbRatings({ imdbRating: "N/A", imdbVotes: "N/A", Metascore: "N/A", Ratings: [] }))
      .toEqual({ sources: {}, imdbVotes: null, plot: null })
  })
})
