import { describe, expect, it } from "vitest"
import { buildImdbIndex, loadImdbIndex } from "@/lib/imdb-index.mjs"
import { lastRefreshSlot } from "@/lib/imdb-ratings-db"

/** Split mid-line, like gunzip chunks do. */
async function* chunks(text: string, size = 7) {
  const buffer = Buffer.from(text)
  for (let i = 0; i < buffer.length; i += size) yield buffer.subarray(i, i + size)
}

const RATINGS = [
  "tconst\taverageRating\tnumVotes",
  "tt0903747\t9.5\t2000000",
  // Text order differs from numeric order.
  "tt10000000\t7\t10",
  "tt0959621\t9.0\t40000",
  "tt1000001\t8.2\t100",
  "tt1054724\t8.6\t30000",
  "",
].join("\n")

const EPISODES = [
  "tconst\tparentTconst\tseasonNumber\tepisodeNumber",
  "tt1054724\ttt0903747\t1\t2",
  "tt0959621\ttt0903747\t1\t1",
  "tt1000001\ttt0000005\t2\t3",
  "tt9999999\ttt0903747\t1\t3", // unrated: not stored
  "tt10000000\ttt0903747\t\\N\t\\N",
  "",
].join("\n")

describe("IMDb dataset index", () => {
  it("looks up titles and groups rated episodes by series", async () => {
    const index = loadImdbIndex(await buildImdbIndex(chunks(RATINGS), chunks(EPISODES)))

    expect(index.titleCount).toBe(5)
    expect(index.rating("tt0903747")).toBe(9.5)
    expect(index.rating("tt10000000")).toBe(7)
    expect(index.rating("tt1000001")).toBe(8.2)
    expect(index.rating("tt0000001")).toBeNull()
    expect(index.rating("tmdb:12")).toBeNull()
    expect(index.votes("tt0903747")).toBe(2000000)
    expect(index.votes("tt10000000")).toBe(10)
    expect(index.votes("tt0000001")).toBeNull()
    expect([...index.episodes("tt0903747")].sort()).toEqual([["1:1", 9], ["1:2", 8.6]])
    expect([...index.episodes("tt0000005")]).toEqual([["2:3", 8.2]])
    expect(index.episodes("tt1234567").size).toBe(0)
  })

  it("rejects a file of the previous format", async () => {
    const buffer = await buildImdbIndex(chunks(RATINGS), chunks(EPISODES))
    buffer.writeUInt32LE(1, 4)
    expect(() => loadImdbIndex(buffer)).toThrow("Invalid IMDb index")
  })

  it("rejects a truncated file", async () => {
    const buffer = await buildImdbIndex(chunks(RATINGS), chunks(EPISODES))
    expect(() => loadImdbIndex(buffer.subarray(0, buffer.length - 1))).toThrow("Invalid IMDb index")
  })
})

describe("IMDb daily refresh time", () => {
  it("is 03:00 UTC of today, or of yesterday before then", () => {
    expect(lastRefreshSlot(Date.UTC(2026, 11, 15, 3, 0))).toBe(Date.UTC(2026, 11, 15, 3))
    expect(lastRefreshSlot(Date.UTC(2026, 11, 15, 2, 59))).toBe(Date.UTC(2026, 11, 14, 3))
  })
})
