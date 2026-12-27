import { renderHook, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { usePosterLocaleRefresh } from "@/lib/pictorium-context/use-poster-locale-refresh"
import type { TMDBImage } from "@/lib/types"

const image = (file_path: string, iso_639_1: string | null): TMDBImage =>
  ({ file_path, iso_639_1, vote_average: 0, width: 400, height: 200 }) as TMDBImage

const CLEAN = image("/clean.jpg", null)
const IT = image("/logo-it.png", "it")
const EN = image("/logo-en.png", "en")

function setup(logoAutoSelected: boolean) {
  const setSelectedLogo = vi.fn()
  const data = { posters: [CLEAN], logos: [IT, EN], backdrops: [] }
  const editorCtx = { defaultRegion: "IT", logoAutoSelected, setLogoAutoSelected: vi.fn(), setGradientHeight: vi.fn(), setBlurFade: vi.fn() }
  const load = vi.fn(async () => ({ data, details: { original_language: "en" }, signal: new AbortController().signal }))
  const deps = {
    applyLoadedSelection: vi.fn(),
    lang: "it",
    loadAbortRef: { current: new AbortController() },
    loadCurrentItemData: load,
    navigation: {
      view: "edit", selected: { id: 1, media_type: "movie", title: "Titolo" }, fetchIdRef: { current: 1 },
      incrementFetchId: () => 1, setSelectedLogo, setPreviewPoster: vi.fn(),
    },
    previewPosterRef: { current: CLEAN },
    selectedLogoRef: { current: IT },
    serverHasTmdbKey: true,
    setLoadingImages: vi.fn(),
    tmdbKey: "",
  }
  const view = renderHook(
    ({ titleLang }) => usePosterLocaleRefresh(editorCtx as never, { ...deps, titleLang } as never),
    { initialProps: { titleLang: "it" } },
  )
  return { ...view, load, setSelectedLogo, setLoadingImages: deps.setLoadingImages }
}

describe("changing the title language with a title open", () => {
  it("reloads and moves an automatic logo to the new language", async () => {
    const h = setup(true)
    expect(h.load).not.toHaveBeenCalled()
    h.rerender({ titleLang: "en" })
    await waitFor(() => expect(h.setSelectedLogo).toHaveBeenCalledWith(EN))
  })

  it("keeps a logo picked by hand", async () => {
    const h = setup(false)
    h.rerender({ titleLang: "en" })
    await waitFor(() => expect(h.setLoadingImages).toHaveBeenLastCalledWith(false))
    expect(h.load).toHaveBeenCalledTimes(1)
    expect(h.setSelectedLogo).not.toHaveBeenCalled()
  })
})
