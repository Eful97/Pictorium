import { expect, it, vi, afterEach } from "vitest"
import { NextRequest } from "next/server"

// I poster scaldati prima dello snapshot dei premi resterebbero in cache per
// ore senza le novità: il warmup deve aspettarlo.
const order: string[] = []
vi.mock("@/lib/justwatch", () => ({ getJWRankings: vi.fn(async () => []) }))
vi.mock("@/lib/imdb-top250", () => ({ warmTop250: vi.fn(async () => undefined) }))
vi.mock("@/lib/store", () => ({ getAll: vi.fn(async () => []) }))
vi.mock("@/lib/awards-remote", () => ({
  refreshAwardsNow: vi.fn(async () => {
    await new Promise((r) => setTimeout(r, 50))
    order.push("awards")
    return true
  }),
}))
vi.mock("@/lib/tmdb", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tmdb")>()),
  getTrending: vi.fn(async () => ({ results: [{ id: 42 }] })),
}))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it("loads the awards snapshot before rendering any poster", async () => {
  vi.stubEnv("PICTORIUM_ADMIN_TOKEN", "test-token")
  vi.stubGlobal("fetch", vi.fn(async () => {
    order.push("poster")
    return new Response("", { status: 200 })
  }))
  const { POST } = await import("@/app/api/warmup/route")
  const res = await POST(new NextRequest("http://localhost:3000/api/warmup?trending=5&justwatch=0&mappings=0", {
    method: "POST",
    headers: { authorization: "Bearer test-token", "x-admin-token": "test-token" },
  }))
  expect(res.status).toBe(200)
  expect(order[0]).toBe("awards")
  expect(order).toContain("poster")
})
