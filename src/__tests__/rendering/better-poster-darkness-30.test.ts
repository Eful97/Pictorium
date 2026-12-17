/**
 * BetterPoster soft portrait gradient (fade 60, darkness 30, tint 75, no top
 * shade). The horizontal recipe keeps its own numbers, including top shade 50.
 */
import { describe, expect, it } from "vitest"
import { BETTER_POSTER_VISUAL_DEFAULTS } from "@/lib/default-visual-presets"
import { resolveEffectiveLandscape } from "@/lib/visual-presets"

describe("BetterPoster portrait velatura", () => {
  it("darkness is 30; every other portrait transform field is unchanged", () => {
    const v = BETTER_POSTER_VISUAL_DEFAULTS
    expect(v.defaultBlurDarkness).toBe(30)
    expect(v.defaultBlurEnabled).toBe(true)
    expect(v.defaultBlurIntensity).toBe(20)
    expect(v.defaultBlurFade).toBe(60)
    expect(v.defaultTintStrength).toBe(75)
    expect(v.defaultTopShadeHeight).toBe(25)
    expect(v.defaultGradientHeight).toBe(35)
    // Soft gradient recipe: no top shade on portrait.
    expect(v.defaultTopShade).toBe(0)
  })

  it("horizontal recipe is untouched: own landscape profile byte-exact", () => {
    expect(BETTER_POSTER_VISUAL_DEFAULTS.landscape).toEqual({
      gradientHeight: 50,
      blurIntensity: 1,
      blurFade: 100,
      blurDarkness: 100,
      tintStrength: 0,
      topShade: 50,
    })
    // Effective landscape keeps every own number; only top surfaces as 50.
    const eff = resolveEffectiveLandscape(BETTER_POSTER_VISUAL_DEFAULTS)
    expect(eff?.blurDarkness).toBe(100)
    expect(eff?.gradientHeight).toBe(50)
    expect(eff?.blurIntensity).toBe(1)
    expect(eff?.blurFade).toBe(100)
    expect(eff?.tintStrength).toBe(0)
    expect(eff?.topShade).toBe(50)
  })
})
