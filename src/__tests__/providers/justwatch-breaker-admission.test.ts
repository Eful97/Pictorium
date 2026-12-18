import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  __resetJWRankingsCache,
  getJWImdbScore,
  getJWRankings,
  isJustwatchBreakerOpen,
} from "@/lib/justwatch"

// Admission del trial half-open (real modules, solo fetch stubbata):
//  E1. getJWImdbScore non ammette il trial: l'ammissione spetta a jwGraphql,
//      che esegue la richiesta e registra l'esito. Prima, il pre-check
//      ammetteva il trial e jwGraphql lanciava "circuit open" → trial orfano.
//  E2. Chi si unisce a un flight rankings vivo condivide il trasporto invece
//      di essere respinto dal trial che l'owner tiene in volo.
describe("JustWatch breaker admission (real modules)", () => {
  const realNow = Date.now
  let fakeNow = 0
  const advance = (ms: number) => {
    fakeNow += ms
  }

  const fail500 = () => new Response("err", { status: 500 })
  const okRankingsRow = (tmdbId: number) =>
    Response.json({
      data: {
        streamingCharts: {
          edges: [
            {
              streamingChartInfo: { rank: 1 },
              node: { content: { title: "Shared", externalIds: { tmdbId, imdbId: "tt9101" } } },
            },
          ],
        },
      },
    })

  beforeEach(() => {
    __resetJWRankingsCache()
    vi.restoreAllMocks()
    fakeNow = realNow()
    Date.now = () => fakeNow
  })

  afterEach(() => {
    Date.now = realNow
    vi.restoreAllMocks()
  })

  async function tripBreaker(fetchSpy: ReturnType<typeof vi.spyOn>) {
    fetchSpy.mockImplementation(async () => fail500())
    for (let i = 0; i < 5; i++) {
      await expect(getJWRankings("MOVIE", "IT", 20, undefined, "it-IT")).rejects.toThrow()
    }
    expect(isJustwatchBreakerOpen()).toBe(true)
  }

  it("E1: imdb score after cooldown runs the trial itself and closes the breaker", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    await tripBreaker(fetchSpy)
    const callsAfterTrip = fetchSpy.mock.calls.length

    advance(61_000)
    fetchSpy.mockImplementation(async () =>
      Response.json({ data: { popularTitles: { edges: [] } } }),
    )
    await getJWImdbScore({ imdbId: "tt9102", objectType: "MOVIE", searchTitle: "Whatever" })

    // Il trial ha toccato la rete e il successo ha chiuso il breaker.
    expect(fetchSpy.mock.calls.length).toBe(callsAfterTrip + 1)
    expect(isJustwatchBreakerOpen()).toBe(false)
  })

  it("E1b: imdb score with an aborted caller does not consume the trial", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    await tripBreaker(fetchSpy)
    advance(61_000)

    const r = await getJWImdbScore({
      imdbId: "tt9103",
      objectType: "MOVIE",
      searchTitle: "Whatever",
      signal: AbortSignal.abort(),
    })
    expect(r).toBeNull()

    // Il trial è ancora disponibile per la prossima richiesta reale.
    fetchSpy.mockImplementation(async () => okRankingsRow(9104))
    const rows = await getJWRankings("SHOW", "FR", 5, undefined, "fr-FR")
    expect(rows).toHaveLength(1)
    expect(isJustwatchBreakerOpen()).toBe(false)
  })

  it("E2: a joiner of a live half-open rankings flight shares it instead of being rejected", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    await tripBreaker(fetchSpy)
    const callsAfterTrip = fetchSpy.mock.calls.length
    advance(61_000)

    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    fetchSpy.mockImplementation(async () => {
      await gate
      return okRankingsRow(9105)
    })

    const owner = getJWRankings("SHOW", "DE", 10, undefined, "de-DE")
    const joiner = getJWRankings("SHOW", "DE", 10, undefined, "de-DE")
    release()
    const [a, b] = await Promise.all([owner, joiner])

    expect(a).toHaveLength(1)
    expect(b).toEqual(a)
    expect(fetchSpy.mock.calls.length).toBe(callsAfterTrip + 1)
    expect(isJustwatchBreakerOpen()).toBe(false)
  })
})
