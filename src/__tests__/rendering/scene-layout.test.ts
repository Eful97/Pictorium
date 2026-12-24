import sharp from "sharp"
import { beforeAll, describe, expect, it } from "vitest"
import { renderSceneLayout as renderScenePixels, type SceneInput } from "@/lib/scene-layout"
import { SCENE_LAYOUTS } from "@/lib/types"

const solid = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } }).png().toBuffer()

const renderSceneLayout = async (scene: SceneInput) => {
  const { data, info } = await renderScenePixels(scene)
  return sharp(data, { raw: info }).png().toBuffer()
}

let portrait: Buffer
let wide: Buffer
let logo: Buffer
beforeAll(async () => {
  [portrait, wide, logo] = await Promise.all([solid(500, 750, "#1f6fb5"), solid(768, 432, "#1f6fb5"), solid(300, 90, "#ffffff")])
})

const input = (over: Partial<SceneInput>): SceneInput => ({
  layout: "player", artwork: portrait, width: 500, height: 750, landscape: false,
  titleLogo: logo, network: { png: logo }, rank: null, tag: null,
  rows: [
    { kind: "genre", text: "DRAMA", star: false },
    { kind: "separate", text: "3.2", star: false, source: "letterboxd" },
    { kind: "year", text: "2019", star: false },
  ] as unknown as SceneInput["rows"],
  scoreShare: 0.64, logos: { tier: "4K", formats: ["dv"], age: null },
  ...over,
})
const raw = (png: Buffer) => sharp(png).raw().toBuffer()

describe.each(SCENE_LAYOUTS)("scene layout %s", (layout) => {
  it.each([false, true])("fills the canvas, landscape=%s, and tells ranked from unranked", async (landscape) => {
    const size = landscape ? { artwork: wide, width: 768, height: 432, landscape } : {}
    const plain = await renderSceneLayout(input({ layout, ...size }))
    const ranked = await renderSceneLayout(input({ layout, ...size, rank: { value: 7, label: "Today", trend: "up" } }))
    const meta = await sharp(plain).metadata()
    expect([meta.width, meta.height, meta.hasAlpha]).toEqual(landscape ? [768, 432, false] : [500, 750, false])
    expect((await raw(plain)).equals(await raw(ranked))).toBe(false)
  })

  it("survives missing data and hostile text", async () => {
    const bare = input({ layout, titleLogo: null, network: null, rows: [], scoreShare: null, logos: undefined })
    await expect(renderSceneLayout(bare)).resolves.toBeInstanceOf(Buffer)
    await expect(renderSceneLayout({ ...bare, tag: `<b>&"'` })).resolves.toBeInstanceOf(Buffer)
  })
})

describe("scene details", () => {
  const band = async (over: Partial<SceneInput>, box: { left: number; top: number; width: number; height: number }) =>
    sharp(await renderSceneLayout(input({ layout: "manifesto", ...over }))).extract(box).raw().toBuffer()

  it("Manifesto puts a rank on a dark band and a score on a light one", async () => {
    const corner = { left: 2, top: 2, width: 4, height: 4 }
    const mean = (b: Buffer) => b.reduce((a, v) => a + v, 0) / b.length
    expect(mean(await band({ rank: { value: 7, label: "Today" } }, corner))).toBeLessThan(40)
    expect(mean(await band({}, corner))).toBeGreaterThan(120)
  })

  it("Manifesto landscape keeps the score mark clear of the genre", async () => {
    // Between the mark and the capitals of the genre: only the flat band.
    const gap = { left: 20, top: Math.round((342 * 768) / 1168), width: 200, height: Math.round((18 * 768) / 1168) }
    const rows = [{ kind: "genre", text: "AZIONE", star: false }, { kind: "rating", text: "8.7", star: true }] as unknown as SceneInput["rows"]
    const px = await band({ artwork: wide, width: 768, height: 432, landscape: true, rows }, gap)
    for (let i = 3; i < px.length; i++) expect(px[i]).toBe(px[i % 3])
  })

  it.each(SCENE_LAYOUTS)("%s draws every selected quality mark, unknown ones as text", async (layout) => {
    const at = (formats: string[]) => renderSceneLayout(input({ layout, logos: { tier: "4K", formats, age: "14+" } }))
    const [few, more, unknown] = await Promise.all([at(["dv"]), at(["dv", "atmos", "imax"]), at(["dv", "nope"])])
    expect((await raw(few)).equals(await raw(more))).toBe(false)
    expect((await raw(few)).equals(await raw(unknown))).toBe(false)
  })

  it.each(SCENE_LAYOUTS)("%s draws up to five scores", async (layout) => {
    const at = (n: number) => renderSceneLayout(input({
      layout,
      rows: [{ kind: "genre", text: "DRAMA", star: false }, ...["imdb", "tomatoes", "letterboxd", "metacritic", "tmdb"].slice(0, n).map((source) => ({ kind: "separate", text: "8.1", star: false, source }))] as unknown as SceneInput["rows"],
    }))
    const [four, five] = await Promise.all([at(4), at(5)])
    expect((await raw(four)).equals(await raw(five))).toBe(false)
  })

  it("rejects instead of crashing when the artwork cannot be decoded", async () => {
    for (const layout of SCENE_LAYOUTS) await expect(renderSceneLayout(input({ layout, artwork: Buffer.from("nope"), accent: "#336699" }))).rejects.toThrow()
  })

  it("reuses the trimmed title logo by source without changing the poster", async () => {
    const scene = input({ layout: "museo", titleLogoSrc: "/scene-logo-reuse.png" })
    const [first, second, plain] = [await renderSceneLayout(scene), await renderSceneLayout({ ...scene, titleLogo: Buffer.from("never decoded") }), await renderSceneLayout(input({ layout: "museo" }))]
    expect((await raw(first)).equals(await raw(plain))).toBe(true)
    expect((await raw(second)).equals(await raw(plain))).toBe(true)
  })
})
