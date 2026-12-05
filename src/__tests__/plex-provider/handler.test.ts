// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET, POST } from "@/app/api/plex/[...path]/route"

const SPACE = "11111111-2222-4333-8444-555555555555"

const tmdbCtl = vi.hoisted(() => ({
  keys: { tmdb: { key: "space-key" as string | undefined, source: "namespace" } },
  keyCalls: [] as unknown[][],
  details: new Map<string, Record<string, unknown>>(),
  seasons: new Map<string, Record<string, unknown>>(),
  movieResults: [] as Record<string, unknown>[],
  tvResults: [] as Record<string, unknown>[],
  apiKeysSeen: new Set<string | undefined>(),
  findImdb: vi.fn(async (..._a: unknown[]) => 550 as number | null),
  findTvdb: vi.fn(async (..._a: unknown[]) => 1396 as number | null),
  fail: null as Error | null,
}))

vi.mock("@/lib/tmdb", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/tmdb")>()
  return {
    ...mod,
    resolveUserApiKeys: vi.fn(async (...args: unknown[]) => {
      tmdbCtl.keyCalls.push(args)
      return tmdbCtl.keys
    }),
    getDetailsWithExternalIds: vi.fn(async (type: string, id: number, _lang: string, key?: string) => {
      tmdbCtl.apiKeysSeen.add(key)
      if (tmdbCtl.fail) throw tmdbCtl.fail
      const d = tmdbCtl.details.get(`${type}:${id}`)
      if (!d) throw new Error("TMDB fetch failed: 404")
      return d
    }),
    getTVSeason: vi.fn(async (id: number, season: number) => tmdbCtl.seasons.get(`${id}:${season}`) ?? null),
    searchMovies: vi.fn(async () => ({ page: 1, results: tmdbCtl.movieResults, total_pages: 1, total_results: tmdbCtl.movieResults.length })),
    searchTV: vi.fn(async () => ({ page: 1, results: tmdbCtl.tvResults, total_pages: 1, total_results: tmdbCtl.tvResults.length })),
    tmdbFindByImdb: tmdbCtl.findImdb,
    tmdbFindByTvdb: tmdbCtl.findTvdb,
  }
})

vi.mock("@/lib/store", () => ({ getById: vi.fn(async () => null) }))

const defaultsCtl = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock("@/lib/server-defaults", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/server-defaults")>()
  return {
    ...mod,
    getServerDefaultsChecked: vi.fn(async () => defaultsCtl.value),
    getServerDefaultsForUser: vi.fn(async () => defaultsCtl.value),
  }
})

const rlCtl = vi.hoisted(() => ({ ok: true, keys: [] as string[], buckets: [] as string[] }))
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn(async (key: string, bucket: string) => {
    rlCtl.keys.push(key)
    rlCtl.buckets.push(bucket)
    return { ok: rlCtl.ok, retAfter: rlCtl.ok ? 0 : 7 }
  }),
  rateLimitKey: vi.fn(() => "ip"),
  rateLimitResponse: vi.fn((s: number) => new Response("{}", { status: 429, headers: { "Retry-After": String(s) } })),
}))

const usersCtl = vi.hoisted(() => ({ existing: new Set<string>() }))
vi.mock("@/lib/user-auth", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/user-auth")>()
  return {
    ...mod,
    userExists: vi.fn(async (id: string) => usersCtl.existing.has(id)),
    scopedRateLimitKey: vi.fn(async (_req: Request, id: string) => (usersCtl.existing.has(id) ? `ip|user:${id}` : "ip")),
  }
})

vi.mock("@/lib/user-activity", () => ({ touchUserActivity: vi.fn() }))

const TOKEN = "mst_" + "a".repeat(43)
const REVOKED = "mst_" + "b".repeat(43)
const tokenCtl = vi.hoisted(() => ({ map: new Map<string, string>(), fail: false }))
vi.mock("@/lib/media-server-token", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/media-server-token")>()
  return {
    ...mod,
    resolveMediaServerToken: vi.fn(async (t: string) => {
      if (tokenCtl.fail) throw new Error("store down")
      return tokenCtl.map.get(t) ?? null
    }),
  }
})

const ORIGIN = "https://pictorium.example"

function req(path: string, init?: { method?: string; body?: unknown; headers?: Record<string, string>; rawBody?: string }) {
  return new NextRequest(`${ORIGIN}/api/plex/${path}`, {
    method: init?.method ?? "GET",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    body: init?.rawBody ?? (init?.body !== undefined ? JSON.stringify(init.body) : undefined),
  })
}

function segs(path: string) {
  return { params: Promise.resolve({ path: path.split("?")[0].split("/").filter(Boolean) }) }
}

async function get(path: string, headers?: Record<string, string>) {
  return GET(req(path, { headers }), segs(path))
}

async function post(path: string, body: unknown, extra?: { rawBody?: string }) {
  return POST(req(path, { method: "POST", body, rawBody: extra?.rawBody }), segs(path))
}

function movie(id: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    title: `Movie ${id}`,
    overview: "Plot",
    genres: [{ id: 18, name: "Drama" }],
    vote_average: 8.4,
    vote_count: 100,
    runtime: 139,
    release_date: "1999-10-15",
    poster_path: "/poster.jpg",
    backdrop_path: "/backdrop.jpg",
    external_ids: { imdb_id: "tt0137523" },
    ...extra,
  }
}

function show(id: number) {
  return {
    id,
    name: "Show",
    overview: "Plot",
    genres: [],
    vote_average: 9,
    vote_count: 10,
    first_air_date: "2008-01-20",
    poster_path: "/show.jpg",
    backdrop_path: "/show-bd.jpg",
    networks: [{ id: 1, name: "AMC", logo_path: null, origin_country: "US" }],
    external_ids: { imdb_id: "tt0903747", tvdb_id: 81189 },
    seasons: [
      { id: 10, season_number: 1, name: "Season 1", episode_count: 2, air_date: "2008-01-20", poster_path: "/s1.jpg" },
      { id: 11, season_number: 0, name: "Specials", episode_count: 1, air_date: "2009-02-17", poster_path: null },
      { id: 12, season_number: 2, name: "Season 2", episode_count: 1, air_date: "2009-03-08", poster_path: "/s2.jpg" },
    ],
  }
}

function season(n: number, episodes: { e: number; date: string; still?: string | null }[]) {
  return {
    id: 100 + n,
    season_number: n,
    name: `Season ${n}`,
    overview: "",
    episodes: episodes.map(({ e, date, still }) => ({
      id: n * 100 + e,
      episode_number: e,
      season_number: n,
      name: `Ep ${e}`,
      overview: "",
      still_path: still === undefined ? `/still-${n}-${e}.jpg` : still,
      air_date: date,
    })),
  }
}

beforeEach(() => {
  vi.stubEnv("PICTORIUM_MULTI_USER", "")
  vi.stubEnv("PICTORIUM_HOSTED_BY", "")
  vi.stubEnv("PICTORIUM_PLEX_PROVIDER", "")
  tmdbCtl.keys = { tmdb: { key: "space-key", source: "namespace" } }
  tmdbCtl.keyCalls = []
  tmdbCtl.details = new Map<string, Record<string, unknown>>([
    ["movie:550", movie(550)],
    ["movie:551", movie(551, { title: "Fight Club", release_date: "2004-01-01" })],
    ["tv:1396", show(1396)],
  ])
  tmdbCtl.seasons = new Map([
    ["1396:1", season(1, [{ e: 1, date: "2008-01-20" }, { e: 2, date: "2008-01-27", still: null }])],
    ["1396:2", season(2, [{ e: 1, date: "2009-03-08" }])],
    ["1396:0", season(0, [{ e: 1, date: "2009-02-17" }])],
  ])
  tmdbCtl.movieResults = []
  tmdbCtl.tvResults = []
  tmdbCtl.apiKeysSeen = new Set()
  tmdbCtl.fail = null
  tmdbCtl.findImdb.mockClear()
  rlCtl.ok = true
  rlCtl.keys = []
  rlCtl.buckets = []
  usersCtl.existing = new Set([SPACE])
  tokenCtl.map = new Map([[TOKEN, SPACE]])
  tokenCtl.fail = false
  defaultsCtl.value = {}
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("provider definition", () => {
  it("describes the movie provider", async () => {
    const res = await get("movie")
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.MediaProvider.identifier).toBe("tv.plex.agents.custom.pictorium.movie")
    expect(body.MediaProvider.Types).toEqual([{ type: 1, Scheme: [{ scheme: "tv.plex.agents.custom.pictorium.movie" }] }])
    expect(body.MediaProvider.Feature).toEqual([
      { type: "metadata", key: "/library/metadata" },
      { type: "match", key: "/library/metadata/matches" },
    ])
  })

  it("describes the TV provider with show, season and episode types", async () => {
    const body = await (await get("tv")).json()
    expect(body.MediaProvider.Types.map((t: { type: number }) => t.type)).toEqual([2, 3, 4])
  })

  it("answers 404 for unknown kinds and paths, 405 for wrong methods", async () => {
    expect((await get("music")).status).toBe(404)
    expect((await get("movie/library/other/1")).status).toBe(404)
    expect((await get("movie/library/metadata/tmdb-movie-550/cast")).status).toBe(404)
    expect((await get("movie/library/metadata/matches")).status).toBe(405)
    expect((await post("movie/library/metadata/tmdb-movie-550", {})).status).toBe(405)
  })

  it("rate-limits every request in the dedicated plex bucket", async () => {
    await get("movie")
    expect(rlCtl.buckets).toEqual(["plex"])
    rlCtl.ok = false
    const res = await get("movie/library/metadata/tmdb-movie-550")
    expect(res.status).toBe(429)
    expect(res.headers.get("Retry-After")).toBe("7")
  })
})

describe("shared hosting", () => {
  it("is off on multi-user and ElfHosted instances unless the operator opts in", async () => {
    vi.stubEnv("PICTORIUM_MULTI_USER", "1")
    expect((await get(`u/${SPACE}/movie`)).status).toBe(404)
    vi.stubEnv("PICTORIUM_MULTI_USER", "")
    vi.stubEnv("PICTORIUM_HOSTED_BY", "elfhosted")
    expect((await get("movie")).status).toBe(404)
    vi.stubEnv("PICTORIUM_PLEX_PROVIDER", "1")
    expect((await get("movie")).status).toBe(200)
  })

  it("can be switched off on a personal instance", async () => {
    vi.stubEnv("PICTORIUM_PLEX_PROVIDER", "0")
    expect((await get("movie")).status).toBe(404)
  })

  describe("multi-user", () => {
    beforeEach(() => {
      vi.stubEnv("PICTORIUM_MULTI_USER", "1")
      vi.stubEnv("PICTORIUM_PLEX_PROVIDER", "1")
    })

    it("requires a media server token, never a UUID", async () => {
      expect((await get("movie")).status).toBe(400)
      expect((await get(`u/${SPACE}/movie`)).status).toBe(404)
      expect((await get("t/not-a-token/movie")).status).toBe(404)
    })

    it("answers 404 for an unknown or revoked token, after the anonymous rate limit", async () => {
      const res = await get(`t/${REVOKED}/movie/library/metadata/tmdb-movie-550`)
      expect(res.status).toBe(404)
      expect(rlCtl.keys).toEqual(["ip"])
      expect(tmdbCtl.keyCalls).toEqual([])
    })

    it("answers 503 when the token store is down", async () => {
      tokenCtl.fail = true
      expect((await get(`t/${TOKEN}/movie`)).status).toBe(503)
    })

    it("serves the space: per-space bucket, space keys, the token (not the UUID) in image URLs", async () => {
      defaultsCtl.value = { episodeThumbnails: true }
      const res = await get(`t/${TOKEN}/movie/library/metadata/tmdb-movie-550`)
      expect(res.status).toBe(200)
      expect(rlCtl.keys).toHaveLength(1)
      expect(rlCtl.keys[0].endsWith(`|user:${SPACE}`)).toBe(true)
      expect(tmdbCtl.keyCalls[0][1]).toBe(SPACE)
      const text = await res.text()
      expect(text).not.toContain(SPACE)
      const meta = JSON.parse(text).MediaContainer.Metadata[0]
      const thumb = new URL(meta.thumb)
      expect(thumb.origin).toBe(ORIGIN)
      expect(thumb.pathname).toBe("/api/poster/movie/550")
      expect(thumb.searchParams.get("mst")).toBe(TOKEN)
      expect(thumb.searchParams.has("u")).toBe(false)

      const ep = await get(`t/${TOKEN}/tv/library/metadata/tmdb-episode-1396-1-1`)
      const epText = await ep.text()
      expect(epText).not.toContain(SPACE)
      const epThumb = new URL(JSON.parse(epText).MediaContainer.Metadata[0].thumb)
      expect(epThumb.pathname).toBe("/api/thumbnail/tv/1396/season/1/episode/1")
      expect(epThumb.searchParams.get("mst")).toBe(TOKEN)
    })

    it("refuses tokens on a single-user instance", async () => {
      vi.stubEnv("PICTORIUM_MULTI_USER", "")
      expect((await get(`t/${TOKEN}/movie`)).status).toBe(404)
    })
  })
})

describe("keys", () => {
  it("never takes a TMDB key from the request", async () => {
    const res = await GET(
      req("movie/library/metadata/tmdb-movie-550?api_key=url-key", { headers: { "x-api-key": "header-key" } }),
      segs("movie/library/metadata/tmdb-movie-550"),
    )
    expect(res.status).toBe(200)
    const keyReq = tmdbCtl.keyCalls[0][0] as { headers: Headers; nextUrl?: unknown; url?: unknown }
    expect(keyReq.headers.get("x-api-key")).toBeNull()
    expect(keyReq.nextUrl).toBeUndefined()
    expect(keyReq.url).toBeUndefined()
    expect([...tmdbCtl.apiKeysSeen]).toEqual(["space-key"])
    const text = JSON.stringify(await res.json())
    expect(text).not.toContain("url-key")
    expect(text).not.toContain("header-key")
    expect(text).not.toContain("space-key")
  })

  it("answers 503 when the space has no TMDB key", async () => {
    tmdbCtl.keys = { tmdb: { key: undefined, source: "none" } }
    expect((await get("movie/library/metadata/tmdb-movie-550")).status).toBe(503)
  })
})

describe("metadata", () => {
  it("returns a movie with the Pictorium poster first and the TMDB poster as fallback", async () => {
    const res = await get("movie/library/metadata/tmdb-movie-550")
    expect(res.status).toBe(200)
    const c = (await res.json()).MediaContainer
    expect(c.identifier).toBe("tv.plex.agents.custom.pictorium.movie")
    expect(c.size).toBe(1)
    const m = c.Metadata[0]
    expect(m).toMatchObject({
      ratingKey: "tmdb-movie-550",
      key: "/library/metadata/tmdb-movie-550",
      guid: "tv.plex.agents.custom.pictorium.movie://movie/tmdb-movie-550",
      type: "movie",
      title: "Movie 550",
      year: 1999,
      originallyAvailableAt: "1999-10-15",
      duration: 139 * 60_000,
      art: "https://image.tmdb.org/t/p/original/backdrop.jpg",
    })
    expect(m.Guid).toEqual([{ id: "imdb://tt0137523" }, { id: "tmdb://550" }])
    expect(new URL(m.thumb).pathname).toBe("/api/poster/movie/550")
    expect(new URL(m.thumb).searchParams.get("shape")).toBe("poster")
    expect(m.Image.map((i: { type: string; url: string }) => [i.type, i.url.startsWith(ORIGIN)])).toEqual([
      ["coverPoster", true],
      ["coverPoster", false],
      ["background", false],
    ])
  })

  it("serves the images endpoint", async () => {
    const c = (await (await get("movie/library/metadata/tmdb-movie-550/images")).json()).MediaContainer
    expect(c.size).toBe(3)
    expect(c.Image[0].type).toBe("coverPoster")
  })

  it("answers 404 for keys of another kind, malformed keys and missing titles", async () => {
    expect((await get("tv/library/metadata/tmdb-movie-550")).status).toBe(404)
    expect((await get("movie/library/metadata/tmdb-show-1396")).status).toBe(404)
    expect((await get("movie/library/metadata/550")).status).toBe(404)
    expect((await get("movie/library/metadata/tmdb-movie-404")).status).toBe(404)
  })

  it("does not leak upstream errors", async () => {
    tmdbCtl.fail = new Error("TMDB fetch failed: 500 secret detail")
    const res = await get("movie/library/metadata/tmdb-movie-550")
    expect(res.status).toBe(502)
    expect(await res.text()).not.toContain("secret")
    expect(res.headers.get("Cache-Control")).toBe("no-store")
  })

  it("returns a show with its seasons as children", async () => {
    const m = (await (await get("tv/library/metadata/tmdb-show-1396?includeChildren=1")).json()).MediaContainer.Metadata[0]
    expect(m.type).toBe("show")
    expect(m.Guid).toEqual([{ id: "imdb://tt0903747" }, { id: "tmdb://1396" }, { id: "tvdb://81189" }])
    expect(m.Network).toEqual([{ tag: "AMC" }])
    expect(m.Children.size).toBe(3)
    expect(m.Children.Metadata.map((s: { index: number }) => s.index)).toEqual([0, 1, 2])
    expect(m.Children.Metadata[1]).toMatchObject({
      ratingKey: "tmdb-season-1396-1",
      parentRatingKey: "tmdb-show-1396",
      parentType: "show",
      thumb: "https://image.tmdb.org/t/p/original/s1.jpg",
    })
  })

  it("leaves children out unless asked", async () => {
    const m = (await (await get("tv/library/metadata/tmdb-show-1396")).json()).MediaContainer.Metadata[0]
    expect(m.Children).toBeUndefined()
  })

  it("pages children with 1-based X-Plex-Container-Start", async () => {
    const c = (await (await get("tv/library/metadata/tmdb-show-1396/children", {
      "X-Plex-Container-Start": "2",
      "X-Plex-Container-Size": "1",
    })).json()).MediaContainer
    expect(c).toMatchObject({ offset: 1, totalSize: 3, size: 1 })
    expect(c.Metadata[0].index).toBe(1)
  })

  it("lists every episode as show grandchildren", async () => {
    const c = (await (await get("tv/library/metadata/tmdb-show-1396/grandchildren")).json()).MediaContainer
    expect(c.totalSize).toBe(4)
    expect(c.Metadata.map((e: { ratingKey: string }) => e.ratingKey)).toEqual([
      "tmdb-episode-1396-0-1", "tmdb-episode-1396-1-1", "tmdb-episode-1396-1-2", "tmdb-episode-1396-2-1",
    ])
  })

  it("returns an episode with parents and the raw still by default", async () => {
    const m = (await (await get("tv/library/metadata/tmdb-episode-1396-1-1")).json()).MediaContainer.Metadata[0]
    expect(m).toMatchObject({
      type: "episode",
      index: 1,
      parentIndex: 1,
      parentRatingKey: "tmdb-season-1396-1",
      grandparentRatingKey: "tmdb-show-1396",
      grandparentTitle: "Show",
      thumb: "https://image.tmdb.org/t/p/original/still-1-1.jpg",
    })
    expect(new URL(m.grandparentThumb).pathname).toBe("/api/poster/series/1396")
  })

  it("uses the Pictorium episode thumbnail when the space enabled it", async () => {
    defaultsCtl.value = { episodeThumbnails: true }
    const m = (await (await get("tv/library/metadata/tmdb-episode-1396-1-1")).json()).MediaContainer.Metadata[0]
    const thumb = new URL(m.thumb)
    expect(thumb.pathname).toBe("/api/thumbnail/tv/1396/season/1/episode/1")
    expect(thumb.searchParams.get("still")).toBe("/still-1-1.jpg")
    expect(m.Image.map((i: { type: string }) => i.type)).toEqual(["snapshot", "snapshot"])
  })

  it("answers 404 for an episode TMDB does not have", async () => {
    expect((await get("tv/library/metadata/tmdb-episode-1396-1-9")).status).toBe(404)
    expect((await get("tv/library/metadata/tmdb-season-1396-7")).status).toBe(404)
  })
})

describe("match", () => {
  it("prefers the result with the exact title and year", async () => {
    tmdbCtl.movieResults = [
      { id: 551, media_type: "movie", title: "Fight Club", release_date: "2004-01-01", poster_path: null },
      { id: 550, media_type: "movie", title: "Fight Club", release_date: "1999-10-15", poster_path: "/p.jpg" },
    ]
    tmdbCtl.details.set("movie:550", movie(550, { title: "Fight Club" }))
    const c = (await (await post("movie/library/metadata/matches", { type: 1, title: "Fight Club", year: 1999 })).json()).MediaContainer
    expect(c.size).toBe(1)
    expect(c.Metadata[0].ratingKey).toBe("tmdb-movie-550")
  })

  it("resolves an IMDb guid without searching", async () => {
    const c = (await (await post("movie/library/metadata/matches", { type: 1, guid: "imdb://tt0137523", title: "x" })).json()).MediaContainer
    expect(tmdbCtl.findImdb).toHaveBeenCalledWith("tt0137523", "movie", "space-key", expect.anything())
    expect(c.Metadata[0].ratingKey).toBe("tmdb-movie-550")
  })

  it("resolves a {tmdb-…} tag in the file name", async () => {
    const c = (await (await post("movie/library/metadata/matches", {
      type: 1,
      title: "Whatever",
      filename: "/Movies/Fight Club (1999) {tmdb-551}/Fight Club.mkv",
    })).json()).MediaContainer
    expect(c.Metadata[0].ratingKey).toBe("tmdb-movie-551")
  })

  it("returns candidates for a manual search", async () => {
    tmdbCtl.movieResults = Array.from({ length: 15 }, (_, i) => ({
      id: 1000 + i, media_type: "movie", title: `Star ${i}`, release_date: "2000-01-01", poster_path: "/x.jpg",
    }))
    const res = await post("movie/library/metadata/matches", { type: 1, title: "Star", manual: 1 })
    const c = (await res.json()).MediaContainer
    expect(c.size).toBe(10)
    expect(c.Metadata[0]).toMatchObject({ type: "movie", ratingKey: "tmdb-movie-1000", thumb: "https://image.tmdb.org/t/p/original/x.jpg" })
    expect(res.headers.get("Cache-Control")).toBe("no-store")
  })

  it("answers an empty container when nothing matches", async () => {
    const c = (await (await post("movie/library/metadata/matches", { type: 1, title: "Nothing" })).json()).MediaContainer
    expect(c).toMatchObject({ size: 0, totalSize: 0, Metadata: [] })
  })

  it("rejects bad input", async () => {
    expect((await post("movie/library/metadata/matches", { type: 1 })).status).toBe(400)
    expect((await post("movie/library/metadata/matches", { type: 2, title: "Show" })).status).toBe(400)
    expect((await post("movie/library/metadata/matches", { title: "No type" })).status).toBe(400)
    expect((await post("movie/library/metadata/matches", null, { rawBody: "{nope" })).status).toBe(400)
    expect((await post("movie/library/metadata/matches", null, { rawBody: JSON.stringify({ type: 1, title: "x".repeat(20_000) }) })).status).toBe(413)
  })

  it("matches a season by show title and index, with episodes", async () => {
    tmdbCtl.tvResults = [{ id: 1396, media_type: "tv", name: "Show", first_air_date: "2008-01-20", poster_path: null }]
    const c = (await (await post("tv/library/metadata/matches", {
      type: 3, parentTitle: "Show", index: 1, includeChildren: 1,
    })).json()).MediaContainer
    expect(c.Metadata[0].ratingKey).toBe("tmdb-season-1396-1")
    expect(c.Metadata[0].Children.size).toBe(2)
  })

  it("matches an episode by tvdb guid of the show and S/E", async () => {
    const c = (await (await post("tv/library/metadata/matches", {
      type: 4, grandparentTitle: "Show", grandparentGuid: "tvdb://81189", parentIndex: 2, index: 1,
    })).json()).MediaContainer
    expect(c.Metadata[0].ratingKey).toBe("tmdb-episode-1396-2-1")
  })

  it("matches an episode by air date", async () => {
    tmdbCtl.tvResults = [{ id: 1396, media_type: "tv", name: "Show", first_air_date: "2008-01-20", poster_path: null }]
    const c = (await (await post("tv/library/metadata/matches", {
      type: 4, grandparentTitle: "Show", date: "2008-01-27",
    })).json()).MediaContainer
    expect(c.Metadata[0].ratingKey).toBe("tmdb-episode-1396-1-2")
  })

  it("matches by our own guid", async () => {
    const c = (await (await post("tv/library/metadata/matches", {
      type: 4, guid: "tv.plex.agents.custom.pictorium.tv://episode/tmdb-episode-1396-1-1",
    })).json()).MediaContainer
    expect(c.Metadata[0].ratingKey).toBe("tmdb-episode-1396-1-1")
  })
})
