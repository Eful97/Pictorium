import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  fetchAggregatedRating,
  prefillMdbRatings,
  __resetMdblistBreaker,
  __resetMdbRawForTest,
  __resetRatingsNullForTest,
} from "@/lib/ratings"
import { cacheClear } from "@/lib/cache"
import { __resetMdbQuotaForTests, noteMdbQuotaSuccess } from "@/lib/mdblist-quota"
import { getMdbStats } from "@/lib/mdblist-stats"
import { resolveCustomRatingConfig } from "@/lib/custom-rating"
import { awaitRatings } from "@/app/api/poster/[type]/[id]/ratings-wait"
import { RATING_WAIT_MS } from "@/app/api/poster/[type]/[id]/constants"

type Init = { method?: string; body?: string }

const item = (imdb: string, tmdb?: number) => ({ ids: { imdb, tmdb }, ratings: [{ source: "imdb", score: 84 }] })

/** MDBList stub: POST answers the asked ids (minus `unknown`), GET one item. */
function mdblist(unknown: string[] = []) {
  return vi.fn(async (input: RequestInfo | URL, init?: Init) => {
    const url = String(input)
    if (!url.includes("mdblist.com")) return new Response("{}", { status: 404 })
    if (init?.method !== "POST") return Response.json(item(/(tt\w+)/.exec(url)![1]))
    const ids = (JSON.parse(init.body!) as { ids: string[] }).ids
    // Reversed on purpose: the real API does not preserve the request order.
    return Response.json(ids.filter((id) => !unknown.includes(id)).map((id) => item(id)).reverse())
  })
}

const calls = (mock: ReturnType<typeof mdblist>) =>
  mock.mock.calls
    .filter(([input]) => String(input).includes("mdblist.com"))
    .map(([input, init]) => `${init?.method ?? "GET"} ${new URL(String(input)).pathname}`)

const ask = (id: string, mediaType: "movie" | "tv" = "movie", signal?: AbortSignal) =>
  fetchAggregatedRating(id, "keyA", signal, { mediaType, requestedSources: ["imdb"], ratingWaitMs: 1500 })

function posterRatings(
  aggregatedRating: ReturnType<typeof ask>,
  neutralSample = false,
  reqRatingSources: Parameters<typeof awaitRatings>[0]["reqRatingSources"] = ["imdb"],
) {
  const titleMeta = { voteAverage: null } as Parameters<typeof awaitRatings>[2]
  return awaitRatings({
    aggregatedRating,
    ratingAbort: null,
    multiRatingOnly: false,
    ratingKeyFromRequest: false,
    neutralSample,
    demoSamples: false,
    sepDisplay: false,
    reqRatingSources,
    customRatingConfig: resolveCustomRatingConfig({ enabled: false }),
    separateNativeScale: false,
    showVoteCounts: false,
    separateRatingsMax: 3,
  }, [], titleMeta)
}

function reset() {
  cacheClear()
  __resetMdblistBreaker()
  __resetMdbRawForTest()
  __resetRatingsNullForTest()
  __resetMdbQuotaForTests()
}

beforeEach(() => {
  vi.stubEnv("PICTORIUM_MDBLIST_BATCH_WINDOW_MS", "30")
  reset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  reset()
})

async function parkKeyA() {
  const headers = new Headers({
    "X-RateLimit-Remaining": "0",
    "X-RateLimit-Reset": String(Math.floor(Date.now() / 1000) + 60),
  })
  expect(noteMdbQuotaSuccess(headers, "keyA")).toBe(true)
}

describe("MDBList micro-batching", () => {
  it.each([
    { method: "POST", ids: ["tt961", "tt962"], request: "POST /imdb/movie/" },
    { method: "GET", ids: ["tt963"], request: "GET /imdb/movie/tt963/" },
  ])("skips $method when the key is parked after enqueueing", async ({ ids, request }) => {
    vi.useFakeTimers()
    const fetchMock = mdblist()
    vi.stubGlobal("fetch", fetchMock)
    const titles = ids.map((id) => ({ id, type: "movie" }))
    const before = getMdbStats()

    prefillMdbRatings(titles, "keyA")
    await vi.advanceTimersByTimeAsync(29)
    await parkKeyA()
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(getMdbStats()).toEqual(before)

    // After reset, the same titles still need fetching.
    __resetMdbQuotaForTests()
    prefillMdbRatings(titles, "keyA")
    await vi.advanceTimersByTimeAsync(30)
    expect(calls(fetchMock)).toEqual([request])
  })

  it("still sends queued titles for a different key", async () => {
    vi.useFakeTimers()
    const fetchMock = mdblist()
    vi.stubGlobal("fetch", fetchMock)

    prefillMdbRatings([{ id: "tt964", type: "movie" }], "keyA")
    prefillMdbRatings([{ id: "tt965", type: "movie" }], "keyB")
    await vi.advanceTimersByTimeAsync(29)
    await parkKeyA()
    await vi.advanceTimersByTimeAsync(1)

    expect(calls(fetchMock)).toEqual(["GET /imdb/movie/tt965/"])
  })

  it("100 concurrent misses = 1 POST, every caller gets its own result", async () => {
    const fetchMock = mdblist()
    vi.stubGlobal("fetch", fetchMock)
    const before = getMdbStats()
    const results = await Promise.all(Array.from({ length: 100 }, (_, i) => ask(`tt90${1000 + i}`)))
    expect(results.every((r) => r?.sources.imdb === 8.4)).toBe(true)
    expect(calls(fetchMock)).toEqual(["POST /imdb/movie/"])
    expect(getMdbStats()).toEqual({
      ...before,
      requests: { ...before.requests, ratingBatch: before.requests.ratingBatch + 1 },
      batchTitles: before.batchTitles + 100,
    })
  })

  it("separate groups per type; a lone id keeps the GET", async () => {
    const fetchMock = mdblist()
    vi.stubGlobal("fetch", fetchMock)
    const before = getMdbStats()
    await Promise.all([ask("tt901"), ask("tt902"), ask("tt903", "tv")])
    expect(calls(fetchMock).sort()).toEqual(["GET /imdb/show/tt903/", "POST /imdb/movie/"])
    expect(getMdbStats()).toEqual({
      ...before,
      requests: {
        ...before.requests,
        ratingGet: before.requests.ratingGet + 1,
        ratingBatch: before.requests.ratingBatch + 1,
      },
      batchTitles: before.batchTitles + 2,
    })
  })

  it("an omitted id is a cached miss, never a single GET", async () => {
    const fetchMock = mdblist(["tt912"])
    vi.stubGlobal("fetch", fetchMock)
    const [a, b] = await Promise.all([ask("tt911"), ask("tt912")])
    expect(a?.sources.imdb).toBe(8.4)
    expect(b).toBeNull()
    __resetRatingsNullForTest()
    expect(await ask("tt912")).toBeNull()
    expect(calls(fetchMock)).toEqual(["POST /imdb/movie/"])
  })

  it.each([
    ["503", () => new Response("{}", { status: 503 })],
    ["404", () => new Response("{}", { status: 404 })],
    ["unexpected items", () => Response.json([{ nope: true }])],
  ])("failed batch (%s): transient, no fallback to single GETs", async (_name, respond) => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: Init) =>
      String(input).includes("mdblist.com") ? respond() : new Response("{}", { status: 404 }))
    vi.stubGlobal("fetch", fetchMock)
    expect(await Promise.all([ask("tt921"), ask("tt922")])).toEqual([null, null])
    expect(calls(fetchMock)).toEqual(["POST /imdb/movie/"])
  })

  it("every caller gone before the send = no request", async () => {
    const fetchMock = mdblist()
    vi.stubGlobal("fetch", fetchMock)
    const ctrl = new AbortController()
    const pending = [ask("tt931", "movie", ctrl.signal), ask("tt932", "movie", ctrl.signal)]
    ctrl.abort()
    await Promise.all(pending.map((p) => p.catch(() => null)))
    await new Promise((r) => setTimeout(r, 80))
    expect(calls(fetchMock)).toEqual([])
  })

  it("mixed catalog prefill: each title goes under its own type", async () => {
    const fetchMock = mdblist()
    vi.stubGlobal("fetch", fetchMock)
    prefillMdbRatings([
      { id: "tt951", type: "movie" }, { id: "tt952", type: "movie" },
      { id: "tt953", type: "series" }, { id: "tt954", type: "series" },
    ], "keyA")
    await Promise.all([ask("tt951"), ask("tt953", "tv")])
    expect(calls(fetchMock).sort()).toEqual(["POST /imdb/movie/", "POST /imdb/show/"])
  })

  it("catalog prefill: the page costs one POST and its posters none", async () => {
    const fetchMock = mdblist()
    vi.stubGlobal("fetch", fetchMock)
    const before = getMdbStats().prefill
    prefillMdbRatings([{ id: "tt941", type: "movie" }, { id: "tt942", type: "movie" }, { id: "kitsu:1", type: "series" }], "keyA")
    const posters = await Promise.all([posterRatings(ask("tt941")), posterRatings(ask("tt942"))])
    expect(posters.map((r) => r.aggregated?.sources.imdb)).toEqual([8.4, 8.4])
    expect(calls(fetchMock)).toEqual(["POST /imdb/movie/"])
    expect(getMdbStats().prefill).toEqual({ populated: before.populated + 2, usedByPosters: before.usedByPosters + 2 })
  })

  it("counts successful prefill once and credits its first poster after an editor read", async () => {
    vi.useFakeTimers()
    const fetchMock = mdblist(["tt973"])
    vi.stubGlobal("fetch", fetchMock)
    const before = getMdbStats().prefill
    const titles = ["tt971", "tt972", "tt973"].map((id) => ({ id, type: "movie" }))

    prefillMdbRatings(titles, "keyA", ["letterboxd"])
    await vi.advanceTimersByTimeAsync(30)
    expect(getMdbStats().prefill).toEqual({ ...before, populated: before.populated + 2 })

    prefillMdbRatings(titles, "keyA", ["letterboxd"])
    const editor = await ask("tt971")
    expect(editor?.sources.imdb).toBe(8.4)
    expect(getMdbStats().prefill).toEqual({ ...before, populated: before.populated + 2 })

    await posterRatings(ask("tt971"), true)
    expect(getMdbStats().prefill.usedByPosters).toBe(before.usedByPosters)
    await posterRatings(ask("tt971"))
    await posterRatings(ask("tt971"))
    expect(getMdbStats().prefill).toEqual({ populated: before.populated + 2, usedByPosters: before.usedByPosters + 1 })
    expect(calls(fetchMock)).toEqual(["POST /imdb/movie/"])
  })

  it("does not credit a timed-out poster or a rating fetched on demand", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("fetch", mdblist())
    const before = getMdbStats().prefill
    prefillMdbRatings([{ id: "tt974", type: "movie" }], "keyA")
    await vi.advanceTimersByTimeAsync(30)
    const warmed = await ask("tt974")
    expect(warmed?.sources.imdb).toBe(8.4)
    const lateRating = new Promise<Awaited<ReturnType<typeof ask>>>((resolve) => {
      setTimeout(() => resolve(warmed), RATING_WAIT_MS + 1)
    })
    const timedOut = posterRatings(lateRating)
    await vi.advanceTimersByTimeAsync(RATING_WAIT_MS + 1)
    expect((await timedOut).aggregated).toBeNull()

    const onDemand = posterRatings(ask("tt975"))
    await vi.advanceTimersByTimeAsync(30)
    expect((await onDemand).aggregated?.sources.imdb).toBe(8.4)
    expect(getMdbStats().prefill).toEqual({ ...before, populated: before.populated + 1 })
  })

  it("credits the same prefetched rating through both IMDb and TMDB aliases", async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn(async () => Response.json({
      imdb_id: "tt976",
      tmdb_id: 976,
      ratings: [{ source: "letterboxd", score: 82 }],
    }))
    vi.stubGlobal("fetch", fetchMock)
    const before = getMdbStats().prefill
    const requestedSources = ["letterboxd"] as const
    const selection = { mediaType: "movie", requestedSources } as const
    prefillMdbRatings([{ id: "tt976", type: "movie" }], "keyA", requestedSources)
    await vi.advanceTimersByTimeAsync(30)
    vi.useRealTimers()

    const tmdb = await posterRatings(fetchAggregatedRating(null, "keyA", undefined, { ...selection, tmdbId: 976 }), false, ["letterboxd"])
    const imdb = await posterRatings(fetchAggregatedRating("tt976", "keyA", undefined, selection), false, ["letterboxd"])
    expect(tmdb.aggregated?.sources.letterboxd).toBe(8.2)
    expect(imdb.aggregated?.sources.letterboxd).toBe(8.2)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(getMdbStats().prefill).toEqual({ populated: before.populated + 1, usedByPosters: before.usedByPosters + 1 })
  })
})
