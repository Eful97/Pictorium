import sharp from "sharp"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET } from "@/app/api/poster/[type]/[id]/route"
import { getAll, getById, getImdbAlias } from "@/lib/store"
import { resolveImdbToTmdb } from "@/lib/imdb-resolver"
import { selectBestLogoFitPosterPath } from "@/lib/poster-auto-fit"
import { getServerDefaults } from "@/lib/server-defaults"
import { getDetails, getDetailsWithExternalIds, getImages, getExternalIds, getKeywords } from "@/lib/tmdb"
import { getJWRankings } from "@/lib/justwatch"
import { fetchMDBList } from "@/lib/mdblist"
import { cacheClear } from "@/lib/cache"
import { __resetImageBytesForTest } from "@/lib/image-bytes-cache"
import { resolveStreamQuality } from "@/lib/stream-quality"
import { __resetTMDBSessionCache, setTMDBSessionCache } from "@/lib/tmdb-session-cache"
import type { Mapping } from "@/lib/types"
import { fetchCustomRatings } from "@/lib/custom-rating"
import { fetchTitleFacts } from "@/lib/awards"
import { renderMultiRatings } from "@/lib/multi-rating-renderer"
import { fetchAggregatedRating } from "@/lib/ratings"
import { RENDER_VERSION } from "@/lib/render-version"
import { __resetChartGenerationForTest } from "@/lib/chart-generation"
import { posterHeaders } from "@/lib/poster-runtime-cache"
import { buildTextLogoBuffer } from "@/lib/svg-badge"
import * as hardening from "@/lib/poster-params-hardening"
import * as sessionCache from "@/lib/tmdb-session-cache"

vi.mock("@/lib/custom-rating", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/custom-rating")>(),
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
  const mocked = vi.fn(() => ({ defaultLogoFitEnabled: true, badgeStyle: "shadow", rankingBadgeStyle: "default" }))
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
  // composite path satisfied — these tests assert base/headers/TTL, never
  // the wordmark pixels (the badge renderers above are stubbed too).
  buildTextLogoBuffer: vi.fn(async () => Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQI12P4TwAw0F4BAOFkf4EHRdBsAAAAAElFTkSuQmCC", "base64")),
}))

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
  return {
    ...actual,
    fetchAggregatedRating: vi.fn(async () => null),
  }
})

vi.mock("@/lib/tmdb", () => ({
  getDetails: vi.fn(),
  // F5a: il path non-mappato chiama SOLO la combined. Di default delega ai
  // due mock storici così i test esistenti (che armano getDetails/getExternalIds)
  // restano verdi senza rewrite; il wiring è pinnato dal test F6/F5a sotto.
  getDetailsWithExternalIds: vi.fn(
    async (
      mediaType: "movie" | "tv",
      tmdbId: number,
      language?: string,
      apiKey?: string,
      signal?: AbortSignal,
      timeoutMs?: number,
    ) => {
      const det = await mockedGetDetails(mediaType, tmdbId, language, apiKey, signal, timeoutMs)
      const ext = await mockedGetExternalIds(mediaType, tmdbId, apiKey, signal, timeoutMs)
      return { ...det, external_ids: ext }
    },
  ),
  getImages: vi.fn(),
  getExternalIds: vi.fn(async () => ({ imdb_id: null })),
  getKeywords: vi.fn(async () => []),
  resolveRequestApiKey: vi.fn((req: { nextUrl?: { searchParams: URLSearchParams } }) => req.nextUrl?.searchParams.get("api_key") || undefined),
  // La route risolve le chiavi via resolveUserApiKeys: mock fedele alla
  // semantica (query api_key), così i test che armano ?api_key= restano validi.
  resolveUserApiKeys: vi.fn(async (req: { headers: { get: (n: string) => string | null }; nextUrl?: { searchParams: URLSearchParams } }) => {
    const q = req.nextUrl?.searchParams.get("api_key") || undefined
    const none = { key: undefined, source: "none" } as const
    return {
      tmdb: q ? { key: q, source: "query" } : none,
      mdblist: none,
      tvdb: none,
    }
  }),
}))

vi.mock("@/lib/imdb-resolver", () => ({
  resolveImdbToTmdb: vi.fn(async () => null),
}))

const mockedGetById = vi.mocked(getById)
const mockedGetJWRankings = vi.mocked(getJWRankings)
const mockedSelectBestLogoFitPosterPath = vi.mocked(selectBestLogoFitPosterPath)
const mockedGetDetails = vi.mocked(getDetails)
const mockedGetDetailsWithExternalIds = vi.mocked(getDetailsWithExternalIds)
const mockedGetImages = vi.mocked(getImages)
const mockedGetExternalIds = vi.mocked(getExternalIds)
const mockedFetchMDBList = vi.mocked(fetchMDBList)

async function imageBuffer(color: string, width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 4, background: color },
  }).png().toBuffer()
}

describe("GET /api/poster/[type]/[id] with saved mappings", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    // Fixed chart cycles: published snapshots and leases are module state and
    // must not leak across tests (a genuine-empty publish in one test would
    // otherwise make the next test's pin current and skip its mocked fetch).
    __resetChartGenerationForTest()
    // Byte-LRU is module-level and survives cacheClear: reset it so logo
    // fetches hit the network and requestedUrls stays observable.
    __resetImageBytesForTest()
    vi.mocked(fetchCustomRatings).mockReset().mockResolvedValue([])
    vi.mocked(fetchAggregatedRating).mockReset().mockResolvedValue(null)
    vi.mocked(renderMultiRatings).mockClear()
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENABLED", "false")
  })

  afterEach(() => {
    cacheClear()
    __resetTMDBSessionCache()
  })

  it("uses the saved poster path instead of overriding it with automatic best fit", async () => {
    const savedPoster = await imageBuffer("#101010", 500, 750)
    const logo = await imageBuffer("#ffffff", 220, 80)
    const requestedUrls: string[] = []

    mockedGetById.mockResolvedValue({
      tmdbId: 42,
      mediaType: "movie",
      title: "Saved Poster",
      posterPath: "/saved-choice.jpg",
      logoPath: "/logo.png",
      originalPosterPath: null,
      language: "it",
      cleanPosters: ["/saved-choice.jpg", "/best-fit.jpg"],
      showBadges: false,
      rankingBadges: false,
      updatedAt: "2026-07-16T10:15:30.000Z",
    })

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      const body = url.includes("/logo.png") ? logo : savedPoster
      return new Response(new Uint8Array(body), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })

    const req = adminReq("http://localhost:3000/api/poster/movie/42?rv=81&mv=1784218530000")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })

    expect(res.status).toBe(200)
    expect(mockedSelectBestLogoFitPosterPath).not.toHaveBeenCalled()
    expect(requestedUrls.some((url) => url.includes("/saved-choice.jpg"))).toBe(true)
    expect(requestedUrls.some((url) => url.includes("/best-fit.jpg"))).toBe(false)
    expect(renderMultiRatings).not.toHaveBeenCalled()
  })

  it("keeps the manual logo on non-clean posters in landscape and portrait", async () => {
    const backdrop = await imageBuffer("#101010", 768, 432)
    const logo = await imageBuffer("#ffffff", 220, 80)
    const requestedUrls: string[] = []
    const nonClean = {
      mediaType: "movie" as const,
      title: "Non-clean",
      posterPath: "/lang-poster.jpg",
      logoPath: "/landscape-logo.png",
      originalPosterPath: null,
      language: "it",
      backdropPath: "/backdrop.jpg",
      showBadges: false,
      rankingBadges: false,
      updatedAt: "2026-07-16T10:15:30.000Z",
    }
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      const body = url.includes("/landscape-logo.png") ? logo : backdrop
      return new Response(new Uint8Array(body), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })
    // Landscape: la base è il backdrop (senza testo), il logo resta.
    mockedGetById.mockResolvedValue({ ...nonClean, tmdbId: 44, posterShape: "landscape" })
    const land = await GET(adminReq("http://localhost:3000/api/poster/movie/44?rv=81"), { params: Promise.resolve({ type: "movie", id: "44" }) })
    expect(land.status).toBe(200)
    expect(requestedUrls.some((url) => url.includes("/landscape-logo.png"))).toBe(true)
    // Manual logo persists on non-clean portrait; reset the byte-LRU (same
    // logo URL as the landscape half) so the portrait fetch is observed.
    requestedUrls.length = 0
    __resetImageBytesForTest()
    mockedGetById.mockResolvedValue({ ...nonClean, tmdbId: 45, posterShape: "poster" })
    const port = await GET(adminReq("http://localhost:3000/api/poster/movie/45?rv=81"), { params: Promise.resolve({ type: "movie", id: "45" }) })
    expect(port.status).toBe(200)
    expect(requestedUrls.some((url) => url.includes("/landscape-logo.png"))).toBe(true)
  })

  it("passes custom ratings to the renderer on a miss and skips the provider on a cache hit", async () => {
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENABLED", "true")
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENDPOINT", "https://example.com/{imdbId}")
    const rating = { id: "custom", name: "Example", value: 87, format: "percent" as const }
    vi.mocked(fetchCustomRatings).mockResolvedValue([rating])
    mockedGetExternalIds.mockResolvedValueOnce({ imdb_id: "tt1375666" })
    mockedGetDetails.mockResolvedValueOnce({ id: 98765, title: "Custom test", genres: [], vote_average: 0, vote_count: 0 })
    mockedGetById.mockResolvedValue({
      tmdbId: 98765, mediaType: "movie", title: "Custom test", posterPath: "/custom-test.jpg",
      logoPath: null, originalPosterPath: null, language: "it", showBadges: true,
      rankingBadges: false, updatedAt: "2026-09-12T00:00:00.000Z",
    })
    const poster = await imageBuffer("#101010", 500, 750)
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    const requestPoster = () => GET(adminReq("http://localhost:3000/api/poster/movie/98765?imdbId=tt1375666"), {
      params: Promise.resolve({ type: "movie", id: "98765" }),
    })
    const first = await requestPoster()
    expect(first.status).toBe(200)
    expect(fetchCustomRatings).toHaveBeenCalledWith("tt1375666", expect.objectContaining({ enabled: true }), expect.any(AbortSignal))
    expect(renderMultiRatings).toHaveBeenCalledWith([rating], expect.any(Number), expect.any(Boolean), "inter")
    const calls = vi.mocked(fetchCustomRatings).mock.calls.length
    const hit = await requestPoster()
    expect(hit.status).toBe(200)
    expect(fetchCustomRatings).toHaveBeenCalledTimes(calls)
    expect(hit.headers.get("etag")).toBe(first.headers.get("etag"))
  })

  it("skips the custom provider when display is off via query cr=0 or mapping", async () => {
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENABLED", "true")
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENDPOINT", "https://example.com/{imdbId}")
    const rating = { id: "custom", name: "Example", value: 87, format: "percent" as const }
    vi.mocked(fetchCustomRatings).mockResolvedValue([rating])
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt1375666" })
    mockedGetDetails.mockResolvedValue({ id: 98766, title: "Custom off", genres: [], vote_average: 0, vote_count: 0 })
    const poster = await imageBuffer("#101010", 500, 750)
    // mockImplementation (non mockResolvedValue): ogni fetch vuole un Response
    // fresco, il body si consuma una sola volta e qui ci sono due render.
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    // Query cr=0 vince sull'env abilitato.
    mockedGetById.mockResolvedValue({
      tmdbId: 98766, mediaType: "movie", title: "Custom off", posterPath: "/custom-off.jpg",
      logoPath: null, originalPosterPath: null, language: "it", showBadges: false,
      rankingBadges: false, updatedAt: "2026-09-12T00:00:00.000Z",
    })
    const off = await GET(adminReq("http://localhost:3000/api/poster/movie/98766?imdbId=tt1375666&cr=0"), {
      params: Promise.resolve({ type: "movie", id: "98766" }),
    })
    expect(off.status).toBe(200)
    expect(fetchCustomRatings).not.toHaveBeenCalled()
    expect(renderMultiRatings).not.toHaveBeenCalled()
    // Mapping customRatings=false, senza query: stesso risultato.
    mockedGetById.mockResolvedValue({
      tmdbId: 98767, mediaType: "movie", title: "Custom off mapping", posterPath: "/custom-off.jpg",
      logoPath: null, originalPosterPath: null, language: "it", showBadges: false,
      rankingBadges: false, customRatings: false, updatedAt: "2026-09-12T00:00:00.000Z",
    })
    mockedGetDetails.mockResolvedValue({ id: 98767, title: "Custom off mapping", genres: [], vote_average: 0, vote_count: 0 })
    const mapped = await GET(adminReq("http://localhost:3000/api/poster/movie/98767?imdbId=tt1375666"), {
      params: Promise.resolve({ type: "movie", id: "98767" }),
    })
    expect(mapped.status).toBe(200)
    expect(fetchCustomRatings).not.toHaveBeenCalled()
    expect(renderMultiRatings).not.toHaveBeenCalled()
  })

  it("retries Block B getDetails once on transient failure", async () => {
    const savedPoster = await imageBuffer("#101010", 500, 750)

    // ID e mapping version unici: la poster cache runtime non viene resettata
    // tra i test e la chiave include id + mv — riusare il 42 contaminerebbe.
    mockedGetById.mockResolvedValue({
      tmdbId: 43,
      mediaType: "movie",
      title: "Saved Poster",
      posterPath: "/saved-choice.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: null,
      showBadges: false,
      rankingBadges: false,
      updatedAt: "2026-07-17T10:15:30.000Z",
    })

    let thrown = false
    mockedGetDetails.mockImplementation(async (_mediaType: unknown, tmdbId: unknown) => {
      // Solo la prima chiamata per QUESTO titolo fallisce (cold-start); il
      // retry deve riuscire. Le chiamate per altri id (leakage async di altri
      // test) riescono subito e non entrano nel conteggio.
      if (tmdbId === 43 && !thrown) {
        thrown = true
        throw new Error("cold-start blip")
      }
      return {
        id: 42,
        title: "Saved Poster",
        genres: [{ id: 18, name: "Drama" }],
        vote_average: 7.5,
        vote_count: 100,
        original_language: "en",
        release_date: "2024-01-15",
        networks: [],
        production_companies: [],
      }
    })

    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(new Uint8Array(savedPoster), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(savedPoster.length) },
      })
    )

    // Isola il conteggio da eventuali task async di altri test: conta solo
    // le chiamate avvenute durante QUESTA richiesta e per QUESTO titolo.
    mockedGetDetails.mockClear()
    const req = adminReq("http://localhost:3000/api/poster/movie/43?rv=81&mv=1784304930000")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "43" }) })

    expect(res.status).toBe(200)
    const callsFor43 = mockedGetDetails.mock.calls.filter((c) => c[1] === 43)
    expect(callsFor43).toHaveLength(2)
  })

  it.each([
    ["zh-tw", "/tw-logo.png", "/cn-logo.png"],
    ["pt-br", "/br-logo.png", "/pt-logo.png"],
  ])("renders the logo of the chosen country (%s)", async (tlang, wanted, other) => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    const logoBuf = await imageBuffer("#ffffff", 220, 80)
    const requestedUrls: string[] = []
    const logo = (file_path: string, iso_639_1: string, iso_3166_1: string) =>
      ({ file_path, iso_639_1, iso_3166_1, vote_average: 5, vote_count: 1, width: 220, height: 80, aspect_ratio: 2.75 })
    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 4242, title: "Test Movie", genres: [{ id: 18, name: "Drama" }], vote_average: 7.5, vote_count: 100,
      original_language: "en", release_date: "2024-01-15", production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 4242,
      posters: [{ file_path: "/clean.jpg", iso_639_1: null, vote_average: 8, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 }],
      logos: [logo("/cn-logo.png", "zh", "CN"), logo("/tw-logo.png", "zh", "TW"), logo("/pt-logo.png", "pt", "PT"), logo("/br-logo.png", "pt", "BR")],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt1234567" })
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      const body = url.endsWith(".png") ? logoBuf : posterBuf
      return new Response(new Uint8Array(body), {
        status: 200, headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })
    const res = await GET(adminReq(`http://localhost:3000/api/poster/movie/4242?tlang=${tlang}`), { params: Promise.resolve({ type: "movie", id: "4242" }) })
    expect(res.status).toBe(200)
    expect(requestedUrls.some((url) => url.includes(wanted))).toBe(true)
    expect(requestedUrls.some((url) => url.includes(other))).toBe(false)
  })

  it("uses the printed-title poster of the chosen country when there is no logo (pt-br)", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    const requestedUrls: string[] = []
    const poster = (file_path: string, iso_639_1: string | null, iso_3166_1: string | null) =>
      ({ file_path, iso_639_1, iso_3166_1, vote_average: 5, vote_count: 1, width: 500, height: 750, aspect_ratio: 0.667 })
    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 4242, title: "Test Movie", genres: [{ id: 18, name: "Drama" }], vote_average: 7.5, vote_count: 100,
      original_language: "en", release_date: "2024-01-15", production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 4242,
      posters: [poster("/clean.jpg", null, null), poster("/en.jpg", "en", "US"), poster("/pt.jpg", "pt", "PT"), poster("/br.jpg", "pt", "BR")],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt1234567" })
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      requestedUrls.push(String(input))
      return new Response(new Uint8Array(posterBuf), {
        status: 200, headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      })
    })
    const defaults = { ...getServerDefaults(), autoWordmark: false }
    vi.mocked(getServerDefaults).mockReturnValueOnce(defaults).mockReturnValueOnce(defaults)
    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/4242?lang=pt-br"), { params: Promise.resolve({ type: "movie", id: "4242" }) })
    expect(res.status).toBe(200)
    expect(requestedUrls.some((url) => url.includes("/br.jpg"))).toBe(true)
    expect(requestedUrls.some((url) => url.includes("/en.jpg"))).toBe(false)
  })

  it.each([
    ["falls back to the Hong Kong logo", ["CN", "HK"], "/hk-logo.png"],
    ["writes the title instead of using a foreign logo", ["CN"], null],
  ])("for Taiwan %s", async (_name, countries, wanted) => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    const logoBuf = await imageBuffer("#ffffff", 220, 80)
    const requestedUrls: string[] = []
    const logo = (file_path: string, iso_639_1: string, iso_3166_1: string) =>
      ({ file_path, iso_639_1, iso_3166_1, vote_average: 5, vote_count: 1, width: 220, height: 80, aspect_ratio: 2.75 })
    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 4343, title: "Test Movie", genres: [{ id: 18, name: "Drama" }], vote_average: 7.5, vote_count: 100,
      original_language: "en", release_date: "2024-01-15", production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 4343,
      posters: [{ file_path: "/clean.jpg", iso_639_1: null, vote_average: 8, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 }],
      logos: [logo("/en-logo.png", "en", "US"), ...countries.map((c) => logo(`/${c.toLowerCase()}-logo.png`, "zh", c))],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt1234567" })
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      const body = url.endsWith(".png") ? logoBuf : posterBuf
      return new Response(new Uint8Array(body), {
        status: 200, headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })
    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/4343?tlang=zh-tw"), { params: Promise.resolve({ type: "movie", id: "4343" }) })
    expect(res.status).toBe(200)
    expect(requestedUrls.filter((url) => url.endsWith(".png")).map((url) => url.split("/").pop())).toEqual(wanted ? [wanted.slice(1)] : [])
  })

  it("calls selectBestLogoFitPosterPath when no mapping exists and a logo is available", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    const logo = await imageBuffer("#ffffff", 220, 80)
    const requestedUrls: string[] = []

    mockedGetById.mockResolvedValue(null)

    mockedGetDetails.mockResolvedValue({
      id: 42,
      title: "Test Movie",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.5,
      vote_count: 100,
      original_language: "en",
      release_date: "2024-01-15",
      production_companies: [],
    })

    mockedGetImages.mockResolvedValue({
      id: 42,
      posters: [
        { file_path: "/first-clean.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
        { file_path: "/second-clean.jpg", iso_639_1: null, vote_average: 7.0, vote_count: 50, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [
        { file_path: "/logo.png", iso_639_1: "en", vote_average: 0, vote_count: 0, width: 220, height: 80, aspect_ratio: 2.75 },
      ],
      backdrops: [],
    })

    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt1234567" })

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      const body = url.includes("/logo.png") ? logo : posterBuf
      return new Response(new Uint8Array(body), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })

    const req = adminReq("http://localhost:3000/api/poster/movie/42")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })

    expect(res.status).toBe(200)
    expect(mockedSelectBestLogoFitPosterPath).toHaveBeenCalledTimes(1)
    expect(mockedSelectBestLogoFitPosterPath).toHaveBeenCalledWith(
      expect.objectContaining({
        logoPath: "/logo.png",
        hasBadges: true,
      }),
    )
    expect(requestedUrls.some((url) => url.includes("/logo.png"))).toBe(true)
  })

  it("uses the clean poster with the automatic title wordmark when no logo is available", async () => {
    const langPosterBuf = await imageBuffer("#204080", 500, 750)
    const cleanBuf = await imageBuffer("#101010", 500, 750)
    const requestedUrls: string[] = []

    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 42,
      title: "Gli occhi degli altri",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.0,
      vote_count: 100,
      original_language: "it",
      release_date: "2025-01-15",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 42,
      posters: [
        { file_path: "/clean.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
        { file_path: "/it-poster.jpg", iso_639_1: "it", vote_average: 7.0, vote_count: 50, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      // Nessun logo disponibile (caso reale: TMDB 1341422 “Gli occhi degli altri”)
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt34625288" })

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      const body = url.includes("/it-poster.jpg") ? langPosterBuf : cleanBuf
      return new Response(new Uint8Array(body), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })

    const req = adminReq("http://localhost:3000/api/poster/movie/42")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })

    expect(res.status).toBe(200)
    // New contract: a title without any TMDB logo becomes an automatic
    // wordmark, so the clean poster is no longer useless — the base stays
    // clean (the language poster with the baked title is never used).
    expect(requestedUrls.some((url) => url.includes("/clean.jpg"))).toBe(true)
    expect(requestedUrls.some((url) => url.includes("/it-poster.jpg"))).toBe(false)
  })

  it("skips clean posters when disableCleanPosters is set, even with a logo available", async () => {
    vi.mocked(getServerDefaults).mockReturnValueOnce({
      defaultLogoFitEnabled: true,
      badgeStyle: "shadow",
      rankingBadgeStyle: "default",
      disableCleanPosters: true,
    })
    mockedSelectBestLogoFitPosterPath.mockClear()
    const langPosterBuf = await imageBuffer("#204080", 500, 750)
    const cleanBuf = await imageBuffer("#101010", 500, 750)
    const requestedUrls: string[] = []

    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 42,
      title: "Test Movie",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.0,
      vote_count: 100,
      original_language: "it",
      release_date: "2025-01-15",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 42,
      posters: [
        { file_path: "/clean-dc.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
        { file_path: "/it-poster-dc.jpg", iso_639_1: "it", vote_average: 7.0, vote_count: 50, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [
        { file_path: "/logo.png", iso_639_1: "it", vote_average: 0, vote_count: 0, width: 220, height: 80, aspect_ratio: 2.75 },
      ],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt1234567" })

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      const body = url.includes("/it-poster-dc.jpg") ? langPosterBuf : cleanBuf
      return new Response(new Uint8Array(body), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })

    const req = adminReq("http://localhost:3000/api/poster/movie/42")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })

    expect(res.status).toBe(200)
    // Niente best-fit sul pool clean: si usa il poster in lingua coi badge
    expect(mockedSelectBestLogoFitPosterPath).not.toHaveBeenCalled()
    expect(requestedUrls.some((url) => url.includes("/it-poster-dc.jpg"))).toBe(true)
    expect(requestedUrls.some((url) => url.includes("/clean-dc.jpg"))).toBe(false)
  })

  it.each([
    [false, false, "/clean-post.jpg", "/clean-land.jpg"],
    [true, false, "/it-post.jpg", "/clean-land.jpg"],
    [false, true, "/clean-post.jpg", "/it-land.jpg"],
    [true, true, "/it-post.jpg", "/it-land.jpg"],
  ])("selects artwork independently (portrait %s, landscape %s)", async (
    disableCleanPosters, disableCleanBackdrops, posterPath, backdropPath,
  ) => {
    const defaults = {
      defaultLogoFitEnabled: false,
      badgeStyle: "shadow" as const,
      rankingBadgeStyle: "default" as const,
      disableCleanPosters,
      disableCleanBackdrops,
    }
    vi.mocked(getServerDefaults).mockReturnValueOnce(defaults).mockReturnValueOnce(defaults)
    const image = (file_path: string, iso_639_1: string | null, width: number, height: number) => ({
      file_path, iso_639_1, width, height, aspect_ratio: width / height, vote_average: 0, vote_count: 0,
    })
    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 42, title: "Test Movie", genres: [], vote_average: 7, vote_count: 100,
      original_language: "en", production_companies: [], backdrop_path: "/en-land.jpg",
    })
    mockedGetImages.mockResolvedValue({
      id: 42,
      posters: [image("/clean-post.jpg", null, 500, 750), image("/it-post.jpg", "it", 500, 750)],
      backdrops: [image("/en-land.jpg", "en", 780, 439), image("/clean-land.jpg", null, 780, 439), image("/it-land.jpg", "it", 780, 439)],
      logos: [image("/it-logo.png", "it", 220, 80)],
    })
    const body = await imageBuffer("#203040", 500, 750)
    const fetchImage = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(new Uint8Array(body), { headers: { "content-type": "image/png" } }),
    )
    const request = (shape: string) => GET(
      adminReq(`http://localhost:3000/api/poster/movie/42?shape=${shape}&tlang=it`),
      { params: Promise.resolve({ type: "movie", id: "42" }) },
    )

    expect((await request("poster")).status).toBe(200)
    expect(fetchImage.mock.calls.some(([url]) => String(url).endsWith(posterPath))).toBe(true)
    __resetImageBytesForTest()
    fetchImage.mockClear()
    vi.mocked(buildTextLogoBuffer).mockClear()
    expect((await request("landscape")).status).toBe(200)
    expect(fetchImage.mock.calls.some(([url]) => String(url).endsWith(backdropPath))).toBe(true)
    expect(fetchImage.mock.calls.some(([url]) => String(url).endsWith("/it-logo.png"))).toBe(!disableCleanBackdrops)
    expect(buildTextLogoBuffer).not.toHaveBeenCalled()
  })

  // `disableCleanPosters` si arma con `mockReturnValueOnce` (una chiamata per
  // richiesta): un `mockReturnValue` permanente resterebbe attivo nei test
  // successivi — `vi.restoreAllMocks()` non resetta i vi.fn dei module mock.
  // Ogni test che fa due GET (render + debug) accoda due valori.
  const cleanDisabledDefaults = () => ({
    defaultLogoFitEnabled: true,
    badgeStyle: "shadow" as const,
    rankingBadgeStyle: "default" as const,
    disableCleanPosters: true,
  })

  it("disableCleanPosters: never serves a clean poster when the pool only contains one", async () => {
    vi.mocked(getServerDefaults).mockReturnValueOnce(cleanDisabledDefaults())
    const cleanBuf = await imageBuffer("#101010", 500, 750)
    const requestedUrls: string[] = []

    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 64101,
      title: "Solo clean",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.0,
      vote_count: 100,
      // Uguale alla lingua preferita (IT): nessun retry origLang, il pool
      // resta quello base con il solo clean.
      original_language: "it",
      release_date: "2025-01-15",
      backdrop_path: null,
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 64101,
      posters: [
        { file_path: "/only-clean.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt64101" })

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      return new Response(new Uint8Array(cleanBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(cleanBuf.length) },
      })
    })

    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/64101"), {
      params: Promise.resolve({ type: "movie", id: "64101" }),
    })

    // Nessuna base ammessa: né il clean né `images.posters[0]` (che è lo
    // stesso clean). Il percorso no-base esistente risponde 404 — l'artwork
    // clean non viene MAI servito (assert sul file_path, non sul ramo).
    expect(res.status).toBe(404)
    expect(requestedUrls.some((url) => url.includes("/only-clean.jpg"))).toBe(false)
  })

  it("disableCleanPosters: preferred language wins over en and the original language", async () => {
    vi.mocked(getServerDefaults)
      .mockReturnValueOnce(cleanDisabledDefaults())
      .mockReturnValueOnce(cleanDisabledDefaults())
    const posterBuf = await imageBuffer("#204080", 500, 750)
    const requestedUrls: string[] = []

    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 64202,
      title: "Preferita presente",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.0,
      vote_count: 100,
      original_language: "ja",
      release_date: "2025-01-15",
      backdrop_path: null,
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 64202,
      posters: [
        { file_path: "/clean-64202.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
        { file_path: "/it-64202.jpg", iso_639_1: "it", vote_average: 7.0, vote_count: 50, width: 500, height: 750, aspect_ratio: 0.667 },
        { file_path: "/en-64202.jpg", iso_639_1: "en", vote_average: 7.0, vote_count: 50, width: 500, height: 750, aspect_ratio: 0.667 },
        { file_path: "/ja-64202.jpg", iso_639_1: "ja", vote_average: 7.0, vote_count: 50, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt64202" })

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      return new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      })
    })

    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/64202"), {
      params: Promise.resolve({ type: "movie", id: "64202" }),
    })
    expect(res.status).toBe(200)
    const debug = await GET(adminReq("http://localhost:3000/api/poster/movie/64202?debug=1"), {
      params: Promise.resolve({ type: "movie", id: "64202" }),
    })
    expect(debug.status).toBe(200)
    expect(((await debug.json()).images as { poster: string | null }).poster).toBe("/it-64202.jpg")
    expect(requestedUrls.some((url) => url.includes("/clean-64202.jpg"))).toBe(false)
  })

  it("disableCleanPosters: English wins over the original language when the preferred one is missing", async () => {
    vi.mocked(getServerDefaults)
      .mockReturnValueOnce(cleanDisabledDefaults())
      .mockReturnValueOnce(cleanDisabledDefaults())
    const posterBuf = await imageBuffer("#204080", 500, 750)

    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 64303,
      title: "Solo en e originale",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.0,
      vote_count: 100,
      original_language: "ja",
      release_date: "2025-01-15",
      backdrop_path: null,
      production_companies: [],
    })
    // Pool base (lingue preferite) senza `ja`: l'originale compare solo nel
    // retry con `origLang` aggiunto (clean DISABILITATI, nuova condizione).
    const pool = (file: string, iso: string | null) => ({
      file_path: file, iso_639_1: iso, vote_average: 7.0, vote_count: 50, width: 500, height: 750, aspect_ratio: 0.667,
    })
    mockedGetImages.mockImplementation(async (_mediaType, _id, langs) => {
      const withOrig = typeof langs === "string" && langs.includes("ja")
      return {
        id: 64303,
        posters: [
          pool("/clean-64303.jpg", null),
          pool("/en-64303.jpg", "en"),
          ...(withOrig ? [pool("/ja-64303.jpg", "ja")] : []),
        ],
        logos: [],
        backdrops: [],
      }
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt64303" })

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes("/ja-64303.jpg")) throw new Error("original-language poster must not be chosen")
      return new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      })
    })

    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/64303"), {
      params: Promise.resolve({ type: "movie", id: "64303" }),
    })
    expect(res.status).toBe(200)
    // Il retry include davvero la lingua originale (requisito di fetch).
    expect(mockedGetImages.mock.calls.some((c) => typeof c[2] === "string" && (c[2] as string).includes("ja"))).toBe(true)
    const debug = await GET(adminReq("http://localhost:3000/api/poster/movie/64303?debug=1"), {
      params: Promise.resolve({ type: "movie", id: "64303" }),
    })
    expect(debug.status).toBe(200)
    // `en` vince sull'originale anche quando l'originale è nel pool.
    expect(((await debug.json()).images as { poster: string | null }).poster).toBe("/en-64303.jpg")
  })

  it("disableCleanPosters: the original language is chosen when preferred and en are missing", async () => {
    vi.mocked(getServerDefaults)
      .mockReturnValueOnce(cleanDisabledDefaults())
      .mockReturnValueOnce(cleanDisabledDefaults())
    const posterBuf = await imageBuffer("#204080", 500, 750)

    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 64404,
      title: "Solo originale",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.0,
      vote_count: 100,
      original_language: "ja",
      release_date: "2025-01-15",
      backdrop_path: null,
      production_companies: [],
    })
    const pool = (file: string, iso: string | null) => ({
      file_path: file, iso_639_1: iso, vote_average: 7.0, vote_count: 50, width: 500, height: 750, aspect_ratio: 0.667,
    })
    // Pool base: SOLO clean (il caso live). L'originale è disponibile solo
    // nel retry con `origLang`, senza il quale non ci sarebbe nessuna base
    // ammessa (mai il clean).
    mockedGetImages.mockImplementation(async (_mediaType, _id, langs) => {
      const withOrig = typeof langs === "string" && langs.includes("ja")
      return {
        id: 64404,
        posters: [
          pool("/clean-64404.jpg", null),
          ...(withOrig ? [pool("/ja-64404.jpg", "ja")] : []),
        ],
        logos: [],
        backdrops: [],
      }
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt64404" })

    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(posterBuf), {
      status: 200,
      headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
    }))

    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/64404"), {
      params: Promise.resolve({ type: "movie", id: "64404" }),
    })
    expect(res.status).toBe(200)
    const debug = await GET(adminReq("http://localhost:3000/api/poster/movie/64404?debug=1"), {
      params: Promise.resolve({ type: "movie", id: "64404" }),
    })
    expect(debug.status).toBe(200)
    expect(((await debug.json()).images as { poster: string | null }).poster).toBe("/ja-64404.jpg")
  })

  it.each([
    { label: "disabled", enabled: false, imdb: true, custom: true, id: 98769 },
    { label: "IMDb + Custom", enabled: true, imdb: true, custom: true, id: 98770 },
    { label: "IMDb only", enabled: true, imdb: true, custom: false, id: 98771 },
    { label: "Custom only", enabled: true, imdb: false, custom: true, id: 98772 },
    { label: "no ratings", enabled: true, imdb: false, custom: false, id: 98773 },
    { label: "provider overrides internal ID with multiple items", enabled: true, imdb: true, custom: true, id: 98774 },
  ].flatMap(test => ["non-mapped", "saved", "query"].map((kind, index) => ({ ...test, kind, id: test.id + index * 100 }))))("renders independent rating items: $kind / $label", async ({ imdb, custom, id, enabled, kind, label }) => {
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENABLED", String(enabled))
    const { fetchAggregatedRating } = await import("@/lib/ratings")
    vi.mocked(fetchAggregatedRating).mockResolvedValue({
      sources: imdb ? { imdb: 8.8, tmdb: 6 } : { tmdb: 6 },
      average: imdb ? 7.4 : 6, count: imdb ? 2 : 1,
    })
    const customItem = { id: "custom", name: "Custom", value: 87, format: "percent" as const }
    const overridesInternal = label.startsWith("provider overrides")
    const providerItems = overridesInternal ? [
      { id: "source1", name: "Source 1", value: 8, format: "decimal" as const },
      { id: "imdb", name: "Provider value", value: 9.2, format: "decimal" as const },
      { id: "source2", name: "Source 2", value: 87, format: "percent" as const },
    ] : custom ? [customItem] : []
    vi.mocked(fetchCustomRatings).mockResolvedValueOnce(providerItems)
    mockedGetById.mockResolvedValue(kind === "saved" ? {
      tmdbId: id, mediaType: "movie", title: "Independent ratings", posterPath: `/ratings-${id}.jpg`,
      logoPath: null, originalPosterPath: null, language: "it", voteAverage: 5,
      showBadges: true, rankingBadges: false, updatedAt: "2026-09-12T00:00:00.000Z",
    } : null)
    mockedGetDetails.mockResolvedValue({ id, title: "Independent ratings", genres: [], vote_average: 6, vote_count: 100 })
    mockedGetImages.mockResolvedValue({ id, posters: [
      { file_path: `/ratings-${id}.jpg`, iso_639_1: null, vote_average: 8, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
    ], logos: [], backdrops: [] })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: `tt${id}` })
    const poster = await imageBuffer("#101010", 500, 750)
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    const url = `http://localhost:3000/api/poster/movie/${id}${kind === "query" ? `?poster=/ratings-${id}.jpg&imdbId=tt${id}&voteAverage=5&preview=1` : ""}`
    const res = await GET(adminReq(url), {
      params: Promise.resolve({ type: "movie", id: String(id) }),
    })
    expect(res.status).toBe(200)
    const expected = overridesInternal ? [providerItems[1], providerItems[0], providerItems[2]] : [
      ...(imdb ? [{ id: "imdb", name: "IMDb", value: 8.8, format: "decimal" }] : []),
      ...(custom ? [customItem] : []),
    ]
    if (enabled && expected.length) expect(renderMultiRatings).toHaveBeenCalledWith(expected, expect.any(Number), expect.any(Boolean), "inter")
    else expect(renderMultiRatings).not.toHaveBeenCalled()
    if (!enabled) expect(fetchCustomRatings).not.toHaveBeenCalled()
    const imdbCalls = vi.mocked(fetchAggregatedRating).mock.calls.length
    const customCalls = vi.mocked(fetchCustomRatings).mock.calls.length
    if (enabled || kind === "non-mapped") expect(imdbCalls).toBe(1)
    else expect(imdbCalls).toBe(0)
    const hit = await GET(adminReq(url), { params: Promise.resolve({ type: "movie", id: String(id) }) })
    expect(hit.status).toBe(200)
    // Le preview (`preview=1`, ramo query) sono no-store: la route non le
    // scrive in cache, quindi la seconda GET ri-renderizza e rifà i fetch.
    // Tutti gli altri rami devono servire la seconda GET da cache (zero fetch).
    const previewRefetch = kind === "query" ? 1 : 0
    expect(fetchAggregatedRating).toHaveBeenCalledTimes(imdbCalls + (imdbCalls > 0 ? previewRefetch : 0))
    expect(fetchCustomRatings).toHaveBeenCalledTimes(customCalls + (customCalls > 0 ? previewRefetch : 0))
    const debug = await GET(adminReq(`${url}${url.includes("?") ? "&" : "?"}debug=1`), {
      params: Promise.resolve({ type: "movie", id: String(id) }),
    })
    expect(debug.status).toBe(200)
    expect((await debug.json()).vote.average).toBeCloseTo(kind === "non-mapped" ? (imdb ? 8.8 : 6) : 5)
  })

  it("applies the TMDB+IMDb average rating when the aggregated rating resolves", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    const { fetchAggregatedRating } = await import("@/lib/ratings")
    const mockedAggregatedRating = vi.mocked(fetchAggregatedRating)
    mockedAggregatedRating.mockResolvedValue({
      sources: { imdb: 8.0, tmdb: 7.5 },
      average: 7.75,
      count: 2,
    })

    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 42,
      title: "Average Rating",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.5,
      vote_count: 100,
      original_language: "en",
      release_date: "2024-01-15",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 42,
      posters: [
        { file_path: "/first-clean.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt1234567" })

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      const body = url.includes("/first-clean.jpg") ? posterBuf : posterBuf
      return new Response(new Uint8Array(body), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })

    const req = adminReq("http://localhost:3000/api/poster/movie/42")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })

    expect(res.status).toBe(200)
    expect(mockedAggregatedRating).toHaveBeenCalledWith(
      "tt1234567",
      undefined,
      expect.any(AbortSignal),
      expect.objectContaining({
        requestedSources: expect.any(Array),
        ratingWaitMs: expect.any(Number),
      }),
    )
  })

  it("honors single-source rsrc and falls back to default average on garbage rsrc (Fix A/D)", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    const { fetchAggregatedRating } = await import("@/lib/ratings")
    vi.mocked(fetchAggregatedRating).mockResolvedValue({
      sources: { imdb: 8.0, tmdb: 6.0, metacritic: 9.0 },
      average: 7.67,
      count: 3,
    })

    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 43,
      title: "Rsrc Sources",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 6.0,
      vote_count: 100,
      original_language: "en",
      release_date: "2024-01-15",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 43,
      posters: [
        { file_path: "/rsrc-clean.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt7654321" })

    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(posterBuf), {
      status: 200,
      headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
    }))

    const single = await GET(adminReq("http://localhost:3000/api/poster/movie/43?rsrc=metacritic&debug=1"), {
      params: Promise.resolve({ type: "movie", id: "43" }),
    })
    expect(single.status).toBe(200)
    expect((await single.json()).vote.average).toBeCloseTo(9.0)

    const garbage = await GET(adminReq("http://localhost:3000/api/poster/movie/43?rsrc=xyz&debug=1"), {
      params: Promise.resolve({ type: "movie", id: "43" }),
    })
    expect(garbage.status).toBe(200)
    // Garbage rsrc → default IMDb-only (8.0), come la details route — mai fallback TMDB.
    expect((await garbage.json()).vote.average).toBeCloseTo(8.0)
  })

  it("accepts tmdb:<id> typed ids as exact numeric path (Nuvio auto template)", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    const { fetchAggregatedRating } = await import("@/lib/ratings")
    vi.mocked(fetchAggregatedRating).mockResolvedValue(null)

    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 44,
      title: "Typed Id",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.5,
      vote_count: 100,
      original_language: "en",
      release_date: "2024-01-15",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 44,
      posters: [
        { file_path: "/typed-clean.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt0000044" })

    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(posterBuf), {
      status: 200,
      headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
    }))

    const typed = await GET(adminReq("http://localhost:3000/api/poster/movie/tmdb:44?debug=1"), {
      params: Promise.resolve({ type: "movie", id: "tmdb:44" }),
    })
    expect(typed.status).toBe(200)
    // Path numerico esatto: voto TMDB nativo, niente risoluzione /find.
    expect((await typed.json()).vote.average).toBeCloseTo(7.5)

    // Altri prefissi restano 400 (non risolvibili senza lookup dedicati).
    const other = await GET(adminReq("http://localhost:3000/api/poster/movie/kitsu:44"), {
      params: Promise.resolve({ type: "movie", id: "kitsu:44" }),
    })
    expect(other.status).toBe(400)
  })

  it("falls back to TMDB vote when the aggregated rating is not resolved in time", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    const { fetchAggregatedRating } = await import("@/lib/ratings")
    const mockedAggregatedRating = vi.mocked(fetchAggregatedRating)
    // Promise che non risolve mai: la race con RATING_WAIT_MS (2s) scade.
    mockedAggregatedRating.mockReturnValue(new Promise(() => {}))

    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 42,
      title: "Slow Rating",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.5,
      vote_count: 100,
      original_language: "en",
      release_date: "2024-01-15",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 42,
      posters: [
        { file_path: "/first-clean.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt1234567" })

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      const body = url.includes("/first-clean.jpg") ? posterBuf : posterBuf
      return new Response(new Uint8Array(body), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })

    const req = adminReq("http://localhost:3000/api/poster/movie/42")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })

    expect(res.status).toBe(200)
  })

  it("memoizes TMDB fetches for the same unmapped title across preview ticks (F6)", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 42,
      title: "Session Cache",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.0,
      vote_count: 100,
      original_language: "it",
      release_date: "2025-01-15",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 42,
      posters: [
        { file_path: "/it-poster.jpg", iso_639_1: "it", vote_average: 7.0, vote_count: 50, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: null })

    // NB: mockImplementation e non mockResolvedValue — la Response va creata
    // fresca a ogni chiamata, altrimenti il body one-shot viene consumato dal
    // primo fetchImg e il secondo tick va in "Poster image not available".
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    // Azzera la history dei mock: gli altri test del describe la inquinano.
    mockedGetDetails.mockClear()
    mockedGetDetailsWithExternalIds.mockClear()
    mockedGetImages.mockClear()
    mockedGetExternalIds.mockClear()

    const req1 = adminReq("http://localhost:3000/api/poster/movie/42?preview=1")
    const res1 = await GET(req1, { params: Promise.resolve({ type: "movie", id: "42" }) })
    expect(res1.status).toBe(200)
    // F5a: il ramo non-mappato chiama la combined UNA volta sola e MAI
    // getDetails/getExternalIds diretti per il fetch iniziale (entrambi i
    // conteggi sotto passano solo via delega del mock combined; il Block B
    // riusa la session cache e non rifà rete).
    expect(mockedGetDetailsWithExternalIds.mock.calls.length).toBe(1)
    expect(mockedGetDetails.mock.calls.length).toBe(1) // solo via delega combined
    const imagesAfterFirst = mockedGetImages.mock.calls.length
    const extAfterFirst = mockedGetExternalIds.mock.calls.length
    expect(imagesAfterFirst).toBeGreaterThan(0)
    expect(extAfterFirst).toBe(1) // solo via delega combined

    // Secondo tick di preview con parametri diversi → cache key diversa, ma la
    // session cache per type:id evita di rifare i fetch TMDB.
    const req2 = adminReq("http://localhost:3000/api/poster/movie/42?preview=1&blur=0")
    const res2 = await GET(req2, { params: Promise.resolve({ type: "movie", id: "42" }) })
    expect(res2.status).toBe(200)
    expect(mockedGetDetailsWithExternalIds.mock.calls.length).toBe(1)
    expect(mockedGetDetails.mock.calls.length).toBe(1)
    expect(mockedGetImages.mock.calls.length).toBe(imagesAfterFirst)
    expect(mockedGetExternalIds.mock.calls.length).toBe(extAfterFirst)
  })

  async function qidPoster() {
    return imageBuffer("#101010", 500, 750)
  }

  it("still accepts, and ignores, the wikidata_id of old saved URLs", async () => {
    const poster = await qidPoster()
    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({ id: 61001, title: "Qid Preview", genres: [], vote_average: 0, vote_count: 0 })
    mockedGetImages.mockResolvedValue({
      id: 61001,
      posters: [{ file_path: "/qid.jpg", iso_639_1: null, vote_average: 8, vote_count: 10, width: 500, height: 750, aspect_ratio: 0.667 }],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: null })
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    vi.mocked(fetchTitleFacts).mockClear()
    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/61001?poster=/qid.jpg&ranking=1&wikidata_id=Q23577&preview=1"), {
      params: Promise.resolve({ type: "movie", id: "61001" }),
    })
    expect(res.status).toBe(200)
    expect(vi.mocked(fetchTitleFacts)).toHaveBeenCalledWith(61001, "movie", undefined, expect.any(AbortSignal))
  })
})

describe("GET /api/poster/[type]/[id] in presets mode (public instance)", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.mocked(fetchCustomRatings).mockReset().mockResolvedValue([])
    vi.mocked(fetchAggregatedRating).mockReset().mockResolvedValue(null)
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENABLED", "false")
    vi.spyOn(hardening, "isPresetsPosterMode").mockReturnValue(true)
    vi.spyOn(hardening, "isPublicPosterInstance").mockReturnValue(true)
  })

  afterEach(() => {
    cacheClear()
    __resetTMDBSessionCache()
  })

  it("matches JustWatch on the TMDB title, not a query title, even if the session cache was evicted", async () => {
    const poster = await imageBuffer("#101010", 500, 750)
    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 62001, title: "Real Title", genres: [{ id: 18, name: "Drama" }],
      vote_average: 7, vote_count: 10, original_language: "en", production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 62001,
      posters: [{ file_path: "/p62001.jpg", iso_639_1: "en", vote_average: 8, vote_count: 10, width: 500, height: 750, aspect_ratio: 0.667 }],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt62001" })
    // Simulate LRU eviction between the auto-branch write and the quality read.
    vi.spyOn(sessionCache, "getTMDBSessionCache").mockReturnValue(null)
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    vi.mocked(resolveStreamQuality).mockClear()
    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/62001?api_key=k&title=Bogus"), {
      params: Promise.resolve({ type: "movie", id: "62001" }),
    })
    expect(res.status).toBe(200)
    expect(vi.mocked(resolveStreamQuality)).toHaveBeenCalled()
    expect(vi.mocked(resolveStreamQuality).mock.calls[0][3]).toBe("Real Title")
  })
})

describe("GET /api/poster/[type]/[id] error and edge cases", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    // Fixed chart cycles: published snapshots and leases are module state and
    // must not leak across tests (a genuine-empty publish in one test would
    // otherwise make the next test's pin current and skip its mocked fetch).
    __resetChartGenerationForTest()
  })

  afterEach(() => {
    cacheClear()
    __resetTMDBSessionCache()
  })

  it("returns 400 for invalid numeric ID", async () => {
    const req = adminReq("http://localhost:3000/api/poster/movie/0")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "0" }) })
    expect(res.status).toBe(400)
  })

  it("returns 400 for non-IMDB, non-numeric ID", async () => {
    const req = adminReq("http://localhost:3000/api/poster/movie/invalid-id")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "invalid-id" }) })
    expect(res.status).toBe(400)
  })

  it("returns 400 (not 500) for external image URLs blocked by the allowlist (R2)", async () => {
    // Prima l'URL esterno falliva dentro il try del render → 500 +
    // negative-cache per un errore del client. Ora 400 prima di slot/cache.
    for (const key of ["poster", "logo", "backdrop"]) {
      const req = adminReq(`http://localhost:3000/api/poster/movie/42?${key}=http://evil.example/x.jpg`)
      const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })
      expect(res.status).toBe(400)
    }
  })

  it("returns 400 for oversized text params (R1)", async () => {
    const req = adminReq(`http://localhost:3000/api/poster/movie/42?extra=${"x".repeat(5000)}`)
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })
    expect(res.status).toBe(400)
  })

  it("renders a settings-only record like an unmapped title", async () => {
    mockedGetById.mockResolvedValue({
      tmdbId: 99,
      mediaType: "movie",
      title: "No Poster",
      posterPath: "",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      updatedAt: "2026-07-16T10:15:30.000Z",
    } as Mapping)

    const req = adminReq("http://localhost:3000/api/poster/movie/99")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "99" }) })
    expect(res.status).toBe(200)
  })

  it("returns 404 when poster image fetch fails", async () => {
    mockedGetById.mockResolvedValue({
      tmdbId: 77,
      mediaType: "movie",
      title: "No Image",
      posterPath: "/poster.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      updatedAt: "2026-07-16T10:15:30.000Z",
    })

    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 404 }))

    const req = adminReq("http://localhost:3000/api/poster/movie/77")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "77" }) })
    expect(res.status).toBe(404)
  })

  it("includes CORS headers in success response", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 42,
      mediaType: "movie",
      title: "Test CORS",
      posterPath: "/poster.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      updatedAt: "2026-07-16T10:15:30.000Z",
    })

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    const req = adminReq("http://localhost:3000/api/poster/movie/42?rv=81")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })

    expect(res.status).toBe(200)
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })

  it("includes CORS headers in 404 error response", async () => {
    const req = adminReq("http://localhost:3000/api/poster/movie/0")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "0" }) })
    expect(res.status).toBe(400)
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*")
  })

  it.each([true, false])("uses a finite mapped HTTP cache policy with custom provider enabled=%s (audit problems 3-4)", async enabled => {
    vi.mocked(fetchCustomRatings).mockClear()
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENABLED", String(enabled))
    const id = 99001
    const updatedAt = "2026-09-12T00:00:00.000Z"
    mockedGetById.mockResolvedValue({
      tmdbId: id, mediaType: "movie", title: "Cache policy", posterPath: "/cache-policy.jpg",
      logoPath: null, originalPosterPath: null, language: "it", showBadges: false,
      rankingBadges: false, updatedAt,
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt99001" })
    mockedGetDetails.mockResolvedValue({ id, genres: [], vote_average: 5, vote_count: 10 })
    const poster = await imageBuffer("#101010", 500, 750)
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    const request = (etag?: string) => GET(adminReq(
      `http://localhost:3000/api/poster/movie/${id}?rv=${RENDER_VERSION}&mv=${Date.parse(updatedAt)}`,
      { headers: etag ? { "If-None-Match": etag } : {} },
    ), { params: Promise.resolve({ type: "movie", id: String(id) }) })
    const first = await request()
    expect(first.status).toBe(200)
    const calls = vi.mocked(fetchCustomRatings).mock.calls.length
    const hit = await request()
    const conditionalHit = await request(first.headers.get("etag")!)
    expect(hit.status).toBe(200)
    expect(conditionalHit.status).toBe(304)
    expect(fetchCustomRatings).toHaveBeenCalledTimes(calls)
    for (const response of [first, hit, conditionalHit]) {
      const policy = response.headers.get("cache-control")!
      // Audit problemi 3-4: mapping+rv+mv non coprono ranking live, rating,
      // qualità e default fuori URL — mai immutable annuale, in entrambi i
      // casi. La cache interna resta il riuso veloce (conditionalHit = 304
      // senza refetch).
      expect(policy).toBe(posterHeaders("test", false)["Cache-Control"])
      expect(policy).not.toContain("immutable")
      expect(policy).not.toContain("max-age=31536000")
    }
    vi.mocked(fetchCustomRatings).mockClear()
  })

  it("revalidates saved custom ratings after cache eviction, including the empty state", async () => {
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENABLED", "true")
    const id = 98999
    mockedGetById.mockResolvedValue({
      tmdbId: id, mediaType: "movie", title: "Revalidation", posterPath: "/revalidate.jpg",
      logoPath: null, originalPosterPath: null, language: "it", showBadges: true,
      rankingBadges: false, updatedAt: "2026-09-12T00:00:00.000Z",
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt98999" })
    mockedGetDetails.mockResolvedValue({ id, genres: [], vote_average: 5, vote_count: 10 })
    const poster = await imageBuffer("#101010", 500, 750)
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    const request = (etag?: string) => GET(adminReq(`http://localhost:3000/api/poster/movie/${id}`, {
      headers: etag ? { "If-None-Match": etag } : {},
    }), { params: Promise.resolve({ type: "movie", id: String(id) }) })
    const first = await request()
    expect(first.status).toBe(200)
    const emptyEtag = first.headers.get("etag")!
    expect(emptyEtag).toMatch(/:cr[^\"]+"$/)
    expect(fetchCustomRatings).toHaveBeenCalledTimes(1)
    expect((await request(emptyEtag)).status).toBe(304)
    expect(fetchCustomRatings).toHaveBeenCalledTimes(1) // Cache HIT stays a fast path.
    cacheClear()
    expect((await request(emptyEtag)).status).toBe(304)
    expect(fetchCustomRatings).toHaveBeenCalledTimes(2) // Empty state revalidated.

    const item = { id: "source1", name: "Source 1", value: 87, format: "percent" as const }
    vi.mocked(fetchCustomRatings).mockResolvedValue([item])
    let populatedEtag = ""
    // Also cover clients holding a pre-fix ETag without the empty-state suffix.
    for (const previousEtag of [emptyEtag, emptyEtag.replace(/:cr[^\"]+"$/, '"')]) {
      cacheClear()
      const calls = vi.mocked(fetchCustomRatings).mock.calls.length
      const next = await request(previousEtag)
      expect(next.status).toBe(200)
      expect(fetchCustomRatings).toHaveBeenCalledTimes(calls + 1)
      expect(renderMultiRatings).toHaveBeenLastCalledWith([item], expect.any(Number), expect.any(Boolean), "inter")
      populatedEtag = next.headers.get("etag")!
      expect(populatedEtag).not.toBe(emptyEtag)
    }
    cacheClear()
    const calls = vi.mocked(fetchCustomRatings).mock.calls.length
    expect((await request(populatedEtag)).status).toBe(304)
    expect(fetchCustomRatings).toHaveBeenCalledTimes(calls + 1)
  })

  it("returns 304 Not Modified when etag matches", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 42,
      mediaType: "movie",
      title: "Test 304",
      posterPath: "/poster.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      updatedAt: "2026-07-16T10:15:30.000Z",
    })

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    // First request — cache the etag
    const req1 = adminReq("http://localhost:3000/api/poster/movie/42")
    const res1 = await GET(req1, { params: Promise.resolve({ type: "movie", id: "42" }) })
    expect(res1.status).toBe(200)
    const etag = res1.headers.get("ETag")
    expect(etag).toBeTruthy()

    cacheClear() // Disabled provider preserves mapped early 304 even on a cache miss.
    // Second request with If-None-Match
    const req2 = adminReq("http://localhost:3000/api/poster/movie/42", {
      headers: { "If-None-Match": etag! },
    })
    const res2 = await GET(req2, { params: Promise.resolve({ type: "movie", id: "42" }) })
    expect(res2.status).toBe(304)
  })

  it("emits Server-Timing with render phases on the render path", async () => {
    const posterBuf = await imageBuffer("#202020", 500, 750)
    mockedGetById.mockResolvedValue({
      tmdbId: 43,
      mediaType: "movie",
      title: "Test Timing",
      posterPath: "/poster.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      updatedAt: "2026-07-16T10:15:30.000Z",
    })
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )
    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/43"), {
      params: Promise.resolve({ type: "movie", id: "43" }),
    })
    expect(res.status).toBe(200)
    const timing = res.headers.get("Server-Timing") ?? ""
    expect(timing).toMatch(/fetch;dur=\d+/)
    expect(timing).toMatch(/prep;dur=\d+/)
    expect(timing).toMatch(/composite;dur=\d+/)
    expect(timing).toMatch(/preflight;dur=\d+/)
    expect(timing).toMatch(/queue;dur=\d+/)
    expect(timing).toMatch(/total;dur=\d+/)
  })

  it("handles IMDB ID (tt...) resolution to TMDB ID", async () => {
    const { resolveImdbToTmdb } = await import("@/lib/imdb-resolver")
    const mockedResolve = vi.mocked(resolveImdbToTmdb)
    mockedResolve.mockResolvedValue(42)

    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 42,
      mediaType: "movie",
      title: "From IMDB",
      posterPath: "/poster.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      updatedAt: "2026-07-16T10:15:30.000Z",
    })

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    const req = adminReq("http://localhost:3000/api/poster/movie/tt1234567")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "tt1234567" }) })
    expect(res.status).toBe(200)
  })

  it("unwraps an episode id (tt…:S:E) to the title's IMDb id before resolving", async () => {
    const { resolveImdbToTmdb } = await import("@/lib/imdb-resolver")
    const mockedResolve = vi.mocked(resolveImdbToTmdb)
    mockedResolve.mockClear()
    mockedResolve.mockResolvedValue(42)
    mockedGetById.mockResolvedValue({
      tmdbId: 42, mediaType: "movie", title: "Wrapped", posterPath: "/poster.jpg", logoPath: null,
      originalPosterPath: null, language: "it", updatedAt: "2026-07-16T10:15:30.000Z",
    })
    const posterBuf = await imageBuffer("#101010", 500, 750)
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(posterBuf), {
      headers: { "content-type": "image/png" },
    }))
    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/tt1234567:1:2"), {
      params: Promise.resolve({ type: "movie", id: "tt1234567:1:2" }),
    })
    expect(res.status).toBe(200)
    expect(mockedResolve.mock.calls[0]?.slice(0, 2)).toEqual(["tt1234567", "movie"])
  })

  it("renders with the media type the IMDb find reports, not the requested one", async () => {
    const { resolveImdbToTmdb } = await import("@/lib/imdb-resolver")
    vi.mocked(resolveImdbToTmdb).mockImplementation(async (_id, _type, _key, opts) => {
      opts?.onType?.("tv")
      return 42
    })
    mockedGetById.mockClear()
    mockedGetById.mockResolvedValue({
      tmdbId: 42, mediaType: "tv", title: "Series", posterPath: "/poster.jpg", logoPath: null,
      originalPosterPath: null, language: "it", updatedAt: "2026-07-16T10:15:30.000Z",
    })
    const posterBuf = await imageBuffer("#101010", 500, 750)
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(posterBuf), {
      headers: { "content-type": "image/png" },
    }))
    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/tt7654321"), {
      params: Promise.resolve({ type: "movie", id: "tt7654321" }),
    })
    expect(res.status).toBe(200)
    expect(mockedGetById).toHaveBeenCalledWith("tv", 42, null)
  })

  it("preserves the path IMDb ID for the custom provider without externalIds", async () => {
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENABLED", "true")
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENDPOINT", "https://example.com/{imdbId}")
    mockedGetExternalIds.mockClear()
    const { resolveImdbToTmdb } = await import("@/lib/imdb-resolver")
    vi.mocked(resolveImdbToTmdb).mockResolvedValue(98770)
    mockedGetById.mockResolvedValue({
      tmdbId: 98770, mediaType: "movie", title: "TT path", posterPath: "/tt-path.jpg",
      logoPath: null, originalPosterPath: null, language: "it", showBadges: false,
      rankingBadges: false, updatedAt: "2026-09-12T00:00:00.000Z",
    })
    const poster = await imageBuffer("#101010", 500, 750)
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/tt1375666"), {
      params: Promise.resolve({ type: "movie", id: "tt1375666" }),
    })
    expect(res.status).toBe(200)
    expect(fetchCustomRatings).toHaveBeenCalledWith("tt1375666", expect.objectContaining({ enabled: true }), expect.any(AbortSignal))
    expect(mockedGetExternalIds).not.toHaveBeenCalled()
  })

  it("uses the saved mapping imdbId without externalIds fallback", async () => {
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENABLED", "true")
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENDPOINT", "https://example.com/{imdbId}")
    mockedGetExternalIds.mockClear()
    mockedGetById.mockResolvedValue({
      tmdbId: 98771, mediaType: "movie", title: "Mapped imdb", posterPath: "/mapped-imdb.jpg",
      logoPath: null, originalPosterPath: null, language: "it", showBadges: false,
      rankingBadges: false, imdbId: "tt1375666", updatedAt: "2026-09-12T00:00:00.000Z",
    })
    const poster = await imageBuffer("#101010", 500, 750)
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/98771"), {
      params: Promise.resolve({ type: "movie", id: "98771" }),
    })
    expect(res.status).toBe(200)
    expect(fetchCustomRatings).toHaveBeenCalledWith("tt1375666", expect.objectContaining({ enabled: true }), expect.any(AbortSignal))
    expect(mockedGetExternalIds).not.toHaveBeenCalled()
  })

  it("normalizes series/tv media type", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 10,
      mediaType: "tv",
      title: "Series Test",
      posterPath: "/poster.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      updatedAt: "2026-07-16T10:15:30.000Z",
    })

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    const req = adminReq("http://localhost:3000/api/poster/series/10")
    const res = await GET(req, { params: Promise.resolve({ type: "series", id: "10" }) })
    expect(res.status).toBe(200)
  })

  it("includes version param in preview response", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 10,
      mediaType: "movie",
      title: "Preview",
      posterPath: "/poster.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      updatedAt: "2026-07-16T10:15:30.000Z",
    })

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    const req = adminReq(`http://localhost:3000/api/poster/movie/10?preview=1`)
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "10" }) })
    expect(res.status).toBe(200)
    // Preview should have no-cache
    expect(res.headers.get("Cache-Control")).toContain("no-cache")
  })

  it("handles auto-rotate when mapping has rotation state", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 10,
      mediaType: "movie",
      title: "Rotating",
      posterPath: "/current.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      updatedAt: "2026-07-16T10:15:30.000Z",
      cleanPosters: ["/current.jpg", "/next.jpg"],
      cleanPosterIndex: 0,
    })

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      const body = url.includes("/next.jpg") ? await imageBuffer("#202020", 500, 750) : posterBuf
      return new Response(new Uint8Array(body), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })

    const req = adminReq("http://localhost:3000/api/poster/movie/10")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "10" }) })
    expect(res.status).toBe(200)
  })

  it("uses the animerank query param as anime rank override (preview WYSIWYG)", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 42,
      title: "Test Anime",
      genres: [{ id: 16, name: "Animation" }],
      vote_average: 8.0,
      vote_count: 100,
      original_language: "ja",
      first_air_date: "2020-01-01",
      type: "scripted",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 42,
      posters: [
        { file_path: "/anime-clean.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt0000042" })

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    mockedFetchMDBList.mockClear()
    const req = adminReq("http://localhost:3000/api/poster/tv/42?animerank=5&debug=1")
    const res = await GET(req, { params: Promise.resolve({ type: "tv", id: "42" }) })

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.rankings.anime).toBe(5)
    // L'override evita il fetch MDBList (la preview non porta chiavi)
    expect(mockedFetchMDBList).not.toHaveBeenCalled()
  })

  it("falls back to the saved mapping animeRank when no key/animerank is available", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 42,
      mediaType: "tv",
      title: "Saved Anime",
      posterPath: "/saved-anime.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      showBadges: true,
      rankingBadges: true,
      badgeRank: 3,
      badgeLabel: "Anime",
      animeRank: 3,
      updatedAt: "2026-07-16T10:15:30.000Z",
    } as never)

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    // Senza profilo né animerank (poster salvato su Stremio): il fetch MDBList
    // keyless fallisce (503 in produzione) e si usa il rank salvato nel mapping.
    // Il mock qui RIFIUTA per simulare il failure (una resolve [] sarebbe una
    // miss genuina → niente fallback, vedi test sotto).
    mockedFetchMDBList.mockRejectedValueOnce(new Error("MDBList 503"))
    const req = adminReq("http://localhost:3000/api/poster/tv/42?debug=1")
    const res = await GET(req, { params: Promise.resolve({ type: "tv", id: "42" }) })

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.rankings.anime).toBe(3)
    expect(body.badge.computed.badge).toMatchObject({ type: "rank", label: "Anime", rank: 3 })
  })

  it("does NOT resurrect a stale mapping animeRank on genuine chart miss", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 42,
      mediaType: "tv",
      title: "Saved Anime",
      posterPath: "/saved-anime.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      showBadges: true,
      rankingBadges: true,
      badgeRank: 3,
      badgeLabel: "Anime",
      animeRank: 3,
      updatedAt: "2026-07-16T10:15:30.000Z",
    } as never)

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    // fetchMDBList riuscito ma titolo fuori chart ([]) → miss genuina: niente
    // fallback al rank salvato.
    mockedFetchMDBList.mockResolvedValueOnce([])
    const req = adminReq("http://localhost:3000/api/poster/tv/42?debug=1")
    const res = await GET(req, { params: Promise.resolve({ type: "tv", id: "42" }) })

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.rankings.anime).toBeNull()
    expect(body.badge.computed.badge?.rank).not.toBe(3)
  })

  it("does NOT resurrect a stale mapping trend rank on genuine JustWatch miss (The Boys case)", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    // The Boys salvata quando era top 15, oggi fuori dalla chart JW.
    mockedGetById.mockResolvedValue({
      tmdbId: 76479,
      mediaType: "tv",
      title: "The Boys",
      posterPath: "/the-boys.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      showBadges: true,
      rankingBadges: true,
      badgeRank: 15,
      badgeLabel: "Serie",
      trendRank: 15,
      updatedAt: "2026-07-16T10:15:30.000Z",
    } as never)

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    // getJWRankings riuscito ma senza il titolo → miss genuina.
    mockedGetJWRankings.mockResolvedValueOnce([])
    const req = adminReq("http://localhost:3000/api/poster/tv/76479?debug=1")
    const res = await GET(req, { params: Promise.resolve({ type: "tv", id: "76479" }) })

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.rankings.justwatch).toBeNull()
    expect(body.rankings.finalRank).toBeNull()
    expect(body.badge.computed.badge?.rank).not.toBe(15)
  })

  it("falls back to the saved mapping trend rank when the JustWatch fetch fails", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 76479,
      mediaType: "tv",
      title: "The Boys",
      posterPath: "/the-boys.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      showBadges: true,
      rankingBadges: true,
      badgeRank: 15,
      badgeLabel: "Serie",
      trendRank: 15,
      updatedAt: "2026-07-16T10:15:30.000Z",
    } as never)

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    // Fetch fallito (outage) → degraded esplicito col rank salvato.
    mockedGetJWRankings.mockRejectedValueOnce(new Error("JW down"))
    const req = adminReq("http://localhost:3000/api/poster/tv/76479?debug=1")
    const res = await GET(req, { params: Promise.resolve({ type: "tv", id: "76479" }) })

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.rankings.finalRank).toBe(15)
    expect(body.badge.computed.badge).toMatchObject({ type: "rank", rank: 15 })
  })

  it("does NOT badge an official JW rank past the Top-20 window (21 -> none, never clamped)", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 76479,
      mediaType: "tv",
      title: "The Boys",
      posterPath: "/the-boys.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      showBadges: true,
      rankingBadges: true,
      updatedAt: "2026-07-16T10:15:30.000Z",
    } as never)

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    // 19 official rows 1..19 plus the title at official rank 21 (shifted
    // out by overfetch filtering): the window is full but the title is
    // outside the Top 20, so no badge.
    const rows: Array<{ tmdbId: number; imdbId: string | null; rank: number; title: string }> =
      Array.from({ length: 19 }, (_, i) => ({ tmdbId: 9000 + i, imdbId: null, rank: i + 1, title: `Other ${i}` }))
    rows.push({ tmdbId: 76479, imdbId: "tt1542876", rank: 21, title: "The Boys" })
    mockedGetJWRankings.mockResolvedValueOnce(rows)
    const req = adminReq("http://localhost:3000/api/poster/tv/76479?debug=1")
    const res = await GET(req, { params: Promise.resolve({ type: "tv", id: "76479" }) })

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.rankings.justwatch).toBeNull()
    expect(body.rankings.finalRank).toBeNull()
    expect(body.badge.computed.badge?.type).not.toBe("rank")
  })

  it("still badges an official JW rank 20 (window boundary)", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 76479,
      mediaType: "tv",
      title: "The Boys",
      posterPath: "/the-boys.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      showBadges: true,
      rankingBadges: true,
      updatedAt: "2026-07-16T10:15:30.000Z",
    } as never)

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    const rows: Array<{ tmdbId: number; imdbId: string | null; rank: number; title: string }> =
      Array.from({ length: 19 }, (_, i) => ({ tmdbId: 9000 + i, imdbId: null, rank: i + 1, title: `Other ${i}` }))
    rows.push({ tmdbId: 76479, imdbId: "tt1542876", rank: 20, title: "The Boys" })
    mockedGetJWRankings.mockResolvedValueOnce(rows)
    const req = adminReq("http://localhost:3000/api/poster/tv/76479?debug=1")
    const res = await GET(req, { params: Promise.resolve({ type: "tv", id: "76479" }) })

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.rankings.justwatch).toBe(20)
    expect(body.rankings.finalRank).toBe(20)
    expect(body.badge.computed.badge).toMatchObject({ type: "rank", rank: 20 })
  })

  it("manual rank=25 wins over everything (explicit override preserved)", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 76479,
      mediaType: "tv",
      title: "The Boys",
      posterPath: "/the-boys.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      showBadges: true,
      rankingBadges: true,
      updatedAt: "2026-07-16T10:15:30.000Z",
    } as never)

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    // Genuine JW miss, but the explicit manual override still badges 25.
    mockedGetJWRankings.mockResolvedValueOnce([])
    const req = adminReq("http://localhost:3000/api/poster/tv/76479?debug=1&rank=25")
    const res = await GET(req, { params: Promise.resolve({ type: "tv", id: "76479" }) })

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.rankings.justwatch).toBeNull()
    expect(body.rankings.finalRank).toBe(25)
    expect(body.badge.computed.badge).toMatchObject({ type: "rank", rank: 25 })
  })

  it("does NOT resurrect a saved mapping rank past the Top-20 window on cold failure (482 -> none)", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 76479,
      mediaType: "tv",
      title: "The Boys",
      posterPath: "/the-boys.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      showBadges: true,
      rankingBadges: true,
      badgeRank: 482,
      badgeLabel: "Serie",
      trendRank: 482,
      updatedAt: "2026-07-16T10:15:30.000Z",
    } as never)

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    // Failed fetch (outage): the saved-rank fallback stays capped at the
    // automatic window — a stale platform/custom rank never resurrects.
    mockedGetJWRankings.mockRejectedValueOnce(new Error("JW down"))
    const req = adminReq("http://localhost:3000/api/poster/tv/76479?debug=1")
    const res = await GET(req, { params: Promise.resolve({ type: "tv", id: "76479" }) })

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.rankings.justwatch).toBeNull()
    expect(body.rankings.finalRank).toBeNull()
    expect(body.badge.computed.badge?.type).not.toBe("rank")
  })

  it("respects netLogo query param over mapping for networkLogo", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue({
      tmdbId: 76479,
      mediaType: "tv",
      title: "The Boys",
      posterPath: "/the-boys.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      networkLogo: false,
      updatedAt: "2026-07-16T10:15:30.000Z",
    } as never)

    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    // With netLogo=1, it should override mapping's networkLogo: false
    const reqOn = adminReq("http://localhost:3000/api/poster/tv/76479?debug=1&netLogo=1")
    const resOn = await GET(reqOn, { params: Promise.resolve({ type: "tv", id: "76479" }) })
    expect(resOn.status).toBe(200)
    const bodyOn = await resOn.json()
    expect(bodyOn.logos.networkLogo).toBe(true)

    // Without netLogo query param, it respects mapping's networkLogo: false
    const reqDefault = adminReq("http://localhost:3000/api/poster/tv/76479?debug=1")
    const resDefault = await GET(reqDefault, { params: Promise.resolve({ type: "tv", id: "76479" }) })
    expect(resDefault.status).toBe(200)
    const bodyDefault = await resDefault.json()
    expect(bodyDefault.logos.networkLogo).toBe(false)
  })

  it("queries JustWatch rankings with the requested region and localized language", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)

    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 76479,
      title: "The Boys",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 8.5,
      original_language: "en",
    } as never)
    mockedGetImages.mockResolvedValue({
      posters: [{ file_path: "/the-boys.jpg", vote_average: 9, width: 500, height: 750, iso_639_1: "fr" }],
      logos: [],
      backdrops: [],
    } as never)

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    mockedGetJWRankings.mockResolvedValue([])

    // Explicit region=FR
    const reqFr = adminReq("http://localhost:3000/api/poster/tv/76479?debug=1&region=FR")
    await GET(reqFr, { params: Promise.resolve({ type: "tv", id: "76479" }) })

    // R3: la route passa anche il signal del watchdog (6° arg) — allo scatto
    // della deadline il fetch JW abortisce invece di restare zombie.
    // Cycle-floor (fixed chart cycles, 7° arg): in-slot freshness bound.
    // Strict chart-cycle fetch (8° arg true): transport failure throws, so a
    // JW outage can never publish as a genuine empty snapshot.
    expect(mockedGetJWRankings).toHaveBeenCalledWith("SHOW", "FR", 20, undefined, "fr-FR", expect.any(AbortSignal), expect.any(Number), true)

    mockedGetJWRankings.mockClear()
    cacheClear()
    __resetTMDBSessionCache()

    // Lang fallback: lang=de -> region DE, de-DE
    const reqDe = adminReq("http://localhost:3000/api/poster/tv/76479?debug=1&lang=de")
    await GET(reqDe, { params: Promise.resolve({ type: "tv", id: "76479" }) })

    expect(mockedGetJWRankings).toHaveBeenCalledWith("SHOW", "DE", 20, undefined, "de-DE", expect.any(AbortSignal), expect.any(Number), true)
  })

  it("serves ephemeral Cache-Control (120s, no immutable) when quality times out", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 42,
      title: "Test Movie",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.5,
      vote_count: 100,
      original_language: "en",
      release_date: "2024-01-15",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 42,
      posters: [
        { file_path: "/clean.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt1234567" })
    vi.mocked(resolveStreamQuality).mockResolvedValue({ quality: null, status: "timeout", source: "torrentio" })
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    const req = adminReq("http://localhost:3000/api/poster/movie/42")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })

    expect(res.status).toBe(200)
    const cc = res.headers.get("Cache-Control") ?? ""
    expect(cc).toContain("max-age=120")
    expect(cc).not.toContain("immutable")
    expect(cc).not.toContain("max-age=31536000")
  })

  it("serves ephemeral Cache-Control (120s, no immutable) when the director lookup failed", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    cacheClear()
    __resetTMDBSessionCache()
    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 42,
      title: "Test Movie",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.5,
      vote_count: 100,
      original_language: "en",
      release_date: "2024-01-15",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 42,
      posters: [
        { file_path: "/clean.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt1234567" })
    // Qualità resolved: isola l'effimero al solo regista non letto.
    vi.mocked(resolveStreamQuality).mockResolvedValue({ quality: "HD", status: "resolved", source: "torrentio", rawTokens: [] })
    vi.mocked(fetchTitleFacts).mockResolvedValue({ awards: [], nominations: [], studios: [], director: null, degraded: true })
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    const req = adminReq("http://localhost:3000/api/poster/movie/42")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })

    expect(res.status).toBe(200)
    const cc = res.headers.get("Cache-Control") ?? ""
    expect(cc).toContain("max-age=120")
    expect(cc).not.toContain("immutable")
    expect(cc).not.toContain("max-age=31536000")

    // debug=1 espone lo stato del regista (degraded).
    cacheClear()
    __resetTMDBSessionCache()
    const reqDbg = adminReq("http://localhost:3000/api/poster/movie/42?debug=1")
    const resDbg = await GET(reqDbg, { params: Promise.resolve({ type: "movie", id: "42" }) })
    expect(resDbg.status).toBe(200)
    const body = await resDbg.json()
    expect(body.wikidata.degraded).toBe(true)

    vi.mocked(fetchTitleFacts).mockResolvedValue({ awards: [], nominations: [], studios: [], director: null })
  })

  it("serves ephemeral Cache-Control (120s, no immutable) when TMDB keywords could not be read", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    cacheClear()
    __resetTMDBSessionCache()
    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 42,
      title: "Test Movie",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.5,
      vote_count: 100,
      original_language: "en",
      release_date: "2024-01-15",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 42,
      posters: [
        { file_path: "/clean.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt1234567" })
    // Qualità resolved: isola l'effimero alle sole parole chiave non lette.
    vi.mocked(resolveStreamQuality).mockResolvedValue({ quality: "HD", status: "resolved", source: "torrentio", rawTokens: [] })
    vi.mocked(getKeywords).mockRejectedValueOnce(new Error("TMDB fetch failed: 503"))
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    const req = adminReq("http://localhost:3000/api/poster/movie/42?api_key=test-key")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })

    expect(res.status).toBe(200)
    const cc = res.headers.get("Cache-Control") ?? ""
    expect(cc).toContain("max-age=120")
    expect(cc).not.toContain("immutable")
    expect(cc).not.toContain("max-age=31536000")
  })

  it("exposes quality status/source, logo selection and cache state in debug=1", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 42,
      title: "Test Movie",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.5,
      vote_count: 100,
      original_language: "en",
      release_date: "2024-01-15",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 42,
      posters: [
        { file_path: "/clean.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [
        { file_path: "/logo.png", iso_639_1: "en", vote_average: 0, vote_count: 0, width: 220, height: 80, aspect_ratio: 2.75 },
      ],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt1234567" })
    vi.mocked(resolveStreamQuality).mockResolvedValue({ quality: "4K", status: "resolved", source: "torrentio", rawTokens: ["4k"] })
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    const req = adminReq("http://localhost:3000/api/poster/movie/42?debug=1")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "42" }) })

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.quality).toMatchObject({ value: "4K", source: "torrentio", status: "resolved", rawTokens: ["4k"] })
    expect(body.logoSelection.requestedLang).toBe("it")
    expect(body.logoSelection.usedLang).toBe("en")
    expect(body.cache.hit).toBe(false)
    expect(body.meta.mappingId).toBeNull()
  })

  it("derives fallback language from region when lang query param is absent", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    mockedGetById.mockResolvedValue(null)
    mockedGetDetails.mockResolvedValue({
      id: 43,
      title: "Test Movie US",
      genres: [{ id: 18, name: "Drama" }],
      vote_average: 7.5,
      vote_count: 100,
      original_language: "en",
      release_date: "2024-01-15",
      production_companies: [],
    })
    mockedGetImages.mockResolvedValue({
      id: 43,
      posters: [
        { file_path: "/clean2.jpg", iso_639_1: null, vote_average: 8.0, vote_count: 100, width: 500, height: 750, aspect_ratio: 0.667 },
      ],
      logos: [
        { file_path: "/logo2.png", iso_639_1: "en", vote_average: 0, vote_count: 0, width: 220, height: 80, aspect_ratio: 2.75 },
      ],
      backdrops: [],
    })
    mockedGetExternalIds.mockResolvedValue({ imdb_id: "tt7654321" })
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
      }),
    )

    const req = adminReq("http://localhost:3000/api/poster/movie/43?debug=1&region=US")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "43" }) })

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.logoSelection.requestedLang).toBe("en")
  })
})

describe("GET /api/poster/[type]/[id] con alias IMDb manuale", () => {
  const mockedGetImdbAlias = vi.mocked(getImdbAlias)
  const mockedGetAll = vi.mocked(getAll)
  const mockedResolveImdbToTmdb = vi.mocked(resolveImdbToTmdb)

  beforeEach(() => {
    vi.restoreAllMocks()
    mockedGetImdbAlias.mockReset().mockResolvedValue(null)
    mockedGetAll.mockReset().mockResolvedValue([])
    mockedGetById.mockReset().mockResolvedValue(null)
    mockedResolveImdbToTmdb.mockReset().mockResolvedValue(null)
    vi.mocked(fetchCustomRatings).mockReset().mockResolvedValue([])
    vi.mocked(fetchAggregatedRating).mockReset().mockResolvedValue(null)
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENABLED", "false")
  })

  afterEach(() => {
    cacheClear()
    __resetTMDBSessionCache()
  })

  it("l'alias vince sul /find e aggancia il mapping salvato", async () => {
    mockedGetImdbAlias.mockResolvedValue({ imdbId: "tt13207736", mediaType: "tv", tmdbId: 299939 })
    // Il /find direbbe un altro id: non deve essere consultato proprio.
    mockedResolveImdbToTmdb.mockResolvedValue(111111)
    mockedGetById.mockImplementation(async (type, id) =>
      type === "tv" && id === 299939
        ? {
            tmdbId: 299939, mediaType: "tv", title: "Monster: Lizzie Borden",
            posterPath: "/lizzie.jpg", logoPath: null, originalPosterPath: null,
            language: "it", showBadges: false, rankingBadges: false,
            updatedAt: "2026-09-20T00:00:00.000Z",
          }
        : null,
    )
    const poster = await imageBuffer("#101010", 500, 750)
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      expect(String(input)).toContain("/lizzie.jpg")
      return new Response(new Uint8Array(poster), {
        status: 200,
        headers: { "content-type": "image/png" },
      })
    })
    const res = await GET(
      adminReq("http://localhost:3000/api/poster/series/tt13207736"),
      { params: Promise.resolve({ type: "series", id: "tt13207736" }) },
    )
    expect(res.status).toBe(200)
    expect(mockedGetImdbAlias).toHaveBeenCalledWith("tt13207736", null)
    expect(mockedResolveImdbToTmdb).not.toHaveBeenCalled()
    expect(mockedGetById).toHaveBeenCalledWith("tv", 299939, null)
  })

  it("senza alias, fallback al /find invariato (tt ignoto → 400)", async () => {
    mockedGetImdbAlias.mockResolvedValue(null)
    mockedGetAll.mockResolvedValue([])
    mockedResolveImdbToTmdb.mockResolvedValue(null)
    const res = await GET(
      adminReq("http://localhost:3000/api/poster/series/tt0000000"),
      { params: Promise.resolve({ type: "series", id: "tt0000000" }) },
    )
    expect(res.status).toBe(400)
    expect(mockedResolveImdbToTmdb).toHaveBeenCalled()
  })

  it("reverse lookup: imdbId del mapping salvato vince sul /find", async () => {
    mockedGetImdbAlias.mockResolvedValue(null)
    mockedGetAll.mockResolvedValue([
      {
        tmdbId: 299939, mediaType: "tv", title: "Monster: Lizzie Borden",
        posterPath: "/lizzie.jpg", logoPath: null, originalPosterPath: null,
        language: "it", showBadges: false, rankingBadges: false,
        imdbId: "tt13207736", updatedAt: "2026-09-20T00:00:00.000Z",
      },
    ])
    // Il /find punterebbe allo stub franchise: non deve essere consultato.
    mockedResolveImdbToTmdb.mockResolvedValue(111111)
    mockedGetById.mockImplementation(async (type, id) =>
      type === "tv" && id === 299939
        ? {
            tmdbId: 299939, mediaType: "tv", title: "Monster: Lizzie Borden",
            posterPath: "/lizzie.jpg", logoPath: null, originalPosterPath: null,
            language: "it", showBadges: false, rankingBadges: false,
            imdbId: "tt13207736", updatedAt: "2026-09-20T00:00:00.000Z",
          }
        : null,
    )
    const poster = await imageBuffer("#101010", 500, 750)
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      expect(String(input)).toContain("/lizzie.jpg")
      return new Response(new Uint8Array(poster), {
        status: 200,
        headers: { "content-type": "image/png" },
      })
    })
    const res = await GET(
      adminReq("http://localhost:3000/api/poster/series/tt13207736"),
      { params: Promise.resolve({ type: "series", id: "tt13207736" }) },
    )
    expect(res.status).toBe(200)
    expect(mockedResolveImdbToTmdb).not.toHaveBeenCalled()
    expect(mockedGetById).toHaveBeenCalledWith("tv", 299939, null)
  })

  it("precedenza completa: alias > mapping.imdbId > /find", async () => {
    mockedGetImdbAlias.mockResolvedValue({ imdbId: "tt13207736", mediaType: "tv", tmdbId: 100 })
    mockedGetAll.mockResolvedValue([
      {
        tmdbId: 299939, mediaType: "tv", title: "Monster: Lizzie Borden",
        posterPath: "/lizzie.jpg", logoPath: null, originalPosterPath: null,
        language: "it", showBadges: false, rankingBadges: false,
        imdbId: "tt13207736", updatedAt: "2026-09-20T00:00:00.000Z",
      },
    ])
    mockedResolveImdbToTmdb.mockResolvedValue(111111)
    mockedGetById.mockImplementation(async (type, id) => ({
      tmdbId: id, mediaType: type, title: `T${id}`, posterPath: "/x.jpg",
      logoPath: null, originalPosterPath: null, language: "it",
      showBadges: false, rankingBadges: false,
      updatedAt: "2026-09-20T00:00:00.000Z",
    }))
    const poster = await imageBuffer("#101010", 500, 750)
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(new Uint8Array(poster), {
      status: 200,
      headers: { "content-type": "image/png" },
    }))
    const res = await GET(
      adminReq("http://localhost:3000/api/poster/series/tt13207736"),
      { params: Promise.resolve({ type: "series", id: "tt13207736" }) },
    )
    expect(res.status).toBe(200)
    expect(mockedGetById).toHaveBeenCalledWith("tv", 100, null)
    expect(mockedResolveImdbToTmdb).not.toHaveBeenCalled()
  })

  it("backfills genuine TMDB vote into the separate-ratings fetch on preview when MDBList is down", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    const { fetchAggregatedRating } = await import("@/lib/ratings")
    const mockedAggregatedRating = vi.mocked(fetchAggregatedRating)
    // MDBList down: nessun sources.
    mockedAggregatedRating.mockResolvedValue(null)
    mockedGetById.mockResolvedValue(null)
    // Voto TMDB genuino già in session cache (ramo non-mappato / tick precedenti).
    // Mandatory language key: the request below has neither lang nor mapping,
    // so the route reads in the region default language (it).
    setTMDBSessionCache("movie", 44, "it", {
      details: { id: 44, genres: [], vote_average: 7.5, vote_count: 100 },
    })
    mockedGetImages.mockResolvedValue({ id: 44, posters: [], logos: [], backdrops: [] })
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(posterBuf), {
      status: 200,
      headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
    }))
    const res = await GET(adminReq(
      "http://localhost:3000/api/poster/movie/44?poster=%2Fq.jpg&imdbId=tt0000044&sep=1&rsrc=tmdb&badges=1&ranking=0&preview=1&debug=1",
    ), { params: Promise.resolve({ type: "movie", id: "44" }) })
    expect(res.status).toBe(200)
    expect(mockedAggregatedRating).toHaveBeenCalled()
    const opts = mockedAggregatedRating.mock.calls[0][3] as { tmdbFallbackVote?: number }
    expect(opts.tmdbFallbackVote).toBe(7.5)
  })

  it("skips the TMDB backfill in the separate-ratings fetch without a genuine cached vote", async () => {
    const posterBuf = await imageBuffer("#101010", 500, 750)
    const { fetchAggregatedRating } = await import("@/lib/ratings")
    const mockedAggregatedRating = vi.mocked(fetchAggregatedRating)
    mockedAggregatedRating.mockResolvedValue(null)
    mockedGetById.mockResolvedValue(null)
    // Nessun details in session cache: niente backfill (come prima del fix).
    mockedGetImages.mockResolvedValue({ id: 44, posters: [], logos: [], backdrops: [] })
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(posterBuf), {
      status: 200,
      headers: { "content-type": "image/png", "content-length": String(posterBuf.length) },
    }))
    const res = await GET(adminReq(
      "http://localhost:3000/api/poster/movie/44?poster=%2Fq.jpg&imdbId=tt0000044&sep=1&rsrc=tmdb&badges=1&ranking=0&preview=1&debug=1",
    ), { params: Promise.resolve({ type: "movie", id: "44" }) })
    expect(res.status).toBe(200)
    expect(mockedAggregatedRating).toHaveBeenCalled()
    const opts = mockedAggregatedRating.mock.calls[0][3] as { tmdbFallbackVote?: number }
    expect(opts.tmdbFallbackVote).toBeUndefined()
  })
})

describe("invented user namespaces (v1.23.0)", () => {
  it("treats ?u= with no stored user as anonymous (global mapping, no separate key space)", async () => {
    vi.stubEnv("PICTORIUM_MULTI_USER", "1")
    vi.stubEnv("POSTERIUM_MULTI_USER", "1")
    const poster = await imageBuffer("#101010", 500, 750)
    const globalMapping = {
      tmdbId: 61091, mediaType: "movie" as const, title: "Global", posterPath: "/global.jpg",
      logoPath: null, originalPosterPath: null, language: "it", showBadges: false,
      rankingBadges: false, updatedAt: "2026-09-12T00:00:00.000Z",
    }
    // Globale sì, namespace no: senza downgrade la route leggerebbe il
    // namespace inventato (vuoto) invece del mapping globale.
    mockedGetById.mockImplementation(async (_t, _id, userId) => (userId ? null : globalMapping))
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    const invented = "00000000-0000-4000-8000-000000000000"
    const res = await GET(adminReq(`http://localhost:3000/api/poster/movie/61091?u=${invented}`), {
      params: Promise.resolve({ type: "movie", id: "61091" }),
    })
    expect(res.status).toBe(200)
    expect(mockedGetById).toHaveBeenCalledWith("movie", 61091, null)
  })
})


// Route admin fail-closed: le richieste di test presentano un ADMIN_TOKEN reale
// (le preview restano live, come nell'editor con sessione sbloccata).
const TEST_ADMIN_TOKEN = "route-tests-admin-token"
process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
const adminReq = (url: string, init?: { headers?: Record<string, string> }) =>
  new NextRequest(url, { ...init, headers: { ...(init?.headers ?? {}), "x-admin-token": TEST_ADMIN_TOKEN } })

describe("saved landscape backdrop on the portrait canvas (no centered band)", () => {
  async function centerPixel(buf: Buffer): Promise<[number, number, number]> {
    const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true })
    const x = Math.floor(info.width / 2)
    const y = Math.floor(info.height / 2)
    const i = (y * info.width + x) * info.channels
    return [data[i], data[i + 1], data[i + 2]]
  }

  function mapping(id: number, posterShape: "poster" | "landscape") {
    return {
      tmdbId: id,
      mediaType: "movie" as const,
      title: "Backdrop band guard",
      posterPath: "/portrait-base-band.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: "it",
      backdropPath: "/landscape-band.jpg",
      posterShape,
      showBadges: false,
      rankingBadges: false,
      updatedAt: "2026-11-05T10:00:00.000Z",
    }
  }

  it("portrait mapping with backdropPath renders the portrait base and never fetches the backdrop", async () => {
    const red = await imageBuffer("#c81e1e", 500, 750)
    const blue = await imageBuffer("#1e3ac8", 1920, 1080)
    const requestedUrls: string[] = []
    mockedGetById.mockResolvedValue(mapping(62001, "poster"))
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      const body = url.includes("/landscape-band.jpg") ? blue : red
      return new Response(new Uint8Array(body), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })

    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/62001?rv=81&mv=1790000000001"), {
      params: Promise.resolve({ type: "movie", id: "62001" }),
    })

    expect(res.status).toBe(200)
    // The portrait canvas has no backdrop layer, so the fetch is pointless.
    expect(requestedUrls.some((url) => url.includes("/landscape-band.jpg"))).toBe(false)
    const [r, , b] = await centerPixel(Buffer.from(await res.arrayBuffer()))
    // Center (y=375) is inside the historical 16:9 band (y 235..516): the
    // portrait base must stay full-bleed red, never the blue band.
    expect(r).toBeGreaterThan(120)
    expect(r).toBeGreaterThan(b + 40)
  })

  it("landscape mapping still uses the saved backdrop as the base (regression)", async () => {
    const red = await imageBuffer("#c81e1e", 500, 750)
    const blue = await imageBuffer("#1e3ac8", 1920, 1080)
    const requestedUrls: string[] = []
    mockedGetById.mockResolvedValue(mapping(62002, "landscape"))
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      const body = url.includes("/landscape-band.jpg") ? blue : red
      return new Response(new Uint8Array(body), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })

    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/62002?rv=81&mv=1790000000002"), {
      params: Promise.resolve({ type: "movie", id: "62002" }),
    })

    expect(res.status).toBe(200)
    expect(requestedUrls.some((url) => url.includes("/landscape-band.jpg"))).toBe(true)
    const [r, , b] = await centerPixel(Buffer.from(await res.arrayBuffer()))
    expect(b).toBeGreaterThan(120)
    expect(b).toBeGreaterThan(r + 40)
  })

  it("explicit shape=poster overrides a saved landscape mapping (forced portrait contract)", async () => {
    // Dual-format / per-catalog poster override transport: the URL carries
    // `shape=poster` so the renderer resolves the portrait deterministically,
    // even though the saved mapping's last shape is landscape.
    const red = await imageBuffer("#c81e1e", 500, 750)
    const blue = await imageBuffer("#1e3ac8", 1920, 1080)
    const requestedUrls: string[] = []
    mockedGetById.mockResolvedValue(mapping(62003, "landscape"))
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      const body = url.includes("/landscape-band.jpg") ? blue : red
      return new Response(new Uint8Array(body), {
        status: 200,
        headers: { "content-type": "image/png", "content-length": String(body.length) },
      })
    })

    const res = await GET(adminReq("http://localhost:3000/api/poster/movie/62003?rv=81&mv=1790000000003&shape=poster"), {
      params: Promise.resolve({ type: "movie", id: "62003" }),
    })

    expect(res.status).toBe(200)
    // Explicit portrait resolves the portrait base: the landscape band is
    // never fetched, and the center pixel stays the red portrait base.
    expect(requestedUrls.some((url) => url.includes("/landscape-band.jpg"))).toBe(false)
    const [r, , b] = await centerPixel(Buffer.from(await res.arrayBuffer()))
    expect(r).toBeGreaterThan(120)
    expect(r).toBeGreaterThan(b + 40)
  })
})
