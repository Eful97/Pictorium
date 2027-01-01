import { afterEach, describe, expect, it, vi } from "vitest"
import { gunzipSync } from "node:zlib"
import { NextRequest } from "next/server"
import { GET } from "@/app/api/tmdb/trending/route"
import { cacheClear } from "@/lib/cache"
import { __clearTMDBCache } from "@/lib/tmdb"
import { __resetJWRankingsCache } from "@/lib/justwatch"
import { __resetChartGenerationForTest } from "@/lib/chart-generation"

vi.mock("@/lib/server-defaults", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/server-defaults")>()
  return { ...mod, getServerDefaults: vi.fn(() => ({ region: "TW" })), getServerDefaultsChecked: vi.fn(async () => ({ region: "TW" })) }
})

afterEach(() => {
  vi.restoreAllMocks()
  cacheClear()
  __clearTMDBCache()
  __resetJWRankingsCache()
  __resetChartGenerationForTest()
})

describe("Taiwan trending user-facing route", () => {
  it("uses Taiwan rankings and enriches names with Taiwan TMDB metadata", async () => {
    const chartCountries: unknown[] = []
    const languages: string[] = []
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes("apis.justwatch.com")) {
        const { variables } = JSON.parse(String(init?.body))
        chartCountries.push(variables.countryStreamingCharts)
        const id = variables.filter.objectType === "SHOW" ? 3001 : 3002
        return Response.json({ data: { streamingCharts: { edges: [{
          streamingChartInfo: { rank: 1 },
          node: { content: { title: "Fallback English", externalIds: { tmdbId: id, imdbId: `tt${id}` } } },
        }] } } })
      }
      if (url.includes("api.themoviedb.org")) {
        const parsed = new URL(url)
        const id = Number(parsed.pathname.match(/\/(movie|tv)\/(\d+)/)?.[2])
        if (parsed.pathname.endsWith("/images")) return Response.json({ posters: [], logos: [], backdrops: [] })
        languages.push(parsed.searchParams.get("language") ?? "")
        return Response.json({
          id, ...(id === 3001 ? { name: "台灣影集名稱" } : { title: "台灣電影名稱" }),
          poster_path: "/p.jpg", release_date: "2024-01-01", first_air_date: "2024-01-01", genres: [],
        })
      }
      throw new Error(`unexpected request ${url}`)
    })
    const response = await GET(new NextRequest("http://localhost/api/tmdb/trending?region=TW&api_key=testkey"))
    expect(response.status).toBe(200)
    const buf = Buffer.from(await response.arrayBuffer())
    const body = JSON.parse(response.headers.get("content-encoding")?.includes("gzip") ? gunzipSync(buf).toString() : buf.toString())
    expect(body.movies).toMatchObject([{ id: 3002, rank: 1, title: "台灣電影名稱" }])
    expect(body.tv).toMatchObject([{ id: 3001, rank: 1, name: "台灣影集名稱" }])
    expect(chartCountries.length).toBeGreaterThan(0)
    expect(chartCountries.every((code) => code === "TW")).toBe(true)
    expect(languages.length).toBeGreaterThan(0)
    expect(languages.every((locale) => locale === "zh-TW")).toBe(true)
  })
})
