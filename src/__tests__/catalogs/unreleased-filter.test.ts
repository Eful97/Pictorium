import { beforeEach, describe, expect, it, vi } from "vitest"

const getDetails = vi.fn()
const detectPreDigital = vi.fn()
const tmdbFindByImdb = vi.fn()
const lookupTheatrical = vi.fn()
vi.mock("@/lib/theatrical-remote", () => ({ lookupTheatrical: (...a: unknown[]) => lookupTheatrical(...a) }))
vi.mock("@/lib/tmdb", () => ({
  getDetails: (...a: unknown[]) => getDetails(...a),
  tmdbFindByImdb: (...a: unknown[]) => tmdbFindByImdb(...a),
}))
vi.mock("@/lib/pre-digital-detect", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/pre-digital-detect")>(),
  detectPreDigital: (...a: unknown[]) => detectPreDigital(...a),
}))

import {
  __resetUnreleasedVerdicts,
  filterUnreleasedMovies,
  isUnreleasedFilterCatalog,
} from "@/lib/catalog-handler/unreleased-filter"

const ctx = { regionCode: "IT", lang: "it-IT", apiKey: "k" }
const recent = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10)

function res(metas: unknown[]) {
  return Response.json({ metas }, { headers: { "Cache-Control": "no-cache" } })
}
const movie = (n: number) => ({ id: `tmdb:${n}`, type: "movie", poster: `https://x/api/poster/movie/${n}?rv=1` })

describe("isUnreleasedFilterCatalog", () => {
  it("covers built-in charts and imported/custom catalogs, excludes search/anime", () => {
    expect(isUnreleasedFilterCatalog("pictorium-jw-movies")).toBe(true)
    expect(isUnreleasedFilterCatalog("pictorium-netflix-movies")).toBe(true)
    expect(isUnreleasedFilterCatalog("cat_123")).toBe(true)
    expect(isUnreleasedFilterCatalog("pictorium-search-movies")).toBe(false)
    expect(isUnreleasedFilterCatalog("pictorium-anime-movies")).toBe(false)
  })
})

describe("filterUnreleasedMovies", () => {
  beforeEach(() => {
    __resetUnreleasedVerdicts()
    getDetails.mockReset()
    detectPreDigital.mockReset()
    lookupTheatrical.mockReset().mockReturnValue({ covered: false, entry: null })
  })

  it("hides only pre-digital movies, keeps order, fail-open on errors", async () => {
    getDetails.mockImplementation(async (_t: string, id: number) => {
      if (id === 3) throw new Error("boom")
      return { id, title: `T${id}`, release_date: recent }
    })
    detectPreDigital.mockImplementation(async ({ tmdbId }: { tmdbId: number }) => ({
      phase: tmdbId === 2 ? "inTheaters" : null,
      digitalDate: null,
      jwAvailable: tmdbId === 1 ? true : null,
    }))
    const out = await filterUnreleasedMovies(res([movie(1), movie(2), movie(3), { id: "tt1", type: "series" }]), ctx)
    const body = await out.json()
    expect(body.metas.map((m: { id: string }) => m.id)).toEqual(["tmdb:1", "tmdb:3", "tt1"])
    expect(out.headers.get("Cache-Control")).toBe("no-cache")
  })

  it("resolves imdb ids of imported lists via /find and hides pre-digital ones", async () => {
    tmdbFindByImdb.mockResolvedValue(77)
    getDetails.mockResolvedValue({ id: 77, title: "Imp", release_date: recent })
    detectPreDigital.mockResolvedValue({ phase: "inTheaters", digitalDate: null, jwAvailable: false })
    const out = await filterUnreleasedMovies(res([{ id: "tt1234567", type: "movie", poster: null }]), ctx)
    expect((await out.json()).metas).toHaveLength(0)
    expect(tmdbFindByImdb).toHaveBeenCalledWith("tt1234567", "movie", "k", expect.anything())
  })

  it("old movies cost zero detector calls", async () => {
    getDetails.mockResolvedValue({ id: 9, title: "Old", release_date: "2001-01-01" })
    const out = await filterUnreleasedMovies(res([movie(9)]), ctx)
    expect((await out.json()).metas).toHaveLength(1)
    expect(detectPreDigital).not.toHaveBeenCalled()
  })

  it("old release_date but listed in the database: detection runs", async () => {
    lookupTheatrical.mockReturnValue({ covered: true, entry: { phase: "upcoming", theatrical: null, digital: null } })
    getDetails.mockResolvedValue({ id: 9, title: "Late", release_date: "2001-01-01" })
    detectPreDigital.mockResolvedValue({ phase: "upcoming", digitalDate: null, jwAvailable: false })
    const out = await filterUnreleasedMovies(res([movie(9)]), ctx)
    expect((await out.json()).metas).toHaveLength(0)
    expect(lookupTheatrical).toHaveBeenCalledWith(9, "IT")
  })

  it("old title gated before the database loads is rechecked once it does", async () => {
    getDetails.mockResolvedValue({ id: 9, title: "Late", release_date: "2001-01-01" })
    detectPreDigital.mockResolvedValue({ phase: "upcoming", digitalDate: null, jwAvailable: false })
    expect((await (await filterUnreleasedMovies(res([movie(9)]), ctx)).json()).metas).toHaveLength(1)
    lookupTheatrical.mockReturnValue({ covered: true, entry: { phase: "upcoming", theatrical: null, digital: null } })
    expect((await (await filterUnreleasedMovies(res([movie(9)]), ctx)).json()).metas).toHaveLength(0)
  })

  it("caches verdicts per region+tmdbId", async () => {
    getDetails.mockResolvedValue({ id: 5, title: "N", release_date: recent })
    detectPreDigital.mockResolvedValue({ phase: "upcoming", digitalDate: null, jwAvailable: false })
    await filterUnreleasedMovies(res([movie(5)]), ctx)
    await filterUnreleasedMovies(res([movie(5)]), ctx)
    expect(getDetails).toHaveBeenCalledTimes(1)
  })

  it("hides series that have not premiered yet, keeps aired, undated and failing ones", async () => {
    const future = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)
    tmdbFindByImdb.mockResolvedValue(24)
    getDetails.mockImplementation(async (_t: string, id: number) => {
      if (id === 23) throw new Error("boom")
      return { id, name: `S${id}`, first_air_date: id === 22 ? null : id === 21 ? recent : future }
    })
    const series = (n: number) => ({ id: `tmdb:${n}`, type: "series", poster: `https://x/api/poster/tv/${n}?rv=1` })
    const out = await filterUnreleasedMovies(
      res([series(20), series(21), series(22), series(23), { id: "tt7654321", type: "series", poster: null }]), ctx)
    expect((await out.json()).metas.map((m: { id: string }) => m.id)).toEqual(["tmdb:21", "tmdb:22", "tmdb:23"])
    expect(tmdbFindByImdb).toHaveBeenCalledWith("tt7654321", "tv", "k", expect.anything())
    expect(getDetails.mock.calls.every((c) => c[0] === "tv")).toBe(true)
    expect(detectPreDigital).not.toHaveBeenCalled()
  })

  it("passes through non-ok and unrecognizable bodies untouched", async () => {
    const bad = Response.json({ metas: [] }, { status: 404 })
    expect(await filterUnreleasedMovies(bad, ctx)).toBe(bad)
    const s = res([{ id: "tt1", type: "series" }])
    expect(await filterUnreleasedMovies(s, ctx)).toBe(s)
  })
})
