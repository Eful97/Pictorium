import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"

// KV mode: the whole mappings hash is downloaded once and reused until a save
// (on any instance) moves the catalog epoch, or the age cap expires.
const kv = vi.hoisted(() => ({
  strings: new Map<string, unknown>(),
  hashes: new Map<string, Record<string, unknown>>(),
  hgetall: 0,
  get: 0,
  gate: null as Promise<void> | null,
}))
vi.mock("@/lib/upstash-kv-client", () => ({
  kv: {
    get: async (k: string) => { kv.get++; return kv.strings.get(k) ?? null },
    set: async (k: string, v: unknown) => { kv.strings.set(k, v) },
    hgetall: async (k: string) => {
      kv.hgetall++
      const copy = structuredClone(kv.hashes.get(k) ?? null)
      if (kv.gate) await kv.gate
      return copy
    },
    hset: async (k: string, fields: Record<string, unknown>) => { kv.hashes.set(k, { ...kv.hashes.get(k), ...structuredClone(fields) }); return 1 },
    hdel: async (k: string, f: string) => { delete kv.hashes.get(k)?.[f]; return 1 },
  },
}))

const mapping = (tmdbId: number, title = "t") => ({ tmdbId, mediaType: "movie", posterPath: "/a.jpg", title }) as never

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  kv.strings.clear()
  kv.hashes.clear()
  kv.hgetall = 0
  kv.get = 0
  kv.gate = null
  vi.stubEnv("NODE_ENV", "production") // the caches are off under NODE_ENV=test
  vi.stubEnv("KV_REST_API_URL", "https://kv.example")
  vi.stubEnv("KV_REST_API_TOKEN", "t")
  kv.strings.set("catalog_epoch", "e1")
  kv.hashes.set("mappings", { "movie:1": mapping(1), "movie:2": mapping(2) })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe("KV mappings cache", () => {
  it("one download serves spaced requests while nothing was saved", async () => {
    const { getById } = await import("@/lib/store")
    for (let i = 0; i < 10; i++) {
      expect((await getById("movie", 1 + (i % 2)))?.tmdbId).toBe(1 + (i % 2))
      vi.advanceTimersByTime(2000)
    }
    expect(kv.hgetall).toBe(1)
  })

  it("a grid of concurrent posters costs one epoch read and one download", async () => {
    const { getById } = await import("@/lib/store")
    await Promise.all(Array.from({ length: 50 }, () => getById("movie", 1)))
    expect([kv.get, kv.hgetall]).toEqual([1, 1])
  })

  it("a save on another instance is visible as soon as its epoch is", async () => {
    const { getById } = await import("@/lib/store")
    await getById("movie", 1)
    kv.hashes.set("mappings", { "movie:1": mapping(1, "new") })
    kv.strings.set("catalog_epoch", "e2")
    vi.advanceTimersByTime(501)
    expect((await getById("movie", 1))?.title).toBe("new")
    expect(await getById("movie", 2)).toBeNull()
    expect(kv.hgetall).toBe(2)
  })

  it("a change without a bump shows up within the age cap", async () => {
    const { getById } = await import("@/lib/store")
    await getById("movie", 1)
    kv.hashes.set("mappings", { "movie:1": mapping(1, "rotated") })
    vi.advanceTimersByTime(30_001)
    expect((await getById("movie", 1))?.title).toBe("rotated")
  })

  it("a local save is never hidden by a download that started before it", async () => {
    const { getById, upsert } = await import("@/lib/store")
    let open = () => {}
    kv.gate = new Promise((r) => { open = r })
    const early = getById("movie", 1)
    await vi.advanceTimersByTimeAsync(1)
    await upsert(mapping(1, "saved"))
    kv.gate = null
    // Before the older download ends, and after.
    expect((await getById("movie", 1))?.title).toBe("saved")
    open()
    await early
    expect((await getById("movie", 1))?.title).toBe("saved")
  })
})
