import sharp from "sharp"
import { describe, expect, it } from "vitest"
import { renderCardPoster } from "@/lib/card-layout"
import { cardLayoutGeometry } from "@/lib/card-layout-geometry"
import { LAND_H, LAND_W } from "@/lib/constants"
import { STD_H, STD_W } from "@/lib/image-utils"
import {
  FOCUSED,
  SHAPES,
  SKINS,
  baseInput,
  rawPixels,
  solidPng,
  strongDiffBounds,
} from "@/__tests__/helpers/card-numeral-fixtures"

// Split out of poster-card-numeral.test.ts: final-poster occlusion scans in
// their own file so Vitest shards can balance them.

describe("card numeral P16 correction cycle 1: final poster — natural occlusion, never overpaint", () => {
  it("focused 1/4/7/10/11/20 on both formats x all skins: present, behind (never over), unclipped", async () => {
    const artworkPoster = await solidPng(STD_W, STD_H)
    const artworkLandscape = await solidPng(LAND_W, LAND_H)
    for (const shape of SHAPES) {
      const artwork = shape.name === "poster" ? artworkPoster : artworkLandscape
      const geo = cardLayoutGeometry(shape.name, shape.w, shape.h, 7)!
      for (const skin of SKINS) {
        const unranked = await renderCardPoster(baseInput(skin, shape.name, artwork, null))
        const rawBase = await rawPixels(unranked)
        for (const rank of FOCUSED) {
          const png = await renderCardPoster(baseInput(skin, shape.name, artwork, rank))
          expect((await sharp(png).metadata()).width).toBe(shape.w)
          expect((await sharp(png).metadata()).height).toBe(shape.h)
          // INDEPENDENT full-canvas strong diff vs the unranked poster
          // (raw RGB channel delta > 24 — not the placer's helper).
          const diff = strongDiffBounds(rawBase, await rawPixels(png))
          const single = rank < 10
          expect(diff.count).toBeGreaterThan(single ? 200 : 600)
          // Natural occlusion rule: visible strong ink NEVER crosses the
          // card edge (the card composites after the numeral). When the
          // natural core ends before the edge (clear-standing ranks like
          // the verbatim 1) diff.maxX < card.x - 1 — no hidden strip, by
          // design; when it reaches the edge, visible ink stops exactly at
          // card.x - 1 and the card covers the rest.
          expect(diff.maxX).toBeLessThanOrEqual(geo.card.x - 1)
          // …and lives fully inside the canvas.
          expect(diff.minX).toBeGreaterThanOrEqual(0)
          expect(diff.minY).toBeGreaterThanOrEqual(0)
          expect(diff.maxY).toBeLessThan(shape.h)
          // BEHIND proof: the strip just right of the card edge is
          // pixel-identical to the unranked poster — crossed ink hides
          // BEHIND the card by layer order, the numeral never overpaints
          // the artwork. (Holds for clear-standing ranks too: nothing was
          // ever painted there.)
          const ranked = await rawPixels(png)
          const x1 = Math.min(shape.w - 1, geo.card.x + 4)
          for (let y = diff.minY; y <= diff.maxY; y++) {
            for (let x = geo.card.x; x <= x1; x++) {
              const i = (y * shape.w + x) * 4
              expect(ranked.data[i]).toBe(rawBase.data[i])
              expect(ranked.data[i + 1]).toBe(rawBase.data[i + 1])
              expect(ranked.data[i + 2]).toBe(rawBase.data[i + 2])
            }
          }
        }
      }
    }
  }, 300000)

  it("scans all ranks 1..20 both formats: exact dims, present numeral, no overpaint, in-canvas", async () => {
    const artworkPoster = await solidPng(STD_W, STD_H)
    const artworkLandscape = await solidPng(LAND_W, LAND_H)
    for (const shape of SHAPES) {
      const artwork = shape.name === "poster" ? artworkPoster : artworkLandscape
      const geo = cardLayoutGeometry(shape.name, shape.w, shape.h, 7)!
      const rawBase = await rawPixels(
        await renderCardPoster(baseInput("provider-glass", shape.name, artwork, null)),
      )
      for (let rank = 1; rank <= 20; rank++) {
        const png = await renderCardPoster(baseInput("provider-glass", shape.name, artwork, rank))
        const meta = await sharp(png).metadata()
        expect(meta.width).toBe(shape.w)
        expect(meta.height).toBe(shape.h)
        const diff = strongDiffBounds(rawBase, await rawPixels(png))
        expect(diff.count).toBeGreaterThan(rank < 10 ? 200 : 600)
        // Natural occlusion: never past the card edge (see above).
        expect(diff.maxX).toBeLessThanOrEqual(geo.card.x - 1)
        expect(diff.minX).toBeGreaterThanOrEqual(0)
        expect(diff.minY).toBeGreaterThanOrEqual(0)
        expect(diff.maxY).toBeLessThan(shape.h)
      }
    }
  }, 300000)
})
