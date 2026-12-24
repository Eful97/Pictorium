import type { LandscapeServerDefaults } from "@/lib/server-defaults"
import type { PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { resolveShapeBadgeItemTransforms } from "../badge-item-transforms"
import { type AgeBadgeStyle, type AwardBadgeMode, type BadgeFont, type BadgeStyle, type ExtraBadgeFollowRank, type ExtraBadgeStyle, type QualityBadgeStyle, type QualityGroupLayout, type RankingBadgeStyle, type SeparateRatingsStyle, isExtraBadgeStyle, isExtraFollowRank } from "../badge-styles"
import type { LandscapeBlurState } from "../contexts/PosterEditorContext"
import { resolveNetworkShapeView } from "../network-follow"
import { effectiveShapeDefaultFreshScope, effectiveShapeDefaultLayoutOthers, effectiveShapeDefaultLayout } from "../poster-layout-resolve"
import { DEFAULT_POSTER_FRESH_SCOPE, type Mapping, type NetworkLogoPosition, type NetworkLogoStyle, type PosterFreshScope, type PosterOtherLayout, type PosterLayout, type PosterShape } from "../types"
import type { RibbonSide } from "../useDefaults"
import type { BottomAnchor, ExtraBadgeAnchor, QualityAnchor, SeparateAnchor, TopBadgeAnchor } from "@/lib/badge-anchor"
import type { LogoAnchor } from "@/lib/logo-layout"
import { useEffect, useRef } from "react"

type LogoAlign = "left" | "center"

/**
 * Live defaults on the open title: a change to the defaults (Settings bar)
 * reaches the preview of an unsaved title immediately; only the default that
 * actually changed propagates, so per-title tweaks on other fields survive.
 * Extracted verbatim from usePictorium (no deps array: runs every render and
 * acts only on deltas).
 */
export type UseLiveTitleDefaultsEditor = Pick<PosterEditorCtx,
  | "blurDarkness"
  | "blurEnabled"
  | "blurFade"
  | "blurIntensity"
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
  | "defaultExtraBadgeStyle"
  | "defaultGenreBadgeOffsetX"
  | "defaultGenreBadgeOffsetY"
  | "defaultGenreBadgeScale"
  | "defaultGlobalBadges"
  | "defaultGradientHeight"
  | "defaultLogoAlign"
  | "defaultLogoAnchor"
  | "defaultLogoOffsetX"
  | "defaultLogoOffsetY"
  | "defaultLogoScale"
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
  | "defaultPreRelease"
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
  | "gradientHeight"
  | "landscapeBlur"
  | "posterShape"
  | "resetLandscapeBlur"
  | "setAgeBadge"
  | "setAgeBadgeStyle"
  | "setAgeCountry"
  | "setAwardBadgeStyle"
  | "setBadgeFont"
  | "setBadgeGenre"
  | "setBadgeGenreShort"
  | "setBadgeSkipAnimationGenre"
  | "setBadgeSecondGenre"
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
  | "setCustomRatings"
  | "setExtraBadgeAnchor"
  | "setExtraBadgeStyle"
  | "setGenreBadgeOffsetX"
  | "setGenreBadgeOffsetY"
  | "setGenreBadgeScale"
  | "setGlobalBadges"
  | "setGradientHeight"
  | "setLogoAlign"
  | "setLogoAnchor"
  | "setLogoOffsetX"
  | "setLogoOffsetY"
  | "setLogoScale"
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
  | "setPreRelease"
  | "setQualityAnchor"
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
  | "setSeparateBadgeOffsetX"
  | "setSeparateBadgeOffsetY"
  | "setSeparateBadgeScale"
  | "setSeparateRatings"
  | "setSeparateRatingsStyle"
  | "setTintStrength"
  | "setTopBadgeAnchor"
  | "setTopBadgeOffsetX"
  | "setTopBadgeOffsetY"
  | "setTopBadgeScale"
  | "setTopShade"
  | "setTopShadeHeight"
  | "setVideoFormats"
  | "tintStrength"
  | "topShade"
  | "topShadeHeight"
>

export interface UseLiveTitleDefaultsInputs {
  landscapeDefaults: LandscapeServerDefaults
  mappingsMap: Map<string, Mapping>
  previewId: string | null
}

export function useLiveTitleDefaults(ed: UseLiveTitleDefaultsEditor, p: UseLiveTitleDefaultsInputs) {
  const {
    blurDarkness,
    blurEnabled,
    blurFade,
    blurIntensity,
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
    defaultExtraBadgeStyle,
    defaultGenreBadgeOffsetX,
    defaultGenreBadgeOffsetY,
    defaultGenreBadgeScale,
    defaultGlobalBadges,
    defaultGradientHeight,
    defaultLogoAlign,
    defaultLogoAnchor,
    defaultLogoOffsetX,
    defaultLogoOffsetY,
    defaultLogoScale,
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
    defaultPreRelease,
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
    gradientHeight,
    landscapeBlur,
    posterShape,
    resetLandscapeBlur,
    setAgeBadge,
    setAgeBadgeStyle,
    setAgeCountry,
    setAwardBadgeStyle,
    setBadgeFont,
    setBadgeGenre,
    setBadgeGenreShort,
    setBadgeSkipAnimationGenre,
    setBadgeSecondGenre,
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
    setCustomRatings,
    setExtraBadgeAnchor,
    setExtraBadgeStyle,
    setGenreBadgeOffsetX,
    setGenreBadgeOffsetY,
    setGenreBadgeScale,
    setGlobalBadges,
    setGradientHeight,
    setLogoAlign,
    setLogoAnchor,
    setLogoOffsetX,
    setLogoOffsetY,
    setLogoScale,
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
    setPreRelease,
    setQualityAnchor,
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
    setSeparateBadgeOffsetX,
    setSeparateBadgeOffsetY,
    setSeparateBadgeScale,
    setSeparateRatings,
    setSeparateRatingsStyle,
    setTintStrength,
    setTopBadgeAnchor,
    setTopBadgeOffsetX,
    setTopBadgeOffsetY,
    setTopBadgeScale,
    setTopShade,
    setTopShadeHeight,
    setVideoFormats,
    tintStrength,
    topShade,
    topShadeHeight,
  } = ed
  const { landscapeDefaults, mappingsMap, previewId } = p
  // --- Default live sul titolo corrente ---
  // Una modifica ai default (barra Impostazioni) si riflette subito sulla
  // preview del titolo aperto SOLO se non ha mapping salvato (mai clobberare
  // lavoro salvato). Si propaga solo il default effettivamente cambiato
  // (compare via ref), così i tweak per-titolo sugli altri campi sopravvivono.
  // Senza deps array (gira a ogni render, agisce solo sui delta): niente
  // stale closure, niente loop (dopo il set il compare torna uguale).
  const prevDefaultsRef = useRef<string | null>(null)
  useEffect(() => {
    const snap = JSON.stringify({
      badgeStyle: defaultBadgeStyle, rankingBadgeStyle: defaultRankingBadgeStyle, extraBadgeStyle: defaultExtraBadgeStyle, badgeFont: defaultBadgeFont, qualityBadgeStyle: defaultQualityBadgeStyle, qualityGroupLayout: defaultQualityGroupLayout, videoFormats: defaultVideoFormats, globalBadges: defaultGlobalBadges,
      rankingBadges: defaultRankingBadges, badgeGenre: defaultBadgeGenre, badgeYear: defaultBadgeYear,
      badgeRating: defaultBadgeRating, badgeQuality: defaultBadgeQuality, customRatings: defaultCustomRatings,
      // Badge età per-titolo: propagazione live sotto (stessa regola degli
      // altri visuali — solo senza mapping salvato, mai clobberare).
      ageBadge: defaultAgeBadge, ageCountry: defaultAgeCountry, ageBadgeStyle: defaultAgeBadgeStyle,
      awardBadgeStyle: defaultAwardBadgeStyle,
      ratingSources: defaultRatingSources, separateRatings: defaultSeparateRatings,
      separateRatingsStyle: defaultSeparateRatingsStyle,
      posterLayout: defaultPosterLayout,
      posterFreshScope: defaultPosterFreshScope,
      posterLayoutOthers: defaultPosterLayoutOthers,
      networkLogo: defaultNetworkLogo, networkLogoPosition: defaultNetworkLogoPosition, networkLogoStyle: defaultNetworkLogoStyle, networkLogoFollowTitle: defaultNetworkLogoFollowTitle, preRelease: defaultPreRelease, ribbonSide: defaultRibbonSide, ribbonEnabled: defaultRibbonEnabled, posterShape: defaultPosterShape,
      logoAnchor: defaultLogoAnchor,
      qualityAnchor: defaultQualityAnchor,
      separateAnchor: defaultSeparateAnchor,
      topBadgeAnchor: defaultTopBadgeAnchor,
      extraBadgeAnchor: defaultExtraBadgeAnchor,
      bottomAnchor: defaultBottomAnchor,
      logoAlign: defaultLogoAlign, gradientHeight: defaultGradientHeight, blurIntensity: defaultBlurIntensity,
      tintStrength: defaultTintStrength, topShade: defaultTopShade, topShadeHeight: defaultTopShadeHeight, blurFade: defaultBlurFade, blurDarkness: defaultBlurDarkness,
      blurEnabled: defaultBlurEnabled, topBadgeScale: defaultTopBadgeScale, topBadgeOffsetX: defaultTopBadgeOffsetX,
      topBadgeOffsetY: defaultTopBadgeOffsetY, genreBadgeScale: defaultGenreBadgeScale,
      qualityBadgeScale: defaultQualityBadgeScale, networkLogoScale: defaultNetworkLogoScale,
      separateBadgeScale: defaultSeparateBadgeScale,
      separateBadgeOffsetX: defaultSeparateBadgeOffsetX, separateBadgeOffsetY: defaultSeparateBadgeOffsetY,
      badgeItemTransforms: defaultBadgeItemTransforms,
      genreBadgeOffsetX: defaultGenreBadgeOffsetX, genreBadgeOffsetY: defaultGenreBadgeOffsetY,
      qualityBadgeOffsetX: defaultQualityBadgeOffsetX, qualityBadgeOffsetY: defaultQualityBadgeOffsetY,
      networkLogoOffsetX: defaultNetworkLogoOffsetX, networkLogoOffsetY: defaultNetworkLogoOffsetY,
      // Default logo globali (flat + override Orizzontale): propagazione live sotto.
      logoScaleDefault: defaultLogoScale, logoOffsetXDefault: defaultLogoOffsetX, logoOffsetYDefault: defaultLogoOffsetY,
      // Profilo Orizzontale: senza, cambiare le Impostazioni · Orizzontale a
      // poster aperto non muove mai la preview landscape (resta standard).
      landscape: landscapeDefaults ?? {},
    })
    const prevRaw = prevDefaultsRef.current
    prevDefaultsRef.current = snap
    if (prevRaw === null || prevRaw === snap) return
    const prev = JSON.parse(prevRaw) as Record<string, unknown>
    const cur = JSON.parse(snap) as Record<string, unknown>
    // Landscape network profile of the incoming defaults (effective view
    // input shared by the flat/profile sync below).
    const curLandscapeProfile = () => {
      const l = (cur.landscape ?? {}) as Record<string, unknown>
      return {
        networkLogoFollowTitle: l.networkLogoFollowTitle as boolean | null | undefined,
        networkLogoOffsetX: l.networkLogoOffsetX as number | null | undefined,
        networkLogoOffsetY: l.networkLogoOffsetY as number | null | undefined,
      }
    }
    const pid = previewId
    if (!pid || mappingsMap.has(pid)) return
    const changed = (k: string) => JSON.stringify(prev[k]) !== JSON.stringify(cur[k])
    if (changed("badgeStyle")) setBadgeStyle(cur.badgeStyle as BadgeStyle)
    if (changed("rankingBadgeStyle")) setRankingBadgeStyle(cur.rankingBadgeStyle as RankingBadgeStyle)
    // Shape-aware (task 3B2): in landscape an owned profile key — including
    // explicit `null` (follow own rank) — shadows the flat, so a portrait
    // extra edit must never clobber the landscape override. Profile edits
    // arrive via the landscape block below.
    if (changed("extraBadgeStyle")) {
      const landRaw = posterShape === "landscape" && cur.landscape != null
        && typeof cur.landscape === "object" && "extraBadgeStyle" in (cur.landscape as Record<string, unknown>)
        ? (cur.landscape as Record<string, unknown>).extraBadgeStyle
        : undefined
      const landOwns = isExtraFollowRank(landRaw) || isExtraBadgeStyle(typeof landRaw === "string" ? landRaw : null)
      if (!landOwns) setExtraBadgeStyle(cur.extraBadgeStyle as ExtraBadgeStyle | ExtraBadgeFollowRank | null)
    }
    if (changed("badgeFont")) setBadgeFont(cur.badgeFont as BadgeFont)
    if (changed("qualityBadgeStyle")) setQualityBadgeStyle(cur.qualityBadgeStyle as QualityBadgeStyle)
    // Quality group layout live (unmapped only, like the style): landscape
    // follows the effective profile (`land ?? flat`), portrait the flat.
    if (changed("qualityGroupLayout")) {
      const curLandRec = (cur.landscape ?? {}) as Record<string, unknown>
      setQualityGroupLayout(
        posterShape === "landscape"
          ? ((curLandRec.qualityGroupLayout as QualityGroupLayout | undefined) ?? (cur.qualityGroupLayout as QualityGroupLayout))
          : (cur.qualityGroupLayout as QualityGroupLayout),
      )
    }
    if (changed("videoFormats")) setVideoFormats(null)
    if (changed("globalBadges")) setGlobalBadges(cur.globalBadges as boolean)
    if (changed("rankingBadges")) setRankingBadges(cur.rankingBadges as boolean)
    if (changed("badgeGenre")) setBadgeGenre(cur.badgeGenre as boolean)
    if (changed("badgeYear")) setBadgeYear(cur.badgeYear as boolean)
    if (changed("badgeGenreShort")) setBadgeGenreShort(cur.badgeGenreShort as boolean)
    if (changed("badgeSkipAnimationGenre")) setBadgeSkipAnimationGenre(cur.badgeSkipAnimationGenre as boolean)
    if (changed("badgeSecondGenre")) setBadgeSecondGenre(cur.badgeSecondGenre as boolean)
    if (changed("badgeRating")) setBadgeRating(cur.badgeRating as boolean)
    if (changed("badgeQuality")) setBadgeQuality(cur.badgeQuality as boolean)
    // Badge età per-titolo live (unmapped title only, like the other
    // defaults): portrait follows the flat; landscape follows the effective
    // profile (`land ?? flat`, same rule as the open path) — a flat edit
    // under an owned profile resolves back to the profile (harmless no-op,
    // never a clobber); profile edits arrive via the landscape block below.
    if (changed("ageBadge") || changed("ageCountry") || changed("ageBadgeStyle") || changed("awardBadgeStyle")) {
      const curLandRec = (cur.landscape ?? {}) as Record<string, unknown>
      if (changed("ageBadge")) {
        setAgeBadge(
          posterShape === "landscape"
            ? ((curLandRec.ageBadge as boolean | undefined) ?? (cur.ageBadge as boolean))
            : (cur.ageBadge as boolean),
        )
      }
      if (changed("ageCountry")) {
        setAgeCountry(
          posterShape === "landscape"
            ? ((curLandRec.ageCountry as string | undefined) ?? (cur.ageCountry as string))
            : (cur.ageCountry as string),
        )
      }
      if (changed("ageBadgeStyle")) {
        setAgeBadgeStyle(
          posterShape === "landscape"
            ? ((curLandRec.ageBadgeStyle as AgeBadgeStyle | undefined) ?? (cur.ageBadgeStyle as AgeBadgeStyle))
            : (cur.ageBadgeStyle as AgeBadgeStyle),
        )
      }
      if (changed("awardBadgeStyle")) {
        setAwardBadgeStyle(
          posterShape === "landscape"
            ? ((curLandRec.awardBadgeStyle as AwardBadgeMode | undefined) ?? (cur.awardBadgeStyle as AwardBadgeMode))
            : (cur.awardBadgeStyle as AwardBadgeMode),
        )
      }
    }
    if (changed("customRatings")) setCustomRatings(cur.customRatings as boolean)
    if (changed("ratingSources")) setRatingSources(cur.ratingSources as string[])
    if (changed("separateRatings")) setSeparateRatings(cur.separateRatings as boolean)
    if (changed("separateRatingsStyle")) setSeparateRatingsStyle(cur.separateRatingsStyle as SeparateRatingsStyle)
    // Graphical poster layout live (unmapped title only, like the other
    // defaults): saved overrides stay protected — mapped titles never follow.
    // Shape-aware: in landscape an explicit profile is preserved (`land ??
    // flat`, same rule as the server and the open path) — a flat edit must
    // never clobber the landscape override; with no profile the flat is
    // followed. The landscape block below repairs profile edits the same way.
    if (changed("posterLayout")) {
      const flatLayout = cur.posterLayout as PosterLayout
      setPosterLayout(
        posterShape === "landscape"
          ? effectiveShapeDefaultLayout(flatLayout, (cur.landscape ?? {}) as Parameters<typeof effectiveShapeDefaultLayout>[1], "landscape")
          : flatLayout,
      )
    }
    // Fresh apply scope live (unmapped title only, like the layout above):
    // saved overrides stay protected — mapped titles never follow.
    if (changed("posterFreshScope")) {
      const flatScope = cur.posterFreshScope as PosterFreshScope
      setPosterFreshScope(
        posterShape === "landscape"
          ? effectiveShapeDefaultFreshScope(flatScope, (cur.landscape ?? {}) as Parameters<typeof effectiveShapeDefaultFreshScope>[1], "landscape")
          : flatScope,
      )
    }
    if (changed("posterLayoutOthers")) {
      setPosterLayoutOthers(effectiveShapeDefaultLayoutOthers(
        cur.posterLayoutOthers as PosterOtherLayout,
        (cur.landscape ?? {}) as Parameters<typeof effectiveShapeDefaultLayoutOthers>[1],
        posterShape,
      ))
    }
    if (changed("networkLogo")) setNetworkLogo(cur.networkLogo as boolean)
    if (changed("networkLogoPosition")) setNetworkLogoPosition(cur.networkLogoPosition as NetworkLogoPosition)
    if (changed("networkLogoStyle")) setNetworkLogoStyle(cur.networkLogoStyle as NetworkLogoStyle)
    if (changed("logoAnchor")) setLogoAnchor(cur.logoAnchor as LogoAnchor)
    if (changed("qualityAnchor")) setQualityAnchor(cur.qualityAnchor as QualityAnchor)
    if (changed("separateAnchor")) setSeparateAnchor(cur.separateAnchor as SeparateAnchor)
    if (changed("topBadgeAnchor")) setTopBadgeAnchor(cur.topBadgeAnchor as TopBadgeAnchor)
    if (changed("extraBadgeAnchor")) setExtraBadgeAnchor(cur.extraBadgeAnchor as ExtraBadgeAnchor)
    if (changed("bottomAnchor")) setBottomAnchor(cur.bottomAnchor as BottomAnchor)
    // Flat network follow/offsets propagate raw in portrait; in landscape the
    // open poster follows the effective view (server semantics: a flat OFF
    // without a landscape profile still renders ON with relative offsets —
    // raw flat absolutes would desync sliders/checkbox from the render).
    if (changed("networkLogoFollowTitle") || changed("networkLogoOffsetX") || changed("networkLogoOffsetY")) {
      if (posterShape === "landscape") {
        const flatNetView = resolveNetworkShapeView(
          {
            networkLogoFollowTitle: cur.networkLogoFollowTitle as boolean | null | undefined,
            networkLogoOffsetX: cur.networkLogoOffsetX as number | null | undefined,
            networkLogoOffsetY: cur.networkLogoOffsetY as number | null | undefined,
          },
          curLandscapeProfile(),
          "landscape",
        )
        setNetworkLogoFollowTitle(flatNetView.follow)
        setNetworkLogoOffsetX(flatNetView.follow ? flatNetView.relativeX : (flatNetView.fixedX ?? defaultNetworkLogoOffsetX))
        setNetworkLogoOffsetY(flatNetView.follow ? flatNetView.relativeY : (flatNetView.fixedY ?? defaultNetworkLogoOffsetY))
      } else {
        if (changed("networkLogoFollowTitle")) setNetworkLogoFollowTitle(cur.networkLogoFollowTitle as boolean)
        if (changed("networkLogoOffsetX")) setNetworkLogoOffsetX(cur.networkLogoOffsetX as number)
        if (changed("networkLogoOffsetY")) setNetworkLogoOffsetY(cur.networkLogoOffsetY as number)
      }
    }
    if (changed("ribbonSide")) setRibbonSide(cur.ribbonSide as RibbonSide)
    // Coming Soon live (unmapped title only, like the other defaults):
    // portrait follows the flat; landscape follows the effective profile
    // (`land ?? flat`, same rule as the open path) — a flat edit under an
    // owned profile resolves back to the profile (harmless no-op, never a
    // clobber); profile edits arrive via the landscape block below.
    if (changed("preRelease")) {
      const curLandRec = (cur.landscape ?? {}) as Record<string, unknown>
      setPreRelease(
        posterShape === "landscape"
          ? ((curLandRec.preRelease as boolean | undefined) ?? (cur.preRelease as boolean))
          : (cur.preRelease as boolean),
      )
    }
    if (changed("ribbonEnabled")) setRibbonEnabled(cur.ribbonEnabled as boolean)
    if (changed("posterShape") || changed("logoAlign")) {
      if (changed("posterShape")) setPosterShape(cur.posterShape as PosterShape)
      // Shape-aware (task 3B2): landscape follows the effective align
      // (profile override wins, null/absent follows the flat, flat null =
      // landscape-left auto); portraits stay centered by contract. A flat-only
      // edit under an owned concrete profile resolves back to the profile
      // (harmless no-op, never a clobber); profile edits arrive via the
      // landscape block below.
      if ((cur.posterShape as string) === "landscape") {
        const curLandRec = (cur.landscape ?? {}) as Record<string, unknown>
        const effAlign = (curLandRec.logoAlign as string | null | undefined)
          ?? (cur.logoAlign as string | null | undefined) ?? "left"
        setLogoAlign(effAlign as LogoAlign)
      } else {
        setLogoAlign("center")
      }
    }
    if (changed("gradientHeight")) setGradientHeight(cur.gradientHeight as number)
    if (changed("blurIntensity")) setBlurIntensity(cur.blurIntensity as number)
    if (changed("tintStrength")) setTintStrength(cur.tintStrength as number)
    if (changed("topShade")) setTopShade(cur.topShade as number)
    if (changed("topShadeHeight")) setTopShadeHeight(cur.topShadeHeight as number)
    if (changed("blurFade")) setBlurFade(cur.blurFade as number)
    if (changed("blurDarkness")) setBlurDarkness(cur.blurDarkness as number)
    if (changed("blurEnabled")) setBlurEnabled(cur.blurEnabled as boolean)
    if (changed("topBadgeScale")) setTopBadgeScale(cur.topBadgeScale as number, { materialize: false })
    if (changed("topBadgeOffsetX")) setTopBadgeOffsetX(cur.topBadgeOffsetX as number, { materialize: false })
    if (changed("topBadgeOffsetY")) setTopBadgeOffsetY(cur.topBadgeOffsetY as number, { materialize: false })
    if (changed("genreBadgeScale")) setGenreBadgeScale(cur.genreBadgeScale as number)
    if (changed("qualityBadgeScale")) setQualityBadgeScale(cur.qualityBadgeScale as number)
    if (changed("separateBadgeScale")) setSeparateBadgeScale(cur.separateBadgeScale as number)
    if (changed("separateBadgeOffsetX")) setSeparateBadgeOffsetX(cur.separateBadgeOffsetX as number)
    if (changed("separateBadgeOffsetY")) setSeparateBadgeOffsetY(cur.separateBadgeOffsetY as number)
    if (changed("badgeItemTransforms")) {
      // Shape-aware ownership (unmapped title only, like every other default):
      // in landscape a profile-owned key — including an explicit `null`
      // (automatic layout) — shadows the flat, so a portrait edit can never
      // resurrect nudges the landscape profile cleared.
      const curLandRec = (cur.landscape ?? {}) as Record<string, unknown>
      setBadgeItemTransforms(resolveShapeBadgeItemTransforms(
        posterShape === "landscape" ? { badgeItemTransforms: curLandRec.badgeItemTransforms as string | null | undefined } : null,
        cur.badgeItemTransforms as string | null | undefined,
      ))
    }
    if (changed("networkLogoScale")) setNetworkLogoScale(cur.networkLogoScale as number)
    if (changed("genreBadgeOffsetX")) setGenreBadgeOffsetX(cur.genreBadgeOffsetX as number)
    if (changed("genreBadgeOffsetY")) setGenreBadgeOffsetY(cur.genreBadgeOffsetY as number)
    if (changed("qualityBadgeOffsetX")) setQualityBadgeOffsetX(cur.qualityBadgeOffsetX as number)
    if (changed("qualityBadgeOffsetY")) setQualityBadgeOffsetY(cur.qualityBadgeOffsetY as number)
    // Flat network offsets propagate raw only in portrait: in landscape the
    // effective view above already ran (raw flat absolutes must not clobber
    // it — see the networkLogoFollowTitle block).
    if (posterShape !== "landscape") {
      if (changed("networkLogoOffsetX")) setNetworkLogoOffsetX(cur.networkLogoOffsetX as number)
      if (changed("networkLogoOffsetY")) setNetworkLogoOffsetY(cur.networkLogoOffsetY as number)
    }
    // Profilo Orizzontale: come i flat, si propaga al poster aperto solo senza
    // mapping salvato — per singola chiave (le altre sopravvivono, come i flat).
    // Chiavi landscape assenti = segui i flat (coerente con l'init
    // all'apertura: mapping.landscape > globali Orizzontale > flat).
    // resetLandscapeBlur (non setLandscapeBlur): la propagazione dai default
    // NON è un edit esplicito, quindi non alza il dirty — altrimenti un save
    // portrait congelerebbe il profilo dai default invece di preservarlo.
    if (changed("landscape")) {
      const prevLand = (prev.landscape ?? {}) as Record<string, unknown>
      const curLand = (cur.landscape ?? {}) as Record<string, unknown>
      const landKeyChanged = (k: string) => JSON.stringify(prevLand[k]) !== JSON.stringify(curLand[k])
      const eff = (k: string, fb: unknown) => (curLand[k] !== undefined ? curLand[k] : fb)
      const patch: Partial<LandscapeBlurState> = {}
      if (landKeyChanged("gradientHeight")) patch.gradientHeight = eff("gradientHeight", gradientHeight) as number
      if (landKeyChanged("blurEnabled")) patch.blurEnabled = eff("blurEnabled", blurEnabled) as boolean
      if (landKeyChanged("blurIntensity")) patch.blurIntensity = eff("blurIntensity", blurIntensity) as number
      if (landKeyChanged("blurFade")) patch.blurFade = eff("blurFade", blurFade) as number
      if (landKeyChanged("blurDarkness")) patch.blurDarkness = eff("blurDarkness", blurDarkness) as number
      if (landKeyChanged("tintStrength")) patch.tintStrength = eff("tintStrength", tintStrength) as number
      if (landKeyChanged("topShade")) patch.topShade = eff("topShade", topShade) as number
      if (landKeyChanged("topShadeHeight")) patch.topShadeHeight = eff("topShadeHeight", topShadeHeight) as number
      if (Object.keys(patch).length > 0) resetLandscapeBlur({ ...landscapeBlur, ...patch })
      // Scale/offset badge in landscape: gli slider condividono lo stato flat,
      // che in landscape mostra il profilo Orizzontale — i default globali
      // Orizzontale si propagano qui (solo in landscape: in portrait i flat
      // mostrano il profilo Verticale e non si toccano). Chiavi assenti =
      // segui i default flat (come il server).
      if (posterShape === "landscape") {
        // Graphical layout landscape profile (unmapped title only): the open
        // poster follows `land ?? flat`, same rule as the server and the open
        // path. Absent profile key = follow the flat default.
        if (landKeyChanged("posterLayout")) setPosterLayout((eff("posterLayout", defaultPosterLayout) ?? "standard") as PosterLayout)
        if (landKeyChanged("posterFreshScope")) setPosterFreshScope((eff("posterFreshScope", defaultPosterFreshScope) ?? DEFAULT_POSTER_FRESH_SCOPE) as PosterFreshScope)
        if (landKeyChanged("posterLayoutOthers")) setPosterLayoutOthers((eff("posterLayoutOthers", defaultPosterLayoutOthers) ?? "standard") as PosterOtherLayout)
        if (landKeyChanged("qualityGroupLayout")) setQualityGroupLayout(eff("qualityGroupLayout", defaultQualityGroupLayout) as QualityGroupLayout)
        // Coming Soon landscape profile (unmapped title only): the open
        // poster follows `land ?? flat`, same rule as the server and the open
        // path. Absent profile key = follow the flat default.
        if (landKeyChanged("preRelease")) setPreRelease(eff("preRelease", defaultPreRelease) as boolean)
        // Badge età per-titolo nel profilo Orizzontale (unmapped title
        // only): il poster aperto segue `land ?? flat`, stessa regola del
        // server e dell'open path. Chiave assente = segue il flat.
        if (landKeyChanged("ageBadge")) setAgeBadge(eff("ageBadge", defaultAgeBadge) as boolean)
        if (landKeyChanged("ageCountry")) setAgeCountry(eff("ageCountry", defaultAgeCountry) as string)
        if (landKeyChanged("ageBadgeStyle")) setAgeBadgeStyle(eff("ageBadgeStyle", defaultAgeBadgeStyle) as AgeBadgeStyle)
        if (landKeyChanged("awardBadgeStyle")) setAwardBadgeStyle(eff("awardBadgeStyle", defaultAwardBadgeStyle) as AwardBadgeMode)
        // Task 3B2: standalone extra + logo alignment follow the landscape
        // profile live (unmapped title only). Owned `null` extra = follow own
        // rank (never the portrait flat); deleted key = follow the flat.
        // Align: profile override wins, null/absent follows the flat, flat
        // null = landscape-left auto.
        if (landKeyChanged("extraBadgeStyle")) {
          const rawOwned = "extraBadgeStyle" in curLand ? (curLand as Record<string, unknown>).extraBadgeStyle : undefined
          const owned = isExtraFollowRank(rawOwned) || isExtraBadgeStyle(typeof rawOwned === "string" ? rawOwned : null)
          setExtraBadgeStyle(((owned ? rawOwned : cur.extraBadgeStyle)) as ExtraBadgeStyle | ExtraBadgeFollowRank | null)
        }
        if (landKeyChanged("logoAlign")) {
          setLogoAlign(((curLand.logoAlign as string | null | undefined) ?? (cur.logoAlign as string | null | undefined) ?? "left") as LogoAlign)
        }
        if (landKeyChanged("topBadgeScale")) setTopBadgeScale(eff("topBadgeScale", defaultTopBadgeScale) as number, { materialize: false })
        if (landKeyChanged("topBadgeOffsetX")) setTopBadgeOffsetX(eff("topBadgeOffsetX", defaultTopBadgeOffsetX) as number, { materialize: false })
        if (landKeyChanged("topBadgeOffsetY")) setTopBadgeOffsetY(eff("topBadgeOffsetY", defaultTopBadgeOffsetY) as number, { materialize: false })
        if (landKeyChanged("genreBadgeScale")) setGenreBadgeScale(eff("genreBadgeScale", defaultGenreBadgeScale) as number)
        if (landKeyChanged("genreBadgeOffsetX")) setGenreBadgeOffsetX(eff("genreBadgeOffsetX", defaultGenreBadgeOffsetX) as number)
        if (landKeyChanged("genreBadgeOffsetY")) setGenreBadgeOffsetY(eff("genreBadgeOffsetY", defaultGenreBadgeOffsetY) as number)
        if (landKeyChanged("qualityBadgeScale")) setQualityBadgeScale(eff("qualityBadgeScale", defaultQualityBadgeScale) as number)
        if (landKeyChanged("separateBadgeScale")) setSeparateBadgeScale(eff("separateBadgeScale", defaultSeparateBadgeScale) as number)
        if (landKeyChanged("separateBadgeOffsetX")) setSeparateBadgeOffsetX(eff("separateBadgeOffsetX", defaultSeparateBadgeOffsetX) as number)
        if (landKeyChanged("separateBadgeOffsetY")) setSeparateBadgeOffsetY(eff("separateBadgeOffsetY", defaultSeparateBadgeOffsetY) as number)
        if (landKeyChanged("badgeItemTransforms")) setBadgeItemTransforms((eff("badgeItemTransforms", defaultBadgeItemTransforms) as string | null | undefined) ?? null)
        if (landKeyChanged("qualityBadgeOffsetX")) setQualityBadgeOffsetX(eff("qualityBadgeOffsetX", defaultQualityBadgeOffsetX) as number)
        if (landKeyChanged("qualityBadgeOffsetY")) setQualityBadgeOffsetY(eff("qualityBadgeOffsetY", defaultQualityBadgeOffsetY) as number)
        if (landKeyChanged("networkLogoScale")) setNetworkLogoScale(eff("networkLogoScale", defaultNetworkLogoScale) as number)
        // Effective landscape view (server semantics): a profile OFF without
        // fixed coords still renders ON — raw `land ?? flat` would desync the
        // open poster (checkbox/sliders vs render).
        if (landKeyChanged("networkLogoOffsetX") || landKeyChanged("networkLogoOffsetY") || landKeyChanged("networkLogoFollowTitle")) {
          const syncLandView = resolveNetworkShapeView(
            {
              networkLogoFollowTitle: cur.networkLogoFollowTitle as boolean | null | undefined,
              networkLogoOffsetX: cur.networkLogoOffsetX as number | null | undefined,
              networkLogoOffsetY: cur.networkLogoOffsetY as number | null | undefined,
            },
            curLandscapeProfile(),
            "landscape",
          )
          setNetworkLogoOffsetX(syncLandView.follow ? syncLandView.relativeX : (syncLandView.fixedX ?? defaultNetworkLogoOffsetX))
          setNetworkLogoOffsetY(syncLandView.follow ? syncLandView.relativeY : (syncLandView.fixedY ?? defaultNetworkLogoOffsetY))
          setNetworkLogoFollowTitle(syncLandView.follow)
        }
      }
    }
    // Default logo globali: come gli altri default, si propagano al poster
    // aperto senza mapping (formato corrente: override Orizzontale in
    // landscape, flat altrove). Solo valori espliciti: null = auto-fit/0,
    // niente da propagare (la scala resta quella fittata sul logo).
    {
      const openIsLand = posterShape === "landscape"
      const prevLand = (prev.landscape ?? {}) as Record<string, unknown>
      const curLand = (cur.landscape ?? {}) as Record<string, unknown>
      const effLogoScale = (land: Record<string, unknown>, flat: unknown): number | null =>
        (openIsLand ? ((land.logoScale as number | null | undefined) ?? (flat as number | null)) : (flat as number | null)) ?? null
      const prevLogoScale = effLogoScale(prevLand, prev.logoScaleDefault)
      const curLogoScale = effLogoScale(curLand, cur.logoScaleDefault)
      if (JSON.stringify(prevLogoScale) !== JSON.stringify(curLogoScale) && typeof curLogoScale === "number") {
        setLogoScale(curLogoScale)
      }
      const effLogoOff = (land: Record<string, unknown>, flat: unknown, axis: "logoOffsetX" | "logoOffsetY"): number =>
        (openIsLand ? ((land[axis] as number | null | undefined) ?? (flat as number | null)) : (flat as number | null)) ?? 0
      for (const axis of ["logoOffsetX", "logoOffsetY"] as const) {
        const prevOff = effLogoOff(prevLand, (prev as Record<string, unknown>)[axis === "logoOffsetX" ? "logoOffsetXDefault" : "logoOffsetYDefault"], axis)
        const curOff = effLogoOff(curLand, (cur as Record<string, unknown>)[axis === "logoOffsetX" ? "logoOffsetXDefault" : "logoOffsetYDefault"], axis)
        if (prevOff !== curOff) {
          if (axis === "logoOffsetX") setLogoOffsetX(curOff)
          else setLogoOffsetY(curOff)
        }
      }
    }
  })
}
