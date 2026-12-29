// Risposte già pagate in quota non si buttano; il guasto o l'abort di un
// chiamante (o di una chiave) non ricade sugli altri.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const kv = vi.hoisted(() => {
  vi.resetModules() // il setup ha già caricato `cache` col KV vero
  return { mode: "memory" as "memory" | "kv", data: new Map<string, unknown>() }
})
vi.mock("@/lib/kv", () => ({
  getStorageMode: () => kv.mode,
  getKv: () => ({
    get: async (k: string) => kv.data.get(k) ?? null,
    set: async (k: string, v: unknown) => { kv.data.set(k, v) },
  }),
  withKvTimeout: <T>(p: Promise<T>) => p,
}))

import { fetchAggregatedRating, prefillMdbRatings, __resetMdblistBreaker, __resetMdbRawForTest, __resetRatingsNullForTest } from "@/lib/ratings"
import { fetchCustomMDBList, fetchMDBList } from "@/lib/mdblist"
import { fetchSimklRating, __resetSimklBreaker, __resetSimklNullForTest } from "@/lib/simkl"
import { fetchOmdbRatings, __resetOmdbForTest } from "@/lib/omdb"
import { cacheClear, cacheGetShared, cachePurgeShared, cacheSet } from "@/lib/cache"
import { getTvdbToken } from "@/lib/tvdb"
import { getFanartImages } from "@/lib/fanart"

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const rated = (imdb: string) => ({ ids: { imdb }, ratings: [{ source: "letterboxd", score: 80 }] })

/** Fetch che risponde dopo `ms` e, come quella vera, rigetta all'abort. */
function slow(ms: number, respond: (url: string, init?: RequestInit) => Response) {
  return vi.fn((input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    const fail = () => reject(new DOMException("Aborted", "AbortError"))
    if (init?.signal?.aborted) return fail()
    init?.signal?.addEventListener("abort", fail, { once: true })
    setTimeout(() => resolve(respond(String(input), init)), ms)
  }))
}

const mdbAnswer = (url: string, init?: RequestInit) =>
  init?.method === "POST"
    ? Response.json((JSON.parse(String(init.body)) as { ids: string[] }).ids.map(rated))
    : Response.json(rated(/(tt\w+)/.exec(url)![1]))

const ask = (id: string, ratingWaitMs: number) =>
  fetchAggregatedRating(id, "keyA", undefined, { mediaType: "movie", requestedSources: ["letterboxd"], ratingWaitMs })

function reset() {
  cacheClear()
  kv.data.clear()
  kv.mode = "memory"
  __resetMdblistBreaker()
  __resetMdbRawForTest()
  __resetRatingsNullForTest()
  __resetSimklBreaker()
  __resetSimklNullForTest()
  __resetOmdbForTest()
}

beforeEach(reset)
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("MDBList: la risposta pagata va in cache", () => {
  it.each([
    ["GET singola", ["tt5000001"]],
    ["POST in batch", ["tt5000002", "tt5000003"]],
  ])("%s abbandonata dal chiamante", async (_name, ids) => {
    vi.stubEnv("PICTORIUM_MDBLIST_BATCH_WINDOW_MS", "10")
    const fetchMock = slow(400, mdbAnswer)
    vi.stubGlobal("fetch", fetchMock)

    await Promise.all(ids.map((id) => ask(id, 300)))
    await sleep(350)
    __resetRatingsNullForTest()
    const again = await Promise.all(ids.map((id) => ask(id, 1500)))

    expect(again.map((r) => r?.sources.letterboxd)).toEqual(ids.map(() => 8))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe("liste MDBList", () => {
  const list = () => Response.json([{ imdb_id: "tt1", title: "Uno", tmdb_id: 1 }])

  it("l'abort del primo chiamante non svuota la lista agli altri", async () => {
    vi.stubGlobal("fetch", slow(40, list))
    const ctrl = new AbortController()
    const owner = fetchMDBList("mdblistAnime", "k", ctrl.signal)
    const waiter = fetchMDBList("mdblistAnime", "k")
    ctrl.abort()
    await owner
    expect(await waiter).toHaveLength(1)
    expect(await fetchMDBList("mdblistAnime", "k")).toHaveLength(1)
  })

  it.each([
    ["di sistema", () => fetchMDBList("mdblistShow", "k")],
    ["custom", () => fetchCustomMDBList("user/list", "k")],
  ])("lista %s: dopo un guasto resta l'ultima valida", async (_name, read) => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.stubGlobal("fetch", vi.fn(async () => list()))
    expect(await read()).toHaveLength(1)
    vi.setSystemTime(Date.now() + 13 * 60 * 60 * 1000)
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })))
    expect(await read()).toHaveLength(1)
    expect(await read()).toHaveLength(1)
  })

  it("il refresh strict continua a fallire invece di servire la lista vecchia", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.stubGlobal("fetch", vi.fn(async () => list()))
    await fetchMDBList("mdblistMovie", "k")
    vi.setSystemTime(Date.now() + 13 * 60 * 60 * 1000)
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })))
    await expect(fetchMDBList("mdblistMovie", "k", undefined, undefined, true)).rejects.toThrow()
  })
})

describe("Simkl: un guasto resta della sua chiave", () => {
  const answer = (url: string, init?: RequestInit) => {
    if ((init?.headers as Record<string, string>)["simkl-api-key"] === "bad") return new Response("", { status: 401 })
    return url.includes("/redirect")
      ? new Response(null, { status: 301, headers: { location: "https://simkl.com/movies/53536/x" } })
      : Response.json({ ratings: { simkl: { rating: 8.6 } } })
  }

  it("401 di una chiave non nasconde il voto alle altre", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => answer(String(input), init)))
    expect(await fetchSimklRating("tt0000010", "bad")).toBeNull()
    expect(await fetchSimklRating("tt0000010", "good")).toBe(8.6)
  })

  it("i 429 di una chiave non aprono il breaker delle altre", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      (init?.headers as Record<string, string>)["simkl-api-key"] === "busy"
        ? new Response("", { status: 429 })
        : answer(String(input), init)))
    for (const id of ["tt0000011", "tt0000012", "tt0000013"]) await fetchSimklRating(id, "busy")
    expect(await fetchSimklRating("tt0000014", "good")).toBe(8.6)
  })
})

describe("KV: quello che si scrive si rilegge", () => {
  /** Cache di processo vuota, KV intatta: come dopo un riavvio. */
  async function restart() {
    await sleep(0)
    cacheClear()
  }

  it.each([
    ["lista di sistema", () => fetchMDBList("mdblistAnime", "k")],
    ["lista custom", () => fetchCustomMDBList("user/list", "k")],
    ["OMDb", () => fetchOmdbRatings("tt0111161", "k")],
  ])("%s", async (_name, read) => {
    kv.mode = "kv"
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes("omdbapi")
        ? Response.json({ Response: "True", imdbRating: "9.3" })
        : Response.json([{ imdb_id: "tt1", title: "Uno", tmdb_id: 1 }]))
    vi.stubGlobal("fetch", fetchMock)
    const first = await read()
    await restart()
    expect(await read()).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("l'aggregato rating resta solo in memoria", async () => {
    kv.mode = "kv"
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => mdbAnswer(String(input), init)))
    expect(await ask("tt5000009", 1500)).not.toBeNull()
    await sleep(0)
    expect([...kv.data.keys()].some((k) => k.includes("mdb:raw:"))).toBe(true)
    expect([...kv.data.keys()].filter((k) => k.includes("mdb:ratings:"))).toEqual([])
  })
})

describe("richieste che non servono", () => {
  it("chiave TVDB rifiutata: un solo login", async () => {
    const fetchMock = vi.fn(async () => new Response("", { status: 401 }))
    vi.stubGlobal("fetch", fetchMock)
    expect(await getTvdbToken("chiave-errata")).toBeNull()
    expect(await getTvdbToken("chiave-errata")).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("Fanart: richieste concorrenti = una sola fetch", async () => {
    const fetchMock = slow(20, () => Response.json({}))
    vi.stubGlobal("fetch", fetchMock)
    await Promise.all([1, 2, 3].map(() => getFanartImages("movie", 550, { fanartKey: "k" })))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("prefill: nessuna richiesta se i voti scelti non richiedono MDBList", async () => {
    vi.stubEnv("PICTORIUM_MDBLIST_BATCH_WINDOW_MS", "10")
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => mdbAnswer(String(input), init))
    vi.stubGlobal("fetch", fetchMock)
    prefillMdbRatings([{ id: "tt5000020", type: "movie" }], "keyA", ["imdb", "simkl"])
    await sleep(40)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("svuotamento da admin con KV", () => {
  it.each([["*"], ["mdblist"]])("target %s: le liste non tornano da KV, i voti grezzi sì", async (target) => {
    kv.mode = "kv"
    cacheSet("mdblist:list:x", ["a"], ["mdblist"], 60_000)
    cacheSet("mdb:raw:x", { s: { imdb: 8 } }, ["mdb"], 60_000)
    await sleep(2)
    cacheClear()
    await cachePurgeShared(target)
    expect(await cacheGetShared("mdblist:list:x", ["mdblist"])).toBeNull()
    expect(await cacheGetShared("mdb:raw:x", ["mdb"])).not.toBeNull()
    // Quello scritto dopo lo svuotamento si legge di nuovo.
    await sleep(2)
    cacheSet("mdblist:list:x", ["b"], ["mdblist"], 60_000)
    await sleep(0)
    cacheClear()
    expect(await cacheGetShared("mdblist:list:x", ["mdblist"])).toEqual(["b"])
  })
})

describe("MDBList oltre il budget", () => {
  it.each([["letterboxd"], ["tmdb"]])("con %s: l'aggregato dura poco e poi usa la risposta già pagata", async (source) => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const fetchMock = slow(0, () => Response.json({}))
    fetchMock.mockImplementation((input: RequestInfo | URL) => String(input).includes("mdblist.com")
      ? new Promise<Response>((r) => setTimeout(() => r(Response.json({ ids: { imdb: "tt5000030" }, ratings: [{ source, score: 80 }] })), 400))
      : Promise.resolve(Response.json({ meta: { imdbRating: "7.0" } })))
    vi.stubGlobal("fetch", fetchMock)
    const get = () => fetchAggregatedRating("tt5000030", "keyA", undefined, {
      mediaType: "movie", requestedSources: ["imdb", source], ratingWaitMs: 300,
    })

    const first = await get()
    expect(first?.partial).toBe(true)
    expect(first?.sources[source]).toBeUndefined()

    await sleep(300)
    vi.setSystemTime(Date.now() + 61_000)
    const second = await get()
    expect(second?.sources[source]).toBe(8)
    expect(second?.partial).toBeUndefined()
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("mdblist.com"))).toHaveLength(1)
  })
})

describe("guasto MDBList con KV", () => {
  it("il backoff resta locale: la lista salvata su KV non viene sovrascritta", async () => {
    kv.mode = "kv"
    vi.useFakeTimers({ toFake: ["Date"] })
    let up = true
    const fetchMock = slow(0, (url, init) => (up ? mdbAnswer(url, init) : new Response("", { status: 503 })))
    vi.stubGlobal("fetch", fetchMock)
    await fetchCustomMDBList("user/kv-list", "keyA")
    const stored = [...kv.data.entries()].filter(([k]) => k.includes("mdblist:custom"))
    expect(stored).toHaveLength(1)
    up = false
    cacheClear()
    // Tolta a mano: se il guasto scrivesse su KV, la voce ricomparirebbe.
    kv.data.delete(stored[0][0])
    await fetchCustomMDBList("user/kv-list", "keyA")
    expect(kv.data.has(stored[0][0])).toBe(false)
  })
})
