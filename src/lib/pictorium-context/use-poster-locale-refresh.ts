"use client"

import { useEffect, useRef } from "react"
import type { SearchResult, TMDBImage, Mapping, PosterShape } from "../types"
import { type ImageLists } from "../utils"
import { isTaiwanArtwork, isTaiwanTitleLang, taiwanTitleArtworkPool } from "../title-language"
import { selectBestLogo } from "../logo-selection"
import type { useNavigation } from "../useNavigation"
import { adjustGradientForPosterChange } from "../gradient-presets"
import { resolveAutoWordmark } from "../text-logo"
import type { Dispatch, SetStateAction, RefObject } from "react"
import type { PosterEditorCtx } from "../contexts/PosterEditorContext"
import type { createItemDataLoader } from "./item-data-loader"

/**
 * Reloads the open title when the UI language or chart region changes, or
 * when the editor is shown again after an interrupted load, keeping manual
 * artwork choices whenever they still exist in the new data.
 */
export function usePosterLocaleRefresh(editorCtx: PosterEditorCtx, {
  applyLoadedSelection, lang, titleLang, loadAbortRef, loadCurrentItemData, navigation, posterManual, previewPosterRef,
  selectedLogoRef, serverHasTmdbKey, setLoadingImages, tmdbKey,
}: {
  applyLoadedSelection: (data: ImageLists, details: { original_language: string; title?: string | null | undefined; name?: string | null | undefined; }, item: SearchResult, skipDefaultsSync?: boolean, openShapeOverride?: PosterShape | undefined, mappingOverride?: Mapping | null | undefined) => void
  lang: string
  /** Language of the title artwork (logos and printed-title posters). */
  titleLang: string
  loadAbortRef: RefObject<AbortController | null>
  loadCurrentItemData: ReturnType<typeof createItemDataLoader>
  navigation: ReturnType<typeof useNavigation>
  /** The open title's poster was picked by hand or comes from a saved mapping. */
  posterManual: boolean
  previewPosterRef: RefObject<TMDBImage | null>
  selectedLogoRef: RefObject<TMDBImage | null>
  serverHasTmdbKey: boolean
  setLoadingImages: Dispatch<SetStateAction<boolean>>
  tmdbKey: string
}) {
  const {
    defaultDisableCleanPosters, defaultAutoWordmark, blurFade, setBlurFade, gradientHeight,
    setGradientHeight, setLogoAutoSelected,
  } = editorCtx
  // --- Poster image refresh ---
  const loadLocaleRef = useRef({ lang, titleLang, region: editorCtx.defaultRegion, originalPosters: defaultDisableCleanPosters })
  useEffect(() => {
    const localeChanged = loadLocaleRef.current.lang !== lang || loadLocaleRef.current.titleLang !== titleLang || loadLocaleRef.current.region !== editorCtx.defaultRegion || loadLocaleRef.current.originalPosters !== defaultDisableCleanPosters
    const titleLangChanged = loadLocaleRef.current.titleLang !== titleLang
    const originalPostersChanged = loadLocaleRef.current.originalPosters !== defaultDisableCleanPosters
    loadLocaleRef.current = { lang, titleLang, region: editorCtx.defaultRegion, originalPosters: defaultDisableCleanPosters }
    if (navigation.view !== "edit") {
      loadAbortRef.current?.abort()
      setLoadingImages(false)
      return
    }
    // Resume an interrupted load on return, but do not replace the fresh load
    // already started by openPosterBrowser when opening from another view.
    if (!localeChanged && !loadAbortRef.current?.signal.aborted) return
    if (!navigation.selected || (!tmdbKey && !serverHasTmdbKey)) return
    const item = navigation.selected
    const fetchId = navigation.incrementFetchId()
    setLoadingImages(true)
    // Automatic artwork follows the title language. Anything picked by hand,
    // even while this reload runs, differs from these and stays.
    const autoPoster = !posterManual && (originalPostersChanged || (titleLangChanged && previewPosterRef.current?.iso_639_1))
      ? previewPosterRef.current : null
    const autoLogoBefore = editorCtx.logoAutoSelected ? selectedLogoRef.current : null
    // M16: riusa loadCurrentItemData così al cambio lingua si ricaricano anche
    // dettagli/genere/voto/badge, non solo le immagini.
    loadCurrentItemData(item, fetchId).then((loaded) => {
      if (!loaded) return
      if (navigation.fetchIdRef.current !== fetchId || loaded.signal.aborted) return
      const { data, details } = loaded
      if (!previewPosterRef.current) {
        // The open was superseded before picking: same initial selection
        // (without re-syncing defaults from storage: styles are already set).
        applyLoadedSelection(data, details, item, true)
      } else {
        const currentPoster = previewPosterRef.current
        const match = (data.posters || []).find((p: TMDBImage) => p.file_path === currentPoster.file_path)
        if (!match || currentPoster.file_path === autoPoster?.file_path) {
          const oldPoster = previewPosterRef.current
          // Stessa regola del cambio manuale: preset/tweak sopravvivono,
          // solo lo stato pristine si ricalibra sul nuovo tipo.
          const applyFor = (next: TMDBImage) => {
            const adj = adjustGradientForPosterChange(
              { gradientHeight, blurFade },
              oldPoster,
              next,
            )
            if (adj) {
              setGradientHeight(adj.gradientHeight)
              setBlurFade(adj.blurFade)
            }
          }
          const autoPosters = isTaiwanTitleLang(titleLang) ? taiwanTitleArtworkPool(data.posters ?? [], details.original_language) : data.posters
          const clean = autoPosters?.find((p: TMDBImage) => p.iso_639_1 === null)
          const langPoster = autoPosters?.find((p: TMDBImage) => isTaiwanTitleLang(titleLang) ? isTaiwanArtwork(p) : p.iso_639_1 === titleLang)
          const firstPoster = autoPosters?.[0]
          // Con "disattiva clean" il clean non è mai preferito (né qui né sotto):
          // la catena resta lingua -> en -> originale -> primo non-clean ->
          // NIENTE (mai `firstPoster`/`currentPoster`, che possono essere clean).
          const firstNonClean = defaultDisableCleanPosters
            ? autoPosters?.find((p: TMDBImage) => p.iso_639_1 !== null)
            : undefined
          if (clean && !defaultDisableCleanPosters) {
            const autoLogo = selectBestLogo(data.logos || [], titleLang, details.original_language)
            if (autoLogo) {
              navigation.setPreviewPoster({ file_path: clean.file_path, iso_639_1: null, vote_average: 0, width: 0, height: 0 })
              applyFor(clean)
            } else if (resolveAutoWordmark({
              enabled: defaultAutoWordmark,
              preserveCase: isTaiwanTitleLang(titleLang),
              title: details.title || details.name || item.title || item.name || null,
              hasImageLogo: false,
              hasTypedText: false,
              logoDisabled: false,
              baseIsTextless: true,
            })) {
              // Stessa regola del primo load: senza logo TMDB il clean è la
              // base del wordmark automatico (parità con Stremio).
              navigation.setPreviewPoster({ file_path: clean.file_path, iso_639_1: null, vote_average: 0, width: 0, height: 0 })
              applyFor(clean)
            } else {
              const enPoster = autoPosters?.find((p: TMDBImage) => p.iso_639_1 === "en")
              const nextPoster = isTaiwanTitleLang(titleLang) ? autoPosters?.find((p) => p.iso_639_1 !== null) || clean : langPoster || enPoster || firstPoster || currentPoster
              navigation.setPreviewPoster(nextPoster)
              applyFor(nextPoster)
            }
          } else if (defaultDisableCleanPosters) {
            // Stessa catena del primo load / del ramo server no-clean
            // (route.ts:2060-2070): preferita -> inglese -> originale ->
            // primo non-clean -> NIENTE. Mai `firstPoster`/`currentPoster`:
            // possono essere clean (o il residuo dell'altra lingua). Nessuna
            // selezione = preview invariata (una scelta esplicita resta).
            const enPoster = titleLang !== "en" ? autoPosters?.find((p: TMDBImage) => p.iso_639_1 === "en") : undefined
            const origLang = details.original_language
            const origPoster = origLang && origLang !== titleLang && origLang !== "en"
              ? autoPosters?.find((p: TMDBImage) => p.iso_639_1 === origLang)
              : undefined
            const nextPoster = isTaiwanTitleLang(titleLang) ? firstNonClean : langPoster || enPoster || origPoster || firstNonClean
            if (nextPoster) {
              navigation.setPreviewPoster(nextPoster)
              applyFor(nextPoster)
            } else if (isTaiwanTitleLang(titleLang)) navigation.setPreviewPoster(null)
          } else {
            const nextPoster = isTaiwanTitleLang(titleLang) ? firstPoster : langPoster || firstNonClean || firstPoster || currentPoster
            if (nextPoster) { navigation.setPreviewPoster(nextPoster); applyFor(nextPoster) }
            else navigation.setPreviewPoster(null)
          }
        }
      }
      const livePoster = previewPosterRef.current
      const liveLogo = selectedLogoRef.current
      const isAutoLogo = liveLogo !== null && liveLogo.file_path === autoLogoBefore?.file_path
      if (liveLogo && (isAutoLogo || livePoster?.iso_639_1 === null)) {
        const match = (data.logos || []).find((l: TMDBImage) => l.file_path === liveLogo.file_path)
        const autoLogo = selectBestLogo(data.logos || [], titleLang, details.original_language)
        if (!match || (isAutoLogo && autoLogo?.file_path !== liveLogo.file_path)) {
          navigation.setSelectedLogo(isTaiwanTitleLang(titleLang) && isAutoLogo ? autoLogo ?? null : autoLogo || liveLogo)
          if (autoLogo) setLogoAutoSelected(true)
        }
      }
    }).catch((e) => {
      // A superseded or unmounted load rejects silently: never log or touch
      // state for it (unmount aborts without bumping fetchId, so the signal
      // check below is load-bearing there).
      if (navigation.fetchIdRef.current !== fetchId || loadAbortRef.current?.signal.aborted) return
      console.error("[pictorium] Poster image refresh failed:", e)
    }).finally(() => {
      // Clear the spinner only for the current, non-aborted load: a superseded
      // load must not switch off the new title's spinner, and an unmounted
      // load must not setState at all.
      if (navigation.fetchIdRef.current === fetchId && loadAbortRef.current?.signal.aborted !== true) setLoadingImages(false)
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh on locale change or return to editor; other state is set inside
  }, [lang, titleLang, editorCtx.defaultRegion, defaultDisableCleanPosters, navigation.view])
  return {  }
}
