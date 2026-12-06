import { describe, expect, it } from "vitest"
import {
  applyLayoutGeometry,
  canonicalFallbackGeometry,
  parseFallbackGeometry,
  resolvePosterGeometryLayout,
  serializeFallbackGeometry,
  withFallbackGeometryEntry,
} from "@/lib/fallback-geometry"

describe("fallback geometry wire form", () => {
  it("round-trips a canonical map in fixed family order", () => {
    const raw = "q:100,5,-10;n:a,30,8;l:a,0,-10"
    const parsed = parseFallbackGeometry(raw)
    expect(parsed.network).toEqual({ scale: null, offsetX: 30, offsetY: 8 })
    expect(serializeFallbackGeometry(parsed)).toBe("q:100,5,-10;n:a,30,8;l:a,0,-10")
  })

  it("drops malformed, unknown and out-of-range entries (= inherit ranked)", () => {
    expect(parseFallbackGeometry("x:1,2,3;g:abc,1,2;q:100,99999,0;s:5,0,0;n:100,1")).toEqual({})
    expect(parseFallbackGeometry(null)).toEqual({})
    expect(serializeFallbackGeometry({})).toBeNull()
    expect(canonicalFallbackGeometry("garbage")).toBeNull()
  })

  it("quantizes numerics to the coarse render steps", () => {
    expect(canonicalFallbackGeometry("g:103,7,-8", { quantize: true })).toBe("g:100,5,-10")
  })

  it("removes an entry with null (family inherits ranked again)", () => {
    const m = withFallbackGeometryEntry({}, "genre", { scale: 100, offsetX: 1, offsetY: 2 })
    expect(serializeFallbackGeometry(withFallbackGeometryEntry(m, "genre", null))).toBeNull()
  })
})

describe("applyLayoutGeometry", () => {
  const base = { networkLogoScale: 100, networkLogoOffsetX: 0, networkLogoOffsetY: 0, genreBadgeOffsetX: 7 }
  const fbg = parseFallbackGeometry("n:80,30,8")

  it("ranked layout / no fbg returns the very same object (byte-identical render)", () => {
    expect(applyLayoutGeometry(base, fbg, "ranked")).toBe(base)
    expect(applyLayoutGeometry(base, null, "fallback")).toBe(base)
    expect(applyLayoutGeometry(base, {}, "fallback")).toBe(base)
  })

  it("fallback layout overrides the complete triple of the owned family only", () => {
    expect(applyLayoutGeometry(base, fbg, "fallback")).toEqual({
      networkLogoScale: 80,
      networkLogoOffsetX: 30,
      networkLogoOffsetY: 8,
      genreBadgeOffsetX: 7,
    })
  })

  it("an auto scale (null) wins over the ranked explicit scale", () => {
    const out = applyLayoutGeometry({ logoScale: 120, logoOffsetX: 0, logoOffsetY: 0 }, parseFallbackGeometry("l:a,0,-10"), "fallback")
    expect(out.logoScale).toBeUndefined()
    expect(out.logoOffsetY).toBe(-10)
  })
})

describe("resolvePosterGeometryLayout", () => {
  const std = { showComingSoon: false, isFresh: false, isCard: false }
  it("extra / no top badge is fallback, rank is ranked", () => {
    expect(resolvePosterGeometryLayout({ ...std, topBadgeType: "extra" })).toBe("fallback")
    expect(resolvePosterGeometryLayout({ ...std, topBadgeType: undefined })).toBe("fallback")
    expect(resolvePosterGeometryLayout({ ...std, topBadgeType: "rank" })).toBe("ranked")
  })
  it("ribbon (coming soon) replaces the rank slot", () => {
    expect(resolvePosterGeometryLayout({ ...std, topBadgeType: "rank", showComingSoon: true })).toBe("fallback")
  })
  it("fresh / card need a displayable rank", () => {
    expect(resolvePosterGeometryLayout({ ...std, topBadgeType: "rank", isFresh: true, freshRank: true })).toBe("ranked")
    expect(resolvePosterGeometryLayout({ ...std, topBadgeType: "rank", isFresh: true, freshRank: false })).toBe("fallback")
    expect(resolvePosterGeometryLayout({ ...std, topBadgeType: "rank", isCard: true, cardRankDisplayable: true })).toBe("ranked")
    expect(resolvePosterGeometryLayout({ ...std, topBadgeType: "rank", isCard: true })).toBe("fallback")
  })
})
