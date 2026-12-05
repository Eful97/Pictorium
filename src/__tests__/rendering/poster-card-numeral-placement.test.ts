import sharp from "sharp"
import { describe, expect, it } from "vitest"
import {
  CARD_NUMERAL_CORE_THRESHOLD,
  measureAlphaInk,
  placeDoubleNumeral,
  placeSingleNumeral,
  renderCardNumeralLayer,
} from "@/lib/card-layout"
import { cardLayoutGeometry } from "@/lib/card-layout-geometry"
import { ACCENT, SHAPES, SKINS, rawPixels } from "@/__tests__/helpers/card-numeral-fixtures"

// Split out of poster-card-numeral.test.ts (the slowest single test of the
// suite): its own file lets Vitest shards run it beside the rest.

describe("card numeral P16 correction cycle 1: measured placement — natural occlusion, never forced", () => {
  it("keeps every core inside the canvas; overlap behind the card happens only when the natural ink reaches the edge", async () => {
    for (const shape of SHAPES) {
      const CW = shape.w
      const CH = shape.h
      const geo7 = cardLayoutGeometry(shape.name, CW, CH, 7)!
      const cardX = geo7.card.x
      for (let rank = 1; rank <= 20; rank++) {
        const g = cardLayoutGeometry(shape.name, CW, CH, rank)!
        const n = g.numeral!
        for (const skin of SKINS) {
          const placed =
            n.digitCount === 1
              ? await placeSingleNumeral(
                  rank, n.anchorX, n.baselineY, n.fontSize, n.letterSpacing,
                  n.strokeWidth, skin, ACCENT, cardX, CW, CH,
                )
              : await placeDoubleNumeral(
                  rank, n.anchorX, n.baselineY, n.fontSize, n.letterSpacing,
                  n.strokeWidth, n.condenseX, skin, ACCENT, cardX, CW, CH,
                )
          expect(placed).not.toBeNull()
          const meta = await sharp(placed!.png).metadata()
          const cols = await rawPixels(placed!.png)
          // Core bbox in canvas coords from the placed layer alpha
          // (INDEPENDENT re-scan of the placed PNG — not the placer's own
          // helper return).
          let minX = (meta.width ?? 0)
          let maxX = -1
          let minY = (meta.height ?? 0)
          let maxY = -1
          for (let y = 0; y < cols.height; y++) {
            for (let x = 0; x < cols.width; x++) {
              if ((cols.data[(y * cols.width + x) * 4 + 3] ?? 0) > CARD_NUMERAL_CORE_THRESHOLD) {
                if (x < minX) minX = x
                if (x > maxX) maxX = x
                if (y < minY) minY = y
                if (y > maxY) maxY = y
              }
            }
          }
          expect(maxX).toBeGreaterThanOrEqual(minX)
          const cMinX = placed!.left + minX
          const cMaxX = placed!.left + maxX
          const cMinY = placed!.top + minY
          const cMaxY = placed!.top + maxY
          // Core glyph stays inside the canvas edges (never clipped)…
          expect(cMinX).toBeGreaterThanOrEqual(0)
          expect(cMinY).toBeGreaterThanOrEqual(0)
          expect(cMaxX).toBeLessThan(CW)
          expect(cMaxY).toBeLessThan(CH)
          // …with NO forced minimum overlap: a clear-standing rank may end
          // fully before the card edge (natural rule — overlap only when
          // the real ink reaches the edge). The placement matches the
          // natural origin (anchor minus pad plus canvas-left containment
          // only): recompute the containment shift independently from the
          // shipped layer's own strong-ink scan.
          const spec = await renderCardNumeralLayer(
            rank, n.fontSize, n.letterSpacing, n.strokeWidth, skin, ACCENT, n.condenseX,
          )
          const strong = await measureAlphaInk(spec.png, 24)
          expect(strong).not.toBeNull()
          const naturalLeft =
            n.anchorX - spec.pad + Math.max(0, 1 - (n.anchorX - spec.pad + strong!.minX))
          // Left-crop may trim only provably-empty margin (placeInCanvas):
          // the placed left is at or right of the natural origin exactly by
          // the cropped empty columns, never a forced tuck right.
          expect(placed!.left).toBeGreaterThanOrEqual(naturalLeft)
          expect(placed!.left - naturalLeft).toBeLessThanOrEqual(strong!.minX)
          // Rank 1 specifically: placed left matches the natural origin
          // plus only the empty left-crop (recomputed from the placed PNG
          // width) — never pushed right under the card.
          if (rank === 1) {
            const placedW = meta.width ?? spec.svgW
            expect(placed!.left).toBe(naturalLeft + (spec.svgW - placedW))
          }
        }
      }
    }
  }, 300000)
})
