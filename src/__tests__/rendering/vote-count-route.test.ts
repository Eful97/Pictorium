/** `votes=1` sulla poster route: il conteggio arriva al badge ★. */
import sharp from "sharp"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET } from "@/app/api/poster/[type]/[id]/route"
import { getById } from "@/lib/store"
import { getDetails, getDetailsWithExternalIds, getImages, getExternalIds } from "@/lib/tmdb"
import { getJWRankings } from "@/lib/justwatch"
import { fetchMDBList } from "@/lib/mdblist"
import { cacheClear } from "@/lib/cache"
import { __resetImageBytesForTest } from "@/lib/image-bytes-cache"
import { resolveStreamQuality } from "@/lib/stream-quality"
import { __resetTMDBSessionCache } from "@/lib/tmdb-session-cache"
import { fetchCustomRatings } from "@/lib/custom-rating"
import { fetchTitleFacts } from "@/lib/awards"
import { fetchAggregatedRating } from "@/lib/ratings"
import { renderGenreBadge } from "@/lib/svg-badge"

vi.mock("@/lib/custom-rating", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/custom-rating")>(),
  fetchCustomRatings: vi.fn(async () => []),
}))
vi.mock("@/lib/multi-rating-renderer", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/multi-rating-renderer")>(),
  renderMultiRatings: vi.fn(async () => null),
}))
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
  const mocked = vi.fn(() => ({ defaultLogoFitEnabled: true, badgeStyle: "shadow", rankingBadgeStyle: "default" }))
  return { ...mod, getServerDefaults: mocked, getServerDefaultsChecked: vi.fn(async () => mocked()) }
})
vi.mock("@/lib/poster-auto-fit", () => ({
  selectBestLogoFitPosterPath: vi.fn(async () => ({ posterPath: "/best-fit.jpg" })),
}))
vi.mock("@/lib/svg-badge", async () => {
  const tiny = await sharp({ create: { width: 8, height: 8, channels: 4, background: "#ffffff" } }).png().toBuffer()
  const png = () => ({ png: tiny, w: 8, h: 8 })
  // Fresh/Card compositors rasterize their own vectors: a tile matching the
  // SVG's own declared size keeps the layout math real (crops) without a
  // second renderer in the fixture.
  const renderSVG = async (svg: string, w: number) => {
    const declaredW = Number(/width="([\d.]+)"/.exec(svg)?.[1] ?? 0)
    const declaredH = Number(/height="([\d.]+)"/.exec(svg)?.[1] ?? 0)
    const width = Math.max(1, Math.round(w || declaredW))
    const height = Math.max(1, Math.round(declaredH && declaredW ? (declaredH * width) / declaredW : width))
    return sharp({ create: { width, height, channels: 4, background: "#ffffff" } }).png().toBuffer()
  }
  return {
    renderSVG,
    renderGenreBadge: vi.fn(async () => png()),
    renderRankingBadge: vi.fn(async () => png()),
    renderExtraBadge: vi.fn(async () => png()),
    renderQualityBadge: vi.fn(async () => png()),
    buildTextLogoBuffer: vi.fn(async () => tiny),
  }
})
vi.mock("@/lib/justwatch", () => ({
  getJWRankings: vi.fn(async () => []),
  getJWTitleQuality: vi.fn(async () => null),
  // Task D freshness readers: fail-closed null in route tests (legacy TTL path).
  jwRankingsRemainingMs: vi.fn(() => null),
  jwTitlesRemainingMs: vi.fn(() => null),
  jwAvailabilityRemainingMs: vi.fn(() => null),
  JW_DIGITAL_MONETIZATION_TYPES: ["FLATRATE", "FREE", "BUY", "RENT", "ADS"],
}))
vi.mock("@/lib/stream-quality", () => ({
  resolveStreamQuality: vi.fn(async () => null),
}))
vi.mock("@/lib/awards", () => ({
  fetchTitleFacts: vi.fn(async () => ({ awards: [], nominations: [], studios: [], director: null })),
  getAwardBadgeLabel: vi.fn(),
  getNominationBadgeLabel: vi.fn(),
  matchTMDBStudios: vi.fn(() => []),
  matchDirectorName: vi.fn((name: string | null) => name),
  directorBadgeLabel: vi.fn((name: string | null) => name),
}))
vi.mock("@/lib/mdblist", () => ({
  fetchMDBList: vi.fn(async () => []),
  // Task D freshness reader: fail-closed null in route tests (legacy TTL path).
  mdblistRemainingMs: vi.fn(() => null),
}))
vi.mock("@/lib/ratings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ratings")>()
  return { ...actual, fetchAggregatedRating: vi.fn(async () => null) }
})
vi.mock("@/lib/imdb-resolver", () => ({ resolveImdbToTmdb: vi.fn(async () => null) }))
vi.mock("@/lib/imdb-cache", () => ({ resolveWikidataId: vi.fn(async () => null) }))
vi.mock("@/lib/imdb-top250", () => ({ isImdbTop250: vi.fn(async () => false), isImdbTop100: vi.fn(async () => false) }))
vi.mock("@/lib/tmdb", () => ({
  getDetails: vi.fn(),
  getDetailsWithExternalIds: vi.fn(),
  getImages: vi.fn(),
  getExternalIds: vi.fn(async () => ({ imdb_id: null })),
  getKeywords: vi.fn(async () => []),
  resolveRequestApiKey: vi.fn((req: { nextUrl?: { searchParams: URLSearchParams } }) => req.nextUrl?.searchParams.get("api_key") || undefined),
  resolveUserApiKeys: vi.fn(async () => {
    const none = { key: undefined, source: "none" } as const
    return { tmdb: none, mdblist: none, tvdb: none }
  }),
}))

const mockedGetById = vi.mocked(getById)
const mockedGetJWRankings = vi.mocked(getJWRankings)
const mockedGetDetails = vi.mocked(getDetails)
const mockedGetDetailsWithExternalIds = vi.mocked(getDetailsWithExternalIds)
const mockedGetImages = vi.mocked(getImages)
const mockedGetExternalIds = vi.mocked(getExternalIds)

async function imageBuffer(color: string, width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: color } }).png().toBuffer()
}

function armUpstream() {
  mockedGetById.mockResolvedValue(null)
  const details = {
    id: 44, title: "Network Debug", genres: [{ id: 18, name: "Drama" }], vote_average: 7.1, vote_count: 10,
    original_language: "en", release_date: null, first_air_date: null,
    last_air_date: null, number_of_seasons: null, number_of_episodes: null,
    type: undefined, status: undefined,
    networks: [{ name: "Netflix", logo_path: "/netflix.png" }],
    production_companies: [],
  }
  mockedGetDetails.mockResolvedValue({ ...details } as never)
  mockedGetDetailsWithExternalIds.mockResolvedValue({ ...details, external_ids: { imdb_id: null } } as never)
  mockedGetImages.mockResolvedValue({
    id: 44,
    posters: [{ file_path: "/p.jpg", iso_639_1: null, width: 500, height: 750, vote_average: 0, vote_count: 0, aspect_ratio: 0.667 }],
    logos: [{ file_path: "/logo.png", iso_639_1: "en", width: 220, height: 80, vote_average: 0, vote_count: 0, aspect_ratio: 2.75 }],
    backdrops: [],
  })
  mockedGetExternalIds.mockResolvedValue({ imdb_id: null })
  mockedGetJWRankings.mockResolvedValue([])
  vi.mocked(fetchMDBList).mockResolvedValue([])
  vi.mocked(fetchAggregatedRating).mockResolvedValue(null)
  vi.mocked(resolveStreamQuality).mockResolvedValue(null as never)
  vi.mocked(fetchTitleFacts).mockResolvedValue({ awards: [], nominations: [], studios: [], director: null })
}

const debugBase = "http://localhost:3000/api/poster/movie/44?poster=%2Fp.jpg&logo=%2Flogo.png&preview=1&api_key=test"

async function getDebug(extra: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await GET(adminReq(`${debugBase}${extra}&debug=1`), {
    params: Promise.resolve({ type: "movie", id: "44" }),
  })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

async function getDebugGeo(extra: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await GET(adminReq(`${debugBase}${extra}&debug=1&netgeo=1`), {
    params: Promise.resolve({ type: "movie", id: "44" }),
  })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

describe("GET /api/poster votes=1", () => {
  beforeEach(async () => {
    cacheClear()
    __resetTMDBSessionCache()
    __resetImageBytesForTest()
    armUpstream()
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt0000044" })
    const posterBuf = await imageBuffer("#101010", 500, 750)
    const logoBuf = await imageBuffer("#ffffff", 220, 80)
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const body = String(input).includes("/logo.png") ? logoBuf : posterBuf
      return new Response(new Uint8Array(body), { status: 200, headers: { "content-type": "image/png", "content-length": String(body.length) } })
    })
  })

  const counts = async (extra: string) => {
    cacheClear()
    vi.mocked(renderGenreBadge).mockClear()
    vi.mocked(fetchAggregatedRating).mockResolvedValue({ sources: { imdb: 8.4 }, votes: { imdb: 1_240_000 }, average: 8.4, count: 1 })
    const res = await GET(adminReq(`${debugBase}${extra}`), { params: Promise.resolve({ type: "movie", id: "44" }) })
    expect(res.status).toBe(200)
    return vi.mocked(renderGenreBadge).mock.calls.map((c) => c[7]?.voteCount ?? null)
  }

  it("passes the voter count to the genre badge only when asked", async () => {
    expect(await counts("&genreName=Drama&voteAverage=8.4&ratingSources=imdb&votes=1")).toContain(1_240_000)
    expect((await counts("&genreName=Drama&voteAverage=8.4&ratingSources=imdb")).filter(Boolean)).toEqual([])
  })

  it("shows the live score over a frozen one when there is a single source", async () => {
    const frozen = "&genreName=Drama&voteAverage=7.0&ratingSources=imdb"
    const shown = async (extra: string) => {
      await counts(extra)
      return vi.mocked(renderGenreBadge).mock.calls.map((c) => c[1])
    }
    expect(await shown(`${frozen}&votes=1`)).toContain(8.4)
    expect(await shown(frozen)).toContain(7)
  })
})
const TEST_ADMIN_TOKEN = "route-tests-admin-token"
process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
const adminReq = (url: string, init?: { headers?: Record<string, string> }) =>
  new NextRequest(url, { ...init, headers: { ...(init?.headers ?? {}), "x-admin-token": TEST_ADMIN_TOKEN } })
