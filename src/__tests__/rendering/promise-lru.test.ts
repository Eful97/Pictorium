import { describe, expect, it, vi } from "vitest"
import { createPromiseLru } from "@/lib/promise-lru"

describe("createPromiseLru", () => {
  it("shares one computation between identical requests and evicts the least recently used", async () => {
    const lru = createPromiseLru<string>(2)
    const compute = vi.fn(async () => "v")
    await Promise.all([lru("a", compute), lru("a", compute)])
    expect(compute).toHaveBeenCalledTimes(1)
    await lru("b", compute)
    await lru("a", compute)
    await lru("c", compute) // drops "b", "a" was just used
    expect(compute).toHaveBeenCalledTimes(3)
    await lru("a", compute)
    expect(compute).toHaveBeenCalledTimes(3)
    await lru("b", compute)
    expect(compute).toHaveBeenCalledTimes(4)
  })

  it("does not keep failures", async () => {
    const lru = createPromiseLru<string>(2)
    await expect(lru("a", async () => { throw new Error("no") })).rejects.toThrow("no")
    await expect(lru("a", async () => "ok")).resolves.toBe("ok")
  })
})
