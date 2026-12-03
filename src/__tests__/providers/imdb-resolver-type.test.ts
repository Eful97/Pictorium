import { beforeEach, describe, expect, it, vi } from "vitest"

const findTyped = vi.fn()
vi.mock("@/lib/tmdb", () => ({ tmdbFindByImdbTyped: (...a: unknown[]) => findTyped(...a) }))

import { resolveImdbToTmdb } from "@/lib/imdb-resolver"

let n = 0
const tt = () => `tt${String(9000000 + ++n)}` // cache key unico per test

beforeEach(() => findTyped.mockReset())

describe("resolveImdbToTmdb media type", () => {
  it("same type: no correction callback", async () => {
    findTyped.mockResolvedValue({ id: 42, mediaType: "tv" })
    const onType = vi.fn()
    expect(await resolveImdbToTmdb(tt(), "tv", "k", { onType })).toBe(42)
    expect(onType).not.toHaveBeenCalled()
  })

  it("series asked as movie: returns the tv id and reports the real type", async () => {
    findTyped.mockResolvedValue({ id: 7, mediaType: "tv" })
    const onType = vi.fn()
    expect(await resolveImdbToTmdb(tt(), "movie", "k", { onType })).toBe(7)
    expect(onType).toHaveBeenCalledWith("tv")
  })

  it("movie asked as tv: returns the movie id and reports movie", async () => {
    findTyped.mockResolvedValue({ id: 11, mediaType: "movie" })
    const onType = vi.fn()
    expect(await resolveImdbToTmdb(tt(), "tv", "k", { onType })).toBe(11)
    expect(onType).toHaveBeenCalledWith("movie")
  })

  it("cache hit replays the real type", async () => {
    const id = tt()
    findTyped.mockResolvedValue({ id: 11, mediaType: "movie" })
    await resolveImdbToTmdb(id, "tv", "k")
    const onType = vi.fn()
    expect(await resolveImdbToTmdb(id, "tv", "k", { onType })).toBe(11)
    expect(findTyped).toHaveBeenCalledTimes(1)
    expect(onType).toHaveBeenCalledWith("movie")
  })

  it("no match: null, short-cached, no callback", async () => {
    const id = tt()
    findTyped.mockResolvedValue(null)
    const onType = vi.fn()
    expect(await resolveImdbToTmdb(id, "movie", "k", { onType })).toBeNull()
    expect(await resolveImdbToTmdb(id, "movie", "k", { onType })).toBeNull()
    expect(findTyped).toHaveBeenCalledTimes(1)
    expect(onType).not.toHaveBeenCalled()
  })

  it("rejects malformed ids and missing key without a find", async () => {
    expect(await resolveImdbToTmdb("tt1:2", "movie", "k")).toBeNull()
    expect(await resolveImdbToTmdb(tt(), "movie")).toBeNull()
    expect(findTyped).not.toHaveBeenCalled()
  })
})
