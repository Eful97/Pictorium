"use client"

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo, useSyncExternalStore } from "react"
import type { SearchResult, TMDBImage, Mapping, PosterShape } from "./types"
import { resolvePreviewFrameParam } from "./badge-frame"
import { effectiveShapeDefaultAge, effectiveShapeDefaultAwardMode } from "./poster-layout-resolve"
import { resolveEffectiveSeasonalTheme } from "./seasonal-theme"
import { posterUrl, titleOf, yearOf, STREAMING_PLATFORMS, mergeImageLists, isCustomPosterUrl, type ImageLists } from "./utils"
export { mergeImageLists } from "./utils";
import { matchTMDBStudios } from "./badge-labels"
import { setLang as setI18nLang, createT, isDictionaryLoaded } from "./i18n"
import { loadLanguage } from "./i18n-loader"
import { isSupportedUiLang, getRegionDef, defaultRegionForLang, contentLanguageForUiLang } from "./regions"
import type { EnrichedAnimeItem } from "./validation"
import { http, userFetch } from "./http"
import { syncUiLangDefault } from "./save-defaults"
import { currentPathUuid, fetchWithUserAuthRetry, userAuthHeaders, USER_UNLOCK_EVENT } from "./user-token"
import { copyText } from "./clipboard"
import { useAutoRootColors } from "./useAutoRootColors"
import { useRatingSourcesRefresh } from "./useRatingSourcesRefresh"
import { buildPreviewUrl } from "./poster-url"
import { selectBestLogo, logoEffectiveAutoScale, resolveLogoDisplayedRank } from "./logo-selection"
import { useTrending } from "./useTrending"
import { useSearch } from "./useSearch"
import { useNavigation } from "./useNavigation"
import { useMappingsStore } from "./useMappingsStore"
import { usePosterEditor, PosterEditorProvider } from "./contexts/PosterEditorContext"
import { usePosterSave, type SaveConfigOverrides } from "./usePosterSave"
import { useSharedShapeStash } from "./shape-draft"
import { usePrefetchTitle } from "./usePrefetchTitle"
import { adjustGradientForPosterChange } from "./gradient-presets"
import { computeLogoOffsetBounds, PORTRAIT_LOGO_MAX_HEIGHT_PCT, PORTRAIT_LOGO_TOP_OFFSET, LANDSCAPE_LOGO_MAX_WIDTH_PCT, LANDSCAPE_LOGO_MAX_HEIGHT_PCT, LANDSCAPE_LOGO_BOTTOM_MARGIN_PCT, LANDSCAPE_LOGO_TOP_OFFSET } from "./logo-layout"
import { LAND_W, LAND_H } from "./constants"
import { useOutsideDismiss } from "./useOutsideDismiss"
import { type AggregatedRatings } from "./ratings"
import { computeVote } from "./rating-weights"
import { SearchProvider } from "./contexts/SearchContext"
import { SettingsProvider } from "./contexts/SettingsContext"
import { TranslationProvider } from "./contexts/TranslationContext"
import { MetaInfoProvider } from "./contexts/MetaInfoContext"
import { MappingsProvider } from "./contexts/MappingsContext"
import { useCustomCatalogs } from "./useCustomCatalogs"
import { useRankingSources } from "./useRankingSources"
import { resolveAutoWordmark, sanitizeLogoText } from "./text-logo"
import { useLocalConfigToken } from "./useLocalConfigToken"
import { slotsReferencingCustom, shouldApplyRankRefresh } from "./ranking-source"
import { migrateLegacyStorage } from "./storage-migration"
import { writePersonalDeviceKey } from "./device-keys"
import type { ViewType, MetaInfo, PictoriumCtx } from "./context-types"
import { buildUrlPatterns } from "./pictorium-context/url-patterns"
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

  const [lang, setLang] = useState("it")
  const t = useMemo(() => createT(lang), [lang])
  const [tmdbKey, setTmdbKeyState] = useState("")
  // True se l'istanza ha una chiave TMDB env (booleano pubblico da
  // /api/defaults): la home funziona anche senza chiave nel browser.
  // Chiave TMDB env d'istanza (booleano pubblico da /api/defaults), separata
  // da quella del namespace: l'effettivo è l'OR dei due (vedi sotto) così la
  // rimozione della chiave profilo riazzera il flag invece di restare latchato.
  const [instanceHasTmdbKey, setInstanceHasTmdbKey] = useState(false)
  // Presenza MDBList lato istanza (store d'istanza o env): serve solo a
  // omettere `mdblist_key` dal template, MAI a mettere valori nel client.
  const [instanceHasMdblistKey, setInstanceHasMdblistKey] = useState(false)
  // Namespace utente (multi-user): uuid dal path /u/<uuid> (o ?u=). Mai
  // catturato una volta sola: back/forward e navigazioni SPA che riusano
  // l'albero lascerebbero lo stato stantio (listener post-unlock mai
  // riattaccati, template AIO sull'uuid sbagliato) — si risincronizza a ogni
  // unlock e a ogni popstate.
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => currentPathUuid())
  useEffect(() => {
    const syncPathUser = () => {
      const id = currentPathUuid()
      setCurrentUserId((prev) => (prev === id ? prev : id))
    }
    syncPathUser()
    window.addEventListener(USER_UNLOCK_EVENT, syncPathUser)
    window.addEventListener("popstate", syncPathUser)
    return () => {
      window.removeEventListener(USER_UNLOCK_EVENT, syncPathUser)
      window.removeEventListener("popstate", syncPathUser)
    }
  }, [])
  // Presenza chiavi server-side del namespace (solo booleani, mai valori):
  // con token valido, il template AIO omette le chiavi (le risolve il server).
  const [serverKeyStatus, setServerKeyStatus] = useState<{ tmdb: boolean; mdblist: boolean; tvdb: boolean } | null>(null)
  useEffect(() => {
    if (!currentUserId) return
    let cancelled = false
    const load = () => {
      // Secret oppure password (di memoria): senza credenziale niente status.
      const headers = userAuthHeaders(currentUserId)
      if (Object.keys(headers).length === 0) {
        if (!cancelled) setServerKeyStatus(null)
        return
      }
      // Retry anti secret-stantio: un secret marcio in storage oscurerebbe la
      // password fresca e il gate poster (serverHasTmdbKey) resterebbe chiuso
      // fino al refresh — mentre gli altri loader (chiavi, identity) si
      // riprendevano da soli. Stesso idioma di UserKeysSection.
      fetchWithUserAuthRetry(currentUserId, `/api/users/${currentUserId}/keys`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (cancelled || !d) return
          setServerKeyStatus({ tmdb: d.tmdb === true, mdblist: d.mdblist === true, tvdb: d.tvdb === true })
        })
        .catch(() => null)
    }
    load()
    window.addEventListener(USER_UNLOCK_EVENT, load)
    return () => {
      cancelled = true
      window.removeEventListener(USER_UNLOCK_EVENT, load)
    }
  }, [currentUserId])
  // Chiave TMDB di sessione = env d'istanza OPPURE namespace: con una
  // chiave profilo salvata, ricerca/trending/hero partono anche senza chiave
  // nel browser (il server la risolve da `?u=`). Derivato (non latchato) così
  // rimozione chiave / forget dello spazio spengono davvero i gate.
  const serverHasTmdbKey = instanceHasTmdbKey || serverKeyStatus?.tmdb === true
  const [mdblistApiKey, setMdblistApiKey] = useState("")
  const [tvdbApiKey, setTvdbApiKey] = useState("")
  const [tmdbKeyInput, setTmdbKeyInput] = useState("")
  const [showKey, setShowKey] = useState(false)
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
  const keyInit = useRef(false)
  const langInit = useRef(false)
  // Serialize language commits (init + picker): only the last successfully
  // resolved request applies lang/global/storage/region.
  const langRequestRef = useRef(0)
  // StrictMode runs setup -> cleanup -> setup on mount: the flag must be
  // re-armed by every setup, otherwise the interim cleanup leaves it false
  // and the remounted init load is dropped. No request-nonce bump here: every
  // language continuation already checks this flag first, init runs add their
  // own per-run cancelled flag, and a full remount allocates fresh refs — so
  // falsifying the flag invalidates all pendings on unmount by itself.
  // (Bumping the nonce in a cleanup also trips react-hooks/exhaustive-deps,
  // which flags ref reads inside cleanups as potentially stale values.)
  const langMountedRef = useRef(false)
  useEffect(() => {
    langMountedRef.current = true
    return () => {
      langMountedRef.current = false
    }
  }, [])

  const navigation = useNavigation()
  const editorCtx = usePosterEditor()
  // Live mirror of the editor default region for delayed language commits:
  // their closures capture the render-time editor object, so without this
  // the commit would derive (and overwrite) from a stale region.
  const defaultRegionLiveRef = useRef(editorCtx.defaultRegion)
  defaultRegionLiveRef.current = editorCtx.defaultRegion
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
    catalogShapes,
    setCatalogShapes,
    setCatalogShape,
    resetCatalogShapes,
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

  // Signed device config for namespace-less spaces (null otherwise).
  // Opt-in streaming selections travel when defined — even explicit `[]` —
  // so a cleared device wins over the namespace fill (same absent-vs-explicit
  // boundary as the space-wide exclusions below).
  const { token: localConfigToken, status: localConfigTokenStatus } =
    useLocalConfigToken({ customCatalogs, rankingSourceMovie, rankingSourceSeries, catalogShapes, catalogShowEmojis, seasonalHalloweenKeywords, seasonalChristmasKeywords, disabledContentTags: editorCtx.defaultDisabledContentTags, disabledNetworks: editorCtx.defaultDisabledNetworks, watchProviders: editorCtx.defaultWatchProviders, watchRegion: editorCtx.defaultWatchRegion, lang, ...(streamingSelections !== undefined ? { streamingSelections } : {}) })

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
  const { mappings, mappingsMap, loadMappings, removeMapping, exportData, importData, isMappingsHydrated, getMappingsList, waitForMappingsHydrated } = useMappingsStore()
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
    separateRatings, 
    separateRatingsStyle, 
    posterLayout, 
    posterFreshScope, 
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
    logoAnchor,
    qualityAnchor,
    networkFrame,
    qualityFrame,
    separateFrame,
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
    defaultDisableCleanPosters,
    defaultPortraitBackdropFallback,
    defaultAutoWordmark,
    defaultUppercaseBottom,
    defaultUppercaseTop,
    defaultSepColor,
    defaultNetworkLogo,
    defaultNetworkLogoPosition,
    defaultLogoAnchor,
    defaultQualityAnchor,
    defaultSeparateAnchor,
    defaultTopBadgeAnchor,
    defaultExtraBadgeAnchor,
    defaultBottomAnchor,
    defaultNetworkLogoFollowTitle,
    defaultPreRelease,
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
    backdrops, setBackdrops,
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
    autoRotateBackdrop, 
    excludedBackdrops, 
    // Episode Group
    episodeGroupId, 
    // Per-episode still overrides (title mapping state)
    episodeThumbnailStills, 
    // Per-title daily still rotation override (null = inherit the space default)
    thumbnailRotationOverride, 
  } = editorCtx

  // Modalità template AIO/Custom: per gli spazi utente default "follow"
  // (Segui il mio spazio), altrove "fixed" (comportamento attuale). Se lo
  // spazio compare dopo (unlock/query) e l'utente non ha scelto, passa a follow.
  const [linkMode, setLinkMode] = useState<"follow" | "fixed">(() => (currentUserId ? "follow" : "fixed"))
  const linkModeTouchedRef = useRef(false)
  useEffect(() => {
    if (currentUserId && !linkModeTouchedRef.current) setLinkMode("follow")
  }, [currentUserId])
  const setLinkModeTracked = useCallback((v: React.SetStateAction<"follow" | "fixed">) => {
    linkModeTouchedRef.current = true
    setLinkMode(v)
  }, [])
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
  const [showLangPicker, setShowLangPicker] = useState(false)
  const [previewUrl, setPreviewUrl] = useState("")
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
  const [stremioPreview, setStremioPreview] = useState(false)
  const [stremioPreviewUrl, setStremioPreviewUrl] = useState<string | null>(null)
  const [imdbTop250, setImdbTop250] = useState(false)
  const [accentColor, setAccentColor] = useState<string | null>(null)
  const [autoAccentColor, setAutoAccentColor] = useState<string | null>(null)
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

  // Auto-resolve IMDb Top 250 membership.
  // Guard di race: se metaInfo.imdb_id cambia mentre una fetch è in flight,
  // la risposta stale per l'id precedente NON deve sovrascrivere lo stato
  // corrente. fetchIdRef traccia quale id è quello "attivo"; l'AbortController
  // cancella fisicamente la richiesta precedente.
  const fetchIdRef = useRef<string | null>(null)
  // Absolute Cinema = rank 1..100 only (limit=100); the flag stays named
  // imdbTop250 for minimal diff (see imdb-top250.ts: Top100 eligibility).
  // Fail-closed positive evidence: only an explicit `inTop100: true` from
  // this limit=100 caller sets the badge — a missing field (unknown/error)
  // or a bare `inTop250` must never resurrect the Top250 badge here.
  useEffect(() => {
    const imdbId = metaInfo.imdb_id
    if (!imdbId) { fetchIdRef.current = null; setImdbTop250(false); return }
    fetchIdRef.current = imdbId
    const ac = new AbortController()
    fetch(`/api/imdb-top250?imdbId=${encodeURIComponent(imdbId)}&limit=100`, { signal: ac.signal })
      .then((r) => r.json())
      .then((d) => {
        if (fetchIdRef.current === imdbId) setImdbTop250(d.inTop100 === true)
      })
      .catch(() => {
        if (ac.signal.aborted || fetchIdRef.current !== imdbId) return
        setImdbTop250(false)
      })
    return () => { ac.abort(); if (fetchIdRef.current === imdbId) fetchIdRef.current = null }
  }, [metaInfo.imdb_id])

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

  const logoBounds = useMemo(() => {
    if (!navigation.previewPoster || !navigation.selectedLogo) return { minX: -500, maxX: 500, minY: -500, maxY: 500 }
    // Stessi vincoli del server (poster-service): in landscape il canvas è
    // 16:9 col fondo logo in linea col badge genere (vedi costanti in
    // logo-layout.ts), con l'allineamento corrente.
    const isLandscapeShape = posterShape === "landscape"
    return computeLogoOffsetBounds({
      posterW: isLandscapeShape ? LAND_W : (navigation.previewPoster.width || 1000),
      posterH: isLandscapeShape ? LAND_H : (navigation.previewPoster.height || 1500),
      logoW: navigation.selectedLogo.width || 1,
      logoH: navigation.selectedLogo.height || 1,
      logoScale,
      hasBadges,
      align: isLandscapeShape ? logoAlign : "center",
      anchor: logoAnchor,
      // Stessi vincoli del server: margine 12% col badge genere (0.10 storico
      // senza), altrimenti i bound degli slider mentono sul render finale.
      ...(hasBadges ? { bottomMarginPct: 12 } : {}),
      ...(isLandscapeShape
        ? { maxWidthPct: LANDSCAPE_LOGO_MAX_WIDTH_PCT, maxHeightPct: LANDSCAPE_LOGO_MAX_HEIGHT_PCT, bottomMarginPct: LANDSCAPE_LOGO_BOTTOM_MARGIN_PCT, topOffset: LANDSCAPE_LOGO_TOP_OFFSET }
        : { maxHeightPct: PORTRAIT_LOGO_MAX_HEIGHT_PCT, topOffset: PORTRAIT_LOGO_TOP_OFFSET }),
    })
  }, [navigation.previewPoster, navigation.selectedLogo, logoScale, hasBadges, posterShape, logoAlign, logoAnchor])

  // (Custom catalogs, ranking sources and device token are declared above,
  // before useTrending, so the Top 20 scope threads into the trending fetch.)

  // Targeted trendRank refresh for the current item (after a ranking save):
  // same endpoint and params as the item loader, without reloading
  // details/images. Superseded calls resolve stale via the generation guard;
  // a title/user switch mid-flight drops the write via the context guard.
  const rankRefreshRef = useRef(0)
  const rankCtxRef = useRef({ key: "", user: null as string | null })
  rankCtxRef.current = {
    key: navigation.selected ? `${navigation.selected.media_type}:${navigation.selected.id}` : "",
    user: currentUserId,
  }
  const refreshCurrentRank = useCallback(() => {
    const item = navigation.selected
    if (!item || (!tmdbKey && !serverHasTmdbKey)) return
    // Token suspend/error: never resolve through the empty namespace while a
    // device selection is pending or failed (silent JW). The persistence
    // effect refires on status transitions.
    if (localConfigTokenStatus === "pending") return
    if (localConfigTokenStatus === "error") {
      setTrendRank(null)
      return
    }
    const gen = ++rankRefreshRef.current
    const fired = { gen, key: `${item.media_type}:${item.id}`, user: currentUserId }
    const regionLang = getRegionDef(editorCtx.defaultRegion).lang
    const userParam = currentUserId ? `&u=${encodeURIComponent(currentUserId)}` : ""
    const configParam = localConfigToken ? `&config=${encodeURIComponent(localConfigToken)}` : ""
    http<{ rank: number | null }>(
      `/api/trending/rank?type=${item.media_type}&id=${item.id}&api_key=${encodeURIComponent(tmdbKey)}&region=${encodeURIComponent(editorCtx.defaultRegion)}&lang=${encodeURIComponent(regionLang)}${userParam}${configParam}`,
      { timeout: 15000, cache: "no-store" },
    ).then(
      (d) => {
        if (!shouldApplyRankRefresh(fired, { gen: rankRefreshRef.current, ...rankCtxRef.current })) return
        setTrendRank(d?.rank ?? null)
      },
      () => {
        if (!shouldApplyRankRefresh(fired, { gen: rankRefreshRef.current, ...rankCtxRef.current })) return
        setTrendRank(null)
      },
    )
  }, [navigation.selected, tmdbKey, serverHasTmdbKey, editorCtx.defaultRegion, currentUserId, localConfigToken, localConfigTokenStatus])

  // Rank follows catalog persistence: any acknowledged ranking or custom
  // save refetches trendRank for the open title (same title, same user).
  // The callback identity is intentionally out of deps (ref-indirection):
  // it renews on every title/key/region switch while the loader already
  // fetches rank there — depending on it would double-fetch on navigation.
  const refreshRankRef = useRef(refreshCurrentRank)
  refreshRankRef.current = refreshCurrentRank
  useEffect(() => {
    refreshRankRef.current()
  }, [catalogsSyncNonce, rankSourceNonce, localConfigTokenStatus])

  // Deleting a custom can never drive Top 20 again: clear the raw reference
  // in slots pointing at it, so a same-id reimport can not resurrect a stale
  // selection. Disabling alone keeps the raw value (re-enable restores it).
  const removeCustomCatalog = useCallback(async (id: string) => {
    removeCustomCatalogBase(id)
    const jobs = slotsReferencingCustom(rankingSourceMovie, rankingSourceSeries, id).map((slot) =>
      setRankingSource(slot, ""),
    )
    await Promise.all(jobs)
  }, [removeCustomCatalogBase, rankingSourceMovie, rankingSourceSeries, setRankingSource])

  // "Ripristina liste predefinite": factory restore of the two general
  // JustWatch Top 20 lists only. Catalog slice (disabled/home/order/
  // renames) resets synchronously via the hook; both ranking slots return
  // to factory charts (`""`) through the existing ranking PUT chain while
  // the imported custom lists stay available. Never auto-fires: the manager
  // reset button calls this only after an explicit two-step confirmation.
  const resetDefaultLists = useCallback(async () => {
    resetDefaultCatalogs()
    await Promise.all([
      setRankingSource("movie", ""),
      setRankingSource("series", ""),
    ])
  }, [resetDefaultCatalogs, setRankingSource])

  const setTmdbKey = useCallback((val: string) => {
    setTmdbKeyState(val)
    setTmdbKeyInput(val)
    // Explicit user edit: stamp personal provenance for future export. Empty clears.
    try { writePersonalDeviceKey(localStorage, "tmdb", val) } catch { /* localStorage unavailable */ }
  }, [])

  const setMdblistApiKeyFn = useCallback((val: string) => {
    setMdblistApiKey(val)
    try { writePersonalDeviceKey(localStorage, "mdblist", val) } catch { /* localStorage unavailable */ }
  }, [])

  const setTvdbApiKeyFn = useCallback((val: string) => {
    setTvdbApiKey(val)
    try { writePersonalDeviceKey(localStorage, "tvdb", val) } catch { /* localStorage unavailable */ }
  }, [])

  useEffect(() => {
    if (keyInit.current) return
    keyInit.current = true
    const savedTmdb = safeGetItem("tmdb_key") || ""
    setTmdbKeyState(savedTmdb)
    setTmdbKeyInput(savedTmdb)
    const savedMdblist = safeGetItem("mdblist_key") || ""
    setMdblistApiKey(savedMdblist)
    const savedTvdb = safeGetItem("tvdb_key") || ""
    setTvdbApiKey(savedTvdb)
    const savedTheme = safeGetItem("pictorium_theme")
    if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme)

    // Instance keys: memory only, NEVER localStorage. Persisting here would
    // label an operator key as a device key and a future export would leak it
    // (fail-closed provenance, see device-keys.ts). In-memory state is enough:
    // the server still resolves via its instance fallback.
    // userFetch: su path /u/<uuid> legge i defaults del namespace (token da storage).
    userFetch("/api/defaults")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.hasInstanceKeys?.tmdbKey) setInstanceHasTmdbKey(true)
        if (data?.hasInstanceKeys?.mdblistKey) setInstanceHasMdblistKey(true)
        if (!data?.serverKeys) return
        const { tmdbKey, mdblistApiKey: mdblistKey, tvdbApiKey: tvdbKey } = data.serverKeys
        if (!savedTmdb && tmdbKey) {
          setTmdbKeyState(tmdbKey)
          setTmdbKeyInput(tmdbKey)
        }
        if (!savedMdblist && mdblistKey) {
          setMdblistApiKey(mdblistKey)
        }
        if (!savedTvdb && tvdbKey) {
          setTvdbApiKey(tvdbKey)
        }
      })
      .catch(() => {
        /* ignore network errors on init */
      })
  }, [safeGetItem])

  // Presence refresh after an instance-keys save (Settings → Data): the same
  // /api/defaults signal the init load reads, so env + encrypted store stay
  // combined and a cleared store key with an env fallback does not flip the
  // gate off. Only booleans enter state; values are never requested.
  const refreshInstanceKeyPresence = useCallback(async () => {
    try {
      const res = await userFetch("/api/defaults", { cache: "no-store" })
      if (!res.ok) return
      const data = (await res.json().catch(() => null)) as
        | { hasInstanceKeys?: { tmdbKey?: boolean; mdblistKey?: boolean } }
        | null
      if (!data?.hasInstanceKeys) return
      setInstanceHasTmdbKey(data.hasInstanceKeys.tmdbKey === true)
      setInstanceHasMdblistKey(data.hasInstanceKeys.mdblistKey === true)
    } catch {
      /* best-effort: the save already succeeded, presence is advisory */
    }
  }, [])

  useEffect(() => {
    safeSetItem("pictorium_theme", theme)
  }, [theme, safeSetItem])

  useEffect(() => {
    if (langInit.current) return
    langInit.current = true
    const saved = safeGetItem("preferred_lang")
    // Only supported UI languages (SUPPORTED_UI_LANGS, including chart-less
    // ones like `vi`); a legacy value (zh/ru from the old picker) re-shows
    // the picker.
    if (!saved || !isSupportedUiLang(saved)) {
      setShowLangPicker(true)
      return
    }
    const code = saved.toLowerCase()
    // Dictionary ready: commit immediately. Otherwise the dict loads before
    // the commit (no optimistic language with fallback labels).
    if (isDictionaryLoaded(code)) {
      setLang(code)
      setI18nLang(code)
      return
    }
    const id = ++langRequestRef.current
    let cancelled = false
    void loadLanguage(code).then(
      () => {
        if (cancelled || !langMountedRef.current || langRequestRef.current !== id) return
        setLang(code)
        setI18nLang(code)
      },
      () => {
        if (cancelled || !langMountedRef.current || langRequestRef.current !== id) return
        // Keep the active language; re-show the picker so the user can
        // choose/retry instead of sitting on a stale claimed language.
        setShowLangPicker(true)
      },
    )
    return () => {
      // Drop this run's continuations and let a remount (e.g. the second
      // StrictMode setup) retry the init instead of hitting the guard above.
      // No request-nonce bump here: falsifying the mounted flag already
      // invalidates pending requests on unmount.
      cancelled = true
      langInit.current = false
    }
  }, [safeGetItem])

  const pickLang = (l: string) => {
    if (!isSupportedUiLang(l)) return
    const code = l.toLowerCase()
    // Snapshot the default region at request time: the wizard picks the chart
    // region right after the language while the dictionary is still loading.
    // A manual change in between must survive the delayed commit.
    const requestedRegion = editorCtx.defaultRegion
    const commit = () => {
      setLang(code)
      setI18nLang(code)
      safeSetItem("preferred_lang", code)
      void syncUiLangDefault(code)
      // A manual region change since the request wins over the language
      // default: skip only the region write, lang/global/storage still commit.
      if (defaultRegionLiveRef.current !== requestedRegion) return
      const matchingRegion = defaultRegionForLang(code, requestedRegion)
      if (matchingRegion) {
        editorCtx.setDefaultRegion(matchingRegion)
        editorCtx.setRegion(matchingRegion)
      }
    }
    if (isDictionaryLoaded(code)) {
      // Invalidate pending loads: this latest commit wins.
      langRequestRef.current++
      commit()
      return
    }
    const id = ++langRequestRef.current
    void loadLanguage(code).then(
      () => {
        if (!langMountedRef.current || langRequestRef.current !== id) return
        commit()
      },
      () => {
        // No commit: the active language stays consistent, retry stays possible.
      },
    )
  }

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
    return buildUrlPatterns(editorCtx, { currentUserId, instanceHasMdblistKey, instanceHasTmdbKey, landscapeDefaults, lang, linkMode, localConfigToken, mdblistApiKey, previewId: navigation.previewId, serverKeyStatus, tmdbKey })
    }, [defaultBadgeOverflow, defaultUppercaseBottom, defaultUppercaseTop, defaultSepColor, globalBadges,rankingBadges, badgeGenre, badgeYear, badgeRating, badgeQuality, qualityBadgeStyle, qualityGroupLayout, awardBadgeStyle, defaultAwardBadgeStyle, customRatings, ratingSources, separateRatings, separateRatingsStyle, posterLayout, posterFreshScope, defaultPosterLayout, defaultPosterFreshScope, networkLogo, networkLogoPosition, logoAnchor, qualityAnchor, separateAnchor, topBadgeAnchor, extraBadgeAnchor, bottomAnchor, networkLogoFollowTitle, preRelease, ribbonSide, ribbonEnabled, posterShape, logoAlign, gradientHeight, blurIntensity, blurFade, blurDarkness, blurEnabled, landscapeBlur, landscapeDefaults, tintStrength, topShade, topShadeHeight, badgeStyle, rankingBadgeStyle, extraBadgeStyle, badgeFont, topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, genreBadgeScale, qualityBadgeScale, networkLogoScale, separateBadgeScale, separateBadgeOffsetX, separateBadgeOffsetY, genreBadgeOffsetX, genreBadgeOffsetY, qualityBadgeOffsetX, qualityBadgeOffsetY, networkLogoOffsetX, networkLogoOffsetY, tmdbKey, lang, mdblistApiKey, currentUserId, localConfigToken, serverKeyStatus, instanceHasTmdbKey, instanceHasMdblistKey, linkMode, navigation.previewId, defaultGlobalBadges, defaultRankingBadges, defaultBadgeStyle, defaultRankingBadgeStyle, defaultExtraBadgeStyle, defaultBadgeFont, defaultQualityBadgeStyle, defaultQualityGroupLayout, defaultBadgeGenre, defaultBadgeYear, defaultBadgeRating, defaultBadgeQuality, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultCustomRatings, defaultRatingSources, defaultSeparateRatings, defaultSeparateRatingsStyle, defaultGradientHeight, defaultBlurIntensity, defaultBlurFade, defaultBlurDarkness, defaultBlurEnabled, defaultTintStrength, defaultTopShade, defaultTopShadeHeight, defaultNetworkLogo, defaultNetworkLogoPosition, defaultLogoAnchor, defaultQualityAnchor, defaultSeparateAnchor, defaultTopBadgeAnchor, defaultExtraBadgeAnchor, defaultBottomAnchor, defaultNetworkLogoFollowTitle, defaultPreRelease, defaultDateFormat, defaultGenreTopWhenFree, defaultRibbonSide, defaultRibbonEnabled, defaultPosterShape, defaultLogoAlign, defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, defaultGenreBadgeScale, defaultQualityBadgeScale, defaultNetworkLogoScale, defaultSeparateBadgeScale, defaultSeparateBadgeOffsetX, defaultSeparateBadgeOffsetY, defaultGenreBadgeOffsetX, defaultGenreBadgeOffsetY, defaultQualityBadgeOffsetX, defaultQualityBadgeOffsetY, defaultNetworkLogoOffsetX, defaultNetworkLogoOffsetY]) // eslint-disable-line react-hooks/exhaustive-deps -- customBadge intentionally excluded to avoid loop
  const { urlPattern, urlPatternImdb, urlPatternAuto, urlPatternNuvio, urlPatternNuvioImdb, urlPatternNuvioAuto } = urlPatterns

  useLiveTitleDefaults(editorCtx, { landscapeDefaults, mappingsMap, previewId: navigation.previewId })

  // --- Preview URL ---
  // Modalità Stremio: risolve l'URL esatto servito a Stremio per il titolo
  // (meta → stesso builder dei cataloghi: mapping/auto, default, mv). Chiave
  // browser in query (come le altre preview autenticate) + namespace `u`:
  // se il server non risolve i metadati, si resta sull'editor senza rumore.
  useEffect(() => {
    if (!stremioPreview || !navigation.selected) { setStremioPreviewUrl(null); return }
    if (localConfigTokenStatus === "pending" || localConfigTokenStatus === "error") { setStremioPreviewUrl(null); return }
    const sel = navigation.selected
    const stype = sel.media_type === "movie" ? "movie" : "series"
    const params = new URLSearchParams()
    if (currentUserId) params.set("u", currentUserId)
    if (tmdbKey) params.set("api_key", tmdbKey)
    params.set("lang", lang)
    // Region di selezione (paese chart della lista di origine) vince sul
    // default globale: la modalità Stremio risolve lo stesso snapshot.
    params.set("region", navigation.listRegion ?? editorCtx.defaultRegion)
    if (localConfigToken) params.set("config", localConfigToken)
    // Contesto stagionale effimero della lista di origine
    // (navigation.seasonalTheme, whole-word dal nome lista): la scelta
    // per-titolo salvata vince sul contesto (esplicita segue il titolo,
    // `none` lo sopprime, assente = Automatico segue la lista) — stesso
    // renderer di Stremio (WYSIWYG). Assente = nessun parametro (URL legacy
    // byte-identici); il banner pulito resta senza tema nel builder
    // condiviso server-side.
    const stremioPreviewTheme = resolveEffectiveSeasonalTheme(
      seasonalTheme ?? null,
      navigation.seasonalTheme,
    )
    if (stremioPreviewTheme) params.set("theme", stremioPreviewTheme)
    const qs = params.toString() ? `?${params.toString()}` : ""
    let live = true
    // no-store: /meta risponde `max-age=300` per Stremio, ma qui serve
    // l'URL fresco post-save (il `mv` cambia a ogni salvataggio).
    http<{ meta?: { poster?: string | null } }>(`/meta/${stype}/tmdb:${sel.id}${qs}`, { timeout: 15000, cache: "no-store" })
      .then((d) => { if (live) setStremioPreviewUrl(d?.meta?.poster || null) })
      // Fallimento = modalità non attiva (niente stato bugiardo): si torna
      // all'editor e il modale, se aperto, si chiude da solo.
      .catch(() => { if (live) { setStremioPreviewUrl(null); setStremioPreview(false) } })
    return () => { live = false }
    // mappingsMap: dopo un save il mapping (e il suo `mv`) cambia — l'URL va
    // ririsolta o il modale mostra l'artefatto pre-save (stale).
  }, [stremioPreview, navigation.selected, navigation.seasonalTheme, navigation.listRank, navigation.listRegion, seasonalTheme, currentUserId, tmdbKey, mappingsMap, lang, editorCtx.defaultRegion, localConfigToken, localConfigTokenStatus])

  // --- Base portrait scelta dal SERVER (ramo automatico senza poster clean) ---
  // Il renderer unico compone la base dal primo backdrop (crop 2:3 attention)
  // con il logo sopra. La preview non deve fissare `poster=`: lasciando
  // decidere lo stesso ramo, la parità è garantita per costruzione. Elegibilità
  // identica al ramo automatico (portrait, clean abilitati, nessun poster
  // clean, backdrops e loghi disponibili, base non custom) PIÙ la provenance:
  // un tile cliccato in griglia è una scelta esplicita e vince sempre, anche
  // ri-selezionando il poster in lingua.
  const selectedPosterKey = navigation.selected ? `${navigation.selected.media_type}:${navigation.selected.id}` : null
  const selectedPosterMapping = selectedPosterKey ? (mappingsMap.get(selectedPosterKey) ?? null) : null
  const savedPortraitBase = selectedPosterMapping?.portraitBackdropPath ?? null
  const posterPicked = selectedPosterKey !== null && posterPickedKey === selectedPosterKey
  // Scelta esplicita della base dal picker (solo per il titolo in editing).
  const portraitBaseChoice = selectedPosterKey !== null && portraitBasePick?.key === selectedPosterKey
    ? portraitBasePick.path
    : null
  // Eleggibilità della base da backdrop: stessa del ramo automatico del
  // renderer (portrait, base non custom, titolo senza poster clean con clean
  // abilitati, backdrops e una sorgente titolo) più i mapping che hanno già la
  // base congelata (`portraitBackdropPath`: stesso backdrop, stesso crop).
  // Sorgente titolo = logo TMDB oppure wordmark automatico (stessa scelta del
  // server: senza logo il titolo composto è il wordmark automatico).
  // I mapping salvati prima di quel campo restano sul poster (nessuna
  // migrazione).
  const autoWordmarkSource = navigation.selected
    ? resolveAutoWordmark({
      enabled: defaultAutoWordmark,
      title: navigation.selected.title || navigation.selected.name || null,
      hasImageLogo: false,
      hasTypedText: false,
      logoDisabled: false,
      baseIsTextless: true,
    })
    : null
  const portraitBaseEligible = posterShape !== "landscape"
    && !!navigation.selected
    && !!navigation.previewPoster
    && !isCustomPosterUrl(navigation.previewPoster.file_path)
    && (savedPortraitBase !== null
      || (!selectedPosterMapping
        && !defaultDisableCleanPosters
        && defaultPortraitBackdropFallback
        && !navigation.posters.some((p) => p.iso_639_1 === null)
        && backdrops.length > 0
        && (navigation.logos.length > 0 || autoWordmarkSource !== null)))
  // Provenienza: un tile di poster cliccato in griglia è una scelta esplicita
  // e vince sulla base decisa dal server; una scelta di backdrop fatta dopo
  // (picker) è altrettanto esplicita e riporta la base sul backdrop.
  const previewBaseAuto = portraitBaseEligible && (!posterPicked || portraitBaseChoice !== null)
  // Picker visibile anche con un poster scelto: tornare alla base da backdrop
  // deve restare possibile (guardia: serve almeno un backdrop clean).
  const portraitBasePickable = portraitBaseEligible && backdrops.some((b) => b.iso_639_1 === null)
  // Backdrop da congelare al save (null = base = poster). Titolo già salvato:
  // si conserva il suo path; titolo nuovo: la scelta del picker o la stessa
  // scelta del server (primo backdrop clean, poi il primo in qualsiasi lingua).
  const portraitBaseBackdropPath = previewBaseAuto
    ? (portraitBaseChoice ?? savedPortraitBase ?? backdrops.find((b) => b.iso_639_1 === null)?.file_path ?? backdrops[0]?.file_path ?? null)
    : null
  // Logo che il renderer compone sulla base auto: senza, il crop salvato
  // sarebbe un'immagine senza titolo su Stremio. Congelato al save solo se
  // l'editor non ha un logo scelto e non l'ha disattivato (stessa selezione
  // condivisa del ramo automatico; silenziosa qui: è in render scope, il log
  // lo emette il server).
  const portraitBaseLogoPath = previewBaseAuto && !navigation.selectedLogo && !logoDisabled
    ? (selectBestLogo(navigation.logos, lang, titleOrigLang)?.file_path ?? null)
    : null
  // Wordmark automatico della preview: nessun logo immagine, nessun testo
  // digitato, nessun logo disattivato e base senza titolo cotto (poster clean,
  // base auto, o backdrop del landscape). Il testo NON viene emesso: viaggia
  // solo `lauto=1` e il server lo deriva dal titolo (il save non eredita mai
  // un wordmark automatico). `true`/`false` stabile per le deps del callback.
  const autoWordmark = resolveAutoWordmark({
    enabled: defaultAutoWordmark,
    title: navigation.selected ? (navigation.selected.title || navigation.selected.name || null) : null,
    hasImageLogo: !!navigation.selectedLogo,
    hasTypedText: !!sanitizeLogoText(logoText),
    logoDisabled,
    baseIsTextless: posterShape === "landscape"
      ? !selectedBackdrop || !isCustomPosterUrl(selectedBackdrop.file_path)
      : previewBaseAuto || (!!navigation.previewPoster
        && navigation.previewPoster.iso_639_1 === null
        && !isCustomPosterUrl(navigation.previewPoster.file_path)),
  }) !== null

  const buildPreviewUrlCb = useCallback(() => {
    // Token suspend: while the device config is minting (or failed), no
    // preview is (re)built — the server would resolve the empty namespace
    // instead of the device selection. The effect below refires on ready.
    if (localConfigTokenStatus === "pending" || localConfigTokenStatus === "error") return
    // Toggle Stremio attivo e URL risolto: mostra l'artefatto finale vero.
    // In caricamento (null) resta l'editor: niente flash vuoto.
    if (stremioPreview && stremioPreviewUrl) {
      setPreviewUrl(stremioPreviewUrl)
      return
    }
    // Profili sfumatura per formato: in landscape la preview mostra i valori
    // live della sezione Orizzontale (quelli salvati nel profilo), in
    // portrait i flat. Tinta e ombra superiore restano condivise (flat).
    const isLandscapePreview = posterShape === "landscape"
    // Badge età per-titolo: la preview segue il live del titolo in editing
    // (già effettivo per formato all'apertura e allo switch — mapping >
    // default di forma), così la query esplicita vince sul server per la
    // forma mostrata (WYSIWYG). Senza titolo si segue il default di forma.
    const previewAgeDefaults = effectiveShapeDefaultAge(
      defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle,
      landscapeDefaults, isLandscapePreview ? "landscape" : "poster",
    )
    const previewAgeBadge = navigation.selected ? ageBadge : previewAgeDefaults.ageBadge
    const previewAgeCountry = navigation.selected ? ageCountry : previewAgeDefaults.ageCountry
    const previewAgeBadgeStyle = navigation.selected ? ageBadgeStyle : previewAgeDefaults.ageBadgeStyle
    const previewAwardBadgeStyle = navigation.selected
      ? awardBadgeStyle
      : effectiveShapeDefaultAwardMode(defaultAwardBadgeStyle, landscapeDefaults, isLandscapePreview ? "landscape" : "poster")
    // Retired Badge Lab (custom badge library removed): no staged family
    // bindings travel in preview URLs (the renderer ignores them anyway).
    // Base portrait dal server: vedi previewBaseAuto (provenance
    // `posterPickedKey` inclusa). La preview non emette `poster=` quando la
    // base la decide il renderer unico (stessi byte di Stremio).
    const url = buildPreviewUrl(
      {
        selected: navigation.selected,
        previewPoster: navigation.previewPoster,
        previewBaseAuto,
        // Scelta live del backdrop che alimenta la base verticale: viaggia
        // come `pbase` (il server croppa quel backdrop) e diventa
        // `portraitBackdropPath` al save. Solo in base auto (clean abilitati e
        // base composta dal renderer) e mai per il path già salvato, che il
        // server risolve dal mapping.
        portraitBasePath: previewBaseAuto && portraitBaseChoice !== null && portraitBaseChoice !== savedPortraitBase
          ? portraitBaseChoice
          : null,
        selectedLogo: navigation.selectedLogo,
        // Text-as-logo: il wordmark digitato viaggia come `ltext`/`lfont`
        // (il server lo renderizza con i font del bundle, stesso renderer
        // della preview e di Stremio). Vince sul logo immagine selezionato;
        // con i loghi disattivati non viaggia (il testo resta in editor e
        // torna riattivandoli, come per il logo immagine).
        logoText: logoDisabled ? null : logoText,
        logoFont,
        // Wordmark automatico (nessun logo TMDB, base textless): solo il flag,
        // mai il testo. Logo immagine/testo digitato/disattivato hanno
        // precedenza e lo spengono (`autoWordmark` è già il risultato).
        autoWordmark,
        selectedBackdrop,
        // Contesto effimero lista di origine (vedi useNavigation) sotto la
        // scelta per-titolo in editing (`seasonalThemeChoice`): guida il
        // `theme=` della preview, stesso renderer di Stremio (WYSIWYG).
        seasonalTheme: navigation.seasonalTheme,
        seasonalThemeChoice: seasonalTheme ?? null,
        logoScale, logoOffsetX, logoOffsetY,
        // Correzione c1: gli auto emettono il sentinel `scale=0` (il server
        // risolve Fresh-100 vs aspect dal rank mostrato); gli espliciti il valore.
        logoScaleIsAuto: !logoScaleExplicit,
        backdropScale, backdropOffsetX, backdropOffsetY,
        metaInfo, trendRank, mdblistAnimeList: trending.mdblistAnimeList,
        topEdgeColor, bottomEdgeColor, accentColor, autoAccentColor, lang, tmdbKey,
        region: editorCtx.defaultRegion,
        // Rank/region effimeri di lista (decisione A): la preview usa lo
        // stesso snapshot Stremio della riga cliccata (stesso `rk=`/`region=`).
        listRank: navigation.listRank ?? null,
        listRegion: navigation.listRegion ?? null,
        dateFormat: editorCtx.defaultDateFormat,
        // Preview WYSIWYG nel namespace (altrimenti mostra il globale).
        userId: currentUserId,
      },
      { globalBadges, rankingBadges, badgeStyle, rankingBadgeStyle, extraBadgeStyle, badgeFont, uppercaseBottom: defaultUppercaseBottom, uppercaseTop: defaultUppercaseTop, sepColor: defaultSepColor, qualityBadgeStyle, qualityGroupLayout, videoFormats, badgeGenre, badgeYear, badgeRating, badgeQuality, ageBadge: previewAgeBadge, ageCountry: previewAgeCountry, ageBadgeStyle: previewAgeBadgeStyle, awardBadgeStyle: previewAwardBadgeStyle, customRatings, ratingSources, separateRatings, separateRatingsStyle, posterLayout, posterFreshScope, customBadge, disabledContentTags: editorCtx.defaultDisabledContentTags ?? undefined, disabledNetworks: editorCtx.defaultDisabledNetworks ?? undefined, watchProviders: isLandscapePreview ? editorCtx.defaultWatchProvidersLandscape : editorCtx.defaultWatchProviders, watchProvidersMax: editorCtx.defaultWatchProvidersMax, watchRegion: editorCtx.defaultWatchRegion, typeIcon: isLandscapePreview ? editorCtx.defaultTypeIconLandscape : editorCtx.defaultTypeIcon, rankTrend: isLandscapePreview ? editorCtx.defaultRankTrendLandscape : editorCtx.defaultRankTrend, gradientHeight: isLandscapePreview ? landscapeBlur.gradientHeight : gradientHeight, blurIntensity: isLandscapePreview ? landscapeBlur.blurIntensity : blurIntensity, blurFade: isLandscapePreview ? landscapeBlur.blurFade : blurFade, blurDarkness: isLandscapePreview ? landscapeBlur.blurDarkness : blurDarkness, blurEnabled: isLandscapePreview ? landscapeBlur.blurEnabled : blurEnabled, tintStrength: isLandscapePreview ? landscapeBlur.tintStrength : tintStrength, topShade: isLandscapePreview ? landscapeBlur.topShade : topShade, topShadeHeight: isLandscapePreview ? landscapeBlur.topShadeHeight : topShadeHeight, networkLogo, networkLogoPosition, logoAnchor, qualityAnchor, networkFrame: resolvePreviewFrameParam("network", isLandscapePreview ? "landscape" : "poster", networkFrame, isLandscapePreview ? editorCtx.defaultNetworkFrameLandscape : editorCtx.defaultNetworkFrame), qualityFrame: resolvePreviewFrameParam("quality", isLandscapePreview ? "landscape" : "poster", qualityFrame, isLandscapePreview ? editorCtx.defaultQualityFrameLandscape : editorCtx.defaultQualityFrame), separateFrame: resolvePreviewFrameParam("separate", isLandscapePreview ? "landscape" : "poster", separateFrame, isLandscapePreview ? editorCtx.defaultSeparateFrameLandscape : editorCtx.defaultSeparateFrame), separateAnchor, topBadgeAnchor, extraBadgeAnchor, bottomAnchor, networkLogoFollowTitle, preRelease, ribbonSide, ribbonEnabled, posterShape, logoAlign, topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale: extraBadgeScale ?? undefined, extraBadgeOffsetX: extraBadgeOffsetX ?? undefined, extraBadgeOffsetY: extraBadgeOffsetY ?? undefined, genreBadgeScale, qualityBadgeScale, networkLogoScale, separateBadgeScale, separateBadgeOffsetX, separateBadgeOffsetY, badgeItemTransforms, genreBadgeOffsetX, genreBadgeOffsetY, qualityBadgeOffsetX, qualityBadgeOffsetY, networkLogoOffsetX, networkLogoOffsetY, genreTopWhenFree: editorCtx.defaultGenreTopWhenFree, badgeOverflow: editorCtx.defaultBadgeOverflow },
      localConfigToken,
    )
    setPreviewUrl(url)
  }, [stremioPreview, networkFrame, qualityFrame, separateFrame, editorCtx.defaultNetworkFrame, editorCtx.defaultQualityFrame, editorCtx.defaultSeparateFrame, editorCtx.defaultNetworkFrameLandscape, editorCtx.defaultQualityFrameLandscape, editorCtx.defaultSeparateFrameLandscape, stremioPreviewUrl, navigation.selected, navigation.previewPoster, navigation.selectedLogo, navigation.seasonalTheme, navigation.listRank, navigation.listRegion, seasonalTheme, selectedBackdrop,
    previewBaseAuto, portraitBaseChoice, savedPortraitBase, logoText, logoFont, logoDisabled, autoWordmark,
    logoScale, logoScaleExplicit, logoOffsetX, logoOffsetY, backdropScale, backdropOffsetX, backdropOffsetY,
    metaInfo, trendRank, trending.mdblistAnimeList, topEdgeColor, bottomEdgeColor, accentColor, autoAccentColor, lang, tmdbKey,
    editorCtx.defaultRegion, editorCtx.defaultDateFormat, editorCtx.defaultGenreTopWhenFree, editorCtx.defaultBadgeOverflow, currentUserId, localConfigToken, localConfigTokenStatus,
    defaultUppercaseBottom, defaultUppercaseTop, defaultSepColor, globalBadges, rankingBadges, badgeStyle, rankingBadgeStyle, extraBadgeStyle, badgeFont, qualityBadgeStyle, qualityGroupLayout, videoFormats, badgeGenre, badgeYear, badgeRating, badgeQuality, ageBadge, ageCountry, ageBadgeStyle, awardBadgeStyle, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultAwardBadgeStyle, customRatings, ratingSources, separateRatings, separateRatingsStyle, posterLayout, posterFreshScope, customBadge, editorCtx.defaultDisabledContentTags, editorCtx.defaultDisabledNetworks, editorCtx.defaultWatchProviders, editorCtx.defaultWatchProvidersLandscape, editorCtx.defaultWatchProvidersMax, editorCtx.defaultWatchRegion, editorCtx.defaultTypeIcon, editorCtx.defaultTypeIconLandscape, editorCtx.defaultRankTrend, editorCtx.defaultRankTrendLandscape, gradientHeight, blurIntensity, blurFade, blurDarkness, blurEnabled, landscapeBlur, landscapeDefaults, tintStrength, topShade, topShadeHeight, networkLogo, networkLogoPosition, logoAnchor, qualityAnchor, separateAnchor, topBadgeAnchor, extraBadgeAnchor, bottomAnchor, networkLogoFollowTitle, preRelease, ribbonSide, ribbonEnabled, posterShape, logoAlign, topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, genreBadgeScale, qualityBadgeScale, networkLogoScale, separateBadgeScale, separateBadgeOffsetX, separateBadgeOffsetY, badgeItemTransforms, genreBadgeOffsetX, genreBadgeOffsetY, qualityBadgeOffsetX, qualityBadgeOffsetY, networkLogoOffsetX, networkLogoOffsetY])

  // H2: gate anti stale-color. All'apertura di un titolo la preview non si
  // costruisce finché useRootColors non ha risolto i colori del poster
  // CORRENTE (ref sotto): senza, il primo frame usa topEdge/bottomEdge del
  // titolo precedente e ogni apertura costa due render server. Il reset
  // azzera i bordi al cambio titolo così il primo build usa i colori
  // calcolati dal server sui byte correnti (nessun frame stale).
  const colorsResolvedForRef = useRef<string | null>(null)
  const handleColorsResolved = useCallback((posterKey: string | null) => {
    colorsResolvedForRef.current = posterKey
  }, [])
  const selectedTitleKey = navigation.selected ? `${navigation.selected.media_type}:${navigation.selected.id}` : null
  useEffect(() => {
    colorsResolvedForRef.current = null
    setTopEdgeColor(null)
    setBottomEdgeColor(null)
  }, [selectedTitleKey])

  // A1: trailing debounce della preview URL (200ms). Ogni tick di slider
  // cambia l'identità di buildPreviewUrlCb → senza debounce ogni pixel di
  // drag genera una URL e un render server (storm). Il timer si resetta a
  // ogni tick: solo l'ultimo stato dopo la pausa fa partire XHR + sharp.
  // Le scelte DISCRETE (poster/backdrop/logo, badge e stili, toggle) cambiano
  // il render in un colpo solo: bypassano il debounce e aggiornano la preview
  // subito (nessuna attesa di 200ms). Il tuning continuo (scale/offset/
  // gradiente/blur/tinta/ombre, drag) resta sul trailing debounce.
  // Cambio di titolo selezionato = fire immediato (niente attesa).
  const lastPreviewSelectedId = useRef<number | null>(null)
  const lastDiscretePreviewSignature = useRef<string>("")
  useEffect(() => {
    if (!navigation.selected) { lastPreviewSelectedId.current = null; lastDiscretePreviewSignature.current = ""; setPreviewUrl(""); return }
    const selectedId = navigation.selected.id
    const openingTitle = lastPreviewSelectedId.current !== selectedId
    // Firma delle sole scelte discrete: identità (poster/backdrop/logo) e
    // selettori che cambiano il render in un'unica transizione. Il tuning
    // continuo è escluso di proposito e resta sul debounce sotto; anche il
    // testo logo digitato resta sul debounce (è un input per-keystroke).
    const discreteSignature = [
      navigation.previewPoster?.file_path ?? "",
      navigation.selectedLogo?.file_path ?? "",
      selectedBackdrop?.file_path ?? "",
      previewBaseAuto ? "1" : "0",
      portraitBaseChoice ?? "",
      savedPortraitBase ?? "",
      logoFont,
      logoDisabled ? "1" : "0",
      autoWordmark ? "1" : "0",
      customBadge,
      awardBadgeStyle,
      badgeStyle,
      rankingBadgeStyle,
      extraBadgeStyle,
      ageBadgeStyle,
      badgeFont,
      qualityBadgeStyle,
      separateRatingsStyle,
      posterLayout,
      posterFreshScope,
      videoFormats ? videoFormats.join(",") : "",
      globalBadges ? "1" : "0",
      rankingBadges ? "1" : "0",
      separateRatings ? "1" : "0",
      customRatings ? "1" : "0",
      preRelease ? "1" : "0",
      posterShape,
    ].join("|")
    const discreteChanged = discreteSignature !== lastDiscretePreviewSignature.current
    lastDiscretePreviewSignature.current = discreteSignature
    // H2 gate: aspetta i colori del poster corrente prima di costruire.
    // Senza poster (titolo senza immagini) nessun wait: gateKey null passa.
    const gatePoster = posterShape === "landscape" ? (selectedBackdrop ?? navigation.previewPoster) : navigation.previewPoster
    const gateKey = gatePoster?.file_path ?? null
    // Solo il PRIMO build di un titolo appena aperto aspetta i colori: gli
    // edit live dello stesso titolo (slider continui e scelte discrete)
    // seguono il ramo sotto (immediato o trailing debounce), altrimenti ogni
    // modifica riparte dall'attesa e la preview non raggiunge lo stato live
    // finché i colori non si risolvono.
    if (openingTitle && gateKey && colorsResolvedForRef.current !== gateKey) {
      // Liveness fallback: se il thumb non si carica mai (CDN bloccato,
      // jsdom nei test) i colori non si risolvono e senza questo ramo la
      // preview resterebbe vuota per sempre. Dopo il wait si costruisce
      // comunque coi colori calcolati dal server sui byte correnti — il
      // reset sopra garantisce che non siano mai quelli del titolo
      // precedente (mai uno stale frame, solo un build in più nel caso
      // patologico). Il titolo si considera aperto solo qui: il gate è
      // one-shot per apertura, non per ogni rebuild.
      const timer = setTimeout(() => {
        lastPreviewSelectedId.current = selectedId
        if (colorsResolvedForRef.current !== gateKey) buildPreviewUrlCb()
      }, 1000)
      return () => clearTimeout(timer)
    }
    if (openingTitle) {
      lastPreviewSelectedId.current = selectedId
      buildPreviewUrlCb()
      return
    }
    // Scelta discreta (badge/stile/toggle/poster): nessuna attesa, il render
    // parte subito. Solo il tuning continuo resta sul trailing debounce.
    if (discreteChanged) {
      buildPreviewUrlCb()
      return
    }
    const timer = setTimeout(buildPreviewUrlCb, 200)
    return () => clearTimeout(timer)
  }, [navigation.selected, navigation.previewPoster, navigation.selectedLogo, buildPreviewUrlCb, posterShape, selectedBackdrop,
    // Le scelte discrete sono già deps di buildPreviewUrlCb (l'identità cambia
    // con loro): dichiararle qui rende esplicita la firma e tiene il lint pulito,
    // senza aggiungere esecuzioni rispetto a prima.
    previewBaseAuto, portraitBaseChoice, savedPortraitBase, logoFont, logoDisabled, autoWordmark,
    customBadge, awardBadgeStyle, badgeStyle, rankingBadgeStyle, extraBadgeStyle, ageBadgeStyle, badgeFont,
    qualityBadgeStyle, separateRatingsStyle, posterLayout, posterFreshScope, videoFormats,
    globalBadges, rankingBadges, separateRatings, customRatings, preRelease])

  // --- Color detection ---
  useAutoRootColors({
    posterShape,
    selectedBackdrop,
    previewPoster: navigation.previewPoster,
    firstGenreName: metaInfo.genres[0]?.name,
    lang,
    accentColor,
    autoAccentColor,
    setAccentColor,
    setAutoAccentColor,
    setTopEdgeColor,
    setBottomEdgeColor,
    onResolved: handleColorsResolved,
  })

  // --- Caricamento dati item corrente (M16) ---
  // Condiviso tra openPosterBrowser e l'effetto cambio lingua: ricarica
  // dettagli + rank + awards + immagini, aggiornando metaInfo (generi/voto/badge),
  // trendRank, mdblistMatch, posters/logos/backdrops e titolo. La guardia
  // fetchIdRef evita che una risposta stale sovrascriva la selezione corrente.
  // The main path publishes artwork as soon as details+images resolve — rank
  // and awards enrich afterwards without blocking the editor (see pending).
  async function loadCurrentItemData(item: SearchResult, fetchId: number, sourcesOverride?: string[]) {
    // A replacement load aborts the previous network work; exiting the editor
    // or unmounting aborts via the lifecycle effect above. Aborting only stops
    // the network: every state update below still checks fetchIdRef.
    loadAbortRef.current?.abort()
    const controller = new AbortController()
    loadAbortRef.current = controller
    const signal = controller.signal
    const isCurrent = () => navigation.fetchIdRef.current === fetchId && loadAbortRef.current === controller && !signal.aborted
    const itemId = item.id
    const itemType = item.media_type
    const mdblistParam = mdblistApiKey ? "&mdblist_key=" + encodeURIComponent(mdblistApiKey) : ""
    // Fonti esplicite all'apertura titolo (mapping salvato): la closure
    // `ratingSources` vale ancora la sessione precedente finché setRatingSources
    // non committa — senza override il voto congelato in metaInfo userebbe le
    // fonti vecchie e gareggerebbe col refetch dell'effetto [ratingSources].
    const activeSources = sourcesOverride ?? ratingSources
    const rsrcParam = activeSources && activeSources.length > 0 ? "&rsrc=" + encodeURIComponent(activeSources.join(",")) : ""
    const regionLang = contentLanguageForUiLang(lang, editorCtx.defaultRegion)
    const detailsUrl = `/api/tmdb/${itemId}/details?type=${itemType}&language=${regionLang}&api_key=${tmdbKey}${mdblistParam}${rsrcParam}`
    // Le immagini partono SUBITO in parallelo ai details (non dopo): la lingua
    // originale serve solo ad allargare la query quando è fuori da lang/en.
    // Niente retry qui: i dati si ricaricano al tick dopo, e un retry
    // triplicherebbe la coda peggiore (30s × 3) proprio sul path critico.
    const defaultImageLangs = `${lang},en,null`
    const imagesUrl = (langs: string) => `/api/tmdb/${itemId}/images?type=${itemType}&languages=${langs}&api_key=${tmdbKey}`
    const emptyLists: ImageLists = { posters: [], logos: [], backdrops: [] }
    type AwardPayload = { awards: string[]; nominations: string[]; studios: string[]; director: string | null; keywords: string[] }
    const noAwards: AwardPayload = { awards: [], nominations: [], studios: [], director: null, keywords: [] }
    // Optional enrichment (rank + awards) resolves in parallel with the main
    // path and never blocks it. Results arriving before the base publish are
    // stashed and merged into it, so an early optional response is never wiped
    // by the later base publish; results arriving after update only their owned
    // fields via functional updates, so manual edits and artwork selection
    // survive. Failures settle to the previous empty fallbacks without
    // rejecting the artwork path.
    const pending: { rankSettled: boolean; rank: number | null; awardsSettled: boolean; awards: AwardPayload } = {
      rankSettled: false, rank: null, awardsSettled: false, awards: noAwards,
    }
    let basePublished = false
    // Studios matched from TMDB networks/companies win over the awards
    // fallback. The base publish fills this before merging stashed awards;
    // late awards reuse it so they never overwrite a TMDB match.
    let tmdbMatchedStudios: string[] = []
    const applyAwards = (a: AwardPayload) => {
      if (!isCurrent()) return
      setMetaInfo((prev) => {
        if (navigation.fetchIdRef.current !== fetchId || signal.aborted) return prev
        return {
          ...prev,
          awards: a.awards,
          nominations: a.nominations,
          studios: tmdbMatchedStudios.length > 0 ? prev.studios : a.studios,
          director: a.director,
          keywords: a.keywords,
        }
      })
    }
    const regionLangForRank = getRegionDef(editorCtx.defaultRegion).lang
    // Namespace-aware rank (same Top 20 source as the catalogs): without it
    // the preview badge would always read JustWatch. Errors settle to null
    // via the rejection path below — never a JW substitution. Device config
    // token when the namespace is not enough; never browser-cached (the URL
    // does not version the selection). While a device token is pending or
    // failed the rank stays unsettled here (no silent namespace read); the
    // persistence effect refreshes once it resolves.
    const rankConfigParam = localConfigToken ? `&config=${encodeURIComponent(localConfigToken)}` : ""
    const rankUserParam = currentUserId ? `&u=${encodeURIComponent(currentUserId)}` : ""
    if (localConfigTokenStatus !== "pending" && localConfigTokenStatus !== "error") {
    http<{ rank: number | null }>(`/api/trending/rank?type=${itemType}&id=${itemId}&api_key=${encodeURIComponent(tmdbKey)}&region=${encodeURIComponent(editorCtx.defaultRegion)}&lang=${encodeURIComponent(regionLangForRank)}${rankUserParam}${rankConfigParam}`, { timeout: 15000, signal, cache: "no-store" }).then(
      (d) => {
        if (!isCurrent()) return
        pending.rank = d?.rank ?? null
        pending.rankSettled = true
        if (basePublished) setTrendRank(pending.rank || null)
      },
      () => {
        if (!isCurrent()) return
        pending.rank = null
        pending.rankSettled = true
        if (basePublished) setTrendRank(null)
      },
    )
    }
    http<AwardPayload>(`/api/awards/${itemType}/${itemId}?api_key=${encodeURIComponent(tmdbKey)}&lang=${encodeURIComponent(lang)}`, { timeout: 15000, signal }).then(
      (d) => {
        if (!isCurrent()) return
        pending.awards = { awards: d?.awards || [], nominations: d?.nominations || [], studios: d?.studios || [], director: d?.director || null, keywords: d?.keywords || [] }
        pending.awardsSettled = true
        if (basePublished) applyAwards(pending.awards)
      },
      () => {
        if (!isCurrent()) return
        pending.awards = noAwards
        pending.awardsSettled = true
        if (basePublished) applyAwards(noAwards)
      },
    )
    const imagesPromise: Promise<ImageLists | null> = http<ImageLists>(imagesUrl(defaultImageLangs), { timeout: 30000, retries: 0, signal }).catch(() => {
      // Abort is not an error: drop without the empty fallback so the caller
      // publishes nothing for a superseded load.
      if (!isCurrent()) return null
      return emptyLists
    })
    const detailsPromise: Promise<{ genres: { id: number; name: string }[]; voteAverage: number; voteCount: number; status: string | null; type: string | null; release_date: string | null; first_air_date: string | null; last_air_date: string | null; next_episode_to_air: { air_date: string; episode_number: number; season_number: number } | null; number_of_seasons: number | null; number_of_episodes: number | null; title: string | null; name: string | null; imdb_id: string | null; wikidata_id?: string | null; networks: { name: string; logo_path: string | null; origin_country?: string }[]; production_companies: { name: string; logo_path: string | null; origin_country?: string }[]; original_language: string; anime_ids?: SearchResult["anime_ids"]; avSpecs?: { quality?: string; formats?: readonly string[] } | null; aggregatedRatings?: AggregatedRatings | null } | null> = http<{ genres: { id: number; name: string }[]; voteAverage: number; voteCount: number; status: string | null; type: string | null; release_date: string | null; first_air_date: string | null; last_air_date: string | null; next_episode_to_air: { air_date: string; episode_number: number; season_number: number } | null; number_of_seasons: number | null; number_of_episodes: number | null; title: string | null; name: string | null; imdb_id: string | null; wikidata_id?: string | null; networks: { name: string; logo_path: string | null; origin_country?: string }[]; production_companies: { name: string; logo_path: string | null; origin_country?: string }[]; original_language: string; anime_ids?: SearchResult["anime_ids"]; aggregatedRatings?: AggregatedRatings | null }>(detailsUrl, { timeout: 30000, signal }).catch((e) => {
      // Abort is not a service error: no outage flag, no fallback published.
      if (!isCurrent()) return null
      console.error("[pictorium] Details fetch failed:", e)
      setServiceErrors((prev) => ({ ...prev, tmdb: true }))
      return { genres: [] as { id: number; name: string }[], voteAverage: 0, voteCount: 0, status: null, type: null, release_date: null, first_air_date: null, last_air_date: null, next_episode_to_air: null, number_of_seasons: null, number_of_episodes: null, title: null, name: null, imdb_id: null, wikidata_id: null, networks: [] as { name: string; logo_path: string | null; origin_country?: string }[], production_companies: [] as { name: string; logo_path: string | null; origin_country?: string }[], original_language: "en", aggregatedRatings: null }
    })
    // Main path waits only for details+images: rank/awards enrich later.
    const [details, initialData] = await Promise.all([detailsPromise, imagesPromise])
    if (!details || !initialData || !isCurrent()) return null
    const origLang = details.original_language
    const imageLangs = origLang && origLang !== lang && origLang !== "en" ? `${defaultImageLangs},${origLang}` : defaultImageLangs
    let data = initialData
    if (imageLangs !== defaultImageLangs) {
      // Solo quando la lingua originale aggiunge copertura: refetch e merge.
      try {
        const extra = await http<ImageLists>(imagesUrl(imageLangs), { timeout: 30000, retries: 0, signal })
        if (!isCurrent()) return null
        data = mergeImageLists(data, extra)
      } catch {
        if (!isCurrent()) return null
        // Retry failure keeps the base-language artwork (previous behavior).
      }
    }
    if (!isCurrent()) return null
    // Single base publish: artwork + details. Already-settled optional results
    // merge in; pending ones apply later via their functional updates above.
    navigation.setSelected({ ...item, imdb_id: details.imdb_id, anime_ids: details.anime_ids })
    navigation.setPosters(data.posters || [])
    navigation.setLogos(data.logos || [])
    setBackdrops(data.backdrops || [])
    if (details.title) navigation.setSelected((prev) => ({ ...prev!, title: details.title! }))
    if (details.name) navigation.setSelected((prev) => ({ ...prev!, name: details.name! }))
    const tmdbNetworks = itemType === "tv" ? (details.networks || []).map((n: { name: string }) => n.name) : (details.production_companies || []).map((c: { name: string }) => c.name)
    tmdbMatchedStudios = matchTMDBStudios(tmdbNetworks)
    const settledAwards = pending.awardsSettled ? pending.awards : noAwards
    // The vote follows the sources active for this fetch (the same `rsrc`
    // the details URL carried): with aggregated ratings the average is
    // computed locally, so a raw server vote never sticks, and a later manual
    // source change recomputes from the newest array via the effect below.
    const baseVote = (computeVote(details.aggregatedRatings ?? null, activeSources) ?? details.voteAverage) || 0
    setMetaInfo({ avSpecs: details.avSpecs ?? null, genres: details.genres || [], voteAverage: baseVote, aggregatedRatings: details.aggregatedRatings ?? null, imdb_id: details.imdb_id ?? undefined, wikidata_id: details.wikidata_id ?? undefined, type: details.type ?? undefined, status: details.status ?? undefined, release_date: details.release_date ?? undefined, first_air_date: details.first_air_date ?? undefined, last_air_date: details.last_air_date ?? undefined, next_episode_to_air: details.next_episode_to_air ?? undefined, number_of_seasons: details.number_of_seasons ?? undefined, number_of_episodes: details.number_of_episodes ?? undefined, awards: settledAwards.awards, nominations: settledAwards.nominations, studios: tmdbMatchedStudios.length ? tmdbMatchedStudios : settledAwards.studios, director: settledAwards.director, keywords: settledAwards.keywords, networksDetailed: details.networks || [], productionCompaniesDetailed: details.production_companies || [] })
    if (pending.rankSettled) setTrendRank(pending.rank || null)
    // A pending new rank must not leave the previous load's rank visible.
    else setTrendRank(null)
    basePublished = true
    const extImdbId = item.imdb_id || details.imdb_id
    if (extImdbId) {
      http<{ match?: { key: string; rank: number } }>(`/api/mdblist?imdb=${extImdbId}&api_key=${mdblistApiKey}`, { timeout: 15000, signal }).then((d) => {
        if (!isCurrent()) return
        setMdblistMatch(d?.match || null)
      }).catch((e) => {
        // Abort is not an error: silent, no fallback applied to another load.
        if (!isCurrent()) return
        console.error("[pictorium] MDBList lookup failed:", e)
      })
    } else {
      setMdblistMatch(null)
    }
    if (!item.poster_path && data.posters?.length > 0) {
      const first = data.posters.find((p: TMDBImage) => p.iso_639_1) || data.posters[0]
      navigation.setSelected((prev) => ({ ...prev!, poster_path: first.file_path }))
    }
    return { details, data, itemId, itemType, signal }
  }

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
    return applyLoadedSelectionImpl(editorCtx, { applyFreshLandscapeDefaults, data, details, item, landscapeDefaults, lang, logoScaleDefaultFor, mappingOverride, mappingsMap, navigation, openShapeOverride, setTitleOrigLang, skipDefaultsSync })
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
    const displayed = resolveLogoDisplayedRank({ trendRank, animeRank, rankingEnabled: rankingBadges, hasCustomExtra, showComingSoon: preRelease && !hasCustomExtra && ribbonEnabled })
    const next = logoEffectiveAutoScale(
      navigation.selectedLogo,
      { posterLayout, posterFreshScope, displayedRank: displayed },
    )
    if (next !== logoScale) setLogoScale(next, { auto: true })
  }, [navigation.selected, navigation.selectedLogo, logoScaleExplicit, logoScale, trendRank, trending.mdblistAnimeList, rankingBadges, posterLayout, posterFreshScope, customBadge, preRelease, ribbonEnabled, setLogoScale])

  // --- Poster image refresh ---
  const loadLocaleRef = useRef({ lang, region: editorCtx.defaultRegion })
  useEffect(() => {
    const localeChanged = loadLocaleRef.current.lang !== lang || loadLocaleRef.current.region !== editorCtx.defaultRegion
    loadLocaleRef.current = { lang, region: editorCtx.defaultRegion }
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
        if (!match) {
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
          const clean = data.posters?.find((p: TMDBImage) => p.iso_639_1 === null)
          const langPoster = data.posters?.find((p: TMDBImage) => p.iso_639_1 === lang)
          const firstPoster = data.posters?.[0]
          // Con "disattiva clean" il clean non è mai preferito (né qui né sotto):
          // la catena resta lingua -> en -> originale -> primo non-clean ->
          // NIENTE (mai `firstPoster`/`currentPoster`, che possono essere clean).
          const firstNonClean = defaultDisableCleanPosters
            ? data.posters?.find((p: TMDBImage) => p.iso_639_1 !== null)
            : undefined
          if (clean && !defaultDisableCleanPosters) {
            const autoLogo = selectBestLogo(data.logos || [], lang, details.original_language)
            if (autoLogo) {
              navigation.setPreviewPoster({ file_path: clean.file_path, iso_639_1: null, vote_average: 0, width: 0, height: 0 })
              applyFor(clean)
            } else if (resolveAutoWordmark({
              enabled: defaultAutoWordmark,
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
              const enPoster = data.posters?.find((p: TMDBImage) => p.iso_639_1 === "en")
              const nextPoster = langPoster || enPoster || firstPoster || currentPoster
              navigation.setPreviewPoster(nextPoster)
              applyFor(nextPoster)
            }
          } else if (defaultDisableCleanPosters) {
            // Stessa catena del primo load / del ramo server no-clean
            // (route.ts:2060-2070): preferita -> inglese -> originale ->
            // primo non-clean -> NIENTE. Mai `firstPoster`/`currentPoster`:
            // possono essere clean (o il residuo dell'altra lingua). Nessuna
            // selezione = preview invariata (una scelta esplicita resta).
            const enPoster = lang !== "en" ? data.posters?.find((p: TMDBImage) => p.iso_639_1 === "en") : undefined
            const origLang = details.original_language
            const origPoster = origLang && origLang !== lang && origLang !== "en"
              ? data.posters?.find((p: TMDBImage) => p.iso_639_1 === origLang)
              : undefined
            const nextPoster = langPoster || enPoster || origPoster || firstNonClean
            if (nextPoster) {
              navigation.setPreviewPoster(nextPoster)
              applyFor(nextPoster)
            }
          } else {
            const nextPoster = langPoster || firstNonClean || firstPoster || currentPoster
            navigation.setPreviewPoster(nextPoster)
            applyFor(nextPoster)
          }
        }
      }
      const livePoster = previewPosterRef.current
      const liveLogo = selectedLogoRef.current
      if (livePoster?.iso_639_1 === null && liveLogo) {
        const match = (data.logos || []).find((l: TMDBImage) => l.file_path === liveLogo.file_path)
        if (!match) {
          const autoLogo = selectBestLogo(data.logos || [], lang, details.original_language)
          navigation.setSelectedLogo(autoLogo || liveLogo)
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
  }, [lang, editorCtx.defaultRegion, navigation.view])

  const openPosterBrowser = async (item: SearchResult, shapeOverride?: PosterShape, existingOverride?: Mapping | null): Promise<number> => {
    return openPosterBrowserImpl(editorCtx, { applyFreshLandscapeDefaults, applyLoadedSelection, existingOverride, getMappingsList, isMappingsHydrated, item, landscapeDefaults, loadAbortRef, loadCurrentItemData, logoOffsetDefault, navigation, openPosterBrowserRef, setAccentColor, setLoadingImages, setMdblistMatch, setMetaInfo, setOpenSections, setPosterPickedKey, setTrendRank, shapeOverride, waitForMappingsHydrated })
  }
  const openPosterBrowserRef = useRef(openPosterBrowser)
  openPosterBrowserRef.current = openPosterBrowser

  // Lab "Use for title" handoff consume (one-shot, staged-only, never saves):
  // `?title=movie:123&shape=poster&fam=quality&preset=<id>&rev=<rev>` reopens
  // Title deep-link open (`?title=<type>:<id>&shape=...`, e.g. shared links):
  // opens the exact title and stages nothing (the custom badge library is
  // retired: legacy Lab handoff params `fam`/`preset`/`rev` are consumed from
  // the URL for hygiene but ignored — never fetched, never staged).
  // Params are consumed from the URL immediately (no loops, no resurrect on
  // reload); malformed handoffs are ignored silently. The open settles
  // authoritatively per-id (GET /api/mappings/[id], owner-aware: 200 =
  // mapped, 404 = unmapped; anything else never opens) so a saved mapping is
  // honored even while the list is still pending.
  const handoffConsumedRef = useRef(false)
  const mappingsGenRef = useRef(0)
  useEffect(() => { mappingsGenRef.current += 1 }, [mappingsMap])
  useEffect(() => {
    if (handoffConsumedRef.current || typeof window === "undefined") return
    handoffConsumedRef.current = true
    let sp: URLSearchParams
    try {
      sp = new URLSearchParams(window.location.search)
    } catch {
      return
    }
    const titleParam = sp.get("title")
    const shapeParam = sp.get("shape")
    if (!titleParam) return
    try {
      const url = new URL(window.location.href)
      for (const k of ["title", "shape", "fam", "preset", "rev"]) url.searchParams.delete(k)
      window.history.replaceState(window.history.state, "", url)
    } catch {
      /* non-fatal: the consumed-flag above still prevents loops */
    }
    const fail = (msg: string): void => {
      import("sonner").then(({ toast }) => toast.error(msg))
    }
    const titleMatch = titleParam ? /^(movie|tv):([1-9]\d{0,9})$/.exec(titleParam) : null
    if (!titleMatch) {
      return
    }
    const mediaType = titleMatch[1] as "movie" | "tv"
    const tmdbId = Number(titleMatch[2])
    const handoffShape: PosterShape = shapeParam === "landscape" ? "landscape" : "poster"
    void (async () => {
      // Title identity first (details for a real SearchResult; the open flow
      // refetches anyway — this only seeds title/poster for the header).
      // No api_key: the server resolves request > namespace > instance, same
      // as catalogs. Failure = honest error, no open, no stage.
      let item: SearchResult
      try {
        const details = await http<{
          title?: string | null; name?: string | null; poster_path?: string | null
          release_date?: string | null; first_air_date?: string | null
        }>(`/api/tmdb/${tmdbId}/details?type=${mediaType}&language=${encodeURIComponent(lang)}`)
        const title = (mediaType === "movie" ? details.title : details.name) || ""
        item = {
          id: tmdbId,
          media_type: mediaType,
          title: mediaType === "movie" ? title : undefined,
          name: mediaType === "tv" ? title : undefined,
          poster_path: null,
          release_date: details.release_date ?? undefined,
          first_air_date: details.first_air_date ?? undefined,
        }
      } catch {
        fail(t("ui.loadError"))
        return
      }
      // Authoritative per-id settlement: the open must see the saved mapping
      // for THIS exact title even while the list is still pending. A single
      // owner-authed GET decides: 200 = mapped (pass the mapping straight
      // into the open so the list race can never force the unmapped branch),
      // 404 = authoritatively unmapped (open with an explicit null, never the
      // stale list). Any other outcome (401/429/5xx/network/timeout) is
      // transient or denied: honest error, no open, never treated
      // as "no mapping" (a full-replacement save over 0/0 would follow).
      // Exact target only, same namespace via userFetch — no new auth leaks.
      let authoritative: Mapping | null
      try {
        const res = await userFetch(`/api/mappings/${mediaType}:${tmdbId}`)
        if (res.ok) {
          const body = (await res.json()) as Mapping
          if (body == null || body.tmdbId !== tmdbId || body.mediaType !== mediaType) {
            fail(t("ui.loadError"))
            return
          }
          authoritative = body
        } else if (res.status === 404) {
          authoritative = null
        } else {
          fail(t("ui.loadError"))
          return
        }
      } catch {
        fail(t("ui.loadError"))
        return
      }
      await openPosterBrowserRef.current(item, handoffShape, authoritative)
      // No canvas override here: the open above already initialized the
      // shape-effective values for the handoff shape (setting only the canvas
      // after the init would keep the other shape's values — desync).
    })()
    // Mount-only consume (openPosterBrowserRef stays live; setters stable).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const copyUrl = async () => {
    if (!(await copyText(urlPattern))) return
    setCopied(true)
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    copiedTimerRef.current = setTimeout(() => setCopied(false), 2000)
  }

  const posterActivePath = navigation.previewPoster?.file_path

  const { selectPoster, selectLogo, removeLogo, selectBackdrop, removeBackdrop, saveConfig: savePosterConfig, saveCoverOnly: saveCoverOnlyPost, saveThumbnailSettings } = usePosterSave({
    selected: navigation.selected, previewPoster: navigation.previewPoster, selectedLogo: navigation.selectedLogo,
    setSelectedLogo: navigation.setSelectedLogo, setLogoAutoSelected, setPreviewPoster: navigation.setPreviewPoster, setPreviewId: navigation.setPreviewId,
    posters: navigation.posters, metaInfo, trendRank, mdblistAnimeList: trending.mdblistAnimeList,
    mappingsMap, loadMappings, logoScale, logoOffsetX, logoOffsetY,
    selectedBackdrop, setSelectedBackdrop: setSelectedBackdrop, backdropScale, backdropOffsetX, backdropOffsetY,
    setBackdropScale, setBackdropOffsetX, setBackdropOffsetY,
    globalBadges, rankingBadges, customBadge, badgeStyle, rankingBadgeStyle, extraBadgeStyle, badgeFont, qualityBadgeStyle, qualityGroupLayout, videoFormats,
    badgeGenre, badgeYear, badgeRating, badgeQuality, ageBadge, ageCountry, ageBadgeStyle, awardBadgeStyle, customRatings, ratingSources, separateRatings, separateRatingsStyle,
    seasonalTheme,
    defaultBadgeStyle, defaultRankingBadgeStyle, defaultExtraBadgeStyle, blurEnabled, blurIntensity, blurFade, blurDarkness, landscapeBlur, landscapeBlurDirty, setLandscapeBlur, defaultLogoScale, defaultLogoOffsetX, defaultLogoOffsetY, landscapeDefaults, tintStrength, topShade, topShadeHeight, gradientHeight,
    defaultGlobalBadges, defaultRankingBadges, defaultBadgeGenre, defaultBadgeYear, defaultBadgeRating, defaultBadgeQuality, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultAwardBadgeStyle, defaultCustomRatings, defaultSeparateRatings, defaultBadgeFont, defaultQualityBadgeStyle, defaultQualityGroupLayout, defaultVideoFormats, defaultNetworkLogo, defaultNetworkLogoPosition, defaultRibbonEnabled,
    defaultLogoAnchor,
    defaultQualityAnchor,
    defaultSeparateAnchor,
    defaultTopBadgeAnchor,
    defaultExtraBadgeAnchor,
    defaultBottomAnchor,
    topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, genreBadgeScale, qualityBadgeScale, networkLogoScale,
    separateBadgeScale,
    separateBadgeOffsetX, separateBadgeOffsetY,
    badgeItemTransforms,
    genreBadgeOffsetX, genreBadgeOffsetY, qualityBadgeOffsetX, qualityBadgeOffsetY,
    networkLogoOffsetX, networkLogoOffsetY,
    setGradientHeight, setBlurFade,
    rotationPosters, rotationIncludeNonClean, rotationIncludeOriginal, titleOrigLang, autoRotateClean, defaultAutoRotateClean,
    autoRotateCleanOverride: autoRotateCleanExplicit ? autoRotateClean : null,
    excludedPosters, accentColor, autoAccentColor, logoDisabled, setLogoDisabled,
    logoText, logoFont, setLogoText, setLogoFont,
    rotationBackdrops, autoRotateBackdrop, defaultAutoRotateBackdrop, excludedBackdrops, backdrops,
    setLogoScale, setLogoOffsetX, setLogoOffsetY, networkLogo, networkLogoPosition, networkLogoFollowTitle, ribbonEnabled, lang, episodeGroupId, episodeThumbnailStills, thumbnailRotationOverride, posterShape, posterLayout, posterFreshScope,
    logoAnchor,
    qualityAnchor,
    networkFrame,
    qualityFrame,
    separateFrame,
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
    return saveCoverOnlyImpl(editorCtx, { editorCtx, mappingsMap, navigation, saveCoverOnlyPost, setAccentColor })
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
  const prefetchTitle = usePrefetchTitle({ tmdbKey, serverHasTmdbKey, lang, defaultRegion: editorCtx.defaultRegion })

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
    previewUrl, stremioPreview, setStremioPreview, stremioPreviewUrl, urlPattern, urlPatternImdb, urlPatternAuto, urlPatternNuvio, urlPatternNuvioImdb, urlPatternNuvioAuto, linkMode, setLinkMode: setLinkModeTracked, lang,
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
    goHome: goHomeAbort, sourceView: navigation.sourceView, navigateToPoster: (item: SearchResult, source?: string, originatingListName?: string | null, seasonalKeywords?: { halloween?: readonly string[]; christmas?: readonly string[] } | null) => { navigation.navigateToPoster(item, source, originatingListName, seasonalKeywords); openPosterBrowserRef.current(item) },
    refreshLists: trending.refreshLists, loadPlatform: trending.loadPlatform,
    tmdbKey, setQuery: search.setQuery, doSearch: search.doSearch, loadMore: search.loadMore, loadMoreFiltered: search.loadMoreFiltered, retryFailed: search.retryFailed, failedPage: search.failedPage, hasSearched: search.hasSearched,
    titleOf, yearOf, posterUrl,
    trending: trending.trending, trendingError: trending.trendingError, trendingStatus: trending.trendingStatus, trendingUpdatedAt: trending.trendingUpdatedAt, streamingCharts: trending.streamingCharts, platformErrors: trending.platformErrors, mdblistAnimeList: trending.mdblistAnimeList, animeStatus: trending.animeStatus, animeSource: trending.animeSource, animeUpdatedAt: trending.animeUpdatedAt, refreshNonce: trending.refreshNonce,
    STREAMING_PLATFORMS, loadMappings,
    query: search.query, results: search.results, searching: search.searching, error: search.error, setError: search.setError, totalResults: search.totalResults, totalPages: search.totalPages, searchPage: search.searchPage, recentSearches: search.recentSearches, mappings,

    settingsRef, langRef,
    setLangOpen, langOpen, pickLang,
    settingsOpen, setSettingsOpen,
    showLangPicker, setShowLangPicker,
    tmdbKeyInput, setTmdbKeyInput,
    showKey, setShowKey, setTmdbKey,
    serverHasTmdbKey,
    instanceHasTmdbKey,
    instanceHasMdblistKey,
    refreshInstanceKeyPresence,
    serverKeyStatus,
    currentUserId,
    mdblistApiKey, setMdblistApiKey: setMdblistApiKeyFn,
    tvdbApiKey, setTvdbApiKey: setTvdbApiKeyFn,
    exportData, importData, removeRecentSearch: search.removeRecentSearch, clearRecentSearches: search.clearRecentSearches,
    copyUrl, copied,
    accentColor, autoAccentColor, setAccentColor,
    topEdgeColor, bottomEdgeColor,
    autoSaveExcludedPosters,
    autoSaveExcludedBackdrops,
    prefetchTitle,
    theme, setTheme,
    uiAccent, setUiAccent,
    serviceErrors, setServiceErrors,
    hasNetflixRank,
    customCatalogs, setCustomCatalogs, addCustomCatalog, removeCustomCatalog, toggleCustomCatalog, catalogsSyncNonce,
    disabledCatalogIds, setDisabledCatalogIds, toggleBuiltinCatalog,
    homeDisabledCatalogIds, setHomeDisabledCatalogIds, toggleCatalogHome,
    catalogOrder, setCatalogOrder, moveCatalog,
    catalogRenames, setCatalogRenames, renameCatalog, resetCatalogNames, resetCatalogOrder, resetDefaultLists,
    catalogShowEmojis, setCatalogShowEmojis,
    catalogShapes, setCatalogShapes, setCatalogShape, resetCatalogShapes,
    seasonalHalloweenKeywords, setSeasonalHalloweenKeywords,
    seasonalChristmasKeywords, setSeasonalChristmasKeywords, resetSeasonalKeywords,
    streamingSelections, setStreamingSelections, addStreamingSelection, addStreamingSelections, removeStreamingSelection, removeStreamingSelections, removeCustomCatalogs, toggleStreamingSelection, toggleStreamingSection,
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
    langOpen, settingsOpen, showLangPicker,
    tmdbKeyInput, showKey, copied, mdblistApiKey, tvdbApiKey,
    serverHasTmdbKey,
    instanceHasTmdbKey,
    instanceHasMdblistKey,
    refreshInstanceKeyPresence,
    serverKeyStatus,
    currentUserId,
    accentColor, autoAccentColor, setAccentColor,
    topEdgeColor, bottomEdgeColor, autoSaveExcludedPosters, autoSaveExcludedBackdrops, prefetchTitle,
    trending.trending, trending.trendingError, trending.trendingStatus, trending.trendingUpdatedAt, trending.streamingCharts, trending.platformErrors, trending.mdblistAnimeList, trending.animeStatus, trending.animeSource, trending.animeUpdatedAt, trending.refreshNonce,
    trending.refreshLists, trending.loadPlatform,
    theme, uiAccent, serviceErrors, hasNetflixRank,
    customCatalogs, disabledCatalogIds, homeDisabledCatalogIds, catalogOrder, catalogRenames, catalogShapes, catalogShowEmojis, seasonalHalloweenKeywords, seasonalChristmasKeywords,
    streamingSelections,
    rankingSourceMovie, rankingSourceSeries, rankSourceNonce, catalogsSyncNonce, localConfigToken, localConfigTokenStatus,
  ])
}
