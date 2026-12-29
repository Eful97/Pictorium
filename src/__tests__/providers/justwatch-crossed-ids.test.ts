import { afterEach, describe, expect, it, vi } from "vitest"
import { getJWRankings } from "@/lib/justwatch"

vi.unmock("@/lib/jw-crossed-ids")

describe("JustWatch id incrociati", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("vince l'IMDb id quando il TMDB id appartiene a un altro film", async () => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL) =>
      String(url).includes("/meta/movie/tt1529235")
        ? json({ meta: { moviedb_id: 48415 } })
        : json({ data: { streamingCharts: { edges: [{
            streamingChartInfo: { rank: 19 },
            node: { content: { title: "Benvenuti al sud", externalIds: { tmdbId: "1493004", imdbId: "tt1529235" } } },
          }] } } }),
    ))

    const rows = await getJWRankings("MOVIE", "IT", 20, undefined, "it-IT")

    expect(rows).toMatchObject([{ tmdbId: 48415, imdbId: "tt1529235", rank: 19 }])
  })
})
