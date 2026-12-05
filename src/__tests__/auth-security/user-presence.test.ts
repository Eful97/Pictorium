import { beforeEach, describe, expect, it, vi } from "vitest"

const kvGet = vi.hoisted(() => vi.fn())

vi.mock("@/lib/kv", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/kv")>()
  return {
    ...mod,
    getStorageMode: () => "kv" as const,
    getKv: () => ({ get: kvGet }),
  }
})

// The setup file already loaded user-auth (via pin-auth) against the real
// KV module: reload it so it binds to the mock above.
async function loadUserAuth() {
  vi.resetModules()
  return import("@/lib/user-auth")
}

const USER = "11111111-2222-4333-8444-555555555555"

describe("lookupUserPresence", () => {
  let lookupUserPresence: typeof import("@/lib/user-auth").lookupUserPresence
  let __evictUserPresenceCache: typeof import("@/lib/user-auth").__evictUserPresenceCache

  beforeEach(async () => {
    kvGet.mockReset()
    ;({ lookupUserPresence, __evictUserPresenceCache } = await loadUserAuth())
  })

  it("distinguishes a KV error from a missing user", async () => {
    kvGet.mockRejectedValueOnce(new Error("KV read timed out after 2000ms"))
    await expect(lookupUserPresence(USER)).resolves.toBe("error")
    kvGet.mockResolvedValueOnce(null)
    await expect(lookupUserPresence(USER)).resolves.toBe("missing")
  })

  it("caches found users, never misses or errors", async () => {
    kvGet.mockResolvedValueOnce(null)
    await expect(lookupUserPresence(USER)).resolves.toBe("missing")
    kvGet.mockResolvedValueOnce({ hash: "h" })
    await expect(lookupUserPresence(USER)).resolves.toBe("found")
    await expect(lookupUserPresence(USER)).resolves.toBe("found")
    expect(kvGet).toHaveBeenCalledTimes(2)
  })

  it("the cache expires after 60s and is evicted on account wipe", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    try {
      kvGet.mockResolvedValue({ hash: "h" })
      await lookupUserPresence(USER)
      vi.setSystemTime(Date.now() + 61_000)
      await lookupUserPresence(USER)
      expect(kvGet).toHaveBeenCalledTimes(2)
      __evictUserPresenceCache(USER)
      await lookupUserPresence(USER)
      expect(kvGet).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })
})
