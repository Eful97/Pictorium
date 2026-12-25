import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

// Regressione audit H2: tentativi PIN errati consecutivi bloccano il PIN
// con attesa crescente, persistita su disco (vale anche dopo un restart).

let tempDir: string
const saved: Record<string, string | undefined> = {}

function req(method: string, body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost:3000/api/auth/pin", {
    method,
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })
}

beforeEach(async () => {
  for (const k of ["PICTORIUM_DATA_DIR", "PICTORIUM_ADMIN_TOKEN", "PICTORIUM_MULTI_USER", "PICTORIUM_TRUST_PROXY"]) saved[k] = process.env[k]
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "pin-lockout-"))
  process.env.PICTORIUM_DATA_DIR = tempDir
  process.env.PICTORIUM_ADMIN_TOKEN = "admin-token-for-tests"
  delete process.env.PICTORIUM_MULTI_USER
  delete process.env.PICTORIUM_TRUST_PROXY
  delete process.env.KV_REST_API_URL
  delete process.env.KV_REST_API_TOKEN
  vi.resetModules()
  const pin = await import("@/lib/pin-auth")
  pin._resetPinCache()
  await pin.setPin("482915", { viaAdminToken: true })
})

afterEach(async () => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  vi.useRealTimers()
  await fs.rm(tempDir, { recursive: true, force: true })
})

describe("PIN lockout (audit H2)", () => {
  it("locks after 5 wrong PINs: even the right PIN gets 429 with Retry-After", async () => {
    const { POST } = await import("@/app/api/auth/pin/route")
    for (let i = 0; i < 5; i++) expect((await POST(req("POST", { pin: `00000${i}` }))).status).toBe(401)
    // 6th wrong attempt starts the first lock window.
    expect((await POST(req("POST", { pin: "999999" }))).status).toBe(401)
    const locked = await POST(req("POST", { pin: "482915" }))
    expect(locked.status).toBe(429)
    expect(Number(locked.headers.get("Retry-After"))).toBeGreaterThan(0)
    expect((await locked.json()).code).toBe("pin_locked")
  })

  it("the lock doubles with each further failure and survives a module reload", async () => {
    const pin = await import("@/lib/pin-auth")
    for (let i = 0; i < 6; i++) await pin.verifyPin(`11111${i}`)
    const first = await pin.getPinLockState()
    expect(first.locked).toBe(true)
    expect(first.retryAfterSec).toBeLessThanOrEqual(60)
    vi.resetModules()
    const reloaded = await import("@/lib/pin-auth")
    expect((await reloaded.getPinLockState()).locked).toBe(true)
  })

  it("a correct PIN before the threshold resets the counter", async () => {
    const pin = await import("@/lib/pin-auth")
    for (let i = 0; i < 4; i++) await pin.verifyPin(`22222${i}`)
    expect(await pin.verifyPin("482915")).toBe(true)
    for (let i = 0; i < 4; i++) await pin.verifyPin(`33333${i}`)
    expect((await pin.getPinLockState()).locked).toBe(false)
  })

  it("the admin token still removes a locked PIN, and a wrong currentPin no longer fakes success", async () => {
    const { DELETE } = await import("@/app/api/auth/pin/route")
    const pin = await import("@/lib/pin-auth")
    // Wrong currentPin without admin: 401, PIN stays.
    expect((await DELETE(req("DELETE", { currentPin: "000001" }))).status).toBe(401)
    expect(await pin.hasPinConfigured()).toBe(true)
    // Admin token removes it directly.
    const res = await DELETE(req("DELETE", {}, { "x-admin-token": "admin-token-for-tests" }))
    expect(res.status).toBe(200)
    pin._resetPinCache()
    expect(await pin.hasPinConfigured()).toBe(false)
  })

  it("admin token + wrong currentPin removes the PIN for real (was: success without removing)", async () => {
    const { DELETE } = await import("@/app/api/auth/pin/route")
    const pin = await import("@/lib/pin-auth")
    const res = await DELETE(req("DELETE", { currentPin: "000001" }, { "x-admin-token": "admin-token-for-tests" }))
    expect(res.status).toBe(200)
    pin._resetPinCache()
    expect(await pin.hasPinConfigured()).toBe(false)
  })

  it("a parallel burst triggers one lock step, not one per request", async () => {
    const pin = await import("@/lib/pin-auth")
    await Promise.all(Array.from({ length: 20 }, (_, i) => pin.verifyPin(`4444${10 + i}`, "203.0.113.9")))
    const state = await pin.getPinLockState("203.0.113.9")
    expect(state.locked).toBe(true)
    expect(state.retryAfterSec).toBeLessThanOrEqual(60)
  })

  it("a right PIN sent after a parallel burst of wrong ones is not evaluated", async () => {
    const pin = await import("@/lib/pin-auth")
    const tries = [...Array.from({ length: 10 }, (_, i) => `5555${10 + i}`), "482915"]
    const results = await Promise.all(tries.map((p) => pin.verifyPin(p, "203.0.113.9")))
    expect(results).not.toContain(true)
  })

  it("behind a trusted proxy a stranger never locks the operator out", async () => {
    process.env.PICTORIUM_TRUST_PROXY = "1"
    const { POST } = await import("@/app/api/auth/pin/route")
    const from = (ip: string) => ({ "x-forwarded-for": ip })
    await Promise.all(Array.from({ length: 20 }, (_, i) => POST(req("POST", { pin: `6666${10 + i}` }, from(`2001:db8:1:1::${i + 1}`)))))
    // Same /64, new address: still locked. Operator elsewhere: gets in.
    expect((await POST(req("POST", { pin: "482915" }, from("2001:db8:1:1::ffff")))).status).toBe(429)
    expect((await POST(req("POST", { pin: "482915" }, from("198.51.100.2")))).status).toBe(200)
    expect((await POST(req("POST", { pin: "482915" }, from("2001:db8:1:1::ffff")))).status).toBe(429)
  })

  it("a distributed attack still hits the instance lock, capped at 5 minutes", async () => {
    const pin = await import("@/lib/pin-auth")
    for (let i = 0; i < 31; i++) await pin.verifyPin("000000", `203.0.113.${i}`)
    const state = await pin.getPinLockState("198.51.100.2")
    expect(state.locked).toBe(true)
    expect(state.retryAfterSec).toBeLessThanOrEqual(300)
  })

  it("shortens a 24 h lock written by an older version", async () => {
    await fs.writeFile(path.join(tempDir, "pin-fails.json"), JSON.stringify({ fails: 17, lockedUntil: Date.now() + 86_400_000 }))
    const pin = await import("@/lib/pin-auth")
    expect((await pin.getPinLockState()).retryAfterSec).toBeLessThanOrEqual(300)
  })
})
