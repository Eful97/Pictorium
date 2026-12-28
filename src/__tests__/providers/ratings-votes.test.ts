import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fetchAggregatedRating, __resetMdblistBreaker, __resetMdbRawForTest, __resetRatingsNullForTest } from "@/lib/ratings"
import { __resetMdbQuotaForTests } from "@/lib/mdblist-quota"
import { cacheClear } from "@/lib/cache"

function reset() {
  __resetMdblistBreaker()
  __resetMdbRawForTest()
  __resetRatingsNullForTest()
  __resetMdbQuotaForTests()
  cacheClear()
}

describe("rating voter counts", () => {
  beforeEach(() => {
    reset()
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({
        ratings: [
          { source: "trakt", score: 80, votes: 5000 },
          { source: "letterboxd", score: 82 },
          { source: "tmdb", score: 70, votes: 300 },
        ],
      }),
    })))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    reset()
  })

  const sel = ["trakt", "letterboxd", "tmdb"]

  it("carries MDBList counts, also from cache, and omits unknown ones", async () => {
    for (let i = 0; i < 2; i++) {
      const r = await fetchAggregatedRating("ttVotes1", "KEY", undefined, { requestedSources: sel })
      expect(r?.votes).toEqual({ trakt: 5000, tmdb: 300 })
    }
  })

  it("never pairs the direct TMDB score with MDBList's count", async () => {
    const withCount = await fetchAggregatedRating("ttVotes2", "KEY", undefined, {
      requestedSources: sel, tmdbFallbackVote: 8.1, tmdbFallbackVoteCount: 999,
    })
    expect(withCount?.sources.tmdb).toBe(8.1)
    expect(withCount?.votes?.tmdb).toBe(999)
    const without = await fetchAggregatedRating("ttVotes2", "KEY", undefined, {
      requestedSources: sel, tmdbFallbackVote: 8.1,
    })
    expect(without?.votes?.tmdb).toBeUndefined()
  })
})
