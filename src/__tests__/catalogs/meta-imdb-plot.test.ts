// @vitest-environment node
/** `/meta` con `plotSource: "imdb"`: trama OMDb con chiave, altrimenti TMDB. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET } from "@/app/meta/[type]/[id]/route"
import { cacheClear } from "@/lib/cache"
import { __clearTMDBCache } from "@/lib/tmdb"
import { __clearImdbCache } from "@/lib/imdb-cache"
import { __resetOmdbForTest } from "@/lib/omdb"

vi.mock("@/lib/store", () => ({ getById: vi.fn(async () => null) }))

const defaultsCtl = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock("@/lib/server-defaults", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server-defaults")>()),
  getServerDefaults: vi.fn(() => defaultsCtl.value),
  getServerDefaultsChecked: vi.fn(async () => defaultsCtl.value),
}))
vi.mock("@/lib/catalog-epoch", () => ({
  getCatalogEpoch: vi.fn(async () => "e1"),
  bumpCatalogEpoch: vi.fn(async () => "e1"),
}))
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn(async () => ({ ok: true, retAfter: 0 })),
  rateLimitKey: vi.fn(() => "test"),
  rateLimitResponse: vi.fn(() => new Response("rate limited", { status: 429 })),
}))
vi.mock("@/lib/cinemeta", () => ({ fetchCinemetaRating: vi.fn(async () => null) }))

const MOVIE_ID = 60300
let omdbReply: () => Response
let omdbCalls: number

async function description(omdbKey = "&omdb_key=ok-key"): Promise<string | undefined> {
  const req = new NextRequest(`http://localhost:3000/meta/movie/tmdb:${MOVIE_ID}.json?api_key=k${omdbKey}`)
  const res = await GET(req, { params: Promise.resolve({ type: "movie", id: `tmdb:${MOVIE_ID}.json` }) })
  return ((await res.json()) as { meta: { description?: string } }).meta.description
}

beforeEach(() => {
  cacheClear()
  __clearTMDBCache()
  __clearImdbCache()
  __resetOmdbForTest()
  omdbCalls = 0
  defaultsCtl.value = { plotSource: "imdb" }
  omdbReply = () => Response.json({ Response: "True", Plot: "IMDb plot." })
  vi.stubEnv("OMDB_API_URL", "https://omdb.test")
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url: unknown) => {
    const value = String(url)
    if (new URL(value).hostname === "omdb.test") {
      omdbCalls++
      return omdbReply()
    }
    if (value.includes("/images")) return Response.json({ id: MOVIE_ID, logos: [] })
    return Response.json({
      id: MOVIE_ID,
      title: "Film",
      overview: "Trama TMDB.",
      release_date: "2020-01-01",
      genres: [],
      external_ids: { imdb_id: "tt0603000" },
      credits: { cast: [], crew: [] },
      videos: { results: [] },
    })
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe("meta plot from IMDb", () => {
  it("serves the OMDb plot when a key is available", async () => {
    expect(await description()).toBe("IMDb plot.")
  })

  it("serves the TMDB plot without an OMDb key, with no OMDb call", async () => {
    expect(await description("")).toBe("Trama TMDB.")
    expect(omdbCalls).toBe(0)
  })

  it("never calls OMDb when another plot source is selected", async () => {
    defaultsCtl.value = { plotSource: "tmdb" }
    expect(await description()).toBe("Trama TMDB.")
    expect(omdbCalls).toBe(0)
  })

  it("falls back to TMDB when OMDb has no plot", async () => {
    omdbReply = () => Response.json({ Response: "True", Plot: "N/A" })
    expect(await description()).toBe("Trama TMDB.")
  })

  it("retries soon after a temporary OMDb failure", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    omdbReply = () => new Response("", { status: 503 })
    expect(await description()).toBe("Trama TMDB.")
    omdbReply = () => Response.json({ Response: "True", Plot: "IMDb plot." })
    vi.setSystemTime(Date.now() + 16 * 60 * 1000)
    expect(await description()).toBe("IMDb plot.")
  })
})
