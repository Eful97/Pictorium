import { describe, expect, it } from "vitest"
import { applyPersonalLandscapeIsolated, applyPersonalPortraitIsolated, applyPortraitIsolated, portraitPresetPatch, visualPresetValuesSchema } from "@/lib/visual-presets"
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

  it("applying a preset WITHOUT frame keys clears the frames (presets stay fixed, never the live frame)", () => {
    const current = V({ defaultQualityFrame: "10,20,30,40", landscape: {} })
    const out = applyPortraitIsolated(current, V({})) as unknown as Record<string, unknown>
    expect(out.defaultQualityFrame).toBeNull()
  })

  it("the portrait apply never freezes frames into the landscape profile", () => {
    const current = V({ defaultQualityFrame: "10,20,30,40", landscape: {} })
    const out = applyPortraitIsolated(current, V({ defaultQualityFrame: "100,200,300,400" })) as unknown as {
      landscape: Record<string, unknown>
    }
    expect(out.landscape).not.toHaveProperty("qualityFrame")
  })

  it("Separate and Fresh/Card frames are owned by the portrait preset", () => {
    const current = V({ defaultSeparateFrame: "1,2,30,40", defaultNetworkFrameFresh: "9,9,90,90", landscape: {} })
    const preset = V({ defaultSeparateFrame: "100,200,300,400", defaultNetworkFrameFresh: "10,20,300,400", defaultQualityFrameCard: "5,6,70,80" })
    const out = applyPortraitIsolated(current, preset) as unknown as Record<string, unknown>
    expect(out.defaultSeparateFrame).toBe("100,200,300,400")
    expect(out.defaultNetworkFrameFresh).toBe("10,20,300,400")
    expect(out.defaultQualityFrameCard).toBe("5,6,70,80")
    expect(out.landscape).not.toHaveProperty("networkFrameFresh")
  })

  it("a personal preset without frames clears them instead of keeping the live ones", () => {
    const current = V({ defaultQualityFrame: "10,20,30,40", defaultNetworkFrameFresh: "9,9,90,90", landscape: {} })
    const out = applyPersonalPortraitIsolated(current, V({})) as unknown as Record<string, unknown>
    expect(out.defaultQualityFrame).toBeNull()
    expect(out.defaultNetworkFrameFresh).toBeNull()
  })

  it("landscape apply writes the landscape frames as flats and never the portrait ones", () => {
    const current = V({ defaultNetworkFrameLandscape: "1,1,50,50", defaultNetworkFrame: "7,7,70,70", landscape: {} })
    const preset = V({ defaultNetworkFrame: "100,100,300,300", defaultNetworkFrameLandscape: "20,30,400,500" })
    const out = applyPersonalLandscapeIsolated(current, preset) as unknown as Record<string, unknown>
    expect(out.defaultNetworkFrameLandscape).toBe("20,30,400,500")
    expect(out.defaultNetworkFrame).toBe("7,7,70,70")
    const legacy = applyPersonalLandscapeIsolated(current, V({ defaultNetworkFrame: "100,100,300,300" })) as unknown as Record<string, unknown>
    expect(legacy.defaultNetworkFrameLandscape).toBeNull()
  })
})
