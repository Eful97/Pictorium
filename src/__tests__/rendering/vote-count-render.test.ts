import { describe, expect, it } from "vitest"
import { formatVoteCount } from "@/lib/rating-weights"
import { BADGE_STYLES } from "@/lib/badge-styles"
import { buildHouseGenreSvg } from "@/lib/badge-svg/house"
import { separateItemsKey } from "@/lib/ratings"
import { renderSeparateRatingStack, renderSeparateRatingsBottom } from "@/lib/separate-rating-renderer"

describe("formatVoteCount", () => {
  it("shortens thousands and millions", () => {
    expect([487, 1000, 2340, 18_200, 999_600, 1_240_000].map(formatVoteCount))
      .toEqual(["487", "1K", "2.3K", "18K", "1M", "1.2M"])
  })
})

describe("genre badge voter count", () => {
  const svg = (style: (typeof BADGE_STYLES)[number], voteCount?: number) =>
    buildHouseGenreSvg({ genreName: "Drama", voteStr: "8.4", yearStr: "2023", pw: 500, style, parts: { voteCount } }).svg

  it.each(BADGE_STYLES)("%s", (style) => {
    expect(svg(style, 1_200_000)).toContain("1.2M")
    expect(svg(style)).not.toContain("1.2M")
  })
})

describe("separate ratings voter count", () => {
  const plain = [{ id: "imdb", value: 8.4 }]
  const counted = [{ id: "imdb", value: 8.4, votes: 1_200_000 }]

  it("grows the column pill and the bottom pill, and changes the cache key", async () => {
    const column = await renderSeparateRatingStack(plain, 500)
    const columnCounted = await renderSeparateRatingStack(counted, 500)
    expect(columnCounted!.h).toBeGreaterThan(column!.h)
    const row = await renderSeparateRatingsBottom(plain, 500, "bottom-pills")
    const rowCounted = await renderSeparateRatingsBottom(counted, 500, "bottom-pills")
    expect(rowCounted!.w).toBeGreaterThan(row!.w)
    expect(separateItemsKey(plain)).toBe("imdb8.4")
    expect(separateItemsKey(counted)).toBe("imdb8.4v1200000")
  })

  it.each(["bottom-bar", "bottom-mono", "bottom-color", "bottom-rings"] as const)("draws the count in %s", async (variant) => {
    const a = await renderSeparateRatingsBottom(plain, 500, variant)
    const b = await renderSeparateRatingsBottom(counted, 500, variant)
    expect(b!.png.equals(a!.png)).toBe(false)
  })
})
