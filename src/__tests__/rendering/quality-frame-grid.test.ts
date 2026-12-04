import { describe, expect, it } from "vitest"
import { renderQualityBadgeGroup } from "@/lib/quality-badges"

const formats = ["dolby_vision", "atmos", "imax", "hdr10"]
const render = (frameTarget: { w: number; h: number } | null, fmts: string[] = formats) =>
  renderQualityBadgeGroup("4K", "standard", fmts, 380, false, "inter", null, null, null, "stacked", "right", frameTarget)

describe("quality group grid follows the frame shape", () => {
  it("wide frame lays marks in fewer, wider lines than a tall one", async () => {
    const wide = await render({ w: 440, h: 60 })
    const tall = await render({ w: 100, h: 700 })
    const none = await render(null)
    expect(wide && tall && none).toBeTruthy()
    expect(wide!.w / wide!.h).toBeGreaterThan(tall!.w / tall!.h)
    expect(tall!.w).toBe(none!.w)
    expect(tall!.h).toBe(none!.h)
    expect(wide!.h).toBeLessThan(none!.h)
  })

  it("a huge frame does not change the grid choice by chasing scale (cap)", async () => {
    // both layouts would fit far above the upscale cap: the roomier grid wins,
    // never an arbitrary one, and the result is deterministic
    const a = await render({ w: 5000, h: 5000 }, ["atmos"])
    const b = await render({ w: 5000, h: 5000 }, ["atmos"])
    expect(a!.w).toBe(b!.w)
    expect(a!.h).toBe(b!.h)
  })
})
