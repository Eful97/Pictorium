// @vitest-environment node
/**
 * Cornici delle miniature: `stackFrame` (pila voto/custom) e `fillerFrame` (chip corner).
 * Senza cornice: byte-identico. Cornice virtuale = box riportato: identico. Il filler
 * incorniciato spinge la pila auto; la chiave di cache distingue le cornici.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import sharp from "sharp"
import { frameFromReportedBox, moveFrame } from "@/lib/badge-frame"
import { renderEpisodeThumbnail, thumbnailCacheKey, thumbnailHeight } from "@/lib/thumbnail-renderer"

let still: Buffer
beforeAll(async () => {
  still = await sharp({ create: { width: 320, height: 180, channels: 3, background: { r: 120, g: 120, b: 120 } } }).png().toBuffer()
})
beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url)
    return url.includes("image.tmdb.org")
      ? new Response(new Uint8Array(still), { status: 200, headers: { "content-type": "image/png" } })
      : Response.json({})
  })
})
afterEach(() => vi.restoreAllMocks())

type In = Parameters<typeof renderEpisodeThumbnail>[0]
const run = (o: Partial<In> = {}, width: In["width"] = 320) =>
  renderEpisodeThumbnail({ still: "/s.jpg", width, badgeMode: "vote", voteAverage: 8.2, customRatings: [], blur: false, ...o })

describe("thumbnail stack frame", () => {
  it.each([160, 1280] as const)("no frame is byte-identical at width %i", async (w) => {
    const a = await run({}, w)
    const b = await run({ stackFrame: null, fillerFrame: null }, w)
    expect(b.png.equals(a.png)).toBe(true)
  })

  it("zero-move virtual frame renders byte-identical", async () => {
    const base = await run()
    const v = frameFromReportedBox(base.geometry, base.w, base.h, 0)
    const framed = await run({ stackFrame: v })
    expect(framed.png.equals(base.png)).toBe(true)
  })

  it("scales the stack up into a bigger frame and centres it", async () => {
    const base = await run()
    const framed = await run({ stackFrame: { x: 300, y: 300, w: 400, h: 400 } })
    expect(framed.geometry.w).toBeGreaterThan(base.geometry.w)
    const cx = framed.geometry.left + framed.geometry.w / 2
    expect(Math.abs(cx - framed.w / 2)).toBeLessThanOrEqual(3)
  })

  it("keeps the stack inside the canvas with an edge frame", async () => {
    const r = await run({ stackFrame: { x: 0, y: 0, w: 60, h: 60 } })
    expect(r.geometry.left).toBeGreaterThanOrEqual(0)
    expect(r.geometry.top).toBeGreaterThanOrEqual(0)
    expect(r.geometry.left + r.geometry.w).toBeLessThanOrEqual(r.w)
    expect(r.geometry.top + r.geometry.h).toBeLessThanOrEqual(r.h)
  })

  it("a frame hugging a side edge puts the stack flush with it", async () => {
    const left = await run({ stackFrame: { x: 0, y: 0, w: 200, h: 200 } })
    expect(left.geometry.left).toBeLessThanOrEqual(1)
    const right = await run({ stackFrame: { x: 800, y: 0, w: 200, h: 200 } })
    expect(right.w - (right.geometry.left + right.geometry.w)).toBeLessThanOrEqual(1)
  })

  it("frame changes the cache key; no frame keeps it identical", () => {
    const base = { seriesId: 1, seasonNumber: 1, episodeNumber: 1, still: "/s.jpg", width: 320 as const, badges: "both" as const, languages: "en", blur: false }
    const k0 = thumbnailCacheKey(base)
    expect(thumbnailCacheKey({ ...base, stackFrame: null })).toBe(k0)
    const k1 = thumbnailCacheKey({ ...base, stackFrame: { x: 1, y: 2, w: 3, h: 4 } })
    expect(k1).not.toBe(k0)
    expect(thumbnailCacheKey({ ...base, stackFrame: { x: 1, y: 2, w: 3, h: 5 } })).not.toBe(k1)
    // il filler frame conta solo con un chip corner disegnato
    expect(thumbnailCacheKey({ ...base, fillerFrame: { x: 1, y: 2, w: 3, h: 4 } })).toBe(k0)
    const f0 = thumbnailCacheKey({ ...base, filler: "manga" })
    expect(thumbnailCacheKey({ ...base, filler: "manga", fillerFrame: { x: 1, y: 2, w: 3, h: 4 } })).not.toBe(f0)
    expect(thumbnailCacheKey({ ...base, filler: "manga", fillerStyle: "strip", fillerFrame: { x: 1, y: 2, w: 3, h: 4 } })).toBe(thumbnailCacheKey({ ...base, filler: "manga", fillerStyle: "strip" }))
  })
})

describe("thumbnail filler frame", () => {
  it("reports the chip body and moves it into the frame", async () => {
    const base = await run({ filler: "manga", anchor: "br" })
    expect(base.fillerGeometry).toBeTruthy()
    const framed = await run({ filler: "manga", anchor: "br", fillerFrame: { x: 500, y: 500, w: 300, h: 150 } })
    expect(framed.fillerGeometry!.left).toBeGreaterThan(base.fillerGeometry!.left + 50)
    expect(framed.fillerGeometry!.top).toBeGreaterThan(base.fillerGeometry!.top + 30)
  })

  it("an auto top-left stack moves below a framed chip that overlaps it", async () => {
    const plain = await run({ filler: "manga", anchor: "tl" })
    // chip framed on the right side: no overlap with a tl stack, so the stack stays at the margin
    const away = await run({ filler: "manga", anchor: "tl", fillerFrame: { x: 650, y: 700, w: 300, h: 150 } })
    expect(away.geometry.top).toBeLessThanOrEqual(plain.geometry.top)
    // chip framed right on the tl stack: the stack drops below it
    const hit = await run({ filler: "manga", anchor: "tl", fillerFrame: { x: 40, y: 40, w: 300, h: 150 } })
    const chip = hit.fillerGeometry!
    expect(hit.geometry.top).toBeGreaterThanOrEqual(chip.top + chip.h)
  })

  it("strip style ignores the filler frame", async () => {
    const a = await run({ filler: "manga", fillerStyle: "strip" })
    const b = await run({ filler: "manga", fillerStyle: "strip", fillerFrame: { x: 500, y: 500, w: 300, h: 150 } })
    expect(b.png.equals(a.png)).toBe(true)
  })

  it("unused import guard", () => {
    expect(typeof moveFrame).toBe("function")
    expect(thumbnailHeight(320)).toBeGreaterThan(0)
  })
})

describe("thumbnail frame URL emission", () => {
  it("builder emits vfr/ffr only when set (ffr only with a real classification)", async () => {
    const { buildEpisodeThumbnailUrl } = await import("@/lib/episode-stills")
    const base = { seriesId: 1, season: 1, episode: 1, still: "/abc.jpg" }
    const none = buildEpisodeThumbnailUrl(base)!
    expect(none).not.toMatch(/vfr|ffr/)
    expect(buildEpisodeThumbnailUrl({ ...base, stackFrame: "0" })).toBe(none)
    const v = buildEpisodeThumbnailUrl({ ...base, stackFrame: "300, 300,400,400" })!
    expect(new URL(v, "http://x").searchParams.get("vfr")).toBe("300,300,400,400")
    expect(buildEpisodeThumbnailUrl({ ...base, fillerFrame: "10,10,200,100" })).toBe(none)
    const f = buildEpisodeThumbnailUrl({ ...base, filler: "manga", fillerFrame: "10,10,200,100" })!
    expect(new URL(f, "http://x").searchParams.get("ffr")).toBe("10,10,200,100")
  })

  it("geometry report exposes the chip as extra and the framed flags", async () => {
    const { thumbnailBadgeGeometryReport } = await import("@/lib/thumbnail-renderer")
    const r = await run({ filler: "manga", stackFrame: { x: 300, y: 300, w: 400, h: 400 } })
    const rep = thumbnailBadgeGeometryReport(r).badges
    expect(rep.kind).toBe("extra")
    expect(rep.families.extra).toBeTruthy()
    expect(rep.framed.genre).toBe(true)
    expect(rep.framed.extra).toBe(false)
    const plain = thumbnailBadgeGeometryReport(await run()).badges
    expect(plain.kind).toBeNull()
    expect(plain.families.extra).toBeUndefined()
  })
})
