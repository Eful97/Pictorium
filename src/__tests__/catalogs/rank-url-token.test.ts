import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { familySlotKey, pinChartFamily, type ChartFamilyPin } from "@/lib/chart-generation"
import { normalizePosterCacheParams } from "@/lib/poster-runtime-cache"
import { withRankUrlTokens, type RankUrlContext } from "@/lib/rank-url-token"
import { getRegionDef } from "@/lib/regions"
import { getServerDefaults } from "@/lib/server-defaults"

vi.mock("@/lib/chart-generation", async (orig) => ({
  ...(await orig<typeof import("@/lib/chart-generation")>()),
  pinChartFamily: vi.fn(),
}))

const ORIGIN = "https://example.com"
const poster = (id: number, q = "region=IT", type = "movie") => `${ORIGIN}/api/poster/${type}/${id}?${q}`
const ctx = (): RankUrlContext => ({
  req: new NextRequest(`${ORIGIN}/catalog/movie/x.json`),
  region: getRegionDef("IT"),
  defaults: getServerDefaults(),
  userConfig: null,
  configParam: null,
  scopedUser: null,
})

type Row = { tmdbId: number; rank: number; trend?: string }
const pin = (rows: Row[] | null, id: string) =>
  ({ id: rows ? id : "live", snapshot: rows ? { rows, status: "ok" } : null }) as unknown as ChartFamilyPin

function charts(byFamily: Record<string, Row[] | null>, id?: string) {
  vi.mocked(pinChartFamily).mockImplementation(async ({ family }) => pin(byFamily[family] ?? null, id ?? familySlotKey(family)))
}

async function run(posters: string[]): Promise<string[]> {
  const res = await withRankUrlTokens(Response.json({ metas: posters.map((p) => ({ poster: p })) }), ctx())
  return (await res.json()).metas.map((m: { poster: string }) => m.poster)
}
const rc = (url: string) => new URL(url).searchParams.get("rc")

describe("rank version in poster URLs (rc=)", () => {
  beforeEach(() => { vi.mocked(pinChartFamily).mockReset() })

  it("changes only the URLs of the titles whose rank moved", async () => {
    const list = [1, 2, 3, 99].map((id) => poster(id))
    charts({ "jw:movie:charts": [{ tmdbId: 1, rank: 1 }, { tmdbId: 2, rank: 14 }, { tmdbId: 3, rank: 15 }], "anime:movie": [] })
    const before = await run(list)
    charts({ "jw:movie:charts": [{ tmdbId: 1, rank: 1 }, { tmdbId: 2, rank: 15 }, { tmdbId: 3, rank: 14 }], "anime:movie": [] })
    const after = await run(list)
    expect(before.map(rc)).toEqual(["1", "14", "15", "0"])
    expect(after.map(rc)).toEqual(["1", "15", "14", "0"])
    expect(before.map((u, i) => u === after[i])).toEqual([true, false, false, true])
  })

  it("covers the arrow, the anime rank, ranks past 20 and each media type", async () => {
    charts({
      "jw:movie:charts": [{ tmdbId: 1, rank: 4, trend: "UP" }, { tmdbId: 2, rank: 21 }],
      "anime:movie": [{ tmdbId: 7, rank: 1 }],
      "jw:series:charts": [{ tmdbId: 1, rank: 9 }],
      "anime:series": [],
    })
    const out = await run([poster(1, "rt=1"), poster(1), poster(2), poster(7), poster(1, "region=IT", "series")])
    expect(out.map(rc)).toEqual(["4u", "4", "0", "0a1", "9"])
  })

  it("leaves foreign, rank-off and manual-rank posters untouched", async () => {
    charts({ "jw:movie:charts": [{ tmdbId: 1, rank: 4 }], "anime:movie": [] })
    const list = [poster(1, "ranking=0"), poster(1, "rank=3"), poster(1, "rk=3"), "https://image.tmdb.org/t/p/w500/a.jpg"]
    expect(await run(list)).toEqual(list)
    expect(pinChartFamily).not.toHaveBeenCalled()
  })

  it("fails open and marks the single unknown source", async () => {
    charts({})
    expect(await run([poster(1)])).toEqual([poster(1)])
    vi.mocked(pinChartFamily).mockRejectedValue(new Error("down"))
    expect(await run([poster(1)])).toEqual([poster(1)])
    charts({ "jw:movie:charts": [{ tmdbId: 1, rank: 4 }] })
    expect((await run([poster(1)])).map(rc)).toEqual(["4ax"])
  })

  it("does not reuse a plain URL while the saved chart is from a previous slot", async () => {
    charts({ "jw:movie:charts": [{ tmdbId: 1, rank: 14 }], "anime:movie": [] }, "20200101-00")
    expect((await run([poster(1)])).map(rc)).toEqual([`14s${familySlotKey("jw:movie:charts")}`])
  })

  it("never splits the server poster cache", () => {
    const key = (q: string) => normalizePosterCacheParams(new URLSearchParams(q)).toString()
    expect(key("region=IT&rc=14")).toBe(key("region=IT&rc=15"))
  })
})
