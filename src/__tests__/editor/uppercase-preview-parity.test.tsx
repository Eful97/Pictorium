/**
 * WYSIWYG del maiuscolo badge sotto/sopra: il toggle in Impostazioni deve
 * produrre lo STESSO risultato nella preview delle impostazioni, nell'editor
 * del singolo titolo e nel poster Stremio finale (URL cataloghi + risoluzione
 * server). Qui si verifica la catena URL → risoluzione server per le tre
 * superfici partendo dallo stesso valore.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act } from "@testing-library/react"
import { createElement } from "react"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"
import { buildDefaultsPreviewUrlFromEditor } from "@/components/settings/DefaultsPosterPreview"
import { buildStremioPosterUrl } from "@/lib/stremio-poster-url"
import { buildPreviewUrl } from "@/lib/poster-url"
import { resolvePosterRenderConfig } from "@/lib/poster-config"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

function renderCtx() {
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  renderWithCtx(createElement(Probe))
  return () => ctx as unknown as PosterEditorCtx
}

function resolved(sp: URLSearchParams) {
  const cfg = resolvePosterRenderConfig({
    searchParams: sp, mapping: null, configOverride: null, sd: {}, hasQuery: true,
    showBadges: true, rankingBadges: true, animeRank: null, rankingResult: null, finalRank: null,
  })
  return { bottom: cfg.uppercaseBottom, top: cfg.uppercaseTop }
}

const OPTS = { tmdbKey: "k", userId: null, lang: "en", demoMedia: null, previewShape: "portrait" as const, previewFamily: null }

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })))
})

describe("uppercase badge toggles: settings preview == title editor == Stremio", () => {
  it("settings preview URL reflects the editor toggles and resolves to the same flags server-side", async () => {
    const get = renderCtx()
    const off = new URL(buildDefaultsPreviewUrlFromEditor(get(), OPTS).url, "http://localhost")
    expect(resolved(off.searchParams)).toEqual({ bottom: false, top: false })

    await act(async () => { get().setDefaultUppercaseBottom(true) })
    const bottom = new URL(buildDefaultsPreviewUrlFromEditor(get(), OPTS).url, "http://localhost")
    expect(bottom.searchParams.get("ucaseb")).toBe("1")
    expect(resolved(bottom.searchParams)).toEqual({ bottom: true, top: false })

    await act(async () => { get().setDefaultUppercaseTop(true) })
    const both = new URL(buildDefaultsPreviewUrlFromEditor(get(), OPTS).url, "http://localhost")
    expect(resolved(both.searchParams)).toEqual({ bottom: true, top: true })
  })

  it("Stremio catalog URL built from the same saved defaults resolves to the same flags", () => {
    for (const [bottom, top] of [[true, false], [false, true], [true, true], [false, false]] as const) {
      const url = new URL(buildStremioPosterUrl({
        origin: "http://localhost:3000", type: "movie", id: 42,
        defaults: { uppercaseBottom: bottom, uppercaseTop: top },
      }))
      expect(resolved(url.searchParams)).toEqual({ bottom, top })
    }
  })

  it("title-editor preview URL (buildPreviewUrl) carries the same defaults", () => {
    const ps = {
      selected: { id: 1, media_type: "movie", poster_path: "/p.jpg" },
      previewPoster: { file_path: "/p.jpg", iso_639_1: "it", vote_average: 7.8, width: 500, height: 750 },
      selectedLogo: null, selectedBackdrop: null,
      logoScale: 60, logoOffsetX: 0, logoOffsetY: 0, backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0,
      metaInfo: { genres: [{ id: 1, name: "Action" }], voteAverage: 7.8 },
      trendRank: null, mdblistAnimeList: [], topEdgeColor: null, accentColor: null, autoAccentColor: null,
      lang: "it", tmdbKey: "",
    }
    const bp = {
      globalBadges: true, rankingBadges: false, badgeStyle: "shadow", rankingBadgeStyle: "default", customBadge: null,
      gradientHeight: 30, blurIntensity: 20, blurFade: 50, blurDarkness: 30, blurEnabled: true,
      topBadgeScale: 100, topBadgeOffsetX: 0, topBadgeOffsetY: 0, genreBadgeScale: 100, genreBadgeOffsetX: 0, genreBadgeOffsetY: 0,
      qualityBadgeScale: 100, qualityBadgeOffsetX: 0, qualityBadgeOffsetY: 0, networkLogoScale: 100, networkLogoOffsetX: 0, networkLogoOffsetY: 0,
    }
    const url = new URL(buildPreviewUrl(ps as never, { ...bp, uppercaseBottom: true, uppercaseTop: false } as never), "http://localhost")
    expect(resolved(url.searchParams)).toEqual({ bottom: true, top: false })
  })
})
