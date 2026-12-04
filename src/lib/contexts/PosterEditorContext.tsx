"use client"

import { createContext, useContext, useState, useMemo, useCallback, useRef } from "react"
import type { TMDBImage, PosterShape, ShapeDraft } from "@/lib/types"
import { useDefaults, useDefaultsSetter, type DefaultsState } from "@/lib/useDefaults"
import type { LandscapeServerDefaults } from "@/lib/server-defaults"
import { BADGE_FRAME_REGISTRY, defaultFrameKeyFor, type BadgeFrameFamily, type FrameLayout } from "@/lib/badge-frame"
import type { BadgeFont, SeparateRatingsStyle } from "@/lib/badge-styles"
import type { AgeBadgeStyle, AwardBadgeMode, SeparateBottomColor } from "@/lib/badge-styles"

import { DEFAULT_AGE_BADGE_STYLE, DEFAULT_AWARD_BADGE_MODE, getSeparateBadgeDefaultScale, isAgeBadgeStyle, isAwardBadgeMode } from "@/lib/badge-styles"
import { DEFAULT_AGE_COUNTRY, normalizeCertificationCountry } from "@/lib/certification"
import { normalizeSeasonalThemeChoice, type SeasonalThemeChoice } from "@/lib/seasonal-theme"
import type { VisualPresetValues } from "@/lib/visual-presets"
import { independentLandscapeDefaults } from "@/lib/visual-presets"
import { materializeExtraTuning, clearedExtraForPresetApply } from "@/lib/extra-materialize"
import { projectPerTitleVisualPreset } from "@/lib/per-title-preset"
import { logoEffectiveAutoScale } from "@/lib/logo-selection"
import { canonicalizeBadgeItemTransforms, resolveShapeBadgeItemTransforms } from "@/lib/badge-item-transforms"
import { TEXT_LOGO_DEFAULT_FONT } from "@/lib/text-logo"
import { resolveNetworkEffectiveView } from "@/lib/network-follow"
import { cloneShapeDraft, type ShapeDraftShape } from "@/lib/shape-draft"
import type { ImageQuality } from "@/lib/image-quality"
export type { EditTargetShape, ThumbnailBadgeStyle, ThumbnailBadgeAnchor, ThumbnailVoteSource, ThumbnailFillerStyle, LandscapeBlurState, PosterEditorCtx } from "./poster-editor-types"
import type { EditTargetShape, LandscapeBlurState, PosterEditorCtx } from "./poster-editor-types"
import { LANDSCAPE_BLUR_DEFAULTS } from "./poster-editor-types"

const Ctx = createContext<PosterEditorCtx | null>(null)

export function usePosterEditor() {
  const v = useContext(Ctx)
  if (!v) throw new Error("usePosterEditor must be inside PosterEditorProvider")
  return v
}

/** Come `usePosterEditor` ma senza provider: `null` fuori dall'editor (nessun throw). */
export function usePosterEditorOptional(): PosterEditorCtx | null {
  return useContext(Ctx)
}

/**
 * H3: narrow region-actions context. AppShell only needs to set the region
 * from the onboarding LangPicker — subscribing to the whole PosterEditorCtx
 * re-rendered the entire shell on EVERY editor field change (every slider
 * tick). This context carries a single stable callback, so the shell never
 * re-renders for editor ticks. Minimal safe step: the monolithic editor
 * context itself is untouched; a full selector/split of the editor store
 * remains follow-up work (documented in the task report).
 */
const EditorRegionActionsCtx = createContext<{ applyRegion: (regionCode: string) => void } | null>(null)

export function useEditorRegionActions() {
  const v = useContext(EditorRegionActionsCtx)
  if (!v) throw new Error("useEditorRegionActions must be inside PosterEditorProvider")
  return v
}

/**
 * PosterEditorProvider — ORA possiede il proprio stato.
 * Non dipende più da PictoriumCtx.
 * Crea useDefaults() internamente per badge/blur/gradient defaults persistenti,
 * e useState per logo/backdrop/rotazione/editing.
 */
export function PosterEditorProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const defaults = useDefaults()

  // ---- Logo state ----
  // logoScaleExplicit (correzione c1): false = auto (sentinel: preview
  // `scale=0`, save null, ricalcolato solo dagli auto-path), true = scelta
  // utente o default esplicito (congelato, mai toccato dal rank-effect).
  // Stato iniziale auto (75 = fallback aspect senza dimensioni, mai baked).
  // Scala e provenienza (explicit) si aggiornano sempre insieme: un solo stato.
  const [logoScaleState, setLogoScaleState] = useState({ scale: 75, explicit: false })
  const logoScale = logoScaleState.scale
  const logoScaleExplicit = logoScaleState.explicit
  const setLogoScale = useCallback(
    (v: number | ((prev: number) => number), opts?: { auto?: boolean }) => {
      const next = typeof v === "function" ? v(logoScale) : v
      setLogoScaleState({ scale: next, explicit: opts?.auto !== true })
    }, [logoScale])
  const [logoOffsetX, setLogoOffsetX] = useState(0)
  const [logoOffsetY, setLogoOffsetY] = useState(0)
  const [logoDisabled, setLogoDisabled] = useState(false)
  // Provenienza del logo (vedi `logoAutoSelected` nel contratto del context):
  // false di default = nessun logo installato da un ramo automatico.
  const [logoAutoSelected, setLogoAutoSelected] = useState(false)
  // Text-as-logo: testo digitato + font del bundle (enum badge). Vuoto =
  // nessun logo, cioè la resa storica dei titoli senza logo TMDB.
  const [logoText, setLogoText] = useState("")
  const [logoFont, setLogoFont] = useState<BadgeFont>(TEXT_LOGO_DEFAULT_FONT)

  // ---- Backdrop state ----
  const [backdrops, setBackdrops] = useState<TMDBImage[]>([])
  const [selectedBackdrop, setSelectedBackdrop] = useState<TMDBImage | null>(null)
  const [backdropScale, setBackdropScale] = useState(100)
  const [backdropOffsetX, setBackdropOffsetX] = useState(0)
  const [backdropOffsetY, setBackdropOffsetY] = useState(0)

  // ---- Rotation / esclusioni ----
  const [rotationPosters, setRotationPosters] = useState<string[]>([])
  // Opt-in rotazione portrait (Solo clean = false, default). Stato live
  // per-titolo: l'apertura lo riallinea al mapping salvato, il save deriva la
  // metadata dal pool effettivo (vedi usePosterSave).
  const [rotationIncludeNonClean, setRotationIncludeNonClean] = useState(false)
  const [rotationIncludeOriginal, setRotationIncludeOriginal] = useState(false)
  const [autoRotateClean, setAutoRotateClean] = useState(false)
  // Per-title override provenance: null/absent on the wire = inherit the
  // space default (`defaultAutoRotateClean`). Explicit ON/OFF is persisted by
  // the save; an untouched title keeps inheriting (no migration of saves).
  const [autoRotateCleanExplicit, setAutoRotateCleanExplicit] = useState(false)
  const [excludedPosters, setExcludedPosters] = useState<string[]>([])
  const [rotationBackdrops, setRotationBackdrops] = useState<string[]>([])
  const [autoRotateBackdrop, setAutoRotateBackdrop] = useState(false)
  const [excludedBackdrops, setExcludedBackdrops] = useState<string[]>([])

  // ---- Settings edit target (preview-only) ----
  // Not a persisted default and not a per-title mapping field: it only
  // selects what the settings preview/controls surface targets. The default
  // keeps the historical portrait behavior byte-identical.
  const [editTargetShape, setEditTargetShape] = useState<EditTargetShape>("portrait")

  // ---- Episode Group state ----
  const [episodeGroupId, setEpisodeGroupId] = useState<string | null>(null)
  const [episodeThumbnailStills, setEpisodeThumbnailStills] = useState<Record<string, string>>({})
  // Per-title thumbnail rotation override (null = inherit the space default).
  const [thumbnailRotationOverride, setThumbnailRotationOverrideState] = useState<boolean | null>(null)

  // Shared per-title other-shape draft stash (boundary documented in
  // `src/lib/shape-draft.ts`): single owner + per-shape staged drafts, refs
  // only (no re-render on stash — readers pull synchronously at save time).
  const shapeDraftOwnerRef = useRef<string | null>(null)
  const shapeDraftsRef = useRef(new Map<ShapeDraftShape, ShapeDraft>())
  const stashShapeDraft = useCallback(
    (titleKey: string, shape: ShapeDraftShape, draft: ShapeDraft) => {
      if (shapeDraftOwnerRef.current !== titleKey) {
        shapeDraftsRef.current.clear()
        shapeDraftOwnerRef.current = titleKey
      }
      shapeDraftsRef.current.set(shape, cloneShapeDraft(draft))
    }, [])
  const readShapeDraft = useCallback(
    (titleKey: string, shape: ShapeDraftShape): ShapeDraft | null => {
      if (shapeDraftOwnerRef.current !== titleKey) return null
      const found = shapeDraftsRef.current.get(shape)
      return found ? cloneShapeDraft(found) : null
    }, [])
  const resetShapeDraftsForTitle = useCallback((titleKey: string) => {
    if (shapeDraftOwnerRef.current !== titleKey) {
      shapeDraftsRef.current.clear()
      shapeDraftOwnerRef.current = titleKey
    }
  }, [])

  // ---- Custom badge ----
  const [customBadge, setCustomBadge] = useState<string | null>(null)

  // Badge età per-titolo (stesso pattern dei visuali un tempo condivisi
  // sopra: stato live per-titolo, mai nei default persistiti — i default
  // restano i `defaultAge*`, con legacy alias bare `ageBadge*` intatti).
  // Iniziali = resa storica (l'apertura titolo li riallinea sempre a
  // mapping-effettivo > default di forma, mai colori/valori stantii).
  const [ageBadge, setAgeBadgeState] = useState<boolean>(false)
  const [ageCountry, setAgeCountryState] = useState<string>(DEFAULT_AGE_COUNTRY)
  const [ageBadgeStyle, setAgeBadgeStyleState] = useState<AgeBadgeStyle>(DEFAULT_AGE_BADGE_STYLE)
  // Modalità premi per-titolo (default "badge" = resa storica): stato live
  // dedicato, riallineato all'apertura titolo come l'età sopra.
  const [awardBadgeStyle, setAwardBadgeStyleState] = useState<AwardBadgeMode>(DEFAULT_AWARD_BADGE_MODE)
  // Cornice stagionale per-titolo: stato live dedicato (come l'età sopra),
  // null = Automatico (segue la lista di origine). Iniziale = Automatico
  // (l'apertura titolo lo riallinea sempre al mapping salvato, mai valori
  // stantii del titolo precedente).
  const [seasonalTheme, setSeasonalThemeState] = useState<SeasonalThemeChoice | null>(null)

  const {
    globalBadges, rankingBadges, networkLogo, networkLogoPosition, networkLogoFollowTitle, preRelease, ribbonSide, ribbonEnabled, posterShape, logoAlign,
    logoAnchor,
    qualityAnchor,
    networkFrame,
    qualityFrame,
    separateFrame,
    defaultNetworkFrame,
    defaultQualityFrame,
    defaultSeparateFrame,
    defaultNetworkFrameLandscape,
    defaultQualityFrameLandscape,
    defaultSeparateFrameLandscape,
    defaultNetworkFrameFresh,
    defaultQualityFrameFresh,
    defaultNetworkFrameCard,
    defaultQualityFrameCard,
    separateAnchor,
    topBadgeAnchor,
    extraBadgeAnchor,
    bottomAnchor,
    badgeGenre, badgeYear, badgeGenreShort, badgeRating, badgeQuality, customRatings, ratingSources, separateRatings, separateRatingsStyle, posterLayout, posterFreshScope,
    gradientHeight, blurIntensity, blurFade, blurDarkness, blurEnabled, tintStrength, topShade, topShadeHeight,
    topBadgeScale, topBadgeOffsetX, topBadgeOffsetY,
    extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY,
    genreBadgeScale, qualityBadgeScale, networkLogoScale,
    separateBadgeScale,
    separateBadgeOffsetX, separateBadgeOffsetY,
    badgeItemTransforms,
    genreBadgeOffsetX, genreBadgeOffsetY, qualityBadgeOffsetX, qualityBadgeOffsetY,
    networkLogoOffsetX, networkLogoOffsetY,
    badgeStyle, rankingBadgeStyle, qualityBadgeStyle, qualityGroupLayout, videoFormats,
    extraBadgeStyle,
    badgeFont, defaultBadgeFont,
    defaultBadgeStyle, defaultRankingBadgeStyle, defaultQualityBadgeStyle, defaultQualityGroupLayout, defaultVideoFormats,
    defaultExtraBadgeStyle,
    defaultBlurEnabled, defaultBlurIntensity, defaultBlurFade, defaultBlurDarkness, defaultTintStrength, defaultTopShade, defaultTopShadeHeight,
    defaultGradientHeight, defaultGlobalBadges, defaultRankingBadges,
    defaultLogoScale, defaultLogoOffsetX, defaultLogoOffsetY,
    defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY,
    defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY,
    defaultGenreBadgeScale, defaultQualityBadgeScale, defaultNetworkLogoScale,
    defaultSeparateBadgeScale,
    defaultSeparateBadgeOffsetX, defaultSeparateBadgeOffsetY,
    defaultBadgeItemTransforms,
    defaultGenreBadgeOffsetX, defaultGenreBadgeOffsetY, defaultQualityBadgeOffsetX, defaultQualityBadgeOffsetY,
    defaultNetworkLogoOffsetX, defaultNetworkLogoOffsetY,
    defaultBadgeGenre, defaultBadgeYear, defaultBadgeGenreShort, defaultBadgeRating, defaultBadgeQuality, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultAwardBadgeStyle, defaultCustomRatings, defaultCustomRatingEndpoint, defaultCustomRatingApiKeyHeader, defaultRatingSources, defaultSeparateRatings, defaultSeparateRatingsStyle, defaultPosterLayout, defaultPosterFreshScope, defaultSashOrder, defaultDisabledContentTags, defaultDisabledNetworks, defaultWatchProviders, defaultWatchRegion, defaultWatchProvidersLandscape, defaultWatchProvidersMax, defaultRankTrend, defaultRankTrendLandscape, defaultTypeIcon, defaultTypeIconLandscape,
    defaultAutoRotateClean, defaultRotationIncludeNonClean, defaultRotationIncludeOriginal, defaultAutoRotateBackdrop, defaultPortraitFitEnabled, defaultLandscapeFitEnabled, defaultNetworkLogo, defaultNetworkLogoPosition, defaultNetworkLogoFollowTitle, defaultPreRelease, defaultRibbonSide, defaultRibbonEnabled, defaultPosterShape, defaultLogoAlign,
    defaultLogoAnchor,
    defaultQualityAnchor,
    defaultSeparateAnchor,
    defaultTopBadgeAnchor,
    defaultExtraBadgeAnchor,
    defaultBottomAnchor,
    defaultDisableCleanPosters,
    defaultPortraitBackdropFallback,
    defaultAutoWordmark,
    defaultUppercaseBottom,
    defaultUppercaseTop,
    defaultSepColor,
    landscape: landscapeDefaults,
    episodeMetadataSource, defaultEpisodeMetadataSource,
    defaultEpisodeThumbnails,
    defaultThumbnailBadgeStyle,
    defaultThumbnailAnchor,
    defaultThumbnailOffsetX,
    defaultThumbnailOffsetY,
    defaultThumbnailBadgeScale,
    defaultThumbnailBlur,
    defaultThumbnailVoteSource,
    defaultThumbnailRotation,
    defaultThumbnailFillerBadge,
    defaultThumbnailFillerStyle,
    region, defaultRegion, defaultDateFormat, defaultImageQualityPortrait, defaultImageQualityLandscape, defaultImageQualityThumbnail, defaultGenreTopWhenFree, defaultBadgeOverflow,
    loadDefaultsToState, update,
  } = defaults
  const { defaultSyncStatus, retryDefaultSync, saveStagedDefaults } = defaults

  // Miniature visual choices: persisted defaults (flat, meta-only). Consumers
  // keep the historical `thumbnail*` names (settings panel + drag adapter), so
  // nothing else changes; every write goes through the same defaults update
  // path, which is what makes the /meta compositor URL match the WYSIWYG
  // preview (acceptance: a saved choice reaches Stremio).
  const thumbnailBadgeStyle = defaultThumbnailBadgeStyle
  const thumbnailBadgeAnchor = defaultThumbnailAnchor
  const thumbnailBadgeOffsetX = defaultThumbnailOffsetX
  const thumbnailBadgeOffsetY = defaultThumbnailOffsetY
  const thumbnailBadgeScale = defaultThumbnailBadgeScale
  const thumbnailBlurEnabled = defaultThumbnailBlur
  const thumbnailVoteSource = defaultThumbnailVoteSource
  const setThumbnailBadgeStyle = useDefaultsSetter(update, "defaultThumbnailBadgeStyle")
  const setThumbnailBadgeAnchor = useDefaultsSetter(update, "defaultThumbnailAnchor")
  const setThumbnailBadgeOffsetX = useDefaultsSetter(update, "defaultThumbnailOffsetX")
  const setThumbnailBadgeOffsetY = useDefaultsSetter(update, "defaultThumbnailOffsetY")
  const setThumbnailBadgeScale = useCallback(
    (v: number | ((prev: number) => number)) => {
      const next = typeof v === "function" ? v(defaultThumbnailBadgeScale) : v
      // Same 10..200 contract as the renderer/query parser.
      update({ defaultThumbnailBadgeScale: Math.max(10, Math.min(200, Math.round(next))) })
    }, [defaultThumbnailBadgeScale, update])
  const setThumbnailBlurEnabled = useDefaultsSetter(update, "defaultThumbnailBlur")
  const setThumbnailVoteSource = useDefaultsSetter(update, "defaultThumbnailVoteSource")
  const setDefaultThumbnailRotation = useDefaultsSetter(update, "defaultThumbnailRotation")
  const setDefaultThumbnailFillerBadge = useDefaultsSetter(update, "defaultThumbnailFillerBadge")
  const setDefaultThumbnailFillerStyle = useDefaultsSetter(update, "defaultThumbnailFillerStyle")
  const setThumbnailRotationOverride = useCallback(
    (v: boolean | null | ((prev: boolean | null) => boolean | null)) => {
      setThumbnailRotationOverrideState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return typeof next === "boolean" ? next : null
      })
    }, [])

  // Per-title rotation override (see interface contract): explicit values are
  // saved, the reset returns to inherit so the space default keeps governing.
  const setAutoRotateCleanOverride = useCallback((v: boolean) => {
    setAutoRotateClean(v)
    setAutoRotateCleanExplicit(true)
  }, [])
  const resetAutoRotateCleanOverride = useCallback(() => {
    setAutoRotateClean(defaultAutoRotateClean)
    setAutoRotateCleanExplicit(false)
  }, [defaultAutoRotateClean])
  const setAutoRotateCleanState = useCallback((value: boolean, explicit: boolean) => {
    setAutoRotateClean(value)
    setAutoRotateCleanExplicit(explicit)
  }, [])

  const setGlobalBadges = useDefaultsSetter(update, "globalBadges")
  const setRankingBadges = useDefaultsSetter(update, "rankingBadges")
  const setBadgeGenre = useDefaultsSetter(update, "badgeGenre")
  const setBadgeYear = useDefaultsSetter(update, "badgeYear")
  const setBadgeGenreShort = useDefaultsSetter(update, "badgeGenreShort")
  const setBadgeRating = useDefaultsSetter(update, "badgeRating")
  const setBadgeQuality = useDefaultsSetter(update, "badgeQuality")
  // Badge età per-titolo: stato live dedicato (vedi sopra), mai `update()`
  // sui default. Paese/stile validati fail-closed come il server (mai
  // GLOBAL/spazzatura nel live — il render li normalizza comunque).
  const setAgeBadge = useCallback(
    (v: boolean | ((prev: boolean) => boolean)) => {
      setAgeBadgeState((prev) => (typeof v === "function" ? v(prev) : v))
    }, [])
  const setAgeCountry = useCallback(
    (v: string | ((prev: string) => string)) => {
      setAgeCountryState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return normalizeCertificationCountry(next) ?? DEFAULT_AGE_COUNTRY
      })
    }, [])
  const setAgeBadgeStyle = useCallback(
    (v: AgeBadgeStyle | ((prev: AgeBadgeStyle) => AgeBadgeStyle)) => {
      setAgeBadgeStyleState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return isAgeBadgeStyle(next) ? next : DEFAULT_AGE_BADGE_STYLE
      })
    }, [])
  const setAwardBadgeStyle = useCallback(
    (v: AwardBadgeMode | ((prev: AwardBadgeMode) => AwardBadgeMode)) => {
      setAwardBadgeStyleState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return isAwardBadgeMode(next) ? next : DEFAULT_AWARD_BADGE_MODE
      })
    }, [])
  const setCustomRatings = useDefaultsSetter(update, "customRatings")
  const setRatingSources = useDefaultsSetter(update, "ratingSources")
  const setSeparateRatings = useDefaultsSetter(update, "separateRatings")
  const setSeparateRatingsStyle = useCallback(
    (v: SeparateRatingsStyle | ((prev: SeparateRatingsStyle) => SeparateRatingsStyle)) => {
      const next = typeof v === "function" ? v(separateRatingsStyle) : v
      // Solo azione esplicita di cambio stile: se la scala è ancora al
      // default del vecchio stile segue il default del nuovo (bar → 130),
      // altrimenti il custom (es. 120) si preserva. Setter scala invariato.
      update(separateBadgeScale === getSeparateBadgeDefaultScale(separateRatingsStyle)
        ? { separateRatingsStyle: next, separateBadgeScale: getSeparateBadgeDefaultScale(next) }
        : { separateRatingsStyle: next })
    }, [separateRatingsStyle, separateBadgeScale, update])
  // Graphical poster layout in editing: scelta esplicita per formato, mai
  // migrazione degli altri visuali (tornando a standard badge/logo/transform
  // restano intatti — il layout non li tocca).
  const setPosterLayout = useDefaultsSetter(update, "posterLayout")
  // Fresh apply scope in editing: scelta esplicita indipendente dal layout —
  // selezionare Standard conserva la preferenza (tornando a Fresh si ritrova).
  const setPosterFreshScope = useDefaultsSetter(update, "posterFreshScope")
  // Cornice stagionale per-titolo: stato live dedicato (mai `update()` sui
  // default — non esiste un default globale). Null = Automatico (segue la
  // lista); valori non validi normalizzati ad Automatico (fail-closed come
  // il server, mai spazzatura nel live).
  const setSeasonalTheme = useCallback(
    (v: SeasonalThemeChoice | null | ((prev: SeasonalThemeChoice | null) => SeasonalThemeChoice | null)) => {
      setSeasonalThemeState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return normalizeSeasonalThemeChoice(next)
      })
    }, [])
  const setNetworkLogo = useDefaultsSetter(update, "networkLogo")
  const setNetworkLogoPosition = useDefaultsSetter(update, "networkLogoPosition")
  const setLogoAnchor = useDefaultsSetter(update, "logoAnchor")
  const setQualityAnchor = useDefaultsSetter(update, "qualityAnchor")
  const setFrame = useCallback(
    (family: BadgeFrameFamily, v: string | null) => update({ [BADGE_FRAME_REGISTRY[family].key]: v } as Partial<DefaultsState>),
    [update])
  const setDefaultFrame = useCallback(
    (family: BadgeFrameFamily, v: string | null, shape?: string | null, layout: FrameLayout = "standard") => {
      update({ [defaultFrameKeyFor(family, shape, layout)]: v } as Partial<DefaultsState>)
    },
    [update])
  const setSeparateAnchor = useDefaultsSetter(update, "separateAnchor")
  const setTopBadgeAnchor = useDefaultsSetter(update, "topBadgeAnchor")
  const setExtraBadgeAnchor = useDefaultsSetter(update, "extraBadgeAnchor")
  const setBottomAnchor = useDefaultsSetter(update, "bottomAnchor")
  const setNetworkLogoFollowTitle = useDefaultsSetter(update, "networkLogoFollowTitle")
  const setPreRelease = useDefaultsSetter(update, "preRelease")
  const setRibbonSide = useDefaultsSetter(update, "ribbonSide")
  const setRibbonEnabled = useDefaultsSetter(update, "ribbonEnabled")
  const setPosterShape = useCallback(
    (v: PosterShape | ((prev: PosterShape) => PosterShape)) => {
      const next = typeof v === "function" ? v(posterShape) : v
      // Solo allineamento: i valori sfumatura sono profili dedicati per
      // formato (flat = portrait, landscapeBlur = landscape) e non si
      // toccano al cambio formato. Task 3B2: in landscape vince l'override
      // del profilo Orizzontale (`land ?? flat`, flat null = sinistra auto);
      // i portrait restano sempre centrati per contratto.
      update({
        posterShape: next,
        logoAlign: next === "landscape" ? (landscapeDefaults?.logoAlign ?? defaultLogoAlign ?? "left") : "center",
      })
    }, [posterShape, update, defaultLogoAlign, landscapeDefaults])
  // Regola di split corrente/default (vale per TUTTI i setter di questo file):
  // i setter dell'editor (setX) scrivono solo il valore corrente del poster
  // aperto, i setter delle Impostazioni (setDefaultX) solo il default globale.
  // I flussi automatici (apertura/selezione poster, slider del poster corrente)
  // non devono riscrivere il default salvato, altrimenti al rientro il default
  // risulta "cambiato da solo"; e cambiare un default non deve riscrivere il
  // poster aperto, altrimenti il salvataggio per-titolo non congela nulla.
  const setGradientHeight = useDefaultsSetter(update, "gradientHeight")
  // Editing CLASSIFICA first materializes the previous independent EXTRA
  // (all still-following axes) BEFORE the rank change, so the extra badge
  // keeps its pixels. Sync paths (shape switch, mapping load, defaults
  // propagation) pass { materialize: false }: they restore/move values,
  // never edit them. Editing EXTRA never touches the classifica.
  const setTopBadgeScale = useCallback(
    (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => {
      const next = typeof v === "function" ? v(topBadgeScale) : v
      const mat = opts?.materialize === false ? null : materializeExtraTuning({
        rank: { scale: topBadgeScale, offsetX: topBadgeOffsetX, offsetY: topBadgeOffsetY },
        nextRank: { scale: next },
        extra: { scale: extraBadgeScale, offsetX: extraBadgeOffsetX, offsetY: extraBadgeOffsetY },
        fallbackExtra: { scale: defaultExtraBadgeScale, offsetX: defaultExtraBadgeOffsetX, offsetY: defaultExtraBadgeOffsetY },
      })
      update(mat
        ? { topBadgeScale: next, extraBadgeScale: mat.scale, extraBadgeOffsetX: mat.offsetX, extraBadgeOffsetY: mat.offsetY }
        : { topBadgeScale: next })
    }, [topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, update])
  const setTopBadgeOffsetX = useCallback(
    (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => {
      const next = typeof v === "function" ? v(topBadgeOffsetX) : v
      const mat = opts?.materialize === false ? null : materializeExtraTuning({
        rank: { scale: topBadgeScale, offsetX: topBadgeOffsetX, offsetY: topBadgeOffsetY },
        nextRank: { offsetX: next },
        extra: { scale: extraBadgeScale, offsetX: extraBadgeOffsetX, offsetY: extraBadgeOffsetY },
        fallbackExtra: { scale: defaultExtraBadgeScale, offsetX: defaultExtraBadgeOffsetX, offsetY: defaultExtraBadgeOffsetY },
      })
      update(mat
        ? { topBadgeOffsetX: next, extraBadgeScale: mat.scale, extraBadgeOffsetX: mat.offsetX, extraBadgeOffsetY: mat.offsetY }
        : { topBadgeOffsetX: next })
    }, [topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, update])
  const setTopBadgeOffsetY = useCallback(
    (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => {
      const next = typeof v === "function" ? v(topBadgeOffsetY) : v
      const mat = opts?.materialize === false ? null : materializeExtraTuning({
        rank: { scale: topBadgeScale, offsetX: topBadgeOffsetX, offsetY: topBadgeOffsetY },
        nextRank: { offsetY: next },
        extra: { scale: extraBadgeScale, offsetX: extraBadgeOffsetX, offsetY: extraBadgeOffsetY },
        fallbackExtra: { scale: defaultExtraBadgeScale, offsetX: defaultExtraBadgeOffsetX, offsetY: defaultExtraBadgeOffsetY },
      })
      update(mat
        ? { topBadgeOffsetY: next, extraBadgeScale: mat.scale, extraBadgeOffsetX: mat.offsetX, extraBadgeOffsetY: mat.offsetY }
        : { topBadgeOffsetY: next })
    }, [topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, update])
  const setExtraBadgeScale = useDefaultsSetter(update, "extraBadgeScale")
  const setExtraBadgeOffsetX = useDefaultsSetter(update, "extraBadgeOffsetX")
  const setExtraBadgeOffsetY = useDefaultsSetter(update, "extraBadgeOffsetY")
  const setGenreBadgeScale = useDefaultsSetter(update, "genreBadgeScale")
  const setGenreBadgeOffsetX = useDefaultsSetter(update, "genreBadgeOffsetX")
  const setGenreBadgeOffsetY = useDefaultsSetter(update, "genreBadgeOffsetY")
  const setQualityBadgeScale = useDefaultsSetter(update, "qualityBadgeScale")
  const setQualityBadgeOffsetX = useDefaultsSetter(update, "qualityBadgeOffsetX")
  const setQualityBadgeOffsetY = useDefaultsSetter(update, "qualityBadgeOffsetY")
  const setSeparateBadgeScale = useDefaultsSetter(update, "separateBadgeScale")
  const setSeparateBadgeOffsetX = useDefaultsSetter(update, "separateBadgeOffsetX")
  const setSeparateBadgeOffsetY = useDefaultsSetter(update, "separateBadgeOffsetY")
  const setBadgeItemTransforms = useCallback(
    (v: string | null | ((prev: string | null) => string | null)) => {
      const next = typeof v === "function" ? v(badgeItemTransforms) : v
      // Canonical at the write boundary: one stored form per configuration.
      update({ badgeItemTransforms: canonicalizeBadgeItemTransforms(next) })
    }, [badgeItemTransforms, update])
  const setNetworkLogoScale = useDefaultsSetter(update, "networkLogoScale")
  const setNetworkLogoOffsetX = useDefaultsSetter(update, "networkLogoOffsetX")
  const setNetworkLogoOffsetY = useDefaultsSetter(update, "networkLogoOffsetY")
  const setBlurIntensity = useDefaultsSetter(update, "blurIntensity")
  const setTintStrength = useDefaultsSetter(update, "tintStrength")
  const setTopShade = useDefaultsSetter(update, "topShade")
  const setDefaultTopShade = useDefaultsSetter(update, "defaultTopShade")
  const setTopShadeHeight = useDefaultsSetter(update, "topShadeHeight")
  const setDefaultTopShadeHeight = useDefaultsSetter(update, "defaultTopShadeHeight")
  const setBlurFade = useDefaultsSetter(update, "blurFade")
  const setBlurDarkness = useDefaultsSetter(update, "blurDarkness")
  const setBlurEnabled = useDefaultsSetter(update, "blurEnabled")
  // Profilo sfumatura landscape (Trasforma · Orizzontale): stato per-titolo
  // indipendente dai flat (profilo portrait). Ogni patch utente alza il flag
  // dirty (guida il save); resetLandscapeBlur lo reinizializza (apertura titolo).
  // Valori e flag dirty si aggiornano sempre insieme: un solo stato.
  const [landscapeBlurState, setLandscapeBlurState] = useState<{ values: LandscapeBlurState; dirty: boolean }>(
    { values: LANDSCAPE_BLUR_DEFAULTS, dirty: false })
  const landscapeBlur = landscapeBlurState.values
  const landscapeBlurDirty = landscapeBlurState.dirty
  const setLandscapeBlur = useCallback(
    (patch: Partial<LandscapeBlurState>) => {
      setLandscapeBlurState((prev) => ({ values: { ...prev.values, ...patch }, dirty: true }))
    }, [])
  const resetLandscapeBlur = useCallback(
    (values: LandscapeBlurState) => {
      setLandscapeBlurState({ values, dirty: false })
    }, [])
  const setBadgeStyle = useDefaultsSetter(update, "badgeStyle")
  const setRankingBadgeStyle = useDefaultsSetter(update, "rankingBadgeStyle")
  const setExtraBadgeStyle = useDefaultsSetter(update, "extraBadgeStyle")
  const setBadgeFont = useDefaultsSetter(update, "badgeFont")
  const setQualityBadgeStyle = useDefaultsSetter(update, "qualityBadgeStyle")
  const setQualityGroupLayout = useDefaultsSetter(update, "qualityGroupLayout")
  const setVideoFormats = useDefaultsSetter(update, "videoFormats")
  const setDefaultBadgeStyle = useDefaultsSetter(update, "defaultBadgeStyle")
  const setDefaultRankingBadgeStyle = useDefaultsSetter(update, "defaultRankingBadgeStyle")
  const setDefaultExtraBadgeStyle = useDefaultsSetter(update, "defaultExtraBadgeStyle")
  const setDefaultBadgeFont = useDefaultsSetter(update, "defaultBadgeFont")
  const setDefaultQualityBadgeStyle = useDefaultsSetter(update, "defaultQualityBadgeStyle")
  const setDefaultQualityGroupLayout = useDefaultsSetter(update, "defaultQualityGroupLayout")
  const setDefaultVideoFormats = useDefaultsSetter(update, "defaultVideoFormats")
  const setDefaultBlurEnabled = useDefaultsSetter(update, "defaultBlurEnabled")
  const setDefaultBlurIntensity = useDefaultsSetter(update, "defaultBlurIntensity")
  const setDefaultTintStrength = useDefaultsSetter(update, "defaultTintStrength")
  const setDefaultBlurFade = useDefaultsSetter(update, "defaultBlurFade")
  const setDefaultBlurDarkness = useDefaultsSetter(update, "defaultBlurDarkness")
  const setDefaultGradientHeight = useDefaultsSetter(update, "defaultGradientHeight")
  const setDefaultTopBadgeScale = useCallback(
    (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => {
      const next = typeof v === "function" ? v(defaultTopBadgeScale) : v
      const mat = opts?.materialize === false ? null : materializeExtraTuning({
        rank: { scale: defaultTopBadgeScale, offsetX: defaultTopBadgeOffsetX, offsetY: defaultTopBadgeOffsetY },
        nextRank: { scale: next },
        extra: { scale: defaultExtraBadgeScale, offsetX: defaultExtraBadgeOffsetX, offsetY: defaultExtraBadgeOffsetY },
      })
      update(mat
        ? { defaultTopBadgeScale: next, defaultExtraBadgeScale: mat.scale, defaultExtraBadgeOffsetX: mat.offsetX, defaultExtraBadgeOffsetY: mat.offsetY }
        : { defaultTopBadgeScale: next })
    }, [defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, update])
  const setDefaultExtraBadgeScale = useDefaultsSetter(update, "defaultExtraBadgeScale")
  const setDefaultExtraBadgeOffsetX = useDefaultsSetter(update, "defaultExtraBadgeOffsetX")
  const setDefaultExtraBadgeOffsetY = useDefaultsSetter(update, "defaultExtraBadgeOffsetY")
  const setDefaultLogoScale = useDefaultsSetter(update, "defaultLogoScale")
  const setDefaultLogoOffsetX = useDefaultsSetter(update, "defaultLogoOffsetX")
  const setDefaultLogoOffsetY = useDefaultsSetter(update, "defaultLogoOffsetY")
  const setDefaultTopBadgeOffsetX = useCallback(
    (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => {
      const next = typeof v === "function" ? v(defaultTopBadgeOffsetX) : v
      const mat = opts?.materialize === false ? null : materializeExtraTuning({
        rank: { scale: defaultTopBadgeScale, offsetX: defaultTopBadgeOffsetX, offsetY: defaultTopBadgeOffsetY },
        nextRank: { offsetX: next },
        extra: { scale: defaultExtraBadgeScale, offsetX: defaultExtraBadgeOffsetX, offsetY: defaultExtraBadgeOffsetY },
      })
      update(mat
        ? { defaultTopBadgeOffsetX: next, defaultExtraBadgeScale: mat.scale, defaultExtraBadgeOffsetX: mat.offsetX, defaultExtraBadgeOffsetY: mat.offsetY }
        : { defaultTopBadgeOffsetX: next })
    }, [defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, update])
  const setDefaultTopBadgeOffsetY = useCallback(
    (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => {
      const next = typeof v === "function" ? v(defaultTopBadgeOffsetY) : v
      const mat = opts?.materialize === false ? null : materializeExtraTuning({
        rank: { scale: defaultTopBadgeScale, offsetX: defaultTopBadgeOffsetX, offsetY: defaultTopBadgeOffsetY },
        nextRank: { offsetY: next },
        extra: { scale: defaultExtraBadgeScale, offsetX: defaultExtraBadgeOffsetX, offsetY: defaultExtraBadgeOffsetY },
      })
      update(mat
        ? { defaultTopBadgeOffsetY: next, defaultExtraBadgeScale: mat.scale, defaultExtraBadgeOffsetX: mat.offsetX, defaultExtraBadgeOffsetY: mat.offsetY }
        : { defaultTopBadgeOffsetY: next })
    }, [defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, update])
  const setDefaultGenreBadgeScale = useDefaultsSetter(update, "defaultGenreBadgeScale")
  const setDefaultGenreBadgeOffsetX = useDefaultsSetter(update, "defaultGenreBadgeOffsetX")
  const setDefaultGenreBadgeOffsetY = useDefaultsSetter(update, "defaultGenreBadgeOffsetY")
  const setDefaultQualityBadgeScale = useDefaultsSetter(update, "defaultQualityBadgeScale")
  const setDefaultQualityBadgeOffsetX = useDefaultsSetter(update, "defaultQualityBadgeOffsetX")
  const setDefaultQualityBadgeOffsetY = useDefaultsSetter(update, "defaultQualityBadgeOffsetY")
  const setDefaultSeparateBadgeScale = useDefaultsSetter(update, "defaultSeparateBadgeScale")
  const setDefaultSeparateBadgeOffsetX = useDefaultsSetter(update, "defaultSeparateBadgeOffsetX")
  const setDefaultSeparateBadgeOffsetY = useDefaultsSetter(update, "defaultSeparateBadgeOffsetY")
  const setDefaultBadgeItemTransforms = useCallback(
    (v: string | null | ((prev: string | null) => string | null)) => {
      const next = typeof v === "function" ? v(defaultBadgeItemTransforms) : v
      // Canonical at the write boundary: one stored form per configuration.
      update({ defaultBadgeItemTransforms: canonicalizeBadgeItemTransforms(next) })
    }, [defaultBadgeItemTransforms, update])
  const setDefaultNetworkLogoScale = useDefaultsSetter(update, "defaultNetworkLogoScale")
  const setDefaultNetworkLogoOffsetX = useDefaultsSetter(update, "defaultNetworkLogoOffsetX")
  const setDefaultNetworkLogoOffsetY = useDefaultsSetter(update, "defaultNetworkLogoOffsetY")
  const setDefaultGlobalBadges = useDefaultsSetter(update, "defaultGlobalBadges")
  const setDefaultRankingBadges = useDefaultsSetter(update, "defaultRankingBadges")
  const setDefaultBadgeGenre = useDefaultsSetter(update, "defaultBadgeGenre")
  const setDefaultBadgeYear = useDefaultsSetter(update, "defaultBadgeYear")
  const setDefaultBadgeGenreShort = useDefaultsSetter(update, "defaultBadgeGenreShort")
  const setDefaultBadgeRating = useDefaultsSetter(update, "defaultBadgeRating")
  const setDefaultBadgeQuality = useDefaultsSetter(update, "defaultBadgeQuality")
  // Setter età portrait: prima della PRIMA modifica congelano nel profilo
  // landscape il valore flat corrente (snapshot esplicito, mai reseed dopo
  // l'update) così un portrait ON non attiva un landscape mai configurato. Il
  // profilo già esplicito (incluso `false`) non si tocca mai.
  const setDefaultAgeBadge = useCallback(
    (v: boolean | ((prev: boolean) => boolean)) => {
      const next = typeof v === "function" ? v(defaultAgeBadge) : v
      update((prev) => prev.landscape.ageBadge === undefined
        ? { defaultAgeBadge: next, landscape: { ...prev.landscape, ageBadge: prev.defaultAgeBadge } }
        : { defaultAgeBadge: next })
    }, [defaultAgeBadge, update])
  const setDefaultAgeCountry = useCallback(
    (v: string | ((prev: string) => string)) => {
      const next = typeof v === "function" ? v(defaultAgeCountry) : v
      update((prev) => prev.landscape.ageCountry === undefined
        ? { defaultAgeCountry: next, landscape: { ...prev.landscape, ageCountry: prev.defaultAgeCountry } }
        : { defaultAgeCountry: next })
    }, [defaultAgeCountry, update])
  const setDefaultAgeBadgeStyle = useCallback(
    (v: AgeBadgeStyle | ((prev: AgeBadgeStyle) => AgeBadgeStyle)) => {
      const next = typeof v === "function" ? v(defaultAgeBadgeStyle) : v
      update((prev) => prev.landscape.ageBadgeStyle === undefined
        ? { defaultAgeBadgeStyle: next, landscape: { ...prev.landscape, ageBadgeStyle: prev.defaultAgeBadgeStyle } }
        : { defaultAgeBadgeStyle: next })
    }, [defaultAgeBadgeStyle, update])
  const setDefaultAwardBadgeStyle = useCallback(
    (v: AwardBadgeMode | ((prev: AwardBadgeMode) => AwardBadgeMode)) => {
      const next = typeof v === "function" ? v(defaultAwardBadgeStyle) : v
      // Portrait edit snapshots the pre-edit value into a still-inheriting
      // landscape profile (same boundary as the age style): pixels unchanged,
      // later portrait edits can never leak across shapes.
      update((prev) => prev.landscape.awardBadgeStyle === undefined
        ? { defaultAwardBadgeStyle: next, landscape: { ...prev.landscape, awardBadgeStyle: prev.defaultAwardBadgeStyle } }
        : { defaultAwardBadgeStyle: next })
    }, [defaultAwardBadgeStyle, update])
  const setDefaultCustomRatings = useDefaultsSetter(update, "defaultCustomRatings")
  const setDefaultCustomRatingEndpoint = useDefaultsSetter(update, "defaultCustomRatingEndpoint")
  const setDefaultCustomRatingApiKeyHeader = useDefaultsSetter(update, "defaultCustomRatingApiKeyHeader")
  const setDefaultRatingSources = useDefaultsSetter(update, "defaultRatingSources")
  const setDefaultSeparateRatings = useDefaultsSetter(update, "defaultSeparateRatings")
  const setDefaultSeparateRatingsStyle = useCallback(
    (v: SeparateRatingsStyle | ((prev: SeparateRatingsStyle) => SeparateRatingsStyle)) => {
      const next = typeof v === "function" ? v(defaultSeparateRatingsStyle) : v
      // Stesso follow del setter editor ma sul default globale (defaults panel).
      update(defaultSeparateBadgeScale === getSeparateBadgeDefaultScale(defaultSeparateRatingsStyle)
        ? { defaultSeparateRatingsStyle: next, defaultSeparateBadgeScale: getSeparateBadgeDefaultScale(next) }
        : { defaultSeparateRatingsStyle: next })
    }, [defaultSeparateRatingsStyle, defaultSeparateBadgeScale, update])
  const setDefaultPosterLayout = useDefaultsSetter(update, "defaultPosterLayout")
  const setDefaultPosterFreshScope = useDefaultsSetter(update, "defaultPosterFreshScope")
  const setDefaultSashOrder = useDefaultsSetter(update, "defaultSashOrder")
  const setDefaultDisabledContentTags = useDefaultsSetter(update, "defaultDisabledContentTags")
  const setDefaultDisabledNetworks = useDefaultsSetter(update, "defaultDisabledNetworks")
  const setDefaultWatchProviders = useDefaultsSetter(update, "defaultWatchProviders")
  const setDefaultWatchRegion = useCallback(
    (v: string | null) => update({ defaultWatchRegion: v }), [update])
  const setDefaultWatchProvidersLandscape = useDefaultsSetter(update, "defaultWatchProvidersLandscape")
  const setDefaultWatchProvidersMax = useCallback(
    (v: number) => update({ defaultWatchProvidersMax: v }), [update])
  const setDefaultRankTrend = useDefaultsSetter(update, "defaultRankTrend")
  const setDefaultRankTrendLandscape = useDefaultsSetter(update, "defaultRankTrendLandscape")
  const setDefaultTypeIcon = useDefaultsSetter(update, "defaultTypeIcon")
  const setDefaultTypeIconLandscape = useDefaultsSetter(update, "defaultTypeIconLandscape")
  const setDefaultAutoRotateClean = useDefaultsSetter(update, "defaultAutoRotateClean")
  const setDefaultRotationIncludeNonClean = useDefaultsSetter(update, "defaultRotationIncludeNonClean")
  const setDefaultRotationIncludeOriginal = useDefaultsSetter(update, "defaultRotationIncludeOriginal")
  const setDefaultAutoRotateBackdrop = useDefaultsSetter(update, "defaultAutoRotateBackdrop")
  const setDefaultDisableCleanPosters = useDefaultsSetter(update, "defaultDisableCleanPosters")
  const setDefaultPortraitBackdropFallback = useDefaultsSetter(update, "defaultPortraitBackdropFallback")
  const setDefaultAutoWordmark = useDefaultsSetter(update, "defaultAutoWordmark")
  const setDefaultUppercaseBottom = useDefaultsSetter(update, "defaultUppercaseBottom")
  const setDefaultUppercaseTop = useDefaultsSetter(update, "defaultUppercaseTop")
  const setDefaultSepColor = useCallback(
    (v: SeparateBottomColor) => { update({ defaultSepColor: v }) },
    [update])
  const setDefaultPortraitFitEnabled = useDefaultsSetter(update, "defaultPortraitFitEnabled")
  const setDefaultLandscapeFitEnabled = useDefaultsSetter(update, "defaultLandscapeFitEnabled")
  const setDefaultNetworkLogo = useDefaultsSetter(update, "defaultNetworkLogo")
  const setDefaultNetworkLogoPosition = useDefaultsSetter(update, "defaultNetworkLogoPosition")
  const setDefaultLogoAnchor = useDefaultsSetter(update, "defaultLogoAnchor")
  const setDefaultQualityAnchor = useDefaultsSetter(update, "defaultQualityAnchor")
  const setDefaultSeparateAnchor = useDefaultsSetter(update, "defaultSeparateAnchor")
  const setDefaultTopBadgeAnchor = useDefaultsSetter(update, "defaultTopBadgeAnchor")
  const setDefaultExtraBadgeAnchor = useDefaultsSetter(update, "defaultExtraBadgeAnchor")
  const setDefaultBottomAnchor = useDefaultsSetter(update, "defaultBottomAnchor")
  const setDefaultNetworkLogoFollowTitle = useDefaultsSetter(update, "defaultNetworkLogoFollowTitle")
  const setDefaultPreRelease = useDefaultsSetter(update, "defaultPreRelease")
  const setDefaultRibbonSide = useDefaultsSetter(update, "defaultRibbonSide")
  const setDefaultRibbonEnabled = useDefaultsSetter(update, "defaultRibbonEnabled")
  const setDefaultPosterShape = useDefaultsSetter(update, "defaultPosterShape")
  // Profilo default landscape: patch parziale (chiavi assenti = segui i flat),
  // reset = svuota (torna a seguire tutto). Passa da update → auto-persist +
  // sync server come gli altri default. Un edit classifica materializza prima
  // l'extra indipendente precedente (stesse regole dei flat); i sync che
  // ripristinano valori passano { materialize: false }.
  const setLandscape = useCallback(
    (patch: Partial<LandscapeServerDefaults>, opts?: { materialize?: boolean }) => {
      // Functional merge: back-to-back patches in one handler never clobber
      // each other on the stale `landscapeDefaults` closure.
      update((prev) => {
        // Rank-key PRESENCE (not value): group resets/dblclick send own keys
        // as undefined, but the effective rank still changes (profile cleared
        // falls back to flats), so the extra must freeze instead of dragging.
        const rankKeys = ["topBadgeScale", "topBadgeOffsetX", "topBadgeOffsetY"] as const
        const touchesRank = rankKeys.some((k) => k in patch)
        // Next effective rank AFTER this patch (explicit undefined = cleared
        // and falls back to flats), compared against the current effective.
        const nextEff = (
          key: (typeof rankKeys)[number],
          flat: number,
        ): number => ((key in patch ? patch[key] : prev.landscape[key]) ?? flat) as number
        const mat = opts?.materialize === false || !touchesRank ? null : materializeExtraTuning({
          rank: {
            scale: prev.landscape.topBadgeScale ?? prev.defaultTopBadgeScale,
            offsetX: prev.landscape.topBadgeOffsetX ?? prev.defaultTopBadgeOffsetX,
            offsetY: prev.landscape.topBadgeOffsetY ?? prev.defaultTopBadgeOffsetY,
          },
          nextRank: {
            scale: nextEff("topBadgeScale", prev.defaultTopBadgeScale),
            offsetX: nextEff("topBadgeOffsetX", prev.defaultTopBadgeOffsetX),
            offsetY: nextEff("topBadgeOffsetY", prev.defaultTopBadgeOffsetY),
          },
          extra: {
            scale: prev.landscape.extraBadgeScale,
            offsetX: prev.landscape.extraBadgeOffsetX,
            offsetY: prev.landscape.extraBadgeOffsetY,
          },
          fallbackExtra: {
            scale: prev.defaultExtraBadgeScale,
            offsetX: prev.defaultExtraBadgeOffsetX,
            offsetY: prev.defaultExtraBadgeOffsetY,
          },
        })
        return {
          landscape: {
            ...prev.landscape,
            ...(mat ? { extraBadgeScale: mat.scale, extraBadgeOffsetX: mat.offsetX, extraBadgeOffsetY: mat.offsetY } : null),
            ...patch,
          },
        }
      })
    }, [update])
  const resetLandscape = useCallback(
    () => {
      // Reset per-shape (task 3B1): indipendente e shape-appropriate, mai
      // clear-to-follow. Congela l'effettivo portrait corrente per ogni chiave
      // (stessi pixel del follow, poi scollegato), qualità ai canonici 0/0
      // landscape e trio età ai default originali OFF/IT/standard (un flat ON
      // non riattiva mai il landscape resettato). Singolo update atomico.
      update((prev) => ({
        landscape: independentLandscapeDefaults(
          prev as unknown as Record<string, unknown>,
        ),
      }))
    }, [update])
  const setLogoAlign = useDefaultsSetter(update, "logoAlign")
  const setDefaultLogoAlign = useDefaultsSetter(update, "defaultLogoAlign")
  const setEpisodeMetadataSource = useDefaultsSetter(update, "episodeMetadataSource")
  const setDefaultEpisodeMetadataSource = useDefaultsSetter(update, "defaultEpisodeMetadataSource")
  const setDefaultEpisodeThumbnails = useDefaultsSetter(update, "defaultEpisodeThumbnails")
  const setRegion = useDefaultsSetter(update, "region")
  const setDefaultRegion = useDefaultsSetter(update, "defaultRegion")
  const setDefaultDateFormat = useDefaultsSetter(update, "defaultDateFormat")
  const setDefaultImageQualityPortrait = useCallback(
    (v: ImageQuality) => update({ defaultImageQualityPortrait: v }), [update])
  const setDefaultImageQualityLandscape = useCallback(
    (v: ImageQuality) => update({ defaultImageQualityLandscape: v }), [update])
  const setDefaultImageQualityThumbnail = useCallback(
    (v: ImageQuality) => update({ defaultImageQualityThumbnail: v }), [update])
  const setDefaultGenreTopWhenFree = useCallback(
    (v: boolean) => update({ defaultGenreTopWhenFree: v }), [update])

  const setDefaultBadgeOverflow = useCallback(
    (v: "move" | "hide") => update({ defaultBadgeOverflow: v }), [update])

  // H3: stable region applier for AppShell (LangPicker). Reads the latest
  // setters via ref so its identity never changes — the shell subscribes to
  // this narrow context only and skips every editor-tick re-render. Same
  // order as the previous inline handler (default first, then live).
  const regionActionsRef = useRef({ setRegion, setDefaultRegion })
  regionActionsRef.current = { setRegion, setDefaultRegion }
  const applyRegion = useCallback((regionCode: string) => {
    regionActionsRef.current.setDefaultRegion(regionCode)
    regionActionsRef.current.setRegion(regionCode)
  }, [])
  const regionActionsValue = useMemo(() => ({ applyRegion }), [applyRegion])

  const applyVisualPreset = useCallback((values: VisualPresetValues, target: "portrait" | "landscape" = "portrait") => {
    // Preset senza follow (legacy) o null = eredita: mai null nello stato
    // (i default restano booleani come gli altri toggle).
    const { defaultNetworkLogoFollowTitle, ...rest } = values
    const patch = { ...(defaultNetworkLogoFollowTitle == null ? rest : { ...rest, defaultNetworkLogoFollowTitle }) } as Record<string, unknown>
    // Full look application per edit target: a legacy preset without extra
    // clears the TARGET's missing/null extra axes to null (follow the
    // target's own rank, keeps legacy URLs); a modern preset with explicit
    // extra always wins. The other shape is never touched (its frozen
    // preservation from the isolated helpers survives). Layers without rank
    // keys (partial other-family patches) are left untouched.
    if (target === "landscape") {
      const land = patch.landscape
      if (land != null && typeof land === "object") {
        // Copy: patch.landscape may alias the caller's object (live profile
        // or a frozen preset), never mutate input.
        const l = { ...(land as Record<string, unknown>) }
        const cleared = clearedExtraForPresetApply(
          {
            scale: l.topBadgeScale as number | null | undefined,
            offsetX: l.topBadgeOffsetX as number | null | undefined,
            offsetY: l.topBadgeOffsetY as number | null | undefined,
          },
          {
            scale: l.extraBadgeScale as number | null | undefined,
            offsetX: l.extraBadgeOffsetX as number | null | undefined,
            offsetY: l.extraBadgeOffsetY as number | null | undefined,
          },
        )
        if (cleared) {
          l.extraBadgeScale = cleared.scale
          l.extraBadgeOffsetX = cleared.offsetX
          l.extraBadgeOffsetY = cleared.offsetY
        }
        patch.landscape = l
      }
    } else {
      const cleared = clearedExtraForPresetApply(
        {
          scale: patch.defaultTopBadgeScale as number | null | undefined,
          offsetX: patch.defaultTopBadgeOffsetX as number | null | undefined,
          offsetY: patch.defaultTopBadgeOffsetY as number | null | undefined,
        },
        {
          scale: patch.defaultExtraBadgeScale as number | null | undefined,
          offsetX: patch.defaultExtraBadgeOffsetX as number | null | undefined,
          offsetY: patch.defaultExtraBadgeOffsetY as number | null | undefined,
        },
      )
      if (cleared) {
        patch.defaultExtraBadgeScale = cleared.scale
        patch.defaultExtraBadgeOffsetX = cleared.offsetX
        patch.defaultExtraBadgeOffsetY = cleared.offsetY
      }
    }
    update(patch as Partial<DefaultsState>)
  }, [update])

  // Per-title preset apply (EditView quick chooser): proiezione pura sul
  // formato in editing, MAI default*. Un solo merge atomico di chiavi bare
  // via update() (live draft: nessun PUT default, payload invariato); logo e
  // sfumatura landscape vivono in useState locali e passano dai setter
  // dedicati (setLandscapeBlur alza il dirty come un edit, guida il save).
  // posterShape/artwork/Badge Lab binding intoccati (la proiezione non li
  // emette).
  const applyPerTitleVisualPreset = useCallback((values: VisualPresetValues, logo?: Pick<TMDBImage, "width" | "height"> | null) => {
    const projection = projectPerTitleVisualPreset(values, posterShape)
    if (Object.keys(projection.bare).length > 0) {
      update(projection.bare)
    }
    if (projection.logo.scale !== undefined) {
      // Explicit number = exact (explicit); null = documented auto-fit request
      // on the CURRENT title's logo (correzione c1: Fresh EFFETTIVO via
      // logoEffectiveAutoScale con rank ignoto qui — scope "all" = 100, ranked
      // = aspect conservativo riallineato dal rank-effect in context — mai 100
      // baked; Standard = single source logoDefaultScale, fallback 75).
      // Never preserve the live scale. Auto marks provenance (preview
      // sentinel, save null); explicit marks explicit.
      // The auto scale resolves against the APPLIED layout/scope (the staged
      // bare values when the preset owns them), never the live pre-apply
      // pair — otherwise applying Fresh to a Standard title (or back) would
      // bake the outgoing look's scale while the staged recipe says otherwise.
      if (projection.logo.scale === null) {
        const appliedLayout = typeof projection.bare.posterLayout === "string"
          ? projection.bare.posterLayout
          : posterLayout
        const appliedScope = typeof projection.bare.posterFreshScope === "string"
          ? projection.bare.posterFreshScope
          : posterFreshScope
        setLogoScale(
          logoEffectiveAutoScale(logo, { posterLayout: appliedLayout, posterFreshScope: appliedScope, displayedRank: null }),
          { auto: true },
        )
      } else {
        setLogoScale(projection.logo.scale)
      }
    }
    if (projection.logo.offsetX !== undefined) setLogoOffsetX(projection.logo.offsetX)
    if (projection.logo.offsetY !== undefined) setLogoOffsetY(projection.logo.offsetY)
    if (posterShape === "landscape" && Object.keys(projection.landscapeBlur).length > 0) {
      setLandscapeBlur(projection.landscapeBlur)
    }
  }, [posterShape, posterLayout, posterFreshScope, update, setLogoScale, setLogoOffsetX, setLogoOffsetY, setLandscapeBlur])

  // Reset post-"solo copertina": un solo merge atomico dei bare visuali ai
  // default EFFETTIVI di formato (stessa `effectiveDefaultsForShape` del
  // server: in landscape il profilo Orizzontale vince sui flat chiave per
  // chiave, mai i flat grezzi — altrimenti preview=100 e salvato=140).
  // Extra: esplicito effettivo (profilo ?? globale, null = fallback legacy
  // preservato con check undefined — mai sempre-null); videoFormats:
  // effettivo esplicito (profilo ?? globale, null eredita il globale via
  // ??). Network follow/offset via `resolveNetworkEffectiveView` (stessa
  // semantica server: un flat fixed portrait non leakka assoluti in
  // landscape). Logo e disabled preservati (congelati dal save); la scala
  // segue `selectLogo` (default di formato > default globali > auto-fit sul
  // logo mantenuto, mai il live manuale). Sfumatura landscape dal profilo
  // Orizzontale (dirty azzerato via resetLandscapeBlur); i flat sfumatura
  // restano il profilo portrait. Intoccati: logoDisabled, posterShape,
  // logoAlign, artwork, rotazioni, esclusioni, episodeGroupId,
  // preRelease/ribbonSide (solo globali).
  const resetPerTitleVisuals = useCallback((logo?: Pick<TMDBImage, "width" | "height"> | null) => {
    const isLandReset = posterShape === "landscape"
    const land = isLandReset ? (landscapeDefaults ?? null) : null
    // Effective network view (server semantics, mapping assente: solo default
    // globali + profilo — mai leak di assoluti portrait in landscape).
    const netResetView = resolveNetworkEffectiveView(
      null,
      {
        networkLogoFollowTitle: defaultNetworkLogoFollowTitle,
        networkLogoOffsetX: defaultNetworkLogoOffsetX,
        networkLogoOffsetY: defaultNetworkLogoOffsetY,
      },
      land,
      isLandReset ? "landscape" : "poster",
    )
    update({
      globalBadges: land?.globalBadges ?? defaultGlobalBadges,
      rankingBadges: land?.rankingBadges ?? defaultRankingBadges,
      badgeGenre: land?.badgeGenre ?? defaultBadgeGenre,
      badgeYear: land?.badgeYear ?? defaultBadgeYear,
      badgeRating: land?.badgeRating ?? defaultBadgeRating,
      badgeQuality: land?.badgeQuality ?? defaultBadgeQuality,
      customRatings: land?.customRatings ?? defaultCustomRatings,
      ratingSources: defaultRatingSources,
      separateRatings: land?.separateRatings ?? defaultSeparateRatings,
      separateRatingsStyle: land?.separateRatingsStyle ?? defaultSeparateRatingsStyle,
      posterLayout: land?.posterLayout ?? defaultPosterLayout,
      posterFreshScope: land?.posterFreshScope ?? defaultPosterFreshScope,
      badgeStyle: land?.badgeStyle ?? defaultBadgeStyle,
      rankingBadgeStyle: land?.rankingBadgeStyle ?? defaultRankingBadgeStyle,
      extraBadgeStyle: land?.extraBadgeStyle ?? defaultExtraBadgeStyle,
      badgeFont: land?.badgeFont ?? defaultBadgeFont,
      qualityBadgeStyle: land?.qualityBadgeStyle ?? defaultQualityBadgeStyle,
      qualityGroupLayout: land?.qualityGroupLayout ?? defaultQualityGroupLayout,
      videoFormats: land?.videoFormats ?? defaultVideoFormats,
      networkLogo: land?.networkLogo ?? defaultNetworkLogo,
      networkLogoPosition: land?.networkLogoPosition ?? defaultNetworkLogoPosition,
      logoAnchor: land?.logoAnchor ?? defaultLogoAnchor,
      qualityAnchor: land?.qualityAnchor ?? defaultQualityAnchor,
      separateAnchor: land?.separateAnchor ?? defaultSeparateAnchor,
      topBadgeAnchor: land?.topBadgeAnchor ?? defaultTopBadgeAnchor,
      extraBadgeAnchor: land?.extraBadgeAnchor ?? defaultExtraBadgeAnchor,
      bottomAnchor: land?.bottomAnchor ?? defaultBottomAnchor,
      networkLogoFollowTitle: netResetView.follow,
      ribbonEnabled: land?.ribbonEnabled ?? defaultRibbonEnabled,
      gradientHeight: defaultGradientHeight,
      blurEnabled: defaultBlurEnabled,
      blurIntensity: defaultBlurIntensity,
      blurFade: defaultBlurFade,
      blurDarkness: defaultBlurDarkness,
      tintStrength: defaultTintStrength,
      topShade: defaultTopShade,
      topShadeHeight: defaultTopShadeHeight,
      topBadgeScale: land?.topBadgeScale ?? defaultTopBadgeScale,
      topBadgeOffsetX: land?.topBadgeOffsetX ?? defaultTopBadgeOffsetX,
      topBadgeOffsetY: land?.topBadgeOffsetY ?? defaultTopBadgeOffsetY,
      // Null esplicito del profilo = fallback legacy (preservato): solo
      // undefined eredita il globale. Mai sempre-null (rispetta l'extra
      // globale esplicito).
      extraBadgeScale: land?.extraBadgeScale !== undefined ? land.extraBadgeScale : defaultExtraBadgeScale,
      extraBadgeOffsetX: land?.extraBadgeOffsetX !== undefined ? land.extraBadgeOffsetX : defaultExtraBadgeOffsetX,
      extraBadgeOffsetY: land?.extraBadgeOffsetY !== undefined ? land.extraBadgeOffsetY : defaultExtraBadgeOffsetY,
      genreBadgeScale: land?.genreBadgeScale ?? defaultGenreBadgeScale,
      genreBadgeOffsetX: land?.genreBadgeOffsetX ?? defaultGenreBadgeOffsetX,
      genreBadgeOffsetY: land?.genreBadgeOffsetY ?? defaultGenreBadgeOffsetY,
      qualityBadgeScale: land?.qualityBadgeScale ?? defaultQualityBadgeScale,
      qualityBadgeOffsetX: land?.qualityBadgeOffsetX ?? defaultQualityBadgeOffsetX,
      qualityBadgeOffsetY: land?.qualityBadgeOffsetY ?? defaultQualityBadgeOffsetY,
      separateBadgeScale: land?.separateBadgeScale ?? defaultSeparateBadgeScale,
      separateBadgeOffsetX: land?.separateBadgeOffsetX ?? defaultSeparateBadgeOffsetX,
      separateBadgeOffsetY: land?.separateBadgeOffsetY ?? defaultSeparateBadgeOffsetY,
      // Per-item corrections: profile wins when the shape owns the key
      // (including an explicit `null` = automatic layout), else the flat
      // (same inherit contract as every other geometry field).
      badgeItemTransforms: resolveShapeBadgeItemTransforms(land, defaultBadgeItemTransforms),
      networkLogoScale: land?.networkLogoScale ?? defaultNetworkLogoScale,
      networkLogoOffsetX: netResetView.follow ? netResetView.relativeX : (netResetView.fixedX ?? defaultNetworkLogoOffsetX),
      networkLogoOffsetY: netResetView.follow ? netResetView.relativeY : (netResetView.fixedY ?? defaultNetworkLogoOffsetY),
    })
    const isLand = posterShape === "landscape"
    // Scala titolo: default effettivi di formato (espliciti, anche 75/200) >
    // auto EFFETTIVO sul logo mantenuto (correzione c1: scope "all" + fresh =
    // 100, ranked + rank ignoto = aspect conservativo — mai 75/100 baked come
    // esplicito; il rank-effect in context riallinea i soli auto al rank noto).
    // Espliciti sempre preservati; gli auto marcano provenance (save null).
    const resetLayout = (isLand ? landscapeDefaults?.posterLayout : undefined) ?? defaultPosterLayout
    const resetScope = (isLand ? landscapeDefaults?.posterFreshScope : undefined) ?? defaultPosterFreshScope
    const resetDefaultScale = (isLand ? landscapeDefaults?.logoScale : undefined) ?? defaultLogoScale
    if (resetDefaultScale != null) {
      setLogoScale(resetDefaultScale)
    } else {
      setLogoScale(
        logoEffectiveAutoScale(logo, { posterLayout: resetLayout, posterFreshScope: resetScope, displayedRank: null }),
        { auto: true },
      )
    }
    setLogoOffsetX((isLand ? landscapeDefaults?.logoOffsetX : undefined) ?? defaultLogoOffsetX ?? 0)
    setLogoOffsetY((isLand ? landscapeDefaults?.logoOffsetY : undefined) ?? defaultLogoOffsetY ?? 0)
    setBackdropScale(100)
    setBackdropOffsetX(0)
    setBackdropOffsetY(0)
    setCustomBadge(null)
    // Badge età per-titolo: default effettivi di forma (mai il live del
    // titolo precedente — stesso isolamento degli altri visuali; i setter
    // validano fail-closed come il server).
    setAgeBadge(isLandReset ? (land?.ageBadge ?? defaultAgeBadge) : defaultAgeBadge)
    setAgeCountry(isLandReset ? (land?.ageCountry ?? defaultAgeCountry) : defaultAgeCountry)
    setAgeBadgeStyle(isLandReset ? (land?.ageBadgeStyle ?? defaultAgeBadgeStyle) : defaultAgeBadgeStyle)
    setAwardBadgeStyle(isLandReset ? (land?.awardBadgeStyle ?? defaultAwardBadgeStyle) : defaultAwardBadgeStyle)
    // Cornice stagionale per-titolo: il save "solo copertina" azzera la
    // scelta (Automatico = segue la lista) come gli altri visuali custom —
    // il mapping congelato contiene solo cover/logo/metadati.
    setSeasonalTheme(null)
    resetLandscapeBlur({
      gradientHeight: landscapeDefaults?.gradientHeight ?? defaultGradientHeight,
      blurEnabled: landscapeDefaults?.blurEnabled ?? defaultBlurEnabled,
      blurIntensity: landscapeDefaults?.blurIntensity ?? defaultBlurIntensity,
      blurFade: landscapeDefaults?.blurFade ?? defaultBlurFade ?? 70,
      blurDarkness: landscapeDefaults?.blurDarkness ?? defaultBlurDarkness,
      tintStrength: landscapeDefaults?.tintStrength ?? defaultTintStrength,
      topShade: landscapeDefaults?.topShade ?? defaultTopShade,
      topShadeHeight: landscapeDefaults?.topShadeHeight ?? defaultTopShadeHeight,
    })
  }, [update, posterShape, landscapeDefaults, defaultGlobalBadges, defaultRankingBadges, defaultBadgeGenre, defaultBadgeYear, defaultBadgeGenreShort, defaultBadgeRating, defaultBadgeQuality, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultAwardBadgeStyle, defaultCustomRatings, defaultRatingSources, defaultSeparateRatings, defaultSeparateRatingsStyle, defaultPosterLayout, defaultPosterFreshScope, defaultBadgeStyle, defaultRankingBadgeStyle, defaultExtraBadgeStyle, defaultBadgeFont, defaultQualityBadgeStyle, defaultQualityGroupLayout, defaultVideoFormats, defaultNetworkLogo, defaultNetworkLogoPosition, defaultLogoAnchor, defaultTopBadgeAnchor, defaultExtraBadgeAnchor, defaultBottomAnchor, defaultNetworkLogoFollowTitle, defaultRibbonEnabled, defaultGradientHeight, defaultBlurEnabled, defaultBlurIntensity, defaultBlurFade, defaultBlurDarkness, defaultTintStrength, defaultTopShade, defaultTopShadeHeight, defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, defaultGenreBadgeScale, defaultGenreBadgeOffsetX, defaultGenreBadgeOffsetY, defaultQualityBadgeScale, defaultQualityBadgeOffsetX, defaultQualityBadgeOffsetY, defaultSeparateBadgeScale, defaultSeparateBadgeOffsetX, defaultSeparateBadgeOffsetY, defaultNetworkLogoScale, defaultNetworkLogoOffsetX, defaultNetworkLogoOffsetY, defaultLogoScale, defaultLogoOffsetX, defaultLogoOffsetY, setAgeBadge, setAgeCountry, setAgeBadgeStyle, setAwardBadgeStyle, setSeasonalTheme]) // eslint-disable-line react-hooks/exhaustive-deps -- setter refs are stable

  const editorCtx = useMemo<PosterEditorCtx>(
    () => ({
      applyVisualPreset,
      applyPerTitleVisualPreset,
      resetPerTitleVisuals,
      // Badges
      globalBadges,
      setGlobalBadges,
      rankingBadges,
      setRankingBadges,
      badgeGenre,
      setBadgeGenre,
      badgeYear,
      setBadgeYear,
      badgeGenreShort,
      setBadgeGenreShort,
      badgeRating,
      setBadgeRating,
      badgeQuality,
      setBadgeQuality,
      ageBadge,
      setAgeBadge,
      ageCountry,
      setAgeCountry,
      ageBadgeStyle,
      setAgeBadgeStyle,
      awardBadgeStyle,
      setAwardBadgeStyle,
      customRatings,
      setCustomRatings,
      ratingSources,
      setRatingSources,
      separateRatings,
      setSeparateRatings,
      separateRatingsStyle,
      setSeparateRatingsStyle,
      posterLayout,
      setPosterLayout,
      posterFreshScope,
      setPosterFreshScope,
      seasonalTheme,
      setSeasonalTheme,
      badgeStyle,
      setBadgeStyle,
      rankingBadgeStyle,
      setRankingBadgeStyle,
      extraBadgeStyle,
      setExtraBadgeStyle,
      badgeFont,
      setBadgeFont,
      qualityBadgeStyle,
      setQualityBadgeStyle,
      qualityGroupLayout,
      setQualityGroupLayout,
      videoFormats,
      setVideoFormats,
      customBadge,
      setCustomBadge,
      networkLogo,
      setNetworkLogo,
      networkLogoPosition,
      logoAnchor,
      qualityAnchor,
      networkFrame,
      qualityFrame,
      separateFrame,
      defaultNetworkFrame,
      defaultQualityFrame,
      defaultSeparateFrame,
      defaultNetworkFrameLandscape,
      defaultQualityFrameLandscape,
      defaultSeparateFrameLandscape,
      defaultNetworkFrameFresh,
      defaultQualityFrameFresh,
      defaultNetworkFrameCard,
      defaultQualityFrameCard,
      separateAnchor,
      topBadgeAnchor,
      extraBadgeAnchor,
      bottomAnchor,
      setNetworkLogoPosition,
      setLogoAnchor,
      setQualityAnchor,
      setFrame,
      setDefaultFrame,
      setSeparateAnchor,
      setTopBadgeAnchor,
      setExtraBadgeAnchor,
      setBottomAnchor,
      networkLogoFollowTitle,
      setNetworkLogoFollowTitle,
      preRelease,
      setPreRelease,
      ribbonSide,
      setRibbonSide,
      ribbonEnabled,
      setRibbonEnabled,
      posterShape,
      setPosterShape,
      editTargetShape,
      setEditTargetShape,
      thumbnailBadgeStyle,
      setThumbnailBadgeStyle,
      thumbnailBadgeAnchor,
      setThumbnailBadgeAnchor,
      thumbnailBadgeOffsetX,
      setThumbnailBadgeOffsetX,
      thumbnailBadgeOffsetY,
      setThumbnailBadgeOffsetY,
      thumbnailBadgeScale,
      setThumbnailBadgeScale,
      thumbnailBlurEnabled,
      setThumbnailBlurEnabled,
      thumbnailVoteSource,
      setThumbnailVoteSource,
      logoAlign,
      setLogoAlign,
      episodeMetadataSource,
      setEpisodeMetadataSource,
      region,
      setRegion,

      // Defaults
      defaultBadgeStyle,
      setDefaultBadgeStyle,
      defaultRankingBadgeStyle,
      setDefaultRankingBadgeStyle,
      defaultExtraBadgeStyle,
      setDefaultExtraBadgeStyle,
      defaultBadgeFont,
      setDefaultBadgeFont,
      defaultQualityBadgeStyle,
      setDefaultQualityBadgeStyle,
      defaultQualityGroupLayout,
      setDefaultQualityGroupLayout,
      defaultVideoFormats,
      setDefaultVideoFormats,
      defaultEpisodeMetadataSource,
      setDefaultEpisodeMetadataSource,
      defaultEpisodeThumbnails,
      setDefaultEpisodeThumbnails,
      defaultThumbnailBadgeStyle,
      defaultThumbnailAnchor,
      defaultThumbnailOffsetX,
      defaultThumbnailOffsetY,
      defaultThumbnailBadgeScale,
      defaultThumbnailBlur,
      defaultThumbnailVoteSource,
      defaultThumbnailRotation,
      setDefaultThumbnailRotation,
      defaultThumbnailFillerBadge,
      setDefaultThumbnailFillerBadge,
      defaultThumbnailFillerStyle,
      setDefaultThumbnailFillerStyle,
      defaultBlurEnabled,
      setDefaultBlurEnabled,
      defaultBlurIntensity,
      setDefaultBlurIntensity,
      defaultTintStrength,
      setDefaultTintStrength,
      defaultBlurFade,
      setDefaultBlurFade,
      defaultBlurDarkness,
      setDefaultBlurDarkness,
      defaultGradientHeight,
      setDefaultGradientHeight,
      defaultLogoScale,
      setDefaultLogoScale,
      defaultLogoOffsetX,
      setDefaultLogoOffsetX,
      defaultLogoOffsetY,
      setDefaultLogoOffsetY,
      defaultTopBadgeScale,
      setDefaultTopBadgeScale,
      defaultTopBadgeOffsetX,
      setDefaultTopBadgeOffsetX,
      defaultTopBadgeOffsetY,
      setDefaultTopBadgeOffsetY,
      defaultExtraBadgeScale,
      setDefaultExtraBadgeScale,
      defaultExtraBadgeOffsetX,
      setDefaultExtraBadgeOffsetX,
      defaultExtraBadgeOffsetY,
      setDefaultExtraBadgeOffsetY,
      defaultGenreBadgeScale,
      setDefaultGenreBadgeScale,
      defaultGenreBadgeOffsetX,
      setDefaultGenreBadgeOffsetX,
      defaultGenreBadgeOffsetY,
      setDefaultGenreBadgeOffsetY,
      defaultQualityBadgeScale,
      setDefaultQualityBadgeScale,
      defaultSeparateBadgeScale,
      setDefaultSeparateBadgeScale,
      defaultSeparateBadgeOffsetX,
      setDefaultSeparateBadgeOffsetX,
      defaultSeparateBadgeOffsetY,
      setDefaultSeparateBadgeOffsetY,
      defaultBadgeItemTransforms,
      setDefaultBadgeItemTransforms,
      defaultQualityBadgeOffsetX,
      setDefaultQualityBadgeOffsetX,
      defaultQualityBadgeOffsetY,
      setDefaultQualityBadgeOffsetY,
      defaultNetworkLogoScale,
      setDefaultNetworkLogoScale,
      defaultNetworkLogoOffsetX,
      setDefaultNetworkLogoOffsetX,
      defaultNetworkLogoOffsetY,
      setDefaultNetworkLogoOffsetY,
      defaultGlobalBadges,
      setDefaultGlobalBadges,
      defaultRankingBadges,
      setDefaultRankingBadges,
      defaultBadgeGenre,
      setDefaultBadgeGenre,
      defaultBadgeYear,
      setDefaultBadgeYear,
      defaultBadgeGenreShort,
      setDefaultBadgeGenreShort,
      defaultBadgeRating,
      setDefaultBadgeRating,
      defaultBadgeQuality,
      setDefaultBadgeQuality,
      defaultAgeBadge,
      setDefaultAgeBadge,
      defaultAgeCountry,
      setDefaultAgeCountry,
      defaultAgeBadgeStyle,
      setDefaultAgeBadgeStyle,
      defaultAwardBadgeStyle,
      setDefaultAwardBadgeStyle,
      defaultCustomRatings,
      setDefaultCustomRatings,
      defaultCustomRatingEndpoint,
      setDefaultCustomRatingEndpoint,
      defaultCustomRatingApiKeyHeader,
      setDefaultCustomRatingApiKeyHeader,
      defaultRatingSources,
      setDefaultRatingSources,
      defaultSeparateRatings,
      setDefaultSeparateRatings,
      defaultSeparateRatingsStyle,
      setDefaultSeparateRatingsStyle,
      defaultPosterLayout,
      setDefaultPosterLayout,
      defaultPosterFreshScope,
      setDefaultPosterFreshScope,
      defaultSashOrder,
      setDefaultSashOrder,
      defaultDisabledContentTags,
      setDefaultDisabledContentTags,
      defaultDisabledNetworks,
      setDefaultDisabledNetworks,
      defaultWatchProviders,
      setDefaultWatchProviders,
      defaultWatchRegion,
      setDefaultWatchRegion,
      defaultWatchProvidersLandscape,
      setDefaultWatchProvidersLandscape,
      defaultWatchProvidersMax,
      setDefaultWatchProvidersMax,
      defaultRankTrend,
      setDefaultRankTrend,
      defaultRankTrendLandscape,
      setDefaultRankTrendLandscape,
      defaultTypeIcon,
      setDefaultTypeIcon,
      defaultTypeIconLandscape,
      setDefaultTypeIconLandscape,
      defaultAutoRotateClean,
      setDefaultAutoRotateClean,
      defaultRotationIncludeNonClean,
      setDefaultRotationIncludeNonClean,
      defaultRotationIncludeOriginal,
      setDefaultRotationIncludeOriginal,
      defaultDisableCleanPosters,
      setDefaultDisableCleanPosters,
      defaultPortraitBackdropFallback,
      setDefaultPortraitBackdropFallback,
      defaultAutoWordmark,
      setDefaultAutoWordmark,
      defaultUppercaseBottom,
      setDefaultUppercaseBottom,
      defaultUppercaseTop,
      setDefaultUppercaseTop,
      defaultSepColor,
      setDefaultSepColor,
      defaultAutoRotateBackdrop,
      setDefaultAutoRotateBackdrop,
      defaultPortraitFitEnabled,
      setDefaultPortraitFitEnabled,
      defaultLandscapeFitEnabled,
      setDefaultLandscapeFitEnabled,
      defaultNetworkLogo,
      setDefaultNetworkLogo,
      defaultNetworkLogoPosition,
      defaultLogoAnchor,
      defaultQualityAnchor,
      defaultSeparateAnchor,
      defaultTopBadgeAnchor,
      defaultExtraBadgeAnchor,
      defaultBottomAnchor,
      setDefaultNetworkLogoPosition,
      setDefaultLogoAnchor,
      setDefaultQualityAnchor,
      setDefaultSeparateAnchor,
      setDefaultTopBadgeAnchor,
      setDefaultExtraBadgeAnchor,
      setDefaultBottomAnchor,
      defaultNetworkLogoFollowTitle,
      setDefaultNetworkLogoFollowTitle,
      defaultPreRelease,
      setDefaultPreRelease,
      defaultRibbonSide,
      setDefaultRibbonSide,
      defaultRibbonEnabled,
      setDefaultRibbonEnabled,
      defaultPosterShape,
      setDefaultPosterShape,
      landscape: landscapeDefaults,
      setLandscape,
      resetLandscape,
      defaultLogoAlign,
      setDefaultLogoAlign,
      defaultRegion,
      setDefaultRegion,
      defaultDateFormat,
      setDefaultDateFormat,
      defaultImageQualityPortrait,
      setDefaultImageQualityPortrait,
      defaultImageQualityLandscape,
      setDefaultImageQualityLandscape,
      defaultImageQualityThumbnail,
      setDefaultImageQualityThumbnail,
      defaultGenreTopWhenFree,
      defaultBadgeOverflow,
      setDefaultGenreTopWhenFree,
      setDefaultBadgeOverflow,
      loadDefaultsToState,
      defaultSyncStatus,
      retryDefaultSync,
      saveStagedDefaults,

      // Blur
      blurEnabled,
      setBlurEnabled,
      landscapeBlur,
      setLandscapeBlur,
      resetLandscapeBlur,
      landscapeBlurDirty,
      blurIntensity,
      setBlurIntensity,
      tintStrength,
      setTintStrength,
      topShade,
      setTopShade,
      topShadeHeight,
      setTopShadeHeight,
      defaultTopShade,
      setDefaultTopShade,
      defaultTopShadeHeight,
      setDefaultTopShadeHeight,
      blurFade,
      setBlurFade,
      blurDarkness,
      setBlurDarkness,

      // Gradient
      gradientHeight,
      setGradientHeight,

      // Badge superiore
      topBadgeScale,
      setTopBadgeScale,
      topBadgeOffsetX,
      setTopBadgeOffsetX,
      topBadgeOffsetY,
      setTopBadgeOffsetY,
      extraBadgeScale,
      setExtraBadgeScale,
      extraBadgeOffsetX,
      setExtraBadgeOffsetX,
      extraBadgeOffsetY,
      setExtraBadgeOffsetY,

      // Badge genere
      genreBadgeScale,
      setGenreBadgeScale,
      genreBadgeOffsetX,
      setGenreBadgeOffsetX,
      genreBadgeOffsetY,
      setGenreBadgeOffsetY,

      // Badge qualità
      qualityBadgeScale,
      setQualityBadgeScale,
      qualityBadgeOffsetX,
      setQualityBadgeOffsetX,
      qualityBadgeOffsetY,
      setQualityBadgeOffsetY,

      // Colonna rating separati
      separateBadgeScale,
      setSeparateBadgeScale,
      separateBadgeOffsetX,
      setSeparateBadgeOffsetX,
      separateBadgeOffsetY,
      setSeparateBadgeOffsetY,
      badgeItemTransforms,
      setBadgeItemTransforms,

      // Logo network
      networkLogoScale,
      setNetworkLogoScale,
      networkLogoOffsetX,
      setNetworkLogoOffsetX,
      networkLogoOffsetY,
      setNetworkLogoOffsetY,

      // Logo
      logoScale,
      setLogoScale,
      logoScaleExplicit,
      logoOffsetX,
      setLogoOffsetX,
      logoOffsetY,
      setLogoOffsetY,
      logoDisabled,
      setLogoDisabled,
      logoAutoSelected,
      setLogoAutoSelected,
      logoText,
      setLogoText,
      logoFont,
      setLogoFont,

      // Backdrop
      backdrops,
      setBackdrops,
      selectedBackdrop,
      setSelectedBackdrop,
      backdropScale,
      setBackdropScale,
      backdropOffsetX,
      setBackdropOffsetX,
      backdropOffsetY,
      setBackdropOffsetY,

      // Rotation
      rotationPosters,
      setRotationPosters,
      rotationIncludeNonClean,
      setRotationIncludeNonClean,
      rotationIncludeOriginal,
      setRotationIncludeOriginal,
      autoRotateClean,
      setAutoRotateClean,
      autoRotateCleanExplicit,
      setAutoRotateCleanOverride,
      resetAutoRotateCleanOverride,
      setAutoRotateCleanState,
      excludedPosters,
      setExcludedPosters,
      rotationBackdrops,
      setRotationBackdrops,
      autoRotateBackdrop,
      setAutoRotateBackdrop,
      excludedBackdrops,
      setExcludedBackdrops,

      // Episode Group
      episodeGroupId,
      setEpisodeGroupId,

      // Per-episode still overrides (persisted on the title mapping)
      episodeThumbnailStills,
      setEpisodeThumbnailStills,

      // Per-title daily still rotation override (null = inherit the space default)
      thumbnailRotationOverride,
      setThumbnailRotationOverride,

      // Shared per-title other-shape draft stash (save boundary)
      stashShapeDraft,
      readShapeDraft,
      resetShapeDraftsForTitle,
    }),
    [
      // Badges
      globalBadges, setGlobalBadges,
      rankingBadges, setRankingBadges,
      badgeGenre, setBadgeGenre,
      badgeYear, setBadgeYear,
      badgeGenreShort, setBadgeGenreShort,
      badgeRating, setBadgeRating,
      badgeQuality, setBadgeQuality,
      ageBadge, setAgeBadge,
      ageCountry, setAgeCountry,
      ageBadgeStyle, setAgeBadgeStyle,
      awardBadgeStyle, setAwardBadgeStyle,
      customRatings, setCustomRatings,
      ratingSources, setRatingSources,
      separateRatings, setSeparateRatings,
      separateRatingsStyle, setSeparateRatingsStyle,
      posterLayout, setPosterLayout,
      posterFreshScope, setPosterFreshScope,
      seasonalTheme, setSeasonalTheme,
      badgeStyle, setBadgeStyle,
      rankingBadgeStyle, setRankingBadgeStyle,
      extraBadgeStyle, setExtraBadgeStyle,
      badgeFont, setBadgeFont,
      qualityBadgeStyle, setQualityBadgeStyle,
      qualityGroupLayout, setQualityGroupLayout,
      videoFormats, setVideoFormats,
      customBadge, setCustomBadge,
      networkLogo, setNetworkLogo,
      networkLogoPosition, setNetworkLogoPosition,
      logoAnchor,
      setLogoAnchor,
      qualityAnchor,
      networkFrame,
      qualityFrame,
      separateFrame,
      defaultNetworkFrame,
      defaultQualityFrame,
      defaultSeparateFrame,
      defaultNetworkFrameLandscape,
      defaultQualityFrameLandscape,
      defaultSeparateFrameLandscape,
      defaultNetworkFrameFresh,
      defaultQualityFrameFresh,
      defaultNetworkFrameCard,
      defaultQualityFrameCard,
      separateAnchor,
      topBadgeAnchor,
      extraBadgeAnchor,
      setQualityAnchor,
      setFrame,
      setDefaultFrame,
      setSeparateAnchor,
      setTopBadgeAnchor,
      setExtraBadgeAnchor,
      bottomAnchor,
      setBottomAnchor,
      networkLogoFollowTitle, setNetworkLogoFollowTitle,
      preRelease, setPreRelease,
      ribbonSide, setRibbonSide,
      ribbonEnabled, setRibbonEnabled,
      posterShape, setPosterShape,
      editTargetShape, setEditTargetShape,
      thumbnailBadgeStyle, setThumbnailBadgeStyle,
      thumbnailBadgeAnchor, setThumbnailBadgeAnchor,
      thumbnailBadgeOffsetX, setThumbnailBadgeOffsetX,
      thumbnailBadgeOffsetY, setThumbnailBadgeOffsetY,
      thumbnailBadgeScale, setThumbnailBadgeScale,
      thumbnailBlurEnabled, setThumbnailBlurEnabled,
      thumbnailVoteSource, setThumbnailVoteSource,
      logoAlign, setLogoAlign,
      episodeMetadataSource, setEpisodeMetadataSource,
      region, setRegion,
      defaultRegion, setDefaultRegion,
      defaultDateFormat, setDefaultDateFormat,
      defaultImageQualityPortrait, setDefaultImageQualityPortrait,
      defaultImageQualityLandscape, setDefaultImageQualityLandscape,
      defaultImageQualityThumbnail, setDefaultImageQualityThumbnail,
      defaultGenreTopWhenFree, setDefaultGenreTopWhenFree,
      defaultBadgeOverflow, setDefaultBadgeOverflow,

      // Defaults
      defaultBadgeStyle, setDefaultBadgeStyle,
      defaultRankingBadgeStyle, setDefaultRankingBadgeStyle,
      defaultExtraBadgeStyle, setDefaultExtraBadgeStyle,
      defaultBadgeFont, setDefaultBadgeFont,
      defaultQualityBadgeStyle, setDefaultQualityBadgeStyle,
      defaultQualityGroupLayout, setDefaultQualityGroupLayout,
      defaultVideoFormats, setDefaultVideoFormats,
      defaultEpisodeMetadataSource, setDefaultEpisodeMetadataSource,
      defaultEpisodeThumbnails, setDefaultEpisodeThumbnails,
      defaultThumbnailBadgeStyle, defaultThumbnailAnchor,
      defaultThumbnailOffsetX, defaultThumbnailOffsetY,
      defaultThumbnailBadgeScale,
      defaultThumbnailBlur, defaultThumbnailVoteSource, defaultThumbnailRotation, setDefaultThumbnailRotation,
      defaultThumbnailFillerBadge, setDefaultThumbnailFillerBadge,
      defaultThumbnailFillerStyle, setDefaultThumbnailFillerStyle,
      defaultBlurEnabled, setDefaultBlurEnabled,
      defaultBlurIntensity, setDefaultBlurIntensity,
      defaultTintStrength, setDefaultTintStrength,
      defaultBlurFade, setDefaultBlurFade,
      defaultBlurDarkness, setDefaultBlurDarkness,
      defaultGradientHeight, setDefaultGradientHeight,
      defaultLogoScale, setDefaultLogoScale,
      defaultLogoOffsetX, setDefaultLogoOffsetX,
      defaultLogoOffsetY, setDefaultLogoOffsetY,
      defaultTopBadgeScale, setDefaultTopBadgeScale,
      defaultTopBadgeOffsetX, setDefaultTopBadgeOffsetX,
      defaultTopBadgeOffsetY, setDefaultTopBadgeOffsetY,
      defaultExtraBadgeScale, setDefaultExtraBadgeScale,
      defaultExtraBadgeOffsetX, setDefaultExtraBadgeOffsetX,
      defaultExtraBadgeOffsetY, setDefaultExtraBadgeOffsetY,
      defaultGenreBadgeScale,
      setDefaultGenreBadgeScale,
      defaultGenreBadgeOffsetX,
      setDefaultGenreBadgeOffsetX,
      defaultGenreBadgeOffsetY,
      setDefaultGenreBadgeOffsetY,
      defaultQualityBadgeScale,
      setDefaultQualityBadgeScale,
      defaultSeparateBadgeScale,
      setDefaultSeparateBadgeScale,
      defaultSeparateBadgeOffsetX,
      setDefaultSeparateBadgeOffsetX,
      defaultSeparateBadgeOffsetY,
      setDefaultSeparateBadgeOffsetY,
      defaultBadgeItemTransforms,
      setDefaultBadgeItemTransforms,
      defaultQualityBadgeOffsetX,
      setDefaultQualityBadgeOffsetX,
      defaultQualityBadgeOffsetY,
      setDefaultQualityBadgeOffsetY,
      defaultNetworkLogoScale,
      setDefaultNetworkLogoScale,
      defaultNetworkLogoOffsetX,
      setDefaultNetworkLogoOffsetX,
      defaultNetworkLogoOffsetY,
      setDefaultNetworkLogoOffsetY,
      defaultGlobalBadges, setDefaultGlobalBadges,
      defaultRankingBadges, setDefaultRankingBadges,
      defaultBadgeGenre, setDefaultBadgeGenre,
      defaultBadgeYear, setDefaultBadgeYear,
      defaultBadgeGenreShort, setDefaultBadgeGenreShort,
      defaultBadgeRating, setDefaultBadgeRating,
      defaultBadgeQuality, setDefaultBadgeQuality,
      defaultAgeBadge, setDefaultAgeBadge,
      defaultAgeCountry, setDefaultAgeCountry,
      defaultAgeBadgeStyle, setDefaultAgeBadgeStyle,
      defaultAwardBadgeStyle, setDefaultAwardBadgeStyle,
      defaultCustomRatings, setDefaultCustomRatings,
      defaultCustomRatingEndpoint, setDefaultCustomRatingEndpoint,
      defaultCustomRatingApiKeyHeader, setDefaultCustomRatingApiKeyHeader,
      defaultRatingSources, setDefaultRatingSources,
      defaultSeparateRatings, setDefaultSeparateRatings,
      defaultSeparateRatingsStyle, setDefaultSeparateRatingsStyle,
      defaultPosterLayout, setDefaultPosterLayout,
      defaultPosterFreshScope, setDefaultPosterFreshScope,
      defaultSashOrder, setDefaultSashOrder,
      defaultDisabledContentTags, setDefaultDisabledContentTags,
      defaultDisabledNetworks, setDefaultDisabledNetworks,
      defaultWatchProviders, setDefaultWatchProviders, defaultWatchRegion, setDefaultWatchRegion, defaultWatchProvidersLandscape, setDefaultWatchProvidersLandscape, defaultWatchProvidersMax, setDefaultWatchProvidersMax, defaultTypeIcon, defaultRankTrend, setDefaultRankTrend, defaultRankTrendLandscape, setDefaultRankTrendLandscape, setDefaultTypeIcon, defaultTypeIconLandscape, setDefaultTypeIconLandscape,
      defaultAutoRotateClean, setDefaultAutoRotateClean,
      defaultRotationIncludeNonClean, setDefaultRotationIncludeNonClean,
      defaultRotationIncludeOriginal, setDefaultRotationIncludeOriginal,
      defaultDisableCleanPosters, setDefaultDisableCleanPosters,
      defaultPortraitBackdropFallback, setDefaultPortraitBackdropFallback,
      defaultAutoWordmark, setDefaultAutoWordmark,
      defaultUppercaseBottom, setDefaultUppercaseBottom,
      defaultUppercaseTop, setDefaultUppercaseTop,
      defaultSepColor, setDefaultSepColor,
      defaultAutoRotateBackdrop, setDefaultAutoRotateBackdrop,
      defaultPortraitFitEnabled, setDefaultPortraitFitEnabled,
      defaultLandscapeFitEnabled, setDefaultLandscapeFitEnabled,
      defaultNetworkLogo, setDefaultNetworkLogo,
      defaultNetworkLogoPosition, setDefaultNetworkLogoPosition,
      defaultLogoAnchor,
      setDefaultLogoAnchor,
      defaultQualityAnchor,
      defaultSeparateAnchor,
      defaultTopBadgeAnchor,
      defaultExtraBadgeAnchor,
      setDefaultQualityAnchor,
      setDefaultSeparateAnchor,
      setDefaultTopBadgeAnchor,
      setDefaultExtraBadgeAnchor,
      defaultBottomAnchor,
      setDefaultBottomAnchor,
      defaultNetworkLogoFollowTitle, setDefaultNetworkLogoFollowTitle,
      defaultPreRelease, setDefaultPreRelease,
      defaultRibbonSide, setDefaultRibbonSide,
      defaultRibbonEnabled, setDefaultRibbonEnabled,
      defaultPosterShape, setDefaultPosterShape,
      landscapeDefaults, setLandscape, resetLandscape,
      defaultLogoAlign, setDefaultLogoAlign,
      loadDefaultsToState, applyVisualPreset, applyPerTitleVisualPreset, resetPerTitleVisuals,
      defaultSyncStatus, retryDefaultSync, saveStagedDefaults,

      // Blur
      blurEnabled, setBlurEnabled,
      landscapeBlur, setLandscapeBlur, resetLandscapeBlur, landscapeBlurDirty,
      blurIntensity, setBlurIntensity,
      tintStrength, setTintStrength,
      topShade, setTopShade,
      topShadeHeight, setTopShadeHeight,
      defaultTopShade, setDefaultTopShade,
      defaultTopShadeHeight, setDefaultTopShadeHeight,
      blurFade, setBlurFade,
      blurDarkness, setBlurDarkness,

      // Gradient
      gradientHeight, setGradientHeight,

      // Badge superiore
      topBadgeScale, setTopBadgeScale,
      topBadgeOffsetX, setTopBadgeOffsetX,
      topBadgeOffsetY, setTopBadgeOffsetY,
      extraBadgeScale, setExtraBadgeScale,
      extraBadgeOffsetX, setExtraBadgeOffsetX,
      extraBadgeOffsetY, setExtraBadgeOffsetY,

      // Badge genere
      genreBadgeScale, setGenreBadgeScale,
      genreBadgeOffsetX, setGenreBadgeOffsetX,
      genreBadgeOffsetY, setGenreBadgeOffsetY,

      // Badge qualità
      qualityBadgeScale, setQualityBadgeScale,
      qualityBadgeOffsetX, setQualityBadgeOffsetX,
      qualityBadgeOffsetY, setQualityBadgeOffsetY,

      // Colonna rating separati
      separateBadgeScale, setSeparateBadgeScale,
      separateBadgeOffsetX, setSeparateBadgeOffsetX,
      separateBadgeOffsetY, setSeparateBadgeOffsetY, badgeItemTransforms, setBadgeItemTransforms,

      // Logo network
      networkLogoScale, setNetworkLogoScale,
      networkLogoOffsetX, setNetworkLogoOffsetX,
      networkLogoOffsetY, setNetworkLogoOffsetY,

      // Logo
      logoScale, setLogoScale, logoScaleExplicit,
      logoOffsetX, setLogoOffsetX,
      logoOffsetY, setLogoOffsetY,
      logoDisabled, setLogoDisabled,
      logoAutoSelected, setLogoAutoSelected,
      logoText, setLogoText, logoFont, setLogoFont,

      // Backdrop
      backdrops, setBackdrops,
      selectedBackdrop, setSelectedBackdrop,
      backdropScale, setBackdropScale,
      backdropOffsetX, setBackdropOffsetX,
      backdropOffsetY, setBackdropOffsetY,

      // Rotation
      rotationPosters, setRotationPosters,
      rotationIncludeNonClean, setRotationIncludeNonClean,
      rotationIncludeOriginal, setRotationIncludeOriginal,
      autoRotateClean, setAutoRotateClean,
      autoRotateCleanExplicit, setAutoRotateCleanOverride, resetAutoRotateCleanOverride, setAutoRotateCleanState,
      excludedPosters, setExcludedPosters,
      rotationBackdrops, setRotationBackdrops,
      autoRotateBackdrop, setAutoRotateBackdrop,
      excludedBackdrops, setExcludedBackdrops,

      // Episode Group
      episodeGroupId, setEpisodeGroupId,
      episodeThumbnailStills, setEpisodeThumbnailStills,
      thumbnailRotationOverride, setThumbnailRotationOverride,

      // Shared per-title other-shape draft stash (stable callbacks)
      stashShapeDraft, readShapeDraft, resetShapeDraftsForTitle,
    ],
  )

  return (
    <EditorRegionActionsCtx.Provider value={regionActionsValue}>
      <Ctx.Provider value={editorCtx}>{children}</Ctx.Provider>
    </EditorRegionActionsCtx.Provider>
  )
}

/**
 * Value-only PosterEditor override (settings draft foundation): merges a
 * partial value over the outer provider WITHOUT creating a nested real
 * provider (no useDefaults, no state, no persistence). Used to preview
 * staged settings drafts through the existing settings UI.
 */
export function PosterEditorValueOverride({
  value,
  children,
}: {
  value: Partial<PosterEditorCtx>
  children: React.ReactNode
}) {
  const outer = useContext(Ctx)
  if (!outer) throw new Error("usePosterEditor must be inside PosterEditorProvider")
  const merged = useMemo(() => ({ ...outer, ...value }), [outer, value])
  return <Ctx.Provider value={merged}>{children}</Ctx.Provider>
}
