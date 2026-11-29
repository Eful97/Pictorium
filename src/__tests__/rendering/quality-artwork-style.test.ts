import fs from "node:fs"
import path from "node:path"
import sharp from "sharp"
import { describe, expect, it } from "vitest"
import { renderQualityBadgeGroup } from "@/lib/poster-service"
import { ARTWORK_FORMAT_ASSETS, ARTWORK_TIER_ASSETS, artworkFormatAsset, artworkTierAsset } from "@/lib/quality-badge-styles"

describe("artwork quality style", () => {
  const assets = [...Object.values(ARTWORK_TIER_ASSETS), ...Object.values(ARTWORK_FORMAT_ASSETS)]

  it("declares the real aspect of every PNG asset", async () => {
    for (const asset of assets) {
      const file = path.join(process.cwd(), "public", asset.path)
      expect(fs.existsSync(file), asset.path).toBe(true)
      const meta = await sharp(file).metadata()
      expect(meta.hasAlpha, asset.path).toBe(true)
      expect(Math.abs((meta.width ?? 0) / (meta.height ?? 1) - asset.aspect), asset.path).toBeLessThan(0.005)
    }
  })

  it("resolves tier strings and built-in formats, never pack ids", () => {
    expect(artworkTierAsset("1080p")).toBe(ARTWORK_TIER_ASSETS.FHD)
    expect(artworkTierAsset("bogus")).toBeNull()
    expect(artworkFormatAsset("dv")).toBe(ARTWORK_FORMAT_ASSETS.dv)
    expect(artworkFormatAsset("remux")).toBeNull()
  })

  it("paints the tier and every mark as artwork, differing from standard", async () => {
    const art = await renderQualityBadgeGroup("4K", "artwork", ["hdr10plus", "imax"], 380, false)
    const std = await renderQualityBadgeGroup("4K", "standard", ["hdr10plus", "imax"], 380, false)
    expect(art).not.toBeNull()
    expect(art!.items.map((i) => i.id)).toEqual(["quality:tier", "quality:format:hdr10plus", "quality:format:imax"])
    expect(Buffer.compare(art!.png, std!.png)).not.toBe(0)
  })

  it("keeps DV and Atmos as two separate marks (no combo lockup)", async () => {
    const art = await renderQualityBadgeGroup("FHD", "artwork", ["dv", "atmos"], 380, false)
    const ids = art!.items.map((i) => i.id)
    expect(ids).toContain("quality:format:dv")
    expect(ids).toContain("quality:format:atmos")
    expect(ids).not.toContain("quality:combo")
  })

  it("renders every tier without throwing", async () => {
    for (const tier of ["4K", "FHD", "HD", "SD"]) {
      const art = await renderQualityBadgeGroup(tier, "artwork", [], 380, true)
      expect(art, tier).not.toBeNull()
      expect(art!.png.length).toBeGreaterThan(0)
    }
  })
})
