import type { LandscapeServerDefaults } from "@/lib/server-defaults"

// Snapshot preset keys that live in the landscape profile: `defaultX` maps
// to the `x` profile key. Everything else (rating sources, fit flags, …)
// stays global. Logo alignment is Auto-only (never staged from a preset).
// Delivery shape never follows a preset here.
export const PRESET_TO_LAND: Record<string, keyof LandscapeServerDefaults> = {
  defaultGlobalBadges: "globalBadges",
  defaultRankingBadges: "rankingBadges",
  defaultBadgeGenre: "badgeGenre",
  defaultBadgeYear: "badgeYear",
  defaultBadgeRating: "badgeRating",
  defaultBadgeQuality: "badgeQuality",
  defaultCustomRatings: "customRatings",
  defaultSeparateRatings: "separateRatings",
  defaultSeparateRatingsStyle: "separateRatingsStyle",
  defaultBadgeStyle: "badgeStyle",
  defaultRankingBadgeStyle: "rankingBadgeStyle",
  defaultBadgeFont: "badgeFont",
  defaultQualityBadgeStyle: "qualityBadgeStyle",
  defaultQualityGroupLayout: "qualityGroupLayout",
  defaultVideoFormats: "videoFormats",
  defaultSashOrder: "sashOrder",
  defaultNetworkLogo: "networkLogo",
  defaultNetworkLogoPosition: "networkLogoPosition",
  defaultPreRelease: "preRelease",
  defaultRibbonEnabled: "ribbonEnabled",
  defaultRibbonSide: "ribbonSide",
  defaultLogoScale: "logoScale",
  defaultLogoOffsetX: "logoOffsetX",
  defaultLogoOffsetY: "logoOffsetY",
  defaultBlurEnabled: "blurEnabled",
  defaultBlurIntensity: "blurIntensity",
  defaultBlurFade: "blurFade",
  defaultBlurDarkness: "blurDarkness",
  defaultTintStrength: "tintStrength",
  defaultTopShade: "topShade",
  defaultTopShadeHeight: "topShadeHeight",
  defaultGradientHeight: "gradientHeight",
  defaultTopBadgeScale: "topBadgeScale",
  defaultTopBadgeOffsetX: "topBadgeOffsetX",
  defaultTopBadgeOffsetY: "topBadgeOffsetY",
  defaultExtraBadgeScale: "extraBadgeScale",
  defaultExtraBadgeOffsetX: "extraBadgeOffsetX",
  defaultExtraBadgeOffsetY: "extraBadgeOffsetY",
  defaultGenreBadgeScale: "genreBadgeScale",
  defaultGenreBadgeOffsetX: "genreBadgeOffsetX",
  defaultGenreBadgeOffsetY: "genreBadgeOffsetY",
  defaultQualityBadgeScale: "qualityBadgeScale",
  defaultQualityBadgeOffsetX: "qualityBadgeOffsetX",
  defaultQualityBadgeOffsetY: "qualityBadgeOffsetY",
  defaultSeparateBadgeScale: "separateBadgeScale",
  defaultSeparateBadgeOffsetX: "separateBadgeOffsetX",
  defaultSeparateBadgeOffsetY: "separateBadgeOffsetY",
  // Per-ITEM corrections: part of the preset's own visual recipe, so the
  // landscape apply writes the snapshot value (built-ins carry `null` =
  // automatic). Without the mapping the profile kept the previous look's
  // corrections and the landscape poster stayed moved.
  defaultBadgeItemTransforms: "badgeItemTransforms",
  defaultNetworkLogoScale: "networkLogoScale",
  defaultNetworkLogoOffsetX: "networkLogoOffsetX",
  defaultNetworkLogoOffsetY: "networkLogoOffsetY",
}
