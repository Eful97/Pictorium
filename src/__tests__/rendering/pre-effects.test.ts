import { describe, it, expect } from "vitest"
import { canonicalPreEffects, preEffectsParam, parsePreEffects, serializePreEffects } from "@/lib/pre-effects"

describe("pre-effects", () => {
  it("absent/invalid = all on", () => {
    expect(parsePreEffects(null)).toEqual({ blur: true, gray: true, logo: true })
    expect(parsePreEffects("xyz")).toEqual({ blur: true, gray: true, logo: true })
    expect(canonicalPreEffects("xyz")).toBeNull()
  })
  it("canonical order, subset and none", () => {
    expect(canonicalPreEffects("lgb")).toBe("bgl")
    expect(parsePreEffects("g")).toEqual({ blur: false, gray: true, logo: false })
    expect(parsePreEffects("0")).toEqual({ blur: false, gray: false, logo: false })
  })
  it("param omitted when equal to the default", () => {
    expect(preEffectsParam("bgl")).toBeNull()
    expect(preEffectsParam("gb")).toBe("bg")
    expect(preEffectsParam("0")).toBe("0")
  })
  it("serialize roundtrip", () => {
    expect(serializePreEffects({ blur: false, gray: true, logo: true })).toBe("gl")
    expect(serializePreEffects({ blur: false, gray: false, logo: false })).toBe("0")
  })
})
