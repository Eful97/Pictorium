import { afterEach, describe, expect, it, vi } from "vitest"
import { __clearTMDBCache, __resetKey429Cache, getDetails } from "@/lib/tmdb"

describe("tmdbFetch 429 negative cache", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    __clearTMDBCache()
    __resetKey429Cache()
  })

  it("after a 429 the same key fails fast without network, other keys unaffected", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "10" } }))
      .mockResolvedValue(Response.json({ id: 1, genres: [], vote_average: 1, vote_count: 1 }))

    await expect(getDetails("movie", 1, "it-IT", "key-a")).rejects.toThrow("429")
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    await expect(getDetails("movie", 2, "it-IT", "key-a")).rejects.toThrow("429")
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    await expect(getDetails("movie", 3, "it-IT", "key-b")).resolves.toBeDefined()
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  it("serves L1-cached entries for the blocked key without network", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ id: 5, genres: [], vote_average: 1, vote_count: 1 }))
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "10" } }))

    await expect(getDetails("movie", 5, "it-IT", "key-b")).resolves.toBeDefined()
    await expect(getDetails("movie", 6, "it-IT", "key-a")).rejects.toThrow("429")
    expect(fetchSpy).toHaveBeenCalledTimes(2)

    // Same URL, blocked key: L1 (key-neutral) serves it, no network.
    await expect(getDetails("movie", 5, "it-IT", "key-a")).resolves.toBeDefined()
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  it("honours the HTTP-date form of Retry-After (capped at 30s)", async () => {
    vi.useFakeTimers()
    const retryAfterDate = new Date(Date.now() + 120_000).toUTCString()
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": retryAfterDate } }))
      .mockResolvedValue(Response.json({ id: 11, genres: [], vote_average: 1, vote_count: 1 }))

    await expect(getDetails("movie", 11, "it-IT", "key-d")).rejects.toThrow("429")
    vi.advanceTimersByTime(29_000)
    await expect(getDetails("movie", 11, "it-IT", "key-d")).rejects.toThrow("429")
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(2_000)
    await expect(getDetails("movie", 11, "it-IT", "key-d")).resolves.toBeDefined()
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  it("recovers after Retry-After (capped)", async () => {
    vi.useFakeTimers()
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "3600" } }))
      .mockResolvedValue(Response.json({ id: 9, genres: [], vote_average: 1, vote_count: 1 }))

    await expect(getDetails("movie", 9, "it-IT", "key-c")).rejects.toThrow("429")
    vi.advanceTimersByTime(31_000) // cap 30s, non 3600s
    await expect(getDetails("movie", 9, "it-IT", "key-c")).resolves.toBeDefined()
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })
})
