import fs from "node:fs"
import { describe, expect, it } from "vitest"
import { BADGE_GEOMETRY_KEYS, BADGE_GEOMETRY_QUERY, resolveBadgeGeometry } from "@/lib/badge-geometry-params"
import { buildStremioPosterSearchParams, type StremioPosterParamsInput } from "@/lib/stremio-poster-params"

const base: StremioPosterParamsInput = { lang: "it" }
const valueOf = (key: string) => (key.endsWith("Scale") ? 77 : 33)

/** Places that still list the parameters by hand: a new one must reach all of them. */
const HAND_WRITTEN = [
  "src/lib/poster-url.ts",
  "src/lib/save-defaults.ts",
  "src/lib/useDefaults.ts",
  "src/lib/visual-presets.ts",
  "src/lib/default-visual-presets.ts",
  "src/lib/per-title-preset.ts",
  "src/lib/gradient-dirty.ts",
  "src/lib/poster-service.ts",
  "src/lib/poster-generation-input.ts",
  "src/lib/poster-save/use-save-config.ts",
  "src/lib/pictorium-context/url-patterns.ts",
  "src/lib/pictorium-context/use-live-title-defaults.ts",
  "src/lib/pictorium-context/open-poster-browser.ts",
  "src/lib/pictorium-context/apply-fresh-landscape-defaults.ts",
  "src/lib/contexts/poster-editor-types.ts",
  "src/components/edit-view/useMappingDirty.ts",
  "src/components/edit-view/useShapeSwitch.ts",
  // The per-title controls, one page of the title editor each: checked together.
  [
    "src/components/edit-view/BadgesTool.tsx",
    "src/components/edit-view/RatingQualityPages.tsx",
    "src/components/edit-view/NetworkColorsPages.tsx",
    "src/components/edit-view/TitleTool.tsx",
  ],
  "src/app/api/warmup/route.ts",
]

/**
 * Gaps that predate the registry. The extra tuning is applied when a title opens
 * but does not follow a default changed while that title stays open.
 */
const KNOWN_GAPS: Readonly<Record<string, readonly string[]>> = {
  "src/lib/pictorium-context/use-live-title-defaults.ts": ["extraBadgeScale", "extraBadgeOffsetX", "extraBadgeOffsetY"],
}

describe("badge geometry registry", () => {
  it("has one distinct query name per parameter", () => {
    expect(new Set(Object.values(BADGE_GEOMETRY_QUERY)).size).toBe(BADGE_GEOMETRY_KEYS.length)
  })

  it.each(BADGE_GEOMETRY_KEYS)("%s reaches the Stremio URL, explicit and compact", (key) => {
    const input = { ...base, [key]: valueOf(key) }
    expect(buildStremioPosterSearchParams(input).get(BADGE_GEOMETRY_QUERY[key])).toBe(String(valueOf(key)))
    // Compact URLs carry only a signature: it must move with the value.
    const compact = (i: StremioPosterParamsInput) => buildStremioPosterSearchParams({ ...i, compactTuning: true }).toString()
    expect(compact(input)).not.toBe(compact(base))
  })

  it.each(HAND_WRITTEN.map((files) => [String(files), [files].flat()] as const))("%s handles every parameter", (file, files) => {
    const text = files.map((f) => fs.readFileSync(f, "utf8")).join("\n")
    const missing = BADGE_GEOMETRY_KEYS.filter((key) => !new RegExp(`(?<![A-Za-z])(?:default|set|setDefault)?${key}\\b`, "i").test(text))
    expect(missing).toEqual(KNOWN_GAPS[file] ?? [])
  })

  it("resolves query, then each level, then the fallback", () => {
    const q = (s: string) => new URLSearchParams(s)
    expect(resolveBadgeGeometry("topBadgeScale", q("tscale=300"), [{ topBadgeScale: 50 }], 100)).toBe(200)
    // Unusable query value: never the next level.
    expect(resolveBadgeGeometry("topBadgeScale", q("tscale=0"), [{ topBadgeScale: 50 }], 100)).toBe(100)
    expect(resolveBadgeGeometry("qualityBadgeOffsetX", q("qox="), [{ qualityBadgeOffsetX: 5 }], -10, 0)).toBe(0)
    expect(resolveBadgeGeometry("qualityBadgeOffsetX", q(""), [null, {}], -10, 0)).toBe(-10)
    // Saved scales are bounded, non-finite ones skipped; saved offsets pass through.
    expect(resolveBadgeGeometry("topBadgeScale", q(""), [{ topBadgeScale: NaN }, { topBadgeScale: 5 }], 100)).toBe(10)
    expect(resolveBadgeGeometry("topBadgeOffsetX", q(""), [{ topBadgeOffsetX: null }, { topBadgeOffsetX: 5000 }], 0)).toBe(5000)
    expect(resolveBadgeGeometry("extraBadgeScale", q(""), [], null)).toBeNull()
  })
})
