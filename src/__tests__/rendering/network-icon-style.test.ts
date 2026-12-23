import { describe, expect, it } from "vitest"
import sharp from "sharp"
import { drawNetworkIcon, logoStats, networkIconColors } from "@/lib/network-icon"
import { NETWORK_MARK_FILES } from "@/lib/network-files"
import { renderNetworkIcon, renderNetworkRawBadge } from "@/lib/network-svgs"
import { buildStremioPosterSearchParams } from "@/lib/stremio-poster-params"
import { hardenPosterSearchParams } from "@/lib/poster-params-hardening"

const flat = (color: string, w = 80, h = 40) =>
  sharp({ create: { width: w, height: h, channels: 4, background: color } }).png().toBuffer()

async function centerPixel(png: Buffer, x: number, y: number) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)]
}

describe("network icon", () => {
  it("draws every bundled mark as a square of the same size", async () => {
    for (const networkKey of Object.keys(NETWORK_MARK_FILES)) {
      const icon = await renderNetworkIcon({ networkKey }, 500)
      expect(icon, networkKey).not.toBeNull()
      // 60 px di riquadro + margine ombra (4+1 per lato) + scarto verticale 3.
      expect([icon!.w, icon!.h], networkKey).toEqual([70, 73])
    }
  }, 60_000)

  it("scales with the poster width", async () => {
    const icon = await renderNetworkIcon({ networkKey: "hbo" }, 1000)
    expect(icon!.w).toBe(120 + 2 * 9)
  })

  it("returns null for an unknown mark, so the classic logo stays", async () => {
    expect(await renderNetworkIcon({ networkKey: "nope" }, 500)).toBeNull()
  })

  it("uses the logo's own color, or near-black when it has none", async () => {
    const red = logoStats(await sharp(await flat("#d01020")).raw().toBuffer())
    expect(networkIconColors("x", "bundled", red).tile).toEqual([208, 16, 32])
    const white = logoStats(await sharp(await flat("#ffffff")).raw().toBuffer())
    expect(white.dominant).toBeNull()
    expect(networkIconColors("x", "bundled", white).tile).toEqual([20, 20, 24])
  })

  it("keeps white ink readable by darkening the tile, and flips to dark ink on bright ones", () => {
    const stats = (dominant: [number, number, number]) => ({ dominant, fill: 0.4, luminance: 0.3, white: 0, black: 0 })
    const orange = networkIconColors("x", "bundled", stats([244, 117, 33]))
    expect(orange.ink).toEqual([255, 255, 255])
    expect(orange.tile[0]).toBeLessThan(244)
    expect(networkIconColors("x", "bundled", stats([255, 225, 10])).ink).toEqual([18, 18, 22])
  })

  it("keeps a TMDB logo's colors when white sits inside them", () => {
    const stats = { dominant: [250, 110, 20] as const, fill: 0.5, luminance: 0.4, white: 0.15, black: 0 }
    expect(networkIconColors("zdf", "tmdb", stats)).toEqual({ tile: [20, 20, 24], ink: null })
    expect(networkIconColors("toei", "tmdb", { ...stats, black: 0.2 })).toEqual({ tile: [245, 245, 247], ink: null })
    expect(networkIconColors("gaumont", "tmdb", { ...stats, white: 0 }).ink).toEqual([255, 255, 255])
  })

  it("never flattens a TMDB logo that has its own background", async () => {
    const icon = await drawNetworkIcon(await flat("#0a50c8"), "unknown_tv", "tmdb", 500)
    expect(await centerPixel(icon.png, 35, 35)).toEqual([10, 80, 200, 255])
  })

  it("fills the tile with a curated icon and rounds its corners", async () => {
    const icon = await drawNetworkIcon(await flat("#0a50c8", 512, 512), "x", "curated", 500)
    expect(await centerPixel(icon.png, 8, 35)).toEqual([10, 80, 200, 255])
    // Angolo del riquadro: resta solo l'ombra.
    expect((await centerPixel(icon.png, 5, 5))[3]).toBeLessThan(200)
  })

  it("draws dark colored marks in white when they stand without a tile", async () => {
    for (const name of ["Disney+", "Paramount+", "NOW", "Studio Ghibli", "Mediaset Infinity"]) {
      const { data } = await sharp((await renderNetworkRawBadge(name, 500))!.png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      let colored = 0
      for (let i = 0; i < data.length; i += 4) {
        // Ombra e bordi antialias sono grigi: conta solo i pixel con una tinta.
        if (data[i + 3] > 200 && Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 20) colored++
      }
      expect(colored, name).toBe(0)
    }
  })

  it("travels to Stremio only when it is not the default, and garbage is dropped", () => {
    const base = { type: "movie", id: "tt1" } as unknown as Parameters<typeof buildStremioPosterSearchParams>[0]
    expect(buildStremioPosterSearchParams({ ...base, networkLogoStyle: "icon" }).get("netStyle")).toBe("icon")
    expect(buildStremioPosterSearchParams({ ...base, networkLogoStyle: "logo" }).has("netStyle")).toBe(false)
    const harden = (netStyle: string) => hardenPosterSearchParams(new URLSearchParams({ netStyle }), { presets: true, preview: false } as Parameters<typeof hardenPosterSearchParams>[1])
    expect(harden("ICON").toString()).toContain("netStyle=icon")
    expect(harden("junk").toString()).not.toContain("netStyle")
  })
})
