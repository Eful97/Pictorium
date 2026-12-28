import { describe, expect, it } from "vitest"
import { renderQualityBadgeGroup } from "@/lib/poster-service"

const ids = async (style: "gerarchia" | "filetto") =>
  (await renderQualityBadgeGroup("4K", style, ["dv", "atmos", "hdr10plus"], 380, false, "inter", "16"))!.items

describe("gerarchia / filetto quality styles", () => {
  it("gerarchia: tier, then age beside the formats, then one Dolby lockup", async () => {
    const items = await ids("gerarchia")
    expect(items.map((i) => i.id)).toEqual(["quality:tier", "quality:age", "quality:combo:dv-atmos", "quality:format:hdr10plus"])
    const [tier, age, combo, hdr] = items
    expect(age.top).toBe(hdr.top)
    expect(age.top).toBeGreaterThan(tier.top)
    expect(combo.top).toBeGreaterThan(age.top)
  })

  it("filetto: one column with separate Dolby lines, aligned on the rule side", async () => {
    const items = await ids("filetto")
    expect(items.map((i) => i.id)).toEqual(["quality:tier", "quality:age", "quality:format:dv", "quality:format:atmos", "quality:format:hdr10plus"])
    expect(new Set(items.map((i) => i.left + i.w)).size).toBe(1)
  })

  it("ignores the row layout", async () => {
    for (const style of ["gerarchia", "filetto"] as const) {
      const stacked = await renderQualityBadgeGroup("4K", style, ["hdr10plus"], 380, false, "inter", "16")
      const row = await renderQualityBadgeGroup("4K", style, ["hdr10plus"], 380, false, "inter", "16", null, null, "row")
      expect(Buffer.compare(stacked!.png, row!.png)).toBe(0)
    }
  })
})
