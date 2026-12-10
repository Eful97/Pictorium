/**
 * WYSIWYG della "scala nativa rating separati" (query `sepnat`): il toggle
 * globale in Impostazioni deve produrre `sepnat=1/0` esplicito sia nella
 * preview delle impostazioni sia nella preview del singolo titolo.
 * La risoluzione server di `sepnat` è coperta dal suo lato dedicato.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act } from "@testing-library/react"
import { createElement } from "react"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"
import { buildDefaultsPreviewUrlFromEditor } from "@/components/settings/DefaultsPosterPreview"
import { buildPreviewUrl } from "@/lib/poster-url"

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

const OPTS = { tmdbKey: "k", userId: null, lang: "en", demoMedia: null, previewShape: "portrait" as const, previewFamily: null }

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })))
})

describe("scala nativa rating separati (sepnat): settings preview == title editor", () => {
  it("settings preview URL carries sepnat explicit 0/1 from the global toggle", async () => {
    const get = renderCtx()
    const off = new URL(buildDefaultsPreviewUrlFromEditor(get(), OPTS).url, "http://localhost")
    expect(off.searchParams.get("sepnat")).toBe("0")

    await act(async () => { get().setDefaultSeparateNativeScale(true) })
    const on = new URL(buildDefaultsPreviewUrlFromEditor(get(), OPTS).url, "http://localhost")
    expect(on.searchParams.get("sepnat")).toBe("1")
  })

  it("title-editor preview URL (buildPreviewUrl) emits sepnat explicit 1/0", () => {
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
    const on = new URL(buildPreviewUrl(ps as never, { ...bp, separateNativeScale: true } as never), "http://localhost")
    expect(on.searchParams.get("sepnat")).toBe("1")
    const off = new URL(buildPreviewUrl(ps as never, { ...bp, separateNativeScale: false } as never), "http://localhost")
    expect(off.searchParams.get("sepnat")).toBe("0")
  })
})
