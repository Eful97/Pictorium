import sharp from "sharp"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET } from "@/app/api/poster/[type]/[id]/route"
import { getAll, getById, getImdbAlias } from "@/lib/store"
import { getDetails, getDetailsWithExternalIds, getImages, getExternalIds } from "@/lib/tmdb"
import { fetchAggregatedRating } from "@/lib/ratings"
import { cacheClear } from "@/lib/cache"
import { __resetTMDBSessionCache } from "@/lib/tmdb-session-cache"
import { getServerDefaults, getServerDefaultsChecked } from "@/lib/server-defaults"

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

vi.mock("@/lib/imdb-resolver", () => ({
  resolveImdbToTmdb: vi.fn(async () => null),
}))

interface LangData {
  title: string
  genre: string
  vote: number
  poster: string
  logo: string
  backdrop: string
}

const LANG: Record<string, LangData> = {
  it: { title: "Titolo Italiano", genre: "Dramma", vote: 7.1, poster: "/clean-it.jpg", logo: "/it-logo.png", backdrop: "/bd-it.jpg" },
  fr: { title: "Titre Francais", genre: "Drame", vote: 8.3, poster: "/clean-fr.jpg", logo: "/fr-logo.png", backdrop: "/bd-fr.jpg" },
  vi: { title: "Vietnamese title", genre: "Chính kịch", vote: 7.1, poster: "/clean-vi.jpg", logo: "/vi-logo.png", backdrop: "/bd-vi.jpg" },
}

function detailsFor(lang: string, id: number) {
  const d = LANG[lang] ?? LANG.it
  return {
    id,
    title: d.title,
    genres: [{ id: 18, name: d.genre }],
    vote_average: d.vote,
    vote_count: 100,
    original_language: "en",
    backdrop_path: d.backdrop,
    release_date: "2024-03-01",
    status: "Released",
    number_of_seasons: null,
    networks: [],
    production_companies: [],
  }
}

function imagesFor(languages: string, id: number) {
  const lang = languages.split(",")[0] || "it"
  const d = LANG[lang] ?? LANG.it
  return {
    id,
    posters: [{ file_path: d.poster, iso_639_1: null, vote_average: 8, vote_count: 10, width: 500, height: 750, aspect_ratio: 0.667 }],
    logos: [{ file_path: d.logo, iso_639_1: lang, vote_average: 0, vote_count: 0, width: 400, height: 200, aspect_ratio: 2 }],
    backdrops: [],
  }
}

vi.mock("@/lib/tmdb", () => ({
  getDetails: vi.fn(async (mediaType: string, tmdbId: number, language = "it-IT") => detailsFor(language.slice(0, 2), tmdbId)),
  getDetailsWithExternalIds: vi.fn(async (mediaType: string, tmdbId: number, language = "it-IT") => ({
    ...detailsFor(language.slice(0, 2), tmdbId),
    external_ids: { imdb_id: null, tvdb_id: null, wikidata_id: null },
  })),
  getImages: vi.fn(async (mediaType: string, tmdbId: number, languages = "en,null") => imagesFor(languages, tmdbId)),
  getExternalIds: vi.fn(async () => ({ imdb_id: null })),
  getKeywords: vi.fn(async () => []),
  resolveRequestApiKey: vi.fn((req: { nextUrl?: { searchParams: URLSearchParams } }) => req.nextUrl?.searchParams.get("api_key") || undefined),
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

const mockedGetDetailsWithExternalIds = vi.mocked(getDetailsWithExternalIds)
const mockedGetImages = vi.mocked(getImages)
const mockedGetDetails = vi.mocked(getDetails)

async function imageBuffer(): Promise<Buffer> {
  return sharp({ create: { width: 500, height: 750, channels: 4, background: "#101010" } }).png().toBuffer()
}

function autoUrl(id: number, lang: string): string {
  return `http://localhost:3000/api/poster/movie/${id}?api_key=k&lang=${lang}&logoFit=0&debug=1`
}

async function getDebug(url: string) {
  const res = await GET(new NextRequest(url), { params: Promise.resolve({ type: "movie", id: url.match(/\/movie\/(\d+)/)?.[1] ?? "0" }) })
  expect(res.status).toBe(200)
  return res.json()
}

describe("GET /api/poster session cache language isolation (Phase 2)", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    // vi.restoreAllMocks() does not clear history of the vi.mock() factory
    // fns: reset per-test counts so A->B->A assertions are isolated.
    mockedGetDetailsWithExternalIds.mockClear()
    mockedGetImages.mockClear()
    mockedGetDetails.mockClear()
    vi.mocked(fetchAggregatedRating).mockReset().mockResolvedValue(null)
    cacheClear()
    __resetTMDBSessionCache()
  })

  afterEach(() => {
    cacheClear()
    __resetTMDBSessionCache()
    vi.unstubAllGlobals()
  })

  it("A(it) -> B(fr): the second language renders its own data, not a stale hit", async () => {
    const poster = await imageBuffer()
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    vi.mocked(getAll).mockResolvedValue([])
    vi.mocked(getById).mockResolvedValue(null)
    vi.mocked(getImdbAlias).mockResolvedValue(null)
    vi.mocked(getExternalIds).mockResolvedValue({ imdb_id: null })

    const first = await getDebug(autoUrl(777, "it"))
    expect(first.images.poster).toBe("/clean-it.jpg")
    expect(first.images.logo).toBe("/it-logo.png")
    expect(first.logoSelection.requestedLang).toBe("it")
    expect(first.logoSelection.usedLang).toBe("it")
    expect(first.genre.name).toBe("Dramma")
    expect(first.vote.average).toBe(7.1)
    expect(mockedGetDetailsWithExternalIds).toHaveBeenCalledTimes(1)
    expect(mockedGetImages).toHaveBeenCalledTimes(1)

    // Same process, session cache populated by the IT request: FR must refetch.
    const second = await getDebug(autoUrl(777, "fr"))
    expect(second.images.poster).toBe("/clean-fr.jpg")
    expect(second.images.logo).toBe("/fr-logo.png")
    expect(second.logoSelection.requestedLang).toBe("fr")
    expect(second.logoSelection.usedLang).toBe("fr")
    expect(second.genre.name).toBe("Drame")
    expect(second.vote.average).toBe(8.3)
    expect(mockedGetDetailsWithExternalIds).toHaveBeenCalledTimes(2)
    expect(mockedGetImages).toHaveBeenCalledTimes(2)
  })

  it("B(fr) -> A(it): the first language is reused without refetch", async () => {
    const poster = await imageBuffer()
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    vi.mocked(getAll).mockResolvedValue([])
    vi.mocked(getById).mockResolvedValue(null)
    vi.mocked(getImdbAlias).mockResolvedValue(null)
    vi.mocked(getExternalIds).mockResolvedValue({ imdb_id: null })

    await getDebug(autoUrl(777, "it"))
    await getDebug(autoUrl(777, "fr"))
    expect(mockedGetDetailsWithExternalIds).toHaveBeenCalledTimes(2)

    // Poster runtime cache cleared, session cache kept: IT must be a session hit.
    cacheClear()
    const back = await getDebug(autoUrl(777, "it"))
    expect(back.images.poster).toBe("/clean-it.jpg")
    expect(back.vote.average).toBe(7.1)
    expect(mockedGetDetailsWithExternalIds).toHaveBeenCalledTimes(2)
    expect(mockedGetImages).toHaveBeenCalledTimes(2)

    // Repeated same-language request: still a hit.
    cacheClear()
    const again = await getDebug(autoUrl(777, "fr"))
    expect(again.images.poster).toBe("/clean-fr.jpg")
    expect(mockedGetDetailsWithExternalIds).toHaveBeenCalledTimes(2)
    expect(mockedGetImages).toHaveBeenCalledTimes(2)
  })

  it("localizes a saved genre when the explicit poster language changes", async () => {
    const poster = await imageBuffer()
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    vi.mocked(getById).mockResolvedValue({
      tmdbId: 778, mediaType: "movie", title: "Saved poster",
      posterPath: "/m778.jpg", logoPath: null, originalPosterPath: null,
      language: null, genreName: "Dramma", showBadges: true, rankingBadges: false,
      updatedAt: "2026-09-20T00:00:00.000Z",
    })
    vi.mocked(getImdbAlias).mockResolvedValue(null)
    expect((await getDebug(autoUrl(778, "fr"))).genre.name).toBe("Drame")
    const calls = mockedGetDetails.mock.calls.length
    cacheClear()
    expect((await getDebug(autoUrl(778, "fr"))).genre.name).toBe("Drame")
    expect(mockedGetDetails).toHaveBeenCalledTimes(calls)
    expect((await getDebug(autoUrl(778, "it"))).genre.name).toBe("Dramma")
    expect((await getDebug(autoUrl(778, "vi"))).genre.name).toBe("Chính kịch")
    mockedGetDetails.mockRejectedValueOnce(new Error("TMDB unavailable"))
    expect((await getDebug(autoUrl(778, "de"))).genre.name).toBe("Dramma")
  })

  it("landscape fallback isolates languages: IT first, then FR renders its own backdrop", async () => {
    const poster = await imageBuffer()
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    vi.mocked(getAll).mockResolvedValue([])
    // Saved mapping without backdrop: the 16:9 base needs the live fallback,
    // which must query TMDB in the requested language (query wins over mapping).
    vi.mocked(getById).mockResolvedValue({
      tmdbId: 778, mediaType: "movie", title: "Mapped Landscape",
      posterPath: "/m778.jpg", logoPath: null, originalPosterPath: null,
      language: "it", showBadges: false, rankingBadges: false,
      updatedAt: "2026-09-20T00:00:00.000Z",
    })
    vi.mocked(getImdbAlias).mockResolvedValue(null)
    vi.mocked(getExternalIds).mockResolvedValue({ imdb_id: null })

    const itUrl = "http://localhost:3000/api/poster/movie/778?api_key=k&lang=it&shape=landscape&logoFit=0&debug=1"
    const frUrl = "http://localhost:3000/api/poster/movie/778?api_key=k&lang=fr&shape=landscape&logoFit=0&debug=1"

    // Same process, IT fallback first: the live backdrop is the IT one.
    const itRes = await getDebug(itUrl)
    expect(itRes.meta.shape).toBe("landscape")
    expect(itRes.images.backdrop).toBe("/bd-it.jpg")
    const itCalls = mockedGetDetails.mock.calls.length
    expect(itCalls).toBeGreaterThan(0)
    expect(mockedGetDetails.mock.calls.map((c) => c[2] as string).every((l) => l === "it")).toBe(true)

    // FR must not reuse the IT fallback entry: it refetches in French and the
    // rendered/debug backdrop is the FR one.
    const frRes = await getDebug(frUrl)
    expect(frRes.meta.shape).toBe("landscape")
    expect(frRes.images.backdrop).toBe("/bd-fr.jpg")
    const frCalls = mockedGetDetails.mock.calls.slice(itCalls).map((c) => c[2] as string)
    expect(frCalls.length).toBeGreaterThan(0)
    expect(frCalls.every((l) => l === "fr")).toBe(true)

    // Poster cache cleared, session kept: the FR fallback must not refetch.
    cacheClear()
    const frAgain = await getDebug(frUrl)
    expect(frAgain.meta.shape).toBe("landscape")
    expect(frAgain.images.backdrop).toBe("/bd-fr.jpg")
    expect(mockedGetDetails.mock.calls.length).toBe(itCalls + frCalls.length)
  })
})

// `quality`/`lang` are render inputs AND cache-key inputs: the canonical value
// must reach both, otherwise a garbage tag either mints a separate entry for
// identical pixels or (worse, if only the key were rewritten) stores its own
// pixels under the canonical key and repaints every clean request.
describe("quality/lang canonical values: cache key and render never diverge", () => {
  const BASE = "http://localhost:3000/api/poster/movie/909?api_key=k&logoFit=0"
  const render = (qs: string, headers?: Record<string, string>) =>
    GET(new NextRequest(`${BASE}${qs}`, headers ? { headers } : undefined), {
      params: Promise.resolve({ type: "movie", id: "909" }),
    })

  beforeEach(() => {
    vi.restoreAllMocks()
    mockedGetDetailsWithExternalIds.mockClear()
    mockedGetImages.mockClear()
    mockedGetDetails.mockClear()
    vi.mocked(fetchAggregatedRating).mockReset().mockResolvedValue(null)
    cacheClear()
    __resetTMDBSessionCache()
  })

  afterEach(() => {
    cacheClear()
    __resetTMDBSessionCache()
    vi.unstubAllGlobals()
  })

  async function setup() {
    const poster = await imageBuffer()
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
    vi.mocked(getAll).mockResolvedValue([])
    vi.mocked(getById).mockResolvedValue(null)
    vi.mocked(getImdbAlias).mockResolvedValue(null)
    vi.mocked(getExternalIds).mockResolvedValue({ imdb_id: null })
  }

  it("garbage lang+quality render the canonical poster and share its cache entry", async () => {
    await setup()
    const garbage = await render("&lang=zz-garbage!&quality=bogus")
    expect(garbage.status).toBe(200)
    const garbageEtag = garbage.headers.get("etag")
    const garbageBytes = Buffer.from(await garbage.arrayBuffer())
    expect(garbageEtag).toBeTruthy()

    // Same canonical key: identical ETag (the ETag is the cache-key hash).
    const clean = await render("")
    expect(clean.status).toBe(200)
    expect(clean.headers.get("etag")).toBe(garbageEtag)
    expect(Buffer.from(await clean.arrayBuffer()).equals(garbageBytes)).toBe(true)

    // No cross-request poisoning: the clean request is served from the entry
    // the garbage request wrote (304 on its ETag, no second render).
    cacheClear()
    const warm = await render("&lang=zz-garbage!&quality=bogus")
    expect(warm.status).toBe(200)
    const warmEtag = warm.headers.get("etag")
    const conditional = await render("", { "if-none-match": warmEtag! })
    expect(conditional.status).toBe(304)

    // Render side: the canonical fallbacks, never the garbage labels.
    expect((await getDebug(`${BASE}&lang=zz-garbage!&debug=1`)).logoSelection.requestedLang).toBe("it")
    // Under the old raw reads the badge painted the query text verbatim.
    expect((await getDebug(`${BASE}&quality=bogus&debug=1`)).quality.value).toBeNull()
  })

  it("legit quality tiers and languages keep their render and one entry per tier/tag", async () => {
    await setup()
    // Canonical case variants share one entry (same ETag = same cache key).
    const upper = await render("&quality=4K")
    const lower = await render("&quality=4k")
    expect((await getDebug(`${BASE}&quality=4K&debug=1`)).quality.value).toBe("4K")
    expect((await getDebug(`${BASE}&quality=4k&debug=1`)).quality.value).toBe("4K")
    expect(lower.headers.get("etag")).toBe(upper.headers.get("etag"))

    const fr = await render("&lang=fr")
    const frUpper = await render("&lang=FR")
    expect(frUpper.headers.get("etag")).toBe(fr.headers.get("etag"))
    expect((await getDebug(`${BASE}&lang=fr&debug=1`)).logoSelection.requestedLang).toBe("fr")
    expect((await getDebug(`${BASE}&lang=FR&debug=1`)).logoSelection.requestedLang).toBe("fr")

    // A different language stays a different render/entry (no over-collapse).
    const it = await render("&lang=it")
    expect((await getDebug(`${BASE}&lang=it&debug=1`)).logoSelection.requestedLang).toBe("it")
    expect(it.headers.get("etag")).not.toBe(fr.headers.get("etag"))
  })
})

/** Every requested language has its own logo; optionally only printed-title posters. */
function multiLangImages(languages: string, id: number, clean = true) {
  const langs = languages.split(",").filter((l) => l !== "null")
  const image = { vote_average: 0, vote_count: 0, width: 400, height: 200, aspect_ratio: 2 }
  return {
    id,
    posters: clean
      ? [{ ...image, file_path: "/clean.jpg", iso_639_1: null, width: 500, height: 750 }]
      : langs.map((l) => ({ ...image, file_path: `/poster-${l}.jpg`, iso_639_1: l, width: 500, height: 750 })),
    logos: langs.map((l) => ({ ...image, file_path: `/logo-${l}.png`, iso_639_1: l })),
    backdrops: [],
  }
}

describe("GET /api/poster title language (tlang)", () => {
  beforeEach(async () => {
    mockedGetDetailsWithExternalIds.mockClear()
    mockedGetImages.mockReset().mockImplementation(async (_type, id, languages = "en,null") => multiLangImages(languages, id) as never)
    vi.mocked(fetchAggregatedRating).mockReset().mockResolvedValue(null)
    vi.mocked(getAll).mockResolvedValue([])
    vi.mocked(getById).mockResolvedValue(null)
    vi.mocked(getImdbAlias).mockResolvedValue(null)
    vi.mocked(getExternalIds).mockResolvedValue({ imdb_id: null })
    cacheClear()
    __resetTMDBSessionCache()
    const poster = await imageBuffer()
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(poster), {
      headers: { "content-type": "image/png" },
    }))
  })

  afterEach(() => {
    cacheClear()
    __resetTMDBSessionCache()
    vi.restoreAllMocks()
    vi.mocked(getServerDefaultsChecked).mockImplementation(async () => getServerDefaults())
  })

  it("without a choice the title follows the poster language", async () => {
    const body = await getDebug(autoUrl(880, "it"))
    expect(body.images.logo).toBe("/logo-it.png")
    expect(mockedGetImages.mock.calls[0]?.[2]).toBe("it,en,null")
  })

  it("the title uses its own language while labels keep the poster language", async () => {
    const body = await getDebug(`${autoUrl(881, "it")}&tlang=fr`)
    expect(body.images.logo).toBe("/logo-fr.png")
    expect(body.logoSelection.requestedLang).toBe("fr")
    expect(body.genre.name).toBe("Dramma")
    expect(mockedGetImages.mock.calls[0]?.[2]).toBe("it,en,fr,null")
  })

  it("an English title needs no extra image language", async () => {
    const body = await getDebug(`${autoUrl(882, "it")}&tlang=en`)
    expect(body.images.logo).toBe("/logo-en.png")
    expect(mockedGetImages.mock.calls[0]?.[2]).toBe("it,en,null")
  })

  it("a poster with a printed title follows the title language too", async () => {
    mockedGetImages.mockImplementation(async (_type, id, languages = "en,null") => multiLangImages(languages, id, false) as never)
    expect((await getDebug(`${autoUrl(883, "it")}&tlang=en`)).images.poster).toBe("/poster-en.jpg")
    expect((await getDebug(autoUrl(883, "it"))).images.poster).toBe("/poster-it.jpg")
  })

  it("the saved choice applies without a parameter, and tlang=auto overrides it", async () => {
    vi.mocked(getServerDefaultsChecked).mockImplementation(async () => ({ ...getServerDefaults(), titleLang: "en" }))
    expect((await getDebug(autoUrl(884, "it"))).images.logo).toBe("/logo-en.png")
    expect((await getDebug(`${autoUrl(884, "it")}&tlang=auto`)).images.logo).toBe("/logo-it.png")
  })

  it("never reuses images fetched for another title language", async () => {
    expect((await getDebug(`${autoUrl(885, "it")}&tlang=fr`)).images.logo).toBe("/logo-fr.png")
    expect((await getDebug(autoUrl(885, "it"))).images.logo).toBe("/logo-it.png")
    expect((await getDebug(`${autoUrl(885, "it")}&tlang=de`)).images.logo).toBe("/logo-de.png")
    expect(mockedGetImages.mock.calls.map((c) => c[2])).toEqual(["it,en,fr,null", "it,en,null", "it,en,de,null"])
  })

  it("a regional title language finds the printed posters of its base language", async () => {
    mockedGetImages.mockImplementation(async (_type, id, languages = "en,null") =>
      multiLangImages(languages.replace("pt-br", "pt").replace("es-419", "es"), id, false) as never)
    expect((await getDebug(`${autoUrl(887, "it")}&tlang=pt-br`)).images.poster).toBe("/poster-pt.jpg")
    expect((await getDebug(`${autoUrl(887, "it")}&tlang=es-419`)).images.poster).toBe("/poster-es.jpg")
  })

  describe("a Japanese title", () => {
    beforeEach(() => {
      mockedGetDetailsWithExternalIds.mockImplementation(async (_type, id, lang = "it") =>
        ({ ...detailsFor(lang, id), original_language: "ja", external_ids: { imdb_id: null } }) as never)
    })

    it("without art in the title language or English, uses the original artwork before the poster language", async () => {
      mockedGetImages.mockImplementation(async (_type, id, languages = "en,null") => {
        const all = multiLangImages(languages, id)
        return { ...all, logos: all.logos.filter((l) => ["it", "ja"].includes(l.iso_639_1)) } as never
      })
      expect((await getDebug(`${autoUrl(888, "it")}&tlang=fr`)).images.logo).toBe("/logo-ja.png")
    })

    it("picks the same logo whichever title language was asked for first", async () => {
      mockedGetImages.mockImplementation(async (_type, id, languages = "en,null") => {
        const all = multiLangImages(languages, id)
        return { ...all, logos: all.logos.filter((l) => ["it", "ja"].includes(l.iso_639_1)) } as never
      })
      expect((await getDebug(autoUrl(891, "it"))).images.logo).toBe("/logo-it.png")
      expect((await getDebug(`${autoUrl(891, "it")}&tlang=en`)).images.logo).toBe("/logo-ja.png")
      expect((await getDebug(autoUrl(891, "it"))).images.logo).toBe("/logo-it.png")
    })

    it("reuses the images when the title language is the original one and rotation wants it", async () => {
      vi.mocked(getServerDefaultsChecked).mockImplementation(async () => ({
        ...getServerDefaults(), autoRotateClean: true, defaultRotationIncludeNonClean: true, defaultRotationIncludeOriginal: true,
      }))
      await getDebug(`${autoUrl(889, "it")}&tlang=ja`)
      await getDebug(`${autoUrl(889, "it")}&tlang=ja`)
      expect(mockedGetImages).toHaveBeenCalledTimes(1)
    })
  })

  it.each([["it", 2], ["en", 3]])("a saved title resting on a printed %s poster gets no logo on top after the title language changes", async (base, cleanPosterIndex) => {
    mockedGetImages.mockImplementation(async (_type, id, languages = "en,null") => multiLangImages(languages, id, false) as never)
    vi.mocked(getById).mockResolvedValue({
      mediaType: "movie", tmdbId: 890, posterPath: `/poster-${base}.jpg`, logoPath: "/logo-it.png",
      autoRotateClean: true, cleanPosters: ["/clean-a.jpg", "/clean-b.jpg", "/poster-it.jpg", "/poster-en.jpg"],
      cleanPosterIndex, cleanPosterUpdatedAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      rotationIncludeNonClean: true, rotationNonCleanPosters: ["/poster-it.jpg", "/poster-en.jpg"],
      rotationPosterLanguages: { "/poster-it.jpg": "it", "/poster-en.jpg": "en" },
    } as never)
    for (const tlang of ["", "&tlang=en", "&tlang=fr"]) {
      const { images } = await getDebug(`${autoUrl(890, "it")}${tlang}`)
      expect([tlang, images.poster, images.logo ?? null]).toEqual([tlang, `/poster-${base}.jpg`, null])
    }
  })

  it("an unknown value behaves like no parameter", async () => {
    expect((await getDebug(`${autoUrl(886, "it")}&tlang=zz`)).images.logo).toBe("/logo-it.png")
  })
})
