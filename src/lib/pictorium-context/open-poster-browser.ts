import type { LandscapeServerDefaults } from "@/lib/server-defaults"
import type { useNavigation } from "../useNavigation"
import type { PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { BADGE_FRAME_FAMILIES, BADGE_FRAME_REGISTRY, frameShapeApplies } from "@/lib/badge-frame"
import { resolveShapeBadgeItemTransforms } from "../badge-item-transforms"
import { type ExtraBadgeFollowRank, type ExtraBadgeStyle, isExtraBadgeStyle, isExtraFollowRank, isSeparateRatingsStyle, resolveSeparateBadgeScaleFallback, resolveUnmappedQualityBadgeOffsets } from "../badge-styles"
import type { MetaInfo } from "../context-types"
import { resolveNetworkEffectiveView } from "../network-follow"
import { resolveOpenPosterFreshScope, resolveOpenPosterLayoutOthers, resolveOpenPosterLayout } from "../poster-layout-resolve"
import type { AggregatedRatings } from "../ratings"
import { isSavedOriginalPoster } from "../rotation-language"
import { normalizeSeasonalThemeChoice } from "../seasonal-theme"
import { TEXT_LOGO_DEFAULT_FONT } from "../text-logo"
import { type Mapping, type PosterShape, type SearchResult, effectiveMappingForShape, isPosterMapping } from "../types"
import { readStoredDefaultBadgeItemTransforms } from "../useDefaults"
import type { ImageLists } from "../utils"

/**
 * Open a title in the editor: load its images and metadata, resolve the
 * saved mapping for the requested shape, apply defaults/per-title state and
 * return the fetch id that guards against stale loads.
 *
 * Extracted verbatim from usePictorium (`openPosterBrowser`): same body, with the hook
 * state it reads passed in explicitly.
 */
export type OpenPosterBrowserImplEditor = Pick<PosterEditorCtx,
  | "defaultAgeBadge"
  | "defaultAgeBadgeStyle"
  | "defaultAgeCountry"
  | "defaultAwardBadgeStyle"
  | "defaultBadgeFont"
  | "defaultBadgeGenre"
  | "defaultBadgeItemTransforms"
  | "defaultBadgeQuality"
  | "defaultBadgeRating"
  | "defaultBadgeStyle"
  | "defaultBadgeYear"
  | "defaultBlurDarkness"
  | "defaultBlurEnabled"
  | "defaultBlurFade"
  | "defaultBlurIntensity"
  | "defaultBottomAnchor"
  | "defaultCustomRatings"
  | "defaultExtraBadgeAnchor"
  | "defaultExtraBadgeOffsetX"
  | "defaultExtraBadgeOffsetY"
  | "defaultExtraBadgeScale"
  | "defaultExtraBadgeStyle"
  | "defaultGenreBadgeOffsetX"
  | "defaultGenreBadgeOffsetY"
  | "defaultGenreBadgeScale"
  | "defaultGlobalBadges"
  | "defaultGradientHeight"
  | "defaultLogoAlign"
  | "defaultLogoAnchor"
  | "defaultNetworkLogo"
  | "defaultNetworkLogoFollowTitle"
  | "defaultNetworkLogoOffsetX"
  | "defaultNetworkLogoOffsetY"
  | "defaultNetworkLogoPosition"
  | "defaultNetworkLogoStyle"
  | "defaultNetworkLogoScale"
  | "defaultPosterFreshScope"
  | "defaultPosterLayoutOthers"
  | "defaultPosterLayout"
  | "defaultPosterShape"
  | "defaultQualityAnchor"
  | "defaultSeparateAnchor"
  | "defaultQualityBadgeOffsetX"
  | "defaultQualityBadgeOffsetY"
  | "defaultQualityBadgeScale"
  | "defaultQualityBadgeStyle"
  | "defaultQualityGroupLayout"
  | "defaultRankingBadgeStyle"
  | "defaultRankingBadges"
  | "defaultRatingSources"
  | "defaultRibbonEnabled"
  | "defaultRibbonSide"
  | "defaultRotationIncludeNonClean"
  | "defaultRotationIncludeOriginal"
  | "defaultSeparateBadgeOffsetX"
  | "defaultSeparateBadgeOffsetY"
  | "defaultSeparateBadgeScale"
  | "defaultSeparateRatings"
  | "defaultSeparateRatingsStyle"
  | "defaultTintStrength"
  | "defaultTopBadgeAnchor"
  | "defaultTopBadgeOffsetX"
  | "defaultTopBadgeOffsetY"
  | "defaultTopBadgeScale"
  | "defaultTopShade"
  | "defaultTopShadeHeight"
  | "defaultVideoFormats"
  | "resetLandscapeBlur"
  | "setAgeBadge"
  | "setAgeBadgeStyle"
  | "setAgeCountry"
  | "setAutoRotateBackdropState"
  | "setAutoRotateCleanState"
  | "setAwardBadgeStyle"
  | "setBackdropOffsetX"
  | "setBackdropOffsetY"
  | "setBackdropScale"
  | "setBackdrops"
  | "setBadgeFont"
  | "setBadgeGenre"
  | "setBadgeItemTransforms"
  | "setBadgeQuality"
  | "setBadgeRating"
  | "setBadgeStyle"
  | "setBadgeYear"
  | "setBlurDarkness"
  | "setBlurEnabled"
  | "setBlurFade"
  | "setBlurIntensity"
  | "setBottomAnchor"
  | "setCustomBadge"
  | "setCustomRatings"
  | "setExcludedBackdrops"
  | "setExcludedPosters"
  | "setExtraBadgeAnchor"
  | "setExtraBadgeOffsetX"
  | "setExtraBadgeOffsetY"
  | "setExtraBadgeScale"
  | "setExtraBadgeStyle"
  | "setGenreBadgeOffsetX"
  | "setGenreBadgeOffsetY"
  | "setGenreBadgeScale"
  | "setGlobalBadges"
  | "setGradientHeight"
  | "setLogoAlign"
  | "setLogoAnchor"
  | "setLogoAutoSelected"
  | "setLogoDisabled"
  | "setLogoFont"
  | "setLogoOffsetX"
  | "setLogoOffsetY"
  | "setLogoText"
  | "setNetworkLogo"
  | "setNetworkLogoFollowTitle"
  | "setNetworkLogoOffsetX"
  | "setNetworkLogoOffsetY"
  | "setNetworkLogoPosition"
  | "setNetworkLogoStyle"
  | "setNetworkLogoScale"
  | "setPosterFreshScope"
  | "setPosterLayoutOthers"
  | "setPosterLayout"
  | "setPosterShape"
  | "setQualityAnchor"
  | "setFrame"
  | "setSeparateAnchor"
  | "setQualityBadgeOffsetX"
  | "setQualityBadgeOffsetY"
  | "setQualityBadgeScale"
  | "setQualityBadgeStyle"
  | "setQualityGroupLayout"
  | "setRankingBadgeStyle"
  | "setRankingBadges"
  | "setRatingSources"
  | "setRibbonEnabled"
  | "setRibbonSide"
  | "setRotationBackdrops"
  | "setRotationIncludeNonClean"
  | "setRotationIncludeOriginal"
  | "setRotationPosters"
  | "setSeasonalTheme"
  | "setSelectedBackdrop"
  | "setSeparateBadgeOffsetX"
  | "setSeparateBadgeOffsetY"
  | "setSeparateBadgeScale"
  | "setSeparateRatings"
  | "setTitleRatingsMax"
  | "setSeparateRatingsStyle"
  | "setTintStrength"
  | "setTopBadgeAnchor"
  | "setTopBadgeOffsetX"
  | "setTopBadgeOffsetY"
  | "setTopBadgeScale"
  | "setTopShade"
  | "setTopShadeHeight"
  | "setVideoFormats"
>

export interface OpenPosterBrowserImplInputs {
  applyFreshLandscapeDefaults: () => void
  applyLoadedSelection: (data: ImageLists, details: { original_language: string; title?: string | null; name?: string | null; }, item: SearchResult, skipDefaultsSync?: boolean, openShapeOverride?: PosterShape, mappingOverride?: Mapping | null) => void
  existingOverride: Mapping | null | undefined
  getMappingsList: () => Mapping[]
  isMappingsHydrated: () => boolean
  item: SearchResult
  landscapeDefaults: LandscapeServerDefaults
  loadAbortRef: React.RefObject<AbortController | null>
  loadCurrentItemData: (item: SearchResult, fetchId: number, sourcesOverride?: string[]) => Promise<{ details: { genres: { id: number; name: string; }[]; voteAverage: number; voteCount: number; status: string | null; type: string | null; release_date: string | null; first_air_date: string | null; last_air_date: string | null; next_episode_to_air: { air_date: string; episode_number: number; season_number: number; } | null; number_of_seasons: number | null; number_of_episodes: number | null; title: string | null; name: string | null; imdb_id: string | null; wikidata_id?: string | null; networks: { name: string; logo_path: string | null; origin_country?: string; }[]; production_companies: { name: string; logo_path: string | null; origin_country?: string; }[]; original_language: string; anime_ids?: SearchResult["anime_ids"]; avSpecs?: { quality?: string; formats?: readonly string[]; } | null; aggregatedRatings?: AggregatedRatings | null; }; data: ImageLists; itemId: number; itemType: "movie" | "tv"; signal: AbortSignal; } | null>
  logoOffsetDefault: (shape: string, axis: "x" | "y") => number | null
  navigation: ReturnType<typeof useNavigation>
  openPosterBrowserRef: React.RefObject<(item: SearchResult, shapeOverride?: PosterShape, existingOverride?: Mapping | null) => Promise<number>>
  setAccentColor: React.Dispatch<React.SetStateAction<string | null>>
  setAccentColorTop: React.Dispatch<React.SetStateAction<string | null>>
  setLoadingImages: React.Dispatch<React.SetStateAction<boolean>>
  setMdblistMatch: React.Dispatch<React.SetStateAction<{ key: string; rank: number; } | null>>
  setMetaInfo: React.Dispatch<React.SetStateAction<MetaInfo>>
  setOpenSections: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
  setPosterPickedKey: React.Dispatch<React.SetStateAction<string | null>>
  setTrendRank: React.Dispatch<React.SetStateAction<number | null>>
  shapeOverride: PosterShape | undefined
  waitForMappingsHydrated: () => Promise<Mapping[]>
}

export async function openPosterBrowserImpl(ed: OpenPosterBrowserImplEditor, p: OpenPosterBrowserImplInputs) {
  const {
    defaultAgeBadge,
    defaultAgeBadgeStyle,
    defaultAgeCountry,
    defaultAwardBadgeStyle,
    defaultBadgeFont,
    defaultBadgeGenre,
    defaultBadgeItemTransforms,
    defaultBadgeQuality,
    defaultBadgeRating,
    defaultBadgeStyle,
    defaultBadgeYear,
    defaultBlurDarkness,
    defaultBlurEnabled,
    defaultBlurFade,
    defaultBlurIntensity,
    defaultBottomAnchor,
    defaultCustomRatings,
    defaultExtraBadgeAnchor,
    defaultExtraBadgeOffsetX,
    defaultExtraBadgeOffsetY,
    defaultExtraBadgeScale,
    defaultExtraBadgeStyle,
    defaultGenreBadgeOffsetX,
    defaultGenreBadgeOffsetY,
    defaultGenreBadgeScale,
    defaultGlobalBadges,
    defaultGradientHeight,
    defaultLogoAlign,
    defaultLogoAnchor,
    defaultNetworkLogo,
    defaultNetworkLogoFollowTitle,
    defaultNetworkLogoOffsetX,
    defaultNetworkLogoOffsetY,
    defaultNetworkLogoPosition,
    defaultNetworkLogoStyle,
    defaultNetworkLogoScale,
    defaultPosterFreshScope,
    defaultPosterLayoutOthers,
    defaultPosterLayout,
    defaultPosterShape,
    defaultQualityAnchor,
    defaultSeparateAnchor,
    defaultQualityBadgeOffsetX,
    defaultQualityBadgeOffsetY,
    defaultQualityBadgeScale,
    defaultQualityBadgeStyle,
    defaultQualityGroupLayout,
    defaultRankingBadgeStyle,
    defaultRankingBadges,
    defaultRatingSources,
    defaultRibbonEnabled,
    defaultRibbonSide,
    defaultRotationIncludeNonClean,
    defaultRotationIncludeOriginal,
    defaultSeparateBadgeOffsetX,
    defaultSeparateBadgeOffsetY,
    defaultSeparateBadgeScale,
    defaultSeparateRatings,
    defaultSeparateRatingsStyle,
    defaultTintStrength,
    defaultTopBadgeAnchor,
    defaultTopBadgeOffsetX,
    defaultTopBadgeOffsetY,
    defaultTopBadgeScale,
    defaultTopShade,
    defaultTopShadeHeight,
    defaultVideoFormats,
    resetLandscapeBlur,
    setAgeBadge,
    setAgeBadgeStyle,
    setAgeCountry,
    setAutoRotateBackdropState,
    setAutoRotateCleanState,
    setAwardBadgeStyle,
    setBackdropOffsetX,
    setBackdropOffsetY,
    setBackdropScale,
    setBackdrops,
    setBadgeFont,
    setBadgeGenre,
    setBadgeItemTransforms,
    setBadgeQuality,
    setBadgeRating,
    setBadgeStyle,
    setBadgeYear,
    setBlurDarkness,
    setBlurEnabled,
    setBlurFade,
    setBlurIntensity,
    setBottomAnchor,
    setCustomBadge,
    setCustomRatings,
    setExcludedBackdrops,
    setExcludedPosters,
    setExtraBadgeAnchor,
    setExtraBadgeOffsetX,
    setExtraBadgeOffsetY,
    setExtraBadgeScale,
    setExtraBadgeStyle,
    setGenreBadgeOffsetX,
    setGenreBadgeOffsetY,
    setGenreBadgeScale,
    setGlobalBadges,
    setGradientHeight,
    setLogoAlign,
    setLogoAnchor,
    setLogoAutoSelected,
    setLogoDisabled,
    setLogoFont,
    setLogoOffsetX,
    setLogoOffsetY,
    setLogoText,
    setNetworkLogo,
    setNetworkLogoFollowTitle,
    setNetworkLogoOffsetX,
    setNetworkLogoOffsetY,
    setNetworkLogoPosition,
    setNetworkLogoStyle,
    setNetworkLogoScale,
    setPosterFreshScope,
    setPosterLayoutOthers,
    setPosterLayout,
    setPosterShape,
    setQualityAnchor,
    setFrame,
    setSeparateAnchor,
    setQualityBadgeOffsetX,
    setQualityBadgeOffsetY,
    setQualityBadgeScale,
    setQualityBadgeStyle,
    setQualityGroupLayout,
    setRankingBadgeStyle,
    setRankingBadges,
    setRatingSources,
    setRibbonEnabled,
    setRibbonSide,
    setRotationBackdrops,
    setRotationIncludeNonClean,
    setRotationIncludeOriginal,
    setRotationPosters,
    setSeasonalTheme,
    setSelectedBackdrop,
    setSeparateBadgeOffsetX,
    setSeparateBadgeOffsetY,
    setSeparateBadgeScale,
    setSeparateRatings,
    setTitleRatingsMax,
    setSeparateRatingsStyle,
    setTintStrength,
    setTopBadgeAnchor,
    setTopBadgeOffsetX,
    setTopBadgeOffsetY,
    setTopBadgeScale,
    setTopShade,
    setTopShadeHeight,
    setVideoFormats,
  } = ed
  const { applyFreshLandscapeDefaults, applyLoadedSelection, existingOverride, getMappingsList, isMappingsHydrated, item, landscapeDefaults, loadAbortRef, loadCurrentItemData, logoOffsetDefault, navigation, openPosterBrowserRef, setAccentColor, setLoadingImages, setMdblistMatch, setMetaInfo, setOpenSections, setPosterPickedKey, setTrendRank, shapeOverride, waitForMappingsHydrated } = p
  const itemId = item.id
  const itemType = item.media_type
  const fetchId = navigation.incrementFetchId()
  // Resolve saved state before exposing the new draft: edits made during
  // hydration must not be overwritten by a delayed initialization.
  // Authoritative handoff mappings bypass the list wait entirely.
  let existing: Mapping | null | undefined
  if (existingOverride !== undefined) {
    existing = existingOverride
  } else if (!isMappingsHydrated()) {
    const list = await waitForMappingsHydrated()
    if (navigation.fetchIdRef.current !== fetchId) return fetchId
    const resolved = list.find((m) => m.mediaType === itemType && m.tmdbId === itemId) ?? null
    // Resume through the current render: defaults may have hydrated too.
    return openPosterBrowserRef.current(item, shapeOverride, resolved)
  } else {
    existing = getMappingsList().find((m) => m.mediaType === itemType && m.tmdbId === itemId) ?? null
  }
  // A settings-only record is not a saved poster: the title opens as new.
  if (!isPosterMapping(existing)) existing = null
  navigation.setSelected(item)
  navigation.setSelectedLogo(null)
  setLogoAutoSelected(false)
  setSelectedBackdrop(null)
  navigation.setPreviewPoster(null)
  // Provenienza della base auto: la sessione di editing riparte dal mapping
  // (nessun tile scelto in QUESTA apertura), così riaprire un titolo con la
  // base congelata torna alla preview base auto (= Stremio).
  setPosterPickedKey(null)
  // N8: drop the previous title's image lists in the same batch — the
  // landscape init would otherwise auto-pick a stale tile and mark the
  // new title done (empty lists reuse the grid loading state).
  navigation.setPosters([])
  navigation.setLogos([])
  setBackdrops([])
  setTrendRank(null)
  setMdblistMatch(null)
  setMetaInfo({ genres: [], voteAverage: 0 })
  setLoadingImages(true)
  setOpenSections({})
  navigation.setPreviewId(`${itemType}:${itemId}`)
  navigation.setView("edit")

  // Imposta stili subito (sync) prima delle chiamate async
  // per evitare race condition: se l'utente cambia opzioni mentre
  // i dati sono in caricamento, la vecchia fetch non deve sovrascrivere
  // Fonti che saranno attive per questo titolo (per-titolo salvato o default):
  // stesse per setRatingSources e per il fetch details qui sotto — così il
  // voto in metaInfo nasce già corretto e l'effetto [ratingSources] lo
  // conferma invece di gareggiare con un fetch su fonti diverse.
  const nextSources = existing?.ratingSources ?? defaultRatingSources
  // Shape the open initializes (handoff override wins over the saved shape,
  // which wins over the default): every init below — mapped and unmapped —
  // reads shape-effective values for THIS shape, never another's.
  const openShape = (shapeOverride ?? existing?.posterShape ?? defaultPosterShape) as PosterShape
  if (existing) {
    // Profili per-formato: all'apertura gli stili/toggle mostrano il valore
    // effettivo del formato salvato (profilo landscape vince sul flat, che
    // resta il fallback chiave-per-chiave); senza override salvato si segue
    // il default effettivo di formato (profilo Orizzontale > flat).
    // `shapeOverride` (handoff Lab "Use for title"): l'apertura inizializza
    // i valori effettivi della forma di riconsegna, non quelli della forma
    // salvata — impostare solo il canvas dopo inizializzerebbe la forma
    // sbagliata (desync WYSIWYG/preview).
    const eff = effectiveMappingForShape(existing ?? null, openShape)
    const landDef = openShape === "landscape" ? landscapeDefaults : null
    setBadgeStyle(eff?.badgeStyle ?? landDef?.badgeStyle ?? defaultBadgeStyle)
    setRankingBadgeStyle(eff?.rankingBadgeStyle ?? landDef?.rankingBadgeStyle ?? defaultRankingBadgeStyle)
    // Task 3B2 + per-title shape: vince l'extra effettivo per formato
    // (profilo landscape del titolo incluso — sentinel "follow-rank" =
    // own-rank esplicito, mai il flat portrait); senza, il profilo
    // Orizzontale dei default (se owned) o il default flat.
    {
      const openXbs = eff?.extraBadgeStyle
      setExtraBadgeStyle(isExtraFollowRank(openXbs) || isExtraBadgeStyle(typeof openXbs === "string" ? openXbs : null) ? (openXbs as ExtraBadgeStyle | ExtraBadgeFollowRank) : (openShape === "landscape" && landDef != null && "extraBadgeStyle" in landDef && (isExtraFollowRank((landDef as { extraBadgeStyle?: unknown }).extraBadgeStyle) || isExtraBadgeStyle(typeof (landDef as { extraBadgeStyle?: unknown }).extraBadgeStyle === "string" ? (landDef as { extraBadgeStyle?: string }).extraBadgeStyle : null)) ? (landDef.extraBadgeStyle as ExtraBadgeStyle | ExtraBadgeFollowRank) : defaultExtraBadgeStyle))
    }
    setBadgeFont(eff?.badgeFont ?? landDef?.badgeFont ?? defaultBadgeFont)
    setQualityBadgeStyle(eff?.qualityBadgeStyle ?? landDef?.qualityBadgeStyle ?? defaultQualityBadgeStyle)
    setQualityGroupLayout(eff?.qualityGroupLayout ?? landDef?.qualityGroupLayout ?? defaultQualityGroupLayout)
    setVideoFormats(eff?.videoFormats ?? null)
    setGlobalBadges(eff?.showBadges ?? landDef?.globalBadges ?? defaultGlobalBadges)
    setRankingBadges(eff?.rankingBadges ?? landDef?.rankingBadges ?? defaultRankingBadges)
    setBadgeGenre(eff?.badgeGenre ?? landDef?.badgeGenre ?? defaultBadgeGenre)
    setBadgeYear(eff?.badgeYear ?? landDef?.badgeYear ?? defaultBadgeYear)
    setBadgeRating(eff?.badgeRating ?? landDef?.badgeRating ?? defaultBadgeRating)
    setBadgeQuality(eff?.badgeQuality ?? landDef?.badgeQuality ?? defaultBadgeQuality)
    // Badge età per-titolo (stessa effettività degli altri visuali:
    // mapping effettivo per formato > default effettivi di forma; i mapping
    // vecchi senza chiavi seguono i default, mai migrazione in lettura; i
    // setter validano fail-closed come il server).
    setAgeBadge(eff?.ageBadge ?? landDef?.ageBadge ?? defaultAgeBadge)
    setAgeCountry(eff?.ageCountry ?? landDef?.ageCountry ?? defaultAgeCountry)
    setAgeBadgeStyle(eff?.ageBadgeStyle ?? landDef?.ageBadgeStyle ?? defaultAgeBadgeStyle)
    setAwardBadgeStyle(eff?.awardBadgeStyle ?? landDef?.awardBadgeStyle ?? defaultAwardBadgeStyle)
    setCustomRatings(eff?.customRatings ?? landDef?.customRatings ?? defaultCustomRatings)
    setRatingSources(nextSources)
    setSeparateRatings(eff?.separateRatings ?? landDef?.separateRatings ?? defaultSeparateRatings)
    setTitleRatingsMax(existing?.separateRatingsMax ?? null)
    setNetworkLogo(eff?.networkLogo ?? landDef?.networkLogo ?? defaultNetworkLogo)
    setNetworkLogoPosition(eff?.networkLogoPosition ?? landDef?.networkLogoPosition ?? defaultNetworkLogoPosition)
    setNetworkLogoStyle(eff?.networkLogoStyle ?? landDef?.networkLogoStyle ?? defaultNetworkLogoStyle)
    setLogoAnchor(eff?.logoAnchor ?? landDef?.logoAnchor ?? defaultLogoAnchor)
    setQualityAnchor(eff?.qualityAnchor ?? landDef?.qualityAnchor ?? defaultQualityAnchor)
    // Bozza = cornice del titolo per la shape aperta (solo portrait).
    for (const f of BADGE_FRAME_FAMILIES) {
      const spec = BADGE_FRAME_REGISTRY[f]
      if (openShape === "landscape") setFrame(f, frameShapeApplies(f, "landscape") ? (eff?.[spec.landKey] ?? null) : null)
      else setFrame(f, eff?.[spec.key] ?? null)
    }
    setSeparateAnchor(eff?.separateAnchor ?? landDef?.separateAnchor ?? defaultSeparateAnchor)
    setTopBadgeAnchor(eff?.topBadgeAnchor ?? landDef?.topBadgeAnchor ?? defaultTopBadgeAnchor)
    setExtraBadgeAnchor(eff?.extraBadgeAnchor ?? landDef?.extraBadgeAnchor ?? defaultExtraBadgeAnchor)
    setBottomAnchor(eff?.bottomAnchor ?? landDef?.bottomAnchor ?? defaultBottomAnchor)
    // ribbonSide solo globale: i mapping storici con valore salvato lo ignorano,
    // così la preview resta sincrona con Stremio (side dal default d'istanza).
    setRibbonSide(defaultRibbonSide)
    setRibbonEnabled(eff?.ribbonEnabled ?? landDef?.ribbonEnabled ?? defaultRibbonEnabled)
    setPosterShape(openShape)
    // Allineamento per formato (verticale sempre centro per contratto,
    // orizzontale profilo Orizzontale > default globale > sinistra):
    // nessun settaggio deve mai spostare i portrait (contratto legacy).
    setLogoAlign(openShape === "landscape" ? (landscapeDefaults?.logoAlign ?? defaultLogoAlign ?? "left") : "center")
    // Profili per-formato: all'apertura gli slider mostrano il tuning
    // effettivo del formato salvato (landscape = profilo orizzontale).
    // I flat sfumatura sono il profilo PORTRAIT (la sezione Orizzontale ha
    // il suo store dedicato landscapeBlur, inizializzato qui sotto).
    // (`eff` sopra: mapping effettivo per il formato salvato, riusato qui.)
    setGradientHeight(eff?.gradientHeight ?? defaultGradientHeight)
    setTopBadgeScale(eff?.topBadgeScale ?? landDef?.topBadgeScale ?? defaultTopBadgeScale, { materialize: false })
    setTopBadgeOffsetX(eff?.topBadgeOffsetX ?? landDef?.topBadgeOffsetX ?? defaultTopBadgeOffsetX, { materialize: false })
    setTopBadgeOffsetY(eff?.topBadgeOffsetY ?? landDef?.topBadgeOffsetY ?? defaultTopBadgeOffsetY, { materialize: false })
    setExtraBadgeScale(eff?.extraBadgeScale ?? landDef?.extraBadgeScale ?? defaultExtraBadgeScale)
    setExtraBadgeOffsetX(eff?.extraBadgeOffsetX ?? landDef?.extraBadgeOffsetX ?? defaultExtraBadgeOffsetX)
    setExtraBadgeOffsetY(eff?.extraBadgeOffsetY ?? landDef?.extraBadgeOffsetY ?? defaultExtraBadgeOffsetY)
    setGenreBadgeScale(eff?.genreBadgeScale ?? landDef?.genreBadgeScale ?? defaultGenreBadgeScale)
    setQualityBadgeScale(eff?.qualityBadgeScale ?? landDef?.qualityBadgeScale ?? defaultQualityBadgeScale)
    // Style BEFORE the resolved scale (see applyFreshLandscapeDefaults): a
    // style change re-derives a scale still sitting on a style default, so
    // an explicit saved scale would otherwise be overwritten on open. Layout
    // from the shape-effective mapping (a saved landscape override is
    // respected, never a desync); the style stays single-choice in the UI.
    setSeparateRatingsStyle(isSeparateRatingsStyle(eff?.separateRatingsStyle) ? eff.separateRatingsStyle : defaultSeparateRatingsStyle)
    // Scala esplicita del mapping vince (incluso 100); default custom
    // salvato (≠ default del suo stile) si preserva; altrimenti segue il
    // default dello stile del titolo (bar senza override → 130).
    setSeparateBadgeScale(resolveSeparateBadgeScaleFallback({ explicit: eff?.separateBadgeScale, defaultScale: landDef?.separateBadgeScale ?? defaultSeparateBadgeScale, defaultStyle: defaultSeparateRatingsStyle, style: isSeparateRatingsStyle(eff?.separateRatingsStyle) ? eff.separateRatingsStyle : defaultSeparateRatingsStyle }))
    setSeparateBadgeOffsetX(eff?.separateBadgeOffsetX ?? landDef?.separateBadgeOffsetX ?? defaultSeparateBadgeOffsetX)
    setSeparateBadgeOffsetY(eff?.separateBadgeOffsetY ?? landDef?.separateBadgeOffsetY ?? defaultSeparateBadgeOffsetY)
    // Hydration-race guard: the defaults provider may still expose the
    // factory null when the title opens (persisted defaults not yet
    // installed). The Stremio chain resolves the committed value, so the
    // preview must seed from the same stored truth instead of emitting an
    // explicit empty `bit=` that clears it.
    const seededBitDefault = defaultBadgeItemTransforms ?? readStoredDefaultBadgeItemTransforms()
    setBadgeItemTransforms(eff?.badgeItemTransforms ?? resolveShapeBadgeItemTransforms(openShape === "landscape" ? landscapeDefaults : null, seededBitDefault))
    // Graphical poster layout dal mapping EFFETTIVO per formato (profilo
    // landscape vince sul flat, stessa regola del server): il mapping
    // storico senza campo segue il default EFFETTIVO di formato
    // (`landscapeDefaults.posterLayout ?? flat`, mai il solo flat — un
    // landscape salvato senza layout con profilo Orizzontale fresh deve
    // aprire fresh anche se il flat è standard). Scelta singola in UI — gli
    // altri visuali (badge/logo/transform) restano intatti.
    setPosterLayout(resolveOpenPosterLayout(existing ?? null, (existing?.posterShape ?? defaultPosterShape) as PosterShape, defaultPosterLayout, landscapeDefaults ?? null))
    // Fresh apply scope dal mapping EFFETTIVO per formato (stessa regola
    // del layout sopra): la preferenza resta anche con Standard.
    setPosterFreshScope(resolveOpenPosterFreshScope(existing ?? null, (existing?.posterShape ?? defaultPosterShape) as PosterShape, defaultPosterFreshScope, landscapeDefaults ?? null))
    setPosterLayoutOthers(resolveOpenPosterLayoutOthers(existing ?? null, (existing?.posterShape ?? defaultPosterShape) as PosterShape, defaultPosterLayoutOthers, landscapeDefaults ?? null))
    // Cornice stagionale dal mapping salvato (flat unico condiviso tra i
    // formati): esplicita segue il titolo, `none` sopprime la lista,
    // assente/invalida = Automatico (segue la lista di origine).
    setSeasonalTheme(normalizeSeasonalThemeChoice(existing?.seasonalTheme ?? null))
    setNetworkLogoScale(eff?.networkLogoScale ?? landDef?.networkLogoScale ?? defaultNetworkLogoScale)
    // Effective network view composing the saved mapping with the global
    // defaults (server semantics): without mapping network fields a
    // portrait-fixed flat never leaks its absolutes into the landscape
    // live state — the title follows with relative offsets. Complete
    // mapping overrides always win.
    const netLoadView = resolveNetworkEffectiveView(
      existing ?? null,
      {
        networkLogoFollowTitle: defaultNetworkLogoFollowTitle,
        networkLogoOffsetX: defaultNetworkLogoOffsetX,
        networkLogoOffsetY: defaultNetworkLogoOffsetY,
      },
      landscapeDefaults ?? null,
      openShape === "landscape" ? "landscape" : "poster",
    )
    setNetworkLogoFollowTitle(netLoadView.follow)
    setNetworkLogoOffsetX(netLoadView.follow ? netLoadView.relativeX : (netLoadView.fixedX ?? defaultNetworkLogoOffsetX))
    setNetworkLogoOffsetY(netLoadView.follow ? netLoadView.relativeY : (netLoadView.fixedY ?? defaultNetworkLogoOffsetY))
    setGenreBadgeOffsetX(eff?.genreBadgeOffsetX ?? landDef?.genreBadgeOffsetX ?? defaultGenreBadgeOffsetX)
    setGenreBadgeOffsetY(eff?.genreBadgeOffsetY ?? landDef?.genreBadgeOffsetY ?? defaultGenreBadgeOffsetY)
    setQualityBadgeOffsetX(eff?.qualityBadgeOffsetX ?? (openShape === "landscape" ? (landscapeDefaults?.qualityBadgeOffsetX ?? defaultQualityBadgeOffsetX) : defaultQualityBadgeOffsetX))
    setQualityBadgeOffsetY(eff?.qualityBadgeOffsetY ?? (openShape === "landscape" ? (landscapeDefaults?.qualityBadgeOffsetY ?? defaultQualityBadgeOffsetY) : defaultQualityBadgeOffsetY))
    setBlurIntensity(eff?.blurIntensity ?? defaultBlurIntensity)
    setTintStrength(eff?.tintStrength ?? defaultTintStrength)
    // Ombra superiore e tinta: effettive per formato (profilo landscape
    // vince sul flat, come gli altri tuning) — default globale quando il
    // mapping non ce l'ha. Stessa regola per l'altezza (25 = look storico).
    setTopShade(eff?.topShade ?? defaultTopShade)
    setTopShadeHeight(eff?.topShadeHeight ?? defaultTopShadeHeight)
    setBlurFade(eff?.blurFade ?? defaultBlurFade)
    setBlurDarkness(eff?.blurDarkness ?? defaultBlurDarkness)
    setBlurEnabled(eff?.blurEnabled ?? defaultBlurEnabled)
    // Profilo sfumatura landscape (sezione Orizzontale): mapping.landscape
    // con fallback ai default globali Orizzontale, poi al default flat
    // (come il server), poi al default di formato (fade 70).
    const landEff = effectiveMappingForShape(existing ?? null, "landscape")
    resetLandscapeBlur({
      gradientHeight: landEff?.gradientHeight ?? landscapeDefaults?.gradientHeight ?? defaultGradientHeight,
      blurEnabled: landEff?.blurEnabled ?? landscapeDefaults?.blurEnabled ?? defaultBlurEnabled,
      blurIntensity: landEff?.blurIntensity ?? landscapeDefaults?.blurIntensity ?? defaultBlurIntensity,
      blurFade: landEff?.blurFade ?? landscapeDefaults?.blurFade ?? defaultBlurFade ?? 70,
      blurDarkness: landEff?.blurDarkness ?? landscapeDefaults?.blurDarkness ?? defaultBlurDarkness,
      tintStrength: landEff?.tintStrength ?? landscapeDefaults?.tintStrength ?? defaultTintStrength,
      topShade: landEff?.topShade ?? landscapeDefaults?.topShade ?? defaultTopShade,
      topShadeHeight: landEff?.topShadeHeight ?? landscapeDefaults?.topShadeHeight ?? defaultTopShadeHeight,
    })
    setCustomBadge(eff?.customBadge ?? null)
    // Accent live effettivo per il formato di apertura (profilo landscape
    // vince sul flat, come gli altri visuali): il manuale salvato si
    // ripristina nel live così provenance (`isManualAccent`) e Reset
    // auto restano distinguibili — senza, l'apertura mostrerebbe auto e un
    // save successivo dropperebbe il manuale. Null/assente = automatico in
    // attesa del ricalcolo (mai colori campionati congelati qui).
    setAccentColor(eff?.accentColor ?? null)
    p.setAccentColorTop(eff?.accentColorTop ?? null)
    // null/assente = titolo salvato fermo (nessuna migrazione dei salvataggi):
    // un booleano salvato resta un override esplicito.
    setAutoRotateCleanState(
      existing.autoRotateClean ?? false,
      existing.autoRotateClean != null,
    )
    // Opt-in rotazione portrait: ripristina il flag salvato e, quando è OFF,
    // rimuove dal pool i path non-clean registrati (legacy/opt-out) — il pool
    // live non deve mostrare poster di lingua mai serviti ("mai resurrect").
    // I titoli MAPPATI non sono mai influenzati dal default globale: vince
    // solo il flag esplicito del mapping, un flag assente resta legacy
    // (Solo clean). Il globale `defaultRotationIncludeNonClean` è un default
    // per i titoli NON mappati (vedi ramo else sotto e rotazione dinamica
    // server-side), mai un override retroattivo.
    {
      const includeNonClean = existing.rotationIncludeNonClean === true
      const recordedNonClean = new Set([
        ...(existing.rotationNonCleanPosters || []),
        ...Object.keys(existing.rotationPosterLanguages || {}),
      ])
      setRotationPosters(
        includeNonClean
          ? (existing.cleanPosters || [])
          : (existing.cleanPosters || []).filter((path) => !recordedNonClean.has(path) || isSavedOriginalPoster(existing, path)),
      )
      setRotationIncludeNonClean(includeNonClean)
      setRotationIncludeOriginal(existing.rotationIncludeOriginal === true)
    }
    setExcludedPosters(existing.excludedPosters || [])
    setRotationBackdrops(existing.cleanBackdrops || [])
    // null/assente = titolo salvato fermo (non è un override esplicito).
    setAutoRotateBackdropState(
      existing.autoRotateBackdrop ?? false,
      existing.autoRotateBackdrop != null,
    )
    setExcludedBackdrops(existing.excludedBackdrops || [])
    setLogoDisabled(eff?.logoDisabled ?? false)
    // Offset logo: profilo salvato (mapping.landscape in landscape) > default
    // globali (Orizzontale nel formato) > 0. La calibrazione +10/-10 vive nel
    // renderer, invisibile agli slider.
    setLogoOffsetX(eff?.logoOffsetX ?? logoOffsetDefault(openShape, "x") ?? 0)
    setLogoOffsetY(eff?.logoOffsetY ?? logoOffsetDefault(openShape, "y") ?? 0)
    setBackdropScale(existing.backdropScale ?? 100)
    setBackdropOffsetX(existing.backdropOffsetX ?? 0)
    setBackdropOffsetY(existing.backdropOffsetY ?? 0)
  } else {
    const unmappedLand = openShape === "landscape" ? landscapeDefaults : null
    setBadgeStyle(unmappedLand?.badgeStyle ?? defaultBadgeStyle)
    setRankingBadgeStyle(unmappedLand?.rankingBadgeStyle ?? defaultRankingBadgeStyle)
    setExtraBadgeStyle(openShape === "landscape" && landscapeDefaults != null && "extraBadgeStyle" in landscapeDefaults && (isExtraFollowRank((landscapeDefaults as { extraBadgeStyle?: unknown }).extraBadgeStyle) || isExtraBadgeStyle(typeof (landscapeDefaults as { extraBadgeStyle?: unknown }).extraBadgeStyle === "string" ? (landscapeDefaults as { extraBadgeStyle?: string }).extraBadgeStyle : null)) ? (landscapeDefaults.extraBadgeStyle as ExtraBadgeStyle | ExtraBadgeFollowRank) : defaultExtraBadgeStyle)
    setBadgeFont(unmappedLand?.badgeFont ?? defaultBadgeFont)
    setGlobalBadges(unmappedLand?.globalBadges ?? defaultGlobalBadges)
    setRankingBadges(unmappedLand?.rankingBadges ?? defaultRankingBadges)
    setBadgeGenre(unmappedLand?.badgeGenre ?? defaultBadgeGenre)
    setBadgeYear(unmappedLand?.badgeYear ?? defaultBadgeYear)
    setBadgeRating(unmappedLand?.badgeRating ?? defaultBadgeRating)
    setBadgeQuality(unmappedLand?.badgeQuality ?? defaultBadgeQuality)
    // Badge età per-titolo senza mapping: default effettivi di forma
    // (profilo Orizzontale in landscape, come gli altri visuali).
    setAgeBadge(unmappedLand?.ageBadge ?? defaultAgeBadge)
    setAgeCountry(unmappedLand?.ageCountry ?? defaultAgeCountry)
    setAgeBadgeStyle(unmappedLand?.ageBadgeStyle ?? defaultAgeBadgeStyle)
    setAwardBadgeStyle(unmappedLand?.awardBadgeStyle ?? defaultAwardBadgeStyle)
    setQualityBadgeStyle(unmappedLand?.qualityBadgeStyle ?? defaultQualityBadgeStyle)
    setQualityGroupLayout(unmappedLand?.qualityGroupLayout ?? defaultQualityGroupLayout)
    // Offset badge qualità per i titoli senza mapping (F4): installa i
    // default effettivi di forma (profilo Orizzontale in landscape, flat
    // altrimenti), come il ramo mapping. Senza, il live resterebbe sul
    // valore di hydration (0/0 al primo load, -10/+15 dopo la persistenza
    // locale) e un re-save congelerebbe i default di fabbrica sopra i
    // valori espliciti del mapping, muovendo il portrait senza edit.
    {
      const unmappedQualityOffsets = resolveUnmappedQualityBadgeOffsets(
        unmappedLand,
        defaultQualityBadgeOffsetX,
        defaultQualityBadgeOffsetY,
      )
      setQualityBadgeOffsetX(unmappedQualityOffsets.qualityBadgeOffsetX)
      setQualityBadgeOffsetY(unmappedQualityOffsets.qualityBadgeOffsetY)
    }
    // Per-item corrections for a title with no mapping: the effective
    // per-shape default (`land ?? flat`, profile-owned `null` = automatic).
    // Without this the live value would keep the PREVIOUS title's nudges (or
    // the factory `null`), so the preview URL would emit no `bit=` while the
    // server/Stremio chain resolves the saved default → WYSIWYG desync.
    setBadgeItemTransforms(resolveShapeBadgeItemTransforms(unmappedLand, defaultBadgeItemTransforms))
    // Fresh per-title formats stay explicit (same freeze contract as the
    // other visuals): portrait installs the flat default, landscape the
    // land profile (re-asserted by applyFreshLandscapeDefaults below).
    // Null would emit no `formats` param and leak the previous title's
    // state through the shared per-title slot.
    setVideoFormats(openShape === "landscape" ? (landscapeDefaults?.videoFormats ?? defaultVideoFormats) : defaultVideoFormats)
    setCustomRatings(unmappedLand?.customRatings ?? defaultCustomRatings)
    setRatingSources(nextSources)
    setSeparateRatings(unmappedLand?.separateRatings ?? defaultSeparateRatings)
    setTitleRatingsMax(null)
    setSeparateRatingsStyle(isSeparateRatingsStyle(unmappedLand?.separateRatingsStyle) ? unmappedLand.separateRatingsStyle : defaultSeparateRatingsStyle)
    // Group transforms for a title with no mapping: the effective per-shape
    // default (`land ?? flat`), exactly the `sd` layer of the Stremio chain.
    // Without this the live state keeps the PREVIOUS title's geometry — or
    // its unsaved drag — while Stremio resolves the defaults (reported leak:
    // sepox/sepoy/gscale surviving a mapped → fresh transition). The scale is
    // written AFTER the style setter above so an explicit value wins.
    setTopBadgeScale(unmappedLand?.topBadgeScale ?? defaultTopBadgeScale, { materialize: false })
    setTopBadgeOffsetX(unmappedLand?.topBadgeOffsetX ?? defaultTopBadgeOffsetX, { materialize: false })
    setTopBadgeOffsetY(unmappedLand?.topBadgeOffsetY ?? defaultTopBadgeOffsetY, { materialize: false })
    setExtraBadgeScale(unmappedLand?.extraBadgeScale ?? defaultExtraBadgeScale)
    setExtraBadgeOffsetX(unmappedLand?.extraBadgeOffsetX ?? defaultExtraBadgeOffsetX)
    setExtraBadgeOffsetY(unmappedLand?.extraBadgeOffsetY ?? defaultExtraBadgeOffsetY)
    setGenreBadgeScale(unmappedLand?.genreBadgeScale ?? defaultGenreBadgeScale)
    setGenreBadgeOffsetX(unmappedLand?.genreBadgeOffsetX ?? defaultGenreBadgeOffsetX)
    setGenreBadgeOffsetY(unmappedLand?.genreBadgeOffsetY ?? defaultGenreBadgeOffsetY)
    setQualityBadgeScale(unmappedLand?.qualityBadgeScale ?? defaultQualityBadgeScale)
    setSeparateBadgeScale(resolveSeparateBadgeScaleFallback({ explicit: unmappedLand?.separateBadgeScale, defaultScale: defaultSeparateBadgeScale, defaultStyle: defaultSeparateRatingsStyle, style: isSeparateRatingsStyle(unmappedLand?.separateRatingsStyle) ? unmappedLand.separateRatingsStyle : defaultSeparateRatingsStyle }))
    setSeparateBadgeOffsetX(unmappedLand?.separateBadgeOffsetX ?? defaultSeparateBadgeOffsetX)
    setSeparateBadgeOffsetY(unmappedLand?.separateBadgeOffsetY ?? defaultSeparateBadgeOffsetY)
    setNetworkLogoScale(unmappedLand?.networkLogoScale ?? defaultNetworkLogoScale)
    // Network follow/coords: the same effective view the mapped branch
    // resolves, with no mapping — a fixed layer (follow OFF + coords) saved
    // on the previous title must never survive into this one.
    {
      const unmappedNetView = resolveNetworkEffectiveView(
        null,
        {
          networkLogoFollowTitle: defaultNetworkLogoFollowTitle,
          networkLogoOffsetX: defaultNetworkLogoOffsetX,
          networkLogoOffsetY: defaultNetworkLogoOffsetY,
        },
        unmappedLand,
        openShape === "landscape" ? "landscape" : "poster",
      )
      setNetworkLogoFollowTitle(unmappedNetView.follow)
      setNetworkLogoOffsetX(unmappedNetView.follow ? unmappedNetView.relativeX : (unmappedNetView.fixedX ?? defaultNetworkLogoOffsetX))
      setNetworkLogoOffsetY(unmappedNetView.follow ? unmappedNetView.relativeY : (unmappedNetView.fixedY ?? defaultNetworkLogoOffsetY))
    }
    setGradientHeight(defaultGradientHeight)
    setBlurIntensity(defaultBlurIntensity)
    setTintStrength(defaultTintStrength)
    setTopShade(defaultTopShade)
    setTopShadeHeight(defaultTopShadeHeight)
    setBlurFade(defaultBlurFade)
    setBlurDarkness(defaultBlurDarkness)
    setBlurEnabled(defaultBlurEnabled)
    resetLandscapeBlur({
      gradientHeight: landscapeDefaults?.gradientHeight ?? defaultGradientHeight,
      blurEnabled: landscapeDefaults?.blurEnabled ?? defaultBlurEnabled,
      blurIntensity: landscapeDefaults?.blurIntensity ?? defaultBlurIntensity,
      // Come il server (effectiveDefaultsForShape): senza override
      // Orizzontale si eredita il default flat, non 70 fisso.
      blurFade: landscapeDefaults?.blurFade ?? defaultBlurFade ?? 70,
      blurDarkness: landscapeDefaults?.blurDarkness ?? defaultBlurDarkness,
      tintStrength: landscapeDefaults?.tintStrength ?? defaultTintStrength,
      topShade: landscapeDefaults?.topShade ?? defaultTopShade,
      topShadeHeight: landscapeDefaults?.topShadeHeight ?? defaultTopShadeHeight,
    })
    setNetworkLogo(unmappedLand?.networkLogo ?? defaultNetworkLogo)
    setNetworkLogoPosition(unmappedLand?.networkLogoPosition ?? defaultNetworkLogoPosition)
    setNetworkLogoStyle(unmappedLand?.networkLogoStyle ?? defaultNetworkLogoStyle)
    setLogoAnchor(unmappedLand?.logoAnchor ?? defaultLogoAnchor)
    setQualityAnchor(unmappedLand?.qualityAnchor ?? defaultQualityAnchor)
    for (const f of BADGE_FRAME_FAMILIES) setFrame(f, null)
    setSeparateAnchor(unmappedLand?.separateAnchor ?? defaultSeparateAnchor)
    setTopBadgeAnchor(unmappedLand?.topBadgeAnchor ?? defaultTopBadgeAnchor)
    setExtraBadgeAnchor(unmappedLand?.extraBadgeAnchor ?? defaultExtraBadgeAnchor)
    setBottomAnchor(unmappedLand?.bottomAnchor ?? defaultBottomAnchor)
    setRibbonSide(defaultRibbonSide)
    setRibbonEnabled(unmappedLand?.ribbonEnabled ?? defaultRibbonEnabled)
    // Fresh landscape init (N5, see applyFreshLandscapeDefaults above):
    // runs AFTER the last flat setters so the landscape profile wins while
    // the fetch is still in flight (immediate WYSIWYG, no portrait flash).
    if (openShape === "landscape") {
      applyFreshLandscapeDefaults()
    } else {
      setPosterLayout(defaultPosterLayout)
      setPosterFreshScope(defaultPosterFreshScope)
      setPosterLayoutOthers(defaultPosterLayoutOthers)
    }
    setPosterShape(openShape)
    // Task 3B2: landscape follows the profile override (applyFresh above
    // already set it; this keeps the same value after the shape commit) —
    // portraits stay centered by contract.
    setLogoAlign(openShape === "landscape" ? (landscapeDefaults?.logoAlign ?? defaultLogoAlign ?? "left") : "center")
    setCustomBadge(null)
    // Titolo senza mapping: nessuna scelta salvata — la cornice riparte da
    // Automatico (isolamento dal titolo precedente).
    setSeasonalTheme(null)
    // Titolo senza mapping: nessun manuale da ripristinare — l'accent live
    // riparte da automatico (isolamento dal titolo precedente; il ricalcolo
    // lo riempie, mai colori stantii).
    setAccentColor(null)
    setRotationPosters([])
    // Titolo nuovo (nessun mapping): la rotazione parte dal default globale
    // (OFF = "Solo clean" storico, ON = clean + lingua). Vale SOLO qui: i
    // titoli mappati restano governati dal proprio flag salvato.
    setRotationIncludeNonClean(defaultRotationIncludeNonClean)
    setRotationIncludeOriginal(defaultRotationIncludeOriginal)
    // Titolo nuovo: OFF, nessun override esplicito finché l'utente non tocca
    // il toggle dedicato.
    setAutoRotateCleanState(false, false)
    setExcludedPosters([])
    setRotationBackdrops([])
    setAutoRotateBackdropState(false, false)
    setExcludedBackdrops([])
    setLogoDisabled(false)
    setLogoAutoSelected(false)
    setLogoText("")
    setLogoFont(TEXT_LOGO_DEFAULT_FONT)
    setLogoOffsetX(logoOffsetDefault(openShape, "x") ?? 0)
    setLogoOffsetY(logoOffsetDefault(openShape, "y") ?? 0)
    setSelectedBackdrop(null)
    setBackdropScale(100)
    setBackdropOffsetX(0)
    setBackdropOffsetY(0)
  }

  try {
    const loaded = await loadCurrentItemData(item, fetchId, nextSources)
    if (!loaded) return fetchId
    if (navigation.fetchIdRef.current !== fetchId || loaded.signal.aborted) return fetchId
    const { details, data } = loaded
    // Styles were already synced before the fetch (see above): the
    // continuation only merges artwork/details/rank, so it must not rebuild
    // editor state from storage — that would wipe tweaks made mid-load.
    // The handoff shape override travels too: logo/auto init follows the
    // same shape the sync init above used.
    applyLoadedSelection(data, details, item, true, openShape, existing ?? null)
  } finally {
    // A superseded load must not switch off the new title's spinner, and an
    // unmounted load (aborted without a fetchId bump) must not setState.
    if (navigation.fetchIdRef.current === fetchId && loadAbortRef.current?.signal.aborted !== true) setLoadingImages(false)
  }
  return fetchId
}
