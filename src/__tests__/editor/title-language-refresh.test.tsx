import { act, renderHook, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { usePosterLocaleRefresh } from "@/lib/pictorium-context/use-poster-locale-refresh"
import type { PosterShape, TMDBImage } from "@/lib/types"

const image = (file_path: string, iso_639_1: string | null): TMDBImage =>
  ({ file_path, iso_639_1, vote_average: 0, width: 400, height: 200 }) as TMDBImage

const CLEAN = image("/clean.jpg", null)
const POSTER_IT = image("/poster-it.jpg", "it")
const POSTER_EN = image("/poster-en.jpg", "en")
const LOGO_IT = image("/logo-it.png", "it")
const LOGO_EN = image("/logo-en.png", "en")
const LOGO_MINE = image("/logo-mine.png", "it")

interface Options {
  logoAutoSelected?: boolean
  poster?: TMDBImage
  posters?: TMDBImage[]
  logo?: TMDBImage | null
  posterManual?: boolean
  posterShape?: PosterShape
}

function setup({ logoAutoSelected = true, poster = CLEAN, posters = [CLEAN], logo = LOGO_IT, posterManual = false, posterShape = "portrait" }: Options = {}) {
  const setSelectedLogo = vi.fn()
  const setPreviewPoster = vi.fn()
  const data = { posters, logos: [LOGO_IT, LOGO_EN, LOGO_MINE], backdrops: [] }
  const editorCtx = { defaultRegion: "IT", logoAutoSelected, posterShape, setLogoAutoSelected: vi.fn(), setGradientHeight: vi.fn(), setBlurFade: vi.fn() }
  let finish: () => void = () => {}
  const load = vi.fn(() => new Promise((resolve) => {
    finish = () => resolve({ data, details: { original_language: "en" }, signal: new AbortController().signal })
  }))
  const selectedLogoRef = { current: logo }
  const deps = {
    applyLoadedSelection: vi.fn(),
    lang: "it",
    loadAbortRef: { current: new AbortController() },
    loadCurrentItemData: load,
    navigation: {
      view: "edit", selected: { id: 1, media_type: "movie", title: "Titolo" }, fetchIdRef: { current: 1 },
      incrementFetchId: () => 1, setSelectedLogo, setPreviewPoster,
    },
    posterManual,
    previewPosterRef: { current: poster },
    selectedLogoRef,
    serverHasTmdbKey: true,
    setLoadingImages: vi.fn(),
    tmdbKey: "",
  }
  const view = renderHook(
    ({ titleLang }) => usePosterLocaleRefresh(editorCtx as never, { ...deps, titleLang } as never),
    { initialProps: { titleLang: "it" } },
  )
  expect(load).not.toHaveBeenCalled()
  return {
    setSelectedLogo, setPreviewPoster, selectedLogoRef,
    start: () => view.rerender({ titleLang: "en" }),
    finish: async () => {
      await act(async () => finish())
      await waitFor(() => expect(deps.setLoadingImages).toHaveBeenLastCalledWith(false))
    },
  }
}

describe("changing the title language with a title open", () => {
  it("moves an automatic logo to the new language", async () => {
    const h = setup()
    h.start()
    await h.finish()
    expect(h.setSelectedLogo).toHaveBeenCalledWith(LOGO_EN)
  })

  it("moves an automatic logo drawn over a landscape backdrop too", async () => {
    const h = setup({ poster: POSTER_IT, posters: [POSTER_IT, POSTER_EN], posterManual: true, posterShape: "landscape" })
    h.start()
    await h.finish()
    expect(h.setSelectedLogo).toHaveBeenCalledWith(LOGO_EN)
  })

  it("keeps a logo picked by hand, before or during the reload", async () => {
    const before = setup({ logoAutoSelected: false })
    before.start()
    await before.finish()
    expect(before.setSelectedLogo).not.toHaveBeenCalled()

    const during = setup()
    during.start()
    during.selectedLogoRef.current = LOGO_MINE
    await during.finish()
    expect(during.setSelectedLogo).not.toHaveBeenCalled()
  })

  it("moves an automatic poster with a printed title, and keeps one picked by hand", async () => {
    const auto = setup({ poster: POSTER_IT, posters: [POSTER_IT, POSTER_EN], logo: null })
    auto.start()
    await auto.finish()
    expect(auto.setPreviewPoster).toHaveBeenCalledWith(POSTER_EN)

    const manual = setup({ poster: POSTER_IT, posters: [POSTER_IT, POSTER_EN], logo: null, posterManual: true })
    manual.start()
    await manual.finish()
    expect(manual.setPreviewPoster).not.toHaveBeenCalled()
  })
})
