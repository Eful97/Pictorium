"use client"

import { useCallback } from "react"
import { useDefaultsSetter } from "@/lib/useDefaults"
import type { SeparateRatingsStyle } from "@/lib/badge-styles"
import type { AgeBadgeStyle, AwardBadgeMode, SeparateBottomColor } from "@/lib/badge-styles"
import { getSeparateBadgeDefaultScale } from "@/lib/badge-styles"
import { materializeExtraTuning } from "@/lib/extra-materialize"
import { canonicalizeBadgeItemTransforms } from "@/lib/badge-item-transforms"
import { canonicalFallbackGeometry } from "@/lib/fallback-geometry"
import type { ImageQuality, ThumbnailQuality } from "@/lib/image-quality"
import type { EditorDefaults } from "./editor-defaults"

/**
 * Setters for the persisted space defaults (`default*` keys, Settings).
 * They never write the live values of the title being edited.
 */
export function useEditorDefaultsSetters(defaults: EditorDefaults) {
  const {
    defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultExtraBadgeScale,
    defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, defaultSeparateBadgeScale,
    defaultBadgeItemTransforms, defaultFallbackGeometry, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle,
    defaultAwardBadgeStyle, defaultSeparateRatingsStyle, update,
  } = defaults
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
  const setDefaultFallbackGeometry = useCallback(
    (v: string | null | ((prev: string | null) => string | null)) => {
      const next = typeof v === "function" ? v(defaultFallbackGeometry) : v
      // Canonical at the write boundary: one stored form per configuration.
      update({ defaultFallbackGeometry: canonicalFallbackGeometry(next) })
    }, [defaultFallbackGeometry, update])
  const setDefaultNetworkLogoScale = useDefaultsSetter(update, "defaultNetworkLogoScale")
  const setDefaultNetworkLogoOffsetX = useDefaultsSetter(update, "defaultNetworkLogoOffsetX")
  const setDefaultNetworkLogoOffsetY = useDefaultsSetter(update, "defaultNetworkLogoOffsetY")
  const setDefaultGlobalBadges = useDefaultsSetter(update, "defaultGlobalBadges")
  const setDefaultRankingBadges = useDefaultsSetter(update, "defaultRankingBadges")
  const setDefaultBadgeGenre = useDefaultsSetter(update, "defaultBadgeGenre")
  const setDefaultBadgeYear = useDefaultsSetter(update, "defaultBadgeYear")
  const setDefaultBadgeGenreShort = useDefaultsSetter(update, "defaultBadgeGenreShort")
  const setDefaultBadgeSkipAnimationGenre = useDefaultsSetter(update, "defaultBadgeSkipAnimationGenre")
  const setDefaultBadgeSecondGenre = useDefaultsSetter(update, "defaultBadgeSecondGenre")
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
  const setDefaultPosterLayoutOthers = useDefaultsSetter(update, "defaultPosterLayoutOthers")
  const setDefaultSashOrder = useDefaultsSetter(update, "defaultSashOrder")
  const setDefaultDisabledContentTags = useDefaultsSetter(update, "defaultDisabledContentTags")
  const setDefaultDisabledNetworks = useDefaultsSetter(update, "defaultDisabledNetworks")
  const setDefaultWatchProviders = useDefaultsSetter(update, "defaultWatchProviders")
  const setDefaultWatchRegion = useCallback(
    (v: string | null) => update({ defaultWatchRegion: v }), [update])
  const setDefaultPreRegion2 = useCallback(
    (v: string | null) => update({ defaultPreRegion2: v }), [update])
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
  const setDefaultDisableCleanBackdrops = useDefaultsSetter(update, "defaultDisableCleanBackdrops")
  const setDefaultDisableCleanPosters = useDefaultsSetter(update, "defaultDisableCleanPosters")
  const setDefaultPortraitBackdropFallback = useDefaultsSetter(update, "defaultPortraitBackdropFallback")
  const setDefaultAutoWordmark = useDefaultsSetter(update, "defaultAutoWordmark")
  const setDefaultUppercaseBottom = useDefaultsSetter(update, "defaultUppercaseBottom")
  const setDefaultGenreSeparator = useDefaultsSetter(update, "defaultGenreSeparator")
  const setDefaultGenreStarTone = useDefaultsSetter(update, "defaultGenreStarTone")
  const setDefaultUppercaseTop = useDefaultsSetter(update, "defaultUppercaseTop")
  const setDefaultSeparateNativeScale = useDefaultsSetter(update, "defaultSeparateNativeScale")
  const setDefaultSeparateRatingsMax = useDefaultsSetter(update, "defaultSeparateRatingsMax")
  const setDefaultShowVoteCounts = useDefaultsSetter(update, "defaultShowVoteCounts")
  const setDefaultSepColor = useCallback(
    (v: SeparateBottomColor) => { update({ defaultSepColor: v }) },
    [update])
  const setDefaultPortraitFitEnabled = useDefaultsSetter(update, "defaultPortraitFitEnabled")
  const setDefaultLandscapeFitEnabled = useDefaultsSetter(update, "defaultLandscapeFitEnabled")
  const setDefaultNetworkLogo = useDefaultsSetter(update, "defaultNetworkLogo")
  const setDefaultNetworkLogoPosition = useDefaultsSetter(update, "defaultNetworkLogoPosition")
  const setDefaultNetworkLogoStyle = useDefaultsSetter(update, "defaultNetworkLogoStyle")
  const setDefaultLogoAnchor = useDefaultsSetter(update, "defaultLogoAnchor")
  const setDefaultQualityAnchor = useDefaultsSetter(update, "defaultQualityAnchor")
  const setDefaultSeparateAnchor = useDefaultsSetter(update, "defaultSeparateAnchor")
  const setDefaultTopBadgeAnchor = useDefaultsSetter(update, "defaultTopBadgeAnchor")
  const setDefaultExtraBadgeAnchor = useDefaultsSetter(update, "defaultExtraBadgeAnchor")
  const setDefaultBottomAnchor = useDefaultsSetter(update, "defaultBottomAnchor")
  const setDefaultNetworkLogoFollowTitle = useDefaultsSetter(update, "defaultNetworkLogoFollowTitle")
  const setDefaultPreRelease = useDefaultsSetter(update, "defaultPreRelease")
  const setDefaultPreEffects = useDefaultsSetter(update, "defaultPreEffects")
  const setDefaultRibbonSide = useDefaultsSetter(update, "defaultRibbonSide")
  const setDefaultRibbonEnabled = useDefaultsSetter(update, "defaultRibbonEnabled")
  const setDefaultPosterShape = useDefaultsSetter(update, "defaultPosterShape")
  const setDefaultLogoAlign = useDefaultsSetter(update, "defaultLogoAlign")
  const setDefaultEpisodeMetadataSource = useDefaultsSetter(update, "defaultEpisodeMetadataSource")
  const setDefaultPlotSource = useDefaultsSetter(update, "defaultPlotSource")
  const setDefaultEpisodeThumbnails = useDefaultsSetter(update, "defaultEpisodeThumbnails")
  const setDefaultRegion = useDefaultsSetter(update, "defaultRegion")
  const setDefaultTitleLang = useDefaultsSetter(update, "defaultTitleLang")
  const setDefaultDateFormat = useDefaultsSetter(update, "defaultDateFormat")
  const setDefaultImageQualityPortrait = useCallback(
    (v: ImageQuality) => update({ defaultImageQualityPortrait: v }), [update])
  const setDefaultImageQualityLandscape = useCallback(
    (v: ImageQuality) => update({ defaultImageQualityLandscape: v }), [update])
  const setDefaultImageQualityThumbnail = useCallback(
    (v: ThumbnailQuality) => update({ defaultImageQualityThumbnail: v }), [update])
  const setDefaultGenreTopWhenFree = useCallback(
    (v: boolean) => update({ defaultGenreTopWhenFree: v }), [update])

  const setDefaultBadgeOverflow = useCallback(
    (v: "move" | "hide") => update({ defaultBadgeOverflow: v }), [update])
  return {
    setDefaultBadgeStyle, setDefaultRankingBadgeStyle, setDefaultExtraBadgeStyle, setDefaultBadgeFont,
    setDefaultQualityBadgeStyle, setDefaultQualityGroupLayout, setDefaultVideoFormats, setDefaultBlurEnabled,
    setDefaultBlurIntensity, setDefaultTintStrength, setDefaultBlurFade, setDefaultBlurDarkness,
    setDefaultGradientHeight, setDefaultTopBadgeScale, setDefaultExtraBadgeScale,
    setDefaultExtraBadgeOffsetX, setDefaultExtraBadgeOffsetY, setDefaultLogoScale, setDefaultLogoOffsetX,
    setDefaultLogoOffsetY, setDefaultTopBadgeOffsetX, setDefaultTopBadgeOffsetY, setDefaultGenreBadgeScale,
    setDefaultGenreBadgeOffsetX, setDefaultGenreBadgeOffsetY, setDefaultQualityBadgeScale,
    setDefaultQualityBadgeOffsetX, setDefaultQualityBadgeOffsetY, setDefaultSeparateBadgeScale,
    setDefaultSeparateBadgeOffsetX, setDefaultSeparateBadgeOffsetY, setDefaultBadgeItemTransforms,
    setDefaultFallbackGeometry,
    setDefaultNetworkLogoScale, setDefaultNetworkLogoOffsetX, setDefaultNetworkLogoOffsetY,
    setDefaultGlobalBadges, setDefaultRankingBadges, setDefaultBadgeGenre, setDefaultBadgeYear,
    setDefaultBadgeGenreShort, setDefaultBadgeSkipAnimationGenre, setDefaultBadgeSecondGenre, setDefaultBadgeRating, setDefaultBadgeQuality, setDefaultAgeBadge,
    setDefaultAgeCountry, setDefaultAgeBadgeStyle, setDefaultAwardBadgeStyle, setDefaultCustomRatings,
    setDefaultCustomRatingEndpoint, setDefaultCustomRatingApiKeyHeader, setDefaultRatingSources,
    setDefaultSeparateRatings, setDefaultSeparateRatingsStyle, setDefaultPosterLayout,
    setDefaultPosterFreshScope, setDefaultPosterLayoutOthers, setDefaultSashOrder, setDefaultDisabledContentTags,
    setDefaultDisabledNetworks, setDefaultWatchProviders, setDefaultWatchRegion, setDefaultPreRegion2,
    setDefaultWatchProvidersLandscape, setDefaultWatchProvidersMax, setDefaultRankTrend,
    setDefaultRankTrendLandscape, setDefaultTypeIcon, setDefaultTypeIconLandscape, setDefaultAutoRotateClean,
    setDefaultRotationIncludeNonClean, setDefaultRotationIncludeOriginal, setDefaultAutoRotateBackdrop,
    setDefaultDisableCleanPosters, setDefaultDisableCleanBackdrops, setDefaultPortraitBackdropFallback, setDefaultAutoWordmark,
    setDefaultUppercaseBottom, setDefaultGenreSeparator, setDefaultGenreStarTone, setDefaultUppercaseTop, setDefaultSeparateNativeScale, setDefaultSeparateRatingsMax, setDefaultShowVoteCounts, setDefaultSepColor, setDefaultPortraitFitEnabled,
    setDefaultLandscapeFitEnabled, setDefaultNetworkLogo, setDefaultNetworkLogoPosition, setDefaultNetworkLogoStyle,
    setDefaultLogoAnchor, setDefaultQualityAnchor, setDefaultSeparateAnchor, setDefaultTopBadgeAnchor,
    setDefaultExtraBadgeAnchor, setDefaultBottomAnchor, setDefaultNetworkLogoFollowTitle,
    setDefaultPreRelease, setDefaultPreEffects, setDefaultRibbonSide, setDefaultRibbonEnabled, setDefaultPosterShape,
    setDefaultLogoAlign, setDefaultEpisodeMetadataSource, setDefaultPlotSource, setDefaultEpisodeThumbnails, setDefaultRegion,
    setDefaultTitleLang, setDefaultDateFormat, setDefaultImageQualityPortrait, setDefaultImageQualityLandscape,
    setDefaultImageQualityThumbnail, setDefaultGenreTopWhenFree, setDefaultBadgeOverflow,
  }
}
