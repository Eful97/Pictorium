import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const chart = Array.from({ length: 250 }, (_, i) => `tt${1000000 + i}`)
const filler = Array.from({ length: 1200 }, (_, i) => 90_000_000 + i)

function snapshot() {
  const none = () => ({ win: [] as number[], nom: [] as number[] })
  return {
    version: 1,
    generatedAt: "2026-12-24T04:43:10Z",
    awards: {
      movie: { Oscar: { win: [346698], nom: filler }, Cannes: none(), Venezia: none(), BAFTA: none(), "Golden Globe": none(), David: none() },
      tv: { Emmy: { win: [99999991], nom: [] as number[] }, "Golden Globe": none() },
    },
    top250: chart,
  }
}

describe("awards remote snapshot", () => {
  const fetchMock = vi.fn()
  const serve = (body: unknown, status = 200) => fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status, headers: { etag: '"v1"' } }))

  async function load() {
    vi.resetModules()
    return import("@/lib/awards-remote")
  }

  beforeEach(() => {
    vi.stubEnv("PICTORIUM_AWARDS_URL", "https://example.test/awards.json")
    vi.stubGlobal("fetch", fetchMock)
    fetchMock.mockReset()
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it("answers from the bundled lists before the snapshot is loaded", async () => {
    serve(snapshot())
    const m = await load()
    expect(m.lookupAwardsServer(346698, "movie")).toEqual({ wins: [], noms: ["Oscar", "Golden Globe"] })
    expect(m.remoteTop250()).toBeNull()
  })

  it("adds new facts, promotes a nominee and keeps media namespaces apart", async () => {
    serve(snapshot())
    const m = await load()
    expect(await m.refreshAwardsNow()).toBe(true)
    expect(m.lookupAwardsServer(346698, "movie")).toEqual({ wins: ["Oscar"], noms: ["Golden Globe"] })
    expect(m.lookupAwardsServer(99999991, "tv")).toEqual({ wins: ["Emmy"], noms: [] })
    expect(m.lookupAwardsServer(99999991, "movie")).toEqual({ wins: [], noms: [] })
    expect(m.remoteTop250()).toEqual(chart)
  })

  it("never removes a bundled award that the snapshot lacks", async () => {
    serve(snapshot())
    const m = await load()
    await m.refreshAwardsNow()
    expect(m.lookupAwardsServer(496243, "movie")).toEqual({ wins: ["Oscar", "Cannes"], noms: ["BAFTA"] })
  })

  it.each([
    ["wrong version", { ...snapshot(), version: 2 }],
    ["short chart", { ...snapshot(), top250: chart.slice(1) }],
    ["bad id", { ...snapshot(), awards: { ...snapshot().awards, tv: { Emmy: { win: ["x"], nom: [] }, "Golden Globe": { win: [], nom: [] } } } }],
    ["too few facts", { ...snapshot(), awards: { ...snapshot().awards, movie: { ...snapshot().awards.movie, Oscar: { win: [1], nom: [] } } } }],
    ["not an object", null],
  ])("refuses a broken snapshot: %s", async (_name, body) => {
    serve(body)
    const m = await load()
    expect(await m.refreshAwardsNow()).toBe(false)
    expect(m.remoteTop250()).toBeNull()
  })

  it("keeps the last good snapshot when the next refresh fails", async () => {
    serve(snapshot())
    const m = await load()
    await m.refreshAwardsNow()
    serve({}, 500)
    expect(await m.refreshAwardsNow()).toBe(false)
    expect(m.remoteTop250()).toEqual(chart)
  })

  it("feeds the Top 100 badge without contacting IMDb", async () => {
    serve(snapshot())
    const m = await load()
    await m.refreshAwardsNow()
    fetchMock.mockClear()
    const { isImdbTop100 } = await import("@/lib/imdb-top250")
    expect(await isImdbTop100(chart[99])).toBe(true)
    expect(await isImdbTop100(chart[100])).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("can be turned off", async () => {
    vi.stubEnv("PICTORIUM_AWARDS_URL", "off")
    const m = await load()
    expect(await m.refreshAwardsNow()).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
