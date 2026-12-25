import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

// Regressione audit M4: il proxy addon non è più un relay JSON aperto.
// Solo target firmati da chi gestisce l'istanza (o in allowlist esplicita).

vi.mock("undici", () => ({
  Agent: class MockAgent {
    constructor(_opts?: unknown) {}
  },
  fetch: (...args: Parameters<typeof fetch>) => (globalThis.fetch as typeof fetch)(...args),
}))
vi.mock("node:dns", () => ({
  default: { promises: { lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]) } },
}))

const ENV = ["PICTORIUM_DATA_DIR", "PICTORIUM_PROXY_ALLOW_ANY", "PICTORIUM_PROXY_ALLOW_UNSIGNED", "PICTORIUM_PROXY_ALLOW_DOMAINS", "PICTORIUM_ADMIN_TOKEN"]
const saved: Record<string, string | undefined> = {}
let tempDir: string
const fetchSpy = vi.spyOn(globalThis, "fetch")

beforeEach(async () => {
  for (const k of ENV) saved[k] = process.env[k]
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "proxy-sig-"))
  process.env.PICTORIUM_DATA_DIR = tempDir
  process.env.PICTORIUM_PROXY_ALLOW_ANY = "1"
  process.env.PICTORIUM_ADMIN_TOKEN = "admin-token-for-tests"
  delete process.env.PICTORIUM_PROXY_ALLOW_UNSIGNED
  delete process.env.PICTORIUM_PROXY_ALLOW_DOMAINS
  delete process.env.KV_REST_API_URL
  vi.resetModules()
  fetchSpy.mockReset()
  fetchSpy.mockImplementation(async () => new Response(JSON.stringify({ id: "up", name: "Up", metas: [] }), { status: 200, headers: { "Content-Type": "application/json" } }))
})

afterEach(async () => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
  await fs.rm(tempDir, { recursive: true, force: true })
})

const TARGET = "https://addon.example.com/manifest.json"

async function sign(headers: Record<string, string> = { "x-admin-token": "admin-token-for-tests" }): Promise<Response> {
  const { POST } = await import("@/app/api/proxy-sign/route")
  return POST(new NextRequest("http://localhost:3000/api/proxy-sign", {
    method: "POST",
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json", ...headers },
    body: JSON.stringify({ url: TARGET }),
  }))
}

describe("proxy target signature (audit M4)", () => {
  it("refuses an unsigned target and never fetches it", async () => {
    const { GET } = await import("@/app/api/proxy/[...path]/route")
    const res = await GET(new NextRequest(`http://localhost:3000/api/proxy/manifest?url=${encodeURIComponent(TARGET)}`), { params: Promise.resolve({ path: ["manifest"] }) })
    expect(res.status).toBe(403)
    expect(fetchSpy).not.toHaveBeenCalled()
    // Not even a DNS lookup of the anonymous caller's host.
    const { default: dns } = await import("node:dns")
    expect(dns.promises.lookup).not.toHaveBeenCalled()
  })

  it("signing needs admin/PIN: anonymous callers get 401", async () => {
    expect((await sign({})).status).toBe(401)
  })

  it("a signed link works for the manifest and every resource path; a forged sig does not", async () => {
    const signed = await sign()
    expect(signed.status).toBe(200)
    const { sig } = (await signed.json()) as { sig: string }
    const { GET } = await import("@/app/api/proxy/[...path]/route")
    const q = `url=${encodeURIComponent(TARGET)}&sig=${encodeURIComponent(sig)}`
    expect((await GET(new NextRequest(`http://localhost:3000/api/proxy/manifest?${q}`), { params: Promise.resolve({ path: ["manifest"] }) })).status).toBe(200)
    expect((await GET(new NextRequest(`http://localhost:3000/api/proxy/catalog/movie/top.json?${q}`), { params: Promise.resolve({ path: ["catalog", "movie", "top.json"] }) })).status).toBe(200)
    // sig is never forwarded to the addon
    expect(fetchSpy.mock.calls.map((c) => String(c[0])).some((u) => u.includes("sig="))).toBe(false)
    const other = `url=${encodeURIComponent("https://evil.example.net/manifest.json")}&sig=${encodeURIComponent(sig)}`
    expect((await GET(new NextRequest(`http://localhost:3000/api/proxy/manifest?${other}`), { params: Promise.resolve({ path: ["manifest"] }) })).status).toBe(403)
  })

  it("PROXY_ALLOW_UNSIGNED=1 keeps old links working; an explicit domain allowlist admits its hosts unsigned", async () => {
    process.env.PICTORIUM_PROXY_ALLOW_UNSIGNED = "1"
    let { GET } = await import("@/app/api/proxy/[...path]/route")
    expect((await GET(new NextRequest(`http://localhost:3000/api/proxy/manifest?url=${encodeURIComponent(TARGET)}`), { params: Promise.resolve({ path: ["manifest"] }) })).status).toBe(200)
    delete process.env.PICTORIUM_PROXY_ALLOW_UNSIGNED
    process.env.PICTORIUM_PROXY_ALLOW_DOMAINS = "example.com"
    vi.resetModules()
    ;({ GET } = await import("@/app/api/proxy/[...path]/route"))
    expect((await GET(new NextRequest(`http://localhost:3000/api/proxy/manifest?url=${encodeURIComponent(TARGET)}`), { params: Promise.resolve({ path: ["manifest"] }) })).status).toBe(200)
  })
})

describe("proxy signing key shared by several replicas", () => {
  it("a replica holding an overwritten key reloads it instead of rejecting valid links forever", async () => {
    const crypto = await import("node:crypto")
    const { signProxyTarget, verifyProxyTarget } = await import("@/lib/proxy-target-signature")
    const target = "https://addon.example.com/manifest.json"
    const first = await signProxyTarget(target)
    expect(first).toBeTruthy()
    // Another replica won the race and stored its own key.
    const other = crypto.randomBytes(32)
    await fs.writeFile(path.join(tempDir, "proxy-signing.key"), other.toString("hex"))
    const otherSig = crypto.createHmac("sha256", other).update("proxy:v1:https://addon.example.com").digest("base64url")
    const realNow = Date.now()
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(realNow + 6_000)
    try {
      expect(await verifyProxyTarget(target, otherSig)).toBe(true)
      expect(await signProxyTarget(target)).toBe(otherSig)
    } finally {
      nowSpy.mockRestore()
    }
  })

  it("refuses segments that climb out of the signed path, keeps an encoded slash", async () => {
    const { GET } = await import("@/app/api/proxy/[...path]/route")
    const { sig } = await (await sign()).json() as { sig: string }
    const get = (path: string[]) => GET(
      new NextRequest(`http://localhost:3000/api/proxy/x?url=${encodeURIComponent(TARGET)}&sig=${sig}`),
      { params: Promise.resolve({ path }) },
    )
    for (const evil of ["../../other.json", "..", "%2e%2e/other.json", "..\\other.json"]) {
      expect((await get(["catalog", evil])).status).toBe(400)
    }
    expect(fetchSpy).not.toHaveBeenCalled()
    expect((await get(["catalog", "movie", "top", "genre=Action/Drama.json"])).status).toBe(200)
    expect(String(fetchSpy.mock.calls[0][0])).toBe("https://addon.example.com/catalog/movie/top/genre=Action%2FDrama.json")
  })
})

describe("addon catalogs from config tokens", () => {
  const page = async (manifestUrl: string, catalogs: string[]) => {
    process.env.CONFIG_HMAC_SECRET = "synthetic-config-secret"
    const { encodeConfig, configTokenSchema } = await import("@/lib/config-token")
    const { tokenAddonHostFilter } = await import("@/lib/proxy-allowlist")
    const { fetchAddonCatalogPage } = await import("@/lib/stremio-addon-server")
    const token = encodeConfig(configTokenSchema.parse({
      globalBadges: true, rankingBadges: true, badgeStyle: "shadow", rankingBadgeStyle: "default",
      blurEnabled: false, blurIntensity: 10, blurFade: 10, blurDarkness: 0, gradientHeight: 50,
      networkLogo: true, autoRotateClean: false, defaultAutoRotateBackdrop: false,
      customCatalogs: catalogs.map((url, i) => ({
        id: `c${i}`, name: "C", url, enabled: true, type: "movie",
        addon: { manifestUrl: url, catalogId: "top", catalogType: "movie" },
      })),
    }))
    return fetchAddonCatalogPage(manifestUrl, "movie", "top", {}, null, "t", undefined, tokenAddonHostFilter(token, manifestUrl))
  }
  afterEach(() => { delete process.env.CONFIG_HMAC_SECRET })

  it("obey the explicit allowlist and never contact other hosts", async () => {
    process.env.PICTORIUM_PROXY_ALLOW_DOMAINS = "allowed.example.com"
    expect(await page(TARGET, [TARGET])).toMatchObject({ error: "domain_not_allowed" })
    expect(fetchSpy).not.toHaveBeenCalled()
    const ok = "https://allowed.example.com/manifest.json"
    expect(await page(ok, [ok])).not.toHaveProperty("error")
    // Saved by the space/instance owner, not carried by the token: not filtered.
    expect(await page(TARGET, [ok])).not.toHaveProperty("error")
  })

  it("stay open when no list is set", async () => {
    expect(await page(TARGET, [TARGET])).not.toHaveProperty("error")
  })
})
