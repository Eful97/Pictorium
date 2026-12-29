import type { NextRequest } from "next/server"
import fsp from "node:fs/promises"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GET, PUT } from "@/app/api/defaults/route"
import { cacheClear, cacheGet, cacheSet } from "@/lib/cache"
import { bumpCatalogEpoch } from "@/lib/catalog-epoch"
import { DATA_DIR } from "@/lib/data-dir"
import { setServerDefaults } from "@/lib/server-defaults"
import { defaultsToPayload, type DefaultsState } from "@/lib/useDefaults"
import { resolvePosterRenderConfig } from "@/lib/poster-config"

// I PUT di questo file scrivono i defaults via file; isoliamo lo store in una
// dir temporanea (test-results/, gitignored) così i config di test non toccano
// il reale data/defaults.json dell'istanza.
vi.mock("@/lib/data-dir", () => ({
  DATA_DIR: `${process.cwd()}/test-results/data-defaults-test`,
}))

// Route admin fail-closed: i test presentano un ADMIN_TOKEN reale (nessun
// bypass implicito). Il token viaggia nell'header di ogni richiesta.
const TEST_ADMIN_TOKEN = "defaults-test-admin-token"

// Rate-limit isolation. Without a trusted proxy every anonymous request shares
// ONE `local` bucket (security fix, kept as-is): ~30 requests across the file
// overrun the 30-token `defaults` burst and the tail fails with 429. Each test
// therefore runs behind a trusted proxy with its own client IP, so its bucket
// starts full and never accumulates across tests.
let testClientIp = ""
let testClientIpSeq = 0
beforeEach(() => {
  process.env.PICTORIUM_TRUST_PROXY = "1"
  testClientIpSeq += 1
  testClientIp = `10.31.${Math.floor(testClientIpSeq / 250)}.${testClientIpSeq % 250}`
})

afterEach(() => {
  delete process.env.PICTORIUM_TRUST_PROXY
})

afterEach(() => {
  vi.restoreAllMocks()
  cacheClear()
  delete process.env.ADMIN_TOKEN
})

function mockPutRequest(body: unknown, headers?: Record<string, string>): Request {
  return new Request("http://localhost:3000/api/defaults", {
    method: "PUT",
    headers: { "content-type": "application/json", "x-admin-token": TEST_ADMIN_TOKEN, "x-real-ip": testClientIp, ...headers },
    body: JSON.stringify(body),
  })
}

describe("PUT /api/defaults", () => {
  beforeEach(() => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
  })

  it("returns 400 for invalid JSON", async () => {
    const req = new Request("http://localhost:3000/api/defaults", {
      method: "PUT",
      headers: { "content-type": "application/json", "x-admin-token": TEST_ADMIN_TOKEN, "x-real-ip": testClientIp },
      body: "not json",
    })
    const res = await PUT(req as unknown as NextRequest)
    expect(res.status).toBe(400)
  })

  it("returns 400 for invalid body fields", async () => {
    const req = mockPutRequest({ badgeStyle: 123, blurEnabled: "yes" })
    const res = await PUT(req as unknown as NextRequest)
    expect(res.status).toBe(400)
  })

  it("returns 401 when the configured ADMIN_TOKEN does not match the header", async () => {
    process.env.ADMIN_TOKEN = "secret-token"
    const req = mockPutRequest({ badgeStyle: "bar" })
    const res = await PUT(req as unknown as NextRequest)
    expect(res.status).toBe(401)
  })

  it("accepts valid body with the configured admin token", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    const req = mockPutRequest({ badgeStyle: "bar", rankingBadges: true })
    const res = await PUT(req as unknown as NextRequest)
    expect(res.status).toBe(200)
  })

  it.each([[true, false], [false, true], [true, true], [false, false]])("stores original artwork independently (portrait %s, landscape %s)", async (disableCleanPosters, disableCleanBackdrops) => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    const putRes = await PUT(mockPutRequest({ disableCleanPosters, disableCleanBackdrops }) as unknown as NextRequest)
    expect(putRes.status).toBe(200)
    const getRes = await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)
    const data = await getRes.json()
    expect(data.disableCleanPosters).toBe(disableCleanPosters)
    expect(data.disableCleanBackdrops).toBe(disableCleanBackdrops)
  })

  it("persists the global automations (portraitBackdropFallback, autoWordmark) through PUT and GET", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    const putRes = await PUT(mockPutRequest({ portraitBackdropFallback: false, autoWordmark: false }) as unknown as NextRequest)
    expect(putRes.status).toBe(200)
    const getRes = await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)
    const data = await getRes.json()
    expect(data.portraitBackdropFallback).toBe(false)
    expect(data.autoWordmark).toBe(false)
  })

  it("persists the title language through PUT and GET, and auto clears it", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    expect(defaultsToPayload({ defaultTitleLang: "en" } as DefaultsState).titleLang).toBe("en")
    for (const titleLang of ["en", "auto"]) {
      expect((await PUT(mockPutRequest({ titleLang }) as unknown as NextRequest)).status).toBe(200)
      const body = await (await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)).json()
      expect(body.titleLang).toBe(titleLang)
    }
  })

  it("persists the global rotation scope default through PUT and GET", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    const putRes = await PUT(mockPutRequest({ defaultRotationIncludeNonClean: true }) as unknown as NextRequest)
    expect(putRes.status).toBe(200)
    const getRes = await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)
    const data = await getRes.json()
    expect(data.defaultRotationIncludeNonClean).toBe(true)
  })

  it("persists the anime filler banner toggle through PUT and GET", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    // Serializer contract: the toggle always travels as `thumbnailFillerBadge`
    // (PUT merges, so going back OFF must explicitly clear a stored true).
    expect(defaultsToPayload({ defaultThumbnailFillerBadge: true } as DefaultsState).thumbnailFillerBadge).toBe(true)

    const on = await PUT(mockPutRequest({ thumbnailFillerBadge: true }) as unknown as NextRequest)
    expect(on.status).toBe(200)
    const onBody = await (await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)).json()
    expect(onBody.thumbnailFillerBadge).toBe(true)

    const off = await PUT(mockPutRequest({ thumbnailFillerBadge: false }) as unknown as NextRequest)
    expect(off.status).toBe(200)
    const offBody = await (await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)).json()
    expect(offBody.thumbnailFillerBadge).toBe(false)
  })

  it("persists the thumbnail layout through PUT and GET, unknown ids are rejected", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    expect(defaultsToPayload({ defaultThumbnailLayout: "filo" } as DefaultsState).thumbnailLayout).toBe("filo")
    for (const thumbnailLayout of ["angolo", "standard"]) {
      expect((await PUT(mockPutRequest({ thumbnailLayout }) as unknown as NextRequest)).status).toBe(200)
      const body = await (await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)).json()
      expect(body.thumbnailLayout).toBe(thumbnailLayout)
    }
    expect((await PUT(mockPutRequest({ thumbnailLayout: "nope" }) as unknown as NextRequest)).status).toBe(400)
  })

  it("persists the filler banner layout through PUT and GET", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    expect(defaultsToPayload({ defaultThumbnailFillerStyle: "strip" } as DefaultsState).thumbnailFillerStyle).toBe("strip")

    const strip = await PUT(mockPutRequest({ thumbnailFillerStyle: "strip" }) as unknown as NextRequest)
    expect(strip.status).toBe(200)
    const stripBody = await (await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)).json()
    expect(stripBody.thumbnailFillerStyle).toBe("strip")

    const corner = await PUT(mockPutRequest({ thumbnailFillerStyle: "corner" }) as unknown as NextRequest)
    expect(corner.status).toBe(200)
    const cornerBody = await (await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)).json()
    expect(cornerBody.thumbnailFillerStyle).toBe("corner")
  })

  it("preserves custom catalog datasetId through PUT and GET", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    const catalogs = [
      { id: "cat1", name: "My CSV", type: "mixed", url: "imdb-csv:ds_abc123", datasetId: "ds_abc123", enabled: true },
    ]
    const putRes = await PUT(mockPutRequest({ customCatalogs: catalogs }) as unknown as NextRequest)
    expect(putRes.status).toBe(200)
    const getRes = await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp, "x-admin-token": TEST_ADMIN_TOKEN } }) as unknown as NextRequest)
    const data = await getRes.json()
    expect(data.customCatalogs?.[0]).toMatchObject({ datasetId: "ds_abc123" })
  })

  it("invalidates poster and catalog cache after saving defaults", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    cacheSet("poster:movie:1", "poster", ["poster"])
    cacheSet("catalog:movie:top", "catalog", ["catalog"])
    cacheSet("tmdb:search:avatar", "search", ["tmdb"])

    const req = mockPutRequest({ badgeStyle: "bar" })
    const res = await PUT(req as unknown as NextRequest)

    expect(res.status).toBe(200)
    expect(cacheGet("poster:movie:1")).toBeNull()
    expect(cacheGet("catalog:movie:top")).toBeNull()
    expect(cacheGet("tmdb:search:avatar")).toBe("search")
  })

  it("merge: un payload parziale preserva i default già salvati", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    await PUT(mockPutRequest({ badgeStyle: "bar", gradientHeight: 40 }) as unknown as NextRequest)

    const res = await PUT(mockPutRequest({ gradientHeight: 55 }) as unknown as NextRequest)
    expect(res.status).toBe(200)

    const resGet = await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)
    const body = (await resGet.json()) as Record<string, unknown>
    expect(body.badgeStyle).toBe("bar")
    expect(body.gradientHeight).toBe(55)
  })

  it("a serialized rejoin clears persisted item offsets while preserving the moved group", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    // This test needs 3 extra requests: every test now runs on its own
    // trusted client IP (see the file-level beforeEach), so the `defaults`
    // burst is never shared across tests. The dedicated user-agent below is
    // historical and harmless.
    const ua = { "user-agent": "rejoin-serializer-test/1.0" }
    const old = "quality:tier=80,0,120;quality:format:hdr=100,0,200"
    expect((await PUT(mockPutRequest({ badgeItemTransforms: old }, ua) as unknown as NextRequest)).status).toBe(200)
    const payload = defaultsToPayload({
      defaultBadgeItemTransforms: null,
      defaultQualityBadgeScale: 80,
      defaultQualityBadgeOffsetX: 21,
      defaultQualityBadgeOffsetY: -13,
    } as DefaultsState)
    expect((await PUT(mockPutRequest(payload, ua) as unknown as NextRequest)).status).toBe(200)
    const body = await (await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp, ...ua } }) as unknown as NextRequest)).json()
    expect(body.badgeItemTransforms).toBeNull()
    const config = resolvePosterRenderConfig({
      searchParams: new URLSearchParams(), mapping: null, configOverride: null,
      sd: body, hasQuery: false, showBadges: true, rankingBadges: true,
      animeRank: null, rankingResult: null, finalRank: null,
    })
    expect(config.badgeItemTransforms).toEqual({})
    expect(config.qualityBadgeScale).toBe(80)
    expect(config.qualityBadgeOffsetX).toBe(21)
    expect(config.qualityBadgeOffsetY).toBe(-13)
  })

  it("GET reloads global defaults saved by another instance", async () => {
    await setServerDefaults({ blurIntensity: 20 })
    await fsp.writeFile(path.join(DATA_DIR, "defaults.json"), JSON.stringify({ blurIntensity: 77 }))
    await bumpCatalogEpoch()

    const res = await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)
    expect((await res.json()).blurIntensity).toBe(77)
  })

  it("partial PUT preserves global defaults saved by another instance", async () => {
    await setServerDefaults({ blurIntensity: 20 })
    await fsp.writeFile(path.join(DATA_DIR, "defaults.json"), JSON.stringify({ blurIntensity: 77, badgeStyle: "pill" }))
    await bumpCatalogEpoch()

    const res = await PUT(mockPutRequest({ gradientHeight: 55 }) as unknown as NextRequest)
    expect(res.status).toBe(200)
    const stored = JSON.parse(await fsp.readFile(path.join(DATA_DIR, "defaults.json"), "utf-8"))
    expect(stored).toMatchObject({ blurIntensity: 77, badgeStyle: "pill", gradientHeight: 55 })
  })

  it("persists gradient tuning including tintStrength", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    const res = await PUT(mockPutRequest({ gradientHeight: 40, tintStrength: 60 }) as unknown as NextRequest)
    expect(res.status).toBe(200)

    const resGet = await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)
    const body = (await resGet.json()) as Record<string, unknown>
    expect(body.gradientHeight).toBe(40)
    expect(body.tintStrength).toBe(60)
  })

  it("rejects invalid tintStrength instead of silently stripping it", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    // Senza il campo nello schema, zod stripperebbe la chiave e il PUT
    // risponderebbe 200 scartando il valore (bug tinta non salvata).
    const res = await PUT(mockPutRequest({ tintStrength: "hot" }) as unknown as NextRequest)
    expect(res.status).toBe(400)
  })

  it("accepts a valid custom rating endpoint and rejects unsafe ones", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    const ok = await PUT(mockPutRequest({ customRatingEndpoint: "https://example.com/ratings/{imdbId}" }) as unknown as NextRequest)
    expect(ok.status).toBe(200)
    for (const bad of [
      "https://example.com/ratings/no-placeholder",
      "file:///ratings/{imdbId}",
      "https://user:pass@example.com/{imdbId}",
      "not a url {imdbId}",
    ]) {
      const res = await PUT(mockPutRequest({ customRatingEndpoint: bad }) as unknown as NextRequest)
      expect(res.status).toBe(400)
    }
  })

  it("accepts and returns the landscape blur profile, rejects mistyped keys", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    const res = await PUT(
      mockPutRequest({ landscape: { blurFade: 70, gradientHeight: 20, blurEnabled: true, tintStrength: 80, topShade: 10 } }) as unknown as NextRequest,
    )
    expect(res.status).toBe(200)

    const resGet = await GET(new Request("http://localhost:3000/api/defaults", { headers: { "x-real-ip": testClientIp } }) as unknown as NextRequest)
    const body = (await resGet.json()) as Record<string, { blurFade?: number; gradientHeight?: number; tintStrength?: number; topShade?: number }>
    expect(body.landscape).toMatchObject({ blurFade: 70, gradientHeight: 20, tintStrength: 80, topShade: 10 })

    const bad = await PUT(mockPutRequest({ landscape: { blurFade: "much" } }) as unknown as NextRequest)
    expect(bad.status).toBe(400)
  })

  it("persists valid flat and landscape fresh posterLayout through PUT", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    // Single PUT (the shared "defaults" rate-limit bucket caps the whole
    // file at 30 requests): one body covers both the flat key and the
    // landscape profile. Persistence is verified on the stored file, like
    // the "partial PUT preserves global defaults" test below — no extra
    // GET request spent.
    const res = await PUT(
      mockPutRequest({ posterLayout: "fresh", landscape: { posterLayout: "fresh" } }) as unknown as NextRequest,
    )
    expect(res.status).toBe(200)

    const stored = JSON.parse(await fsp.readFile(path.join(DATA_DIR, "defaults.json"), "utf-8"))
    expect(stored).toMatchObject({ posterLayout: "fresh", landscape: { posterLayout: "fresh" } })
  })

  it("rejects an invalid posterLayout instead of silently stripping it", async () => {
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
    // Without the enum in the schema, zod would strip the keys and the PUT
    // would answer 200 while dropping the values. Single body covers both
    // the flat key and the landscape profile (either stripped key alone
    // would still yield 200 under the stripping bug).
    const res = await PUT(
      mockPutRequest({ posterLayout: "bogus", landscape: { posterLayout: "bogus" } }) as unknown as NextRequest,
    )
    expect(res.status).toBe(400)
  })
})

describe("GET /api/defaults hasInstanceKeys", () => {
  const KEY_ENVS = ["PICTORIUM_TMDB_KEY", "POSTERIUM_TMDB_KEY", "TMDB_KEY", "TMDB_API_KEY"] as const
  let saved: Record<string, string | undefined>

  function mockGetRequest(headers?: Record<string, string>): Request {
    return new Request("http://localhost:3000/api/defaults", {
      headers: { "x-real-ip": testClientIp, ...headers },
    })
  }

  beforeEach(() => {
    saved = {}
    for (const k of KEY_ENVS) {
      saved[k] = process.env[k]
      delete process.env[k]
    }
    process.env.ADMIN_TOKEN = TEST_ADMIN_TOKEN
  })

  afterEach(() => {
    for (const k of KEY_ENVS) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
    delete process.env.ADMIN_TOKEN
  })

  it("exposes only booleans publicly, never key values (no leak)", async () => {
    process.env.PICTORIUM_TMDB_KEY = "secret-instance-key"
    const res = await GET(mockGetRequest() as unknown as NextRequest)
    expect(res.status).toBe(200)
    const body = (await res.json()) as Record<string, unknown>
    expect(body.hasInstanceKeys).toMatchObject({ tmdbKey: true, mdblistKey: false, tvdbKey: false })
    expect(body).not.toHaveProperty("serverKeys")
    expect(JSON.stringify(body)).not.toContain("secret-instance-key")
  })

  it("reports false when no instance key is configured", async () => {
    const res = await GET(mockGetRequest() as unknown as NextRequest)
    const body = (await res.json()) as Record<string, unknown>
    expect(body.hasInstanceKeys).toMatchObject({ tmdbKey: false, mdblistKey: false, tvdbKey: false })
    expect(body).not.toHaveProperty("serverKeys")
  })

  it("still exposes values to an authenticated admin", async () => {
    process.env.PICTORIUM_TMDB_KEY = "secret-instance-key"
    process.env.ADMIN_TOKEN = "secret-token"
    const res = await GET(
      mockGetRequest({ "x-admin-token": "secret-token" }) as unknown as NextRequest,
    )
    const body = (await res.json()) as Record<string, unknown>
    expect(body.hasInstanceKeys).toMatchObject({ tmdbKey: true })
    expect(body).toHaveProperty("serverKeys")
    expect((body.serverKeys as Record<string, unknown>).tmdbKey).toBe("secret-instance-key")
  })
})
