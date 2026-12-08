/**
 * B8: every single-title write in /api/mappings/[id] shares the rotation lock,
 * so a rotation holding it can neither overwrite the write nor revive a delete.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { DELETE, PATCH, PUT } from "@/app/api/mappings/[id]/route"
import { getById, remove, upsert } from "@/lib/store"
import { rotationLockKey, withRotationLock } from "@/lib/poster-rotation"

vi.mock("@/lib/store", () => ({
  getById: vi.fn(async () => ({ tmdbId: 550, mediaType: "movie", title: "t", posterPath: "/a.jpg" })),
  remove: vi.fn(),
  removeAliasesFor: vi.fn(),
  upsert: vi.fn(),
}))
vi.mock("@/lib/auth", () => ({
  checkAdminToken: vi.fn(async () => true),
  isSameOrigin: vi.fn(() => true),
  adminAuthResponse: vi.fn(),
  originMismatchResponse: vi.fn(),
}))
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn(async () => ({ ok: true })),
  rateLimitKey: vi.fn(() => "k"),
  rateLimitResponse: vi.fn(),
}))
vi.mock("@/lib/catalog-epoch", () => ({ bumpCatalogEpoch: vi.fn() }))

const params = { params: Promise.resolve({ id: "movie:550" }) }
const request = (method: string, body?: unknown) =>
  new NextRequest("http://localhost:3000/api/mappings/movie:550", {
    method,
    ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}),
  })

describe("B8: [id] writes wait for the rotation lock", () => {
  beforeEach(() => vi.clearAllMocks())

  it.each([
    ["PUT", () => PUT(request("PUT", { language: "it" }), params), upsert],
    ["PATCH", () => PATCH(request("PATCH", { thumbnailRotation: true }), params), upsert],
    ["DELETE", () => DELETE(request("DELETE"), params), remove],
  ] as const)("%s", async (_method, call, write) => {
    let release!: () => void
    const held = withRotationLock(
      rotationLockKey("movie", 550, null),
      () => new Promise<void>((resolve) => { release = resolve }),
    )
    const pending = call()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(vi.mocked(write)).not.toHaveBeenCalled()
    expect(vi.mocked(getById)).not.toHaveBeenCalled()
    release()
    expect((await pending).status).toBe(200)
    expect(vi.mocked(write)).toHaveBeenCalledTimes(1)
    await held
  })
})
