import { beforeEach, describe, expect, it, vi } from "vitest"

const getMovieDirector = vi.fn()
vi.mock("@/lib/tmdb", () => ({ getMovieDirector: (...args: unknown[]) => getMovieDirector(...args) }))

import { directorBadgeLabel, fetchTitleFacts } from "@/lib/awards"
import { cacheClear } from "@/lib/cache"

describe("fetchTitleFacts (offline awards, director from TMDB)", () => {
  beforeEach(() => {
    cacheClear()
    getMovieDirector.mockReset()
    getMovieDirector.mockResolvedValue([])
  })

  it("resolves awards offline and the director from TMDB", async () => {
    getMovieDirector.mockResolvedValue(["Christopher Nolan"])
    expect(await fetchTitleFacts(872585, "movie", "key")).toEqual({
      awards: ["Oscar", "BAFTA", "Golden Globe"], nominations: [], studios: [], director: "Christopher Nolan", degraded: false,
    })
  })

  it("asks TMDB once per movie, also when the director is not a known one", async () => {
    getMovieDirector.mockResolvedValue(["Someone Else"])
    expect((await fetchTitleFacts(901, "movie", "key")).director).toBeNull()
    expect((await fetchTitleFacts(901, "movie", "key")).director).toBeNull()
    expect(getMovieDirector).toHaveBeenCalledTimes(1)
  })

  it("picks the known director of a co-directed movie", async () => {
    getMovieDirector.mockResolvedValue(["Someone Else", "Quentin Tarantino"])
    expect((await fetchTitleFacts(902, "movie", "key")).director).toBe("Quentin Tarantino")
  })

  it.each(["Charlie Chaplin", "F. W. Murnau"])("knows %s as TMDB spells it", async (name) => {
    getMovieDirector.mockResolvedValue([name])
    expect((await fetchTitleFacts(name.length + 9000, "movie", "key")).director).toBe(name)
  })

  it("credits the Coen brothers together, and each of them alone", async () => {
    getMovieDirector.mockResolvedValue(["Joel Coen", "Ethan Coen"])
    const both = (await fetchTitleFacts(903, "movie", "key")).director
    expect(directorBadgeLabel(both)).toBe("Di Joel & Ethan Coen")
    getMovieDirector.mockResolvedValue(["Joel Coen"])
    expect((await fetchTitleFacts(904, "movie", "key")).director).toBe("Joel Coen")
  })

  it("keeps the offline awards and retries later when TMDB fails", async () => {
    getMovieDirector.mockRejectedValueOnce(new Error("503"))
    expect(await fetchTitleFacts(496243, "movie", "key")).toMatchObject({ awards: ["Oscar", "Cannes"], director: null, degraded: true })
    getMovieDirector.mockResolvedValue(["Christopher Nolan"])
    expect(await fetchTitleFacts(496243, "movie", "key")).toMatchObject({ director: "Christopher Nolan", degraded: false })
  })

  it("treats a missing TMDB key as stable, not as an error to retry", async () => {
    expect(await fetchTitleFacts(496243, "movie")).toMatchObject({ awards: ["Oscar", "Cannes"], director: null, degraded: false })
    expect(getMovieDirector).not.toHaveBeenCalled()
  })

  it("never calls the network for series", async () => {
    expect(await fetchTitleFacts(1396, "tv", "key")).toMatchObject({ awards: ["Emmy", "Golden Globe"], degraded: false })
    expect(getMovieDirector).not.toHaveBeenCalled()
  })

  it("localizes the director label without doubling the prefix", () => {
    const tEn = (_k: string, p?: Record<string, string | number>) => `By ${p?.name}`
    expect(directorBadgeLabel("Di Christopher Nolan", tEn)).toBe("By Christopher Nolan")
    expect(directorBadgeLabel(null, tEn)).toBeNull()
  })
})
