import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getJWRankings, getJWTitles, __resetJWRankingsCache, resolveJWGenreCode } from "@/lib/justwatch"
import { jwFallbackSupported } from "@/lib/streaming-catalogs"

function movieResponse() {
  return Response.json({ data: { streamingCharts: { edges: [{
    streamingChartInfo: { rank: 2 },
    node: { content: { title: "English fallback title", externalIds: { tmdbId: 98765, imdbId: "tt100" } } },
  }] } } })
}

beforeEach(() => {
  __resetJWRankingsCache()
  vi.restoreAllMocks()
})
afterEach(() => {
  vi.restoreAllMocks()
  __resetJWRankingsCache()
})

describe("Taiwan rankings", () => {
  it("requests real Taiwan daily charts; English title fallback does not change the region or official rank", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(movieResponse())
    const result = await getJWRankings("MOVIE", "TW", 20, undefined, "zh-TW")
    expect(result).toMatchObject([{ tmdbId: 98765, rank: 2, title: "English fallback title" }])
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body)).variables).toMatchObject({
      country: "TW", countryStreamingCharts: "TW", language: "en-US",
      filter: { objectType: "MOVIE" },
    })
  })

  it("never requests or caches worldwide chart rows if JustWatch rejects Taiwan", async () => {
    const denied = () => Response.json({ errors: [{
      message: 'locale by the country code: couldn\'t get locale with country code "TW" from locale map',
      extensions: { code: "BAD_REQUEST" },
    }], data: null })
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(denied()).mockResolvedValueOnce(denied())
    await expect(getJWRankings("MOVIE", "TW", 20, undefined, "zh-TW")).rejects.toThrow("Taiwan")
    await expect(getJWRankings("MOVIE", "TW", 20, undefined, "zh-TW", undefined, undefined, true)).rejects.toThrow("Taiwan")
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const call of fetch.mock.calls) {
      expect(JSON.parse(String(call[1]?.body)).variables.countryStreamingCharts).toBe("TW")
    }
  })

  it("requests Taiwan popular/trending, not an English-speaking region", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ data: { popularTitles: { edges: [] } } }))
    await getJWTitles({ objectType: "SHOW", country: "TW", language: "zh-TW", sortBy: "TRENDING" })
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body)).variables).toMatchObject({
      country: "TW", language: "en-US", sortBy: "TRENDING", filter: { objectTypes: ["SHOW"] },
    })
  })

  it("enables only the provider pairs verified by TW chart probes", () => {
    for (const key of ["netflix", "prime", "disney", "apple", "hbo", "crunchyroll"] as const) {
      expect(jwFallbackSupported(key, "TW"), key).toBe(true)
    }
    expect(jwFallbackSupported("now", "TW")).toBe(false)
    expect(jwFallbackSupported("paramount", "TW")).toBe(false)
  })

  it("maps Taiwan genre vocabulary to native ranking filters", () => {
    expect(resolveJWGenreCode("劇情")).toBe("drm")
    expect(resolveJWGenreCode("科幻與奇幻")).toBe("scf")
    expect(resolveJWGenreCode("紀錄片")).toBe("doc")
    expect(resolveJWGenreCode("懸疑")).toBe("mys")
    expect(resolveJWGenreCode("全部")).toBeNull()
  })
})
