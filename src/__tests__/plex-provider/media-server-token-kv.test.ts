// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

const store = vi.hoisted(() => new Map<string, unknown>())

vi.mock("@/lib/kv", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/kv")>()
  return {
    ...mod,
    getStorageMode: () => "kv",
    getKv: () => ({
      get: async (k: string) => (store.has(k) ? store.get(k) : null),
      set: async (k: string, v: unknown) => {
        store.set(k, v)
      },
      del: async (k: string) => (store.delete(k) ? 1 : 0),
    }),
  }
})

import {
  __resetMediaServerTokenCache,
  createMediaServerToken,
  resolveMediaServerToken,
  revokeMediaServerToken,
} from "@/lib/media-server-token"

const A = "11111111-2222-4333-8444-555555555555"

beforeEach(() => {
  store.clear()
  __resetMediaServerTokenCache()
})

describe("media server token (KV store)", () => {
  it("keeps a per-space record and a hash index, never the clear token", async () => {
    const { token } = await createMediaServerToken(A)
    expect([...store.keys()].sort()).toEqual([expect.stringMatching(/^mst:[0-9a-f]{64}$/), `user:${A}:mst`].sort())
    expect(JSON.stringify([...store.entries()])).not.toContain(token)
    expect(await resolveMediaServerToken(token)).toBe(A)
  })

  it("drops the old index entry on regenerate and both entries on revoke", async () => {
    const first = await createMediaServerToken(A)
    await createMediaServerToken(A)
    expect([...store.keys()].filter((k) => k.startsWith("mst:"))).toHaveLength(1)
    expect(await resolveMediaServerToken(first.token)).toBeNull()
    await revokeMediaServerToken(A)
    expect(store.size).toBe(0)
  })

  it("never resolves a stale index entry without the matching space record", async () => {
    const { token } = await createMediaServerToken(A)
    store.delete(`user:${A}:mst`)
    expect(await resolveMediaServerToken(token)).toBeNull()
  })
})
