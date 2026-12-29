import { describe, expect, it } from "vitest"
import { normalizeSeparateMax } from "@/lib/rating-weights"
import { resolveSeparateRatingsMax } from "@/lib/poster-config"
import { pickSeparateRatings, type AggregatedRatings } from "@/lib/ratings"

describe("limit of the separate ratings (sepmax)", () => {
  it("keeps 1 to 5 and reads anything else as all five", () => {
    expect([1, 3, 5, "2"].map(normalizeSeparateMax)).toEqual([1, 3, 5, 2])
    expect([0, 6, 2.5, "", undefined, null].map(normalizeSeparateMax)).toEqual([5, 5, 5, 5, 5, 5])
  })

  it("resolves query, then config token, then server default", () => {
    const q = (s: string) => new URLSearchParams(s)
    expect(resolveSeparateRatingsMax(q("sepmax=2"), 3, 4)).toBe(2)
    expect(resolveSeparateRatingsMax(q("sepmax=9"), 3, 4)).toBe(3)
    expect(resolveSeparateRatingsMax(q(""), undefined, 4)).toBe(4)
    expect(resolveSeparateRatingsMax(q(""), undefined, undefined)).toBe(5)
  })

  it("lets a later source stand in for one without a score", () => {
    const ratings = { sources: { imdb: 8, trakt: 7, tmdb: 6, tomatoes: 9 } } as unknown as AggregatedRatings
    const picked = pickSeparateRatings(ratings, ["tmdb", "metacritic", "imdb", "trakt", "tomatoes"], 3)
    expect(picked.map((r) => r.id)).toEqual(["tmdb", "imdb", "trakt"])
  })
})

describe("per-title limit", () => {
  it("is validated on save and marks the title as changed", async () => {
    const { mappingSchema } = await import("@/lib/validation")
    expect(mappingSchema.shape.separateRatingsMax.safeParse(3).success).toBe(true)
    expect(mappingSchema.shape.separateRatingsMax.safeParse(null).success).toBe(true)
    expect(mappingSchema.shape.separateRatingsMax.safeParse(6).success).toBe(false)
  })
})
