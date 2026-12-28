import { usePSelector } from "@/lib/context"
import { usePosterEditor, type LandscapeBlurState } from "@/lib/contexts/PosterEditorContext"
import { naturalGradientForPoster, type GradientPresetValues } from "@/lib/gradient-presets"

export interface TitleGradient extends GradientPresetValues {
  topShade: number
  topShadeHeight: number
}

/**
 * Bottom band and top shade of the open title, for the format being edited:
 * landscape reads and writes its own profile, portrait the flat fields.
 */
export function useTitleGradient() {
  const ed = usePosterEditor()
  const previewPoster = usePSelector((v) => v.previewPoster)
  const landscape = ed.posterShape === "landscape"
  const { gradientHeight, blurIntensity, blurFade, blurDarkness, tintStrength, topShade, topShadeHeight, blurEnabled } = landscape ? ed.landscapeBlur : ed
  const values: TitleGradient = { gradientHeight, blurIntensity, blurFade, blurDarkness, tintStrength, topShade, topShadeHeight, blurEnabled }
  const natural = naturalGradientForPoster(previewPoster, ed.posterShape)

  const set = (v: Partial<TitleGradient>) => {
    if (landscape) {
      const patch: Partial<LandscapeBlurState> = v
      if (Object.keys(patch).length > 0) ed.setLandscapeBlur(patch)
      return
    }
    if (v.blurEnabled !== undefined) ed.setBlurEnabled(v.blurEnabled)
    if (v.gradientHeight !== undefined) ed.setGradientHeight(v.gradientHeight)
    if (v.blurIntensity !== undefined) ed.setBlurIntensity(v.blurIntensity)
    if (v.blurFade !== undefined) ed.setBlurFade(v.blurFade)
    if (v.blurDarkness !== undefined) ed.setBlurDarkness(v.blurDarkness)
    if (v.tintStrength !== undefined) ed.setTintStrength(v.tintStrength)
    if (v.topShade !== undefined) ed.setTopShade(v.topShade)
    if (v.topShadeHeight !== undefined) ed.setTopShadeHeight(v.topShadeHeight)
  }
  const recipe = (v: GradientPresetValues) => ({
    gradientHeight: v.gradientHeight,
    blurIntensity: v.blurIntensity,
    blurFade: v.blurFade,
    blurDarkness: v.blurDarkness,
    tintStrength: v.tintStrength,
  })
  const apply = (v: GradientPresetValues) => set({ blurEnabled: true, ...recipe(v) })
  // Reset restores the gradient recipe only: the blur master is a separate
  // user choice and must never be force-enabled by a reset (a blur left OFF
  // keeps its state, so the reset changes zero pixels there).
  const reset = () => set(recipe(natural))

  return { values, set, apply, reset, natural }
}
