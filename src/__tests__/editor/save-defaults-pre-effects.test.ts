import { describe, expect, it, vi } from "vitest"

const userFetch = vi.hoisted(() => vi.fn(async (_url: string, _init?: { body?: string }) => ({ ok: true, status: 200, json: async () => ({}) })))
vi.mock("@/lib/http", () => ({ userFetch }))
vi.mock("@/lib/guest-guard", () => ({
  isProfilelessOnMultiUser: vi.fn(async () => false),
  notifyProfilelessOnce: vi.fn(),
}))

import { saveDefaults } from "@/lib/save-defaults"
import type { PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"

function editor(defaultPreEffects: string): PosterEditorCtx {
  return new Proxy({ defaultPreEffects }, { get: (t, k) => (k in t ? (t as Record<PropertyKey, unknown>)[k] : undefined) }) as unknown as PosterEditorCtx
}

async function savedPreEffects(defaultPreEffects: string): Promise<unknown> {
  userFetch.mockClear()
  await saveDefaults(editor(defaultPreEffects))
  const call = userFetch.mock.calls.find(([url]) => url.includes("/api/defaults"))
  return JSON.parse(call?.[1]?.body ?? "{}").preEffects
}

describe("saveDefaults: pre-digital effects", () => {
  it("sends the all-on default explicitly: the server merges PUTs, so omitting it would keep a stale grey-off value", async () => {
    expect(await savedPreEffects("bgl")).toBe("bgl")
  })

  it("sends a partial selection unchanged", async () => {
    expect(await savedPreEffects("bl")).toBe("bl")
    expect(await savedPreEffects("0")).toBe("0")
  })
})
