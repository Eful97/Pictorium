// @vitest-environment node
/** Cached bodies embed absolute URLs: one visitor's Host must never reach another. */
import { afterEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET as catalogGET } from "@/app/catalog/[type]/[id]/[...extra]/route"
import { GET as metaGET } from "@/app/meta/[type]/[id]/route"
import { originCacheFragment } from "@/lib/catalog-handler/request"
import { cacheClear } from "@/lib/cache"
import { __clearTMDBCache } from "@/lib/tmdb"

vi.mock("@/lib/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/store")>()),
  getById: vi.fn(async () => null),
}))
vi.mock("@/lib/cinemeta", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cinemeta")>()),
  fetchCinemetaRating: vi.fn(async () => null),
}))

const request = (host: string, path: string) =>
  new NextRequest(`http://127.0.0.1:8080${path}`, {
    headers: { host, "x-forwarded-host": host, "x-api-key": "k" },
  })

function mockTmdb() {
  const movie = {
    id: 603, title: "The Matrix", name: "The Matrix", media_type: "movie", overview: "Plot",
    poster_path: "/p.jpg", backdrop_path: "/b.jpg", release_date: "1999-03-31", vote_average: 8,
    genre_ids: [28], genres: [{ id: 28, name: "Action" }], external_ids: { imdb_id: "tt0133093" },
    credits: { cast: [], crew: [] }, videos: { results: [] },
  }
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    const u = String(url)
    if (u.includes("/search/")) return Response.json({ page: 1, total_pages: 1, total_results: 1, results: [movie] })
    if (u.includes("/images")) return Response.json({ id: 603, logos: [], posters: [], backdrops: [] })
    return Response.json(movie)
  })
}

describe("cached Stremio bodies are isolated per request origin", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    cacheClear()
    __clearTMDBCache()
  })

  const search = async (host: string) => {
    const extra = ["search=matrix.json"]
    const res = await catalogGET(request(host, "/catalog/movie/pictorium-search-movies/search=matrix.json"), {
      params: Promise.resolve({ type: "movie", id: "pictorium-search-movies", extra }),
    })
    return res.text()
  }
  const meta = async (host: string) => {
    const res = await metaGET(request(host, "/meta/movie/tmdb:603.json"), {
      params: Promise.resolve({ type: "movie", id: "tmdb:603.json" }),
    })
    return res.text()
  }

  it.each([["search", search], ["meta", meta]] as const)("%s: a spoofed Host never leaks to the next visitor", async (_name, call) => {
    mockTmdb()
    expect(await call("evil.example")).toContain("https://evil.example/")
    const good = await call("good.example")
    expect(good).toContain("https://good.example/")
    expect(good).not.toContain("evil.example")
  })

  it("the same origin still shares one cached body", async () => {
    const spy = mockTmdb()
    const first = await meta("good.example")
    const calls = spy.mock.calls.length
    expect(await meta("good.example")).toBe(first)
    expect(spy.mock.calls.length).toBe(calls)
  })

  it("the key fragment follows host and scheme", () => {
    const a = originCacheFragment(request("a.example", "/"))
    expect(originCacheFragment(request("a.example", "/x"))).toBe(a)
    expect(originCacheFragment(request("b.example", "/"))).not.toBe(a)
  })
})
