import { describe, expect, it } from "vitest"
import sharp from "sharp"
import { placeSeparateRatings } from "@/lib/poster-separate-placement"
import { editorialBottomReserve, renderSeparateRatingsBottom, renderSeparateRatingStack } from "@/lib/separate-rating-renderer"
import { getSeparateRatingsStyleForShape, isBottomSeparateRatingsStyle, isColumnSeparateRatingsStyle, isSeparateRatingsStyle } from "@/lib/badge-styles"

const ITEMS = [
  { id: "imdb", value: 8.4 }, { id: "tmdb", value: 7.9 }, { id: "tomatoes", value: 9.2 },
  { id: "metacritic", value: 7.4 }, { id: "trakt", value: 8.0 },
]

async function placeTicks(extra: Record<string, unknown>) {
  const layers: { top: number; left: number }[] = []
  const inputs = {
    CH: 750, CW: 500, badgePw: 500, badgeFont: "inter", badgesEnabled: true, input: { separateRatings: ITEMS },
    sepColumnVariant: "ticks", sepRingVoteVariant: null, separateBadgeScaleEff: 130, sepOX: 0, sepOY: 0,
    itemTransformsForSeparate: {}, effectiveItemTransforms: {}, badgeGeo: {}, badgeGeoItems: [], glassLayers: new Set(),
    pushFam: (_: string, layer: { top: number; left: number }) => layers.push(layer), ...extra,
  } as unknown as Parameters<typeof placeSeparateRatings>[1]
  await placeSeparateRatings({} as Parameters<typeof placeSeparateRatings>[0], inputs)
  return layers[0]
}

describe("editorial rating styles", () => {
  it("columns drop below a top badge they would cover, and stay put otherwise", async () => {
    const free = await placeTicks({})
    const covered = await placeTicks({ topBadgeRect: { left: 130, top: 0, w: 240, h: 64 } })
    const clear = await placeTicks({ topBadgeRect: { left: 0, top: 0, w: 60, h: 64 } })
    expect(free.top).toBeLessThan(64)
    expect(covered.top).toBe(70)
    expect(covered.left).toBe(free.left)
    expect(clear.top).toBe(free.top)
  })

  it("are valid sepstyle values on the right side", () => {
    for (const style of ["column-bare", "column-ticks", "bottom-verdict", "bottom-ticks"]) {
      expect(isSeparateRatingsStyle(style)).toBe(true)
      expect(isColumnSeparateRatingsStyle(style)).toBe(style.startsWith("column-"))
      expect(isBottomSeparateRatingsStyle(style)).toBe(style.startsWith("bottom-"))
      expect(getSeparateRatingsStyleForShape(style as "column-bare", "landscape")).toBe(style)
    }
  })

  it("columns draw their own block and grow with the sources", async () => {
    for (const variant of ["bare", "ticks"] as const) {
      const one = (await renderSeparateRatingStack(ITEMS.slice(0, 1), 500, false, "inter", 130, null, variant))!
      const five = (await renderSeparateRatingStack(ITEMS, 500, false, "inter", 130, null, variant))!
      const pill = (await renderSeparateRatingStack(ITEMS, 500, false, "inter", 130))!
      expect(five.h).toBeGreaterThan(one.h)
      expect(five.png.equals(pill.png)).toBe(false)
      expect((await sharp(five.png).metadata()).width).toBe(five.w)
    }
  })

  it("bare column adds a halo only on light backgrounds", async () => {
    const coverage = async (light: boolean) => {
      const stack = (await renderSeparateRatingStack(ITEMS, 500, light, "inter", 130, null, "bare"))!
      const alpha = await sharp(stack.png).ensureAlpha().extractChannel(3).raw().toBuffer()
      return alpha.reduce((a, b) => a + b, 0) / alpha.length
    }
    expect(await coverage(true)).toBeGreaterThan((await coverage(false)) + 20)
  })

  it("verdict is full width in portrait and compact when narrower than the canvas", async () => {
    const portrait = (await renderSeparateRatingsBottom(ITEMS, 500, "bottom-verdict", "inter", 130, 500))!
    const landscape = (await renderSeparateRatingsBottom(ITEMS, 768, "bottom-verdict", "inter", 130, 688))!
    expect(portrait.w).toBe(500)
    expect(landscape.w).toBeLessThan(688)
  })

  it("ticks row never exceeds the available width", async () => {
    const row = (await renderSeparateRatingsBottom(ITEMS, 500, "bottom-ticks", "inter", 200, 464))!
    expect(row.w).toBeLessThanOrEqual(464)
  })

  it("draws the voter count in all four styles", async () => {
    const voted = ITEMS.map((i) => ({ ...i, votes: 2_800_000 }))
    for (const variant of ["bare", "ticks"] as const) {
      const plain = (await renderSeparateRatingStack(ITEMS, 500, false, "inter", 130, null, variant))!
      const withVotes = (await renderSeparateRatingStack(voted, 500, false, "inter", 130, null, variant))!
      expect(withVotes.png.equals(plain.png)).toBe(false)
    }
    for (const variant of ["bottom-verdict", "bottom-ticks"] as const) {
      const plain = (await renderSeparateRatingsBottom(ITEMS, 500, variant, "inter", 130, 500))!
      const withVotes = (await renderSeparateRatingsBottom(voted, 500, variant, "inter", 130, 500))!
      expect(withVotes.h).toBeGreaterThan(plain.h * 1.05)
    }
  })

  it("return null without sources and reserve room for the title logo only when bottom", async () => {
    expect(await renderSeparateRatingsBottom([], 500, "bottom-verdict")).toBeNull()
    expect(await renderSeparateRatingStack([], 500, false, "inter", 130, null, "ticks")).toBeNull()
    expect(editorialBottomReserve(500, 130, "bottom-verdict")).toBeGreaterThan(editorialBottomReserve(500, 130, "bottom-ticks"))
    expect(editorialBottomReserve(500, 130, "bottom-pills")).toBe(0)
  })
})
