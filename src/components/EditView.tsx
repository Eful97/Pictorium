"use client"

import { useState, useRef, useEffect, useCallback, useMemo } from "react"
import { createPortal } from "react-dom"
import { usePSelector } from "@/lib/context"
import { currentPathUuid, USER_UNLOCK_EVENT } from "@/lib/user-token"
import { requestSettingsTab } from "@/lib/settings-tab"
import { isMultiUserServer } from "@/lib/guest-guard"
import { UserSpacesList } from "@/components/UserSpaceSection"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import type { Mapping, TMDBImage } from "@/lib/types"
import { effectiveMappingForShape, isPosterLayout, isPosterFreshScope, DEFAULT_POSTER_FRESH_SCOPE, type LandscapeSettings, type ShapeDraft } from "@/lib/types"
import { perTitleDraftKey } from "@/lib/shape-draft"
import { MAPPING_SHAPE_FACTORY, mappingShapeChainEffective, type MappingShapeLandKey } from "@/lib/visual-presets"
import { isSeparateRatingsStyle, type BadgeFont } from "@/lib/badge-styles"
import { BADGE_FRAME_FAMILIES, BADGE_FRAME_REGISTRY, frameShapeApplies, type BadgeFrameFamily } from "@/lib/badge-frame"
import { isManualAccent } from "@/lib/accent-color"
import { TEXT_LOGO_DEFAULT_FONT } from "@/lib/text-logo"
import { resolveShapeBadgeItemTransforms } from "@/lib/badge-item-transforms"
import { selectBestLogo } from "@/lib/logo-selection"
import { resolveNetworkEffectiveView } from "@/lib/network-follow"
import { isGradientDirtyForShape, isArtworkDirty, isMappingDirty } from "@/lib/gradient-dirty"
import { PosterOptions } from "@/components/PosterOptions"
import { BackdropOptions } from "@/components/BackdropOptions"
import { PortraitBaseBackdropPicker } from "@/components/PortraitBaseBackdropPicker"
import { CustomPosterUrl } from "@/components/CustomPosterUrl"
import { CustomLogoUrl } from "@/components/CustomLogoUrl"
import { LogoOptions } from "@/components/LogoOptions"
import { EditorPanel } from "@/components/EditorPanel"
import { copyText } from "@/lib/clipboard"
import { isCustomPosterUrl } from "@/lib/utils"
import { isTvdbArtworkUrl } from "@/lib/tvdb-gallery-types"
import { loadCustomTiles, storeCustomTiles, loadCustomLogoTiles, storeCustomLogoTiles, loadCustomBackdropTiles, storeCustomBackdropTiles } from "@/lib/custom-tiles-store"
import { userFetch } from "@/lib/http"
import { SearchBar } from "@/components/SearchBar"
import { PosterCarousel } from "@/components/PosterCarousel"
import { HomeHero } from "@/components/HomeHero"
import { PosterPreview } from "@/components/PosterPreview"
import { PerTitleBadgeEditor } from "@/components/PerTitleBadgeEditor"
import { ConfirmDialog } from "@/components/ConfirmDialog"
import { PerTitlePresetChooser } from "@/components/PerTitlePresetChooser"
import { PosterDepthEdge, PosterDepthSheen } from "@/components/PosterDepthGlow"
import { PositionControls } from "@/components/PositionControls"
import { BadgeControls } from "@/components/BadgeControls"
import { TransformControls } from "@/components/TransformControls"
import { EpisodeGroupControls } from "@/components/EpisodeGroupControls"
import { JwRankBadge } from "@/components/JwRankBadge"
import { usePosterPreview } from "@/lib/usePosterPreview"
import { Check, Clock, Save, Image as ImageIcon, Trash2, X, ChevronLeft, ChevronDown, RectangleVertical, RectangleHorizontal, MonitorPlay, AlertTriangle, Loader2, AlertCircle, Move } from "lucide-react"

export default function EditView() {
  const accentColor = usePSelector((v) => v.accentColor)
  const autoAccentColor = usePSelector((v) => v.autoAccentColor)
  const setAccentColor = usePSelector((v) => v.setAccentColor)
  const clearRecentSearches = usePSelector((v) => v.clearRecentSearches)
  const doSearch = usePSelector((v) => v.doSearch)
  const goHome = usePSelector((v) => v.goHome)
  const loadingImages = usePSelector((v) => v.loadingImages)
  const logos = usePSelector((v) => v.logos)
  const titleOrigLang = usePSelector((v) => v.titleOrigLang)
  const mappingsMap = usePSelector((v) => v.mappingsMap)
  const posterActivePath = usePSelector((v) => v.posterActivePath)
  // Base portrait composta dal server (backdrop + logo): unica base verticale
  // senza titolo cotto oltre al clean. Guida l'auto-logo in portrait.
  const portraitBaseBackdropPath = usePSelector((v) => v.portraitBaseBackdropPath)
  const posters = usePSelector((v) => v.posters)
  const previewPoster = usePSelector((v) => v.previewPoster)
  const query = usePSelector((v) => v.query)
  const recentSearches = usePSelector((v) => v.recentSearches)
  const removeLogo = usePSelector((v) => v.removeLogo)
  const removeMapping = usePSelector((v) => v.removeMapping)
  const removeRecentSearch = usePSelector((v) => v.removeRecentSearch)
  const router = usePSelector((v) => v.router)
  const saveConfig = usePSelector((v) => v.saveConfig)
  const saveCoverOnly = usePSelector((v) => v.saveCoverOnly)
  const selected = usePSelector((v) => v.selected)
  const metaInfo = usePSelector((v) => v.metaInfo)
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const selectLogo = usePSelector((v) => v.selectLogo)
  const selectPoster = usePSelector((v) => v.selectPoster)
  const selectBackdrop = usePSelector((v) => v.selectBackdrop)
  const removeBackdrop = usePSelector((v) => v.removeBackdrop)
  const setPreviewId = usePSelector((v) => v.setPreviewId)
  const setPreviewPoster = usePSelector((v) => v.setPreviewPoster)
  const setQuery = usePSelector((v) => v.setQuery)
  const setSelected = usePSelector((v) => v.setSelected)
  const setSelectedLogo = usePSelector((v) => v.setSelectedLogo)
  const setSettingsOpen = usePSelector((v) => v.setSettingsOpen)
  const stremioPreview = usePSelector((v) => v.stremioPreview)
  const setStremioPreview = usePSelector((v) => v.setStremioPreview)
  const titleOf = usePSelector((v) => v.titleOf)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const currentUserId = usePSelector((v) => v.currentUserId)
  const serverHasTmdbKey = usePSelector((v) => v.serverHasTmdbKey)
  // Origine della navigazione: la zona "Miniature" apre l'editor sullo studio
  // delle miniature, non sul pannello di personalizzazione del poster.
  const sourceView = usePSelector((v) => v.sourceView)
  // Chiave disponibile = browser oppure env d'istanza (fallback server):
  // solo quando mancano entrambe si mostra il pannello di benvenuto.
  const hasTmdbKey = !!tmdbKey || serverHasTmdbKey
  const tvdbApiKey = usePSelector((v) => v.tvdbApiKey)
  const serverKeyStatus = usePSelector((v) => v.serverKeyStatus)
  // Chiave TVDB effettiva = device oppure namespace (risolta dal server via ?u=).
  const hasTvdbKey = !!tvdbApiKey || !!serverKeyStatus?.tvdb
  const yearOf = usePSelector((v) => v.yearOf)
  const { t, lang } = useT()
  const ed = usePosterEditor()
  const [searchFocused, setSearchFocused] = useState(false)
  const [tvdbId, setTvdbId] = useState<number | null>(null)
  const animeIdsRowRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const closeAnimeDropdowns = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return
      animeIdsRowRef.current?.querySelectorAll<HTMLDetailsElement>("details[open]").forEach((dropdown) => {
        if (event instanceof KeyboardEvent || !dropdown.contains(event.target as Node)) dropdown.open = false
      })
    }
    document.addEventListener("pointerdown", closeAnimeDropdowns)
    document.addEventListener("keydown", closeAnimeDropdowns)
    return () => {
      document.removeEventListener("pointerdown", closeAnimeDropdowns)
      document.removeEventListener("keydown", closeAnimeDropdowns)
    }
  }, [])
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Fix L30: timer del "copied" ripulito su unmount (setState post-unmount).
  const urlCopiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [saveFlash, setSaveFlash] = useState(false)
  const [mobileSection, setMobileSection] = useState<"poster" | "preview" | "customize">("preview")
  const [activeRightTab, setActiveRightTab] = useState<"logo" | "badge" | "transform" | "position" | "stagioni">(
    sourceView === "thumbnails" ? "stagioni" : "logo",
  )
  // One-shot intent: entering from the Miniature zone must open the episode
  // thumbnail studio directly. The flag is consumed by EpisodePreview once the
  // studio has opened, so later tab switches never re-open it.
  const [autoOpenThumbnailStudio, setAutoOpenThumbnailStudio] = useState(sourceView === "thumbnails")
  // Gate profili stile AIO: con multi-user attivo e senza UUID nel path, la
  // home diventa creazione/selezione spazio — ricerca ed editor restano
  // bloccati finché non apri il tuo spazio (/u/<uuid>/configure). Il gate
  // NON dipende da `selected`: una selezione arrivata da altre viste
  // (Cataloghi, I Miei Poster) non deve sbloccare l'editor da sola.
  const [pathUuid, setPathUuid] = useState<string | null>(null)
  const [multiUserOn, setMultiUserOn] = useState(false)
  useEffect(() => {
    // Risincronizza a ogni unlock/popstate: back/forward e SPA che riusano
    // l'albero lascerebbero il gate su un path vecchio (bloccato per sempre
    // fino al refresh).
    const syncPath = () => setPathUuid(currentPathUuid())
    syncPath()
    let live = true
    isMultiUserServer()
      .then((v) => { if (live) setMultiUserOn(v) })
      .catch(() => { if (live) setMultiUserOn(false) })
    window.addEventListener(USER_UNLOCK_EVENT, syncPath)
    window.addEventListener("popstate", syncPath)
    return () => {
      live = false
      window.removeEventListener(USER_UNLOCK_EVENT, syncPath)
      window.removeEventListener("popstate", syncPath)
    }
  }, [])
  const profileGate = multiUserOn && !pathUuid
  const [activePosterTab, setActivePosterTab] = useState("clean")
  const stremioPreviewUrl = usePSelector((v) => v.stremioPreviewUrl)
  const [stremioModalOpen, setStremioModalOpen] = useState(false)
  const [urlCopied, setUrlCopied] = useState(false)

  const closeStremioModal = useCallback(() => {
    setStremioModalOpen(false)
    setStremioPreview(false)
  }, [setStremioPreview])

  // Quando si seleziona un nuovo titolo, mostra sempre prima i clean (iso_639_1 === null)
  useEffect(() => {
    if (selected?.id) setActivePosterTab("clean")
  }, [selected?.id])

  const { imageError, setImageError, previewLoading, loadProgress, imgSrc, retry } = usePosterPreview()
  // Exact URL the preview displays: the fullscreen badge editor hit-tests the
  // boxes the shared renderer reported for THIS URL (no client layout).
  const previewUrl = usePSelector((v) => v.previewUrl)
  // Fullscreen direct editing of the OPEN title (draft-only: the Save button
  // remains the only persistence boundary). The surface remembers the title it
  // was opened on, so it is derived-closed the moment another title is opened —
  // without an effect and without a frame where the next title would already be
  // editable.
  const [badgeEditorFor, setBadgeEditorFor] = useState<string | null>(null)

  const selectedMappingKey = selected ? `${selected.media_type}:${selected.id}` : null
  const selectedMapping = selectedMappingKey ? mappingsMap.get(selectedMappingKey) : undefined
  const hasMapping = !!selectedMapping

  // Il modale "Testa URL Stremio" mostra lo stato SALVATO (stesso URL dei
  // cataloghi): con preset/slider non ancora salvati la sfumatura in preview
  // non corrisponde. Il confronto segue il formato visualizzato (in landscape
  // la preview mostra il profilo Orizzontale, non i flat).
  const isLandscapeTuning = ed.posterShape === "landscape"
  const gradientDirty = useMemo(() => isGradientDirtyForShape(
    isLandscapeTuning
      ? { ...ed.landscapeBlur }
      : {
        gradientHeight: ed.gradientHeight, blurEnabled: ed.blurEnabled,
        blurIntensity: ed.blurIntensity, blurFade: ed.blurFade, blurDarkness: ed.blurDarkness,
        tintStrength: ed.tintStrength, topShade: ed.topShade, topShadeHeight: ed.topShadeHeight,
      },
    selectedMapping ?? null,
    isLandscapeTuning
      ? {
        gradientHeight: ed.landscape?.gradientHeight ?? ed.defaultGradientHeight,
        blurEnabled: ed.landscape?.blurEnabled ?? ed.defaultBlurEnabled,
        blurIntensity: ed.landscape?.blurIntensity ?? ed.defaultBlurIntensity,
        blurFade: ed.landscape?.blurFade ?? ed.defaultBlurFade ?? 70,
        blurDarkness: ed.landscape?.blurDarkness ?? ed.defaultBlurDarkness,
        tintStrength: ed.landscape?.tintStrength ?? ed.defaultTintStrength,
        topShade: ed.landscape?.topShade ?? ed.defaultTopShade,
        topShadeHeight: ed.landscape?.topShadeHeight ?? ed.defaultTopShadeHeight,
      }
      : {
        gradientHeight: ed.defaultGradientHeight, blurEnabled: ed.defaultBlurEnabled,
        blurIntensity: ed.defaultBlurIntensity, blurFade: ed.defaultBlurFade, blurDarkness: ed.defaultBlurDarkness,
        tintStrength: ed.defaultTintStrength, topShade: ed.defaultTopShade,
        topShadeHeight: ed.defaultTopShadeHeight,
      },
    ed.posterShape,
  ), [ed.landscapeBlur, ed.gradientHeight, ed.blurEnabled, ed.blurIntensity, ed.blurFade, ed.blurDarkness, ed.tintStrength, ed.topShade, ed.topShadeHeight, ed.landscape, ed.defaultGradientHeight, ed.defaultBlurEnabled, ed.defaultBlurIntensity, ed.defaultBlurFade, ed.defaultBlurDarkness, ed.defaultTintStrength, ed.defaultTopShade, ed.defaultTopShadeHeight, ed.posterShape, selectedMapping, isLandscapeTuning])

  // Il modale mostra lo stato SALVATO: anche poster/sfondo/formato/logo non
  // ancora salvati divergono dalla preview (Best Fit orizzontale scelto ma
  // non salvato → Stremio mostra ancora il primo TMDB).
  const previewPosterFilePath = previewPoster?.file_path ?? null
  const previewCustomPosterUrl = previewPosterFilePath && isCustomPosterUrl(previewPosterFilePath) ? previewPosterFilePath : null
  // Landscape current base (same derivation as the portrait one above): a
  // selected custom tile counts as custom, never as a TMDB backdropPath.
  const selectedBackdropFilePath = ed.selectedBackdrop?.file_path ?? null
  const selectedCustomBackdropUrl = selectedBackdropFilePath && isCustomPosterUrl(selectedBackdropFilePath) ? selectedBackdropFilePath : null

  const artworkDirty = useMemo(() => isArtworkDirty(
    {
      posterPath: previewPosterFilePath,
      customPosterUrl: previewCustomPosterUrl,
      backdropPath: selectedBackdropFilePath,
      customBackdropUrl: selectedCustomBackdropUrl,
      posterShape: ed.posterShape,
      logoPath: selectedLogo?.file_path ?? null,
      logoDisabled: ed.logoDisabled,
    },
    selectedMapping ?? null,
    ed.defaultPosterShape,
  ), [previewPosterFilePath, previewCustomPosterUrl, selectedBackdropFilePath, selectedCustomBackdropUrl, ed.posterShape, selectedLogo?.file_path, ed.logoDisabled, selectedMapping, ed.defaultPosterShape])

  // Default effettivi del formato visualizzato per i controlli che il mapping
  // può non congelare (badge età, formati A/V, fonti voto): la baseline
  // "salvata" del dirty è `mapping ?? default di forma`, la stessa catena con
  // cui l'apertura inizializza il live — un default globale non è una modifica.
  const mappingVisualDefaults = useMemo(() => ({
    ageBadge: isLandscapeTuning
      ? (ed.landscape?.ageBadge ?? ed.defaultAgeBadge)
      : ed.defaultAgeBadge,
    ageCountry: isLandscapeTuning
      ? (ed.landscape?.ageCountry ?? ed.defaultAgeCountry)
      : ed.defaultAgeCountry,
    ageBadgeStyle: isLandscapeTuning
      ? (ed.landscape?.ageBadgeStyle ?? ed.defaultAgeBadgeStyle)
      : ed.defaultAgeBadgeStyle,
    videoFormats: isLandscapeTuning
      ? (ed.landscape?.videoFormats ?? ed.defaultVideoFormats)
      : ed.defaultVideoFormats,
    ratingSources: ed.defaultRatingSources,
    // Legacy mappings often lack the quality offsets: the live editor opens at
    // the format defaults (-4/+6 portrait, 0/0 landscape), so that is the
    // baseline — never 0.
    qualityBadgeOffsetX: isLandscapeTuning
      ? (ed.landscape?.qualityBadgeOffsetX ?? ed.defaultQualityBadgeOffsetX)
      : ed.defaultQualityBadgeOffsetX,
    qualityBadgeOffsetY: isLandscapeTuning
      ? (ed.landscape?.qualityBadgeOffsetY ?? ed.defaultQualityBadgeOffsetY)
      : ed.defaultQualityBadgeOffsetY,
  }), [isLandscapeTuning, ed.landscape, ed.defaultAgeBadge, ed.defaultAgeCountry, ed.defaultAgeBadgeStyle, ed.defaultVideoFormats, ed.defaultRatingSources, ed.defaultQualityBadgeOffsetX, ed.defaultQualityBadgeOffsetY])

  const mappingDirtyBase = useMemo(() => isMappingDirty(
    {
      artwork: {
        posterPath: previewPosterFilePath,
        customPosterUrl: previewCustomPosterUrl,
        backdropPath: selectedBackdropFilePath,
        customBackdropUrl: selectedCustomBackdropUrl,
        posterShape: ed.posterShape,
        logoPath: selectedLogo?.file_path ?? null,
        logoDisabled: ed.logoDisabled,
      },
      gradient: isLandscapeTuning
        ? { ...ed.landscapeBlur }
        : {
          gradientHeight: ed.gradientHeight, blurEnabled: ed.blurEnabled,
          blurIntensity: ed.blurIntensity, blurFade: ed.blurFade, blurDarkness: ed.blurDarkness,
          tintStrength: ed.tintStrength, topShade: ed.topShade, topShadeHeight: ed.topShadeHeight,
        },
      logoScale: ed.logoScale,
      logoOffsetX: ed.logoOffsetX,
      logoOffsetY: ed.logoOffsetY,
      topBadgeScale: ed.topBadgeScale,
      topBadgeOffsetX: ed.topBadgeOffsetX,
      topBadgeOffsetY: ed.topBadgeOffsetY,
      extraBadgeScale: ed.extraBadgeScale,
      extraBadgeOffsetX: ed.extraBadgeOffsetX,
      extraBadgeOffsetY: ed.extraBadgeOffsetY,
      genreBadgeScale: ed.genreBadgeScale,
      genreBadgeOffsetX: ed.genreBadgeOffsetX,
      genreBadgeOffsetY: ed.genreBadgeOffsetY,
      qualityBadgeScale: ed.qualityBadgeScale,
      qualityBadgeOffsetX: ed.qualityBadgeOffsetX,
      qualityBadgeOffsetY: ed.qualityBadgeOffsetY,
      separateBadgeScale: ed.separateBadgeScale,
      separateBadgeOffsetX: ed.separateBadgeOffsetX,
      separateBadgeOffsetY: ed.separateBadgeOffsetY,
      badgeItemTransforms: ed.badgeItemTransforms,
      networkLogoScale: ed.networkLogoScale,
      networkLogoOffsetX: ed.networkLogoOffsetX,
      networkLogoOffsetY: ed.networkLogoOffsetY,
      backdropScale: ed.backdropScale,
      backdropOffsetX: ed.backdropOffsetX,
      backdropOffsetY: ed.backdropOffsetY,
      globalBadges: ed.globalBadges,
      rankingBadges: ed.rankingBadges,
      badgeGenre: ed.badgeGenre,
      badgeYear: ed.badgeYear,
      badgeRating: ed.badgeRating,
      badgeQuality: ed.badgeQuality,
      customRatings: ed.customRatings,
      separateRatings: ed.separateRatings,
      separateRatingsStyle: ed.separateRatingsStyle,
      posterLayout: ed.posterLayout,
      posterFreshScope: ed.posterFreshScope,
      networkLogo: ed.networkLogo,
      ribbonEnabled: ed.ribbonEnabled,
      networkLogoPosition: ed.networkLogoPosition,
      logoAnchor: ed.logoAnchor,
      qualityAnchor: ed.qualityAnchor,
      networkFrame: ed.networkFrame,
      qualityFrame: ed.qualityFrame,
      separateFrame: ed.separateFrame,
      logoFrame: ed.logoFrame,
      rankFrame: ed.rankFrame,
      extraFrame: ed.extraFrame,
      genreFrame: ed.genreFrame,
      separateAnchor: ed.separateAnchor,
      topBadgeAnchor: ed.topBadgeAnchor,
      extraBadgeAnchor: ed.extraBadgeAnchor,
      bottomAnchor: ed.bottomAnchor,
      networkLogoFollowTitle: ed.networkLogoFollowTitle,
      qualityBadgeStyle: ed.qualityBadgeStyle,
      qualityGroupLayout: ed.qualityGroupLayout,
      badgeStyle: ed.badgeStyle,
      rankingBadgeStyle: ed.rankingBadgeStyle,
      extraBadgeStyle: ed.extraBadgeStyle,
      badgeFont: ed.badgeFont,
      awardBadgeStyle: ed.awardBadgeStyle,
      customBadge: ed.customBadge,
      ageBadge: ed.ageBadge,
      ageCountry: ed.ageCountry,
      ageBadgeStyle: ed.ageBadgeStyle,
      videoFormats: ed.videoFormats,
      ratingSources: ed.ratingSources,
      seasonalTheme: ed.seasonalTheme,
      // Accent: valori live raw (la provenance manuale la decide la lib con
      // la stessa `isManualAccent` del save — mai un hex auto congelato).
      accentColor,
      autoAccentColor,
      // Logo testuale: text-as-logo è una sorgente logo persistita.
      logoText: ed.logoText,
      logoFont: ed.logoFont,
      // Base portrait corrente (crop 2:3): congela/azzera al save portrait.
      portraitBackdropPath: portraitBaseBackdropPath,
    },
    selectedMapping ?? null,
    isLandscapeTuning
      ? {
        gradientHeight: ed.landscape?.gradientHeight ?? ed.defaultGradientHeight,
        blurEnabled: ed.landscape?.blurEnabled ?? ed.defaultBlurEnabled,
        blurIntensity: ed.landscape?.blurIntensity ?? ed.defaultBlurIntensity,
        blurFade: ed.landscape?.blurFade ?? ed.defaultBlurFade ?? 70,
        blurDarkness: ed.landscape?.blurDarkness ?? ed.defaultBlurDarkness,
        tintStrength: ed.landscape?.tintStrength ?? ed.defaultTintStrength,
        topShade: ed.landscape?.topShade ?? ed.defaultTopShade,
        topShadeHeight: ed.landscape?.topShadeHeight ?? ed.defaultTopShadeHeight,
      }
      : {
        gradientHeight: ed.defaultGradientHeight, blurEnabled: ed.defaultBlurEnabled,
        blurIntensity: ed.defaultBlurIntensity, blurFade: ed.defaultBlurFade, blurDarkness: ed.defaultBlurDarkness,
        tintStrength: ed.defaultTintStrength, topShade: ed.defaultTopShade,
        topShadeHeight: ed.defaultTopShadeHeight,
      },
    ed.defaultPosterShape,
    mappingVisualDefaults,
  ), [previewPosterFilePath, ed.networkFrame, ed.qualityFrame, ed.separateFrame, ed.logoFrame, ed.rankFrame, ed.extraFrame, ed.genreFrame, previewCustomPosterUrl, selectedBackdropFilePath, selectedCustomBackdropUrl, selectedLogo?.file_path, selectedMapping, isLandscapeTuning, ed.posterShape, ed.logoDisabled, ed.landscapeBlur, ed.gradientHeight, ed.blurEnabled, ed.blurIntensity, ed.blurFade, ed.blurDarkness, ed.tintStrength, ed.topShade, ed.topShadeHeight, ed.logoScale, ed.logoOffsetX, ed.logoOffsetY, ed.topBadgeScale, ed.topBadgeOffsetX, ed.topBadgeOffsetY, ed.extraBadgeScale, ed.extraBadgeOffsetX, ed.extraBadgeOffsetY, ed.genreBadgeScale, ed.genreBadgeOffsetX, ed.genreBadgeOffsetY, ed.qualityBadgeScale, ed.qualityBadgeOffsetX, ed.qualityBadgeOffsetY, ed.separateBadgeScale, ed.separateBadgeOffsetX, ed.separateBadgeOffsetY, ed.badgeItemTransforms, ed.networkLogoScale, ed.networkLogoOffsetX, ed.networkLogoOffsetY, ed.backdropScale, ed.backdropOffsetX, ed.backdropOffsetY, ed.globalBadges, ed.rankingBadges, ed.badgeGenre, ed.badgeYear, ed.badgeRating, ed.badgeQuality, ed.customRatings, ed.separateRatings, ed.separateRatingsStyle, ed.posterLayout, ed.posterFreshScope, ed.networkLogo, ed.ribbonEnabled, ed.networkLogoPosition, ed.logoAnchor, ed.qualityAnchor, ed.separateAnchor, ed.topBadgeAnchor, ed.extraBadgeAnchor, ed.bottomAnchor, ed.networkLogoFollowTitle, ed.qualityBadgeStyle, ed.qualityGroupLayout, ed.badgeStyle, ed.rankingBadgeStyle, ed.extraBadgeStyle, ed.badgeFont, ed.awardBadgeStyle, ed.customBadge, ed.ageBadge, ed.ageCountry, ed.ageBadgeStyle, ed.videoFormats, ed.ratingSources, ed.seasonalTheme, accentColor, autoAccentColor, ed.logoText, ed.logoFont, portraitBaseBackdropPath, mappingVisualDefaults, ed.landscape, ed.defaultGradientHeight, ed.defaultBlurEnabled, ed.defaultBlurIntensity, ed.defaultBlurFade, ed.defaultBlurDarkness, ed.defaultTintStrength, ed.defaultTopShade, ed.defaultTopShadeHeight, ed.defaultPosterShape])
  const mappingDirty = mappingDirtyBase

  const [saveState, setSaveState] = useState<"idle" | "saving" | "error">("idle")

  // Leave the editor immediately: entering/exiting must stay fast, so the
  // Back/header affordances clear the open title with no prompt. `mappingDirty`
  // still drives the header "unsaved" banner and the saved/emerald state.
  // Destructive delete: the Remove button asks first and only clears the
  // selection on explicit confirm (cancel keeps title + mapping untouched).
  const [pendingRemove, setPendingRemove] = useState<Mapping | null>(null)
  const exitEditor = useCallback(() => {
    setSelected(null)
    setPreviewPoster(null)
    setSelectedLogo(null)
    setPreviewId(null)
  }, [setSelected, setPreviewPoster, setSelectedLogo, setPreviewId])
  const saveStateRef = useRef(saveState)
  saveStateRef.current = saveState
  // Dual-format: stash degli slider non salvati per formato. Senza, passare
  // da A a B e ritorno perderebbe in silenzio le modifiche non salvate di A
  // (lo switch caricherebbe i valori salvati di B sopra quelle di A). Lo
  // stash è per-titolo: cambiando titolo si azzera (identità reale tipo:id).
  // Map (non plain object): le mutation via metodi non violano la regola
  // react-hooks/immutability che flaggava l'assegnazione diretta di `.current`.
  const shapeStashRef = useRef(new Map<"poster" | "landscape", ShapeDraft>())
  // Provenance scala titolo per formato (correzione c1): lo stash sopra salva
  // il valore mostrato ma non se è auto o esplicito — senza, il ritorno al
  // formato promuoverebbe un auto a esplicito (setLogoScale di default marca
  // explicit) e un 100 automatico Fresh diventerebbe un 100 Standard baked.
  const shapeLogoExplicitRef = useRef(new Map<"poster" | "landscape", boolean>())
  // Logo identity per shape (same boundary as the stashes above): the editor
  // keeps ONE live logo identity, so a shape switch stashes the leaving
  // shape's identity and restores the arriving one. Without this a landscape
  // logo stayed live when returning to a portrait clean (and the next save
  // wrote it back onto the portrait flat, resurrecting the leak).
  const shapeLogoIdentityRef = useRef(new Map<"poster" | "landscape", {
    logo: TMDBImage | null
    logoDisabled: boolean
    logoText: string
    logoFont: BadgeFont
    logoAutoSelected: boolean
  }>())
  // Landscape backdrop-selection stash, per title (landscape → portrait →
  // landscape): entering portrait always clears selectedBackdrop (the
  // vertical preview must not carry `backdrop=`), but the unsaved landscape
  // selection must survive the round-trip — custom tiles included. Only
  // non-null selections (an intentional clear stays clear and follows the
  // init effect's mapping/auto logic). Identity-gated like the stashes above.
  const backdropStashRef = useRef<{ key: string | null, backdrop: TMDBImage | null }>({ key: null, backdrop: null })
  // Stash per-titolo con reset affidabile al cambio selezione (correzione
  // ciclo 3): l'azzeramento vive in un effetto guidato dall'identità reale
  // del titolo (tipo:id), non nel solo controllo stale dentro
  // handleShapeChange — un callback con closure vecchia non può essere
  // l'unico reset. Il reset avviene all'apertura del titolo, PRIMA di
  // qualsiasi edit dell'utente sul nuovo titolo: gli edit correnti dopo
  // l'apertura appartengono al nuovo titolo e vanno stashati normalmente
  // al primo switch di formato (mai scartati). La chiave è uno state (non
  // un ref assegnato dentro gli hook: react-hooks/immutability vieta
  // `ref.current =` sui valori catturati dagli hook); le Map restano ref
  // perché le mutation via metodi sono consentite. Dichiarato prima di
  // handleSave perché la chiave entra nelle sue dipendenze.
  const [shapeStashKey, setShapeStashKey] = useState<string | null>(null)
  // Per-title identity for the shape stash (local + shared): the user
  // namespace qualifies the title so two spaces editing the same title in
  // one session never share unsaved drafts. New (unsaved) titles still carry
  // a real media_type:id, so they own a distinct key too — only the
  // nothing-selected state shares the inert "new" bucket (no save possible).
  const selectedStashKey = selected ? perTitleDraftKey(currentUserId, selected.media_type, selected.id) : "new"
  // Stable access to the shared draft store (PosterEditorContext callbacks
  // are stable; the ref keeps the title-change effect and the shape-switch
  // handler off the `ed` identity so neither resets nor re-creates on every
  // editor tick).
  const sharedDraftsRef = useRef({ stash: ed.stashShapeDraft, reset: ed.resetShapeDraftsForTitle })
  sharedDraftsRef.current = { stash: ed.stashShapeDraft, reset: ed.resetShapeDraftsForTitle }
  useEffect(() => {
    shapeStashRef.current.clear()
    shapeLogoExplicitRef.current.clear()
    shapeLogoIdentityRef.current.clear()
    backdropStashRef.current = { key: null, backdrop: null }
    setShapeStashKey(selectedStashKey)
    // A pending destructive confirm belongs to the title it was opened on:
    // a title switch never leaves a stale delete prompt behind.
    setPendingRemove(null)
    // Claim shared ownership for the new title (drops the previous title's
    // entry): a new title identity can never consume the old title's draft.
    sharedDraftsRef.current.reset(selectedStashKey)
  }, [selectedStashKey])
  // Returns whether the staged draft reached the server (false while another
  // save is in flight or on failure), so callers can keep the draft intact.
  const handleSave = useCallback(async (): Promise<boolean> => {
    if (saveStateRef.current === "saving") return false
    // Synchronous guard: the ref assignment above only runs on render, so a
    // second call before rerender would slip through — mark in-flight now.
    saveStateRef.current = "saving"
    setSaveState("saving")
    try {
      // Both-shape edits before save: the staged other-shape style values
      // (shape stash, newer than the saved mapping) travel with the save so
      // the non-editing shape's look is preserved verbatim — never the edited
      // live value, never dropped. Absent when the other shape was never
      // visited (boundary from the saved mapping). Identity-gated: the stash
      // belongs to exactly one title (shapeStashKey) — after opening
      // title B, title A's stash must never be forwarded into B's save.
      const otherShape = ed.posterShape === "landscape" ? "poster" : "landscape"
      const saveKey = selected ? perTitleDraftKey(currentUserId, selected.media_type, selected.id) : "new"
      const stashed = shapeStashKey === saveKey
        ? (shapeStashRef.current.get(otherShape) ?? null)
        : null
      const ok = await saveConfig(stashed ? { otherShapeStash: stashed } : undefined)
      if (ok !== false) {
        saveStateRef.current = "idle"
        setSaveState("idle")
        setSaveFlash(true)
        if (saveFlashTimerRef.current) clearTimeout(saveFlashTimerRef.current)
        saveFlashTimerRef.current = setTimeout(() => setSaveFlash(false), 600)
        return true
      }
      saveStateRef.current = "error"
      setSaveState("error")
      return false
    } catch {
      saveStateRef.current = "error"
      setSaveState("error")
      return false
    }
  }, [saveConfig, ed.posterShape, selected, currentUserId, shapeStashKey])

  // Second action: cover-only save shares the progress state (simultaneous
  // actions disabled while saving); on success the context resets the
  // editor visuals to the global defaults, on failure all edits are kept.
  // Shared in-flight guard (anche per Ctrl+S): nessuna delle due azioni parte
  // mentre l'altra è in volo.
  const handleSaveCoverOnly = useCallback(async () => {
    if (saveStateRef.current === "saving") return
    saveStateRef.current = "saving"
    setSaveState("saving")
    try {
      const ok = await saveCoverOnly()
      if (ok) {
        saveStateRef.current = "idle"
        setSaveState("idle")
        setSaveFlash(true)
        if (saveFlashTimerRef.current) clearTimeout(saveFlashTimerRef.current)
        saveFlashTimerRef.current = setTimeout(() => setSaveFlash(false), 600)
      } else {
        saveStateRef.current = "error"
        setSaveState("error")
      }
    } catch {
      saveStateRef.current = "error"
      setSaveState("error")
    }
  }, [saveCoverOnly])

  // Destructive remove: explicit confirm only. Cancel keeps the open title and
  // the saved mapping untouched (the delete here is the F10 path).
  const confirmRemoveMapping = useCallback(() => {
    const mapping = pendingRemove
    setPendingRemove(null)
    if (!mapping) return
    removeMapping(mapping).catch((e) => console.error("[pictorium] Remove mapping failed:", e))
    setSelected(null)
    setPreviewPoster(null)
    setSelectedLogo(null)
    setPreviewId(null)
  }, [pendingRemove, removeMapping, setSelected, setPreviewPoster, setSelectedLogo, setPreviewId])

  // Tile custom di sessione (URL esterni aggiunti via box, non ancora salvati):
  // per-titolo, persistiti in localStorage come i draft (sopravvivono al
  // reload); la verità resta il mapping dopo Salva.
  const [customTiles, setCustomTiles] = useState<TMDBImage[]>(() => loadCustomTiles(selected?.id))
  useEffect(() => {
    setCustomTiles(loadCustomTiles(selected?.id))
  }, [selected?.id])
  useEffect(() => {
    storeCustomTiles(selected?.id, customTiles)
  }, [selected?.id, customTiles])
  // Tile effettivi di sessione (= customTiles) + custom salvato nel mapping
  // (deduplicati per URL): il salvato va in griglia senza tasto rimozione.
  const savedCustomUrl = selectedMapping?.customPosterUrl ?? null
  const savedCustomTile = useMemo(() => {
    if (!savedCustomUrl || !isCustomPosterUrl(savedCustomUrl)) return null
    if (customTiles.some((tile) => tile.file_path === savedCustomUrl)) return null
    // Saved TVDB base reuses the stored mapping language (no new schema):
    // with-text reopens honestly non-clean so reselecting the saved tile
    // never reads as clean; legacy-ambiguous (null) and generic custom URLs
    // keep the historical null.
    const savedLang = isTvdbArtworkUrl(savedCustomUrl) ? (selectedMapping?.language ?? null) : null
    return { file_path: savedCustomUrl, iso_639_1: savedLang, vote_average: 0, width: 0, height: 0 } as TMDBImage
  }, [customTiles, savedCustomUrl, selectedMapping])

  // Landscape session tiles (external URLs added via the box, not saved
  // yet): per-title, persisted in localStorage under a dedicated key (never
  // mixed with portrait/logo); the mapping stays the truth after Save. The key
  // includes the media type (`movie:550`), like the logos. The skip flag owns
  // the title switch (same logo contract).
  const backdropTilesKey = selected ? `${selected.media_type}:${selected.id}` : null
  const [customBackdropTiles, setCustomBackdropTiles] = useState<TMDBImage[]>(() => loadCustomBackdropTiles(backdropTilesKey))
  const skipBackdropStoreRef = useRef(false)
  useEffect(() => {
    skipBackdropStoreRef.current = true
    setCustomBackdropTiles(loadCustomBackdropTiles(backdropTilesKey))
  }, [backdropTilesKey])
  useEffect(() => {
    if (skipBackdropStoreRef.current) {
      skipBackdropStoreRef.current = false
      return
    }
    storeCustomBackdropTiles(backdropTilesKey, customBackdropTiles)
  }, [backdropTilesKey, customBackdropTiles])
  // Effective session tiles (= customBackdropTiles) + saved landscape custom
  // in the mapping (deduplicated by URL): the saved one renders in the grid
  // without a remove button, like the portrait one.
  const savedCustomBackdropUrl = selectedMapping?.customBackdropUrl ?? null
  const savedCustomBackdropTile = useMemo(() => {
    if (!savedCustomBackdropUrl || !isCustomPosterUrl(savedCustomBackdropUrl)) return null
    if (customBackdropTiles.some((tile) => tile.file_path === savedCustomBackdropUrl)) return null
    return { file_path: savedCustomBackdropUrl, iso_639_1: null, vote_average: 0, width: 0, height: 0 } as TMDBImage
  }, [customBackdropTiles, savedCustomBackdropUrl])

  // Session custom logo tiles (external URLs added via the import box, not
  // yet saved): same contract as posters — per title, persisted in
  // localStorage under a separate key; the mapping stays the truth after Save.
  // The key includes the media type (`movie:550`): movie and tv share the
  // numeric id space. The skip flag owns the title switch: without it the
  // store effect would run in the same commit with the NEW key and the OLD
  // tiles, overwriting the incoming title's storage before the load commits.
  const logoTilesKey = selected ? `${selected.media_type}:${selected.id}` : null
  const [customLogoTiles, setCustomLogoTiles] = useState<TMDBImage[]>(() => loadCustomLogoTiles(logoTilesKey))
  const skipLogoStoreRef = useRef(false)
  useEffect(() => {
    skipLogoStoreRef.current = true
    setCustomLogoTiles(loadCustomLogoTiles(logoTilesKey))
  }, [logoTilesKey])
  useEffect(() => {
    if (skipLogoStoreRef.current) {
      skipLogoStoreRef.current = false
      return
    }
    storeCustomLogoTiles(logoTilesKey, customLogoTiles)
  }, [logoTilesKey, customLogoTiles])
  // Live refs for the async remove path: the import box awaits PUT +
  // loadMappings, so a captured closure would read a stale selection. Refs
  // always see the current title/selection without widening the callback deps.
  const selectedLogoRef = useRef(selectedLogo)
  selectedLogoRef.current = selectedLogo
  const customLogoTilesRef = useRef(customLogoTiles)
  customLogoTilesRef.current = customLogoTiles
  const logosRef = useRef(logos)
  logosRef.current = logos
  // Saved custom logo in the mapping for the SHAPE in editing (logo identity
  // is per-shape: landscape profile wins over the portrait flat): shown in
  // the grid without a remove button, like the saved custom base.
  const savedCustomLogoUrl = (() => {
    const savedLogoEff = selectedMapping ? effectiveMappingForShape(selectedMapping, ed.posterShape) : null
    if (savedLogoEff?.logoDisabled === true) return null
    return savedLogoEff?.logoPath && isCustomPosterUrl(savedLogoEff.logoPath)
      ? savedLogoEff.logoPath
      : null
  })()
  const savedCustomLogoTile = useMemo(() => {
    if (!savedCustomLogoUrl) return null
    if (customLogoTiles.some((tile) => tile.file_path === savedCustomLogoUrl)) return null
    return { file_path: savedCustomLogoUrl, iso_639_1: null, vote_average: 0, width: 0, height: 0 } as TMDBImage
  }, [customLogoTiles, savedCustomLogoUrl])

  // Mobile: dopo il tap su un poster salta ad "Anteprima" (nella tab Poster
  // non si vedrebbe alcun feedback). Solo sotto lg, dove lo switcher esiste;
  // su desktop resti dove sei per confrontare varianti.
  // Landscape: without an explicit backdrop, select one automatically.
  // - Title whose mapping HAS a backdrop: restore the saved one
  //   (never overwritten by the first TMDB entry).
  // - Mapping saved explicitly in landscape WITHOUT a backdrop: the user
  //   chose the "automatic TMDB backdrop" fallback on clear (landscape saves
  //   persist null, portrait saves preserve the previous value). Never
  //   override that choice with an auto-pick.
  // - Fresh title or legacy (portrait/shapeless) mapping without backdrop:
  //   first VISIBLE backdrop (same eligibility as the BackdropOptions grid:
  //   clean and not excluded — never an invisible localized tile as the
  //   "first image").
  // Init once per title lifecycle in landscape: a voluntary deselection
  // (clear) stays empty, never reselected; leaving landscape clears the mark
  // so re-entering reinitializes (historical shape-switch behavior).
  const backdropInitKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (!selectedMappingKey) {
      backdropInitKeyRef.current = null
      return
    }
    if (ed.posterShape !== "landscape") {
      backdropInitKeyRef.current = null
      return
    }
    if (backdropInitKeyRef.current === selectedMappingKey) return
    if (ed.selectedBackdrop) {
      backdropInitKeyRef.current = selectedMappingKey
      return
    }
    // Saved landscape custom base: direct restore of the custom tile (never
    // the TMDB auto-pick, never the fallback backdropPath — the custom is the
    // effective base, like the renderer). Direct, not selectBackdrop (it would
    // reset the mapping/profile scale and offsets).
    const savedCustomBackdrop = selectedMapping?.customBackdropUrl && isCustomPosterUrl(selectedMapping.customBackdropUrl)
      ? selectedMapping.customBackdropUrl
      : null
    if (savedCustomBackdrop) {
      ed.setSelectedBackdrop({ file_path: savedCustomBackdrop, iso_639_1: null, vote_average: 0, width: 0, height: 0 })
      backdropInitKeyRef.current = selectedMappingKey
      return
    }
    // Mai riselezionare uno sfondo escluso: dopo l'esclusione dell'unico
    // sfondo l'autosave invia backdropPath:null e la selezione resta nulla.
    const excluded = new Set(ed.excludedBackdrops ?? [])
    if (selectedMapping?.backdropPath) {
      if (excluded.has(selectedMapping.backdropPath)) {
        backdropInitKeyRef.current = selectedMappingKey
        return
      }
      // Ripristino diretto (NON selectBackdrop: quello azzererebbe
      // backdropScale/offset già caricati dal mapping).
      const saved = ed.backdrops.find((b) => b.file_path === selectedMapping.backdropPath)
      ed.setSelectedBackdrop(saved ?? { file_path: selectedMapping.backdropPath, iso_639_1: null, vote_average: 0, width: 0, height: 0 })
      backdropInitKeyRef.current = selectedMappingKey
      return
    }
    // A mapping saved explicitly in landscape without a backdrop is an
    // intentional "automatic TMDB backdrop" choice (see saveConfig:
    // landscape saves write null on clear, portrait saves preserve the
    // previous value). Keep it empty; legacy portrait/shapeless mappings
    // without a backdrop fall through to the first-visible auto-pick below.
    if (hasMapping && (selectedMapping?.posterShape ?? null) === "landscape") {
      backdropInitKeyRef.current = selectedMappingKey
      return
    }
    const first = ed.backdrops.find((b) => b.iso_639_1 === null && !excluded.has(b.file_path))
    if (!first) return
    void selectBackdrop(first)
    backdropInitKeyRef.current = selectedMappingKey
  }, [ed.posterShape, ed.selectedBackdrop, hasMapping, selectedMapping, selectedMappingKey, ed.backdrops, ed.excludedBackdrops, selectBackdrop]) // eslint-disable-line react-hooks/exhaustive-deps -- dipendenze granulari intenzionali: `ed` intero rifarebbe scattare l'effetto a ogni tick editor

  const cleanPoster = previewPoster?.iso_639_1 === null

  // Landscape: senza logo seleziona in automatico il best logo (la base è
  // il backdrop, senza testo) — parità con l'apertura diretta in Orizzontale
  // (applyLoadedSelection, ramo defaultPosterShape landscape: stesso
  // selectBestLogo con lang + original_language). Il cambio formato
  // (handleShapeChange) non toccava mai il logo: da portrait senza clean
  // si restava senza logo fino a selezione manuale. Mai quando l'utente ha
  // rimosso il logo a mano (logoDisabled, con o senza mapping salvato) o
  // ne ha già uno.
  // Portrait: auto-selezione SOLO su una base pulita, cioè senza titolo già
  // cotto nell'immagine. Due basi lo sono: un poster clean (iso_639_1 null,
  // con clean abilitati) e la base automatica del server composta da backdrop
  // 2:3 + logo (ramo `previewBaseAuto`, esposto da `portraitBaseBackdropPath`).
  // Su un poster in lingua il titolo è nell'immagine: un logo sopra sarebbe un
  // doppio titolo, ed è il motivo per cui in verticale non c'è mai stata
  // auto-selezione. La scelta manuale resta sovrana: un logo già selezionato
  // (o una rimozione a mano) non viene mai scavalcato, e la rimozione manuale
  // non viene reintrodotta dopo (logoDisabled). Passando a un poster in lingua
  // `selectPoster` azzera già il logo in stato: qui non c'è nulla da togliere.
  useEffect(() => {
    const cleanBase = cleanPoster && !ed.defaultDisableCleanPosters
    const backdropBaseAuto = portraitBaseBackdropPath !== null
    if (selectedLogo) {
      // Ritorno in Verticale su una base col titolo già cotto (poster in
      // lingua): il logo auto-installato per l'Orizzontale (dove la base è il
      // backdrop senza testo) non va ereditato, altrimenti è un doppio titolo
      // — lo stesso invariante del ramo auto sotto e del renderer. Solo gli
      // auto: una scelta manuale o un override salvato (provenienza false)
      // restano sovrani. Su una base verticale textless (poster clean, base
      // auto da backdrop) il logo auto resta: è legittimo anche in verticale.
      // Il ritiro è SOLO live: la provenienza auto resta marcata (true) così il
      // save non scambia questo ritiro per un "no logo" esplicito e conserva il
      // `logoPath` salvato (il salvataggio non vive qui).
      if (ed.posterShape !== "landscape" && ed.logoAutoSelected && !cleanBase && !backdropBaseAuto) {
        setSelectedLogo(null)
      }
      return
    }
    if (ed.logoDisabled) return
    if (logos.length === 0) return
    if (ed.posterShape !== "landscape" && !cleanBase && !backdropBaseAuto) return
    const autoLogo = selectBestLogo(logos, lang, titleOrigLang ?? undefined)
    if (!autoLogo) return
    void selectLogo(autoLogo, { auto: true })
  }, [ed.posterShape, ed.logoDisabled, ed.defaultDisableCleanPosters, ed.logoAutoSelected, cleanPoster, portraitBaseBackdropPath, selectedLogo, logos, lang, titleOrigLang, selectLogo, setSelectedLogo])

  // Dual-format: stash degli slider non salvati per formato. Senza, passare
  // da A a B e ritorno perderebbe in silenzio le modifiche non salvate di A
  // (lo switch caricherebbe i valori salvati di B sopra quelle di A). Lo
  // stash è per-titolo: cambiando titolo si azzera (identità reale tipo:id).
  // Map (non plain object): le mutation via metodi non violano la regola
  // react-hooks/immutability che flaggava l'assegnazione diretta di `.current`.
  // (Dichiarazione spostata sopra handleSave: la chiave di identità entra
  // nelle dipendenze del save e deve precederlo.)
  // Cambio formato: portrait deseleziona sempre lo sfondo (in verticale
  // `poster=` + `backdrop=` comporrebbero la banda sopra il poster),
  // landscape lascia fare all'effetto sopra. Gli slider passano al profilo
  // del formato scelto (stash non salvato > profilo salvato), così la
  // preview WYSIWYG mostra il tuning reale di quel formato.
  const handleShapeChange = useCallback((next: "poster" | "landscape") => {
    const prev = ed.posterShape
    if (prev === next) return
    // Stash per-titolo con identità reale del titolo (namespace + tipo:id
    // selezionato via perTitleDraftKey): due titoli nuovi/non salvati non
    // condividono mai lo stash. Solo senza selezione si usa la chiave
    // generica "new". Il reset affidabile vive
    // nell'effetto su selectedStashKey sopra; qui si riallinea solo in caso
    // di closure/effetto non ancora scattato — e si stashano SEMPRE i live
    // correnti: dopo l'apertura del nuovo titolo i live appartengono al
    // nuovo titolo (open inizializza sul nuovo), quindi scartarli
    // perderebbe gli edit validi dell'utente prima del primo switch.
    const stashKey = selected ? perTitleDraftKey(currentUserId, selected.media_type, selected.id) : "new"
    if (shapeStashKey !== stashKey) {
      shapeStashRef.current.clear()
      shapeLogoExplicitRef.current.clear()
      shapeLogoIdentityRef.current.clear()
      setShapeStashKey(stashKey)
    }
    // Dopo il riallineamento qui sopra lo stash appartiene per costruzione
    // al titolo corrente (o era già suo, o è stato appena azzerato): le
    // letture sotto usano le Map direttamente, senza gate stale.
    // Singolo oggetto draft (mai due copie della lista campi): il locale e
    // lo shared store ricevono lo stesso contenuto (clonato dal ricevente).
    const draft: ShapeDraft = {
      logoScale: ed.logoScale, logoOffsetX: ed.logoOffsetX, logoOffsetY: ed.logoOffsetY,
      // Logo identity per shape: the draft carries the leaving shape's own
      // identity (the save boundary consumes it verbatim for the other shape's
      // flat/profile) — never the arriving shape's live logo.
      logoDisabled: ed.logoDisabled,
      logoPath: selectedLogo?.file_path ?? null,
      logoText: ed.logoText,
      logoFont: ed.logoFont,
      topBadgeScale: ed.topBadgeScale, topBadgeOffsetX: ed.topBadgeOffsetX, topBadgeOffsetY: ed.topBadgeOffsetY,
      extraBadgeScale: ed.extraBadgeScale, extraBadgeOffsetX: ed.extraBadgeOffsetX, extraBadgeOffsetY: ed.extraBadgeOffsetY,
      genreBadgeScale: ed.genreBadgeScale, genreBadgeOffsetX: ed.genreBadgeOffsetX, genreBadgeOffsetY: ed.genreBadgeOffsetY,
      qualityBadgeScale: ed.qualityBadgeScale, qualityBadgeOffsetX: ed.qualityBadgeOffsetX, qualityBadgeOffsetY: ed.qualityBadgeOffsetY,
      separateBadgeScale: ed.separateBadgeScale,
      separateBadgeOffsetX: ed.separateBadgeOffsetX,
      separateBadgeOffsetY: ed.separateBadgeOffsetY,
      badgeItemTransforms: ed.badgeItemTransforms,
      separateRatingsStyle: ed.separateRatingsStyle,
      posterLayout: ed.posterLayout,
      posterFreshScope: ed.posterFreshScope,
      qualityGroupLayout: ed.qualityGroupLayout,
      networkLogoScale: ed.networkLogoScale, networkLogoOffsetX: ed.networkLogoOffsetX, networkLogoOffsetY: ed.networkLogoOffsetY,
      networkLogoFollowTitle: ed.networkLogoFollowTitle,
      // Stili/toggle per formato: stessa regola del tuning (ogni formato
      // ricorda la propria veste non salvata senza toccare l'altro).
      showBadges: ed.globalBadges, rankingBadges: ed.rankingBadges,
      badgeGenre: ed.badgeGenre, badgeYear: ed.badgeYear, badgeRating: ed.badgeRating, badgeQuality: ed.badgeQuality,
      // Badge età per-titolo per formato: ogni formato ricorda la propria
      // scelta non salvata senza toccare l'altro (come gli stili sopra).
      ageBadge: ed.ageBadge, ageCountry: ed.ageCountry, ageBadgeStyle: ed.ageBadgeStyle,
      awardBadgeStyle: ed.awardBadgeStyle,
      customRatings: ed.customRatings, separateRatings: ed.separateRatings,
      badgeStyle: ed.badgeStyle, rankingBadgeStyle: ed.rankingBadgeStyle, extraBadgeStyle: ed.extraBadgeStyle,
      badgeFont: ed.badgeFont, qualityBadgeStyle: ed.qualityBadgeStyle, videoFormats: ed.videoFormats,
      networkLogo: ed.networkLogo, networkLogoPosition: ed.networkLogoPosition, ribbonEnabled: ed.ribbonEnabled,
      logoAnchor: ed.logoAnchor,
      qualityAnchor: ed.qualityAnchor,
      networkFrame: ed.networkFrame,
      qualityFrame: ed.qualityFrame,
      separateFrame: ed.separateFrame,
      logoFrame: ed.logoFrame,
      rankFrame: ed.rankFrame,
      extraFrame: ed.extraFrame,
      genreFrame: ed.genreFrame,
      separateAnchor: ed.separateAnchor,
      topBadgeAnchor: ed.topBadgeAnchor,
      extraBadgeAnchor: ed.extraBadgeAnchor,
      bottomAnchor: ed.bottomAnchor,
      // Visuali un tempo condivisi, per-formato come gli stili sopra: ogni
      // formato ricorda i propri non salvati. Accent: solo il manuale viaggia
      // (null = automatico esplicito); un auto effettivo non si congela mai
      // nello stash — il ripristino materializza l'effettivo (sotto), quindi
      // un null stashato non è mai un inherit intoccato. Preset a coppia.
      customBadge: ed.customBadge,
      accentColor: isManualAccent(accentColor, autoAccentColor) ? accentColor : null,
      // Sfumatura ESCLUSA: ha profili dedicati per formato (flat = portrait,
      // landscapeBlur = landscape) e non passa più dallo stash.
    }
    shapeLogoExplicitRef.current.set(prev, ed.logoScaleExplicit)
    shapeStashRef.current.set(prev, draft)
    // Same identity boundary for the logo (the stash above carries it for the
    // save; this keeps the live editor restore cheap and provenance-aware).
    shapeLogoIdentityRef.current.set(prev, {
      logo: selectedLogo ?? null,
      logoDisabled: ed.logoDisabled,
      logoText: ed.logoText,
      logoFont: ed.logoFont,
      logoAutoSelected: ed.logoAutoSelected,
    })
    // Mirror nello shared store (stesso contenuto, clonato dal ricevente):
    // gli autosave di esclusione risolvono da qui lo staged dell'altro
    // formato sullo stesso boundary del Save manuale. Solo con selezione
    // reale: il bucket "new" senza titolo non salva mai.
    if (selected) sharedDraftsRef.current.stash(stashKey, prev, draft)
    // Stash/restore the landscape backdrop selection (see ref above): the
    // stash happens BEFORE the portrait clear; restoring on landscape entry
    // uses setSelectedBackdrop directly (never selectBackdrop: it would reset
    // scale/offset), so the init effect sees a selection and skips the
    // mapping/auto fallback.
    if (prev === "landscape") {
      backdropStashRef.current = { key: stashKey, backdrop: ed.selectedBackdrop ?? null }
    }
    if (next === "poster") removeBackdrop()
    if (next === "landscape" && backdropStashRef.current.key === stashKey && backdropStashRef.current.backdrop) {
      ed.setSelectedBackdrop(backdropStashRef.current.backdrop)
    }
    ed.setPosterShape(next)
    ed.setLogoAlign(next === "landscape" ? (ed.defaultLogoAlign ?? "left") : "center")
    // Restore the arriving shape's logo identity: its own staged draft first
    // (both-shape edits before a save), else the saved mapping's shape-
    // effective identity (explicit override, same as a reopen), else keep the
    // live identity (shape never visited and no saved mapping). The leaving
    // shape's identity was stashed above: the same title's portrait clean and
    // landscape logo never overwrite each other.
    {
      const stashedLogoIdentity = shapeLogoIdentityRef.current.get(next)
      if (stashedLogoIdentity) {
        setSelectedLogo(stashedLogoIdentity.logo)
        ed.setLogoDisabled(stashedLogoIdentity.logoDisabled)
        ed.setLogoText(stashedLogoIdentity.logoText)
        ed.setLogoFont(stashedLogoIdentity.logoFont)
        ed.setLogoAutoSelected(stashedLogoIdentity.logoAutoSelected)
      } else if (selectedMapping) {
        const savedLogoEff = effectiveMappingForShape(selectedMapping, next)
        const savedLogoDisabled = savedLogoEff?.logoDisabled === true
        const savedLogoPath = savedLogoDisabled ? null : (savedLogoEff?.logoPath ?? null)
        const foundSavedLogo = savedLogoPath ? (logos.find((l) => l.file_path === savedLogoPath) ?? null) : null
        setSelectedLogo(savedLogoPath
          ? (foundSavedLogo ?? { file_path: savedLogoPath, iso_639_1: selectedMapping.language ?? null, vote_average: 0, width: 0, height: 0 })
          : null)
        ed.setLogoDisabled(savedLogoDisabled)
        ed.setLogoText(savedLogoEff?.logoText ?? "")
        ed.setLogoFont(savedLogoEff?.logoFont ?? TEXT_LOGO_DEFAULT_FONT)
        // Saved identity = explicit override: the auto-withdrawal rule never
        // removes it (same provenance as a reopen).
        ed.setLogoAutoSelected(false)
      }
    }
    // Fallback a tre livelli: stash non salvato > profilo salvato > default
    // globali Orizzontale (solo in landscape: senza, il primo ingresso in
    // landscape mostrerebbe i valori portrait invece dei default Orizzontale).
    // La calibrazione +10/-10 vive nel renderer (invisibile, slider a 0).
    // La sfumatura è esclusa (profili dedicati flat/landscapeBlur).
    const landFallback: Partial<LandscapeSettings> | null = next === "landscape" ? (ed.landscape ?? null) : null
    // Consumo dallo stash appena riallineato (appartiene al titolo corrente
    // per costruzione, vedi sopra): nessuna lettura cross-titolo possibile.
    const stashForRead = shapeStashRef.current
    const src = stashForRead?.get(next)
      ?? (selectedMapping ? effectiveMappingForShape(selectedMapping, next) : null)
      ?? landFallback
    if (src) {
      // Provenance ripristinata dallo stash (correzione c1): un auto resta
      // auto (preview sentinel, rank-effect lo riallinea), un esplicito resta
      // esplicito. Senza stash di provenance, l'assenza nel profilo salvato
      // (null) resta auto, il valore salvato resta esplicito. La provenance
      // segue lo stesso riallineamento dello stash (stesso titolo).
      const stashedExplicit = stashForRead ? shapeLogoExplicitRef.current.get(next) : undefined
      const srcHasExplicit = src.logoScale != null
      if (stashedExplicit !== undefined) {
        // Stash di formato: valore + provenance dello stesso formato.
        // src.logoScale assente ma stash presente = il formato non aveva scala
        // propria: si tiene il live corrente marcando la provenance stashed.
        ed.setLogoScale(src.logoScale ?? ed.logoScale, stashedExplicit ? undefined : { auto: true })
      } else if (srcHasExplicit) {
        // Profilo salvato/default senza stash: valore esplicito salvato.
        ed.setLogoScale(src.logoScale as number)
      }
      // Altrimenti (nessuno stash, nessun valore nel profilo): live e
      // provenance intatti — mai promuovere/demotivare in silenzio.
      ed.setLogoOffsetX(src.logoOffsetX ?? landFallback?.logoOffsetX ?? ed.logoOffsetX)
      ed.setLogoOffsetY(src.logoOffsetY ?? landFallback?.logoOffsetY ?? ed.logoOffsetY)
      ed.setTopBadgeScale(src.topBadgeScale ?? landFallback?.topBadgeScale ?? ed.topBadgeScale, { materialize: false })
      ed.setTopBadgeOffsetX(src.topBadgeOffsetX ?? landFallback?.topBadgeOffsetX ?? ed.topBadgeOffsetX, { materialize: false })
      ed.setTopBadgeOffsetY(src.topBadgeOffsetY ?? landFallback?.topBadgeOffsetY ?? ed.topBadgeOffsetY, { materialize: false })
      // Independent extra: stash, then saved profile, then null (never live
      // values from the other shape nor classifica defaults; null = legacy fallback).
      ed.setExtraBadgeScale(src.extraBadgeScale ?? landFallback?.extraBadgeScale ?? null)
      ed.setExtraBadgeOffsetX(src.extraBadgeOffsetX ?? landFallback?.extraBadgeOffsetX ?? null)
      ed.setExtraBadgeOffsetY(src.extraBadgeOffsetY ?? landFallback?.extraBadgeOffsetY ?? null)
      ed.setGenreBadgeScale(src.genreBadgeScale ?? landFallback?.genreBadgeScale ?? ed.genreBadgeScale)
      ed.setGenreBadgeOffsetX(src.genreBadgeOffsetX ?? landFallback?.genreBadgeOffsetX ?? ed.genreBadgeOffsetX)
      ed.setGenreBadgeOffsetY(src.genreBadgeOffsetY ?? landFallback?.genreBadgeOffsetY ?? ed.genreBadgeOffsetY)
      ed.setQualityBadgeScale(src.qualityBadgeScale ?? landFallback?.qualityBadgeScale ?? ed.qualityBadgeScale)
      ed.setQualityBadgeOffsetX(src.qualityBadgeOffsetX ?? landFallback?.qualityBadgeOffsetX ?? ed.qualityBadgeOffsetX)
      ed.setQualityBadgeOffsetY(src.qualityBadgeOffsetY ?? landFallback?.qualityBadgeOffsetY ?? ed.qualityBadgeOffsetY)
      ed.setSeparateBadgeScale(src.separateBadgeScale ?? landFallback?.separateBadgeScale ?? ed.separateBadgeScale)
      ed.setSeparateBadgeOffsetX(src.separateBadgeOffsetX ?? landFallback?.separateBadgeOffsetX ?? ed.separateBadgeOffsetX)
      ed.setSeparateBadgeOffsetY(src.separateBadgeOffsetY ?? landFallback?.separateBadgeOffsetY ?? ed.separateBadgeOffsetY)
      // Per-item corrections: shape draft wins, then the shape's saved
      // profile, then the flat default (never the other shape's live values).
      // The stash is read verbatim (an explicit `null` draft = automatic
      // layout); otherwise the profile OWNS its key even when `null`, so the
      // flat corrections are never resurrected over it.
      {
        const stashedBit = stashForRead?.get(next)?.badgeItemTransforms
        ed.setBadgeItemTransforms(
          stashedBit !== undefined
            ? stashedBit
            : (src.badgeItemTransforms ?? resolveShapeBadgeItemTransforms(landFallback, ed.defaultBadgeItemTransforms)),
        )
      }
      // Stile separati dal profilo del formato (stash > salvato > default di
      // forma, mai il live dell'altro formato): portrait = default flat,
      // landscape = profilo Orizzontale ?? flat.
      {
        const styleSrc = src.separateRatingsStyle ?? landFallback?.separateRatingsStyle ?? (next === "landscape" ? undefined : ed.defaultSeparateRatingsStyle)
        const landRec = ed.landscape as unknown as Record<string, unknown>
        const shapeDefault: string | null | undefined = next === "landscape"
          ? ((landRec.separateRatingsStyle as string | null | undefined) ?? ed.defaultSeparateRatingsStyle)
          : ed.defaultSeparateRatingsStyle
        const resolved = isSeparateRatingsStyle(styleSrc) ? styleSrc : (isSeparateRatingsStyle(shapeDefault) ? shapeDefault : "column")
        ed.setSeparateRatingsStyle(resolved)
      }
      // Layout grafico dal profilo del formato (stash > salvato > default
      // Orizzontale > default flat): ogni formato ricorda la propria scelta
      // senza toccare gli altri visuali.
      {
        const layoutSrc = src.posterLayout ?? landFallback?.posterLayout ?? (next === "landscape" ? undefined : ed.defaultPosterLayout)
        const landRec = ed.landscape as unknown as Record<string, unknown>
        const shapeDefault: unknown = next === "landscape"
          ? (landRec.posterLayout ?? ed.defaultPosterLayout)
          : ed.defaultPosterLayout
        const resolved = isPosterLayout(layoutSrc) ? layoutSrc : (isPosterLayout(shapeDefault) ? shapeDefault : "standard")
        ed.setPosterLayout(resolved)
      }
      // Fresh apply scope dal profilo del formato (stash > salvato > default
      // Orizzontale > default flat): ogni formato ricorda la propria scelta
      // senza toccare gli altri visuali.
      {
        const scopeSrc = src.posterFreshScope ?? landFallback?.posterFreshScope ?? (next === "landscape" ? undefined : ed.defaultPosterFreshScope)
        const landRec = ed.landscape as unknown as Record<string, unknown>
        const shapeDefault: unknown = next === "landscape"
          ? (landRec.posterFreshScope ?? ed.defaultPosterFreshScope)
          : ed.defaultPosterFreshScope
        const resolved = isPosterFreshScope(scopeSrc) ? scopeSrc : (isPosterFreshScope(shapeDefault) ? shapeDefault : DEFAULT_POSTER_FRESH_SCOPE)
        ed.setPosterFreshScope(resolved)
      }
      ed.setNetworkLogoScale(src.networkLogoScale ?? landFallback?.networkLogoScale ?? ed.networkLogoScale)
      // Effective network view composing the saved mapping with the global
      // defaults (server semantics): with no stash/mapping network keys, a
      // portrait-fixed flat never leaks its absolutes into landscape — and a
      // landscape-modified live value never leaks back into portrait. Saved
      // per-shape overrides always win via `src` first.
      const shapeNetView = resolveNetworkEffectiveView(
        selectedMapping ?? null,
        {
          networkLogoFollowTitle: ed.defaultNetworkLogoFollowTitle,
          networkLogoOffsetX: ed.defaultNetworkLogoOffsetX,
          networkLogoOffsetY: ed.defaultNetworkLogoOffsetY,
        },
        next === "landscape" ? landFallback : null,
        next === "landscape" ? "landscape" : "poster",
      )
      const shapeNetX = shapeNetView.follow ? shapeNetView.relativeX : (shapeNetView.fixedX ?? 0)
      const shapeNetY = shapeNetView.follow ? shapeNetView.relativeY : (shapeNetView.fixedY ?? 0)
      if (next === "landscape") {
        ed.setNetworkLogoOffsetX(src.networkLogoOffsetX ?? shapeNetX)
        ed.setNetworkLogoOffsetY(src.networkLogoOffsetY ?? shapeNetY)
        // Follow per-shape (mai leak tra formati): stash/profilo salvato,
        // altrimenti l'effettivo da mapping + default (mai il flat raw).
        ed.setNetworkLogoFollowTitle(src.networkLogoFollowTitle ?? shapeNetView.follow)
      } else {
        ed.setNetworkLogoOffsetX(src.networkLogoOffsetX ?? shapeNetX)
        ed.setNetworkLogoOffsetY(src.networkLogoOffsetY ?? shapeNetY)
        ed.setNetworkLogoFollowTitle(src.networkLogoFollowTitle ?? shapeNetView.follow)
      }
      // Sfumatura esclusa dallo stash (profili dedicati per formato).
    }
    // Stili/toggle per formato, SEMPRE (anche senza stash/salvato/profilo):
    // stash > mapping effettivo salvato > default effettivi di forma >
    // factory storica — MAI il live editato dell'altro formato. Il live resta
    // solo come valore di stash per il formato che si lascia (scritto sopra),
    // mai come fallback per il formato di arrivo. `showBadges` legge il
    // profilo globale `globalBadges` (stesso valore, nome del default).
    {
      // Stash appena riallineato al titolo corrente (vedi sopra): mai
      // cross-titolo, anche in caso di effetto non ancora scattato.
      const stashedTarget = shapeStashRef.current.get(next) as Partial<Record<MappingShapeLandKey | string, unknown>> | undefined
      const savedEff = selectedMapping ? (effectiveMappingForShape(selectedMapping, next) as unknown as Record<string, unknown>) : null
      const flatDefaultsChain: Record<string, unknown> = {
        showBadges: ed.defaultGlobalBadges,
        rankingBadges: ed.defaultRankingBadges,
        badgeGenre: ed.defaultBadgeGenre,
        badgeYear: ed.defaultBadgeYear,
        badgeRating: ed.defaultBadgeRating,
        badgeQuality: ed.defaultBadgeQuality,
        ageBadge: ed.defaultAgeBadge,
        ageCountry: ed.defaultAgeCountry,
        ageBadgeStyle: ed.defaultAgeBadgeStyle,
        awardBadgeStyle: ed.defaultAwardBadgeStyle,
        customRatings: ed.defaultCustomRatings,
        separateRatings: ed.defaultSeparateRatings,
        badgeStyle: ed.defaultBadgeStyle,
        rankingBadgeStyle: ed.defaultRankingBadgeStyle,
        extraBadgeStyle: ed.defaultExtraBadgeStyle,
        badgeFont: ed.defaultBadgeFont,
        defaultUppercaseBottom: ed.defaultUppercaseBottom,
        defaultUppercaseTop: ed.defaultUppercaseTop,
        defaultSeparateNativeScale: ed.defaultSeparateNativeScale,
        defaultSepColor: ed.defaultSepColor,
        qualityBadgeStyle: ed.defaultQualityBadgeStyle,
        qualityGroupLayout: ed.defaultQualityGroupLayout,
        videoFormats: ed.defaultVideoFormats,
        networkLogo: ed.defaultNetworkLogo,
        networkLogoPosition: ed.defaultNetworkLogoPosition,
        logoAnchor: ed.defaultLogoAnchor,
        qualityAnchor: ed.defaultQualityAnchor,
        networkFrame: ed.defaultNetworkFrame,
        qualityFrame: ed.defaultQualityFrame,
        separateAnchor: ed.defaultSeparateAnchor,
        topBadgeAnchor: ed.defaultTopBadgeAnchor,
        extraBadgeAnchor: ed.defaultExtraBadgeAnchor,
        bottomAnchor: ed.defaultBottomAnchor,
        ribbonEnabled: ed.defaultRibbonEnabled,
      }
      const profileDefaults = next === "landscape" ? ((ed.landscape ?? null) as unknown as Record<string, unknown> | null) : null
      // Cornice DEL TITOLO (null = eredita): mai il valore globale della catena.
      // La bozza `ed.<family>Frame` e' sempre la cornice della shape corrente: in landscape si legge
      // `<family>FrameLandscape`; lo stash usa il nome piatto.
      const titleOwnFrame = (f: BadgeFrameFamily): string | null => {
        if (!frameShapeApplies(f, next)) return null
        const spec = BADGE_FRAME_REGISTRY[f]
        const stashedValue = stashedTarget?.[spec.key]
        if (stashedValue !== undefined) return (stashedValue as string | null) ?? null
        return (savedEff?.[next === "landscape" ? spec.landKey : spec.key] as string | null | undefined) ?? null
      }
      const resolveBadge = (key: MappingShapeLandKey): unknown => {
        const stashed = stashedTarget?.[key]
        if (stashed !== undefined) return Array.isArray(stashed) ? [...(stashed as unknown[])] : stashed
        const saved = savedEff?.[key]
        if (saved !== undefined && saved !== null) return Array.isArray(saved) ? [...(saved as unknown[])] : saved
        const chain = mappingShapeChainEffective(key, flatDefaultsChain, profileDefaults)
        if (chain.known) return Array.isArray(chain.value) ? [...(chain.value as unknown[])] : chain.value
        return MAPPING_SHAPE_FACTORY[key]
      }
      ed.setGlobalBadges(resolveBadge("showBadges") as boolean)
      ed.setRankingBadges(resolveBadge("rankingBadges") as boolean)
      ed.setBadgeGenre(resolveBadge("badgeGenre") as boolean)
      ed.setBadgeYear(resolveBadge("badgeYear") as boolean)
      ed.setBadgeRating(resolveBadge("badgeRating") as boolean)
      ed.setBadgeQuality(resolveBadge("badgeQuality") as boolean)
      ed.setAgeBadge(resolveBadge("ageBadge") as boolean)
      ed.setAgeCountry(resolveBadge("ageCountry") as string)
      ed.setAgeBadgeStyle(resolveBadge("ageBadgeStyle") as typeof ed.ageBadgeStyle)
      ed.setAwardBadgeStyle(resolveBadge("awardBadgeStyle") as typeof ed.awardBadgeStyle)
      ed.setCustomRatings(resolveBadge("customRatings") as boolean)
      ed.setSeparateRatings(resolveBadge("separateRatings") as boolean)
      ed.setBadgeStyle(resolveBadge("badgeStyle") as typeof ed.badgeStyle)
      ed.setRankingBadgeStyle(resolveBadge("rankingBadgeStyle") as typeof ed.rankingBadgeStyle)
      ed.setExtraBadgeStyle(resolveBadge("extraBadgeStyle") as typeof ed.extraBadgeStyle)
      ed.setBadgeFont(resolveBadge("badgeFont") as typeof ed.badgeFont)
      ed.setQualityBadgeStyle(resolveBadge("qualityBadgeStyle") as typeof ed.qualityBadgeStyle)
      ed.setQualityGroupLayout(resolveBadge("qualityGroupLayout") as typeof ed.qualityGroupLayout)
      ed.setVideoFormats(resolveBadge("videoFormats") as typeof ed.videoFormats)
      ed.setNetworkLogo(resolveBadge("networkLogo") as boolean)
      ed.setNetworkLogoPosition(resolveBadge("networkLogoPosition") as typeof ed.networkLogoPosition)
      ed.setLogoAnchor(resolveBadge("logoAnchor") as typeof ed.logoAnchor)
      ed.setQualityAnchor(resolveBadge("qualityAnchor") as typeof ed.qualityAnchor)
      for (const f of BADGE_FRAME_FAMILIES) ed.setFrame(f, titleOwnFrame(f))
      ed.setSeparateAnchor(resolveBadge("separateAnchor") as typeof ed.separateAnchor)
      ed.setTopBadgeAnchor(resolveBadge("topBadgeAnchor") as typeof ed.topBadgeAnchor)
      ed.setExtraBadgeAnchor(resolveBadge("extraBadgeAnchor") as typeof ed.extraBadgeAnchor)
      ed.setBottomAnchor(resolveBadge("bottomAnchor") as typeof ed.bottomAnchor)
      ed.setRibbonEnabled(resolveBadge("ribbonEnabled") as boolean)
    }
    // Visuali un tempo condivisi, per-formato come gli stili sopra (SEMPRE,
    // anche senza stash/salvato/profilo): stash > mapping effettivo salvato >
    // neutro — MAI il live editato dell'altro formato. customBadge null/""
    // = automatico per la forma ripristinata; accent null = automatico (solo
    // manuali viaggiano, mai auto congelati); preset a coppia (mai mescolati
    // tra forme). Lo stash porta sempre entrambe le chiavi preset (draft
    // unico, mai due copie).
    {
      const stashedTarget = shapeStashRef.current.get(next) as Partial<Record<string, unknown>> | undefined
      const savedEff = selectedMapping ? (effectiveMappingForShape(selectedMapping, next) as unknown as Record<string, unknown>) : null
      const stashedCustom = stashedTarget?.customBadge
      const savedCustom = savedEff?.customBadge
      const restoredCustom = stashedCustom !== undefined ? stashedCustom : savedCustom
      // "" (clear esplicito storico) si normalizza a null: entrambi rendono
      // auto a ogni livello, mai resurrect del flat.
      ed.setCustomBadge(
        typeof restoredCustom === "string" && restoredCustom.length > 0 ? restoredCustom : null,
      )
      const stashedAccent = stashedTarget?.accentColor
      const savedAccent = savedEff?.accentColor
      const restoredAccent = stashedAccent !== undefined ? stashedAccent : savedAccent
      setAccentColor(
        typeof restoredAccent === "string" && restoredAccent.length > 0 ? restoredAccent : autoAccentColor,
      )
    }
  }, [ed, removeBackdrop, selectedMapping, selected, currentUserId, shapeStashKey, setShapeStashKey, accentColor, autoAccentColor, setAccentColor, selectedLogo, setSelectedLogo, logos])

  const handleSelectPoster = useCallback((img: TMDBImage) => {
    void selectPoster(img)
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023.5px)").matches) {
      setMobileSection("preview")
    }
  }, [selectPoster])

  // Box URL custom (sotto i tab): Aggiungi crea il tile in griglia e lo
  // seleziona subito (la preview live mostra la base custom via queryPoster).
  const handleAddCustomPoster = useCallback((image: { url: string; width: number; height: number }) => {
    const tile: TMDBImage = {
      file_path: image.url,
      iso_639_1: null,
      vote_average: 0,
      width: image.width,
      height: image.height,
    }
    setCustomTiles((prev) => (prev.some((t) => t.file_path === tile.file_path) ? prev : [tile, ...prev]))
    handleSelectPoster(tile)
  }, [handleSelectPoster])

  // Rimozione di un tile di sessione: se era la preview corrente, fallback
  // su un altro tile custom, sul salvato o sul primo poster TMDB.
  const handleDeleteCustomTile = useCallback((filePath: string) => {
    setCustomTiles((prev) => prev.filter((tile) => tile.file_path !== filePath))
    if (previewPoster?.file_path === filePath) {
      const fallback = customTiles.find((tile) => tile.file_path !== filePath)
        ?? savedCustomTile
        ?? posters[0]
        ?? null
      if (fallback) handleSelectPoster(fallback)
    }
  }, [customTiles, handleSelectPoster, previewPoster, posters, savedCustomTile])

  // onRemove del box (custom salvato già azzerato nel mapping): se la preview
  // era sul tile rimosso e non resta alcun tile con quell'URL, fallback.
  const handleRemoveCustomPoster = useCallback(() => {
    const current = previewPoster?.file_path ?? null
    if (!current || !isCustomPosterUrl(current)) return
    const stillPresent =
      customTiles.some((tile) => tile.file_path === current) ||
      selectedMapping?.customPosterUrl === current
    if (!stillPresent) {
      const fallback = customTiles[0] ?? posters[0] ?? null
      if (fallback) handleSelectPoster(fallback)
    }
  }, [customTiles, handleSelectPoster, posters, previewPoster, selectedMapping])

  // Landscape: tap sullo sfondo salta all'anteprima (come i poster).
  const handleSelectBackdrop = useCallback((img: TMDBImage) => {
    void selectBackdrop(img)
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023.5px)").matches) {
      setMobileSection("preview")
    }
  }, [selectBackdrop])

  // Landscape custom-URL box (below the backdrops): Add creates the grid
  // tile and selects it at once (the live preview shows the custom base via
  // the `backdrop=` query). Portrait mirror, per-shape session state.
  const handleAddCustomBackdrop = useCallback((image: { url: string; width: number; height: number }) => {
    const tile: TMDBImage = {
      file_path: image.url,
      iso_639_1: null,
      vote_average: 0,
      width: image.width,
      height: image.height,
    }
    setCustomBackdropTiles((prev) => (prev.some((t) => t.file_path === tile.file_path) ? prev : [tile, ...prev]))
    handleSelectBackdrop(tile)
  }, [handleSelectBackdrop])

  // Landscape session-tile removal: when it was the current backdrop, fall
  // back to another custom tile, the saved one, or the first TMDB backdrop
  // (none → automatic via removeBackdrop, like the grid X).
  const handleDeleteCustomBackdropTile = useCallback((filePath: string) => {
    setCustomBackdropTiles((prev) => prev.filter((tile) => tile.file_path !== filePath))
    if (ed.selectedBackdrop?.file_path === filePath) {
      const fallback = customBackdropTiles.find((tile) => tile.file_path !== filePath)
        ?? savedCustomBackdropTile
        ?? ed.backdrops[0]
        ?? null
      if (fallback) handleSelectBackdrop(fallback)
      else removeBackdrop()
    }
  }, [customBackdropTiles, handleSelectBackdrop, ed.selectedBackdrop, ed.backdrops, savedCustomBackdropTile, removeBackdrop])

  // Box onRemove for landscape (saved custom already cleared in the mapping):
  // removedUrl arrives explicitly from the box (captured at click) so the
  // decision never depends on the recommitted mapping — loadMappings resolves
  // before the re-render (same staleness documented for logos). Session tiles
  // are left alone (same portrait contract): when the selection lives on a
  // tile it stays; only with no tile does it fall back to TMDB.
  const handleRemoveCustomBackdrop = useCallback((removedUrl: string) => {
    if (!isCustomPosterUrl(removedUrl)) return
    if (ed.selectedBackdrop?.file_path !== removedUrl) return
    const stillPresent = customBackdropTiles.some((tile) => tile.file_path === removedUrl)
    if (stillPresent) return
    const fallback = ed.backdrops[0] ?? null
    if (fallback) handleSelectBackdrop(fallback)
    else removeBackdrop()
  }, [customBackdropTiles, handleSelectBackdrop, ed.selectedBackdrop, ed.backdrops, removeBackdrop])

  // Mobile: tap su un logo salta all'anteprima (come poster e backdrop).
  const handleSelectLogo = useCallback((img: TMDBImage) => {
    void selectLogo(img)
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023.5px)").matches) {
      setMobileSection("preview")
    }
  }, [selectLogo])

  // Custom logo URL box: Add creates the grid tile and selects it at once
  // (the live preview shows the custom logo via query logo=).
  const handleAddCustomLogo = useCallback((image: { url: string; width: number; height: number }) => {
    const tile: TMDBImage = {
      file_path: image.url,
      iso_639_1: null,
      vote_average: 0,
      width: image.width,
      height: image.height,
    }
    setCustomLogoTiles((prev) => (prev.some((t) => t.file_path === tile.file_path) ? prev : [tile, ...prev]))
    handleSelectLogo(tile)
  }, [handleSelectLogo])

  // Session logo tile removal: when it was the current logo, fall back to
  // another custom tile, the saved one, or the first TMDB logo.
  const handleDeleteCustomLogoTile = useCallback((filePath: string) => {
    setCustomLogoTiles((prev) => prev.filter((tile) => tile.file_path !== filePath))
    if (selectedLogo?.file_path === filePath) {
      const fallback = customLogoTiles.find((tile) => tile.file_path !== filePath)
        ?? savedCustomLogoTile
        ?? logos[0]
        ?? null
      if (fallback) handleSelectLogo(fallback)
      else removeLogo()
    }
  }, [customLogoTiles, handleSelectLogo, logos, removeLogo, savedCustomLogoTile, selectedLogo])

  // Import-box onRemove (the saved custom logo is already cleared in the
  // mapping when this runs): the removed URL arrives explicitly because the
  // closure captured before PUT + loadMappings is stale — the old code read
  // selectedMapping.logoPath === current, which is always true for the logo
  // just removed, so the active custom logo survived and the next Save could
  // resurrect it. Actual removal clears the saved URL from the session tiles
  // and, only when the LIVE selection still points at the removed URL, falls
  // back to a remaining custom tile, the first TMDB logo, or no logo. A
  // different current selection or title is never touched.
  const handleRemoveCustomLogo = useCallback((removedUrl: string) => {
    if (!isCustomPosterUrl(removedUrl)) return
    setCustomLogoTiles((prev) => prev.filter((tile) => tile.file_path !== removedUrl))
    if (selectedLogoRef.current?.file_path !== removedUrl) return
    const remaining = customLogoTilesRef.current.filter((tile) => tile.file_path !== removedUrl)
    const fallback = remaining[0] ?? logosRef.current[0] ?? null
    if (fallback) handleSelectLogo(fallback)
    else removeLogo()
  }, [handleSelectLogo, removeLogo])

  const searchBar = (
    <div className={selected ? "w-full max-w-lg relative z-[100] isolate" : "max-w-lg mx-auto relative z-[100] isolate mb-8"}>
      <SearchBar tmdbKey={tmdbKey} hasServerKey={serverHasTmdbKey} value={query} onChange={setQuery} onSearch={(q) => { setQuery(q); router.push("search"); doSearch(q) }} large onFocus={() => setSearchFocused(true)} onBlur={() => { blurTimerRef.current = setTimeout(() => setSearchFocused(false), 200) }} />
      {searchFocused && recentSearches.length > 0 && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-surface border border-border rounded-xl p-2 shadow-2xl shadow-black/50 z-50 animate-fade-scale-in">
          <div className="flex items-center justify-between px-2 py-1.5 border-b border-white/[0.06] mb-1">
            <p className="text-xs text-muted font-semibold">{t("ui.recentSearches")}</p>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation()
                clearRecentSearches()
              }}
              className="text-[11px] text-zinc-400 hover:text-rose-400 font-medium flex items-center gap-1 transition-colors px-1.5 py-0.5 rounded hover:bg-rose-500/10 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>{t("ui.clearRecentSearches")}</span>
            </button>
          </div>
          {recentSearches.map((s) => (
            <button type="button" key={s} onMouseDown={(e) => e.preventDefault()} onClick={() => { setQuery(s); router.push("search"); doSearch(s); setSearchFocused(false) }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-accent-orange/10 text-sm text-zinc-300 hover:text-accent transition duration-150 text-left">
              <Clock className="w-4 h-4 text-zinc-500 shrink-0" />
              <span className="flex-1 truncate">{s}</span>
              <span onMouseDown={(e) => { e.preventDefault(); e.stopPropagation() }} onClick={(e) => { e.stopPropagation(); removeRecentSearch(s) }} aria-label={t("ui.remove")} className="text-danger hover:text-red-300 transition duration-150 text-sm px-2 shrink-0"><X className="w-3.5 h-3.5" /></span>
            </button>
          ))}
        </div>
      )}
    </div>
  )

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current)
      if (urlCopiedTimerRef.current) clearTimeout(urlCopiedTimerRef.current)
      if (saveFlashTimerRef.current) clearTimeout(saveFlashTimerRef.current)
    }
  }, [])

  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "s" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        handleSave()
      }
    }
    window.addEventListener("keydown", fn)
    return () => window.removeEventListener("keydown", fn)
  }, [handleSave])

  // TVDB id per i dettagli titolo (usa TMDB external_ids via seasonTypes route con tmdbKey)
  // Campi primitivi estratti per il deps array: l'oggetto `selected` cambia
  // identità a ogni update del parent anche quando i campi rilevanti non
  // cambiano — dipendere dall'oggetto rifarebbe il fetch TVDB a ogni render.
  const selectedId = selected?.id
  const selectedImdbId = selected?.imdb_id
  const selectedMediaType = selected?.media_type
  useEffect(() => {
    if (selectedMediaType !== "tv" || !hasTvdbKey) {
      setTvdbId(null)
      return
    }
    let active = true
    const candidates = [selectedImdbId, String(selectedId)].filter(Boolean) as string[]
    const fetchTvdbId = async (cid: string) => {
      try {
        const sp = new URLSearchParams()
        if (tvdbApiKey) sp.set("tvdb_key", tvdbApiKey)
        if (tmdbKey) sp.set("tmdb_key", tmdbKey)
        const query = sp.toString() ? `?${sp.toString()}` : ""
        const headers: Record<string, string> = {}
        if (tvdbApiKey) headers["x-tvdb-key"] = tvdbApiKey
        if (tmdbKey) headers["x-tmdb-key"] = tmdbKey
        const res = await userFetch(`/api/tvdb/${encodeURIComponent(cid)}/seasonTypes${query}`, {
          headers: Object.keys(headers).length > 0 ? headers : undefined,
        })
        const d = await res.json().catch(() => ({}))
        if (d?.tvdbId && Number.isFinite(d.tvdbId)) return d.tvdbId as number
        // fallback: se non c'è tvdbId ma ci sono results, prova a inferire da cache? altrimenti null
        return null
      } catch { return null }
    }
    ;(async () => {
      for (const cid of candidates) {
        const id = await fetchTvdbId(cid)
        if (active && id) { setTvdbId(id); return }
      }
      if (active) setTvdbId(null)
    })()
    return () => { active = false }
  }, [selectedId, selectedImdbId, selectedMediaType, hasTvdbKey, tvdbApiKey, tmdbKey])

  const isLandscape = ed.posterShape === "landscape"

  // Memoizzato: l'array entra nel deps array dell'effect sotto e non deve
  // cambiare identità a ogni render (react-hooks/exhaustive-deps).
  const rightTabs = useMemo(() => [
    { key: "logo", label: t("ui.logoSection") },
    { key: "badge", label: t("ui.badgeSection") },
    // Sempre visibile: ospita anche badge superiore e sfocatura, che valgono
    // pure senza logo film (la sezione logo resta condizionata dentro).
    { key: "transform", label: t("ui.transform") },
    { key: "position", label: t("ui.position") },
    ...(selected?.media_type === "tv" ? [{ key: "stagioni", label: t("ui.seasons") || "Stagioni" }] : []),
  ], [t, selected?.media_type])

  // Miniature zone and selected may hydrate on consecutive renders: land on the
  // seasons tab (the studio host) as soon as the TV title is open, without
  // overriding a later manual tab choice.
  useEffect(() => {
    if (sourceView !== "thumbnails" || selected?.media_type !== "tv") return
    setActiveRightTab("stagioni")
  }, [sourceView, selected?.id, selected?.media_type])

  useEffect(() => {
    if (!rightTabs.some((tab) => tab.key === activeRightTab)) {
      setActiveRightTab("logo")
    }
    // `rightTabs` è derivato da selectedLogo/selected?.media_type: dipendere
    // dall'array (ricreato a ogni render) è equivalente e idempotente — il
    // body non fa setState quando la tab attiva è ancora valida.
  }, [rightTabs, activeRightTab])

  return (
    <>
    <div>
      {selected && !profileGate && (
        <div className="flex flex-col items-center w-full">
          {/* Desktop Header con logo grande e centrato */}
          <header className="hidden lg:flex w-full px-4 md:px-6 -mt-1 md:-mt-4 mb-3 flex-col items-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- logo locale */}
            <img
              onClick={goHome}
              src="/pictorium.svg"
              alt="Pictorium"
              decoding="async"
              className="header-logo header-logo-dark h-20 md:h-24 w-auto cursor-pointer hover:brightness-110 active:scale-95 transition duration-150 mb-1"
              title="Pictorium"
            />
            {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
            <img
              onClick={goHome}
              src="/pictorium-light.svg"
              alt="Pictorium"
              decoding="async"
              className="header-logo header-logo-light h-20 md:h-24 w-auto cursor-pointer hover:brightness-110 active:scale-95 transition duration-150 mb-1"
              title="Pictorium"
            />
          </header>

          {/* Mobile Sticky Controls Header (Top Bar + Segmented Switcher) */}
          <div className="sticky top-0 z-30 flex flex-col items-center w-full bg-background/95 backdrop-blur-xl pt-1 pb-3 px-2 lg:hidden shadow-md shadow-black/20">
            {/* Mobile Top Bar: Back / Title / Quick Save */}
            <div className="flex items-center justify-between w-full mb-2.5 gap-2 max-w-md mx-auto">
              <button
                type="button"
                onClick={exitEditor}
                className="flex items-center gap-1 px-3 py-2 rounded-xl bg-surface border border-white/10 text-xs font-semibold text-zinc-300 hover:text-white active:scale-95 transition shrink-0 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>{t("ui.back")}</span>
              </button>
              <div className="flex-1 min-w-0 text-center px-1">
                <p className="text-xs font-bold text-zinc-100 truncate">{titleOf(selected)}</p>
                <p className="text-[10px] text-zinc-400 font-mono">{yearOf(selected)} · {selected.media_type === "movie" ? t("ui.movie") : t("ui.tvSeries")}</p>
              </div>
              {previewPoster && (
                <button
                  type="button"
                  aria-label={t("ui.savePoster")}
                  onClick={handleSave}
                  disabled={saveState === "saving"}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs shrink-0 cursor-pointer transition ${
                    saveState === "saving"
                      ? "bg-zinc-800 text-zinc-400 border border-white/10 opacity-70 cursor-wait"
                      : saveState === "error"
                      ? "bg-red-500/20 text-red-300 border border-red-500/40 hover:bg-red-500/30"
                      : hasMapping && !mappingDirty
                      ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25"
                      : "btn-primary text-white shadow-md shadow-accent-orange/20"
                  }`}
                >
                  {saveState === "saving" ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{t("ui.saving")}</span>
                    </>
                  ) : saveState === "error" ? (
                    <>
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>{t("ui.saveError")}</span>
                    </>
                  ) : hasMapping && !mappingDirty ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{t("ui.savedShort")}</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      <span>{t("ui.save")}</span>
                    </>
                  )}
                </button>
              )}
              {previewPoster && (
                <button
                  type="button"
                  aria-label={t("ui.saveCoverOnly")}
                  title={t("ui.saveCoverOnlyHint")}
                  onClick={handleSaveCoverOnly}
                  disabled={saveState === "saving"}
                  className={`flex items-center px-3 py-2 rounded-xl border border-white/10 bg-surface font-semibold text-xs shrink-0 cursor-pointer transition active:scale-95 ${
                    saveState === "saving"
                      ? "text-zinc-500 opacity-70 cursor-wait"
                      : "text-zinc-300 hover:text-white"
                  }`}
                >
                  {saveState === "saving" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImageIcon className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>

            {/* Mobile Segmented Switcher (Scegli Poster o Sfondi / Anteprima / Modifica) */}
            <div className="relative flex items-center justify-center p-1 bg-surface/90 backdrop-blur-md rounded-2xl border border-white/[0.08] w-full max-w-md mx-auto shadow-lg shadow-black/20 overflow-hidden">
              {/* Sliding Pill Indicator (GPU-accelerated) */}
              <div
                className="absolute top-1 bottom-1 rounded-xl bg-accent-orange shadow-md shadow-accent-orange/25 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] pointer-events-none"
                style={{
                  width: "calc((100% - 8px) / 3)",
                  left: "4px",
                  transform:
                    mobileSection === "poster"
                      ? "translateX(0%)"
                      : mobileSection === "preview"
                        ? "translateX(100%)"
                        : "translateX(200%)",
                }}
              />
              <button
                type="button"
                onClick={() => setMobileSection("poster")}
                className={`relative z-10 flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-semibold transition-colors duration-200 cursor-pointer ${
                  mobileSection === "poster"
                    ? "text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <span>{isLandscape ? (t("ui.backdrops") || "Sfondi") : t("ui.poster")}</span>
                <span className="text-[10px] opacity-75 font-mono">({isLandscape ? ed.backdrops.length : posters.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileSection("preview")}
                className={`relative z-10 flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-semibold transition-colors duration-200 cursor-pointer ${
                  mobileSection === "preview"
                    ? "text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <span>{t("ui.preview")}</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileSection("customize")}
                className={`relative z-10 flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-semibold transition-colors duration-200 cursor-pointer ${
                  mobileSection === "customize"
                    ? "text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <span>{t("ui.customize")}</span>
              </button>
            </div>
          </div>

          <div className="editor-workspace w-full px-2 sm:px-4 md:px-6 lg:h-[clamp(640px,calc(100dvh-175px),880px)] lg:min-h-0">

            {/* LEFT: Poster (verticale) o Sfondi (orizzontale) */}
            <div className={mobileSection === "poster" ? "block w-full" : "hidden lg:block h-full min-w-0"}>
              <EditorPanel className="animate-fade-scale-in-panel-left h-full" aria-label={`${selected?.title || ""} — Poster selection`} title={isLandscape ? t("ui.backdropAvailable") : t("ui.posterAvailable")} headerRight={<span className="text-[10px] font-mono text-muted px-1.5 py-0.5 rounded-md bg-white/[0.05] border border-white/10 tabular-nums">{isLandscape ? ed.backdrops.length : posters.length}</span>}>
                {loadingImages ? (
                  <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-8 rounded-lg skeleton-shimmer" />)}</div>
                ) : isLandscape ? (
                  <BackdropOptions backdrops={ed.backdrops} backdropActivePath={ed.selectedBackdrop?.file_path ?? null} selectBackdrop={handleSelectBackdrop} clearBackdrop={removeBackdrop} loading={loadingImages}
                    customBackdrops={customBackdropTiles}
                    savedCustomBackdrop={savedCustomBackdropTile}
                    onRemoveCustomBackdrop={handleDeleteCustomBackdropTile}
                    topSlot={<CustomPosterUrl onAdd={handleAddCustomBackdrop} onRemove={handleRemoveCustomBackdrop} collapsible />} />
                ) : (
                    <>
                      <PosterOptions posters={posters} posterActivePath={posterActivePath}
                        lang={lang} selectPoster={handleSelectPoster} activeGroup={activePosterTab} onActiveGroupChange={setActivePosterTab}
                        showTabs
                        customPosters={customTiles}
                        savedCustomPoster={savedCustomTile}
                        onRemoveCustomPoster={handleDeleteCustomTile}
                        topSlot={<CustomPosterUrl onAdd={handleAddCustomPoster} onRemove={handleRemoveCustomPoster} collapsible />} />
                      {/* Base verticale quando viene da un backdrop (titolo senza
                          poster clean): scelta del backdrop che la alimenta,
                          stessi tile della griglia sfondi. */}
                      <PortraitBaseBackdropPicker />
                    </>
                )}
              </EditorPanel>
            </div>

            {/* CENTER: Preview */}
            <div className={mobileSection === "preview" ? "block w-full" : "hidden lg:block h-full min-w-0"}>
              <EditorPanel className="animate-fade-scale-in h-full" title={<><span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 mr-1.5 align-middle shadow-[0_0_6px_rgba(52,211,153,0.7)]" aria-hidden="true" />{stremioPreview ? "Stremio" : t("ui.previewLive")}</>} headerRight={
                <div className="flex items-center gap-1">
                  {/* Fullscreen direct editing of THIS title: the same overlay
                      as the settings editor, on the per-title adapter, so
                      every gesture is a draft until the Save button below. */}
                  <button
                    type="button"
                    title={t("ui.badgeEditOpen")}
                    aria-label={t("ui.badgeEditOpen")}
                    aria-expanded={badgeEditorFor === selectedStashKey}
                    data-testid="per-title-badge-editor-open"
                    onClick={() => setBadgeEditorFor(selectedStashKey)}
                    className="w-7 h-7 flex items-center justify-center rounded-lg bg-white/5 text-muted transition duration-150 cursor-pointer hover:bg-white/10 hover:text-zinc-200"
                  >
                    <Move className="w-4 h-4" />
                  </button>
                  <div className="flex gap-1" role="group" aria-label={t("ui.posterShape")}>
                  <button
                    type="button"
                    title={t("ui.posterShapePortrait")}
                    aria-label={t("ui.posterShapePortrait")}
                    aria-pressed={ed.posterShape !== "landscape"}
                    onClick={() => handleShapeChange("poster")}
                    className={`w-7 h-7 flex items-center justify-center rounded-lg transition duration-150 cursor-pointer ${
                      ed.posterShape !== "landscape"
                        ? "bg-white/20 text-white shadow-sm"
                        : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"
                    }`}
                  >
                    <RectangleVertical className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title={t("ui.posterShapeLandscape")}
                    aria-label={t("ui.posterShapeLandscape")}
                    aria-pressed={ed.posterShape === "landscape"}
                    onClick={() => handleShapeChange("landscape")}
                    className={`w-7 h-7 flex items-center justify-center rounded-lg transition duration-150 cursor-pointer ${
                      ed.posterShape === "landscape"
                        ? "bg-white/20 text-white shadow-sm"
                        : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"
                    }`}
                  >
                    <RectangleHorizontal className="w-4 h-4" />
                  </button>
                  </div>
                </div>
              } footer={
                previewPoster && selected ? (
                  <div className="w-full">
                  <div className="grid grid-cols-1 min-[420px]:grid-cols-2 auto-rows-fr items-stretch gap-2">
                    {(() => {
                      if (!selected) return null
                      const key = `${selected.media_type}:${selected.id}`
                      const hasMapping = mappingsMap.get(key)
                      if (!hasMapping) return null
                      return (
                        <button type="button" aria-label={t("ui.remove")} onClick={() => setPendingRemove(hasMapping)} className="flex w-full h-full min-h-[44px] items-center justify-center gap-2 rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-2 text-center text-xs font-semibold text-red-300 transition hover:border-red-500/40 hover:bg-red-500/15 active:scale-[0.97] cursor-pointer">
                          <Trash2 className="w-[18px] h-[18px] shrink-0" />
                          <span>{t("ui.remove")}</span>
                        </button>
                      )
                    })()}
                    <button type="button" aria-label={t("ui.testStremioUrl")} onClick={() => {
                      setStremioPreview(true)
                      setStremioModalOpen(true)
                      setMobileSection("preview")
                    }} className="btn-secondary w-full h-full min-h-[44px] gap-2 px-4 py-2 text-center rounded-xl text-xs">
                      <MonitorPlay className="w-[18px] h-[18px] shrink-0" />
                      <span>{t("ui.testStremioUrl")}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={t("ui.savePoster")}
                      onClick={handleSave}
                      disabled={saveState === "saving"}
                      className={`w-full h-full min-h-[44px] px-5 py-2 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 text-center cursor-pointer transition ${
                        saveState === "saving"
                          ? "bg-zinc-800 text-zinc-400 border border-white/10 opacity-70 cursor-wait"
                          : saveState === "error"
                          ? "btn-danger"
                          : hasMapping && !mappingDirty
                          ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25"
                          : "btn-primary text-white shadow-md shadow-accent-orange/20"
                      }`}
                    >
                      {saveState === "saving" ? (
                        <>
                          <Loader2 className="w-[18px] h-[18px] shrink-0 animate-spin" />
                          <span>{t("ui.saving")}</span>
                        </>
                      ) : saveState === "error" ? (
                        <>
                          <AlertCircle className="w-[18px] h-[18px] shrink-0" />
                          <span>{t("ui.saveError")}</span>
                        </>
                      ) : hasMapping && !mappingDirty ? (
                        <>
                          <Check className="w-[18px] h-[18px] shrink-0 text-emerald-400" />
                          <span>{t("ui.savedShort")}</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-[18px] h-[18px] shrink-0" />
                          <span>{t("ui.savePoster")}</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={t("ui.saveCoverOnly")}
                      title={t("ui.saveCoverOnlyHint")}
                      onClick={handleSaveCoverOnly}
                      disabled={saveState === "saving"}
                      className={`w-full h-full min-h-[44px] px-5 py-2 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 text-center cursor-pointer transition ${
                        saveState === "saving"
                          ? "bg-zinc-800 text-zinc-400 border border-white/10 opacity-70 cursor-wait"
                          : "btn-secondary"
                      }`}
                    >
                      {saveState === "saving" ? (
                        <>
                          <Loader2 className="w-[18px] h-[18px] shrink-0 animate-spin" />
                          <span>{t("ui.saving")}</span>
                        </>
                      ) : (
                        <>
                          <ImageIcon className="w-[18px] h-[18px] shrink-0" />
                          <span>{t("ui.saveCoverOnly")}</span>
                        </>
                      )}
                    </button>
                  </div>
                  </div>
              ) : undefined}>
              <div className="flex flex-col items-center h-full min-h-0">
                <div className="flex-1 min-h-0 w-full flex items-center justify-center">
                  <div className={`editor-preview-fit relative ${isLandscape ? "editor-preview-fit-landscape" : ""}`}>
                    <div className={`editor-stage editor-stage-fill isolate ${previewPoster?.file_path ? "editor-stage-glow" : ""} ${saveFlash ? "editor-stage-save-flash" : ""}`}>
                      {/* NuvioDesktop-style depth edge */}
                      <PosterDepthEdge edgeStrength={40} edgeCoverage={10} />
                      {/* Accent Glow (firma Pictorium: si ritinta col colore dominante) */}
                      <div
                        className="absolute -inset-8 rounded-3xl opacity-45 blur-3xl pointer-events-none transition duration-700 ease-out z-0"
                        style={{
                          background: accentColor
                            ? `radial-gradient(circle at 50% 50%, ${accentColor}, transparent 70%)`
                            : "radial-gradient(circle at 50% 50%, rgba(232, 93, 42, 0.40), transparent 70%)",
                        }}
                      />
                      <div className="absolute inset-0 z-[1]">
                        <PosterPreview
                          previewLoading={previewLoading}
                          loadProgress={loadProgress}
                          imageError={imageError}
                          setImageError={setImageError}
                          imgSrc={imgSrc}
                          onRetry={retry}
                          landscape={ed.posterShape === "landscape"}
                        />
                      </div>
                      <PosterDepthSheen sheenStrength={20} />
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-zinc-400 text-center mt-3 shrink-0">{selectedLogo ? t("ui.logoSelected") : previewPoster?.iso_639_1 === null ? `${t("ui.clean")} ${t("ui.selected").toLowerCase()}` : previewPoster ? t("ui.logoHint") : t("ui.noPosterSelected")}</p>
              </div>
            </EditorPanel>
            </div>

            {/* RIGHT: Edit */}
            <div className={mobileSection === "customize" ? "block w-full" : "hidden lg:block h-full min-w-0"}>
              <EditorPanel className="animate-fade-scale-in-panel-right h-full" title={t("ui.customize")} tabs={rightTabs} activeTab={activeRightTab} onTabChange={(k) => setActiveRightTab(k as typeof activeRightTab)}>
                {selected && (
                  <div className="mb-3 pb-3 border-b border-white/[0.08]">
                    {/* Mobile Live Preview Peek: ensures mobile users see their edits in real-time */}
                    <div className="lg:hidden mb-3 p-2 rounded-2xl bg-zinc-950/70 border border-white/[0.08] flex items-center gap-3 shadow-md shadow-black/25">
                      <div className="relative w-16 sm:w-20 shrink-0 aspect-[2/3] overflow-hidden rounded-xl bg-black/40 border border-white/10 shadow-inner">
                        {imgSrc ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={imgSrc}
                            alt=""
                            className={`w-full h-full ${ed.posterShape === "landscape" ? "object-contain" : "object-cover"}`}
                          />
                        ) : (
                          <div className="w-full h-full bg-zinc-800 animate-pulse" />
                        )}
                        {previewLoading && (
                          <div className="absolute inset-0 bg-black/50 backdrop-blur-[1px] flex items-center justify-center">
                            <span className="w-3.5 h-3.5 rounded-full border-2 border-accent-orange/40 border-t-accent-orange animate-spin" />
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-zinc-100 truncate">{titleOf(selected)}</p>
                        <p className="text-[10px] text-zinc-400 font-mono mt-0.5">{yearOf(selected)} · {selected.media_type === "movie" ? t("ui.movie") : t("ui.tvSeries")}</p>
                        <button
                          type="button"
                          onClick={() => setMobileSection("preview")}
                          className="mt-1.5 text-[11px] font-semibold text-accent-orange hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>{t("ui.previewSection") || "Anteprima"}</span>
                          <ChevronLeft className="w-3 h-3 rotate-180" />
                        </button>
                      </div>
                    </div>

                    <h3 className="text-[10px] font-semibold text-muted uppercase tracking-wider mb-1.5">{t("ui.details")}</h3>
                    <p className="text-sm font-bold tracking-tight text-zinc-50 truncate">{titleOf(selected)}</p>
                    <div ref={animeIdsRowRef} className="text-[11px] font-mono text-zinc-400 mt-1">
                      {yearOf(selected)} · {selected.media_type === "movie" ? t("ui.movie") : t("ui.tvSeries")} · TMDB <a href={`https://www.themoviedb.org/${selected.media_type}/${selected.id}`} target="_blank" rel="noopener noreferrer" className="text-zinc-300 hover:text-white underline underline-offset-2">{selected.id}</a>{selected.imdb_id ? <> · IMDB <a href={`https://www.imdb.com/title/${selected.imdb_id}`} target="_blank" rel="noopener noreferrer" title={metaInfo.avSpecs && metaInfo.imdb_id === selected.imdb_id ? [metaInfo.avSpecs.quality, ...(metaInfo.avSpecs.formats ?? [])].filter(Boolean).join(" · ") : undefined} className={`${metaInfo.avSpecs && metaInfo.imdb_id === selected.imdb_id ? "text-emerald-400 hover:text-emerald-300" : "text-zinc-300 hover:text-white"} underline underline-offset-2`}>{selected.imdb_id}</a></> : ""}{tvdbId ? <> · TVDB <a href={`https://thetvdb.com/?tab=series&id=${tvdbId}`} target="_blank" rel="noopener noreferrer" className="text-zinc-300 hover:text-white underline underline-offset-2">{tvdbId}</a></> : ""}
                      {([
                        { name: "Kitsu", ids: selected.anime_ids?.kitsu ?? [], base: "https://kitsu.app/anime/" },
                        { name: "MAL", ids: selected.anime_ids?.mal ?? [], base: "https://myanimelist.net/anime/" },
                      ]).filter((provider) => provider.ids.length > 0).map((provider) => (
                        <div key={provider.name} className="inline whitespace-nowrap">
                          {" · "}
                          {provider.ids.length === 1 ? (
                            <>{provider.name} <a href={`${provider.base}${provider.ids[0]}`} target="_blank" rel="noopener noreferrer" className="text-zinc-300 hover:text-white underline underline-offset-2">{provider.ids[0]}</a></>
                          ) : (
                            <details name="anime-provider-ids" className="relative inline-block align-baseline" key={`${selected.media_type}:${selected.id}:${provider.name}`}>
                              <summary className="inline-flex items-center gap-1 list-none cursor-pointer text-zinc-300 hover:text-white [&::-webkit-details-marker]:hidden">
                                {provider.name} ({provider.ids.length}) <ChevronDown className="w-3 h-3" />
                              </summary>
                              <ul className="absolute start-0 top-full z-50 mt-1 min-w-28 max-h-48 overflow-y-auto rounded-lg border border-white/10 bg-zinc-950 p-1 shadow-xl">
                                {provider.ids.map((id) => (
                                  <li key={id}><a href={`${provider.base}${id}`} target="_blank" rel="noopener noreferrer" className="block rounded px-2 py-1.5 text-zinc-300 hover:bg-white/10 hover:text-white">{provider.name} {id}</a></li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap mt-2">
                      {cleanPoster && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/10 text-muted uppercase tracking-wide">{t("ui.clean")}</span>
                      )}
                      {(() => {
                        const key = `${selected.media_type}:${selected.id}`
                        if (!mappingsMap.get(key)) return null
                        if (mappingDirty) {
                          return (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                              {t("ui.unsavedChanges")}
                            </span>
                          )
                        }
                        return (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 flex items-center gap-1">
                            <Check className="w-3 h-3 stroke-[3]" />
                            {t("ui.savedShort")}
                          </span>
                        )
                      })()}
                      <JwRankBadge tmdbId={selected.id} type={selected.media_type === "movie" ? "movie" : "tv"} regionCode={ed.defaultRegion} userId={currentUserId} />
                    </div>
                  </div>
                )}
                <PerTitlePresetChooser
                  key={selectedMappingKey}
                  shape={ed.posterShape === "landscape" ? "landscape" : "portrait"}
                />
                <div key={activeRightTab} className="animate-tab-fade-in space-y-3">
                {activeRightTab === "logo" && <>
                  <LogoOptions
                    logos={logos}
                    selectedLogo={selectedLogo}
                    lang={lang}
                    selectLogo={handleSelectLogo}
                    removeLogo={removeLogo}
                    disabled={false}
                    customLogos={customLogoTiles}
                    savedCustomLogo={savedCustomLogoTile}
                    onRemoveCustomLogo={handleDeleteCustomLogoTile}
                    // The import box mirrors the grid disabled state (same
                    // value): a disabled grid must never stay importable.
                    topSlot={<CustomLogoUrl onAdd={handleAddCustomLogo} onRemove={handleRemoveCustomLogo} collapsible disabled={false} posterShape={ed.posterShape} />}
                  />
                  {!cleanPoster && ed.posterShape !== "landscape" && <p className="text-xs text-zinc-400 text-center mt-2 px-1">{t("ui.logoHint")}</p>}
                </>}
                {activeRightTab === "badge" && <BadgeControls />}
                {activeRightTab === "transform" && <TransformControls />}
                {activeRightTab === "position" && <PositionControls />}
                {activeRightTab === "stagioni" && (
                  <EpisodeGroupControls
                    autoOpenThumbnailStudio={autoOpenThumbnailStudio}
                    onAutoOpenThumbnailStudio={() => setAutoOpenThumbnailStudio(false)}
                  />
                )}
                </div>

              </EditorPanel>
            </div>

          </div>
        </div>
      )}
      {profileGate && (
        <div className="max-w-md mx-auto mt-6 sm:mt-16 mb-10 sm:mb-16 animate-fade-scale-in-hero">
          <div className="text-center mb-5">
            <div className="mb-4"><span className="hero-kicker">{t("ui.profileGateKicker")}</span></div>
            <h2 className="text-lg font-bold text-zinc-100 mb-2">{t("ui.profileGateTitle")}</h2>
            <p className="text-sm text-muted leading-relaxed">{t("ui.profileGateDesc")}</p>
          </div>
          <UserSpacesList />
        </div>
      )}
      {!selected && !profileGate && !hasTmdbKey && (
        <div>
          {searchBar}
          <div className="max-w-md mx-auto mt-8 mb-16">
          <div className="glass-panel relative overflow-hidden p-8 flex flex-col items-center text-center animate-fade-scale-in-hero">
            <div className="welcome-accent" />
            <span className="hero-kicker mb-4">{t("ui.welcomePanelKicker")}</span>
            <div className="w-14 h-14 rounded-2xl bg-accent-orange/15 border border-accent-orange/20 flex items-center justify-center mb-5">
              <svg className="w-7 h-7 text-accent-orange" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                <polygon points="9.5 8 15.5 12 9.5 16 9.5 8" fill="currentColor" stroke="none"/>
              </svg>
            </div>
            <h2 className="text-lg font-bold text-zinc-100 mb-2">{t("ui.welcomePanelTitle")}</h2>
            <p className="text-sm text-muted mb-6 leading-relaxed">{t("ui.noKey")}</p>
            <button type="button" onClick={() => { requestSettingsTab(multiUserOn ? "spazio" : "data"); setSettingsOpen(true) }} className="btn-primary px-5 py-2.5 text-sm">
              {t("ui.configureKeys")}
            </button>
            <div className="grid grid-cols-3 gap-3 mt-8 w-full">
              <div className="feature-card">
                <div className="feature-icon">
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <span className="feature-card-title">{t("ui.welcomeFeature1Title")}</span>
                  <span className="feature-card-desc">{t("ui.welcomeFeature1Desc")}</span>
                </div>
              </div>
              <div className="feature-card">
                <div className="feature-icon">
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><polygon points="9.5 8 15.5 12 9.5 16 9.5 8" fill="currentColor" stroke="none"/></svg>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <span className="feature-card-title">{t("ui.welcomeFeature2Title")}</span>
                  <span className="feature-card-desc">{t("ui.welcomeFeature2Desc")}</span>
                </div>
              </div>
              <div className="feature-card">
                <div className="feature-icon">
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                </div>
                <div className="flex flex-col items-center gap-0.5">
                  <span className="feature-card-title">{t("ui.welcomeFeature3Title")}</span>
                  <span className="feature-card-desc">{t("ui.welcomeFeature3Desc")}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        </div>
      )}
      {!selected && !profileGate && hasTmdbKey && (
        <div className="home-stage">
          <PosterCarousel />
          <HomeHero search={searchBar} />
        </div>
      )}

      {selected && badgeEditorFor === selectedStashKey && (
        <PerTitleBadgeEditor
          // Title + shape identity: a change remounts the surface, so the
          // reported boxes, the selection and any optimistic overlay of the
          // previous target can never be drawn over (or written to) the next.
          key={`${selectedStashKey}:${ed.posterShape}`}
          isOpen
          onClose={() => setBadgeEditorFor(null)}
          previewUrl={previewUrl}
          imgSrc={imgSrc}
          shape={ed.posterShape === "landscape" ? "landscape" : "poster"}
          identity={selectedStashKey}
        />
      )}
      {stremioModalOpen && stremioPreview && stremioPreviewUrl && createPortal(
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm overflow-y-auto animate-fade-scale-in" onClick={closeStremioModal} role="dialog" aria-modal="true" aria-label="Stremio">
          <div className="max-w-md mx-auto px-4 py-8 min-h-full flex flex-col justify-center" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-zinc-50">Stremio</h3>
              <button type="button" onClick={closeStremioModal} aria-label={t("ui.close")} className="w-9 h-9 flex items-center justify-center rounded-xl bg-surface2 hover:bg-zinc-700 text-muted hover:text-zinc-200 transition"><X className="w-5 h-5" /></button>
            </div>
            <div className="rounded-2xl overflow-hidden border border-white/10 bg-surface shadow-2xl">
              {/* eslint-disable-next-line @next/next/no-img-element -- poster reale renderizzato dal server */}
              <img src={stremioPreviewUrl} alt="Stremio" className="w-full" />
            </div>
            {/* The modal shows saved state; warn for badge edits as well as artwork. */}
            {(gradientDirty || artworkDirty || mappingDirty) && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span className="flex-1">{t("ui.unsavedChanges")}</span>
                <button type="button" aria-label={t("ui.savePoster")} onClick={() => { void handleSave() }} disabled={saveState === "saving"} className="shrink-0 rounded-lg border border-amber-400/40 px-3 py-1.5 font-semibold hover:bg-amber-400/20 transition-colors disabled:opacity-60 disabled:cursor-wait">
                  {t("ui.savePoster")}
                </button>
                <button type="button" aria-label={t("ui.saveCoverOnly")} title={t("ui.saveCoverOnlyHint")} onClick={() => { void handleSaveCoverOnly() }} disabled={saveState === "saving"} className="shrink-0 rounded-lg border border-white/10 px-3 py-1.5 font-semibold text-zinc-300 hover:bg-white/10 transition-colors disabled:opacity-60">
                  {t("ui.saveCoverOnly")}
                </button>
              </div>
            )}
            <div className="mt-4 flex items-center gap-2 bg-black/40 border border-white/10 rounded-xl px-3 py-2">
              <code className="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-mono text-muted select-text">{stremioPreviewUrl}</code>
            </div>
            <div className="mt-3">
              <button type="button" onClick={async () => {
                // copyText non lancia mai: false se la clipboard non è disponibile.
                if (!(await copyText(stremioPreviewUrl))) return
                setUrlCopied(true)
                if (urlCopiedTimerRef.current) clearTimeout(urlCopiedTimerRef.current)
                urlCopiedTimerRef.current = setTimeout(() => setUrlCopied(false), 2000)
              }} className="btn-secondary min-h-[44px] rounded-xl text-xs w-full">{urlCopied ? t("ui.copied") : t("ui.copyUrl")}</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Destructive remove: explicit confirmation, cancel keeps selection. */}
      <ConfirmDialog
        open={pendingRemove !== null}
        title={t("ui.confirmDelete")}
        message={t("ui.confirmDeleteMsg", { title: selected ? titleOf(selected) : "" })}
        confirmLabel={t("ui.delete")}
        onCancel={() => setPendingRemove(null)}
        onConfirm={confirmRemoveMapping}
      />
    </div>
    </>
  )
}
