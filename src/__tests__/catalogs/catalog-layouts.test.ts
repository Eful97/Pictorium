import { describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { getCatalogLayout, sanitizeCatalogLayouts } from "@/lib/catalog-layout"
import { buildPosterRowContext, buildPosterRowUrls } from "@/lib/catalog-handler/poster-rows"
import type { Mapping } from "@/lib/types"

const saved = { tmdbId: 2, mediaType: "movie", title: "Saved", posterPath: "/a.jpg", posterShape: "poster", updatedAt: "2026-01-01T00:00:00.000Z" } as unknown as Mapping

vi.mock("@/lib/store", () => ({ getAll: vi.fn(async () => [saved]), getById: vi.fn(async () => null) }))

const rows = (defaults: Record<string, unknown>) => buildPosterRowContext({
  scopedUser: null,
  effectiveDefaults: defaults,
  userConfig: null,
  configParam: null,
  req: new NextRequest("http://localhost:3000/catalog/movie/pictorium-jw-movies.json"),
  posterLang: "it",
  userParam: null,
  catalogId: "pictorium-jw-movies",
  seasonalTheme: null,
})

const q = (url: string) => new URL(url).searchParams

describe("per-catalog layout", () => {
  it("sanitizes unknown layouts and pollution keys", () => {
    expect(sanitizeCatalogLayouts({ "posterium-jw-movies": "albo", x: "nope", constructor: "albo" }))
      .toEqual({ "pictorium-jw-movies": "albo" })
    expect(getCatalogLayout("toString", {})).toBeUndefined()
  })

  it("applies to unsaved titles only, with freshScope=all, never on the clean banner", async () => {
    const ctx = await rows({ posterLayout: "standard", catalogLayouts: { "pictorium-jw-movies": "albo" } })
    const unsaved = await buildPosterRowUrls(ctx, "movie", 1)
    expect(q(unsaved.poster).get("layout")).toBe("albo")
    expect(q(unsaved.poster).get("freshScope")).toBe("all")
    expect(q(unsaved.banner).get("layout")).toBe("standard")
    const kept = await buildPosterRowUrls(ctx, "movie", 2)
    expect(q(kept.poster).get("layout")).toBe("standard")
  })

  it("leaves URLs untouched without an override", async () => {
    const plain = await buildPosterRowUrls(await rows({}), "movie", 1)
    expect(q(plain.poster).has("layout")).toBe(false)
  })
})
