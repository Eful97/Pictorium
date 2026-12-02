import fs from "node:fs"
import path from "node:path"
import sharp from "sharp"
import { describe, expect, it } from "vitest"
import { renderQualityBadgeGroup } from "@/lib/poster-service"
import { CINEMA_FORMAT_ASSETS, CINEMA_HEIGHT_FACTOR, CINEMA_TIER_ASSETS, artworkAssetSet } from "@/lib/quality-badge-styles"

describe("cinema quality style (PNG sticker set on the artwork path)", () => {
  const assets = [...Object.values(CINEMA_TIER_ASSETS), ...Object.values(CINEMA_FORMAT_ASSETS)]

  it("declares the real aspect of every PNG asset", async () => {
    for (const asset of assets) {
      const file = path.join(process.cwd(), "public", asset.path)
      expect(fs.existsSync(file), asset.path).toBe(true)
      const meta = await sharp(file).metadata()
      expect(meta.hasAlpha, asset.path).toBe(true)
      expect(Math.abs((meta.width ?? 0) / (meta.height ?? 1) - asset.aspect), asset.path).toBeLessThan(0.005)
    }
  })

  it("maps only the image styles to an asset set", () => {
    expect(artworkAssetSet("cinema")).toMatchObject({ tier: CINEMA_TIER_ASSETS, format: CINEMA_FORMAT_ASSETS, heightFactor: CINEMA_HEIGHT_FACTOR })
    expect(artworkAssetSet("artwork")?.tier["4K"].path).toBe("quality-badges/artwork/4k.png")
    expect(artworkAssetSet("nova")).toBeNull()
    expect(artworkAssetSet(null)).toBeNull()
  })

  it("paints the tier and marks with its own stickers, differing from artwork", async () => {
    const cinema = await renderQualityBadgeGroup("4K", "cinema", ["hdr10plus", "imax"], 380, false)
    const art = await renderQualityBadgeGroup("4K", "artwork", ["hdr10plus", "imax"], 380, false)
    expect(cinema!.items.map((i) => i.id)).toEqual(["quality:tier", "quality:format:hdr10plus", "quality:format:imax"])
    expect(Buffer.compare(cinema!.png, art!.png)).not.toBe(0)
  })

  it("keeps DV and Atmos as two separate marks (no combo lockup)", async () => {
    const ids = (await renderQualityBadgeGroup("FHD", "cinema", ["dv", "atmos"], 380, false))!.items.map((i) => i.id)
    expect(ids).toContain("quality:format:dv")
    expect(ids).toContain("quality:format:atmos")
    expect(ids).not.toContain("quality:combo")
  })

  it("renders every tier without throwing", async () => {
    for (const tier of ["4K", "FHD", "HD", "SD"]) {
      const out = await renderQualityBadgeGroup(tier, "cinema", [], 380, true)
      expect(out!.png.length, tier).toBeGreaterThan(0)
    }
  })
})
