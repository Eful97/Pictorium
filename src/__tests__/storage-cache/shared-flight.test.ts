import { describe, expect, it, vi } from "vitest"
import { joinFlight, type Flight } from "@/lib/shared-flight"

const tick = () => new Promise<void>((r) => setTimeout(r, 0))

describe("joinFlight (shared owned-signal coalescing)", () => {
  it("owner abort does not poison a live waiter; transport runs once", async () => {
    const map = new Map<string, Flight<string>>()
    let ownedSignal: AbortSignal | undefined
    let resolveTransport!: (v: string) => void
    const start = vi.fn((owned: AbortSignal) => {
      ownedSignal = owned
      return new Promise<string>((resolve, reject) => {
        resolveTransport = resolve
        owned.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true })
      })
    })
    const ownerCtrl = new AbortController()
    const owner = joinFlight(map, "k", ownerCtrl.signal, 10_000, start)
    const waiter = joinFlight(map, "k", undefined, 10_000, start)
    expect(start).toHaveBeenCalledTimes(1)

    ownerCtrl.abort()
    await expect(owner).rejects.toThrow()
    // Waiter still subscribed: the owned transport must NOT be aborted.
    expect(ownedSignal?.aborted).toBe(false)

    resolveTransport("ok")
    await expect(waiter).resolves.toBe("ok")
    expect(start).toHaveBeenCalledTimes(1)
  })

  it("last subscriber leaving aborts the owned transport and drops the entry", async () => {
    const map = new Map<string, Flight<string>>()
    let ownedSignal: AbortSignal | undefined
    const start = vi.fn(
      (owned: AbortSignal) =>
        new Promise<string>((_resolve, reject) => {
          ownedSignal = owned
          owned.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true })
        }),
    )
    const ctrl = new AbortController()
    const flight = joinFlight(map, "k", ctrl.signal, 10_000, start)
    await tick()
    ctrl.abort()
    await expect(flight).rejects.toThrow()
    expect(ownedSignal?.aborted).toBe(true)
    await tick()
    expect(map.size).toBe(0)
  })

  it("already-aborted caller still starts the transport, pre-aborted", async () => {
    const map = new Map<string, Flight<string>>()
    const ctrl = new AbortController()
    ctrl.abort()
    let abortedAtStart: boolean | undefined
    const start = vi.fn((owned: AbortSignal) => {
      abortedAtStart = owned.aborted
      return Promise.reject(new DOMException("Aborted", "AbortError"))
    })
    await expect(joinFlight(map, "k", ctrl.signal, 10_000, start)).rejects.toThrow()
    expect(start).toHaveBeenCalledTimes(1)
    expect(abortedAtStart).toBe(true)
  })
})
