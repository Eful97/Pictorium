import crypto from "node:crypto"
import fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

// Regressione audit H1: UUID inventati + password sbagliata non devono
// aggirare i bucket (un bucket fresco per UUID) né bloccare l'event loop
// con scrypt sincroni.

const ENV_KEYS = ["PICTORIUM_DATA_DIR", "PICTORIUM_MULTI_USER", "PROFILE_ENCRYPTION_KEY", "PICTORIUM_TRUST_PROXY"] as const
let saved: Record<string, string | undefined> = {}
let tempDir: string

beforeEach(async () => {
  saved = {}
  for (const k of ENV_KEYS) saved[k] = process.env[k]
  tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), "pictorium-pwcpu-"))
  process.env.PICTORIUM_DATA_DIR = tempDir
  process.env.PICTORIUM_MULTI_USER = "1"
  process.env.PROFILE_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex")
  delete process.env.PICTORIUM_TRUST_PROXY
  delete process.env.KV_REST_API_URL
  delete process.env.KV_REST_API_TOKEN
  vi.resetModules()
})

afterEach(async () => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
  await fsp.rm(tempDir, { recursive: true, force: true })
})

describe("password CPU guard (audit H1)", () => {
  it("rotating phantom UUIDs on /verify share the anonymous bucket and get 429", async () => {
    const { POST } = await import("@/app/api/users/[uuid]/verify/route")
    const statuses: number[] = []
    for (let i = 0; i < 20; i++) {
      const uuid = crypto.randomUUID()
      const res = await POST(
        new NextRequest(`http://localhost/api/users/${uuid}/verify`, { method: "POST", body: JSON.stringify({ password: "wrong-password" }) }),
        { params: Promise.resolve({ uuid }) },
      )
      statuses.push(res.status)
    }
    // users-password: 10 burst → the anonymous bucket runs out, rotation no longer helps.
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThanOrEqual(10)
  })

  it("rotating phantom UUIDs on /exists with x-user-password get 429 too", async () => {
    const { GET } = await import("@/app/api/users/[uuid]/exists/route")
    let limited = 0
    for (let i = 0; i < 20; i++) {
      const uuid = crypto.randomUUID()
      const res = await GET(
        new NextRequest(`http://localhost/api/users/${uuid}/exists`, { headers: { "x-user-password": "wrong-password" } }),
        { params: Promise.resolve({ uuid }) },
      )
      if (res.status === 429) limited++
    }
    expect(limited).toBeGreaterThanOrEqual(10)
  })

  it("a real space keeps its own bucket (owner not starved by the anonymous one)", async () => {
    const { createUser } = await import("@/lib/user-auth")
    const { uuid } = await createUser("correct-horse-1")
    const { POST } = await import("@/app/api/users/[uuid]/verify/route")
    for (let i = 0; i < 12; i++) {
      const phantom = crypto.randomUUID()
      await POST(
        new NextRequest(`http://localhost/api/users/${phantom}/verify`, { method: "POST", body: JSON.stringify({ password: "wrong-password" }) }),
        { params: Promise.resolve({ uuid: phantom }) },
      )
    }
    const res = await POST(
      new NextRequest(`http://localhost/api/users/${uuid}/verify`, { method: "POST", body: JSON.stringify({ password: "correct-horse-1" }) }),
      { params: Promise.resolve({ uuid }) },
    )
    expect(res.status).toBe(200)
  })

  it("/verify goes through the central fail limiter (5 failures, then even the right password is refused)", async () => {
    const { createUser } = await import("@/lib/user-auth")
    const { uuid } = await createUser("correct-horse-1")
    const { POST } = await import("@/app/api/users/[uuid]/verify/route")
    const call = (password: string) => POST(
      new NextRequest(`http://localhost/api/users/${uuid}/verify`, { method: "POST", body: JSON.stringify({ password }) }),
      { params: Promise.resolve({ uuid }) },
    )
    for (let i = 0; i < 5; i++) expect((await call(`wrong-${i}-xxxx`)).status).toBe(401)
    expect((await call("correct-horse-1")).status).toBe(401)
  })

  it("password verification no longer blocks the event loop", async () => {
    const { createUser, verifyUserPassword } = await import("@/lib/user-auth")
    const { uuid } = await createUser("correct-horse-1")
    let ticks = 0
    const timer = setInterval(() => { ticks++ }, 1)
    await Promise.all(Array.from({ length: 6 }, () => verifyUserPassword(uuid, "wrong-password")))
    clearInterval(timer)
    expect(ticks).toBeGreaterThan(0)
  })

  it("hashing has a concurrency cap: excess verifications fail fast instead of queueing", async () => {
    const { scryptHex, PasswordHashBusyError } = await import("@/lib/password-hash")
    const results = await Promise.allSettled(Array.from({ length: 40 }, () => scryptHex("x", "salt")))
    const busy = results.filter((r) => r.status === "rejected" && r.reason instanceof PasswordHashBusyError).length
    expect(busy).toBeGreaterThan(0)
    expect(results.filter((r) => r.status === "fulfilled").length).toBeGreaterThan(0)
  })

  it("existing scryptSync hashes still verify (same parameters)", async () => {
    const { scryptHex } = await import("@/lib/password-hash")
    const salt = crypto.randomBytes(16).toString("hex")
    expect(await scryptHex("legacy-pass", salt)).toBe(crypto.scryptSync("legacy-pass", salt, 64).toString("hex"))
  })

  it("audit M2: a stranger exhausting the owner's users-password bucket does not lock out the secret", async () => {
    const { createUser } = await import("@/lib/user-auth")
    const { uuid, secret } = await createUser("correct-horse-1")
    const { GET } = await import("@/app/api/users/[uuid]/exists/route")
    const call = (headers: Record<string, string>) => GET(
      new NextRequest(`http://localhost/api/users/${uuid}/exists`, { headers }),
      { params: Promise.resolve({ uuid }) },
    )
    let limited = 0
    for (let i = 0; i < 15; i++) if ((await call({ "x-user-password": `guess-${i}-xxxx` })).status === 429) limited++
    expect(limited).toBeGreaterThan(0)
    const owner = await call({ "x-user-token": secret })
    expect(owner.status).toBe(200)
  })
})
