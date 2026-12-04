import { describe, expect, it } from "vitest"
import { applyPortraitIsolated, portraitPresetPatch, visualPresetValuesSchema } from "@/lib/visual-presets"
import type { VisualPresetValues } from "@/lib/visual-presets"

// Preset di forma portrait: le cornici sono chiavi default* (come le ancore).
const V = (o: Record<string, unknown>) => o as unknown as VisualPresetValues

describe("badge frames in visual presets", () => {
  it("the portrait preset schema keeps canonical default frames (no stripping)", () => {
    const parsed = visualPresetValuesSchema.partial().safeParse({ defaultQualityFrame: "100, 200,300,400" })
    expect(parsed.success).toBe(true)
    expect(parsed.data?.defaultQualityFrame).toBe("100,200,300,400")
  })

  it("portraitPresetPatch projects the default frames", () => {
    const patch = portraitPresetPatch(V({ defaultQualityFrame: "100,200,300,400" }))
    expect(patch).toHaveProperty("defaultQualityFrame", "100,200,300,400")
  })

  it("applying a preset WITH frames sets the global (defaults) frames", () => {
    const current = V({ defaultQualityFrame: "10,20,30,40", landscape: {} })
    const preset = V({ defaultQualityFrame: "100,200,300,400" })
    const out = applyPortraitIsolated(current, preset) as unknown as Record<string, unknown>
    expect(out.defaultQualityFrame).toBe("100,200,300,400")
    expect((applyPortraitIsolated(current, V({ defaultQualityFrame: null })) as unknown as Record<string, unknown>).defaultQualityFrame).toBeNull()
  })

  it("applying a preset WITHOUT frame keys leaves the current global frames untouched", () => {
    const current = V({ defaultQualityFrame: "10,20,30,40", landscape: {} })
    const out = applyPortraitIsolated(current, V({})) as unknown as Record<string, unknown>
    expect(out.defaultQualityFrame).toBe("10,20,30,40")
  })

  it("the portrait apply never freezes frames into the landscape profile", () => {
    const current = V({ defaultQualityFrame: "10,20,30,40", landscape: {} })
    const out = applyPortraitIsolated(current, V({ defaultQualityFrame: "100,200,300,400" })) as unknown as {
      landscape: Record<string, unknown>
    }
    expect(out.landscape).not.toHaveProperty("qualityFrame")
  })
})
