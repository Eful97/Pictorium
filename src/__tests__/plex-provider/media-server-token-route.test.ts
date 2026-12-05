// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { DELETE, GET, POST } from "@/app/api/users/[uuid]/media-server-token/route"
import { __resetMediaServerTokenCache, resolveMediaServerToken } from "@/lib/media-server-token"
import { createUser } from "@/lib/user-auth"

vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  rateLimit: vi.fn(async () => ({ ok: true, retAfter: 0 })),
}))

function call(fn: typeof GET, uuid: string, method: string, secret?: string) {
  const req = new NextRequest(`http://pictorium.test/api/users/${uuid}/media-server-token`, {
    method,
    headers: secret ? { "x-user-token": secret } : {},
  })
  return fn(req, { params: Promise.resolve({ uuid }) })
}

beforeEach(() => {
  vi.stubEnv("PICTORIUM_MULTI_USER", "1")
  __resetMediaServerTokenCache()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("/api/users/:uuid/media-server-token", () => {
  it("is owner-only and no-store", async () => {
    const { uuid } = await createUser()
    for (const [fn, method] of [[GET, "GET"], [POST, "POST"], [DELETE, "DELETE"]] as const) {
      const res = await call(fn, uuid, method)
      expect(res.status, method).toBe(401)
      expect(res.headers.get("Cache-Control")).toBe("no-store")
    }
    const other = await createUser()
    expect((await call(POST, uuid, "POST", other.secret)).status).toBe(401)
  })

  it("creates, reports, regenerates and revokes", async () => {
    vi.stubEnv("PICTORIUM_PLEX_PROVIDER", "1")
    const { uuid, secret } = await createUser()
    expect(await (await call(GET, uuid, "GET", secret)).json()).toEqual({ active: false, createdAt: null, providerEnabled: true })

    const created = await (await call(POST, uuid, "POST", secret)).json()
    expect(created.token).toMatch(/^mst_/)
    expect(await resolveMediaServerToken(created.token)).toBe(uuid)

    const status = await (await call(GET, uuid, "GET", secret)).json()
    expect(status).toEqual({ active: true, createdAt: created.createdAt, providerEnabled: true })
    expect(JSON.stringify(status)).not.toContain(created.token)

    const again = await (await call(POST, uuid, "POST", secret)).json()
    expect(await resolveMediaServerToken(created.token)).toBeNull()

    expect(await (await call(DELETE, uuid, "DELETE", secret)).json()).toEqual({ revoked: true })
    expect(await resolveMediaServerToken(again.token)).toBeNull()
  })

  it("reports a disabled provider", async () => {
    const { uuid, secret } = await createUser()
    expect((await (await call(GET, uuid, "GET", secret)).json()).providerEnabled).toBe(false)
  })

  it("does not exist on single-user instances", async () => {
    vi.stubEnv("PICTORIUM_MULTI_USER", "")
    const res = await call(GET, "11111111-2222-4333-8444-555555555555", "GET")
    expect(res.status).toBe(404)
  })
})
