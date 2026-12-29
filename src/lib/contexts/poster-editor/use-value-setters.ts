"use client"

import { useCallback } from "react"
import type { PosterShape } from "@/lib/types"
import { useDefaultsSetter, type DefaultsState } from "@/lib/useDefaults"
import { BADGE_FRAME_REGISTRY, defaultFrameKeyFor, type BadgeFrameFamily, type FrameLayout } from "@/lib/badge-frame"
import type { SeparateRatingsStyle } from "@/lib/badge-styles"
import { getSeparateBadgeDefaultScale } from "@/lib/badge-styles"
import { materializeExtraTuning } from "@/lib/extra-materialize"
import { canonicalizeBadgeItemTransforms } from "@/lib/badge-item-transforms"
import type { EditorDefaults } from "./editor-defaults"

/**
 * Setters for the live values of the title being edited (bare defaults
 * keys). They never write the persisted `default*` values.
 */
export function useEditorValueSetters(defaults: EditorDefaults) {
  const {
    posterShape, separateRatingsStyle, topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale,
    extraBadgeOffsetX, extraBadgeOffsetY, separateBadgeScale, badgeItemTransforms, defaultExtraBadgeScale,
    defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, defaultLogoAlign, landscape: landscapeDefaults,
    update,
  } = defaults
  const setGlobalBadges = useDefaultsSetter(update, "globalBadges")
  const setRankingBadges = useDefaultsSetter(update, "rankingBadges")
  const setBadgeGenre = useDefaultsSetter(update, "badgeGenre")
  const setBadgeYear = useDefaultsSetter(update, "badgeYear")
  const setBadgeGenreShort = useDefaultsSetter(update, "badgeGenreShort")
  const setBadgeSkipAnimationGenre = useDefaultsSetter(update, "badgeSkipAnimationGenre")
  const setBadgeSecondGenre = useDefaultsSetter(update, "badgeSecondGenre")
  const setBadgeRating = useDefaultsSetter(update, "badgeRating")
  const setBadgeQuality = useDefaultsSetter(update, "badgeQuality")
  const setCustomRatings = useDefaultsSetter(update, "customRatings")
  const setRatingSources = useDefaultsSetter(update, "ratingSources")
  const setTitleRatingsMax = useDefaultsSetter(update, "titleRatingsMax")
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
  const setPosterLayoutOthers = useDefaultsSetter(update, "posterLayoutOthers")
  const setNetworkLogo = useDefaultsSetter(update, "networkLogo")
  const setNetworkLogoPosition = useDefaultsSetter(update, "networkLogoPosition")
  const setNetworkLogoStyle = useDefaultsSetter(update, "networkLogoStyle")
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
  const setDefaultLogoShadow = useDefaultsSetter(update, "defaultLogoShadow")
  const setBlurFade = useDefaultsSetter(update, "blurFade")
  const setBlurDarkness = useDefaultsSetter(update, "blurDarkness")
  const setBlurEnabled = useDefaultsSetter(update, "blurEnabled")
  const setBadgeStyle = useDefaultsSetter(update, "badgeStyle")
  const setRankingBadgeStyle = useDefaultsSetter(update, "rankingBadgeStyle")
  const setExtraBadgeStyle = useDefaultsSetter(update, "extraBadgeStyle")
  const setBadgeFont = useDefaultsSetter(update, "badgeFont")
  const setQualityBadgeStyle = useDefaultsSetter(update, "qualityBadgeStyle")
  const setQualityGroupLayout = useDefaultsSetter(update, "qualityGroupLayout")
  const setVideoFormats = useDefaultsSetter(update, "videoFormats")
  const setLogoAlign = useDefaultsSetter(update, "logoAlign")
  const setEpisodeMetadataSource = useDefaultsSetter(update, "episodeMetadataSource")
  const setRegion = useDefaultsSetter(update, "region")
  return {
    setGlobalBadges, setRankingBadges, setBadgeGenre, setBadgeYear, setBadgeGenreShort, setBadgeSkipAnimationGenre, setBadgeSecondGenre, setBadgeRating,
    setBadgeQuality, setCustomRatings, setRatingSources, setTitleRatingsMax, setSeparateRatings, setSeparateRatingsStyle,
    setPosterLayout, setPosterFreshScope, setPosterLayoutOthers, setNetworkLogo, setNetworkLogoPosition, setNetworkLogoStyle, setLogoAnchor,
    setQualityAnchor, setFrame, setDefaultFrame, setSeparateAnchor, setTopBadgeAnchor, setExtraBadgeAnchor,
    setBottomAnchor, setNetworkLogoFollowTitle, setPreRelease, setRibbonSide, setRibbonEnabled,
    setPosterShape, setGradientHeight, setTopBadgeScale, setTopBadgeOffsetX, setTopBadgeOffsetY,
    setExtraBadgeScale, setExtraBadgeOffsetX, setExtraBadgeOffsetY, setGenreBadgeScale, setGenreBadgeOffsetX,
    setGenreBadgeOffsetY, setQualityBadgeScale, setQualityBadgeOffsetX, setQualityBadgeOffsetY,
    setSeparateBadgeScale, setSeparateBadgeOffsetX, setSeparateBadgeOffsetY, setBadgeItemTransforms,
    setNetworkLogoScale, setNetworkLogoOffsetX, setNetworkLogoOffsetY, setBlurIntensity, setTintStrength,
    setTopShade, setDefaultTopShade, setTopShadeHeight, setDefaultTopShadeHeight, setDefaultLogoShadow, setBlurFade,
    setBlurDarkness, setBlurEnabled, setBadgeStyle, setRankingBadgeStyle, setExtraBadgeStyle, setBadgeFont,
    setQualityBadgeStyle, setQualityGroupLayout, setVideoFormats, setLogoAlign, setEpisodeMetadataSource,
    setRegion,
  }
}
