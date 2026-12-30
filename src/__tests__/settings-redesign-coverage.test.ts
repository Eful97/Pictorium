/**
 * Settings redesign: no setting gets lost on the way to the new panel.
 * Plan: docs/superpowers/plans/2026-12-27-settings-redesign.md
 *
 * Every saved value and every searchable entry names the page that will host
 * it. The saved values are checked by the type system: a key without a page
 * (or a page for a key that no longer exists) fails `npm run typecheck`.
 * The search index is plain data, so the test below checks it.
 */
import { describe, expect, it } from "vitest"
import type { LandscapeServerDefaults, ServerDefaults } from "@/lib/server-defaults"
import type { SettingsSessionValue } from "@/lib/settings-session"
import { GENERAL_PAGES, POSTER_PAGES, THUMBNAIL_PAGES, type SettingsPage } from "@/lib/settings-pages"
import { SETTINGS_SEARCH_INDEX } from "@/lib/settings-search-index"

type Page =
  | SettingsPage
  /** Edited by dragging on the poster, not on one page. */
  | "stage"
  /** Edited in the Catalogs view, outside the settings. */
  | "catalogsView"
  /** No control today either: kept as is, never shown. */
  | "noControl"

const SESSION_PAGES = {
  defaultPosterShape: "layout",
  defaultPosterLayout: "layout",
  defaultPosterLayoutOthers: "layout",
  defaultPosterFreshScope: "layout",
  defaultBadgeFont: "layout",
  defaultUppercaseTop: "layout",
  defaultBadgeOverflow: "layout",

  defaultDisableCleanPosters: "image",
  defaultDisableCleanBackdrops: "image",
  defaultPortraitBackdropFallback: "image",
  defaultImageQualityPortrait: "image",
  defaultImageQualityLandscape: "image",
  defaultImageQualityThumbnail: "thumbImage",
  defaultBlurEnabled: "image",
  defaultBlurIntensity: "image",
  defaultBlurFade: "image",
  defaultBlurDarkness: "image",
  defaultGradientHeight: "image",
  defaultTintStrength: "image",
  defaultTopShade: "image",
  defaultTopShadeHeight: "image",

  defaultLogoShadow: "title",
  defaultAutoWordmark: "title",
  defaultPortraitFitEnabled: "title",
  defaultLandscapeFitEnabled: "title",
  defaultLogoAnchor: "title",
  defaultLogoScale: "title",
  defaultLogoOffsetX: "title",
  defaultLogoOffsetY: "title",
  defaultLogoFrame: "title",
  defaultLogoFrameLandscape: "title",

  defaultRankingBadges: "ranking",
  defaultRankingBadgeStyle: "ranking",
  defaultRibbonEnabled: "ranking",
  defaultRibbonSide: "ranking",
  defaultRankTrend: "ranking",
  defaultRankTrendLandscape: "ranking",
  defaultTopBadgeAnchor: "ranking",
  defaultTopBadgeScale: "ranking",
  defaultTopBadgeOffsetX: "ranking",
  defaultTopBadgeOffsetY: "ranking",
  defaultRankFrame: "ranking",
  defaultRankFrameLandscape: "ranking",

  defaultExtraBadgeStyle: "labels",
  defaultAwardBadgeStyle: "labels",
  defaultSashOrder: "labels",
  defaultDisabledContentTags: "labels",
  defaultPreRelease: "labels",
  defaultPreEffects: "labels",
  defaultExtraBadgeAnchor: "labels",
  defaultExtraBadgeScale: "labels",
  defaultExtraBadgeOffsetX: "labels",
  defaultExtraBadgeOffsetY: "labels",
  defaultExtraFrame: "labels",
  defaultExtraFrameLandscape: "labels",

  defaultGlobalBadges: "genre",
  defaultBadgeGenre: "genre",
  defaultBadgeRating: "genre",
  defaultBadgeYear: "genre",
  defaultBadgeSecondGenre: "genre",
  defaultBadgeGenreShort: "genre",
  defaultBadgeSkipAnimationGenre: "genre",
  defaultTypeIcon: "genre",
  defaultTypeIconLandscape: "genre",
  defaultBadgeStyle: "genre",
  defaultGenreSeparator: "genre",
  defaultGenreStarTone: "genre",
  defaultUppercaseBottom: "genre",
  defaultGenreTopWhenFree: "genre",
  defaultBottomAnchor: "genre",
  defaultGenreBadgeScale: "genre",
  defaultGenreBadgeOffsetX: "genre",
  defaultGenreBadgeOffsetY: "genre",
  defaultGenreFrame: "genre",
  defaultGenreFrameLandscape: "genre",

  defaultSeparateRatings: "ratings",
  defaultSeparateRatingsStyle: "ratings",
  defaultSeparateNativeScale: "ratings",
  defaultSeparateRatingsMax: "ratings",
  defaultShowVoteCounts: "ratings",
  defaultSepColor: "ratings",
  defaultRatingSources: "ratings",
  defaultCustomRatings: "ratings",
  defaultCustomRatingEndpoint: "ratings",
  defaultSeparateAnchor: "ratings",
  defaultSeparateBadgeScale: "ratings",
  defaultSeparateBadgeOffsetX: "ratings",
  defaultSeparateBadgeOffsetY: "ratings",
  defaultSeparateFrame: "ratings",
  defaultSeparateFrameLandscape: "ratings",

  defaultBadgeQuality: "quality",
  defaultQualityBadgeStyle: "quality",
  defaultVideoFormats: "quality",
  defaultAgeBadge: "quality",
  defaultAgeBadgeStyle: "quality",
  defaultAgeCountry: "quality",
  defaultQualityAnchor: "quality",
  defaultQualityBadgeScale: "quality",
  defaultQualityBadgeOffsetX: "quality",
  defaultQualityBadgeOffsetY: "quality",
  defaultBadgeItemTransforms: "quality",
  defaultQualityFrame: "quality",
  defaultQualityFrameLandscape: "quality",
  defaultQualityFrameFresh: "quality",
  defaultQualityFrameCard: "quality",

  defaultNetworkLogo: "network",
  defaultNetworkLogoStyle: "network",
  defaultNetworkLogoFollowTitle: "network",
  defaultWatchProviders: "network",
  defaultWatchProvidersLandscape: "network",
  defaultWatchProvidersMax: "network",
  defaultWatchRegion: "network",
  defaultDisabledNetworks: "network",
  defaultNetworkLogoPosition: "network",
  defaultNetworkLogoScale: "network",
  defaultNetworkLogoOffsetX: "network",
  defaultNetworkLogoOffsetY: "network",
  defaultNetworkFrame: "network",
  defaultNetworkFrameLandscape: "network",
  defaultNetworkFrameFresh: "network",
  defaultNetworkFrameCard: "network",

  defaultEpisodeThumbnails: "thumbnails",
  defaultThumbnailLayout: "thumbnails",
  defaultThumbnailBadgeStyle: "thumbVote",
  defaultThumbnailVoteSource: "thumbVote",
  defaultThumbnailFillerBadge: "thumbFiller",
  defaultThumbnailFillerStyle: "thumbFiller",
  defaultThumbnailBlur: "thumbImage",
  defaultThumbnailAnchor: "thumbVote",
  defaultThumbnailOffsetX: "thumbVote",
  defaultThumbnailOffsetY: "thumbVote",
  defaultThumbnailBadgeScale: "thumbVote",
  defaultThumbnailStackFrame: "thumbVote",
  defaultThumbnailFillerFrame: "thumbFiller",

  defaultRegion: "language",
  defaultTitleLang: "language",
  defaultPreRegion2: "language",
  defaultDateFormat: "language",
  defaultEpisodeMetadataSource: "episodes",
  defaultPlotSource: "episodes",
  defaultAutoRotateClean: "rotation",
  defaultRotationIncludeNonClean: "rotation",
  defaultRotationIncludeOriginal: "rotation",
  defaultAutoRotateBackdrop: "rotation",
  defaultThumbnailRotation: "rotation",

  // The landscape profile and its clear list: its keys are listed below.
  landscape: "stage",
  landscapeReset: "stage",
  defaultFallbackGeometry: "stage",

  defaultBadgePresets: "noControl",
  defaultQualityGroupLayout: "quality",
  defaultCustomRatingApiKeyHeader: "noControl",
  defaultLogoAlign: "noControl",
} satisfies Record<keyof SettingsSessionValue, Page>

/** Session name of a server or landscape key (`badgeStyle` → `defaultBadgeStyle`). */
type Twin<K extends string> = K extends `default${string}` ? K : `default${Capitalize<K>}`
type WithoutTwin<T> = {
  [K in keyof T & string]: Twin<K> extends keyof SettingsSessionValue ? never : K
}[keyof T & string]

/** Saved on the server but not part of the settings draft, plus landscape-only keys. */
const OTHER_PAGES = {
  lang: "language",
  hideUnreleasedMovies: "catalogs",
  seasonalHalloweenKeywords: "catalogs",
  seasonalChristmasKeywords: "catalogs",
  catalogLayouts: "catalogsView",

  customCatalogs: "catalogsView",
  streamingSelections: "catalogsView",
  rankingSourceMovie: "catalogsView",
  rankingSourceSeries: "catalogsView",
  disabledCatalogIds: "catalogsView",
  homeDisabledCatalogIds: "catalogsView",
  catalogOrder: "catalogsView",
  catalogRenames: "catalogsView",
  catalogShowEmojis: "catalogsView",
  catalogShapes: "catalogsView",

  minQuality: "noControl",
  // Older single switch, replaced by the portrait and landscape ones.
  defaultLogoFitEnabled: "noControl",
} satisfies Record<
  Exclude<WithoutTwin<ServerDefaults> | WithoutTwin<LandscapeServerDefaults>, "landscape">,
  Page
>

describe("settings redesign: nothing gets lost", () => {
  it("sends every searchable entry to a page that exists", () => {
    const pages: string[] = [...POSTER_PAGES, ...THUMBNAIL_PAGES, ...GENERAL_PAGES].map((p) => p.id)
    expect(SETTINGS_SEARCH_INDEX.filter((entry) => !pages.includes(entry.page))).toEqual([])
  })

  it("keeps the values without a control to the known ones", () => {
    const pages: Record<string, Page> = { ...SESSION_PAGES, ...OTHER_PAGES }
    const hidden = Object.keys(pages).filter((key) => pages[key] === "noControl")
    expect(hidden.sort()).toEqual([
      "defaultBadgePresets",
      "defaultCustomRatingApiKeyHeader",
      "defaultLogoAlign",
      "defaultLogoFitEnabled",
      "minQuality",
    ])
  })
})
