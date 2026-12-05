import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Upstash SDK fake: each command runs the current `behavior`.
const sdk = vi.hoisted(() => ({
  calls: 0,
  behavior: (() => Promise.resolve("v")) as () => Promise<unknown>,
}))

vi.mock("@/lib/upstash-kv-client", () => ({
  kv: {
    get: () => {
      sdk.calls++
      return sdk.behavior()
    },
  },
}))

async function loadKv() {
  vi.resetModules()
  return import("@/lib/kv")
}

function upstashError(message: string): Error {
  const e = new Error(message)
  e.name = "UpstashError"
  return e
}

describe("KV circuit breaker", () => {
  beforeEach(() => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://kv.example")
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "t")
    vi.stubEnv("PICTORIUM_REDIS_URL", "")
    vi.stubEnv("REDIS_URL", "")
    sdk.calls = 0
    sdk.behavior = () => Promise.resolve("v")
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("opens after 5 transport failures and fails fast with KvUnavailableError (a KvTimeoutError)", async () => {
    const kvMod = await loadKv()
    const client = kvMod.getKv()
    sdk.behavior = () => Promise.reject(new TypeError("fetch failed"))
    for (let i = 0; i < 5; i++) await expect(client.get("k")).rejects.toThrow("fetch failed")
    expect(sdk.calls).toBe(5)

    const err = await client.get("k").catch((e: unknown) => e)
    expect(err).toBeInstanceOf(kvMod.KvUnavailableError)
    // Callers that already fail open on timeout take the same branch.
    expect(err).toBeInstanceOf(kvMod.KvTimeoutError)
    expect(sdk.calls).toBe(5)
  })

  it("server command errors do not open the breaker", async () => {
    const kvMod = await loadKv()
    const client = kvMod.getKv()
    sdk.behavior = () => Promise.reject(upstashError("WRONGTYPE"))
    for (let i = 0; i < 8; i++) await expect(client.get("k")).rejects.toThrow("WRONGTYPE")
    sdk.behavior = () => Promise.resolve("ok")
    await expect(client.get("k")).resolves.toBe("ok")
    expect(sdk.calls).toBe(9)
  })

  it("after the backoff a single trial closes the breaker on success", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    const kvMod = await loadKv()
    const client = kvMod.getKv()
    sdk.behavior = () => Promise.reject(new TypeError("fetch failed"))
    for (let i = 0; i < 5; i++) await expect(client.get("k")).rejects.toThrow()
    await expect(client.get("k")).rejects.toBeInstanceOf(kvMod.KvUnavailableError)

    vi.setSystemTime(Date.now() + 16_000)
    sdk.behavior = () => Promise.resolve("back")
    await expect(client.get("k")).resolves.toBe("back")
    await expect(client.get("k")).resolves.toBe("back")
    expect(sdk.calls).toBe(7)
  })
})
