import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET } from "@/app/meta/[type]/[id]/route"
import { getServerDefaultsChecked } from "@/lib/server-defaults"
import { cacheClear } from "@/lib/cache"
import { __clearTMDBCache } from "@/lib/tmdb"

/** The title logo and the poster URL Stremio receives follow the saved title language. */
vi.mock("@/lib/store", () => ({
  getAll: vi.fn(async () => []),
  getById: vi.fn(async () => null),
  upsert: vi.fn(),
  getImdbAlias: vi.fn(async () => null),
}))
vi.mock("@/lib/server-defaults", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/server-defaults")>(),
  getServerDefaultsChecked: vi.fn(),
}))
vi.mock("@/lib/catalog-epoch", () => ({
  getCatalogEpoch: vi.fn(async () => "e1"),
  bumpCatalogEpoch: vi.fn(async () => "e1"),
}))
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn(() => ({ ok: true, retAfter: 0 })),
  rateLimitKey: vi.fn(() => "test"),
  rateLimitResponse: vi.fn(() => new Response("rate limited", { status: 429 })),
}))

const DETAILS = {
  id: 550, title: "Titolo", overview: "", release_date: "1999-10-15", runtime: 139,
  vote_average: 8.4, vote_count: 1000, original_language: "en", genres: [{ id: 18, name: "Dramma" }],
  backdrop_path: "/bd.jpg", poster_path: "/p.jpg", status: "Released",
  external_ids: { imdb_id: "tt0137523", tvdb_id: null, wikidata_id: null },
  credits: { cast: [], crew: [] }, videos: { results: [] },
}
const logo = (lang: string) => ({ file_path: `/logo-${lang}.png`, iso_639_1: lang, vote_average: 0, vote_count: 0, width: 400, height: 200, aspect_ratio: 2 })

async function meta(titleLang?: string) {
  vi.mocked(getServerDefaultsChecked).mockResolvedValue({ badgeStyle: "shadow", titleLang } as never)
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes("/find/")) return Response.json({ movie_results: [{ id: 550, title: "Titolo" }] })
    if (url.includes("/images?")) {
      const langs = decodeURIComponent(new URL(url).searchParams.get("include_image_language") ?? "").split(",")
      return Response.json({ id: 550, posters: [], backdrops: [], logos: langs.filter((l) => l !== "null").map(logo) })
    }
    if (url.includes("/movie/550")) return Response.json(DETAILS)
    return new Response("not found", { status: 404 })
  })
  const req = new NextRequest("http://localhost:3000/meta/movie/tt0137523.json?api_key=k&region=IT&lang=it")
  const res = await GET(req, { params: Promise.resolve({ type: "movie", id: "tt0137523.json" }) })
  expect(res.status).toBe(200)
  const body = await res.json()
  const details = fetchSpy.mock.calls.map((c) => String(c[0])).find((u) => u.includes("/movie/550?"))
  return { logo: body.meta.logo as string, poster: new URL(body.meta.poster).searchParams, details }
}

describe("title language in Stremio meta", () => {
  beforeEach(() => { cacheClear(); __clearTMDBCache() })
  afterEach(() => { cacheClear(); __clearTMDBCache(); vi.restoreAllMocks() })

  it("no choice: logo in the poster language and an unchanged poster URL", async () => {
    const r = await meta()
    expect(r.logo).toContain("/logo-it.png")
    expect(r.poster.has("tlang")).toBe(false)
  })

  it.each(["en", "fr"])("title language %s: its logo and poster parameter, details stay localized", async (titleLang) => {
    const r = await meta(titleLang)
    expect(r.logo).toContain(`/logo-${titleLang}.png`)
    expect(r.poster.get("tlang")).toBe(titleLang)
    expect(r.poster.get("lang")).toBe("it")
    expect(r.details).toContain("language=it")
  })
})
