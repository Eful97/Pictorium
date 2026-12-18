import { afterEach, describe, expect, it, vi } from "vitest"
import { __clearTMDBCache, getDetails } from "@/lib/tmdb"

const body = { id: 77, genres: [], vote_average: 1, vote_count: 1 }

function deferredFetch() {
  let resolve!: (r: Response) => void
  let transportSignal: AbortSignal | undefined
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation((_u: unknown, init?: RequestInit) => {
    transportSignal = init?.signal as AbortSignal | undefined
    return new Promise<Response>((res, rej) => {
      resolve = res
      transportSignal?.addEventListener("abort", () => rej(new DOMException("Aborted", "AbortError")), { once: true })
    })
  })
  return { spy, resolve: (r: Response) => resolve(r), signal: () => transportSignal }
}

describe("tmdbFetch coalescing: owner abort does not poison waiters", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    __clearTMDBCache()
  })

  it("owner aborts, waiter still gets the shared result (single fetch)", async () => {
    const f = deferredFetch()
    const ownerCtl = new AbortController()
    const owner = getDetails("movie", 77, "it-IT", "k", ownerCtl.signal)
    const waiter = getDetails("movie", 77, "it-IT", "k")
    const ownerAssert = expect(owner).rejects.toThrow()
    await Promise.resolve()
    ownerCtl.abort()
    await ownerAssert
    expect(f.signal()?.aborted).toBe(false)
    f.resolve(Response.json(body))
    await expect(waiter).resolves.toMatchObject({ id: 77 })
    expect(f.spy).toHaveBeenCalledTimes(1)
  })

  it("last subscriber leaving aborts the owned transport", async () => {
    const f = deferredFetch()
    const ctl = new AbortController()
    const p = getDetails("movie", 77, "it-IT", "k", ctl.signal)
    const assertion = expect(p).rejects.toThrow()
    await Promise.resolve()
    ctl.abort()
    await assertion
    expect(f.signal()?.aborted).toBe(true)
  })
})
