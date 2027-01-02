import { describe, expect, it } from "vitest"
import { projectPreset } from "@/lib/preset-apply-projection"
import { READY_PRESET_ENTRIES } from "@/lib/ready-visual-presets"
import { captureVisualPreset } from "@/lib/visual-presets"

const KEYS = ["extraBadgeScale", "extraBadgeOffsetX", "extraBadgeOffsetY", "badgeItemTransforms", "logoAlign"] as const
const flatKey = (k: string) => `default${k[0].toUpperCase()}${k.slice(1)}`
const moved = { extraBadgeScale: 150, extraBadgeOffsetX: 77, extraBadgeOffsetY: 77, badgeItemTransforms: "moved", logoAlign: "center" } as const

const flats = Object.fromEntries(KEYS.map((k) => [flatKey(k), moved[k]]))
const ed = { ...flats, landscape: { ...moved } }
const live = { ...captureVisualPreset(READY_PRESET_ENTRIES[0].desired(true)), ...ed }

describe("built-in presets never keep the user's moves", () => {
  it.each(READY_PRESET_ENTRIES)("$id", (entry) => {
    for (const shape of ["portrait", "landscape"] as const) {
      const desired = entry.desired(shape === "portrait")
      const out = projectPreset(ed, live as never, desired, shape, true, true, entry.layout) as unknown as Record<string, unknown>
      const land = out.landscape as Record<string, unknown>
      for (const k of KEYS) {
        const value = shape === "portrait" ? out[flatKey(k)] : land[k]
        expect(value, `${shape} ${k}`).not.toBe(moved[k])
      }
      // The shape that is not being edited stays as it was.
      for (const k of KEYS) {
        if (shape === "portrait") expect(land[k], `landscape ${k}`).toBe(moved[k])
        else expect(out[flatKey(k)], `portrait ${k}`).toBe(moved[k])
      }
    }
  })
})
