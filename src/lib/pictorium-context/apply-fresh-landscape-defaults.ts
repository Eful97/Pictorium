import type { LandscapeServerDefaults } from "@/lib/server-defaults"
import type { PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { BADGE_FRAME_FAMILIES } from "@/lib/badge-frame"
import { resolveShapeBadgeItemTransforms } from "../badge-item-transforms"
import { type ExtraBadgeFollowRank, type ExtraBadgeStyle, isExtraBadgeStyle, isExtraFollowRank, isSeparateRatingsStyle, resolveSeparateBadgeScaleFallback } from "../badge-styles"
import { resolveNetworkShapeView } from "../network-follow"

type LogoAlign = "left" | "center"

/**
 * Apply the landscape defaults profile to the live editor state when a
 * title opens in landscape (each field falls back to its flat default).
 *
 * Extracted verbatim from usePictorium (`applyFreshLandscapeDefaults`): same body, with the hook
 * state it reads passed in explicitly.
 */
export type ApplyFreshLandscapeDefaultsImplEditor = Pick<PosterEditorCtx,
  | "defaultBadgeFont"
  | "defaultBadgeGenre"
  | "defaultBadgeItemTransforms"
  | "defaultBadgeQuality"
  | "defaultBadgeRating"
  | "defaultBadgeStyle"
  | "defaultBadgeYear"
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
  | "defaultRibbonEnabled"
  | "defaultRibbonSide"
  | "defaultSeparateBadgeOffsetX"
  | "defaultSeparateBadgeOffsetY"
  | "defaultSeparateBadgeScale"
  | "defaultSeparateRatings"
  | "defaultSeparateRatingsStyle"
  | "defaultTopBadgeAnchor"
  | "defaultTopBadgeOffsetX"
  | "defaultTopBadgeOffsetY"
  | "defaultTopBadgeScale"
  | "defaultVideoFormats"
  | "setBadgeFont"
  | "setBadgeGenre"
  | "setBadgeItemTransforms"
  | "setBadgeQuality"
  | "setBadgeRating"
  | "setBadgeStyle"
  | "setBadgeYear"
  | "setBottomAnchor"
  | "setCustomRatings"
  | "setExtraBadgeAnchor"
  | "setExtraBadgeOffsetX"
  | "setExtraBadgeOffsetY"
  | "setExtraBadgeScale"
  | "setExtraBadgeStyle"
  | "setGenreBadgeOffsetX"
  | "setGenreBadgeOffsetY"
  | "setGenreBadgeScale"
  | "setGlobalBadges"
  | "setLogoAlign"
  | "setLogoAnchor"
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
  | "setPreRelease"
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
  | "setRibbonEnabled"
  | "setRibbonSide"
  | "setSeasonalTheme"
  | "setSeparateBadgeOffsetX"
  | "setSeparateBadgeOffsetY"
  | "setSeparateBadgeScale"
  | "setSeparateRatings"
  | "setSeparateRatingsStyle"
  | "setTopBadgeAnchor"
  | "setTopBadgeOffsetX"
  | "setTopBadgeOffsetY"
  | "setTopBadgeScale"
  | "setVideoFormats"
>

export interface ApplyFreshLandscapeDefaultsImplInputs {
  landscapeDefaults: LandscapeServerDefaults
}

export function applyFreshLandscapeDefaultsImpl(ed: ApplyFreshLandscapeDefaultsImplEditor, p: ApplyFreshLandscapeDefaultsImplInputs) {
  const {
    defaultBadgeFont,
    defaultBadgeGenre,
    defaultBadgeItemTransforms,
    defaultBadgeQuality,
    defaultBadgeRating,
    defaultBadgeStyle,
    defaultBadgeYear,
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
    defaultRibbonEnabled,
    defaultRibbonSide,
    defaultSeparateBadgeOffsetX,
    defaultSeparateBadgeOffsetY,
    defaultSeparateBadgeScale,
    defaultSeparateRatings,
    defaultSeparateRatingsStyle,
    defaultTopBadgeAnchor,
    defaultTopBadgeOffsetX,
    defaultTopBadgeOffsetY,
    defaultTopBadgeScale,
    defaultVideoFormats,
    setBadgeFont,
    setBadgeGenre,
    setBadgeItemTransforms,
    setBadgeQuality,
    setBadgeRating,
    setBadgeStyle,
    setBadgeYear,
    setBottomAnchor,
    setCustomRatings,
    setExtraBadgeAnchor,
    setExtraBadgeOffsetX,
    setExtraBadgeOffsetY,
    setExtraBadgeScale,
    setExtraBadgeStyle,
    setGenreBadgeOffsetX,
    setGenreBadgeOffsetY,
    setGenreBadgeScale,
    setGlobalBadges,
    setLogoAlign,
    setLogoAnchor,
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
    setPreRelease,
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
    setRibbonEnabled,
    setRibbonSide,
    setSeasonalTheme,
    setSeparateBadgeOffsetX,
    setSeparateBadgeOffsetY,
    setSeparateBadgeScale,
    setSeparateRatings,
    setSeparateRatingsStyle,
    setTopBadgeAnchor,
    setTopBadgeOffsetX,
    setTopBadgeOffsetY,
    setTopBadgeScale,
    setVideoFormats,
  } = ed
  const { landscapeDefaults } = p
  const land = landscapeDefaults
  setBadgeStyle(land?.badgeStyle ?? defaultBadgeStyle)
  setRankingBadgeStyle(land?.rankingBadgeStyle ?? defaultRankingBadgeStyle)
  // Task 3B2 ownership: an owned profile key — including explicit `null`
  // (follow own rank) — shadows the portrait flat (a `??` read would
  // resurrect the portrait style in the open preview).
  setExtraBadgeStyle(land != null && "extraBadgeStyle" in land && (isExtraFollowRank((land as { extraBadgeStyle?: unknown }).extraBadgeStyle) || isExtraBadgeStyle(typeof (land as { extraBadgeStyle?: unknown }).extraBadgeStyle === "string" ? (land as { extraBadgeStyle?: string }).extraBadgeStyle : null)) ? (land.extraBadgeStyle as ExtraBadgeStyle | ExtraBadgeFollowRank) : defaultExtraBadgeStyle)
  // Task 3B2 per-shape alignment: the landscape profile override wins,
  // null/absent follows the flat, flat null = landscape-left auto.
  setLogoAlign((land?.logoAlign ?? defaultLogoAlign ?? "left") as LogoAlign)
  setBadgeFont(land?.badgeFont ?? defaultBadgeFont)
  setGlobalBadges(land?.globalBadges ?? defaultGlobalBadges)
  setRankingBadges(land?.rankingBadges ?? defaultRankingBadges)
  setBadgeGenre(land?.badgeGenre ?? defaultBadgeGenre)
  setBadgeYear(land?.badgeYear ?? defaultBadgeYear)
  setBadgeRating(land?.badgeRating ?? defaultBadgeRating)
  setBadgeQuality(land?.badgeQuality ?? defaultBadgeQuality)
  setQualityBadgeStyle(land?.qualityBadgeStyle ?? defaultQualityBadgeStyle)
  setQualityGroupLayout(land?.qualityGroupLayout ?? defaultQualityGroupLayout)
  setCustomRatings(land?.customRatings ?? defaultCustomRatings)
  setSeparateRatings(land?.separateRatings ?? defaultSeparateRatings)
  // Style BEFORE the resolved scale: a style change re-derives a scale still
  // sitting on a style default, so the explicit/profile scale written next
  // must be the last write (otherwise the open freezes 130 over it).
  setSeparateRatingsStyle(isSeparateRatingsStyle(land?.separateRatingsStyle) ? land.separateRatingsStyle : defaultSeparateRatingsStyle)
  // A/V formats stay explicit per-title (same freeze contract as the other
  // visuals): the auto-persisted flat `videoFormats` key would otherwise
  // leak the portrait flat into this state and the preview would emit it,
  // overriding the landscape profile server-side. `null` must not survive
  // here: the server treats an absent query as "inherit the profile", but
  // this state is rehydrated from storage where the flat key is present.
  setVideoFormats(land?.videoFormats ?? defaultVideoFormats)
  // Per-title pre-release flag (preview-only `pre=1`, no mapping field):
  // without this the fresh preview would render the flat value while the
  // server resolves the landscape profile (desync WYSIWYG).
  setPreRelease(land?.preRelease ?? defaultPreRelease)
  setTopBadgeScale(land?.topBadgeScale ?? defaultTopBadgeScale, { materialize: false })
  setTopBadgeOffsetX(land?.topBadgeOffsetX ?? defaultTopBadgeOffsetX, { materialize: false })
  setTopBadgeOffsetY(land?.topBadgeOffsetY ?? defaultTopBadgeOffsetY, { materialize: false })
  // Standalone EXTRA tuning follows the same effective profile (null =
  // absent = legacy follow-the-rank fallback, never a fabricated 0).
  setExtraBadgeScale(land?.extraBadgeScale ?? defaultExtraBadgeScale)
  setExtraBadgeOffsetX(land?.extraBadgeOffsetX ?? defaultExtraBadgeOffsetX)
  setExtraBadgeOffsetY(land?.extraBadgeOffsetY ?? defaultExtraBadgeOffsetY)
  setGenreBadgeScale(land?.genreBadgeScale ?? defaultGenreBadgeScale)
  setGenreBadgeOffsetX(land?.genreBadgeOffsetX ?? defaultGenreBadgeOffsetX)
  setGenreBadgeOffsetY(land?.genreBadgeOffsetY ?? defaultGenreBadgeOffsetY)
  setQualityBadgeScale(land?.qualityBadgeScale ?? defaultQualityBadgeScale)
  // Explicit profile scale wins; a saved custom default (≠ its style
  // default) is preserved; otherwise it follows the land style default
  // (same rule as the existing-mapping branch).
  setSeparateBadgeScale(resolveSeparateBadgeScaleFallback({ explicit: land?.separateBadgeScale, defaultScale: defaultSeparateBadgeScale, defaultStyle: defaultSeparateRatingsStyle, style: isSeparateRatingsStyle(land?.separateRatingsStyle) ? land.separateRatingsStyle : defaultSeparateRatingsStyle }))
  setSeparateBadgeOffsetX(land?.separateBadgeOffsetX ?? defaultSeparateBadgeOffsetX)
  setSeparateBadgeOffsetY(land?.separateBadgeOffsetY ?? defaultSeparateBadgeOffsetY)
  setBadgeItemTransforms(resolveShapeBadgeItemTransforms(land, defaultBadgeItemTransforms))
  // Graphical poster layout from the landscape profile when present
  // (override respected), otherwise the shared flat default.
  setPosterLayout(land?.posterLayout ?? defaultPosterLayout)
  // Fresh apply scope from the landscape profile when present (override
  // respected), otherwise the shared flat default.
  setPosterFreshScope(land?.posterFreshScope ?? defaultPosterFreshScope)
  setPosterLayoutOthers(land?.posterLayoutOthers ?? defaultPosterLayoutOthers)
  setQualityBadgeOffsetX(land?.qualityBadgeOffsetX ?? defaultQualityBadgeOffsetX)
  setQualityBadgeOffsetY(land?.qualityBadgeOffsetY ?? defaultQualityBadgeOffsetY)
  setNetworkLogoScale(land?.networkLogoScale ?? defaultNetworkLogoScale)
  // Effective landscape view (server semantics): a portrait-fixed flat
  // never leaks its absolutes here — without a landscape profile the fresh
  // title follows with relative 0,0, and follow reads ON.
  const freshNetView = resolveNetworkShapeView(
    {
      networkLogoFollowTitle: defaultNetworkLogoFollowTitle,
      networkLogoOffsetX: defaultNetworkLogoOffsetX,
      networkLogoOffsetY: defaultNetworkLogoOffsetY,
    },
    land,
    "landscape",
  )
  setNetworkLogoOffsetX(freshNetView.follow ? freshNetView.relativeX : (freshNetView.fixedX ?? defaultNetworkLogoOffsetX))
  setNetworkLogoOffsetY(freshNetView.follow ? freshNetView.relativeY : (freshNetView.fixedY ?? defaultNetworkLogoOffsetY))
  setNetworkLogo(land?.networkLogo ?? defaultNetworkLogo)
  setNetworkLogoPosition(land?.networkLogoPosition ?? defaultNetworkLogoPosition)
  setNetworkLogoStyle(land?.networkLogoStyle ?? defaultNetworkLogoStyle)
  setLogoAnchor(land?.logoAnchor ?? defaultLogoAnchor)
  setQualityAnchor(land?.qualityAnchor ?? defaultQualityAnchor)
  for (const f of BADGE_FRAME_FAMILIES) setFrame(f, null)
  setSeparateAnchor(land?.separateAnchor ?? defaultSeparateAnchor)
  setTopBadgeAnchor(land?.topBadgeAnchor ?? defaultTopBadgeAnchor)
  setExtraBadgeAnchor(land?.extraBadgeAnchor ?? defaultExtraBadgeAnchor)
  setBottomAnchor(land?.bottomAnchor ?? defaultBottomAnchor)
  setNetworkLogoFollowTitle(freshNetView.follow)
  setRibbonSide(land?.ribbonSide ?? defaultRibbonSide)
  setRibbonEnabled(land?.ribbonEnabled ?? defaultRibbonEnabled)
  // Cornice stagionale: i titoli nuovi partono da Automatico (segue la
  // lista di origine) — nessun default globale, nessun profilo landscape.
  setSeasonalTheme(null)
}
