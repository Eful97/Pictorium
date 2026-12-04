// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { buildStremioPosterUrl } from "@/lib/stremio-poster-url"
import { resolvePreviewFrameParam, serializeBadgeFrame, BADGE_FRAME_NONE, BADGE_FRAME_FAMILIES, frameShapeApplies, BADGE_FRAME_REGISTRY } from "@/lib/badge-frame"
import { buildDefaultsPreviewUrl, buildPreviewUrl } from "@/lib/poster-url"
import type { Mapping } from "@/lib/types"

// Parità preview <-> Stremio per qfr: la preview per-titolo (context.tsx)
// usa la STESSA resolvePortraitFrameParam dello Stremio; qui si verifica il
// valore risultante nel parametro emesso.
const GLOBAL = "100,200,300,400"
const TITLE = "10,20,30,40"
const base = { origin: "http://localhost:3000", type: "movie" as const, id: 42 }

/** Valore che la preview scrive per una cornice (undefined = non emesso). */
function previewParam(draft: string | null, globalFrame: string | null): string | undefined {
  const v = resolvePreviewFrameParam("quality", "poster", draft, globalFrame)
  if (v === undefined) return undefined
  return v === null ? BADGE_FRAME_NONE : serializeBadgeFrame(v)
}

function stremioParam(mapping: Partial<Mapping> | null, globalFrame: string | null): string | null {
  const url = buildStremioPosterUrl({
    ...base,
    defaults: { qualityFrame: globalFrame },
    mapping: mapping ? ({ updatedAt: "2026-07-16T10:15:30.000Z", ...mapping } as unknown as Mapping) : null,
  })
  return url.searchParams.get("qfr")
}

describe("badge frame parity: preview vs Stremio (qfr)", () => {
  it("global frame set, title inherits: both emit the global frame", () => {
    expect(stremioParam(null, GLOBAL)).toBe(GLOBAL)
    expect(previewParam(null, GLOBAL)).toBe(GLOBAL)
  })
  it("title overrides the global frame: both emit the title frame", () => {
    expect(stremioParam({ qualityFrame: TITLE }, GLOBAL)).toBe(TITLE)
    expect(previewParam(TITLE, GLOBAL)).toBe(TITLE)
  })
  it("none on the title (\"0\") beats the global frame: both emit 0", () => {
    expect(stremioParam({ qualityFrame: BADGE_FRAME_NONE }, GLOBAL)).toBe(BADGE_FRAME_NONE)
    expect(previewParam(BADGE_FRAME_NONE, GLOBAL)).toBe(BADGE_FRAME_NONE)
  })
  it("no frame anywhere: Stremio stays minimal, the preview is explicit 0 (saved frame must not resurface)", () => {
    expect(stremioParam(null, null)).toBeNull()
    expect(previewParam(null, null)).toBe(BADGE_FRAME_NONE)
  })
})

describe("badge frame preview: cleared frame is explicit 0", () => {
  const shapes = ["poster", "landscape"] as const
  it("per-title resolution: draft 0 / null / garbage with no global -> null (0), for every family with a spec", () => {
    for (const shape of shapes) {
      for (const f of BADGE_FRAME_FAMILIES) {
        for (const draft of [BADGE_FRAME_NONE, null, undefined, "garbage"]) {
          const v = resolvePreviewFrameParam(f, shape, draft, null)
          expect(v, `${f}/${shape}/${String(draft)}`).toBe(frameShapeApplies(f, shape) ? null : undefined)
        }
      }
    }
  })
  it("a real draft or global still wins over the explicit 0", () => {
    expect(resolvePreviewFrameParam("quality", "poster", TITLE, null)).toMatchObject({ x: 10, y: 20, w: 30, h: 40 })
    expect(resolvePreviewFrameParam("quality", "poster", null, GLOBAL)).toMatchObject({ x: 100, y: 200, w: 300, h: 400 })
    // Landscape: stessa regola (il chiamante passa il default landscape).
    expect(resolvePreviewFrameParam("quality", "landscape", null, GLOBAL)).toMatchObject({ x: 100, y: 200, w: 300, h: 400 })
    expect(resolvePreviewFrameParam("network", "landscape", TITLE, GLOBAL)).toMatchObject({ x: 10, y: 20, w: 30, h: 40 })
  })
  it("buildPreviewUrl emits qfr=0 when the resolved value is null, in both shapes", () => {
    for (const shape of shapes) {
      const bp = { qualityFrame: resolvePreviewFrameParam("quality", shape, null, null) }
      const url = new URL(buildPreviewUrl({ selected: { id: 1, media_type: "movie", title: "t", poster_path: "/p.jpg" }, previewPoster: { file_path: "/p.jpg", iso_639_1: "it", vote_average: 1, width: 500, height: 750 }, selectedLogo: null, selectedBackdrop: null, logoScale: 75, logoOffsetX: 0, logoOffsetY: 0, backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0, metaInfo: { genres: [], voteAverage: 0 }, trendRank: null, mdblistAnimeList: [], topEdgeColor: null, lang: "it", tmdbKey: "k" } as never, { globalBadges: true, rankingBadges: true, badgeStyle: "shadow", rankingBadgeStyle: "default", customBadge: null, gradientHeight: 30, blurIntensity: 5, blurFade: 60, blurDarkness: 40, blurEnabled: true, topBadgeScale: 100, topBadgeOffsetX: 0, topBadgeOffsetY: 0, genreBadgeScale: 100, qualityBadgeScale: 100, networkLogoScale: 100, genreBadgeOffsetX: 0, genreBadgeOffsetY: 0, qualityBadgeOffsetX: 0, qualityBadgeOffsetY: 0, networkLogoOffsetX: 0, networkLogoOffsetY: 0, ...bp } as never))
      expect(url.searchParams.get("qfr"), shape).toBe("0")
    }
  })
  it("buildPreviewUrl emits sfr for the separate ratings family (live edit must retrigger the poster)", () => {
    const preview = {
      selected: { id: 1, media_type: "movie", title: "t", poster_path: "/p.jpg" },
      previewPoster: { file_path: "/p.jpg", iso_639_1: "it", vote_average: 1, width: 500, height: 750 },
      selectedLogo: null, selectedBackdrop: null, logoScale: 75, logoOffsetX: 0, logoOffsetY: 0,
      backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0,
      metaInfo: { genres: [], voteAverage: 0 }, trendRank: null, mdblistAnimeList: [],
      topEdgeColor: null, lang: "it", tmdbKey: "k",
    }
    const token = { globalBadges: true, rankingBadges: true, badgeStyle: "shadow", rankingBadgeStyle: "default", customBadge: null, gradientHeight: 30, blurIntensity: 5, blurFade: 60, blurDarkness: 40, blurEnabled: true, topBadgeScale: 100, topBadgeOffsetX: 0, topBadgeOffsetY: 0, genreBadgeScale: 100, qualityBadgeScale: 100, networkLogoScale: 100, genreBadgeOffsetX: 0, genreBadgeOffsetY: 0, qualityBadgeOffsetX: 0, qualityBadgeOffsetY: 0, networkLogoOffsetX: 0, networkLogoOffsetY: 0 }
    for (const shape of shapes) {
      const withFrame = new URL(buildPreviewUrl(preview as never, { ...token, separateFrame: resolvePreviewFrameParam("separate", shape, GLOBAL, null) } as never))
      expect(withFrame.searchParams.get("sfr"), shape).toBe(GLOBAL)
      const none = new URL(buildPreviewUrl(preview as never, { ...token, separateFrame: resolvePreviewFrameParam("separate", shape, null, null) } as never))
      expect(none.searchParams.get("sfr"), shape).toBe("0")
    }
  })
  it("buildDefaultsPreviewUrl with no default frame emits 0 for every family with a spec in the shape", () => {
    for (const shape of shapes) {
      const url = new URL(buildDefaultsPreviewUrl({ previewShape: shape === "poster" ? "portrait" : "landscape" }))
      for (const f of BADGE_FRAME_FAMILIES) {
        const p = BADGE_FRAME_REGISTRY[f].param
        expect(url.searchParams.get(p), `${p}/${shape}`).toBe(frameShapeApplies(f, shape) ? "0" : null)
      }
    }
  })
  it("buildDefaultsPreviewUrl keeps a configured default frame per shape (landscape reads only the landscape keys)", () => {
    const p = new URL(buildDefaultsPreviewUrl({ previewShape: "portrait", defaultQualityFrame: GLOBAL, defaultNetworkFrame: GLOBAL, defaultQualityFrameLandscape: TITLE }))
    expect(p.searchParams.get("qfr")).toBe(GLOBAL)
    expect(p.searchParams.get("nfr")).toBe(GLOBAL)
    const l = new URL(buildDefaultsPreviewUrl({ previewShape: "landscape", defaultQualityFrame: GLOBAL, defaultNetworkFrame: GLOBAL }))
    expect(l.searchParams.get("qfr")).toBe("0")
    expect(l.searchParams.get("nfr")).toBe("0")
    const l2 = new URL(buildDefaultsPreviewUrl({ previewShape: "landscape", defaultQualityFrameLandscape: GLOBAL, defaultNetworkFrameLandscape: GLOBAL }))
    expect(l2.searchParams.get("qfr")).toBe(GLOBAL)
    expect(l2.searchParams.get("nfr")).toBe(GLOBAL)
  })
})
