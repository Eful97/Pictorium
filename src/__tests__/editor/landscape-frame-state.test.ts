// @vitest-environment jsdom
/**
 * Cornici nfr/qfr per shape: bozza per-title e save.
 *
 * - landscape: scrive `<family>FrameLandscape` (solo network/quality) via titleFrameToSave e
 *   lascia il flat portrait verbatim;
 * - portrait: il contrario (la chiave landscape resta quella salvata);
 * - defaults: payload / idratazione per shape separati.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { usePosterSave } from "@/lib/usePosterSave"
import { defaultsToPayload, FACTORY_DEFAULTS } from "@/lib/useDefaults"
import { buildDefaultsPreviewUrl } from "@/lib/poster-url"
import type { Mapping } from "@/lib/types"

const noop = () => {}

function saveDeps(overrides: Record<string, unknown> = {}) {
  return {
    selected: { id: 1, media_type: "movie", title: "T", poster_path: "/p.jpg" },
    previewPoster: { file_path: "/p.jpg", iso_639_1: null, voteAverage: 0, width: 500, height: 750 },
    selectedLogo: null,
    setSelectedLogo: noop,
    setPreviewPoster: noop,
    setPreviewId: noop,
    posters: [],
    metaInfo: { genres: [{ id: 1, name: "Dramma" }], voteAverage: 7.5 },
    trendRank: null,
    mdblistAnimeList: [],
    mappingsMap: new Map<string, Mapping>(),
    loadMappings: async () => {},
    logoScale: 75,
    logoOffsetX: 0,
    logoOffsetY: 0,
    selectedBackdrop: null,
    setSelectedBackdrop: noop,
    backdropScale: 100,
    backdropOffsetX: 0,
    backdropOffsetY: 0,
    setBackdropScale: noop,
    setBackdropOffsetX: noop,
    setBackdropOffsetY: noop,
    globalBadges: true,
    rankingBadges: true,
    badgeGenre: true,
    badgeYear: true,
    badgeRating: true,
    badgeQuality: true,
    customRatings: true,
    ratingSources: ["imdb", "tmdb"],
    separateRatings: false,
    separateRatingsStyle: "column",
    customBadge: null,
    badgeStyle: "shadow",
    rankingBadgeStyle: "default",
    extraBadgeStyle: null,
    badgeFont: "inter",
    qualityBadgeStyle: "standard",
    videoFormats: null,
    defaultBadgeStyle: "shadow",
    defaultRankingBadgeStyle: "default",
    defaultExtraBadgeStyle: null,
    blurEnabled: true,
    blurIntensity: 20,
    blurFade: 50,
    blurDarkness: 30,
    landscapeBlur: {
      gradientHeight: 30, blurEnabled: true, blurIntensity: 20, blurFade: 70,
      blurDarkness: 30, tintStrength: 20, topShade: 50, topShadeHeight: 25,
    },
    landscapeBlurDirty: false,
    setLandscapeBlur: noop,
    defaultLogoScale: null,
    defaultLogoOffsetX: null,
    defaultLogoOffsetY: null,
    landscapeDefaults: null,
    tintStrength: 20,
    topShade: 50,
    topShadeHeight: 25,
    gradientHeight: 30,
    setGradientHeight: noop,
    setBlurFade: noop,
    topBadgeScale: 100,
    topBadgeOffsetX: 0,
    topBadgeOffsetY: 0,
    extraBadgeScale: null,
    extraBadgeOffsetX: null,
    extraBadgeOffsetY: null,
    genreBadgeScale: 100,
    qualityBadgeScale: 100,
    separateBadgeScale: 130,
    separateBadgeOffsetX: 0,
    separateBadgeOffsetY: 0,
    networkLogoScale: 100,
    genreBadgeOffsetX: 0,
    genreBadgeOffsetY: 0,
    qualityBadgeOffsetX: 0,
    qualityBadgeOffsetY: 0,
    networkLogoOffsetX: 0,
    networkLogoOffsetY: 0,
    rotationPosters: [],
    autoRotateClean: false,
    defaultAutoRotateClean: false,
    excludedPosters: [],
    accentColor: null,
    logoDisabled: false,
    setLogoDisabled: noop,
    setLogoScale: noop,
    setLogoOffsetX: noop,
    setLogoOffsetY: noop,
    logoScaleExplicit: true,
    rotationBackdrops: [],
    autoRotateBackdrop: false,
    defaultAutoRotateBackdrop: false,
    excludedBackdrops: [],
    backdrops: [],
    networkLogo: true,
    networkLogoPosition: "auto",
    networkLogoFollowTitle: true,
    ribbonEnabled: true,
    lang: "it",
    episodeGroupId: null,
    posterShape: "poster",
    posterLayout: "standard",
    posterFreshScope: "ranked",
    defaultSashOrder: null,
    ...overrides,
  } as never
}

const PORT = "700,20,260,90"
const LAND = "44,37,54,163"

function prevMapping(extra: Record<string, unknown> = {}): Mapping {
  return {
    tmdbId: 1, mediaType: "movie", title: "T", posterPath: "/p.jpg",
    logoPath: null, originalPosterPath: null, language: null, updatedAt: "2026-01-01",
    ...extra,
  } as Mapping
}

describe("per-title frame save boundary (per shape)", () => {
  let posted: { url: string; body: Record<string, unknown> }[]
  beforeEach(() => {
    posted = []
    vi.stubGlobal("fetch", vi.fn(async (url: unknown, init: unknown) => {
      const body = (init as { body?: string })?.body
      posted.push({ url: String(url), body: body ? JSON.parse(body) : {} })
      return { ok: true, status: 200, text: async () => "", json: async () => ({}) }
    }))
  })
  const mappingBody = () => posted.filter((p) => p.url.includes("/api/mappings"))[0].body

  it("landscape save writes the landscape keys and keeps the portrait flat verbatim", async () => {
    const { result } = renderHook(() => usePosterSave(saveDeps({
      posterShape: "landscape",
      networkFrame: LAND,
      qualityFrame: "0",
      mappingsMap: new Map([["movie:1", prevMapping({ networkFrame: PORT, qualityFrame: "60,600,880,80" })]]),
    })))
    await act(async () => { await result.current.saveConfig({ silent: true }) })
    const b = mappingBody()
    expect(b.networkFrameLandscape).toBe(LAND)
    expect(b.qualityFrameLandscape).toBe("0")
    // Portrait intatto (mai la bozza landscape).
    expect(b.networkFrame).toBe(PORT)
    expect(b.qualityFrame).toBe("60,600,880,80")
  })

  it("landscape save with an untouched draft and no saved value does not freeze anything", async () => {
    const { result } = renderHook(() => usePosterSave(saveDeps({ posterShape: "landscape", networkFrame: null, qualityFrame: null })))
    await act(async () => { await result.current.saveConfig({ silent: true }) })
    const b = mappingBody()
    expect(b.networkFrameLandscape ?? null).toBeNull()
    expect(b.networkFrame ?? null).toBeNull()
  })

  it("portrait save writes the portrait keys and keeps the landscape keys verbatim", async () => {
    const { result } = renderHook(() => usePosterSave(saveDeps({
      posterShape: "poster",
      networkFrame: PORT,
      qualityFrame: null,
      mappingsMap: new Map([["movie:1", prevMapping({ networkFrameLandscape: LAND, qualityFrameLandscape: "0", qualityFrame: "60,600,880,80" })]]),
    })))
    await act(async () => { await result.current.saveConfig({ silent: true }) })
    const b = mappingBody()
    expect(b.networkFrame).toBe(PORT)
    expect(b.qualityFrame).toBeNull()
    expect(b.networkFrameLandscape).toBe(LAND)
    expect(b.qualityFrameLandscape).toBe("0")
  })

  it("portrait save carries the staged landscape draft (other-shape stash) without touching saved portrait", async () => {
    const { result } = renderHook(() => usePosterSave(saveDeps({
      posterShape: "poster",
      networkFrame: PORT,
      mappingsMap: new Map([["movie:1", prevMapping({ networkFrameLandscape: LAND })]]),
    })))
    await act(async () => {
      await result.current.saveConfig({ silent: true, otherShapeStash: { networkFrame: "10,20,30,40" } } as never)
    })
    const b = mappingBody()
    expect(b.networkFrameLandscape).toBe("10,20,30,40")
    expect(b.networkFrame).toBe(PORT)
  })
})

describe("defaults frame state per shape", () => {
  it("payload emits the landscape keys from default*FrameLandscape, separate from the portrait ones", () => {
    const p = defaultsToPayload({
      ...FACTORY_DEFAULTS,
      defaultNetworkFrame: PORT,
      defaultNetworkFrameLandscape: LAND,
      defaultQualityFrameLandscape: "0",
    })
    expect(p.networkFrame).toBe(PORT)
    expect(p.networkFrameLandscape).toBe(LAND)
    expect(p.qualityFrame).toBeNull()
    expect(p.qualityFrameLandscape).toBe("0")
  })

  it("preview URL emits nfr/qfr ONLY from the landscape state in landscape (and the portrait state in portrait)", () => {
    const bp = {
      defaultNetworkFrame: PORT,
      defaultQualityFrame: "60,600,880,80",
      defaultNetworkFrameLandscape: LAND,
    }
    const land = new URL(buildDefaultsPreviewUrl({ ...bp, previewShape: "landscape" }), "http://x").searchParams
    expect(land.get("nfr")).toBe(LAND)
    // Nessun default landscape qualita': esplicito 0 (il salvato non deve riaffiorare).
    expect(land.get("qfr")).toBe("0")
    const port = new URL(buildDefaultsPreviewUrl({ ...bp, previewShape: "portrait" }), "http://x").searchParams
    expect(port.get("nfr")).toBe(PORT)
    expect(port.get("qfr")).toBe("60,600,880,80")
    const bare = new URL(buildDefaultsPreviewUrl({ defaultNetworkFrame: PORT, previewShape: "landscape" }), "http://x").searchParams
    // Il default portrait non entra mai in landscape: nessuna cornice landscape = esplicito 0 (non nullo).
    expect(bare.get("nfr")).toBe("0")
  })
})
