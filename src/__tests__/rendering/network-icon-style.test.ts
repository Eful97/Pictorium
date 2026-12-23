import { describe, expect, it } from "vitest"
import sharp from "sharp"
import { drawNetworkIcon, lightenDarkInk, logoStats, networkIconColors } from "@/lib/network-icon"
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

  it("uses the curated icon of a mark that only has a TMDB logo", async () => {
    // The logo path is never fetched: the file named after the network wins.
    for (const networkKey of ["raiplay", "youtube", "tv8"]) {
      const icon = await renderNetworkIcon({ networkKey, logoPath: "/not-fetched.png" }, 500)
      expect(icon, networkKey).not.toBeNull()
      expect([icon!.w, icon!.h], networkKey).toEqual([70, 73])
    }
  })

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
    const stats = (dominant: [number, number, number]) => ({ dominant, fill: 0.4, luminance: 0.3, white: 0, dark: 0, otherHues: 0 })
    const orange = networkIconColors("x", "bundled", stats([244, 117, 33]))
    expect(orange.ink).toEqual([255, 255, 255])
    expect(orange.tile[0]).toBeLessThan(244)
    expect(networkIconColors("x", "bundled", stats([255, 225, 10])).ink).toEqual([18, 18, 22])
  })

  it("keeps a TMDB logo's colors when white sits inside them", () => {
    const stats = { dominant: [250, 110, 20] as const, fill: 0.5, luminance: 0.4, white: 0.15, dark: 0, otherHues: 0 }
    expect(networkIconColors("zdf", "tmdb", stats)).toEqual({ tile: [20, 20, 24], ink: null })
    expect(networkIconColors("toei", "tmdb", { ...stats, dark: 0.2 })).toEqual({ tile: [245, 245, 247], ink: null })
    expect(networkIconColors("gaumont", "tmdb", { ...stats, white: 0 }).ink).toEqual([255, 255, 255])
  })

  it("keeps a multicolor TMDB logo in its own colors", () => {
    const stats = { dominant: [0, 160, 230] as const, fill: 0.4, luminance: 0.3, white: 0, dark: 0, otherHues: 0.4 }
    expect(networkIconColors("umk", "tmdb", stats)).toEqual({ tile: [20, 20, 24], ink: null })
  })

  it("whitens only the dark parts of a TMDB logo", async () => {
    /** 120×60 transparent logo with flat boxes `[color, x, y, w, h]`. */
    const logo = async (...boxes: [string, number, number, number, number][]) => lightenDarkInk(await sharp(await flat("#00000000", 120, 60))
      .composite(await Promise.all(boxes.map(async ([color, left, top, w, h]) => ({ input: await flat(color, w, h), left, top })))).png().toBuffer())
    const white = [255, 255, 255, 255]
    // Black wordmark next to a red symbol.
    const youtube = await logo(["#ff0033", 5, 10, 40, 40], ["#111111", 60, 10, 50, 40])
    expect(await centerPixel(youtube, 80, 30)).toEqual(white)
    expect(await centerPixel(youtube, 20, 30)).toEqual([255, 0, 51, 255])
    // Navy vanishes on a dark poster; a shade of a readable main color stays.
    expect(await centerPixel(await logo(["#0a1a5a", 5, 10, 80, 40]), 20, 30)).toEqual(white)
    expect(await centerPixel(await logo(["#1070e0", 5, 10, 60, 40], ["#0a3a80", 80, 10, 20, 40]), 90, 30)).toEqual([10, 58, 128, 255])
    // Navy disc holding a white mark stays, its separate navy wordmark turns white.
    const pbs = await logo(["#0a1a5a", 5, 5, 50, 50], ["#ffffff", 12, 12, 36, 36], ["#0a1a5a", 70, 15, 40, 30])
    expect(await centerPixel(pbs, 8, 30)).toEqual([10, 26, 90, 255])
    expect(await centerPixel(pbs, 90, 30)).toEqual(white)
    // A full background is never repainted.
    expect(await centerPixel(await logo(["#111111", 0, 0, 120, 60]), 60, 30)).toEqual([17, 17, 17, 255])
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
