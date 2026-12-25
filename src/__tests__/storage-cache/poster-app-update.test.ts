// App update at the route boundary: the previous build's poster (another
// RENDER_VERSION, found on disk) is served as stale and refreshed, never shown
// as the current look and never frozen into the JPEG variant.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import sharp from "sharp"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET } from "@/app/api/poster/[type]/[id]/route"
import { getById } from "@/lib/store"
import { getDetails, getDetailsWithExternalIds, getImages } from "@/lib/tmdb"
import { cacheClear } from "@/lib/cache"
import { __resetTMDBSessionCache } from "@/lib/tmdb-session-cache"
import { __resetImageBytesForTest } from "@/lib/image-bytes-cache"
import { __setPosterDiskCacheDirForTest } from "@/lib/poster-disk-cache"
import * as runtimeCache from "@/lib/poster-runtime-cache"

const build = vi.hoisted(() => {
  // Read at module load: anonymous previews stay real previews here.
  process.env.PICTORIUM_PREVIEW_AUTH = "0"
  return { version: "aaaaaaaaaa" }
})
vi.mock("@/lib/render-version", () => ({
  get RENDER_VERSION() { return build.version },
  get POSTER_URL_VERSION() { return build.version },
}))
vi.mock("@/lib/custom-rating", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/custom-rating")>()),
  fetchCustomRatings: vi.fn(async () => []),
}))
vi.mock("@/lib/multi-rating-renderer", () => ({ renderMultiRatings: vi.fn(async () => null) }))
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn(() => ({ ok: true, retAfter: 0 })),
  rateLimitKey: vi.fn(() => "test"),
  rateLimitResponse: vi.fn(() => new Response("rate limited", { status: 429 })),
}))
vi.mock("@/lib/store", () => ({
  getAll: vi.fn(async () => []),
  getById: vi.fn(),
  upsert: vi.fn(),
  getImdbAlias: vi.fn(async () => null),
}))
vi.mock("@/lib/server-defaults", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/server-defaults")>()
  const mocked = vi.fn(() => ({ defaultLogoFitEnabled: false, badgeStyle: "shadow", rankingBadgeStyle: "default" }))
  return { ...mod, getServerDefaults: mocked, getServerDefaultsChecked: vi.fn(async () => mocked()) }
})
vi.mock("@/lib/poster-auto-fit", () => ({
  selectBestLogoFitPosterPath: vi.fn(async () => ({ posterPath: "/best-fit.jpg" })),
}))
vi.mock("@/lib/svg-badge", () => ({
  renderGenreBadge: vi.fn(async () => null),
  renderRankingBadge: vi.fn(async () => null),
  renderExtraBadge: vi.fn(async () => null),
  renderQualityBadge: vi.fn(async () => null),
  // Automatic title wordmark (title without any TMDB logo): the route
  // rasterizes the derived title here. A valid 1x1 PNG keeps the real
  // composite path satisfied — these tests assert base/headers/TTL, never the
  // wordmark pixels (the badge renderers above are stubbed too).
  buildTextLogoBuffer: vi.fn(async () => Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQI12P4TwAw0F4BAOFkf4EHRdBsAAAAAElFTkSuQmCC", "base64")),
}))
vi.mock("@/lib/justwatch", () => ({
  getJWRankings: vi.fn(async () => []),
  getJWTitleQuality: vi.fn(async () => null),
  jwRankingsRemainingMs: vi.fn(() => null),
  jwTitlesRemainingMs: vi.fn(() => null),
  jwAvailabilityRemainingMs: vi.fn(() => null),
  JW_DIGITAL_MONETIZATION_TYPES: ["FLATRATE", "FREE", "BUY", "RENT", "ADS"],
  isJustwatchBreakerOpen: vi.fn(() => false),
}))
vi.mock("@/lib/stream-quality", () => ({ resolveStreamQuality: vi.fn(async () => null) }))
vi.mock("@/lib/awards", () => ({
  fetchTitleFacts: vi.fn(async () => ({ awards: [], nominations: [], studios: [], director: null })),
  getAwardBadgeLabel: vi.fn(),
  getNominationBadgeLabel: vi.fn(),
  matchTMDBStudios: vi.fn(() => []),
  matchDirectorName: vi.fn((n: string | null) => n),
  directorBadgeLabel: vi.fn((n: string | null) => n),
  isBreakerOpen: vi.fn(() => false),
}))
vi.mock("@/lib/mdblist", () => ({
  fetchMDBList: vi.fn(async () => []),
  mdblistRemainingMs: vi.fn(() => null),
}))
vi.mock("@/lib/ratings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ratings")>()
  return { ...actual, fetchAggregatedRating: vi.fn(async () => null) }
})
vi.mock("@/lib/tmdb", () => ({
  getDetails: vi.fn(),
  getDetailsWithExternalIds: vi.fn(),
  getImages: vi.fn(),
  getExternalIds: vi.fn(async () => ({ imdb_id: null })),
  getKeywords: vi.fn(async () => []),
  getReleaseDates: vi.fn(async () => []),
  getContentRatings: vi.fn(async () => []),
  getTMDBStats: vi.fn(() => ({ totalCalls: 0, cacheHits: 0, networkCalls: 0, cacheHitRate: "0%", lastCallTime: null })),
  resolveUserApiKeys: vi.fn(async () => ({
    tmdb: { key: undefined, source: "none" },
    mdblist: { key: undefined, source: "none" },
    tvdb: { key: undefined, source: "none" },
  })),
}))


const params = { params: Promise.resolve({ type: "movie", id: "424242" }) }
const get = (extra = "") =>
  GET(new NextRequest(`http://localhost:3000/api/poster/movie/424242?api_key=k${extra}`), params)

describe("poster served across an app update", () => {
  let dir: string
  let refresh: ReturnType<typeof vi.spyOn>
  let color = "#101010"

  beforeEach(() => {
    cacheClear()
    __resetTMDBSessionCache()
    __resetImageBytesForTest()
    build.version = "aaaaaaaaaa"
    color = "#101010"
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "pic-upd-"))
    __setPosterDiskCacheDirForTest(dir)
    refresh = vi.spyOn(runtimeCache, "schedulePosterRefresh").mockImplementation(() => {})
    vi.mocked(getById).mockResolvedValue(null)
    const details = { id: 424242, title: "Update", genres: [], vote_average: 5, vote_count: 10 }
    vi.mocked(getDetails).mockResolvedValue(details as never)
    vi.mocked(getDetailsWithExternalIds).mockResolvedValue({ ...details, external_ids: { imdb_id: "tt424242" } } as never)
    vi.mocked(getImages).mockResolvedValue({ posters: [{ file_path: "/u.jpg", iso_639_1: null }], backdrops: [], logos: [] } as never)
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      const img = await sharp({ create: { width: 500, height: 750, channels: 4, background: color } }).png().toBuffer()
      return new Response(new Uint8Array(img), { headers: { "content-type": "image/png" } })
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    __setPosterDiskCacheDirForTest(null)
    // A late background disk write can land mid-delete: retry on ENOTEMPTY.
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  })

  it.each([["image/webp", ""], ["image/jpeg", "&fmt=jpeg"]])("%s: old look once as stale, new look after the refresh", async (type, fmt) => {
    const before = await get(fmt)
    expect(before.status).toBe(200)
    await vi.waitFor(() => expect(fs.readdirSync(dir).some((n) => n.endsWith(".bin"))).toBe(true))

    // The update: new RENDER_VERSION, and a render that draws different pixels.
    build.version = "bbbbbbbbbb"
    color = "#e0e0e0"
    __resetImageBytesForTest()

    const during = await get(fmt)
    expect(during.headers.get("etag")).toBe(before.headers.get("etag"))
    expect(during.headers.get("cache-control")).toContain("no-cache")
    expect(refresh).toHaveBeenCalledTimes(1)

    // What the background refresh requests: the same URL plus the marker.
    expect((await get(`${fmt}&__poster_refresh=1`)).status).toBe(200)

    const after = await get(fmt)
    expect(after.headers.get("content-type")).toBe(type)
    expect(after.headers.get("etag")).not.toBe(before.headers.get("etag"))
    expect(after.headers.get("cache-control")).not.toContain("no-cache")
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("the background refresh carries every provider key, so it renders the same cache key", () => {
    refresh.mockRestore()
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null))
    runtimeCache.schedulePosterRefresh(new NextRequest("http://localhost:3000/api/poster/movie/7", {
      headers: { "x-api-key": "t", "x-mdblist-key": "m", "x-simkl-key": "s" },
    }))
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({ "x-api-key": "t", "x-mdblist-key": "m", "x-simkl-key": "s" })
  })

  it("never serves the old look to an editor preview", async () => {
    await get()
    await vi.waitFor(() => expect(fs.readdirSync(dir).some((n) => n.endsWith(".bin"))).toBe(true))
    build.version = "bbbbbbbbbb"
    const preview = await get("&preview=1")
    expect(preview.status).toBe(200)
    expect(refresh).not.toHaveBeenCalled()
  })
})
