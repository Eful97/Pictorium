import { describe, expect, it } from "vitest"
import sharp from "sharp"
import { buildCostolaRankSvg } from "@/lib/badge-svg-shared"
import { resizeBadgePng } from "@/lib/badge-redraw"
import { renderSVG } from "@/lib/svg-badge"
import { scaleBitmapForLayout } from "@/lib/poster-layout-helpers"

const pixels = (png: Buffer) => sharp(png).ensureAlpha().raw().toBuffer()

describe("badge upscale", () => {
  it("redraws the SVG at the final size instead of stretching the bitmap", async () => {
    const { svg, w, h } = buildCostolaRankSvg(3, "OGGI", 500)
    const scaled = await scaleBitmapForLayout({ png: await renderSVG(svg, w), w, h }, 200)
    const native = await renderSVG(svg, w * 2)
    expect(await sharp(scaled.png).metadata()).toMatchObject({ width: w * 2, height: h * 2 })
    expect((await pixels(scaled.png)).equals(await pixels(native))).toBe(true)
  })

  it("keeps resampling the bitmap when shrinking", async () => {
    const { svg, w, h } = buildCostolaRankSvg(3, "OGGI", 500)
    const png = await renderSVG(svg, w)
    const half = await resizeBadgePng(png, Math.round(w / 2), Math.round(h / 2))
    expect(half.equals(await sharp(png).resize(Math.round(w / 2), Math.round(h / 2)).toBuffer())).toBe(true)
  })
})
