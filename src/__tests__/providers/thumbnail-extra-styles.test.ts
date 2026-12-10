// @vitest-environment node
/**
 * Thumbnail vote styles taken from the poster genre badge (`bstyle`):
 * shadow/colored/tinta/sfumato.
 * `bar`, `credits` and `notch-*` are NOT thumbnail styles. Default stays `pill`.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import sharp from "sharp"
import { BADGE_STYLES, THUMBNAIL_BADGE_STYLES, THUMBNAIL_NEUTRAL_EXTRA_STYLES, THUMBNAIL_NOTCH_STYLES } from "@/lib/badge-styles"
import { DEFAULT_THUMBNAIL_BADGE_STYLE, parseThumbnailBadgeStyle, renderEpisodeThumbnail } from "@/lib/thumbnail-renderer"
import { THUMBNAIL_BADGE_STYLES as CLIENT_STYLES, sanitizeThumbnailBadgeStyle } from "@/components/settings/thumbnail-preview"
import { configTokenSchema } from "@/lib/config-token"

const STILL = "/extra-style-still.jpg"
let darkStill: Buffer
let lightStill: Buffer
let tealStill: Buffer

beforeAll(async () => {
  const solid = (r: number, g: number, b: number) =>
    sharp({ create: { width: 320, height: 180, channels: 3, background: { r, g, b } } }).png().toBuffer()
  darkStill = await solid(20, 24, 32)
  lightStill = await solid(242, 242, 242)
  tealStill = await solid(20, 140, 150)
})

afterEach(() => vi.restoreAllMocks())

function mockStill(buffer: Buffer) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url)
    if (url.includes("image.tmdb.org")) {
      return new Response(new Uint8Array(buffer), { status: 200, headers: { "content-type": "image/png" } })
    }
    return Response.json({})
  })
}

const render = (badgeStyle: string) =>
  renderEpisodeThumbnail({
    still: STILL,
    width: 320,
    badgeMode: "vote",
    badgeStyle: badgeStyle as never,
    voteSource: "imdb",
    voteAverage: 8.4,
    customRatings: [],
    blur: false,
  })

describe("thumbnail extra vote styles", () => {
  it("shares ONE list across renderer, client and token", () => {
    expect(THUMBNAIL_NEUTRAL_EXTRA_STYLES).not.toContain("bar")
    expect(THUMBNAIL_BADGE_STYLES.filter((s) => s.startsWith("notch"))).toEqual([...THUMBNAIL_NOTCH_STYLES])
    for (const s of THUMBNAIL_NEUTRAL_EXTRA_STYLES) expect(BADGE_STYLES).toContain(s)
    expect([...CLIENT_STYLES]).toEqual([...THUMBNAIL_BADGE_STYLES])
    for (const s of THUMBNAIL_BADGE_STYLES) {
      expect(parseThumbnailBadgeStyle(s)).toBe(s)
      expect(sanitizeThumbnailBadgeStyle(s)).toBe(s)
    }
    expect(parseThumbnailBadgeStyle("bar")).toBeNull()
    expect(parseThumbnailBadgeStyle("credits")).toBeNull()
    for (const s of ["minimal", "ink", "split", "editoriale"]) expect(parseThumbnailBadgeStyle(s)).toBeNull()
    expect(parseThumbnailBadgeStyle("notch-crema")).toBe("notch-crema")
    expect(parseThumbnailBadgeStyle("notch-oro")).toBeNull()
    expect(sanitizeThumbnailBadgeStyle("bar")).toBe("pill")
    expect(DEFAULT_THUMBNAIL_BADGE_STYLE).toBe("pill")
    expect(configTokenSchema.shape.thumbnailBadgeStyle.safeParse("tinta").success).toBe(true)
    expect(configTokenSchema.shape.thumbnailBadgeStyle.safeParse("bar").success).toBe(false)
  })

  it.each([...THUMBNAIL_NEUTRAL_EXTRA_STYLES])("%s renders a vote badge inside the safe margins", async (style) => {
    mockStill(darkStill)
    const result = await render(style)
    expect(result.rendered.vote).toBe(true)
    expect(result.geometry.w).toBeGreaterThan(0)
    expect(result.geometry.left).toBeGreaterThanOrEqual(0)
    expect(result.geometry.left + result.geometry.w).toBeLessThanOrEqual(320)
    expect(result.geometry.top + result.geometry.h).toBeLessThanOrEqual(180)
    const pill = await render("pill")
    expect(result.png.equals(pill.png)).toBe(false)
  })

  it.each([...THUMBNAIL_NOTCH_STYLES])("%s snaps to the nearest bottom/left/right edge", async (style) => {
    mockStill(darkStill)
    const at = (anchor: "tl" | "tr" | "bl" | "br", offsetX = 0, offsetY = 0) =>
      renderEpisodeThumbnail({
        still: STILL, width: 320, badgeMode: "vote", badgeStyle: style, anchor, offsetX, offsetY,
        voteSource: "imdb", voteAverage: 8.4, customRatings: [], blur: false,
      })
    const bl = (await at("bl")).geometry
    const br = (await at("br")).geometry
    const tl = (await at("tl")).geometry
    const tr = (await at("tr")).geometry
    // bottom corners: flush to the bottom edge, left / right half
    expect(bl.top + bl.h).toBe(180)
    expect(br.top + br.h).toBe(180)
    expect(bl.left).toBeLessThan(160)
    expect(br.left).toBeGreaterThan(160)
    // top corners: side edges (left / right), flush, near the top
    expect(tl.left).toBe(0)
    expect(tr.left + tr.w).toBe(320)
    expect(tl.top).toBeLessThan(60)
    // manual offsets move it along / between edges
    const dragged = (await at("bl", 400, 0)).geometry
    expect(dragged.left + dragged.w).toBe(320) // dragged to the right → right edge
    const down = (await at("tl", 0, 90)).geometry
    expect(down.left).toBe(0)
    expect(down.top).toBeGreaterThan(tl.top)
  })

  it("the violet frame moves the notch: centre picks the edge, frame size scales it", async () => {
    mockStill(darkStill)
    const run = (stackFrame: { x: number; y: number; w: number; h: number } | null) =>
      renderEpisodeThumbnail({
        still: STILL, width: 320, badgeMode: "vote", badgeStyle: "notch-crema", anchor: "tr", stackFrame,
        voteSource: "imdb", voteAverage: 8.4, customRatings: [], blur: false,
      })
    const free = await run(null)
    // frame in the bottom-left area → bottom edge, left half
    const bl = await run({ x: 100, y: 780, w: 300, h: 200 })
    expect(bl.stackFramed).toBe(true)
    expect(bl.geometry.top + bl.geometry.h).toBe(180)
    expect(bl.geometry.left + bl.geometry.w / 2).toBeLessThan(160)
    // frame hugging the left side, mid height → left edge, slid down
    const left = await run({ x: 0, y: 400, w: 300, h: 200 })
    expect(left.geometry.left).toBe(0)
    expect(left.geometry.top).toBeGreaterThan(free.geometry.top)
    // bigger frame → bigger plate than the small one
    const big = await run({ x: 0, y: 400, w: 600, h: 400 })
    expect(big.geometry.w).toBeGreaterThan(left.geometry.w)
  })

  it("a frame the size of the plate, dragged onto an edge, does not shrink it", async () => {
    mockStill(darkStill)
    const run = (stackFrame: { x: number; y: number; w: number; h: number } | null, anchor: "tl" | "bl" = "tl") =>
      renderEpisodeThumbnail({
        still: STILL, width: 320, badgeMode: "vote", badgeStyle: "notch-vetro", anchor, stackFrame,
        voteSource: "imdb", voteAverage: 8.4, customRatings: [], blur: false,
      })
    const free = (await run(null)).geometry
    const fw = (free.w / 320) * 1000
    const fh = (free.h / 180) * 1000
    // hugging each edge: left, right, bottom (frame partly in the unsafe band)
    for (const f of [
      { x: 0, y: 300, w: fw, h: fh },
      { x: 1000 - fw, y: 300, w: fw, h: fh },
      { x: 400, y: 1000 - fh, w: fw, h: fh },
    ]) {
      const g = (await run(f)).geometry
      expect(Math.abs(g.w - free.w)).toBeLessThanOrEqual(2)
      expect(Math.abs(g.h - free.h)).toBeLessThanOrEqual(2)
    }
  })

  it("colored takes its accent from the still (teal still ≠ dark still)", async () => {
    mockStill(tealStill)
    const teal = await render("colored")
    mockStill(darkStill)
    const dark = await render("colored")
    const rgbAt = async (buf: Buffer) => {
      const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true })
      const x = 260, y = 18
      const i = (y * info.width + x) * info.channels
      return [data[i]!, data[i + 1]!, data[i + 2]!]
    }
    expect(await rgbAt(teal.png)).not.toEqual(await rgbAt(dark.png))
  })

  it("re-renders the light variant on a light still (shadow)", async () => {
    mockStill(lightStill)
    const onLight = await render("shadow")
    mockStill(darkStill)
    const onDark = await render("shadow")
    // Same geometry: the polarity re-render never moves the badge.
    expect(onLight.geometry).toEqual(onDark.geometry)
    expect(onLight.png.equals(onDark.png)).toBe(false)
  })

  it("keeps the historical pill render untouched by the new pipeline", async () => {
    mockStill(darkStill)
    const a = await render("pill")
    const b = await render("pill")
    expect(a.png.equals(b.png)).toBe(true)
  })
})
