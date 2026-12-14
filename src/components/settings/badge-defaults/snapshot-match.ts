import { normalizePresetExtraTuning, portraitPresetPatch, resolveEffectiveLandscape, type VisualPresetValues } from "@/lib/visual-presets"

/** Shape projection of a recipe, extra-tuning normalized (same on both
 *  sides of the highlight compare). */
export function highlightProjection(values: VisualPresetValues, isLandscape: boolean): Record<string, unknown> {
  const normalized = normalizePresetExtraTuning(values)
  return (isLandscape ? resolveEffectiveLandscape(normalized) : portraitPresetPatch(normalized)) as unknown as Record<string, unknown>
}
function snapshotFieldEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a) === JSON.stringify(b)
  return false
}
export function snapshotGlobalsMatch(cur: VisualPresetValues, preset: VisualPresetValues): boolean {
  // Logo alignment is Auto-only (no selector): never part of the match —
  // the staged session always carries null and legacy presets may not.
  return (
    snapshotFieldEqual(cur.defaultRatingSources, preset.defaultRatingSources) &&
    cur.defaultPortraitFitEnabled === preset.defaultPortraitFitEnabled &&
    cur.defaultLandscapeFitEnabled === preset.defaultLandscapeFitEnabled
  )
}
