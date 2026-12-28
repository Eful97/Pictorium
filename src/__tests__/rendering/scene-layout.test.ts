import sharp from "sharp"
import { beforeAll, describe, expect, it } from "vitest"
import { renderSceneLayout as renderScenePixels, type SceneInput } from "@/lib/scene-layout"
import { PRE_STYLES } from "@/lib/pre-effects"
import { SEASONAL_THEMES } from "@/lib/seasonal-theme"
import { SCENE_LAYOUTS } from "@/lib/types"

// The seasonal scenes keep every promise of the selectable ones.
const SCENES = [...SCENE_LAYOUTS, ...SEASONAL_THEMES]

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

describe.each(SCENES)("scene layout %s", (layout) => {
  it.each([false, true])("fills the canvas, landscape=%s, and tells ranked from unranked", async (landscape) => {
    const size = landscape ? { artwork: wide, width: 768, height: 432, landscape } : {}
    const plain = await renderSceneLayout(input({ layout, ...size }))
    const ranked = await renderSceneLayout(input({ layout, ...size, rank: { value: 7, label: "Today", trend: "up" } }))
    const meta = await sharp(plain).metadata()
    expect([meta.width, meta.height, meta.hasAlpha]).toEqual(landscape ? [768, 432, false] : [500, 750, false])
    expect((await raw(plain)).equals(await raw(ranked))).toBe(false)
  })

  it.each(PRE_STYLES)("keeps the %s pre-digital label red over a grey scene", async (style) => {
    for (const landscape of [false, true]) {
      const size = landscape ? { artwork: wide, width: 768, height: 432, landscape } : {}
      const { data } = await renderScenePixels(input({ layout, ...size, tag: "Coming soon", pre: { style, gray: true } }))
      let red = 0
      let tinted = 0
      for (let i = 0; i < data.length; i += 3) {
        if (data[i] - Math.max(data[i + 1], data[i + 2]) > 60) red++
        else if (Math.max(data[i + 1], data[i + 2]) - data[i] > 8) tinted++
      }
      expect(red).toBeGreaterThan(40)
      expect(tinted).toBe(0)
    }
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

  it("Manifesto keeps its band dark under the white number, ranked or not", async () => {
    const corner = { left: 2, top: 2, width: 4, height: 4 }
    const mean = (b: Buffer) => b.reduce((a, v) => a + v, 0) / b.length
    expect(mean(await band({ rank: { value: 7, label: "Today" } }, corner))).toBeLessThan(40)
    expect(mean(await band({}, corner))).toBeLessThan(60)
  })

  it("Manifesto landscape keeps the score mark clear of the genre", async () => {
    // Between the mark and the capitals of the genre: only the flat band.
    const gap = { left: 20, top: Math.round((342 * 768) / 1168), width: 200, height: Math.round((18 * 768) / 1168) }
    const rows = [{ kind: "genre", text: "AZIONE", star: false }, { kind: "rating", text: "8.7", star: true }] as unknown as SceneInput["rows"]
    const px = await band({ artwork: wide, width: 768, height: 432, landscape: true, rows }, gap)
    for (let i = 3; i < px.length; i++) expect(px[i]).toBe(px[i % 3])
  })

  it.each(SCENES)("%s draws every selected quality mark, unknown ones as text", async (layout) => {
    const at = (formats: string[]) => renderSceneLayout(input({ layout, logos: { tier: "4K", formats, age: "14+" } }))
    const [few, more, unknown] = await Promise.all([at(["dv"]), at(["dv", "atmos", "imax"]), at(["dv", "nope"])])
    expect((await raw(few)).equals(await raw(more))).toBe(false)
    expect((await raw(few)).equals(await raw(unknown))).toBe(false)
  })

  it.each(SCENES)("%s draws up to five scores", async (layout) => {
    const at = (n: number) => renderSceneLayout(input({
      layout,
      rows: [{ kind: "genre", text: "DRAMA", star: false }, ...["imdb", "tomatoes", "letterboxd", "metacritic", "tmdb"].slice(0, n).map((source) => ({ kind: "separate", text: "8.1", star: false, source }))] as unknown as SceneInput["rows"],
    }))
    const [four, five] = await Promise.all([at(4), at(5)])
    expect((await raw(four)).equals(await raw(five))).toBe(false)
  })

  it("keeps the whole logo when a letter fills its top-left corner", async () => {
    // A red block from the very first pixel, then blue: the red is ink, not ground.
    const titleLogo = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="90"><rect width="100" height="90" fill="#f00"/><rect x="100" width="200" height="90" fill="#00f"/></svg>')).png().toBuffer()
    const { data, info } = await renderSceneLayout(input({ layout: "museo", titleLogo })).then((b) => sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true }))
    let red = 0
    for (let i = 60 * info.width * 3; i < 61 * info.width * 3; i += 3) if (data[i] > 200 && data[i + 1] < 40 && data[i + 2] < 40) red++
    expect(red).toBeGreaterThan(40)
  })

  it("darkens a white title logo on paper and leaves a coloured one alone", async () => {
    // Masthead of the front page: only the logo is painted there.
    const masthead = async (titleLogo: Buffer) => {
      const px = await sharp(await renderSceneLayout(input({ layout: "museo", titleLogo }))).extract({ left: 250, top: 60, width: 1, height: 1 }).raw().toBuffer()
      return [...px]
    }
    // Transparent margin, like the real ones: a flat bitmap has nothing to trim.
    const shape = (...fills: string[]) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="90">${fills.map((f, i) => `<rect x="${10 + i * 40}" y="${10 + i * 10}" width="${280 - i * 80}" height="${70 - i * 20}" fill="${f}"/>`).join("")}</svg>`)).png().toBuffer()
    expect(Math.max(...await masthead(await shape("#fff")))).toBeLessThan(40)
    // White enclosed by a colour stays white.
    expect(Math.min(...await masthead(await shape("#0a5c36", "#fff")))).toBeGreaterThan(200)
    const [r, g, b] = await masthead(await shape("#e01020"))
    expect(r).toBeGreaterThan(200)
    expect(Math.max(g, b)).toBeLessThan(60)
    // Light gold turns dark on bare paper, not inside a dark outline.
    expect(Math.max(...await masthead(await shape("#e6c15a")))).toBeLessThan(40)
    expect((await masthead(await shape("#241a10", "#e6c15a")))[0]).toBeGreaterThan(200)
    // A white plate that carries its own lettering stays white, though it touches the ground.
    const plate = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="90"><rect x="10" y="10" width="280" height="70" fill="#fff"/><rect x="30" y="20" width="100" height="50" fill="#000"/></svg>`)).png().toBuffer()
    expect(Math.min(...await masthead(plate))).toBeGreaterThan(200)
  })

  it("draws the torn sheet as light paper whatever the poster colour", async () => {
    for (const artwork of [portrait, await solid(500, 750, "#101010")]) {
      const px = await sharp(await renderSceneLayout(input({ layout: "strappo", artwork, titleLogo: null }))).extract({ left: 494, top: 744, width: 1, height: 1 }).raw().toBuffer()
      expect(Math.min(...px)).toBeGreaterThan(190)
    }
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

it("a genre too long for its line shrinks instead of recursing", async () => {
  const rows = [{ kind: "genre", text: "ACTION, ADVENTURE, SCIENCE FICTION AND FANTASY", star: false }, { kind: "year", text: "2019", star: false }, { kind: "rating", text: "8.0", star: true }] as unknown as SceneInput["rows"]
  for (const layout of SCENES) await expect(renderSceneLayout(input({ layout, rows }))).resolves.toBeInstanceOf(Buffer)
})

describe("scene layout touch boxes", () => {
  it("every layout reports where the title and the rank were drawn, inside the canvas", async () => {
    for (const layout of SCENE_LAYOUTS) {
      const titleLogo = await sharp({ create: { width: 300, height: 90, channels: 4, background: "#fc0" } }).png().toBuffer()
      const { parts, info } = await renderScenePixels(input({ layout, titleLogo, rank: { value: 7, label: "Today" } }))
      for (const box of [parts.logo, parts.rank]) {
        expect(box, layout).toBeDefined()
        expect(box!.left + box!.w / 2, layout).toBeLessThan(info.width)
        expect(box!.top + box!.h / 2, layout).toBeLessThan(info.height)
      }
    }
  })
})

it("Manifesto light: ivory under a rank, a pale poster tint without", async () => {
  const corner = async (rank: SceneInput["rank"]) => [...await sharp(await renderSceneLayout(input({ layout: "manifesto-light", rank }))).extract({ left: 2, top: 2, width: 1, height: 1 }).raw().toBuffer()]
  const [ivory, tint] = [await corner({ value: 7, label: "Today" }), await corner(null)]
  expect(Math.min(...ivory, ...tint)).toBeGreaterThan(200)
  expect(ivory[0]).toBeGreaterThan(ivory[2])
  expect(tint[2]).toBeGreaterThan(tint[0])
})
