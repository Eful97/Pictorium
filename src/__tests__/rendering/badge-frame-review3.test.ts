import { beforeEach, describe, expect, it, vi } from "vitest"
import { containScale, titleFrameToSave } from "@/lib/badge-frame"

// Item 5: tolleranza assoluta 1.5px per asse (box piccoli ~30px).
describe("containScale: absolute tolerance on small boxes", () => {
  it("a ~30px box off by 1px on the height is scale 1 (no 3% resample jump)", () => {
    // 1px su 30px = 3.3% relativo: prima della tolleranza assoluta sarebbe 1.033.
    expect(containScale(200, 30, 200, 31)).toBe(1)
    expect(containScale(200, 30, 200, 29)).toBe(1)
  })
  it("a real change beyond 1.5px on an axis still scales", () => {
    // Contenuto 100x30 in box 200x33: min(2, 1.1) = 1.1 (scarto 3px > 1.5px).
    expect(containScale(100, 30, 200, 33)).toBeCloseTo(1.1, 5)
  })
  it("the cap still applies to a large box", () => {
    expect(containScale(100, 100, 1000, 1000, 2.5)).toBe(2.5)
  })
})

// Item 3: la bozza è già il valore del titolo; null senza precedente = eredita.
describe("titleFrameToSave: draft is the title's own value", () => {
  it("null draft without a previous value inherits (undefined)", () => {
    expect(titleFrameToSave(null, undefined)).toBeUndefined()
    expect(titleFrameToSave(null, null)).toBeUndefined()
  })
  it("a non-null draft is saved even when equal to the global value", () => {
    expect(titleFrameToSave("100,200,300,400", undefined)).toBe("100,200,300,400")
  })
  it("null over a previously saved title frame clears it (inherit, not frozen)", () => {
    expect(titleFrameToSave(null, "100,200,300,400")).toBeNull()
  })
  it("'none' stays explicit", () => {
    expect(titleFrameToSave("0", undefined)).toBe("0")
  })
})

// Item 4: PUT per-utente rimuove le cornici null come quello globale.
const h = vi.hoisted(() => ({
  setForUser: vi.fn(async (_scope: string, _next: Record<string, unknown>) => undefined),
  stored: {} as Record<string, unknown>,
}))
vi.mock("@/lib/server-defaults", async (orig) => ({
  ...(await orig<typeof import("@/lib/server-defaults")>()),
  getStoredUserDefaults: vi.fn(async () => h.stored),
  setServerDefaultsForUser: h.setForUser,
  getInstanceEnvDefaults: () => ({}),
}))
vi.mock("@/lib/user-auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/user-auth")>()),
  extractUserParam: () => "user1",
  getScopedUserId: () => "scoped-user1",
  isMultiUserEnabled: () => true,
  checkUserAuth: async () => true,
}))
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  isSameOrigin: () => true,
}))
vi.mock("@/lib/rate-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/rate-limit")>()),
  rateLimit: async () => ({ ok: true }),
}))
vi.mock("@/lib/catalog-epoch", () => ({ bumpCatalogEpoch: async () => undefined }))
vi.mock("@/lib/cache", () => ({ cacheInvalidatePosterData: () => undefined }))

import { NextRequest } from "next/server"
import { PUT } from "@/app/api/defaults/route"

describe("PUT /api/defaults per-user: null frames are dropped, not persisted", () => {
  beforeEach(() => {
    h.setForUser.mockClear()
    h.stored = { qualityFrame: "1,2,3,4" }
  })
  it("a null qualityFrame clears the stored key before the scoped save", async () => {
    const req = new NextRequest("http://localhost/api/defaults?user=user1", {
      method: "PUT",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ qualityFrame: null, badgeStyle: "shadow" }),
    })
    const res = await PUT(req)
    expect(res.status).toBe(200)
    expect(h.setForUser).toHaveBeenCalledTimes(1)
    const saved = h.setForUser.mock.calls[0]![1]
    expect(saved).not.toHaveProperty("qualityFrame")
    expect(saved.badgeStyle).toBe("shadow")
  })
})
