// @vitest-environment jsdom
/**
 * Cornici `nfr`/`qfr` (portrait): catena query > mapping > config > defaults,
 * `"0"` = none esplicito, round trip del valore persistito, parità
 * preview/Stremio su emissione esplicita, math pura di move/resize/clamp.
 */
import { describe, expect, it } from "vitest"
import {
  BADGE_FRAME_NONE,
  badgeFrameFieldSchema,
  canonicalBadgeFrameParam,
  clampBadgeFrame,
  frameToStoredValue,
  moveFrame,
  normalizeStoredFrame,
  resizeFrame,
  resolveBadgeFrameChain,
  type BadgeFrame,
} from "@/lib/badge-frame"
import { resolvePosterRenderConfig, type PosterRenderConfigInput } from "@/lib/poster-config"
import { buildStremioPosterSearchParams } from "@/lib/stremio-poster-params"
import { buildPreviewUrl } from "@/lib/poster-url"
import type { Mapping } from "@/lib/types"

const A = "100,200,300,400"
const B = "10,20,30,40"
const C = "500,500,100,100"

describe("resolveBadgeFrameChain (precedence)", () => {
  it("query wins over mapping, config and defaults", () => {
    expect(resolveBadgeFrameChain(A, B, C, C)).toEqual({ x: 100, y: 200, w: 300, h: 400 })
  })

  it("mapping wins over config and defaults when query is absent", () => {
    expect(resolveBadgeFrameChain(null, B, C, A)).toEqual({ x: 10, y: 20, w: 30, h: 40 })
  })

  it("config wins over defaults when query and mapping are absent", () => {
    expect(resolveBadgeFrameChain(undefined, null, C, A)).toEqual({ x: 500, y: 500, w: 100, h: 100 })
  })

  it("falls back to defaults when nothing above is set", () => {
    expect(resolveBadgeFrameChain(null, null, null, A)).toEqual({ x: 100, y: 200, w: 300, h: 400 })
  })

  it("returns null (none) when no level is set", () => {
    expect(resolveBadgeFrameChain(null, undefined, null, undefined)).toBeNull()
  })

  it('"0" at a higher level clears the lower levels (explicit none)', () => {
    expect(resolveBadgeFrameChain(BADGE_FRAME_NONE, B, C, A)).toBeNull()
    expect(resolveBadgeFrameChain(null, BADGE_FRAME_NONE, C, A)).toBeNull()
    expect(resolveBadgeFrameChain(null, null, BADGE_FRAME_NONE, A)).toBeNull()
  })

  it("empty string is an explicit none as well", () => {
    expect(resolveBadgeFrameChain("", B, C, A)).toBeNull()
  })

  it("garbage at a level is treated as absent and the chain continues", () => {
    expect(resolveBadgeFrameChain("not,a,frame", B, C, A)).toEqual({ x: 10, y: 20, w: 30, h: 40 })
    expect(resolveBadgeFrameChain("1,2,3", null, null, A)).toEqual({ x: 100, y: 200, w: 300, h: 400 })
  })
})

describe("persisted value round trip", () => {
  it("schema normalizes canonical form and rejects garbage", () => {
    expect(badgeFrameFieldSchema.parse("  10, 20 ,30,40 ")).toBe("10,20,30,40")
    expect(badgeFrameFieldSchema.parse("0")).toBe("0")
    expect(() => badgeFrameFieldSchema.parse("abc")).toThrow()
  })

  it("normalizeStoredFrame maps invalid input to null (inherit)", () => {
    expect(normalizeStoredFrame(42)).toBeNull()
    expect(normalizeStoredFrame("bogus")).toBeNull()
    expect(normalizeStoredFrame("0")).toBe("0")
    expect(normalizeStoredFrame(A)).toBe(A)
  })

  it("frameToStoredValue writes canonical or explicit none", () => {
    expect(frameToStoredValue({ x: 1, y: 2, w: 30, h: 40 })).toBe("1,2,30,40")
    expect(frameToStoredValue(null)).toBe(BADGE_FRAME_NONE)
    expect(canonicalBadgeFrameParam(frameToStoredValue(null))).toBe(BADGE_FRAME_NONE)
  })
})

describe("frame math (pure)", () => {
  const f: BadgeFrame = { x: 100, y: 100, w: 200, h: 200 }

  it("moveFrame keeps size and clamps to the canvas", () => {
    expect(moveFrame(f, 50, -20)).toEqual({ x: 150, y: 80, w: 200, h: 200 })
    expect(moveFrame(f, 2000, 0)).toEqual({ x: 800, y: 100, w: 200, h: 200 })
    expect(moveFrame(f, -500, -500)).toEqual({ x: 0, y: 0, w: 200, h: 200 })
  })

  it("resizeFrame se: opposite corner (nw) stays fixed", () => {
    expect(resizeFrame(f, "se", 50, 10)).toEqual({ x: 100, y: 100, w: 250, h: 210 })
  })

  it("resizeFrame nw: bottom-right corner stays fixed", () => {
    expect(resizeFrame(f, "nw", 30, 40)).toEqual({ x: 130, y: 140, w: 170, h: 160 })
  })

  it("resizeFrame clamps the minimum size (20) without moving the fixed edge", () => {
    const r = resizeFrame(f, "nw", 500, 500)
    expect(r.w).toBe(20)
    expect(r.h).toBe(20)
    expect(r.x + r.w).toBe(300)
    expect(r.y + r.h).toBe(300)
  })

  it("resizeFrame clamps to the canvas edge", () => {
    const r = resizeFrame(f, "se", 5000, 5000)
    expect(r.x + r.w).toBe(1000)
    expect(r.y + r.h).toBe(1000)
    const l = resizeFrame(f, "nw", -5000, -5000)
    expect(l.x).toBe(0)
    expect(l.y).toBe(0)
  })

  it("clampBadgeFrame bounds size then position", () => {
    expect(clampBadgeFrame({ x: 990, y: 990, w: 5000, h: 5 })).toEqual({ x: 0, y: 980, w: 1000, h: 20 })
  })
})

const mapping = (partial: Partial<Mapping> = {}): Mapping => ({
  tmdbId: 1, mediaType: "movie", title: "T", posterPath: "/p.jpg",
  logoPath: null, originalPosterPath: null, language: null, updatedAt: "2026-01-01",
  ...partial,
})

function renderInput(over: Partial<PosterRenderConfigInput>): PosterRenderConfigInput {
  return {
    searchParams: new URLSearchParams(),
    mapping: null,
    configOverride: null,
    sd: {},
    hasQuery: true,
    showBadges: true,
    rankingBadges: true,
    animeRank: null,
    rankingResult: null,
    finalRank: null,
    ...over,
  }
}

describe("resolvePosterRenderConfig frame chain", () => {
  it("query qfr overrides mapping, config and defaults", () => {
    const r = resolvePosterRenderConfig(renderInput({
      searchParams: new URLSearchParams(`qfr=${A}`),
      mapping: mapping({ qualityFrame: B }),
      configOverride: { qualityFrame: C } as never,
      sd: { qualityFrame: C },
    }))
    expect(r.frames.quality).toEqual({ x: 100, y: 200, w: 300, h: 400 })
  })

  it("mapping > config > defaults when no query", () => {
    const r = resolvePosterRenderConfig(renderInput({
      mapping: mapping({ qualityFrame: B }),
      configOverride: { qualityFrame: C } as never,
      sd: { qualityFrame: A },
    }))
    expect(r.frames.quality).toEqual({ x: 10, y: 20, w: 30, h: 40 })
  })

  it('query "0" clears a mapping frame', () => {
    const r = resolvePosterRenderConfig(renderInput({
      searchParams: new URLSearchParams("qfr=0"),
      mapping: mapping({ qualityFrame: B }),
    }))
    expect(r.frames.quality).toBeUndefined()
  })

  it('mapping "0" clears a defaults frame', () => {
    const r = resolvePosterRenderConfig(renderInput({
      mapping: mapping({ qualityFrame: BADGE_FRAME_NONE }),
      sd: { qualityFrame: A },
    }))
    expect(r.frames.quality).toBeUndefined()
  })

  it("landscape: the query wins; the portrait key is never read (only *FrameLandscape)", () => {
    const viaQuery = resolvePosterRenderConfig(renderInput({
      searchParams: new URLSearchParams(`qfr=${A}&shape=landscape`),
      sd: { qualityFrame: A },
    }))
    expect(viaQuery.frames.quality).toBeDefined()
    const portraitKeyOnly = resolvePosterRenderConfig(renderInput({
      searchParams: new URLSearchParams(`shape=landscape`),
      sd: { qualityFrame: A, networkFrame: A },
    }))
    expect(portraitKeyOnly.frames.quality).toBeUndefined()
    expect(portraitKeyOnly.frames.network).toBeUndefined()
    const landKey = resolvePosterRenderConfig(renderInput({
      searchParams: new URLSearchParams(`shape=landscape`),
      sd: { qualityFrameLandscape: A, networkFrameLandscape: A },
    }))
    expect(landKey.frames.quality).toBeDefined()
    expect(landKey.frames.network).toBeDefined()
    // Portrait ignores the landscape keys.
    const port = resolvePosterRenderConfig(renderInput({
      searchParams: new URLSearchParams(``),
      sd: { qualityFrameLandscape: A, networkFrameLandscape: A },
    }))
    expect(port.frames.quality).toBeUndefined()
    expect(port.frames.network).toBeUndefined()
  })
})

describe("preview / Stremio parity", () => {
  it("Stremio params emit qfr explicitly, including none", () => {
    expect(buildStremioPosterSearchParams({ frames: { quality: { x: 1, y: 2, w: 30, h: 40 } } } as never).get("qfr")).toBe("1,2,30,40")
    expect(buildStremioPosterSearchParams({ frames: { quality: null } } as never).get("qfr")).toBe(BADGE_FRAME_NONE)
  })

  it("Stremio params omit qfr only when undefined", () => {
    const absent = buildStremioPosterSearchParams({} as never)
    expect(absent.has("qfr")).toBe(false)
  })

  it("preview URL carries the same frame as Stremio for the same effective value", () => {
    const frame = { x: 1, y: 2, w: 30, h: 40 }
    const ps = { selected: { id: 7, media_type: "movie", title: "T", poster_path: "/p.jpg" }, previewPoster: { file_path: "/p.jpg", iso_639_1: "en", vote_average: 7, width: 500, height: 750 }, selectedLogo: null, selectedBackdrop: null, metaInfo: { genres: [] }, mdblistAnimeList: [], logoScale: 75, logoScaleIsAuto: true, logoOffsetX: 0, logoOffsetY: 0, backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0 }
    const bp = { globalBadges: true, rankingBadges: true, badgeStyle: "shadow", rankingBadgeStyle: "default", qualityFrame: frame }
    const url = new URL(buildPreviewUrl(ps as never, bp as never))
    expect(url.searchParams.get("qfr")).toBe("1,2,30,40")
    const stremio = buildStremioPosterSearchParams({ frames: { quality: frame } } as never)
    expect(stremio.get("qfr")).toBe(url.searchParams.get("qfr"))
  })
})
