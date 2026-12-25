// @vitest-environment node
/**
 * Whole-thumbnail layouts (`tlayout`): fixed compositions in the top-left.
 * `standard` must stay byte-identical; the others ignore every placement option
 * and never paint where Nuvio and Stremio put their own texts and checks.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import sharp from "sharp"
import { NextRequest } from "next/server"
import { GET } from "@/app/api/thumbnail/tv/[id]/season/[season]/episode/[episode]/route"
import { THUMBNAIL_LAYOUTS, parseThumbnailLayout } from "@/lib/badge-styles"
import { THUMBNAIL_FILLER_STATUSES, renderEpisodeThumbnail, thumbnailBadgeGeometryReport, thumbnailCacheKey } from "@/lib/thumbnail-renderer"

/** Longest filler label of any dictionary. */
const LONGEST_LABEL = "Canon de mangá"
const FIXED = THUMBNAIL_LAYOUTS.filter((l) => l !== "standard")
let still: Buffer
beforeAll(async () => {
  still = await sharp({ create: { width: 320, height: 180, channels: 3, background: { r: 120, g: 120, b: 120 } } }).png().toBuffer()
})
beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    String(input instanceof Request ? input.url : input).includes("image.tmdb.org")
      ? new Response(new Uint8Array(still), { status: 200, headers: { "content-type": "image/png" } })
      : Response.json({ id: 9001, episode_number: 2, season_number: 1, name: "Episode", vote_average: 8.2, vote_count: 10, genres: [] }))
})
afterEach(() => vi.restoreAllMocks())

type In = Parameters<typeof renderEpisodeThumbnail>[0]
const run = (o: Partial<In> = {}, width: In["width"] = 320) =>
  renderEpisodeThumbnail({ still: "/s.jpg", width, badgeMode: "both", voteAverage: 8.2, customRatings: [], blur: false, ...o })

/** Changed pixels of `png` against the bare still, as fractions of the canvas. */
async function paintedBox(png: Buffer, threshold = 0) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  let left = 1, right = 0, bottom = 0
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const i = (y * info.width + x) * info.channels
    if (Math.max(...[0, 1, 2].map((c) => Math.abs(data[i + c]! - 120))) <= threshold) continue
    left = Math.min(left, x / info.width)
    right = Math.max(right, x / info.width)
    bottom = Math.max(bottom, y / info.height)
  }
  return { left, right, bottom }
}

describe("thumbnail layouts", () => {
  it("standard is byte-identical to no layout and keeps the historical key", async () => {
    const [a, b] = await Promise.all([run(), run({ layout: "standard" })])
    expect(b.png.equals(a.png)).toBe(true)
    expect(a.locked).toBeUndefined()
    const key = { seriesId: 1, seasonNumber: 1, episodeNumber: 1, still: "/s.jpg", width: 320 as const, badges: "both" as const, languages: "en", blur: false }
    expect(thumbnailCacheKey({ ...key, layout: "standard" })).toBe(thumbnailCacheKey(key))
    expect(new Set(THUMBNAIL_LAYOUTS.map((layout) => thumbnailCacheKey({ ...key, layout }))).size).toBe(THUMBNAIL_LAYOUTS.length)
  })

  it("parses ids case-insensitively and fails closed", () => {
    expect(parseThumbnailLayout(" FILO ")).toBe("filo")
    for (const bad of [null, undefined, "", "nope", 3]) expect(parseThumbnailLayout(bad)).toBeNull()
  })

  it.each(FIXED)("%s ignores style, placement, frames and title-level ratings", async (layout) => {
    const a = await run({ layout })
    const b = await run({
      layout, badgeStyle: "score", anchor: "bl", offsetX: 30, offsetY: -20, badgeScale: 180,
      stackFrame: { x: 300, y: 300, w: 400, h: 400 }, customRatings: [{ id: "mal", name: "MAL", value: 7 }] as unknown as In["customRatings"],
    })
    expect(b.png.equals(a.png)).toBe(true)
    expect(a.rendered).toEqual({ vote: true, custom: false })
    expect(thumbnailBadgeGeometryReport(a).badges.locked).toBe(true)
  })

  it.each(FIXED)("%s stays in the upper half and clear of the watched check", async (layout) => {
    for (const secondVote of [null, { source: "tmdb" as const, value: 10 }]) for (const fillerLabel of ["Filler", LONGEST_LABEL]) {
      const { png } = await run({ layout, voteAverage: 10, secondVote, filler: "filler", fillerLabel }, 640)
      // Threshold 60 skips the soft top shade, which spans the whole width.
      const strong = await paintedBox(png, 60)
      expect(strong.bottom).toBeLessThan(0.52)
      const check = await sharp(png).extract({ left: 545, top: 60, width: 95, height: 300 }).png().toBuffer()
      expect((await paintedBox(check, 60)).right).toBe(0)
    }
  })

  it.each(FIXED)("%s shows the second vote, the label and the Series Graph mark", async (layout) => {
    const png = async (o: Partial<In>) => (await run({ layout, ...o })).png
    const [one, two, label, graph] = await Promise.all([
      png({}), png({ secondVote: { source: "tmdb", value: 7.1 } }), png({ filler: "manga", fillerLabel: "Manga" }), png({ voteSource: "seriesgraph" }),
    ])
    for (const other of [two, label, graph]) expect(other.equals(one)).toBe(false)
  })

  it.each(FIXED)("%s without a vote leaves the still alone, or shows only the label", async (layout) => {
    const bare = await run({ layout, voteAverage: 0 })
    expect(bare.rendered).toEqual({ vote: false, custom: false })
    expect(await paintedBox(bare.png)).toMatchObject({ right: 0, bottom: 0 })
    for (const filler of THUMBNAIL_FILLER_STATUSES) {
      const r = await run({ layout, voteAverage: 0, filler, fillerLabel: "  " })
      expect(r.rendered).toEqual({ vote: false, custom: false, filler: true })
      expect((await paintedBox(r.png)).right).toBeGreaterThan(0)
    }
  })

  it.each([160, 1280] as const)("fills the canvas at width %i", async (width) => {
    for (const layout of FIXED) {
      const meta = await sharp((await run({ layout }, width)).png).metadata()
      expect([meta.width, meta.height]).toEqual([width, (width * 9) / 16])
    }
  })

  it("tacche paints the bars in the green, yellow or red of the score", async () => {
    const bar = async (voteAverage: number) => {
      const { data } = await sharp((await run({ layout: "tacche", voteAverage }, 640)).png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      const seen = new Set<string>()
      for (let i = 0; i < data.length; i += 4) seen.add([data[i], data[i + 1], data[i + 2]].map((n) => n.toString(16).padStart(2, "0")).join(""))
      return ["22c55e", "eab308", "ef4444"].filter((c) => seen.has(c))
    }
    expect([await bar(7.5), await bar(7.4), await bar(5.9)]).toEqual([["22c55e"], ["eab308"], ["ef4444"]])
  })

  it("badges=custom has no episode vote: the standard look stays", async () => {
    const customRatings = [{ id: "mal", name: "MAL", value: 7 }] as unknown as In["customRatings"]
    const [a, b] = await Promise.all([run({ badgeMode: "custom", customRatings }), run({ badgeMode: "custom", customRatings, layout: "voto" })])
    expect(b.png.equals(a.png)).toBe(true)
  })
})

describe("thumbnail route tlayout", () => {
  const call = (q: string) =>
    GET(new NextRequest(`http://localhost:3000/api/thumbnail/tv/77/season/1/episode/2?api_key=k&still=/s.jpg&source=tmdb&fmt=png${q}`), {
      params: Promise.resolve({ id: "77", season: "1", episode: "2" }),
    })

  it("renders a layout, reuses one image whatever the placement, rejects unknown ids", async () => {
    const [plain, filo] = [await call(""), await call("&tlayout=filo")]
    expect([plain.status, filo.status]).toEqual([200, 200])
    expect(filo.headers.get("etag")).not.toBe(plain.headers.get("etag"))
    expect((await call("&tlayout=filo&bstyle=score&anchor=bl&ox=20")).headers.get("etag")).toBe(filo.headers.get("etag"))
    expect((await call("&tlayout=nope")).status).toBe(400)
  })
})
