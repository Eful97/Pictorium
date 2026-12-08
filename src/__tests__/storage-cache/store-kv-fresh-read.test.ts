/** `getById({ fresh: true })` reads the KV field, never an older in-flight map. */
import { describe, expect, it, vi } from "vitest"

const stale = { "movie:1": { tmdbId: 1, mediaType: "movie", title: "old" } }
let releaseAll!: () => void
const kv = {
  hgetall: vi.fn(() => new Promise((resolve) => { releaseAll = () => resolve(stale) })),
  hget: vi.fn(async () => ({ tmdbId: 1, mediaType: "movie", title: "saved" })),
}

vi.mock("@/lib/kv", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/kv")>()),
  getKv: () => kv,
  getStorageMode: () => "kv",
}))

describe("fresh KV read", () => {
  it("ignores the shared in-flight hgetall", async () => {
    const { getById } = await import("@/lib/store")
    const shared = getById("movie", 1)
    await expect(getById("movie", 1, null, { fresh: true })).resolves.toMatchObject({ title: "saved" })
    expect(kv.hget).toHaveBeenCalledWith("mappings", "movie:1")
    releaseAll()
    await expect(shared).resolves.toMatchObject({ title: "old" })
  })

  it("reads the namespaced field for a user", async () => {
    const { getById } = await import("@/lib/store")
    const userId = "123e4567-e89b-42d3-a456-426614174000"
    await expect(getById("movie", 1, userId, { fresh: true })).resolves.toMatchObject({ title: "saved" })
    expect(kv.hget).toHaveBeenLastCalledWith(`mappings:${userId}`, "movie:1")
  })
})
