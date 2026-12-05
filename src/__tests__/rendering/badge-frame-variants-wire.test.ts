// @vitest-environment jsdom
/** Wire delle cornici per layout (Fresh `nfrf`/`qfrf`, Card `nfrc`/`qfrc`). */
import { describe, it, expect } from "vitest"
import {
  VARIANT_FRAME_PARAMS, VARIANT_FRAME_KEYS, DEFAULT_VARIANT_FRAME_KEYS,
  defaultFrameKeyFor, frameAppliesFor, frameLayoutOfPosterLayout, renderedFrameLayout,
  resolveVariantFrames, variantFrameEntriesForShape, frameMaxUpscale,
} from "@/lib/badge-frame"
import { POSTER_CACHE_ALLOWLIST, hardenPosterSearchParams } from "@/lib/poster-params-hardening"
import { normalizePosterCacheParams } from "@/lib/poster-runtime-cache"
import { posterQuerySchema } from "@/lib/validation"
import { configTokenSchema } from "@/lib/config-token"
import { buildStremioPosterUrl } from "@/lib/stremio-poster-url"
import { buildDefaultsPreviewUrl } from "@/lib/poster-url"

const BASE = { presets: true, preview: false, anonymous: true, publicInstance: true, hasMapping: false } as const
const TOKEN_BASE = {
  globalBadges: true,
  rankingBadges: true,
  badgeStyle: "shadow",
  rankingBadgeStyle: "default",
  blurEnabled: true,
  blurIntensity: 20,
  blurFade: 50,
  blurDarkness: 30,
  gradientHeight: 30,
  networkLogo: true,
  autoRotateClean: false,
} as const
const F = "10,20,300,100"

describe("per-layout frame registry", () => {
  it("generates consistent names", () => {
    expect(VARIANT_FRAME_PARAMS).toEqual(["nfrf", "qfrf", "nfrc", "qfrc"])
    expect(VARIANT_FRAME_KEYS).toEqual(["networkFrameFresh", "qualityFrameFresh", "networkFrameCard", "qualityFrameCard"])
    expect(DEFAULT_VARIANT_FRAME_KEYS).toEqual(["defaultNetworkFrameFresh", "defaultQualityFrameFresh", "defaultNetworkFrameCard", "defaultQualityFrameCard"])
  })
  it("maps layouts, keys and caps", () => {
    expect(frameLayoutOfPosterLayout("fresh")).toBe("fresh")
    for (const l of ["provider-glass", "nuvio", "stremio"]) expect(frameLayoutOfPosterLayout(l)).toBe("card")
    expect(frameLayoutOfPosterLayout("standard")).toBe("standard")
    expect(renderedFrameLayout(false, false)).toBe("standard")
    expect(renderedFrameLayout(true, false)).toBe("fresh")
    expect(renderedFrameLayout(false, true)).toBe("card")
    expect(defaultFrameKeyFor("network", "poster", "fresh")).toBe("defaultNetworkFrameFresh")
    expect(defaultFrameKeyFor("quality", "poster", "card")).toBe("defaultQualityFrameCard")
    expect(defaultFrameKeyFor("quality", "landscape", "standard")).toBe("defaultQualityFrameLandscape")
    expect(frameAppliesFor("network", "landscape", "fresh")).toBe(false)
    expect(frameAppliesFor("network", "poster", "card")).toBe(true)
    expect(frameMaxUpscale("network", "poster", "card")).toBe(3)
    expect(frameMaxUpscale("network", "poster", "fresh")).toBe(3)
    // `separate` esiste solo Standard: niente chiavi varianti.
    expect(defaultFrameKeyFor("separate", "poster", "standard")).toBe("defaultSeparateFrame")
    expect(defaultFrameKeyFor("separate", "landscape", "standard")).toBe("defaultSeparateFrameLandscape")
    expect(frameAppliesFor("separate", "poster", "fresh")).toBe(false)
    expect(frameAppliesFor("separate", "poster", "card")).toBe(false)
    expect(frameAppliesFor("separate", "poster", "standard")).toBe(true)
    expect(frameAppliesFor("separate", "landscape", "standard")).toBe(true)
  })
})

describe("hardening + cache key", () => {
  const key = (q: string, landscape?: boolean) => normalizePosterCacheParams(new URLSearchParams(q), { landscape }).toString()
  it("every variant param is in the query schema and cache allowlist", () => {
    for (const p of VARIANT_FRAME_PARAMS) {
      expect(Object.keys(posterQuerySchema.shape), p).toContain(p)
      expect(POSTER_CACHE_ALLOWLIST.has(p), p).toBe(true)
    }
  })
  it("canonicalizes, keeps 0, drops garbage, varies the key, drops in landscape", () => {
    expect(key("nfrf=010,20,300,100")).toBe(key(`nfrf=${F}`))
    expect(key("qfrc=")).toBe(key("qfrc=0"))
    expect(key("qfrc=0")).not.toBe(key(""))
    expect(key(`nfrc=${F}`)).not.toBe(key("nfrc=10,20,300,120"))
    expect(key(`nfrc=${F}`)).not.toBe(key(`nfrf=${F}`))
    expect(normalizePosterCacheParams(new URLSearchParams("nfrc=garbage")).has("nfrc")).toBe(false)
    expect(normalizePosterCacheParams(new URLSearchParams(`nfrf=${F}`), { landscape: true }).has("nfrf")).toBe(false)
    expect(hardenPosterSearchParams(new URLSearchParams("nfrf=010,20,300,100"), BASE).get("nfrf")).toBe(F)
  })
  it("config token accepts canonical / 0 and rejects garbage", () => {
    const r = configTokenSchema.safeParse({ ...TOKEN_BASE, networkFrameFresh: "010,20,300,100", qualityFrameCard: "0" })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.networkFrameFresh).toBe(F)
    expect(configTokenSchema.safeParse({ ...TOKEN_BASE, networkFrameCard: "bad" }).success).toBe(false)
  })
})

describe("chain: query > mapping > token > defaults", () => {
  it("first present level wins, 0 stops, landscape empty", () => {
    const q = new URLSearchParams("qfrf=0")
    const levels = [{ networkFrameFresh: F }, { networkFrameFresh: "20,20,100,100", qualityFrameFresh: "1,1,50,50" }]
    expect(resolveVariantFrames("fresh", false, q, levels)).toEqual({ network: { x: 10, y: 20, w: 300, h: 100 } })
    expect(resolveVariantFrames("card", false, q, levels)).toEqual({})
    expect(resolveVariantFrames("fresh", true, new URLSearchParams(`nfrf=${F}`), levels)).toEqual({})
  })
})

describe("emission (Stremio minimal, preview explicit 0)", () => {
  const base = { origin: "http://localhost:3000", type: "movie" as const, id: 42 }
  it("Stremio emits per-layout params from defaults; standard frame stays on nfr only", () => {
    const url = buildStremioPosterUrl({ ...base, defaults: { networkFrameFresh: F, qualityFrameCard: F, networkFrame: "1,1,50,50" } })
    expect(url.searchParams.get("nfrf")).toBe(F)
    expect(url.searchParams.get("qfrc")).toBe(F)
    expect(url.searchParams.get("nfr")).toBe("1,1,50,50")
    expect(url.searchParams.has("qfrf")).toBe(false)
    expect(url.searchParams.has("nfrc")).toBe(false)
  })
  it("Stremio emits nothing without variant frames", () => {
    const url = buildStremioPosterUrl({ ...base, defaults: {} })
    for (const p of VARIANT_FRAME_PARAMS) expect(url.searchParams.has(p)).toBe(false)
  })
  it("defaults preview emits 0 for none in portrait and nothing in landscape", () => {
    const p = new URL(buildDefaultsPreviewUrl({ previewShape: "portrait", defaultNetworkFrameCard: F }))
    expect(p.searchParams.get("nfrc")).toBe(F)
    expect(p.searchParams.get("nfrf")).toBe("0")
    expect(p.searchParams.get("qfrc")).toBe("0")
    const l = new URL(buildDefaultsPreviewUrl({ previewShape: "landscape", defaultNetworkFrameCard: F }))
    for (const k of VARIANT_FRAME_PARAMS) expect(l.searchParams.has(k)).toBe(false)
    expect(variantFrameEntriesForShape("landscape", { fresh: { network: F } }, {}, true)).toEqual([])
  })
})
