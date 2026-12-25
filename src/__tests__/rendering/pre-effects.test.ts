import { describe, it, expect } from "vitest"
import { PRE_EFFECTS_PATTERN, canonicalPreEffects, preEffectsParam, parsePreEffects, serializePreEffects } from "@/lib/pre-effects"

describe("pre-effects", () => {
  it("absent/invalid = all on", () => {
    expect(parsePreEffects(null)).toEqual({ blur: true, gray: true, logo: true, style: "nastro" })
    expect(parsePreEffects("xyz")).toEqual({ blur: true, gray: true, logo: true, style: "nastro" })
    expect(canonicalPreEffects("xyz")).toBeNull()
  })
  it("canonical order, subset and none", () => {
    expect(canonicalPreEffects("lgb")).toBe("bgl")
    expect(parsePreEffects("g")).toEqual({ blur: false, gray: true, logo: false, style: "nastro" })
    expect(parsePreEffects("0")).toEqual({ blur: false, gray: false, logo: false, style: "nastro" })
  })
  it("param omitted when equal to the default", () => {
    expect(preEffectsParam("bgl")).toBeNull()
    expect(preEffectsParam("gb")).toBe("bg")
    expect(preEffectsParam("0")).toBe("0")
  })
  it("style letter: parsed, kept with no effects, legacy strings unchanged", () => {
    expect(parsePreEffects("bglv")).toEqual({ blur: true, gray: true, logo: true, style: "vetro" })
    expect(parsePreEffects("0f")).toEqual({ blur: false, gray: false, logo: false, style: "filo" })
    expect(canonicalPreEffects("lga")).toBe("gla")
    expect(preEffectsParam("bgla")).toBe("bgla")
    expect(canonicalPreEffects("v")).toBeNull()
    for (const s of ["0", "0v", "bglf", "gla"]) {
      expect(PRE_EFFECTS_PATTERN.test(s)).toBe(true)
      expect(serializePreEffects(parsePreEffects(s))).toBe(s)
    }
    expect(PRE_EFFECTS_PATTERN.test("bglx")).toBe(false)
  })
  it("serialize roundtrip", () => {
    expect(serializePreEffects({ blur: false, gray: true, logo: true, style: "nastro" })).toBe("gl")
    expect(serializePreEffects({ blur: false, gray: false, logo: false, style: "nastro" })).toBe("0")
  })
})
