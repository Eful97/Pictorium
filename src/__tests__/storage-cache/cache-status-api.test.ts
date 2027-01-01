import { afterEach, describe, expect, it } from "vitest"
import { GET } from "@/app/api/cache/status/route"
import { cacheClear, cacheSet } from "@/lib/cache"

afterEach(() => {
  cacheClear()
  delete process.env.ADMIN_TOKEN
})

const TEST_TOKEN = "secret"
const EMPTY_MDBLIST_STATS = {
  scope: "process",
  requests: { ratingGet: 0, ratingBatch: 0, listItems: 0, listBrowse: 0, publicList: 0 },
  batchTitles: 0,
  cacheHits: { ram: 0, kv: 0, disk: 0 },
  prefill: { populated: 0, usedByPosters: 0 },
}

/** Richiesta autenticata (il token va anche in env: resolveAdminToken). */
function statusReq(withAuth: boolean) {
  process.env.ADMIN_TOKEN = TEST_TOKEN
  return new Request("http://localhost:3000/api/cache/status", {
    headers: withAuth ? { "x-admin-token": TEST_TOKEN } : {},
  })
}

describe("GET /api/cache/status", () => {
  it("limits authenticated load polling to the live slot counters", async () => {
    const req = statusReq(true)
    req.headers.set("x-pictorium-slot-poll", "1")
    const res = await GET(req as never)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(await res.json()).toEqual({
      poster: { activeRenders: expect.any(Number), queuedRenders: expect.any(Number) },
    })
    const anonymous = statusReq(false)
    anonymous.headers.set("x-pictorium-slot-poll", "1")
    expect((await GET(anonymous as never)).status).toBe(401)
  })

  it("returns cache status grouped by tag", async () => {
    cacheSet("poster:1", "a", ["poster"])
    cacheSet("poster:2", "b", ["poster"])
    cacheSet("catalog:1", "c", ["catalog", "stremio"])
    cacheSet("misc", "d")

    const req = statusReq(true)
    const res = await GET(req as never)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toEqual({
      totalEntries: 4,
      taggedEntries: [
        { tag: "catalog", count: 1 },
        { tag: "poster", count: 2 },
        { tag: "stremio", count: 1 },
      ],
      untaggedEntries: 1,
      totalBytes: expect.any(Number),
      staleBytes: 0,
      retainedBytes: expect.any(Number),
      maxBytes: expect.any(Number),
      maxEntries: expect.any(Number),
      posterErrors: { writes: 0, hits: 0 },
      poster: expect.objectContaining({
        requests: expect.any(Number),
        hits: expect.any(Number),
        renders: expect.any(Number),
        hitRate: expect.any(String),
      }),
      tmdb: expect.objectContaining({
        totalCalls: expect.any(Number),
        cacheHits: expect.any(Number),
        networkCalls: expect.any(Number),
      }),
      system: expect.objectContaining({
        sharp: expect.any(Object),
        memory: expect.any(Object),
        uptimeSeconds: expect.any(Number),
      }),
      circuitBreakers: expect.any(Object),
      mdblistQuota: { parkedKeys: 0, nextResetAt: null, scope: "process" },
      mdblist: EMPTY_MDBLIST_STATS,
      outbound: expect.any(Object),
      imageBytes: expect.objectContaining({
        enabled: expect.any(Boolean),
        hits: expect.any(Number),
        misses: expect.any(Number),
        entries: expect.any(Number),
        bytes: expect.any(Number),
      }),
    })
  })

  it("requires admin token when configured", async () => {
    const req = statusReq(false)
    const res = await GET(req as never)

    expect(res.status).toBe(401)
  })

  it("stays fail-closed without token, ignoring the removed public-instance flag", async () => {
    // Nessun ADMIN_TOKEN; i vecchi flag PUBLIC_INSTANCE (canonico e legacy)
    // sono rimossi e ignorati: la telemetria resta 401.
    process.env.PICTORIUM_PUBLIC_INSTANCE = "1"
    process.env.POSTERIUM_PUBLIC_INSTANCE = "1"
    try {
      const req = new Request("http://localhost:3000/api/cache/status")
      const res = await GET(req as never)
      expect(res.status).toBe(401)
    } finally {
      delete process.env.PICTORIUM_PUBLIC_INSTANCE
      delete process.env.POSTERIUM_PUBLIC_INSTANCE
    }
  })

  it("does not count expired entries", async () => {
    cacheSet("expired", "old", ["short-lived"], -1)

    const req = statusReq(true)
    const res = await GET(req as never)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toEqual({
      totalEntries: 0,
      taggedEntries: [],
      untaggedEntries: 0,
      totalBytes: 0,
      staleBytes: 0,
      retainedBytes: 0,
      maxBytes: expect.any(Number),
      maxEntries: expect.any(Number),
      posterErrors: { writes: 0, hits: 0 },
      poster: expect.any(Object),
      tmdb: expect.any(Object),
      system: expect.any(Object),
      circuitBreakers: expect.any(Object),
      mdblistQuota: { parkedKeys: 0, nextResetAt: null, scope: "process" },
      mdblist: EMPTY_MDBLIST_STATS,
      outbound: expect.any(Object),
      imageBytes: expect.any(Object),
    })
  })
})
