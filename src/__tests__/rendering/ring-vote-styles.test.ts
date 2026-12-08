import { describe, expect, it } from "vitest"
import { renderSeparateRatingsBottom, renderSeparateRatingStack } from "@/lib/separate-rating-renderer"

const ITEMS = [{ id: "imdb", value: 8.4 }, { id: "tmdb", value: 8.1 }, { id: "tomatoes", value: 9.2 }]

describe("ring styles with the vote", () => {
  // Regressione: le varianti in riga cadevano nel ramo pill.
  it("bottom row draws a distinct ring layout per style, never the pill row", async () => {
    const styles = ["bottom-rings", "bottom-ring-number", "bottom-ring-label", "bottom-ring-capsule", "bottom-pills"] as const
    const pngs = []
    for (const style of styles) pngs.push((await renderSeparateRatingsBottom(ITEMS, 500, style, "inter", 130, 464, false))!.png.toString("base64"))
    expect(new Set(pngs).size).toBe(styles.length)
  })

  // Regressione: etichette sovrapposte/tagliate in colonna.
  it("column slots never overlap and stay inside the bitmap", async () => {
    for (const variant of ["number", "label", "capsule"] as const) {
      const stack = (await renderSeparateRatingStack(ITEMS, 500, false, "inter", 130, null, "rings", variant))!
      const items = stack.items!
      expect(items).toHaveLength(3)
      for (let i = 1; i < items.length; i++) expect(items[i].top).toBeGreaterThanOrEqual(items[i - 1].top + items[i - 1].h)
      expect(items[2].top + items[2].h).toBeLessThanOrEqual(stack.h)
    }
  })
})
