import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import { fetchCustomMDBList } from "@/lib/mdblist"
import { cacheInvalidate } from "@/lib/cache"

const payload = () => Response.json({ items: [{ imdb: "tt0133093", title: "Matrix", year: 1999, tmdb: 603 }] })

describe("fetchCustomMDBList: inflight coalescing + limit in cache key", () => {
  beforeEach(() => {
    delete process.env.MDBLIST_API_URL
    cacheInvalidate("mdblist")
  })
  afterEach(() => vi.restoreAllMocks())

  it("concurrent cold reads share one upstream call", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => payload())
    const [a, b, c] = await Promise.all([
      fetchCustomMDBList("user/coalesce-list", "key-coal", 500),
      fetchCustomMDBList("user/coalesce-list", "key-coal", 500),
      fetchCustomMDBList("user/coalesce-list", "key-coal", 500),
    ])
    expect(spy).toHaveBeenCalledTimes(1)
    expect(a).toHaveLength(1)
    expect(b).toEqual(a)
    expect(c).toEqual(a)
  })

  it("different limits do not share a cached payload", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => payload())
    await fetchCustomMDBList("user/limit-list", "key-lim", 500)
    await fetchCustomMDBList("user/limit-list", "key-lim", 1000)
    expect(spy).toHaveBeenCalledTimes(2)
    await fetchCustomMDBList("user/limit-list", "key-lim", 500)
    expect(spy).toHaveBeenCalledTimes(2)
  })
})
