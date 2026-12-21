import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { PATCH } from "@/app/api/mappings/[id]/route"
import { getById, remove, upsert } from "@/lib/store"
import { bumpCatalogEpoch } from "@/lib/catalog-epoch"
import { cacheInvalidate, cacheInvalidatePosterDataFor } from "@/lib/cache"
import { CUSTOM_PLOT_MAX, sanitizeCustomPlot } from "@/lib/custom-plot"
import type { Mapping } from "@/lib/types"

vi.mock("@/lib/store", () => ({ getById: vi.fn(), remove: vi.fn(), upsert: vi.fn() }))
vi.mock("@/lib/auth", () => ({
  checkAdminToken: vi.fn(() => true),
  requireAdminToken: vi.fn(() => null),
  isSameOrigin: vi.fn(() => true),
  adminAuthResponse: vi.fn(() => new Response("unauthorized", { status: 401 })),
  originMismatchResponse: vi.fn(() => new Response("forbidden", { status: 403 })),
}))
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn(async () => ({ ok: true, retAfter: 0 })),
  rateLimitKey: vi.fn(() => "test-key"),
  rateLimitResponse: vi.fn(() => new Response("rate limited", { status: 429 })),
  userRateLimitKey: vi.fn(() => "test-user-key"),
}))
vi.mock("@/lib/cache", () => ({
  cacheInvalidate: vi.fn(),
  cacheInvalidatePosterData: vi.fn(),
  cacheInvalidatePosterDataFor: vi.fn(),
  cacheInvalidatePosterDataForUser: vi.fn(),
}))
vi.mock("@/lib/catalog-epoch", () => ({ bumpCatalogEpoch: vi.fn() }))

const params = { params: Promise.resolve({ id: "movie:42" }) }

function patchRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost:3000/api/mappings/movie:42", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
}

function posterMapping(extra: Partial<Mapping> = {}): Mapping {
  return {
    tmdbId: 42,
    mediaType: "movie",
    title: "Film",
    posterPath: "/poster.jpg",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...extra,
  } as Mapping
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getById).mockResolvedValue(posterMapping())
  vi.mocked(remove).mockResolvedValue(undefined)
  vi.mocked(upsert).mockResolvedValue(undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("sanitizeCustomPlot", () => {
  it("normalizes newlines, strips control chars and trims", () => {
    expect(sanitizeCustomPlot("  Riga uno\r\n\u0007Riga due\n\n\n\nFine  ")).toBe("Riga uno\nRiga due\n\nFine")
  })

  it("empty text means no override, non-strings are rejected", () => {
    expect(sanitizeCustomPlot("   ")).toBeNull()
    expect(sanitizeCustomPlot(null)).toBeNull()
    expect(sanitizeCustomPlot(undefined)).toBeUndefined()
    expect(sanitizeCustomPlot(42)).toBeUndefined()
  })

  it("caps the length", () => {
    expect(sanitizeCustomPlot("a".repeat(CUSTOM_PLOT_MAX + 50))).toHaveLength(CUSTOM_PLOT_MAX)
  })
})

describe("PATCH /api/mappings/[id] customPlot", () => {
  it("stores the plot, keeps updatedAt and the poster, and refreshes meta only", async () => {
    const res = await PATCH(patchRequest({ customPlot: "  La mia trama  " }), params)
    expect(res.status).toBe(200)
    const [saved, , options] = vi.mocked(upsert).mock.calls[0]
    expect(options).toEqual({ keepUpdatedAt: true })
    expect(saved).toEqual(posterMapping({ customPlot: "La mia trama" }))
    expect(bumpCatalogEpoch).toHaveBeenCalled()
    expect(cacheInvalidate).toHaveBeenCalledWith("stremio")
    expect(cacheInvalidatePosterDataFor).not.toHaveBeenCalled()
  })

  it("null clears the plot and keeps a poster mapping", async () => {
    vi.mocked(getById).mockResolvedValue(posterMapping({ customPlot: "vecchia" }))
    const res = await PATCH(patchRequest({ customPlot: null }), params)
    expect(res.status).toBe(200)
    const saved = vi.mocked(upsert).mock.calls[0][0] as Mapping
    expect(saved.customPlot).toBeUndefined()
    expect(remove).not.toHaveBeenCalled()
  })

  it("clearing the plot of a settings-only record removes it", async () => {
    vi.mocked(getById).mockResolvedValue(posterMapping({ posterPath: "", customPlot: "solo trama" }))
    const res = await PATCH(patchRequest({ customPlot: "   " }), params)
    expect(res.status).toBe(200)
    expect(remove).toHaveBeenCalledTimes(1)
    expect(upsert).not.toHaveBeenCalled()
  })

  it("a plot keeps a settings-only record alive", async () => {
    vi.mocked(getById).mockResolvedValue(posterMapping({ posterPath: "" }))
    await PATCH(patchRequest({ customPlot: "solo trama" }), params)
    expect(remove).not.toHaveBeenCalled()
    expect((vi.mocked(upsert).mock.calls[0][0] as Mapping).customPlot).toBe("solo trama")
  })

  it("rejects non-string and oversized plots, and unknown keys", async () => {
    expect((await PATCH(patchRequest({ customPlot: 5 }), params)).status).toBe(400)
    expect((await PATCH(patchRequest({ customPlot: "a".repeat(CUSTOM_PLOT_MAX * 5 + 1) }), params)).status).toBe(400)
    expect((await PATCH(patchRequest({ customPlot: "ok", posterPath: "/x.jpg" }), params)).status).toBe(400)
    expect(upsert).not.toHaveBeenCalled()
  })

  it("404 when there is no mapping (client falls back to POST)", async () => {
    vi.mocked(getById).mockResolvedValue(null)
    expect((await PATCH(patchRequest({ customPlot: "x" }), params)).status).toBe(404)
  })
})
