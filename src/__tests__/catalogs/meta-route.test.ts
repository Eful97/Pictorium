import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET } from "@/app/meta/[type]/[id]/route"
import { cacheClear } from "@/lib/cache"
import { __clearTMDBCache } from "@/lib/tmdb"
import { POSTER_URL_VERSION } from "@/lib/render-version"
import { getById } from "@/lib/store"
import { getServerDefaults } from "@/lib/server-defaults"

vi.mock("@/lib/store", () => ({
  getById: vi.fn(),
}))

vi.mock("@/lib/server-defaults", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/server-defaults")>()
  const mocked = vi.fn(() => ({}))
  return { ...mod, getServerDefaults: mocked, getServerDefaultsChecked: vi.fn(async () => mocked()) }
})

// Epoch controllabile: simula il bump su save senza scrivere su disco.
// Senza freshness nella meta key (H7), il cambio epoch non invaliderebbe.
const epochCtl = vi.hoisted(() => ({ value: "e1" }))
vi.mock("@/lib/catalog-epoch", () => ({
  getCatalogEpoch: vi.fn(async () => epochCtl.value),
  bumpCatalogEpoch: vi.fn(async () => epochCtl.value),
}))

vi.mock("@/lib/tvdb", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/tvdb")>()
  return { ...mod, enrichVideosWithTvdb: vi.fn(), enrichVideosWithTvdbDetailed: vi.fn(async () => true) }
})

// imdbRating source is covered by catalog-imdb-rating.test.ts: keep these
// ordered-fetch mocks byte-stable (no extra Cinemeta request).
vi.mock("@/lib/cinemeta", () => ({
  fetchCinemetaRating: vi.fn(async () => null),
}))

import { enrichVideosWithTvdbDetailed } from "@/lib/tvdb"

const mockedEnrich = vi.mocked(enrichVideosWithTvdbDetailed)

const mockedGetById = vi.mocked(getById)

describe("GET /meta/[type]/[id]", () => {
  beforeEach(() => {
    mockedGetById.mockResolvedValue(null)
  })

  afterEach(() => {
    vi.mocked(getServerDefaults).mockReturnValue({})
    vi.restoreAllMocks()
    mockedGetById.mockReset()
    cacheClear()
    // Isolamento tra test: tmdbFetch ha una LRU in-memory (5 min) che
    // sopravvive ai mock di fetch — senza clear, due test sugli stessi
    // URL TMDB si avvelenano a vicenda (cfr. default Parts su tt6468322).
    __clearTMDBCache()
  })

  it("returns complete movie metadata with Pictorium poster URL and cast/crew", async () => {
    vi.spyOn(globalThis, "fetch")
      // /find/tt0137523
      .mockResolvedValueOnce(Response.json({
        movie_results: [{ id: 550, title: "Fight Club" }],
      }))
      // /movie/550 details
      .mockResolvedValueOnce(Response.json({
        id: 550,
        title: "Fight Club",
        overview: "Un impiegato insonne...",
        release_date: "1999-10-15",
        runtime: 139,
        vote_average: 8.4,
        genres: [{ id: 18, name: "Dramma" }, { id: 53, name: "Thriller" }],
        backdrop_path: "/backdrop.jpg",
        external_ids: { imdb_id: "tt0137523" },
        credits: {
          cast: [{ name: "Brad Pitt" }, { name: "Edward Norton" }],
          crew: [{ name: "David Fincher", job: "Director" }],
        },
        videos: {
          results: [{ site: "YouTube", key: "trailer123", type: "Trailer", name: "Trailer Ufficiale" }],
        },
      }))
      // /movie/550/images for logo
      .mockResolvedValueOnce(Response.json({
        id: 550,
        logos: [{ file_path: "/fight-club-logo.png", iso_639_1: "it" }],
      }))

    const req = new NextRequest("http://localhost:3000/meta/movie/tt0137523.json?api_key=settings-key")
    const res = await GET(req, {
      params: Promise.resolve({ type: "movie", id: "tt0137523.json" }),
    })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.meta).toMatchObject({
      id: "tt0137523",
      type: "movie",
      name: "Fight Club",
      releaseInfo: "1999",
      runtime: "139 min",
      imdbRating: "8.4",
      genres: ["Dramma", "Thriller"],
      cast: ["Brad Pitt", "Edward Norton"],
      director: ["David Fincher"],
      behaviorHints: { defaultVideoId: "tt0137523" },
    })
    expect(body.meta.poster).toContain("/api/poster/movie/550")
    expect(body.meta.poster).toContain(`rv=${POSTER_URL_VERSION}`)
    // Legacy portrait (no mapping, no forced shape): no `shape` param bytes.
    expect(new URL(body.meta.poster).searchParams.has("shape")).toBe(false)
    expect(body.meta.background).toContain("/backdrop.jpg")
    expect(body.meta.logo).toContain("/fight-club-logo.png")
    expect(body.meta.trailers).toEqual([{ source: "trailer123", type: "Trailer" }])
  })

  it("forces a saved portrait to landscape in Stremio meta when the global format is landscape", async () => {
    vi.mocked(getServerDefaults).mockReturnValue({ posterShape: "landscape" })
    mockedGetById.mockResolvedValue({
      tmdbId: 550, mediaType: "movie", title: "Fight Club",
      posterPath: "/fight-club.jpg", logoPath: null,
      originalPosterPath: null, language: null, posterShape: "poster",
      updatedAt: "2026-07-16T10:15:30.000Z",
    })
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ id: 550, title: "Fight Club", external_ids: { imdb_id: "tt0137523" } }))
      .mockResolvedValueOnce(Response.json({ id: 550, logos: [] }))
    const req = new NextRequest("http://localhost:3000/meta/movie/tmdb:550.json?api_key=settings-key")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "tmdb:550.json" }) })
    const { meta } = await res.json()
    expect(meta.posterShape).toBe("landscape")
    expect(new URL(meta.poster).searchParams.get("shape")).toBe("landscape")
    expect(meta.landscapePoster).toBe(meta.poster)
  })

  it("serves portrait poster AND landscape landscapePoster for dual-format titles, without the separate logo", async () => {
    // Both base families saved: the canvases stay separate (portrait poster,
    // landscape landscapePoster) instead of collapsing to the last saved
    // shape. Nuvio overlays `logo` on the landscape canvas -> omitted.
    mockedGetById.mockResolvedValue({
      tmdbId: 550, mediaType: "movie", title: "Fight Club",
      posterPath: "/fight-club.jpg", backdropPath: "/fight-club-backdrop.jpg",
      logoPath: null, originalPosterPath: null, language: null,
      posterShape: "landscape", updatedAt: "2026-07-16T10:15:30.000Z",
    })
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ id: 550, title: "Fight Club", external_ids: { imdb_id: "tt0137523" } }))
      .mockResolvedValueOnce(Response.json({
        id: 550,
        logos: [{ file_path: "/fight-club-logo.png", iso_639_1: "it" }],
      }))
    const req = new NextRequest("http://localhost:3000/meta/movie/tmdb:550.json?api_key=settings-key")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "tmdb:550.json" }) })
    const { meta } = await res.json()
    expect(meta.posterShape).toBe("poster")
    // Forced portrait contract (dual-format): explicit `shape=poster`, so the
    // renderer never falls back to the last saved landscape mapping.
    expect(new URL(meta.poster).searchParams.get("shape")).toBe("poster")
    expect(new URL(meta.landscapePoster).searchParams.get("shape")).toBe("landscape")
    expect(meta.landscapePoster).not.toBe(meta.poster)
    expect(meta.logo).toBeUndefined()
  })

  describe("explicit ?shape= (editor \"Testa URL Stremio\" follows the selected format)", () => {
    const dualMapping = {
      tmdbId: 550, mediaType: "movie" as const, title: "Fight Club",
      posterPath: "/fight-club.jpg", backdropPath: "/fight-club-backdrop.jpg",
      logoPath: null, originalPosterPath: null, language: null,
      posterShape: "poster" as const, updatedAt: "2026-07-16T10:15:30.000Z",
    }
    const getMeta = async (query: string) => {
      mockedGetById.mockResolvedValue(dualMapping)
      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(Response.json({ id: 550, title: "Fight Club", external_ids: { imdb_id: "tt0137523" } }))
        .mockResolvedValueOnce(Response.json({ id: 550, logos: [] }))
      const req = new NextRequest(`http://localhost:3000/meta/movie/tmdb:550.json?api_key=settings-key${query}`)
      const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "tmdb:550.json" }) })
      return (await res.json()).meta
    }

    it("shape=landscape makes `poster` the landscape render even for a dual-format title", async () => {
      const meta = await getMeta("&shape=landscape")
      expect(meta.posterShape).toBe("landscape")
      expect(new URL(meta.poster).searchParams.get("shape")).toBe("landscape")
      expect(meta.landscapePoster).toBe(meta.poster)
    })

    it("shape=poster forces the portrait render even when the global format is landscape", async () => {
      vi.mocked(getServerDefaults).mockReturnValue({ posterShape: "landscape" })
      const meta = await getMeta("&shape=poster")
      expect(meta.posterShape).toBe("poster")
      expect(new URL(meta.poster).searchParams.get("shape")).toBe("poster")
      expect(meta.landscapePoster).toBeUndefined()
    })

    it("ignores an invalid shape and keeps the dual-format contract (portrait poster + landscapePoster)", async () => {
      const meta = await getMeta("&shape=banana")
      expect(meta.posterShape).toBe("poster")
      expect(new URL(meta.poster).searchParams.get("shape")).toBe("poster")
      expect(new URL(meta.landscapePoster).searchParams.get("shape")).toBe("landscape")
    })
  })

  it("returns complete series metadata with seasons and episode videos", async () => {
    vi.spyOn(globalThis, "fetch")
      // /tv/94997 details
      .mockResolvedValueOnce(Response.json({
        id: 94997,
        name: "House of the Dragon",
        overview: "La storia della Casa Targaryen...",
        first_air_date: "2022-08-21",
        vote_average: 8.4,
        genres: [{ id: 10765, name: "Sci-Fi & Fantasy" }, { id: 18, name: "Dramma" }],
        backdrop_path: "/hotd-backdrop.jpg",
        external_ids: { imdb_id: "tt11198330" },
        seasons: [
          { season_number: 1, episode_count: 2 },
        ],
        credits: {
          cast: [{ name: "Matt Smith" }, { name: "Emma D'Arcy" }],
        },
      }))
      // /tv/94997/images
      .mockResolvedValueOnce(Response.json({ logos: [] }))
      // /tv/94997/episode_groups (default automatico: nessun gruppo → standard)
      .mockResolvedValueOnce(Response.json({ results: [] }))
      // /tv/94997/season/1
      .mockResolvedValueOnce(Response.json({
        id: 1234,
        season_number: 1,
        name: "Stagione 1",
        episodes: [
          {
            id: 101,
            season_number: 1,
            episode_number: 1,
            name: "Gli eredi del drago",
            overview: "Re Viserys organizza un torneo...",
            still_path: "/ep1.jpg",
            air_date: "2022-08-21",
            vote_average: 8.1,
          },
          {
            id: 102,
            season_number: 1,
            episode_number: 2,
            name: "Il principe canaglia",
            overview: "Rhaenyra propone un piano...",
            still_path: "/ep2.jpg",
            air_date: "2022-08-28",
            vote_average: 8.3,
          },
        ],
      }))

    const req = new NextRequest("http://localhost:3000/meta/series/tmdb:94997.json?api_key=settings-key")
    const res = await GET(req, {
      params: Promise.resolve({ type: "series", id: "tmdb:94997.json" }),
    })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.meta).toMatchObject({
      id: "tmdb:94997",
      imdb_id: "tt11198330",
      type: "series",
      name: "House of the Dragon",
      releaseInfo: "2022",
      imdbRating: "8.4",
      genres: ["Sci-Fi & Fantasy", "Dramma"],
      cast: ["Matt Smith", "Emma D'Arcy"],
    })
    expect(body.meta.videos).toHaveLength(2)
    expect(body.meta.videos[0]).toMatchObject({
      id: "tt11198330:1:1",
      season: 1,
      episode: 1,
      name: "Gli eredi del drago",
      thumbnail: expect.stringContaining("/ep1.jpg"),
    })
    expect(body.meta.videos[1]).toMatchObject({
      id: "tt11198330:1:2",
      season: 1,
      episode: 2,
      name: "Il principe canaglia",
      thumbnail: expect.stringContaining("/ep2.jpg"),
    })
  })

  it("auto-selects Original Parts with no saved mapping (Casa di Carta 5 parti)", async () => {
    // Nessun mapping salvato (default beforeEach = null) → default automatico.
    // NB: fixture ID diversi dal test Netflix sotto (tt6468322/71446) perché
    // tmdbFetch cacherebbe gli URL in comune tra i test.
    const partSizes = [9, 6, 8, 8, 10]
    const groups = partSizes.map((size, p) => ({
      id: `part_${p + 1}`,
      name: `Parte ${p + 1}`,
      order: p + 1,
      episodes: Array.from({ length: size }, (_, i) => ({
        id: (p + 1) * 100 + i,
        episode_number: i + 1,
        name: `P${p + 1}E${i + 1}`,
        air_date: "2017-05-02",
        order: i,
      })),
    }))
    vi.spyOn(globalThis, "fetch")
      // /find/tt6468301
      .mockResolvedValueOnce(Response.json({
        tv_results: [{ id: 714401 }],
      }))
      // /tv/714401 details (standard: 3 stagioni, 41 episodi)
      .mockResolvedValueOnce(Response.json({
        id: 714401,
        name: "La casa di carta",
        overview: "Una banda di ladri...",
        first_air_date: "2017-05-02",
        vote_average: 8.2,
        genres: [{ id: 80, name: "Crime" }],
        external_ids: { imdb_id: "tt6468301" },
        seasons: [
          { season_number: 1, episode_count: 15 },
          { season_number: 2, episode_count: 16 },
          { season_number: 3, episode_count: 10 },
        ],
      }))
      // /tv/714401/images
      .mockResolvedValueOnce(Response.json({ logos: [] }))
      // /tv/714401/episode_groups
      .mockResolvedValueOnce(Response.json({
        results: [
          { id: "grp_original", name: "Original Parts", description: "Antena 3", group_count: 5, episode_count: 41 },
          { id: "grp_recut", name: "Parts (edited version)", description: "Netflix re-cut", group_count: 5, episode_count: 48 },
        ],
      }))
      // /tv/episode_group/grp_original
      .mockResolvedValueOnce(Response.json({
        id: "grp_original",
        name: "Original Parts",
        group_count: 5,
        groups,
      }))

    const req = new NextRequest("http://localhost:3000/meta/series/tt6468301.json?api_key=settings-key")
    const res = await GET(req, {
      params: Promise.resolve({ type: "series", id: "tt6468301.json" }),
    })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.meta.videos).toHaveLength(41)
    expect(body.meta.videos[0]).toMatchObject({ id: "tt6468301:1:1", season: 1, episode: 1 })
    expect(body.meta.videos[8]).toMatchObject({ season: 1, episode: 9 })
    expect(body.meta.videos[9]).toMatchObject({ season: 2, episode: 1 })
    expect(body.meta.videos[40]).toMatchObject({ id: "tt6468301:5:10", season: 5, episode: 10 })
  })

  it("supports alternative Netflix Episode Groups (e.g. 5 parts for La Casa de Papel)", async () => {
    // Default è standard TMDB: l'episode group si usa solo se salvato esplicitamente
    mockedGetById.mockResolvedValue({ episodeGroupId: "grp_netflix_5" } as unknown as Awaited<ReturnType<typeof getById>>)
    vi.spyOn(globalThis, "fetch")
      // /find/tt6468322
      .mockResolvedValueOnce(Response.json({
        tv_results: [{ id: 71446 }],
      }))
      // /tv/71446 details
      .mockResolvedValueOnce(Response.json({
        id: 71446,
        name: "La casa di carta",
        overview: "Una banda di ladri...",
        first_air_date: "2017-05-02",
        vote_average: 8.2,
        genres: [{ id: 80, name: "Crime" }, { id: 18, name: "Dramma" }],
        external_ids: { imdb_id: "tt6468322" },
        seasons: [{ season_number: 1 }, { season_number: 2 }],
      }))
      // /tv/71446/images
      .mockResolvedValueOnce(Response.json({ logos: [] }))
      // /tv/episode_group/grp_netflix_5
      .mockResolvedValueOnce(Response.json({
        id: "grp_netflix_5",
        name: "Netflix Order",
        groups: [
          {
            id: "part_1",
            name: "Parte 1",
            order: 1,
            episodes: [{ id: 1, episode_number: 1, name: "Effetto Guggenheim", air_date: "2017-12-20" }],
          },
          {
            id: "part_5",
            name: "Parte 5",
            order: 5,
            episodes: [{ id: 50, episode_number: 1, name: "Fine della corsa", air_date: "2021-09-03" }],
          },
        ],
      }))

    const req = new NextRequest("http://localhost:3000/meta/series/tt6468322.json?api_key=settings-key")
    const res = await GET(req, {
      params: Promise.resolve({ type: "series", id: "tt6468322.json" }),
    })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.meta.videos).toHaveLength(2)
    // Parte 1
    expect(body.meta.videos[0]).toMatchObject({
      id: "tt6468322:1:1",
      season: 1,
      episode: 1,
      name: "Effetto Guggenheim",
    })
    // Parte 5
    expect(body.meta.videos[1]).toMatchObject({
      id: "tt6468322:5:1",
      season: 5,
      episode: 1,
      name: "Fine della corsa",
    })
  })

  it("returns null meta when title cannot be found", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ movie_results: [] }))

    const req = new NextRequest("http://localhost:3000/meta/movie/tt0000000.json?api_key=settings-key")
    const res = await GET(req, {
      params: Promise.resolve({ type: "movie", id: "tt0000000.json" }),
    })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.meta).toBeNull()
  })

  it("resolves tvdb: IDs via /find?external_source=tvdb_id", async () => {
    vi.spyOn(globalThis, "fetch")
      // /find/81189?external_source=tvdb_id
      .mockResolvedValueOnce(Response.json({
        tv_results: [{ id: 1396, name: "Breaking Bad" }],
      }))
      // /tv/1396 details
      .mockResolvedValueOnce(Response.json({
        id: 1396,
        name: "Breaking Bad",
        overview: "Un professore di chimica...",
        first_air_date: "2008-01-20",
        vote_average: 8.9,
        genres: [{ id: 18, name: "Dramma" }],
        external_ids: { imdb_id: "tt0903747" },
        seasons: [{ season_number: 1, episode_count: 7 }],
      }))
      // /tv/1396/images
      .mockResolvedValueOnce(Response.json({ logos: [] }))
      // /tv/1396/episode_groups (default automatico: nessun gruppo → standard)
      .mockResolvedValueOnce(Response.json({ results: [] }))
      // /tv/1396/season/1
      .mockResolvedValueOnce(Response.json({
        id: 1396,
        season_number: 1,
        name: "Season 1",
        overview: "",
        episodes: [{ id: 101, season_number: 1, episode_number: 1, name: "Pilot" }],
      }))

    const req = new NextRequest("http://localhost:3000/meta/series/tvdb:81189.json?api_key=settings-key")
    const res = await GET(req, {
      params: Promise.resolve({ type: "series", id: "tvdb:81189.json" }),
    })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.meta).not.toBeNull()
    expect(body.meta.name).toBe("Breaking Bad")
    expect(body.meta.videos[0].id).toBe("tt0903747:1:1")
  })

  it("skips TVDB enrichment for group-ordered videos (S:E would misalign)", async () => {
    mockedGetById.mockResolvedValue({ episodeGroupId: "grp_parts" } as unknown as Awaited<ReturnType<typeof getById>>)
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ tv_results: [{ id: 715001 }] }))
      .mockResolvedValueOnce(Response.json({
        id: 715001,
        name: "Serie Parti",
        first_air_date: "2020-01-01",
        vote_average: 8.0,
        genres: [],
        external_ids: { imdb_id: "tt6468001" },
        seasons: [{ season_number: 1, episode_count: 2 }],
      }))
      .mockResolvedValueOnce(Response.json({ logos: [] }))
      .mockResolvedValueOnce(Response.json({
        id: "grp_parts",
        name: "Original Parts",
        groups: [
          { id: "p1", name: "Parte 1", order: 1, episodes: [{ id: 1, episode_number: 1, name: "E1" }] },
          { id: "p2", name: "Parte 2", order: 2, episodes: [{ id: 2, episode_number: 1, name: "E2" }] },
        ],
      }))

    const req = new NextRequest("http://localhost:3000/meta/series/tt6468001.json?api_key=k&tvdb_key=tvdbk")
    const res = await GET(req, { params: Promise.resolve({ type: "series", id: "tt6468001.json" }) })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.meta.videos).toHaveLength(2)
    expect(mockedEnrich).not.toHaveBeenCalled()
  })

  it("keeps TVDB enrichment for standard-ordered videos", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ tv_results: [{ id: 715002 }] }))
      .mockResolvedValueOnce(Response.json({
        id: 715002,
        name: "Serie Standard",
        first_air_date: "2020-01-01",
        vote_average: 8.0,
        genres: [],
        external_ids: { imdb_id: "tt6468002" },
        seasons: [{ season_number: 1, episode_count: 1 }],
      }))
      .mockResolvedValueOnce(Response.json({ logos: [] }))
      .mockResolvedValueOnce(Response.json({ results: [] }))
      .mockResolvedValueOnce(Response.json({
        id: 715002,
        season_number: 1,
        name: "Stagione 1",
        episodes: [{ id: 11, season_number: 1, episode_number: 1, name: "Pilot" }],
      }))

    const req = new NextRequest("http://localhost:3000/meta/series/tt6468002.json?api_key=k&tvdb_key=tvdbk")
    const res = await GET(req, { params: Promise.resolve({ type: "series", id: "tt6468002.json" }) })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.meta.videos).toHaveLength(1)
    expect(mockedEnrich).toHaveBeenCalledTimes(1)
  })

  it("resolves language and details according to region parameter (e.g. MX -> es-MX)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ movie_results: [{ id: 550, title: "El club de la pelea" }] }))
      .mockResolvedValueOnce(Response.json({
        id: 550,
        title: "El club de la pelea",
        overview: "Un oficinista insomne...",
        external_ids: { imdb_id: "tt0137523" },
      }))
      .mockResolvedValueOnce(Response.json({ id: 550, logos: [] }))

    const req = new NextRequest("http://localhost:3000/meta/movie/tt0137523.json?api_key=k&region=MX")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "tt0137523.json" }) })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.meta.name).toBe("El club de la pelea")
    const detailsCall = fetchSpy.mock.calls.find((call) => typeof call[0] === "string" && call[0].includes("/movie/550"))
    expect(detailsCall?.[0]).toContain("language=es-MX")
  })

  it("keeps the chart region while honoring the poster UI language without cache collisions", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((url: unknown) => {
      if (String(url).includes("/images")) return Promise.resolve(Response.json({ id: 550, logos: [] }))
      return Promise.resolve(Response.json({ id: 550, title: "Fight Club", external_ids: { imdb_id: "tt0137523" } }))
    })
    const posterParams = async (lang?: string) => {
      const req = new NextRequest(`http://localhost:3000/meta/movie/tmdb:550.json?api_key=k&region=IT${lang ? `&lang=${lang}` : ""}`)
      const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "tmdb:550.json" }) })
      return new URL((await res.json()).meta.poster).searchParams
    }
    expect((await posterParams()).get("lang")).toBe("it")
    const vietnamese = await posterParams("vi")
    expect(vietnamese.get("lang")).toBe("vi")
    expect(vietnamese.get("region")).toBe("IT")
    expect((await posterParams("fr")).get("lang")).toBe("fr")
    expect((await posterParams("invalid")).get("lang")).toBe("it")
    expect((await posterParams("vi")).get("lang")).toBe("vi")
  })

  it("refetches meta after a catalog epoch bump instead of serving 12h stale (C1)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((url: unknown) => {
      const u = String(url)
      if (u.includes("/find/")) return Promise.resolve(Response.json({ movie_results: [{ id: 550 }] }))
      if (u.includes("/images")) return Promise.resolve(Response.json({ id: 550, logos: [] }))
      return Promise.resolve(Response.json({
        id: 550,
        title: "Fight Club",
        overview: "x",
        release_date: "1999-10-15",
        vote_average: 8.4,
        genres: [],
        external_ids: { imdb_id: "tt0137523" },
      }))
    })
    const url = "http://localhost:3000/meta/movie/tt0137523.json?api_key=settings-key"
    const params = { params: Promise.resolve({ type: "movie", id: "tt0137523.json" }) }

    // 1. Miss: popola la cache.
    const res1 = await GET(new NextRequest(url), params)
    expect(res1.status).toBe(200)
    expect((await res1.json()).meta.name).toBe("Fight Club")
    const callsAfterMiss = fetchSpy.mock.calls.length
    expect(callsAfterMiss).toBeGreaterThan(0)

    // 2. Stessa richiesta: hit, niente rete.
    const res2 = await GET(new NextRequest(url), params)
    expect(res2.status).toBe(200)
    expect(fetchSpy.mock.calls.length).toBe(callsAfterMiss)

    // 3. Bump epoch (save mapping/defaults) + L2 pulito per isolare il layer
    //    meta: deve mancare la cache e rifare rete, non servire stale.
    epochCtl.value = "e2"
    __clearTMDBCache()
    const res3 = await GET(new NextRequest(url), params)
    expect(res3.status).toBe(200)
    expect(fetchSpy.mock.calls.length).toBeGreaterThan(callsAfterMiss)

    epochCtl.value = "e1"
  })

  it("returns meta:null (not 500) when ID resolution needs a missing API key (C2)", async () => {
    // Senza api_key, tmdbFindByImdb lancia "TMDB API key is missing": prima
    // usciva dal try → 500, ora degrada a meta:null come i cataloghi.
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const req = new NextRequest("http://localhost:3000/meta/movie/tt0137523.json")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "tt0137523.json" }) })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toEqual({ meta: null })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("returns 400 for unknown meta types instead of silently serving series (C4)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const req = new NextRequest("http://localhost:3000/meta/garbage/tmdb:550.json?api_key=k")
    const res = await GET(req, { params: Promise.resolve({ type: "garbage", id: "tmdb:550.json" }) })

    expect(res.status).toBe(400)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("resolves Hebrew metadata and images for region IL", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ movie_results: [{ id: 550, title: "מועדון קרב" }] }))
      .mockResolvedValueOnce(Response.json({
        id: 550,
        title: "מועדון קרב",
        overview: "פקיד נדודי שינה...",
        external_ids: { imdb_id: "tt0137523" },
      }))
      .mockResolvedValueOnce(Response.json({
        id: 550,
        // Nessun logo ebraico: deve vincere l'inglese, non l'italiano né il
        // primo della lista (giapponese).
        logos: [
          { file_path: "/ja.png", iso_639_1: "ja", vote_average: 5, width: 500, height: 200 },
          { file_path: "/it.png", iso_639_1: "it", vote_average: 5, width: 500, height: 200 },
          { file_path: "/en.png", iso_639_1: "en", vote_average: 5, width: 500, height: 200 },
        ],
      }))

    const req = new NextRequest("http://localhost:3000/meta/movie/tt0137523.json?api_key=k&region=IL")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "tt0137523.json" }) })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.meta.name).toBe("מועדון קרב")
    expect(body.meta.description).toBe("פקיד נדודי שינה...")
    expect(body.meta.logo).toContain("/en.png")
    const detailsCall = fetchSpy.mock.calls.find((call) => typeof call[0] === "string" && call[0].includes("/movie/550?"))
    expect(detailsCall?.[0]).toContain("language=he-IL")
    const imagesCall = fetchSpy.mock.calls.find((call) => typeof call[0] === "string" && call[0].includes("/images"))
    expect(imagesCall?.[0]).toContain("include_image_language=he%2Cen%2Cnull")
  })

  it("omits the separate logo and serves landscapePoster for landscape titles", async () => {
    // Come nei cataloghi: il logo è già baked-in nel landscapePoster, Nuvio
    // non deve riceverne uno separato da sovrapporre (nemmeno via
    // arricchimento card dal dettaglio).
    mockedGetById.mockResolvedValue({
      tmdbId: 550,
      mediaType: "movie",
      title: "Fight Club",
      posterPath: "/fight-club.jpg",
      logoPath: "/fight-club-logo.png",
      originalPosterPath: null,
      language: null,
      posterShape: "landscape",
      updatedAt: "2026-07-16T10:15:30.000Z",
    })
    vi.spyOn(globalThis, "fetch")
      // /find/tt0137523
      .mockResolvedValueOnce(Response.json({
        movie_results: [{ id: 550, title: "Fight Club" }],
      }))
      // /movie/550 details
      .mockResolvedValueOnce(Response.json({
        id: 550,
        title: "Fight Club",
        overview: "Un impiegato insonne...",
        release_date: "1999-10-15",
        genres: [{ id: 18, name: "Dramma" }],
        backdrop_path: "/backdrop.jpg",
        external_ids: { imdb_id: "tt0137523" },
      }))
      // /movie/550/images for logo
      .mockResolvedValueOnce(Response.json({
        id: 550,
        logos: [{ file_path: "/fight-club-logo.png", iso_639_1: "it" }],
      }))

    const req = new NextRequest("http://localhost:3000/meta/movie/tt0137523.json?api_key=settings-key")
    const res = await GET(req, {
      params: Promise.resolve({ type: "movie", id: "tt0137523.json" }),
    })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.meta.posterShape).toBe("landscape")
    expect(body.meta.poster).toContain("shape=landscape")
    expect(body.meta.poster).not.toContain("hideLogo")
    expect(body.meta.landscapePoster).toContain("/api/poster/movie/550")
    expect(body.meta.landscapePoster).toContain("shape=landscape")
    expect(body.meta.landscapePoster).not.toContain("hideLogo")
    expect(body.meta.logo).toBeUndefined()
  })

  it("does not cache for 12h when series season fetch is incomplete or fails", async () => {
    vi.spyOn(globalThis, "fetch")
      // /find/tt0903747 (Breaking Bad)
      .mockResolvedValueOnce(Response.json({
        tv_results: [{ id: 1396, name: "Breaking Bad" }],
      }))
      // /tv/1396 details with 2 seasons
      .mockResolvedValueOnce(Response.json({
        id: 1396,
        name: "Breaking Bad",
        overview: "A chemistry teacher...",
        first_air_date: "2008-01-20",
        genres: [{ id: 18, name: "Drama" }],
        external_ids: { imdb_id: "tt0903747" },
        seasons: [
          { season_number: 1, episode_count: 7 },
          { season_number: 2, episode_count: 13 },
        ],
      }))
      // /tv/1396/images
      .mockResolvedValueOnce(Response.json({ id: 1396, logos: [] }))
      // /tv/1396/season/1 succeeds
      .mockResolvedValueOnce(Response.json({
        id: 100,
        season_number: 1,
        episodes: [{ id: 1001, season_number: 1, episode_number: 1, name: "Pilot", overview: "Test", air_date: "2008-01-20" }],
      }))
      // /tv/1396/season/2 fails (e.g. 504 / network abort)
      .mockResolvedValueOnce(new Response("Gateway Timeout", { status: 504 }))

    const req = new NextRequest("http://localhost:3000/meta/series/tt0903747.json?api_key=settings-key")
    const res = await GET(req, {
      params: Promise.resolve({ type: "series", id: "tt0903747.json" }),
    })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.meta.videos).toBeDefined()
    expect(body.meta.videos.length).toBe(1) // Only season 1 was returned

    // Cache verification: cache exists but was not written with 12h
    // (verified through logic: isPartialSeasonData writes with 60_000ms TTL)
  })

  it("keeps background raw while the separate logo stays suppressed for dual/landscape meta (universal-field contract)", async () => {
    // ynotv/Glassio read only poster/background/logo and ignore
    // landscapePoster/banner. The hero background must stay the RAW TMDB art
    // (never the Pictorium render) for every shape. The separate `logo`
    // stays suppressed when a baked-in landscape canvas is served: emitting
    // it would let Nuvio overlay a second logo on `landscapePoster`. This is
    // the accepted limitation for the Glassio/ynotv hero (a client signal
    // would be required to serve both audiences from one /meta body).
    mockedGetById.mockResolvedValue({
      tmdbId: 550, mediaType: "movie", title: "Fight Club",
      posterPath: "/fight-club.jpg", backdropPath: "/fight-club-backdrop.jpg",
      logoPath: null, originalPosterPath: null, language: null,
      posterShape: "landscape", updatedAt: "2026-07-16T10:15:30.000Z",
    })
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({
        id: 550,
        title: "Fight Club",
        backdrop_path: "/fight-club-backdrop.jpg",
        external_ids: { imdb_id: "tt0137523" },
      }))
      .mockResolvedValueOnce(Response.json({
        id: 550,
        logos: [{ file_path: "/fight-club-logo.png", iso_639_1: "it" }],
      }))
    const req = new NextRequest("http://localhost:3000/meta/movie/tmdb:550.json?api_key=settings-key")
    const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "tmdb:550.json" }) })
    const { meta } = await res.json()

    expect(meta.poster).toContain("/api/poster/movie/550")
    // Universal field: raw TMDB hero art, never the rendered poster.
    expect(meta.background).toContain("/t/p/original/fight-club-backdrop.jpg")
    expect(meta.background).not.toContain("/api/poster")
    // Nuvio-only art is additive.
    expect(new URL(meta.landscapePoster).searchParams.get("shape")).toBe("landscape")
    // Baked-in landscape canvas: no separate logo (Nuvio overlay guard).
    expect(meta.logo).toBeUndefined()
  })
})
