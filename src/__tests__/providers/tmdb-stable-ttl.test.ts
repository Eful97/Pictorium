import { describe, expect, it } from "vitest"
import { tmdbCacheTtlMs } from "@/lib/tmdb"

const NOW = Date.UTC(2026, 11, 22)
const MIN5 = 5 * 60 * 1000
const DAY = 24 * 60 * 60 * 1000
const released = (...dates: string[]) => ({ results: [{ iso_3166_1: "US", release_dates: dates.map((d) => ({ release_date: d, type: 4 })) }] })

describe("tmdbCacheTtlMs", () => {
  it("keeps keywords 7 days and age ratings 24h, empty answers 5 minutes", () => {
    expect(tmdbCacheTtlMs("/movie/1/keywords", { keywords: [{ id: 1 }] }, NOW)).toBe(7 * DAY)
    expect(tmdbCacheTtlMs("/tv/1/keywords", { results: [{ id: 1 }] }, NOW)).toBe(7 * DAY)
    expect(tmdbCacheTtlMs("/tv/1/content_ratings", { results: [{ iso_3166_1: "US" }] }, NOW)).toBe(DAY)
    expect(tmdbCacheTtlMs("/movie/1/keywords", { keywords: [] }, NOW)).toBe(MIN5)
    expect(tmdbCacheTtlMs("/tv/1/content_ratings", { results: [] }, NOW)).toBe(MIN5)
  })

  it("keeps release dates 24h only for old movies with nothing scheduled", () => {
    const path = "/movie/1/release_dates"
    expect(tmdbCacheTtlMs(path, released("2020-01-01T00:00:00.000Z"), NOW)).toBe(DAY)
    expect(tmdbCacheTtlMs(path, released("2026-10-01T00:00:00.000Z"), NOW)).toBe(MIN5)
    expect(tmdbCacheTtlMs(path, released("2020-01-01T00:00:00.000Z", "2027-02-01T00:00:00.000Z"), NOW)).toBe(MIN5)
    expect(tmdbCacheTtlMs(path, released("garbage"), NOW)).toBe(MIN5)
  })

  it("leaves images, watch providers and seasons at 5 minutes", () => {
    for (const p of ["/movie/1/images?x=1", "/movie/1/watch/providers", "/tv/1/season/1"]) {
      expect(tmdbCacheTtlMs(p, { results: [{ id: 1 }] }, NOW)).toBe(MIN5)
    }
  })
})
