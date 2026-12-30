"use client"

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo, useSyncExternalStore } from "react"
import type { SearchResult, TMDBImage, Mapping, PosterShape } from "./types"
import { posterUrl, titleOf, yearOf, STREAMING_PLATFORMS, isCustomPosterUrl, type ImageLists } from "./utils"
export { mergeImageLists } from "./utils";
import { getRegionDef, contentLanguageForUiLang } from "./regions"
import type { EnrichedAnimeItem } from "./validation"
import { copyText } from "./clipboard"
import { useRatingSourcesRefresh } from "./useRatingSourcesRefresh"
import { logoEffectiveAutoScale, resolveLogoDisplayedRank } from "./logo-selection"
import { resolveTitleLang } from "./title-language"
import { useTrending } from "./useTrending"
import { useSearch } from "./useSearch"
import { useNavigation } from "./useNavigation"
import { useMappingsStore } from "./useMappingsStore"
import { usePosterEditor, PosterEditorProvider } from "./contexts/PosterEditorContext"
import { usePosterSave, type SaveConfigOverrides } from "./usePosterSave"
import { useSharedShapeStash } from "./shape-draft"
import { usePrefetchTitle } from "./usePrefetchTitle"
import { useOutsideDismiss } from "./useOutsideDismiss"
import { SearchProvider } from "./contexts/SearchContext"
import { SettingsProvider } from "./contexts/SettingsContext"
import { TranslationProvider } from "./contexts/TranslationContext"
import { MetaInfoProvider } from "./contexts/MetaInfoContext"
import { MappingsProvider } from "./contexts/MappingsContext"
import { useCustomCatalogs } from "./useCustomCatalogs"
import { useRankingSources } from "./useRankingSources"
import { useLocalConfigToken } from "./useLocalConfigToken"
import { migrateLegacyStorage } from "./storage-migration"
import type { ViewType, MetaInfo, PictoriumCtx } from "./context-types"
import { buildUrlPatterns } from "./pictorium-context/url-patterns"
import { useImdbTop250 } from "./pictorium-context/use-imdb-top250"
import { useLogoBounds } from "./pictorium-context/use-logo-bounds"
import { useTrendRankRefresh } from "./pictorium-context/use-trend-rank-refresh"
import { useCatalogResets } from "./pictorium-context/use-catalog-resets"
import { useApiKeyState } from "./pictorium-context/use-api-key-state"
import { useApiKeyActions } from "./pictorium-context/use-api-key-actions"
import { useUiLanguageState } from "./pictorium-context/use-ui-language-state"
import { useUiLanguageActions } from "./pictorium-context/use-ui-language-actions"
import { useStremioPreviewUrl } from "./pictorium-context/use-stremio-preview-url"
import { usePreviewUrl } from "./pictorium-context/use-preview-url"
import { createItemDataLoader } from "./pictorium-context/item-data-loader"
import { usePosterLocaleRefresh } from "./pictorium-context/use-poster-locale-refresh"
import { useTitleDeepLink } from "./pictorium-context/use-title-deep-link"
import { useLiveTitleDefaults } from "./pictorium-context/use-live-title-defaults"
import { saveCoverOnlyImpl } from "./pictorium-context/save-cover-only"
import { openPosterBrowserImpl } from "./pictorium-context/open-poster-browser"
import { applyLoadedSelectionImpl } from "./pictorium-context/apply-loaded-selection"
import { applyFreshLandscapeDefaultsImpl } from "./pictorium-context/apply-fresh-landscape-defaults"
export type { MetaInfo, PictoriumCtx } from "./context-types"


const Ctx = createContext<PictoriumCtx | null>(null)

// Store scoped al provider per la subscription ottimizzata (usePSelector):
// ogni PictoriumProvider ha il proprio store, così i test restano isolati e i
// selettori ri-renderizzano SOLO quando lo slice selezionato cambia (Object.is).
interface SelectorStore {
  value: PictoriumCtx | null
  listeners: Set<() => void>
}
const SelectorStoreCtx = createContext<SelectorStore | null>(null)

/**
 * Consuma solo lo slice richiesto del contesto Pictorium. Il componente
 * ri-renderizza SOLO quando il valore selezionato cambia (Object.is), non a
 * ogni aggiornamento di qualsiasi slice. Il selettore DEVE restituire un
 * riferimento stabile (primitiva o campo di stato esistente), mai un oggetto
 * nuovo creato inline, altrimenti il confronto fallisce.
 *
 * M2: subscribe/getSnapshot stabili per store (useCallback + selettore via
 * ref). Prima entrambe le closure erano ricreate a ogni render e
 * useSyncExternalStore ri-sottoscriveva (e ri-leggeva lo snapshot) a ogni
 * render del chiamante — anche quando lo store non era cambiato.
 */
export function usePSelector<T>(selector: (v: PictoriumCtx) => T): T {
  const store = useContext(SelectorStoreCtx)
  if (!store) throw new Error("usePSelector must be inside PictoriumProvider")
  // Latest selector via ref: callers pass inline arrows (new identity every
  // render), but the snapshot/subscribe pair below stays stable per store.
  const selectorRef = useRef(selector)
  selectorRef.current = selector
  const getSnapshot = useCallback(
    (): T | undefined => (store.value ? selectorRef.current(store.value) : undefined),
    [store],
  )
  const subscribe = useCallback(
    (cb: () => void) => {
      store.listeners.add(cb)
      return () => { store.listeners.delete(cb) }
    },
    [store],
  )
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot) as T
}

export function useP() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error("useP must be inside PictoriumProvider")
  return ctx
}

export function PictoriumProvider({ value, children }: { value: PictoriumCtx; children: React.ReactNode }) {
  const storeRef = useRef<SelectorStore | null>(null)
  if (!storeRef.current) storeRef.current = { value: null, listeners: new Set() }
  const store = storeRef.current
  // Aggiorna lo store durante il render per coerenza del getSnapshot
  store.value = value
  useEffect(() => {
    store.listeners.forEach((l) => l())
  }, [value, store])
  return (
    <SelectorStoreCtx.Provider value={store}>
      <TranslationProvider value={value}>
        <SettingsProvider value={value}>
          <SearchProvider value={value}>
            <MetaInfoProvider value={value.metaInfo}>
              <MappingsProvider value={value.mappings} mapValue={value.mappingsMap}>
                <Ctx.Provider value={value}>{children}</Ctx.Provider>
              </MappingsProvider>
            </MetaInfoProvider>
          </SearchProvider>
        </SettingsProvider>
      </TranslationProvider>
    </SelectorStoreCtx.Provider>
  )
}

/**
 * PictoriumRoot — racchiude la creazione dello stato e la catena provider.
 * PosterEditorProvider wrappa l'esterno così usa useDefaults() in autonomia.
 * Il PictoriumProvider interno riceve tutto lo stato (inclusi editor fields
 * per backward compat via useP()).
 */
export function PictoriumRoot({ children }: { children: React.ReactNode }) {
  // Migrazione one-time localStorage posterium_* → pictorium_*: l'initializer
  // di useState gira nel render del parent, quindi PRIMA degli useEffect dei
  // figli che leggono lo storage (hydration da useCustomCatalogs, tema, ...).
  useState(() => {
    migrateLegacyStorage()
    return null
  })
  return (
    <PosterEditorProvider>
      <PictoriumRootInner>{children}</PictoriumRootInner>
    </PosterEditorProvider>
  )
}

function PictoriumRootInner({ children }: { children: React.ReactNode }) {
  const value = usePictorium()
  return <PictoriumProvider value={value}>{children}</PictoriumProvider>
}

export function usePictorium(): PictoriumCtx {
  // Helper per localStorage: evita crash in Safari ITP / Brave Shield / Firefox Strict
  const safeGetItem = useCallback((key: string): string | null => {
    try { return localStorage.getItem(key) } catch { return null }
  }, [])
  const safeSetItem = useCallback((key: string, val: string): void => {
    try { localStorage.setItem(key, val) } catch { /* localStorage non disponibile */ }
  }, [])

  const { lang, setLang, t, showLangPicker, setShowLangPicker } = useUiLanguageState()
  const {
    tmdbKey, instanceHasTmdbKey, instanceHasMdblistKey, instanceHasOmdbKey, currentUserId, serverKeyStatus, serverHasTmdbKey,
    mdblistApiKey, setMdblistApiKey, tvdbApiKey, setTvdbApiKey, tmdbKeyInput, setTmdbKeyInput, showKey,
    setShowKey, keyStateReady, setInstanceKeysLoaded, setTmdbKeyState, setInstanceHasTmdbKey, setInstanceHasMdblistKey, setInstanceHasOmdbKey,
  } = useApiKeyState()
  const [theme, setTheme] = useState<"dark" | "light">("dark")
  // Lettura differita in useEffect per evitare hydration mismatch client/server
  const [uiAccent, setUiAccent] = useState(false)
  useEffect(() => {
    const saved = safeGetItem("pictorium_ui_accent")
    if (saved === "true") setUiAccent(true)
  }, [safeGetItem])
  useEffect(() => { safeSetItem("pictorium_ui_accent", String(uiAccent)) }, [uiAccent, safeSetItem])
  // Sync uiAccent toggle to <html> class
  useEffect(() => {
    document.documentElement.classList.toggle("ui-accent", uiAccent)
  }, [uiAccent])

  const navigation = useNavigation()
  const editorCtx = usePosterEditor()
  // --- Custom Catalogs & Profile Auth Hooks ---
  // Declared BEFORE useTrending: the Top 20 scope (ranking selections +
  // device token) threads into the trending fetch below. Static order, never
  // conditional — hook identity stays stable across renders.
  const {
    customCatalogs,
    setCustomCatalogs,
    addCustomCatalog,
    removeCustomCatalog: removeCustomCatalogBase,
    toggleCustomCatalog,
    catalogsSyncNonce,
    waitForCatalogSync,
    disabledCatalogIds,
    setDisabledCatalogIds,
    toggleBuiltinCatalog,
    homeDisabledCatalogIds,
    setHomeDisabledCatalogIds,
    toggleCatalogHome,
    catalogOrder,
    setCatalogOrder,
    moveCatalog,
    catalogRenames,
    setCatalogRenames,
    renameCatalog,
    resetCatalogNames,
    resetCatalogOrder,
    resetDefaultCatalogs,
    catalogShowEmojis,
    setCatalogShowEmojis,
    hideUnreleasedMovies,
    setHideUnreleasedMovies,
    catalogShapes,
    setCatalogShapes,
    setCatalogShape,
    resetCatalogShapes,
    catalogLayouts,
    setCatalogLayout,
    resetCatalogLayouts,
    seasonalHalloweenKeywords,
    setSeasonalHalloweenKeywords,
    seasonalChristmasKeywords,
    setSeasonalChristmasKeywords,
    resetSeasonalKeywords,
    streamingSelections,
    setStreamingSelections,
    addStreamingSelection,
    addStreamingSelections,
    removeStreamingSelection,
    removeStreamingSelections,
    removeCustomCatalogs,
    toggleStreamingSelection,
    toggleStreamingSection,
  } = useCustomCatalogs(safeGetItem, safeSetItem)

  // --- Top 20 Ranking Sources (global movie/series charts) ---
  const {
    rankingSourceMovie,
    rankingSourceSeries,
    rankingSourceStatus,
    setRankingSource,
    rankSourceNonce,
  } = useRankingSources(safeGetItem, safeSetItem)

  // Language of the title artwork (logos, printed titles), shared with the renderer.
  const savedTitleLang = editorCtx.defaultTitleLang
  const titleLang = useMemo(() => resolveTitleLang(lang, savedTitleLang), [lang, savedTitleLang])

  // Signed device config for namespace-less spaces (null otherwise).
  // Opt-in streaming selections travel when defined — even explicit `[]` —
  // so a cleared device wins over the namespace fill (same absent-vs-explicit
  // boundary as the space-wide exclusions below).
  const { token: localConfigToken, status: localConfigTokenStatus } =
    useLocalConfigToken({ customCatalogs, rankingSourceMovie, rankingSourceSeries, catalogShapes, catalogLayouts, catalogShowEmojis, hideUnreleasedMovies, seasonalHalloweenKeywords, seasonalChristmasKeywords, disabledContentTags: editorCtx.defaultDisabledContentTags, disabledNetworks: editorCtx.defaultDisabledNetworks, watchProviders: editorCtx.defaultWatchProviders, watchRegion: editorCtx.defaultWatchRegion, preRegion2: editorCtx.defaultPreRegion2, lang, titleLang: editorCtx.defaultTitleLang, ...(streamingSelections !== undefined ? { streamingSelections } : {}) })

  const trending = useTrending(tmdbKey, mdblistApiKey, editorCtx.defaultRegion, serverHasTmdbKey, {
    movieSource: rankingSourceMovie,
    seriesSource: rankingSourceSeries,
    userId: currentUserId,
    configToken: localConfigToken,
    tokenStatus: localConfigTokenStatus,
    saveStatus: rankingSourceStatus,
    rankNonce: rankSourceNonce,
  })
  // pt-br only: an explicit Brazilian UI choice searches pt-BR independently
  // of the chart country. Every other UI language keeps the historic wiring
  // (region locale only), so e.g. pt/fr + US still search en-US.
  const tmdbLang =
    lang.toLowerCase() === "pt-br"
      ? contentLanguageForUiLang(lang, editorCtx.defaultRegion)
      : getRegionDef(editorCtx.defaultRegion).lang
  const search = useSearch(tmdbKey, tmdbLang, serverHasTmdbKey)
  const {
    mappings, allMappings, mappingsMap, loadMappings, removeMapping, exportData, importData, isMappingsHydrated,
    getMappingsList, waitForMappingsHydrated,
  } = useMappingsStore()
  const {
    // Badges
    globalBadges, 
    rankingBadges, 
    badgeGenre, 
    badgeYear, 
    badgeRating, 
    badgeQuality, 
    ageBadge, 
    ageCountry, 
    ageBadgeStyle, 
    awardBadgeStyle, 
    customRatings, 
    ratingSources, 
    titleRatingsMax, 
    separateRatings, 
    separateRatingsStyle, 
    posterLayout, 
    posterFreshScope, 
    posterLayoutOthers, 
    seasonalTheme, 
    badgeStyle, 
    rankingBadgeStyle, 
    extraBadgeStyle, 
    badgeFont, 
    qualityBadgeStyle, 
    qualityGroupLayout, 
    videoFormats, 
    customBadge, 
    networkLogo, 
    networkLogoPosition, 
    networkLogoStyle, 
    logoAnchor,
    qualityAnchor,
    networkFrame,
    qualityFrame,
    separateFrame,
    logoFrame,
    rankFrame,
    extraFrame,
    genreFrame,
    separateAnchor,
    topBadgeAnchor,
    extraBadgeAnchor,
    bottomAnchor,
    networkLogoFollowTitle, 
    preRelease, 
    ribbonSide,
    ribbonEnabled, 
    posterShape, 
    logoAlign, 
    // Defaults
    defaultBadgeStyle,
    defaultRankingBadgeStyle,
    defaultExtraBadgeStyle,
    defaultBadgeFont,
    defaultQualityBadgeStyle,
    defaultQualityGroupLayout,
    defaultVideoFormats,
    defaultGlobalBadges,
    defaultRankingBadges,
    defaultBadgeGenre,
    defaultBadgeYear,
    defaultBadgeRating,
    defaultBadgeQuality,
    defaultAgeBadge,
    defaultAgeCountry,
    defaultAgeBadgeStyle,
    defaultAwardBadgeStyle,
    defaultCustomRatings,
    defaultRatingSources,
    defaultSeparateRatings,
    defaultSeparateRatingsStyle,
    defaultPosterLayout,
    defaultPosterFreshScope,
    defaultPosterLayoutOthers,
    defaultSashOrder,
    defaultRibbonSide,
    defaultRibbonEnabled,
    defaultPosterShape,
    defaultLogoAlign,
    defaultBlurEnabled,
    defaultBlurIntensity,
    defaultTintStrength,
    defaultTopShade,
    defaultTopShadeHeight,
    defaultBlurFade,
    defaultBlurDarkness,
    defaultGradientHeight,
    defaultLogoScale,
    defaultLogoOffsetX,
    defaultLogoOffsetY,
    defaultTopBadgeScale,
    defaultTopBadgeOffsetX,
    defaultTopBadgeOffsetY,
    defaultExtraBadgeScale,
    defaultExtraBadgeOffsetX,
    defaultExtraBadgeOffsetY,
    defaultGenreBadgeScale, defaultQualityBadgeScale, defaultNetworkLogoScale,
    defaultSeparateBadgeScale,
    defaultSeparateBadgeOffsetX, defaultSeparateBadgeOffsetY,
    defaultGenreBadgeOffsetX, defaultGenreBadgeOffsetY, defaultQualityBadgeOffsetX, defaultQualityBadgeOffsetY,
    defaultNetworkLogoOffsetX, defaultNetworkLogoOffsetY,
    defaultAutoRotateClean,
    defaultAutoRotateBackdrop,
    defaultUppercaseBottom,
    defaultGenreSeparator,
    defaultGenreStarTone,
    defaultUppercaseTop,
    defaultSeparateNativeScale, defaultShowVoteCounts, defaultSeparateRatingsMax,
    defaultSepColor,
    defaultNetworkLogo,
    defaultNetworkLogoPosition,
    defaultNetworkLogoStyle,
    defaultLogoAnchor,
    defaultQualityAnchor,
    defaultSeparateAnchor,
    defaultTopBadgeAnchor,
    defaultExtraBadgeAnchor,
    defaultBottomAnchor,
    defaultNetworkLogoFollowTitle,
    defaultPreRelease,
    defaultTitleLang,
    defaultDateFormat,
    defaultGenreTopWhenFree,
    defaultBadgeOverflow,
    // Blur
    blurEnabled, 
    landscapeBlur, setLandscapeBlur, landscapeBlurDirty,
    landscape: landscapeDefaults,
    blurIntensity, 
    tintStrength, 
    topShade, 
    topShadeHeight, 
    blurFade, setBlurFade,
    blurDarkness, 
    // Gradient
    gradientHeight, setGradientHeight,
    // Badge superiore
    topBadgeScale, 
    topBadgeOffsetX, 
    topBadgeOffsetY, 
    extraBadgeScale,
    extraBadgeOffsetX,
    extraBadgeOffsetY,
    // Badge genere
    genreBadgeScale, 
    // Badge qualità
    qualityBadgeScale, 
    // Colonna rating separati
    separateBadgeScale, 
    separateBadgeOffsetX, 
    separateBadgeOffsetY, 
    badgeItemTransforms, 
    // Logo network
    networkLogoScale, 
    // Offset badge genere/qualità/network
    genreBadgeOffsetX, 
    genreBadgeOffsetY, 
    qualityBadgeOffsetX, 
    qualityBadgeOffsetY, 
    networkLogoOffsetX, 
    networkLogoOffsetY, 
    // Logo
    logoScale, setLogoScale,
    logoScaleExplicit,
    logoOffsetX, setLogoOffsetX,
    logoOffsetY, setLogoOffsetY,
    logoDisabled, setLogoDisabled,
    logoAutoSelected,
    setLogoAutoSelected,
    logoText, setLogoText,
    logoFont, setLogoFont,
    // Backdrop
    backdrops,
    selectedBackdrop, setSelectedBackdrop,
    backdropScale, setBackdropScale,
    backdropOffsetX, setBackdropOffsetX,
    backdropOffsetY, setBackdropOffsetY,
    // Editing UI
    // Rotation
    rotationPosters, 
    rotationIncludeNonClean, 
    rotationIncludeOriginal, 
    autoRotateClean, autoRotateCleanExplicit, 
    excludedPosters, 
    rotationBackdrops, 
    autoRotateBackdrop, autoRotateBackdropExplicit,
    excludedBackdrops, 
    // Episode Group
    episodeGroupId, 
    // Per-episode still overrides (title mapping state)
    episodeThumbnailStills, 
    // Per-title daily still rotation override (null = inherit the space default)
    thumbnailRotationOverride, 
  } = editorCtx

  const [copied, setCopied] = useState(false)
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    }
  }, [])
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({})
  const [metaInfo, setMetaInfo] = useState<MetaInfo>({ genres: [], voteAverage: 0 })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [langOpen, setLangOpen] = useState(false)
  const [trendRank, setTrendRank] = useState<number | null>(null)
  const [mdblistMatch, setMdblistMatch] = useState<{ key: string; rank: number } | null>(null)
  // original_language dell'ultimo titolo caricato (vedi applyLoadedSelection):
  // serve il tier dell'auto-logo anche fuori dal flusso di apertura.
  const [titleOrigLang, setTitleOrigLang] = useState<string | null>(null)
  // Provenance della base poster: chiave del titolo in cui l'utente ha scelto
  // un tile in griglia (click esplicito). La base auto decisa dal server
  // (portrait senza poster clean) non deve restare appiccicata alla preview
  // dopo quella scelta: vedi previewBaseAuto sotto.
  const [posterPickedKey, setPosterPickedKey] = useState<string | null>(null)
  // Backdrop scelto per la base portrait (picker in griglia). Stato per-titolo
  // come `posterPickedKey`: la chiave evita di resettare al cambio titolo e un
  // titolo mai toccato resta sulla base automatica. Null = base automatica
  // (primo clean) o base congelata nel mapping.
  const [portraitBasePick, setPortraitBasePick] = useState<{ key: string; path: string } | null>(null)
  // URL poster esattamente come lo serve Stremio (via /meta, stesso builder
  // dei cataloghi): risolto on-demand quando il toggle è attivo.
  const [accentColor, setAccentColor] = useState<string | null>(null)
  const [autoAccentColor, setAutoAccentColor] = useState<string | null>(null)
  // Upper badge: hex = manual, "auto"/null = automatic.
  const [accentColorTop, setAccentColorTop] = useState<string | null>(null)
  // Accent adattivo: espone il colore dominante del poster come
  // --color-accent su <html>. Con uiAccent attivo, tutte le regole
  // .ui-accent (glow di pagina, slider, toggle, tab chip, podio)
  // si ritintano col poster in editing. Senza poster: fallback arancione.
  useEffect(() => {
    const root = document.documentElement
    if (uiAccent && accentColor) root.style.setProperty("--color-accent", accentColor)
    else root.style.removeProperty("--color-accent")
  }, [uiAccent, accentColor])
  const [topEdgeColor, setTopEdgeColor] = useState<string | null>(null)
  const [bottomEdgeColor, setBottomEdgeColor] = useState<string | null>(null)
  const [serviceErrors, setServiceErrors] = useState<Record<string, boolean>>({})

  const [loadingImages, setLoadingImages] = useState(false)
  const settingsRef = useRef<HTMLDivElement>(null)
  const langRef = useRef<HTMLDivElement>(null)
  const posterScrollRef = useRef<HTMLDivElement>(null)
  const [posterScrollInfo, setPosterScrollInfo] = useState({ top: 0, height: 100 })


  // Appearance state (logo, backdrop, editing — owned by PosterEditorProvider via usePosterEditor())
  // Specchio client di hasGenreBadge (server): il badge è visibile se almeno uno dei
  // 3 componenti (genere/anno/voto) è abilitato E disponibile.
  const metaYear = (metaInfo.release_date || metaInfo.first_air_date || "").slice(0, 4)
  const genreAvailable = metaInfo.genres.length > 0
  const ratingAvailable = metaInfo.voteAverage > 0
  const yearAvailable = !!metaYear
  const hasBadges = globalBadges
    && ((genreAvailable && badgeGenre) || (ratingAvailable && badgeRating) || (yearAvailable && badgeYear))
  const hasNetflixRank = !!(trendRank || (navigation.selected && trending.mdblistAnimeList.some((a: EnrichedAnimeItem) => a.id === navigation.selected!.id)))

  const imdbTop250 = useImdbTop250(metaInfo.imdb_id)

  // Appearance state

  // Abort lifecycle of the current title load: starting a replacement load
  // aborts the previous network work (see loadCurrentItemData), browser
  // back/forward and view changes abort too, and unmount aborts whatever is
  // left. Aborting only stops the network — navigation.fetchIdRef stays the
  // guard that drops late state updates.
  const loadAbortRef = useRef<AbortController | null>(null)
  const invalidatePendingTitleOpen = navigation.incrementFetchId
  useEffect(() => {
    const abortOnExit = () => {
      loadAbortRef.current?.abort()
      // The guarded finally of a superseded load no longer clears the spinner:
      // leaving the editor clears it explicitly instead.
      setLoadingImages(false)
    }
    window.addEventListener("popstate", abortOnExit)
    return () => {
      window.removeEventListener("popstate", abortOnExit)
      // Intentionally the latest controller (set by the item data loader):
      // unmount aborts whatever load is in flight at that moment.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      loadAbortRef.current?.abort()
      // Also invalidate opens still waiting for mappings, before a load exists.
      invalidatePendingTitleOpen()
    }
  }, [invalidatePendingTitleOpen])

  // Fresh mirrors for async continuations: closures capture render-time values,
  // but a manual selection made mid-load must not be overwritten by stale reads.
  const previewPosterRef = useRef(navigation.previewPoster)
  const selectedLogoRef = useRef(navigation.selectedLogo)
  useEffect(() => {
    previewPosterRef.current = navigation.previewPoster
    selectedLogoRef.current = navigation.selectedLogo
  }, [navigation.previewPoster, navigation.selectedLogo])

  const logoBounds = useLogoBounds({
    previewPoster: navigation.previewPoster, selectedLogo: navigation.selectedLogo,
    logoScale, hasBadges, posterShape, logoAlign, logoAnchor,
  })

  // (Custom catalogs, ranking sources and device token are declared above,
  // before useTrending, so the Top 20 scope threads into the trending fetch.)

  const refreshCurrentRank = useTrendRankRefresh({
    selected: navigation.selected, tmdbKey, serverHasTmdbKey, defaultRegion: editorCtx.defaultRegion,
    currentUserId, localConfigToken, localConfigTokenStatus, setTrendRank, catalogsSyncNonce, rankSourceNonce,
  })

  const { removeCustomCatalog, resetDefaultLists } = useCatalogResets({
    removeCustomCatalogBase, resetDefaultCatalogs, rankingSourceMovie, rankingSourceSeries, setRankingSource,
  })

  const {
    setTmdbKey, setMdblistApiKeyFn, setTvdbApiKeyFn, refreshInstanceKeyPresence,
  } = useApiKeyActions({ safeGetItem, setTheme, setTmdbKeyState, setTmdbKeyInput, setMdblistApiKey, setTvdbApiKey, setInstanceHasTmdbKey, setInstanceHasMdblistKey, setInstanceHasOmdbKey, setInstanceKeysLoaded })

  useEffect(() => {
    safeSetItem("pictorium_theme", theme)
  }, [theme, safeSetItem])
  const { pickLang } = useUiLanguageActions({ safeGetItem, safeSetItem, setLang, setShowLangPicker, editorCtx })

  // --- Settings panels ---
  const dismissSettings = useCallback(() => setSettingsOpen(false), [])
  const ignoreMobileSettingsDismiss = useCallback(() => window.innerWidth < 768, [])
  const dismissLang = useCallback(() => setLangOpen(false), [])

  useOutsideDismiss({
    active: settingsOpen,
    ref: settingsRef,
    onDismiss: dismissSettings,
    eventName: "mousedown",
    shouldIgnore: ignoreMobileSettingsDismiss,
  })

  useOutsideDismiss({
    active: langOpen,
    ref: langRef,
    onDismiss: dismissLang,
  })

  // --- URL Pattern (TMDB primario + IMDb fallback, stessi parametri) ---
  // Senza titolo aperto (previewId null: home / Impostazioni) il template
  // copiabile in InstallModal deve seguire i default live, non l'ultimo stato
  // per-titolo (stale). Con titolo aperto resta lo stato corrente (tweak
  // per-titolo inclusi).
  const urlPatterns = useMemo(() => {
    return buildUrlPatterns(editorCtx, { currentUserId, instanceHasMdblistKey, instanceHasTmdbKey, landscapeDefaults, lang, localConfigToken, mdblistApiKey, previewId: navigation.previewId, serverKeyStatus, tmdbKey })
    }, [defaultTitleLang, defaultBadgeOverflow, defaultUppercaseBottom, defaultGenreSeparator, defaultGenreStarTone, defaultUppercaseTop, defaultSeparateNativeScale, defaultShowVoteCounts, defaultSeparateRatingsMax, defaultSepColor, globalBadges,rankingBadges, badgeGenre, badgeYear, badgeRating, badgeQuality, qualityBadgeStyle, qualityGroupLayout, awardBadgeStyle, defaultAwardBadgeStyle, customRatings, ratingSources, titleRatingsMax, separateRatings, separateRatingsStyle, posterLayout, posterFreshScope, posterLayoutOthers, defaultPosterLayout, defaultPosterFreshScope, defaultPosterLayoutOthers, networkLogo, networkLogoPosition, networkLogoStyle, logoAnchor, qualityAnchor, separateAnchor, topBadgeAnchor, extraBadgeAnchor, bottomAnchor, networkLogoFollowTitle, preRelease, ribbonSide, ribbonEnabled, posterShape, logoAlign, gradientHeight, blurIntensity, blurFade, blurDarkness, blurEnabled, landscapeBlur, landscapeDefaults, tintStrength, topShade, topShadeHeight, badgeStyle, rankingBadgeStyle, extraBadgeStyle, badgeFont, topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, genreBadgeScale, qualityBadgeScale, networkLogoScale, separateBadgeScale, separateBadgeOffsetX, separateBadgeOffsetY, genreBadgeOffsetX, genreBadgeOffsetY, qualityBadgeOffsetX, qualityBadgeOffsetY, networkLogoOffsetX, networkLogoOffsetY, tmdbKey, lang, mdblistApiKey, currentUserId, localConfigToken, serverKeyStatus, instanceHasTmdbKey, instanceHasMdblistKey, navigation.previewId, defaultGlobalBadges, defaultRankingBadges, defaultBadgeStyle, defaultRankingBadgeStyle, defaultExtraBadgeStyle, defaultBadgeFont, defaultQualityBadgeStyle, defaultQualityGroupLayout, defaultBadgeGenre, defaultBadgeYear, defaultBadgeRating, defaultBadgeQuality, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultCustomRatings, defaultRatingSources, defaultSeparateRatings, defaultSeparateRatingsStyle, defaultGradientHeight, defaultBlurIntensity, defaultBlurFade, defaultBlurDarkness, defaultBlurEnabled, defaultTintStrength, defaultTopShade, defaultTopShadeHeight, defaultNetworkLogo, defaultNetworkLogoPosition, defaultNetworkLogoStyle, defaultLogoAnchor, defaultQualityAnchor, defaultSeparateAnchor, defaultTopBadgeAnchor, defaultExtraBadgeAnchor, defaultBottomAnchor, defaultNetworkLogoFollowTitle, defaultPreRelease, defaultDateFormat, defaultGenreTopWhenFree, defaultRibbonSide, defaultRibbonEnabled, defaultPosterShape, defaultLogoAlign, defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, defaultGenreBadgeScale, defaultQualityBadgeScale, defaultNetworkLogoScale, defaultSeparateBadgeScale, defaultSeparateBadgeOffsetX, defaultSeparateBadgeOffsetY, defaultGenreBadgeOffsetX, defaultGenreBadgeOffsetY, defaultQualityBadgeOffsetX, defaultQualityBadgeOffsetY, defaultNetworkLogoOffsetX, defaultNetworkLogoOffsetY]) // eslint-disable-line react-hooks/exhaustive-deps -- customBadge intentionally excluded to avoid loop
  const { urlPattern, urlPatternImdb, urlPatternAuto, urlPatternNuvio, urlPatternNuvioImdb, urlPatternNuvioAuto } = urlPatterns

  useLiveTitleDefaults(editorCtx, { landscapeDefaults, mappingsMap, previewId: navigation.previewId })

  const {
    stremioPreview, setStremioPreview, stremioPreviewUrl,
  } = useStremioPreviewUrl(editorCtx, { currentUserId, lang, localConfigToken, localConfigTokenStatus, mappingsMap, navigation, tmdbKey })

  const {
    previewUrl, portraitBasePickable, portraitBaseBackdropPath, portraitBaseLogoPath,
  } = usePreviewUrl(editorCtx, { accentColor, autoAccentColor, accentColorTop, bottomEdgeColor, currentUserId, lang, localConfigToken, localConfigTokenStatus, mappingsMap, metaInfo, navigation, portraitBasePick, posterPickedKey, setAccentColor, setAutoAccentColor, setBottomEdgeColor, setTopEdgeColor, stremioPreview, stremioPreviewUrl, titleOrigLang, tmdbKey, topEdgeColor, trendRank, trending })

  const loadCurrentItemData = createItemDataLoader(editorCtx, { currentUserId, lang, loadAbortRef, localConfigToken, localConfigTokenStatus, mdblistApiKey, navigation, setMdblistMatch, setMetaInfo, setServiceErrors, setTrendRank, tmdbKey })

  // --- Aggiornamento reattivo voto medio quando cambia ratingSources ---
  useRatingSourcesRefresh({
    ratingSources,
    metaInfo,
    setMetaInfo,
    selected: navigation.selected,
    tmdbKey,
    serverHasTmdbKey,
    mdblistApiKey,
    lang,
    defaultRegion: editorCtx.defaultRegion,
    loadAbortRef,
  })

  // Default logo globali per formato (Impostazioni · Verticale/Orizzontale):
  // in landscape vince l'override Orizzontale, altrove il flat. Null =
  // unset (auto-fit per la scala, 0 per gli offset). Usati all'apertura e
  // alla scelta logo quando il mapping non congela un valore proprio.
  const logoScaleDefaultFor = (shape: string): number | null =>
    (shape === "landscape" ? landscapeDefaults?.logoScale : undefined) ?? defaultLogoScale ?? null
  const logoOffsetDefault = (shape: string, axis: "x" | "y"): number | null => {
    const land = shape === "landscape" ? landscapeDefaults : undefined
    const flat = axis === "x" ? defaultLogoOffsetX : defaultLogoOffsetY
    return (axis === "x" ? land?.logoOffsetX : land?.logoOffsetY) ?? flat ?? null
  }

  // Fresh-title landscape init (N5): a new title (never saved, no mapping)
  // opened with defaultPosterShape landscape starts from the landscape
  // profile (`land ?? flat`, same `effectiveDefaultsForShape` rule as the
  // settings preview and the server). Data sources, region and ratingSources
  // stay shared; the flat gradient (= portrait profile, landscapeBlur is
  // separate) stays shared. Logo alignment follows the landscape profile
  // (`land ?? flat`, flat null = landscape-left auto — portraits stay
  // centered by contract). Never on the mapping branch:
  // saved per-title values always win. Called both at open (immediate UI)
  // and after load (applyLoadedSelection re-runs loadDefaultsToState, which
  // resets the flats from storage).
  const applyFreshLandscapeDefaults = () => {
    return applyFreshLandscapeDefaultsImpl(editorCtx, { landscapeDefaults })
  }

  // Shared initial artwork selection (saved-mapping restore or auto chain),
  // used by both openPosterBrowser and the language/region refresh: a refresh
  // that supersedes the open before any poster was picked must still land an
  // initial poster instead of leaving the editor empty. Mapping, preset,
  // logoDisabled, backdrop and format rules live here once — callers must not
  // duplicate them. Both the refresh and the open post-load continuation pass
  // skipDefaultsSync: rebuilding the whole editor state from storage would
  // wipe in-memory tweaks (open already synced styles beforehand, the refresh
  // must also not revert a just-changed region).
  const applyLoadedSelection = (data: ImageLists, details: { original_language: string; title?: string | null; name?: string | null }, item: SearchResult, skipDefaultsSync = false, openShapeOverride?: PosterShape, mappingOverride?: Mapping | null) => {
    return applyLoadedSelectionImpl(editorCtx, { applyFreshLandscapeDefaults, data, details, item, landscapeDefaults, titleLang, logoScaleDefaultFor, mappingOverride, mappingsMap, navigation, openShapeOverride, savedRecord: getMappingsList().find((m) => m.mediaType === item.media_type && m.tmdbId === item.id) ?? null, setTitleOrigLang, skipDefaultsSync })
  }

  // --- Rank-effect scala titolo (correzione c1) ---
  // Rank-arrival/change, ranking on/off, scope ranked↔all e switch layout
  // riallineano i SOLI auto (provenance) al Fresh EFFETTIVO (rank mostrato +
  // rankingEnabled + scope, stessa priorità del service: trendRank ?? animeRank
  // validati 1..100). Gli espliciti (scelta utente o default, anche 75/100/
  // 150/200) non si toccano mai; layout toggle/reset non promuovono un 100
  // automatico a 100 esplicito Standard. Entrambi i formati (per-shape).
  // Soppressione extra/Coming Soon (c2): con custom esplicito o pre-release
  // (extra Coming Soon del service) il rank mostrato è null — lo slider non
  // promette Fresh-100 mentre il service rende Standard. Rank ignoto/pending
  // resta null (sentinel auto / UI pending, mai falsa promessa).
  useEffect(() => {
    if (!navigation.selected || !navigation.selectedLogo) return
    if (logoScaleExplicit) return
    const animeRank = trending.mdblistAnimeList?.find((a) => a.id === navigation.selected!.id)?.rank ?? null
    const hasCustomExtra = typeof customBadge === "string" && customBadge.trim().length > 0
    const displayed = resolveLogoDisplayedRank({ trendRank, animeRank, rankingEnabled: rankingBadges, hasCustomExtra, showComingSoon: preRelease && !hasCustomExtra })
    const next = logoEffectiveAutoScale(
      navigation.selectedLogo,
      { posterLayout, posterFreshScope, posterLayoutOthers, displayedRank: displayed },
    )
    if (next !== logoScale) setLogoScale(next, { auto: true })
  }, [navigation.selected, navigation.selectedLogo, logoScaleExplicit, logoScale, trendRank, trending.mdblistAnimeList, rankingBadges, posterLayout, posterFreshScope, posterLayoutOthers, customBadge, preRelease, setLogoScale])

  const openTitleKey = navigation.selected ? `${navigation.selected.media_type}:${navigation.selected.id}` : null
  const posterManual = openTitleKey !== null && (posterPickedKey === openTitleKey || mappingsMap.has(openTitleKey))
  usePosterLocaleRefresh(editorCtx, { applyLoadedSelection, lang, titleLang, loadAbortRef, loadCurrentItemData, navigation, posterManual, previewPosterRef, selectedLogoRef, serverHasTmdbKey, setLoadingImages, tmdbKey })

  const openPosterBrowser = async (item: SearchResult, shapeOverride?: PosterShape, existingOverride?: Mapping | null): Promise<number> => {
    return openPosterBrowserImpl(editorCtx, { applyFreshLandscapeDefaults, applyLoadedSelection, existingOverride, getMappingsList, isMappingsHydrated, item, landscapeDefaults, loadAbortRef, loadCurrentItemData, logoOffsetDefault, navigation, openPosterBrowserRef, setAccentColor, setAccentColorTop, setLoadingImages, setMdblistMatch, setMetaInfo, setOpenSections, setPosterPickedKey, setTrendRank, shapeOverride, waitForMappingsHydrated })
  }
  const openPosterBrowserRef = useRef(openPosterBrowser)
  openPosterBrowserRef.current = openPosterBrowser

  useTitleDeepLink({ lang, mappingsMap, openPosterBrowserRef, t })

  const copyUrl = async () => {
    if (!(await copyText(urlPattern))) return
    setCopied(true)
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    copiedTimerRef.current = setTimeout(() => setCopied(false), 2000)
  }

  const posterActivePath = navigation.previewPoster?.file_path

  const {
    selectPoster, selectLogo, removeLogo, selectBackdrop, removeBackdrop, saveConfig: savePosterConfig,
    saveCoverOnly: saveCoverOnlyPost, saveThumbnailSettings,
  } = usePosterSave({
    selected: navigation.selected, previewPoster: navigation.previewPoster, selectedLogo: navigation.selectedLogo,
    setSelectedLogo: navigation.setSelectedLogo, setLogoAutoSelected, setPreviewPoster: navigation.setPreviewPoster, setPreviewId: navigation.setPreviewId,
    posters: navigation.posters, metaInfo, trendRank, mdblistAnimeList: trending.mdblistAnimeList,
    mappingsMap, loadMappings, logoScale, logoOffsetX, logoOffsetY,
    selectedBackdrop, setSelectedBackdrop: setSelectedBackdrop, backdropScale, backdropOffsetX, backdropOffsetY,
    setBackdropScale, setBackdropOffsetX, setBackdropOffsetY,
    globalBadges, rankingBadges, customBadge, badgeStyle, rankingBadgeStyle, extraBadgeStyle, badgeFont,
    qualityBadgeStyle, qualityGroupLayout, videoFormats,
    badgeGenre, badgeYear, badgeRating, badgeQuality, ageBadge, ageCountry, ageBadgeStyle, awardBadgeStyle,
    customRatings, ratingSources, titleRatingsMax, separateRatings, separateRatingsStyle,
    seasonalTheme,
    defaultBadgeStyle, defaultRankingBadgeStyle, defaultExtraBadgeStyle, blurEnabled, blurIntensity,
    blurFade, blurDarkness, landscapeBlur, landscapeBlurDirty, setLandscapeBlur, defaultLogoScale,
    defaultLogoOffsetX, defaultLogoOffsetY, landscapeDefaults, tintStrength, topShade, topShadeHeight,
    gradientHeight,
    defaultGlobalBadges, defaultRankingBadges, defaultBadgeGenre, defaultBadgeYear, defaultBadgeRating,
    defaultBadgeQuality, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultAwardBadgeStyle,
    defaultCustomRatings, defaultSeparateRatings, defaultBadgeFont, defaultQualityBadgeStyle,
    defaultQualityGroupLayout, defaultVideoFormats, defaultNetworkLogo, defaultNetworkLogoPosition, defaultNetworkLogoStyle,
    defaultRibbonEnabled,
    defaultLogoAnchor,
    defaultQualityAnchor,
    defaultSeparateAnchor,
    defaultTopBadgeAnchor,
    defaultExtraBadgeAnchor,
    defaultBottomAnchor,
    topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY,
    genreBadgeScale, qualityBadgeScale, networkLogoScale,
    separateBadgeScale,
    separateBadgeOffsetX, separateBadgeOffsetY,
    badgeItemTransforms,
    genreBadgeOffsetX, genreBadgeOffsetY, qualityBadgeOffsetX, qualityBadgeOffsetY,
    networkLogoOffsetX, networkLogoOffsetY,
    setGradientHeight, setBlurFade,
    rotationPosters, rotationIncludeNonClean, rotationIncludeOriginal, titleOrigLang, autoRotateClean,
    defaultAutoRotateClean,
    autoRotateCleanOverride: autoRotateCleanExplicit ? autoRotateClean : null,
    excludedPosters, accentColor, autoAccentColor, accentColorTop, logoDisabled, setLogoDisabled,
    logoText, logoFont, setLogoText, setLogoFont,
    rotationBackdrops, autoRotateBackdrop, autoRotateBackdropOverride: autoRotateBackdropExplicit ? autoRotateBackdrop : null, defaultAutoRotateBackdrop, excludedBackdrops, backdrops,
    setLogoScale, setLogoOffsetX, setLogoOffsetY, networkLogo, networkLogoPosition, networkLogoStyle, networkLogoFollowTitle,
    ribbonEnabled, lang, episodeGroupId, episodeThumbnailStills, thumbnailRotationOverride, posterShape,
    posterLayout, posterFreshScope, posterLayoutOthers,
    logoAnchor,
    qualityAnchor,
    networkFrame,
    qualityFrame,
    separateFrame,
    logoFrame,
    rankFrame,
    extraFrame,
    genreFrame,
    separateAnchor,
    topBadgeAnchor,
    extraBadgeAnchor,
    bottomAnchor,
    defaultSashOrder, logoScaleExplicit,
    portraitBaseBackdropPath, portraitBaseLogoPath, logoAutoSelected,
  })

  // Provenance della base auto: un tile scelto in griglia (l'unico percorso
  // `selectPoster`) è una scelta esplicita dell'utente e vince sulla base
  // decisa dal server — anche ri-selezionando il poster in lingua, che prima
  // restava invisibile in preview.
  const selectPosterTracked = useCallback((img: TMDBImage) => {
    if (navigation.selected) setPosterPickedKey(`${navigation.selected.media_type}:${navigation.selected.id}`)
    return selectPoster(img)
  }, [selectPoster, navigation.selected])

  // Scelta del backdrop che alimenta la base portrait 2:3 (picker in griglia).
  // Solo backdrop TMDB clean: un poster in lingua (titolo già cotto) o una base
  // custom non entrano mai in questa provenienza, quindi la catena storica
  // resta intatta. Ricliccare il path attivo torna alla base automatica.
  const selectPortraitBaseBackdrop = useCallback((img: TMDBImage) => {
    if (!navigation.selected) return
    if (img.iso_639_1 !== null || isCustomPosterUrl(img.file_path)) return
    const key = `${navigation.selected.media_type}:${navigation.selected.id}`
    setPortraitBasePick((prev) => (
      prev && prev.key === key && prev.path === img.file_path ? null : { key, path: img.file_path }
    ))
  }, [navigation.selected])

  // Shared per-title other-shape draft boundary (see src/lib/shape-draft.ts):
  // the normal Save passes its local stash explicitly (that wins inside the
  // hook); exclusion autosaves below resolve the staged other-format draft
  // here — same full-save contract, same `otherShapeStash`. Cover-only saves
  // never call this (intentional clear-customization contract, unchanged).
  const withSharedShapeStash = useSharedShapeStash<SaveConfigOverrides>({
    selected: navigation.selected,
    userId: currentUserId,
    shape: posterShape,
    readDraft: editorCtx.readShapeDraft,
  })

  const saveConfig = useCallback(async (overrides?: SaveConfigOverrides) => {
    return await savePosterConfig(withSharedShapeStash(overrides ?? {}))
  }, [savePosterConfig, withSharedShapeStash])

  const saveCoverOnly = useCallback(async () => {
    return saveCoverOnlyImpl(editorCtx, { editorCtx, mappingsMap, navigation, saveCoverOnlyPost, setAccentColor, setAccentColorTop })
  }, [saveCoverOnlyPost, editorCtx, navigation, mappingsMap, setAccentColor])

  const autoSaveExcludedPosters = useCallback(async (nextExcluded: string[], nextRotationPosters?: string[], nextPreviewPoster?: TMDBImage) => {
    await savePosterConfig(withSharedShapeStash({
      excludedPosters: nextExcluded,
      rotationPosters: nextRotationPosters ?? rotationPosters,
      previewPoster: nextPreviewPoster,
      silent: true,
    }))
  }, [savePosterConfig, withSharedShapeStash, rotationPosters])

  const autoSaveExcludedBackdrops = useCallback(async (nextExcluded: string[], nextRotationBackdrops?: string[], nextBackdrop?: TMDBImage | null) => {
    await savePosterConfig(withSharedShapeStash({
      excludedBackdrops: nextExcluded,
      rotationBackdrops: nextRotationBackdrops ?? rotationBackdrops,
      ...(nextBackdrop !== undefined ? { selectedBackdrop: nextBackdrop } : {}),
      silent: true,
    }))
  }, [savePosterConfig, withSharedShapeStash, rotationBackdrops])

  // Prefetch hover sui risultati di ricerca — implementazione in
  // usePrefetchTitle.ts (stesse deps, stessa identità del callback).
  const prefetchTitle = usePrefetchTitle({ tmdbKey, serverHasTmdbKey, lang, titleLang, defaultRegion: editorCtx.defaultRegion })

  // Leaving the editor cancels the in-flight title load and invalidates it, so
  // late responses cannot repopulate the cleared state. The navigation methods
  // below are stable callbacks, hence this wrapper is stable too.
  const navIncrementFetchId = navigation.incrementFetchId
  const navGoHome = navigation.goHome
  const goHomeAbort = useCallback(() => {
    loadAbortRef.current?.abort()
    navIncrementFetchId()
    // The guarded finally of the cancelled load no longer clears the spinner.
    setLoadingImages(false)
    navGoHome()
  }, [navIncrementFetchId, navGoHome])

  return useMemo(() => ({
    selected: navigation.selected, setSelected: navigation.setSelected,
    view: navigation.view, setView: navigation.setView as React.Dispatch<React.SetStateAction<ViewType>>,
    router: navigation.router,
    posters: navigation.posters, loadingImages,
    previewPoster: navigation.previewPoster, setPreviewPoster: navigation.setPreviewPoster,
    selectedLogo: navigation.selectedLogo, setSelectedLogo: navigation.setSelectedLogo,
    logos: navigation.logos, titleOrigLang,
    posterActivePath: posterActivePath ?? null,
    portraitBaseBackdropPath,
    portraitBasePickable,
    selectPortraitBaseBackdrop,
    previewUrl, stremioPreview, setStremioPreview, stremioPreviewUrl, urlPattern, urlPatternImdb, urlPatternAuto, urlPatternNuvio, urlPatternNuvioImdb, urlPatternNuvioAuto, lang,
    openSections, toggleSection: (key: string) => setOpenSections((prev) => ({ ...prev, [key]: !(prev[key] ?? true) })),
    posterScrollRef, posterScrollInfo, setPosterScrollInfo,
    selectPoster: selectPosterTracked, selectLogo, removeLogo,
    logoBounds,
    selectBackdrop, removeBackdrop,
    trendRank,
    mdblistMatch,
    imdbTop250,
    metaInfo,
    previewId: navigation.previewId, setPreviewId: navigation.setPreviewId,
    saveConfig, saveCoverOnly, saveThumbnailSettings, removeMapping, mappingsMap,
    goHome: goHomeAbort, sourceView: navigation.sourceView, reopenTitle: () => { if (navigation.selected) void openPosterBrowserRef.current(navigation.selected) }, navigateToPoster: (item: SearchResult, source?: string, originatingListName?: string | null, seasonalKeywords?: { halloween?: readonly string[]; christmas?: readonly string[] } | null) => { navigation.navigateToPoster(item, source, originatingListName, seasonalKeywords); openPosterBrowserRef.current(item) },
    refreshLists: trending.refreshLists, loadPlatform: trending.loadPlatform,
    tmdbKey, setQuery: search.setQuery, doSearch: search.doSearch, loadMore: search.loadMore, loadMoreFiltered: search.loadMoreFiltered, retryFailed: search.retryFailed, failedPage: search.failedPage, hasSearched: search.hasSearched,
    titleOf, yearOf, posterUrl,
    trending: trending.trending, trendingError: trending.trendingError, trendingStatus: trending.trendingStatus, trendingUpdatedAt: trending.trendingUpdatedAt, streamingCharts: trending.streamingCharts, platformErrors: trending.platformErrors, mdblistAnimeList: trending.mdblistAnimeList, animeStatus: trending.animeStatus, animeSource: trending.animeSource, animeUpdatedAt: trending.animeUpdatedAt, refreshNonce: trending.refreshNonce,
    STREAMING_PLATFORMS, loadMappings,
    query: search.query, results: search.results, searching: search.searching, error: search.error, setError: search.setError, totalResults: search.totalResults, totalPages: search.totalPages, searchPage: search.searchPage, recentSearches: search.recentSearches, mappings, allMappings,

    settingsRef, langRef,
    setLangOpen, langOpen, pickLang,
    settingsOpen, setSettingsOpen,
    showLangPicker, setShowLangPicker,
    tmdbKeyInput, setTmdbKeyInput,
    showKey, setShowKey, setTmdbKey,
    serverHasTmdbKey,
    keyStateReady,
    instanceHasTmdbKey,
    instanceHasMdblistKey,
    instanceHasOmdbKey,
    refreshInstanceKeyPresence,
    serverKeyStatus,
    currentUserId,
    mdblistApiKey, setMdblistApiKey: setMdblistApiKeyFn,
    tvdbApiKey, setTvdbApiKey: setTvdbApiKeyFn,
    exportData, importData, removeRecentSearch: search.removeRecentSearch, clearRecentSearches: search.clearRecentSearches,
    copyUrl, copied,
    accentColor, autoAccentColor, setAccentColor, accentColorTop, setAccentColorTop,
    topEdgeColor, bottomEdgeColor,
    autoSaveExcludedPosters,
    autoSaveExcludedBackdrops,
    prefetchTitle,
    theme, setTheme,
    uiAccent, setUiAccent,
    serviceErrors, setServiceErrors,
    hasNetflixRank,
    customCatalogs, setCustomCatalogs, addCustomCatalog, removeCustomCatalog, toggleCustomCatalog, catalogsSyncNonce, waitForCatalogSync,
    disabledCatalogIds, setDisabledCatalogIds, toggleBuiltinCatalog,
    homeDisabledCatalogIds, setHomeDisabledCatalogIds, toggleCatalogHome,
    catalogOrder, setCatalogOrder, moveCatalog,
    catalogRenames, setCatalogRenames, renameCatalog, resetCatalogNames, resetCatalogOrder, resetDefaultLists,
    catalogShowEmojis, setCatalogShowEmojis,
    hideUnreleasedMovies, setHideUnreleasedMovies,
    catalogShapes, setCatalogShapes, setCatalogShape, resetCatalogShapes,
    catalogLayouts, setCatalogLayout, resetCatalogLayouts,
    seasonalHalloweenKeywords, setSeasonalHalloweenKeywords,
    seasonalChristmasKeywords, setSeasonalChristmasKeywords, resetSeasonalKeywords,
    streamingSelections, setStreamingSelections, addStreamingSelection, addStreamingSelections,
    removeStreamingSelection, removeStreamingSelections, removeCustomCatalogs, toggleStreamingSelection,
    toggleStreamingSection,
    rankingSourceMovie, rankingSourceSeries, rankingSourceStatus, setRankingSource, rankSourceNonce, refreshCurrentRank,
    localConfigToken, localConfigTokenStatus,
    t,
  // eslint-disable-next-line react-hooks/exhaustive-deps -- context value deps intentionally stable to prevent re-render cascades
  }), [
    navigation.selected, navigation.view, navigation.posters, loadingImages, navigation.previewPoster, navigation.selectedLogo,
    navigation.logos, titleOrigLang, posterActivePath, previewUrl, stremioPreview, stremioPreviewUrl, urlPattern, lang,
    openSections, posterScrollInfo, logoBounds,
    trendRank, mdblistMatch, imdbTop250, metaInfo, navigation.previewId,
    selectPosterTracked, selectLogo, saveConfig, saveCoverOnly, removeLogo, goHomeAbort,
    portraitBaseBackdropPath, portraitBasePickable, selectPortraitBaseBackdrop,
    mappingsMap, tmdbKey, search.query, search.results, search.searching, search.totalResults, search.totalPages, search.searchPage, search.recentSearches, search.clearRecentSearches,
    search.doSearch, search.loadMore, search.loadMoreFiltered, search.retryFailed, search.failedPage, search.hasSearched, search.error,
    mappings,
    allMappings,
    langOpen, settingsOpen, showLangPicker,
    tmdbKeyInput, showKey, copied, mdblistApiKey, tvdbApiKey,
    serverHasTmdbKey,
    keyStateReady,
    instanceHasTmdbKey,
    instanceHasMdblistKey,
    instanceHasOmdbKey,
    refreshInstanceKeyPresence,
    serverKeyStatus,
    currentUserId,
    accentColor, autoAccentColor, setAccentColor, accentColorTop,
    topEdgeColor, bottomEdgeColor, autoSaveExcludedPosters, autoSaveExcludedBackdrops, prefetchTitle,
    trending.trending, trending.trendingError, trending.trendingStatus, trending.trendingUpdatedAt, trending.streamingCharts, trending.platformErrors, trending.mdblistAnimeList, trending.animeStatus, trending.animeSource, trending.animeUpdatedAt, trending.refreshNonce,
    trending.refreshLists, trending.loadPlatform,
    theme, uiAccent, serviceErrors, hasNetflixRank,
    customCatalogs, disabledCatalogIds, homeDisabledCatalogIds, catalogOrder, catalogRenames, catalogShapes, catalogLayouts,
    catalogShowEmojis, hideUnreleasedMovies, seasonalHalloweenKeywords, seasonalChristmasKeywords,
    streamingSelections,
    rankingSourceMovie, rankingSourceSeries, rankSourceNonce, catalogsSyncNonce, waitForCatalogSync, localConfigToken,
    localConfigTokenStatus,
  ])
}
