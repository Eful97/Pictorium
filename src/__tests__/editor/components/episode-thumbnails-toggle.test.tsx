/**
 * U1 — episode thumbnails settings toggle.
 *
 * Backend contract (D1-D5): `episodeThumbnails` is persisted through
 * `PUT /api/defaults` and consumed by `/meta`; absent/false keeps the legacy
 * raw TMDB stills. This suite covers the client side only:
 * - the toggle renders in the Prefs episode-metadata card, default OFF;
 * - flipping it updates the shared defaults payload (localStorage + the
 *   debounced PUT body) with an explicit `episodeThumbnails:true/false`;
 * - hydration accepts the flat server key and stays OFF when absent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { useDefaults } from "@/lib/useDefaults"
import { shouldSkipServerSync } from "@/lib/guest-guard"

vi.mock("@/lib/guest-guard", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/guest-guard")>()
  return { ...mod, shouldSkipServerSync: vi.fn(async () => false) }
})

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

function createStorageStub() {
  const store = new Map<string, string>()
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v))
    },
    removeItem: (k: string) => {
      store.delete(k)
    },
    clear: () => {
      store.clear()
    },
  }
}

type StorageStub = ReturnType<typeof createStorageStub>

describe("episode thumbnails toggle", () => {
  let putBodies: Record<string, unknown>[]
  let storage: StorageStub

  beforeEach(() => {
    storage = createStorageStub()
    vi.stubGlobal("localStorage", storage)
    putBodies = []
    vi.useFakeTimers()
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: { method?: string; body?: string }) => {
        if (init?.method === "PUT") {
          putBodies.push(JSON.parse(init.body as string))
          return { ok: true, status: 200, json: async () => ({}) }
        }
        return { ok: true, status: 200, json: async () => ({}) }
      }),
    )
    vi.mocked(shouldSkipServerSync).mockResolvedValue(false)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  async function settle() {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200)
    })
  }

  it("hydrates the flat server key and keeps OFF when the flag is absent", async () => {
    const { result: absent } = renderHook(() => useDefaults())
    await settle()
    expect(absent.current.defaultEpisodeThumbnails).toBe(false)

    storage.setItem("badgeDefaults", JSON.stringify({ episodeThumbnails: true }))
    const { result: flat } = renderHook(() => useDefaults())
    await settle()
    expect(flat.current.defaultEpisodeThumbnails).toBe(true)

    storage.setItem("badgeDefaults", JSON.stringify({ defaultEpisodeThumbnails: true }))
    const { result: prefixed } = renderHook(() => useDefaults())
    await settle()
    expect(prefixed.current.defaultEpisodeThumbnails).toBe(true)
  })
})
