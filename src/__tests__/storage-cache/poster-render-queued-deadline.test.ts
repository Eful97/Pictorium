// Un render scaduto mentre aspetta il composite slot non deve avviare Sharp.
// Lo slot-wait (10s) supera di proposito il deadline (2s): senza l'abort il
// job resterebbe in coda, prenderebbe lo slot liberato e renderizzerebbe a vuoto.
process.env.POSTERIUM_MAX_CONCURRENT_FETCHES = "1"
process.env.POSTERIUM_RENDER_TIMEOUT_MS = "2000"
process.env.POSTERIUM_MAX_CONCURRENT_RENDERS = "1"
process.env.POSTERIUM_RENDER_SLOT_WAIT_MS = "10000"
// Il render scaduto conta come zombie e occupa lo slot fino alla grazia: corta,
// così dopo il release la coda viene davvero servita.
process.env.POSTERIUM_ZOMBIE_GRACE_MS = "1000"

import { describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import sharp from "sharp"

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn(() => ({ ok: true, retAfter: 0 })),
  rateLimitKey: vi.fn(() => "test"),
  rateLimitResponse: vi.fn(() => new Response("rate limited", { status: 429 })),
}))

vi.mock("@/lib/store", () => ({
  getAll: vi.fn(async () => []),
  getById: vi.fn(async () => ({
    tmdbId: 42,
    mediaType: "movie",
    title: "Queued",
    posterPath: "/poster.jpg",
    logoPath: null,
    originalPosterPath: null,
    language: "it",
    updatedAt: "2026-07-16T10:15:30.000Z",
  })),
  upsert: vi.fn(),
  getImdbAlias: vi.fn(async () => null),
}))

vi.mock("@/lib/poster-service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/poster-service")>()),
  generatePosterBuffer: vi.fn(),
}))

vi.mock("@/lib/justwatch", () => ({
  getJWRankings: vi.fn(async () => []),
  getJWTitleQuality: vi.fn(async () => null),
  jwRankingsRemainingMs: vi.fn(() => null),
  jwTitlesRemainingMs: vi.fn(() => null),
  jwAvailabilityRemainingMs: vi.fn(() => null),
  JW_DIGITAL_MONETIZATION_TYPES: ["FLATRATE", "FREE", "BUY", "RENT", "ADS"],
}))

vi.mock("@/lib/tmdb", () => ({
  getDetails: vi.fn(async () => ({ id: 42, title: "Queued", genres: [], vote_average: 0, vote_count: 0 })),
  getDetailsWithExternalIds: vi.fn(async () => ({ id: 42, title: "Queued", genres: [], vote_average: 0, vote_count: 0, external_ids: { imdb_id: null, tvdb_id: null } })),
  getImages: vi.fn(async () => ({ id: 42, backdrops: [], posters: [], logos: [] })),
  getExternalIds: vi.fn(async () => ({ imdb_id: null })),
  getKeywords: vi.fn(async () => []),
  resolveRequestApiKey: vi.fn(() => undefined),
  resolveUserApiKeys: vi.fn(async () => ({
    tmdb: { key: undefined, source: "none" },
    mdblist: { key: undefined, source: "none" },
    tvdb: { key: undefined, source: "none" },
  })),
}))

// Import dinamici dopo le env: i moduli le leggono all'evaluazione.
const { GET } = await import("@/app/api/poster/[type]/[id]/route")
const { acquirePosterFetchSlot, acquirePosterRenderSlot, getPosterStats } = await import("@/lib/poster-runtime-cache")
const { generatePosterBuffer } = await import("@/lib/poster-service")

describe("render deadline durante la coda del composite", () => {
  it("answers 503 and never starts compositing once the slot frees up", async () => {
    const image = await sharp({ create: { width: 500, height: 750, channels: 3, background: "#333" } }).jpeg().toBuffer()
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(new Uint8Array(image), { headers: { "content-type": "image/jpeg" } }))
    const release = await acquirePosterRenderSlot()

    const pending = GET(new NextRequest("http://localhost:3000/api/poster/movie/42"), {
      params: Promise.resolve({ type: "movie", id: "42" }),
    })
    await vi.waitFor(() => expect(getPosterStats().queuedRenders).toBe(1), { timeout: 1800 })
    const held = getPosterStats().activeFetches
    const res = await pending
    expect(held).toBe(1)
    expect(getPosterStats().activeFetches).toBe(0)
    expect(res.status).toBe(503)
    // Il job è arrivato davvero in coda, altrimenti il test non proverebbe nulla.
    expect(getPosterStats().peakQueuedRenders).toBe(1)

    release!()
    await new Promise((r) => setTimeout(r, 1500))
    expect(generatePosterBuffer).not.toHaveBeenCalled()
  }, 15000)

  it("bounds the response even when route parameters are still pending", async () => {
    const response = GET(new NextRequest("http://localhost:3000/api/poster/movie/44"), {
      params: new Promise(() => {}),
    })
    const res = await Promise.race([response, new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000))])
    expect(res?.status).toBe(503)
    expect(res?.headers.has("retry-after")).toBe(true)
  })

  it("removes expired fetch waiters before a permit is released", async () => {
    const release = await acquirePosterFetchSlot()
    try {
      const res = await GET(new NextRequest("http://localhost:3000/api/poster/movie/43"), {
        params: Promise.resolve({ type: "movie", id: "43" }),
      })
      expect(res.status).toBe(503)
      expect(getPosterStats()).toMatchObject({ activeFetches: 1, queuedFetches: 0, peakQueuedFetches: 1, zombieRenders: 0 })
    } finally {
      release!()
    }
    expect(getPosterStats().activeFetches).toBe(0)
  }, 10000)
})
