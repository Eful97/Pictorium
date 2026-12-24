import crypto from "node:crypto"
import fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// "Unreadable" must never be treated as "nothing saved": these cases used to
// open the instance PIN or wipe saved data after one failed read.

const kv = vi.hoisted(() => ({ m: new Map<string, unknown>(), fail: new Set<string>() }))
vi.mock("@/lib/upstash-kv-client", () => ({
  kv: {
    get: async (k: string) => {
      if (kv.fail.has(k)) throw new Error("kv down")
      const v = kv.m.get(k)
      return v === undefined ? null : structuredClone(v)
    },
    set: async (k: string, v: unknown) => { kv.m.set(k, structuredClone(v)) },
    del: async (k: string) => { kv.m.delete(k) },
    incr: async (k: string) => { const n = Number(kv.m.get(k) ?? 0) + 1; kv.m.set(k, n); return n },
    expire: async () => 1,
    eval: async () => [1, 0],
  },
}))

const U = "11111111-2222-4333-8444-555555555555"
let dir = ""
const useKv = () => {
  vi.stubEnv("KV_REST_API_URL", "https://kv.example")
  vi.stubEnv("KV_REST_API_TOKEN", "t")
}
const useFiles = () => {
  vi.stubEnv("KV_REST_API_URL", "")
  vi.stubEnv("KV_REST_API_TOKEN", "")
}
const req = (url: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`https://pub.example${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })

beforeEach(async () => {
  vi.resetModules()
  kv.m.clear()
  kv.fail.clear()
  dir = await fsp.mkdtemp(path.join(os.tmpdir(), "pict-read-failure-"))
  vi.stubEnv("PICTORIUM_DATA_DIR", dir)
  vi.stubEnv("PICTORIUM_ADMIN_TOKEN", "")
  vi.stubEnv("ADMIN_TOKEN", "")
  vi.stubEnv("PICTORIUM_MULTI_USER", "")
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await fsp.rm(dir, { recursive: true, force: true })
})

describe("instance PIN", () => {
  it("cannot be claimed, removed or bypassed while the config is unreadable", async () => {
    useKv()
    const pin = await import("@/lib/pin-auth")
    const { GET, PUT, DELETE } = await import("@/app/api/auth/pin/route")
    const { requireAdminToken, checkAdminToken } = await import("@/lib/auth")
    await pin.setPin("111111")
    const token = (await pin.createSessionToken())!
    const cookie = { cookie: `${pin.PIN_COOKIE_NAME}=${token}` }
    expect(await checkAdminToken(req("/", "GET", undefined, cookie))).toBe(true)

    kv.fail.add("security")
    pin._resetPinCache()
    expect((await PUT(req("/api/auth/pin", "PUT", { newPin: "222222" }))).status).toBe(503)
    expect((await DELETE(req("/api/auth/pin", "DELETE", { currentPin: "111111" }))).status).toBe(503)
    expect((await GET(req("/api/auth/pin"))).status).toBe(503)
    expect(await checkAdminToken(req("/", "GET", undefined, { cookie: `${pin.PIN_COOKIE_NAME}=1.2` }))).toBe(false)
    expect(await requireAdminToken(req("/", "GET", undefined, cookie))).toBe(false)

    kv.fail.clear()
    pin._resetPinCache()
    expect(await pin.verifyPin("111111")).toBe(true)
    expect(await checkAdminToken(req("/", "GET", undefined, cookie))).toBe(true)
  })

  it("stays closed with a corrupt security.json and tolerates a malformed cookie", async () => {
    useFiles()
    await fsp.writeFile(path.join(dir, "security.json"), "{oops")
    const { PUT } = await import("@/app/api/auth/pin/route")
    expect((await PUT(req("/api/auth/pin", "PUT", { newPin: "222222" }))).status).toBe(503)
    const { extractSessionToken, PIN_COOKIE_NAME } = await import("@/lib/pin-auth")
    expect(extractSessionToken(req("/", "GET", undefined, { cookie: `${PIN_COOKIE_NAME}=%E0%A4%A` }))).toBe("%E0%A4%A")
  })
})

describe("saved settings", () => {
  const secret = "s3cret"
  const auth = { "x-user-token": secret }
  const saved = { badgeStyle: "pill", region: "US" }

  it("a partial PUT never replaces settings it could not read (user space)", async () => {
    useKv()
    vi.stubEnv("PICTORIUM_MULTI_USER", "1")
    kv.m.set(`user:${U}:auth`, { hash: crypto.createHash("sha256").update(secret).digest("hex"), createdAt: "x" })
    kv.m.set(`defaults:${U}`, saved)
    kv.fail.add(`defaults:${U}`)
    const { GET, PUT } = await import("@/app/api/defaults/route")
    const url = `/api/defaults?u=${U}`
    expect((await GET(req(url, "GET", undefined, auth))).status).toBe(503)
    expect((await PUT(req(url, "PUT", { lang: "it" }, auth))).status).toBe(503)
    expect(kv.m.get(`defaults:${U}`)).toEqual(saved)

    // The failure is not cached: the first save after the outage merges.
    kv.fail.clear()
    expect((await PUT(req(url, "PUT", { lang: "it" }, auth))).status).toBe(200)
    expect(kv.m.get(`defaults:${U}`)).toMatchObject({ ...saved, lang: "it" })
  })

  it("global: serving degrades, writing refuses, recovery reloads", async () => {
    useKv()
    kv.m.set("defaults", saved)
    kv.fail.add("defaults")
    const sd = await import("@/lib/server-defaults")
    expect((await sd.getServerDefaultsChecked()).badgeStyle).toBeUndefined()
    await expect(sd.getServerDefaultsForWrite()).rejects.toThrow("nothing was changed")
    kv.fail.clear()
    expect((await sd.getServerDefaultsChecked()).badgeStyle).toBe("pill")
  })

  it("a corrupt settings file is kept aside and saving works again", async () => {
    useFiles()
    await fsp.writeFile(path.join(dir, "defaults.json"), '{"region":"US"')
    const sd = await import("@/lib/server-defaults")
    await sd.getServerDefaultsForWrite()
    const backup = (await fsp.readdir(dir)).find((f) => f.startsWith("defaults.json.corrupt-"))
    expect(await fsp.readFile(path.join(dir, backup!), "utf8")).toBe('{"region":"US"')
  })

  it("hides custom list URLs from readers who may not save", async () => {
    useFiles()
    vi.stubEnv("PICTORIUM_ADMIN_TOKEN", "test-admin")
    await fsp.writeFile(path.join(dir, "defaults.json"), JSON.stringify({
      region: "US",
      customCatalogs: [{ id: "c", name: "n", type: "movie", url: "https://addon.example/PRIVATE/manifest.json" }],
    }))
    const { GET } = await import("@/app/api/defaults/route")
    const anon = await (await GET(req("/api/defaults"))).text()
    expect(anon).not.toContain("PRIVATE")
    expect(JSON.parse(anon)).toMatchObject({ region: "US", customCatalogsHidden: true })
    const owner = await (await GET(req("/api/defaults", "GET", undefined, { "x-admin-token": "test-admin" }))).json()
    expect(owner.customCatalogs).toHaveLength(1)
    expect(owner.customCatalogsHidden).toBeUndefined()
  })
})

describe("credentials", () => {
  it("a failed read keeps the other keys, the secret hash and the encryption key", async () => {
    useKv()
    vi.stubEnv("PROFILE_ENCRYPTION_KEY", "a".repeat(64))
    const keys = await import("@/lib/user-keys")
    await keys.setUserKeys(U, { tmdb: "aaaaaaaa", mdblist: "bbbbbbbb" })
    const before = kv.m.get(`user:${U}:keys`)
    kv.fail.add(`user:${U}:keys`)
    await expect(keys.setUserKeys(U, { omdb: "cccccccc" })).rejects.toThrow("nothing was changed")
    expect(kv.m.get(`user:${U}:keys`)).toEqual(before)

    const record = { hash: "h", createdAt: "x" }
    kv.m.set(`user:${U}:auth`, record)
    kv.fail.add(`user:${U}:auth`)
    const users = await import("@/lib/user-auth")
    await expect(users.setUserPassword(U, "longpassword")).rejects.toThrow("nothing was changed")
    await expect(users.clearUserPassword(U)).rejects.toThrow("nothing was changed")
    expect(kv.m.get(`user:${U}:auth`)).toEqual(record)
  })

  it("instance keys: neither the record nor the generated key is replaced", async () => {
    useKv()
    vi.stubEnv("PROFILE_ENCRYPTION_KEY", "")
    let mod = await import("@/lib/instance-keys")
    await mod.setInstanceKeys({ tmdb: "aaaaaaaa" })
    const before = new Map(kv.m)
    for (const failing of before.keys()) {
      vi.resetModules()
      mod = await import("@/lib/instance-keys")
      kv.fail.add(failing)
      await expect(mod.setInstanceKeys({ omdb: "cccccccc" })).rejects.toBeInstanceOf(mod.InstanceKeysUnavailableError)
      kv.fail.clear()
      expect(new Map(kv.m)).toEqual(before)
    }
    expect(before.size).toBe(2)
  })
})

describe("mappings file", () => {
  const mapping = (tmdbId: number) => ({ tmdbId, mediaType: "movie", posterPath: "/a.jpg", title: "t" }) as never

  it("a corrupt file is moved aside before the next save", async () => {
    useFiles()
    await fsp.writeFile(path.join(dir, "mappings.json"), '{"movie:1":{"tmdbId":1}')
    const store = await import("@/lib/store")
    await store.upsert(mapping(3))
    const backup = (await fsp.readdir(dir)).find((f) => f.startsWith("mappings.json.corrupt-"))
    expect(await fsp.readFile(path.join(dir, backup!), "utf8")).toContain("movie:1")
    expect(await store.getAll()).toHaveLength(1)
  })

  it("an I/O error refuses the save", async () => {
    useFiles()
    await fsp.mkdir(path.join(dir, "mappings.json")) // readFile → EISDIR
    const store = await import("@/lib/store")
    await expect(store.upsert(mapping(3))).rejects.toThrow("nothing was changed")
  })
})

describe("setAsideCorruptFile", () => {
  it("never renames a file outside the data folder", async () => {
    useFiles()
    const outside = `${dir}-outside.json`
    await fsp.writeFile(outside, "{")
    const { setAsideCorruptFile } = await import("@/lib/storage-read-error")
    const target = path.join(dir, "..", path.basename(outside))
    await expect(setAsideCorruptFile(target, "posters", new SyntaxError("bad"))).rejects.toThrow("nothing was changed")
    expect(await fsp.readFile(outside, "utf8")).toBe("{")
    await fsp.rm(outside)
  })
})

describe("custom rating key", () => {
  it("goes to the operator endpoint also when it arrives through the defaults", async () => {
    useFiles()
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_ENDPOINT", "https://r.example/{imdbId}")
    vi.stubEnv("PICTORIUM_CUSTOM_RATING_API_KEY", "K")
    const { getServerDefaultsForUser } = await import("@/lib/server-defaults")
    const { resolveCustomRatingConfig } = await import("@/lib/custom-rating")
    expect(resolveCustomRatingConfig({}, await getServerDefaultsForUser(null)).apiKey).toBe("K")
    expect(resolveCustomRatingConfig({}, { customRatingEndpoint: "https://other.example/{imdbId}" }).apiKey).toBeUndefined()
  })
})

describe("SSRF literals", () => {
  it.each(["[64:ff9b::7f00:1]", "[2002:7f00:1::]", "[::7f00:1]", "[fec0::1]"])("rejects %s before connecting", async (host) => {
    const { safeFetchRemote } = await import("@/lib/safe-remote-fetch")
    await expect(safeFetchRemote(`http://${host}/`, { signal: AbortSignal.timeout(2000) }))
      .rejects.toMatchObject({ reason: "private-target" })
  })
})
