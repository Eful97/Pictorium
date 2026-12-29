/**
 * Editor redesign: no per-title value gets lost on the way to the new editor.
 * Plan: docs/superpowers/plans/2026-12-27-editor-redesign.md
 *
 * Every value saved for a title names the page that will host it. The type
 * system does the check: a saved value without a page (or a page for a value
 * that no longer exists) fails `npm run typecheck`. It proves the assignment,
 * not that the control is on screen: each step adds that for its own page.
 */
import { describe, expect, it } from "vitest"
import type { FrameFields, LandFrameFields, VariantFrameFields } from "@/lib/badge-frame"
import { EDITOR_BADGE_PARTS, EDITOR_TOOLS, type EditorPage } from "@/lib/editor-pages"
import type { LandscapeSettings, Mapping } from "@/lib/types"

type Place =
  | EditorPage
  /** The bar at the top (save, remove) or the one below the poster (format). */
  | "bar"
  /** The enlarged poster: single badges. */
  | "enlarged"
  /** Written by the app from the title or from another choice: no control of its own. */
  | "automatic"
  /** No control in the editor today either: kept as saved. */
  | "noControl"

/** Frames follow their part: they are drawn on the enlarged poster and removed from the page of the part. */
type Frames = keyof FrameFields | keyof LandFrameFields | keyof VariantFrameFields

const PLACES = {
  posterLayout: "layout",
  posterFreshScope: "layout",
  posterLayoutOthers: "layout",
  badgeFont: "layout",
  seasonalTheme: "layout",

  posterPath: "image",
  customPosterUrl: "image",
  customBackdropUrl: "image",
  portraitBackdropPath: "image",
  backdropPath: "image",
  backdropLanguage: "image",
  autoRotateClean: "image",
  autoRotateBackdrop: "image",
  rotationIncludeNonClean: "image",
  rotationIncludeOriginal: "image",
  cleanPosters: "image",
  rotationNonCleanPosters: "image",
  cleanBackdrops: "image",
  excludedPosters: "image",
  excludedBackdrops: "image",
  gradientHeight: "image",
  blurEnabled: "image",
  blurIntensity: "image",
  blurFade: "image",
  blurDarkness: "image",
  tintStrength: "image",
  topShade: "image",
  topShadeHeight: "image",

  logoPath: "title",
  logoDisabled: "title",
  logoText: "title",
  logoFont: "title",
  logoScale: "title",
  logoOffsetX: "title",
  logoOffsetY: "title",
  logoAnchor: "title",

  rankingBadges: "ranking",
  rankingBadgeStyle: "ranking",
  ribbonEnabled: "ranking",
  topBadgeAnchor: "ranking",
  topBadgeScale: "ranking",
  topBadgeOffsetX: "ranking",
  topBadgeOffsetY: "ranking",

  customBadge: "labels",
  extraBadgeStyle: "labels",
  awardBadgeStyle: "labels",
  extraBadgeAnchor: "labels",
  extraBadgeScale: "labels",
  extraBadgeOffsetX: "labels",
  extraBadgeOffsetY: "labels",

  showBadges: "genre",
  badgeGenre: "genre",
  badgeYear: "genre",
  badgeRating: "genre",
  badgeStyle: "genre",
  bottomAnchor: "genre",
  genreBadgeScale: "genre",
  genreBadgeOffsetX: "genre",
  genreBadgeOffsetY: "genre",

  ratingSources: "ratings",
  separateRatingsMax: "ratings",
  separateRatings: "ratings",
  separateRatingsStyle: "ratings",
  customRatings: "ratings",
  separateAnchor: "ratings",
  separateBadgeScale: "ratings",
  separateBadgeOffsetX: "ratings",
  separateBadgeOffsetY: "ratings",

  badgeQuality: "quality",
  qualityBadgeStyle: "quality",
  videoFormats: "quality",
  ageBadge: "quality",
  ageCountry: "quality",
  ageBadgeStyle: "quality",
  qualityAnchor: "quality",
  qualityBadgeScale: "quality",
  qualityBadgeOffsetX: "quality",
  qualityBadgeOffsetY: "quality",

  networkLogo: "network",
  networkLogoStyle: "network",
  networkLogoPosition: "network",
  networkLogoFollowTitle: "network",
  networkLogoScale: "network",
  networkLogoOffsetX: "network",
  networkLogoOffsetY: "network",

  accentColor: "colors",
  accentColorTop: "colors",

  customPlot: "plot",

  episodeGroupId: "seasons",
  episodeThumbnailStills: "seasons",
  thumbnailRotation: "seasons",

  badgeItemTransforms: "enlarged",
  posterShape: "bar",
  landscape: "bar",

  tmdbId: "automatic",
  mediaType: "automatic",
  title: "automatic",
  originalPosterPath: "automatic",
  language: "automatic",
  updatedAt: "automatic",
  genreName: "automatic",
  voteAverage: "automatic",
  trendRank: "automatic",
  trendPeriod: "automatic",
  tvType: "automatic",
  tvStatus: "automatic",
  badgeExtra: "automatic",
  badgeRank: "automatic",
  badgeLabel: "automatic",
  animeRank: "automatic",
  badgePresetId: "automatic",
  badgePresetRev: "automatic",
  badgePresets: "automatic",
  badgePresetFollows: "automatic",
  releaseDate: "automatic",
  firstAirDate: "automatic",
  imdbId: "automatic",
  wikidataId: "automatic",
  cleanPosterIndex: "automatic",
  cleanPosterUpdatedAt: "automatic",
  rotationOriginalLanguage: "automatic",
  rotationPosterLanguages: "automatic",
  cleanBackdropIndex: "automatic",
  cleanBackdropUpdatedAt: "automatic",
  networkLogoPath: "automatic",
  networkLogoName: "automatic",
  defaultBadgeStyle: "automatic",
  defaultRankingBadgeStyle: "automatic",
  bestFitScore: "automatic",
  bestFitReasons: "automatic",

  backdropScale: "noControl",
  backdropOffsetX: "noControl",
  backdropOffsetY: "noControl",
  ribbonSide: "noControl",
  qualityGroupLayout: "quality",
} satisfies Record<Exclude<keyof Mapping | keyof LandscapeSettings, Frames>, Place>

describe("editor redesign: nothing gets lost", () => {
  it("gives every page at least one saved value", () => {
    const used = new Set<string>(Object.values(PLACES))
    const pages = [...EDITOR_TOOLS.filter((p) => p.id !== "badges"), ...EDITOR_BADGE_PARTS].map((p) => p.id)
    expect([...pages, "colors"].filter((id) => !used.has(id))).toEqual([])
  })

  it("lists the badge parts in the order of the settings", () => {
    expect(EDITOR_BADGE_PARTS.map((p) => p.id)).toEqual(["ranking", "labels", "genre", "ratings", "quality", "network"])
  })

  it("keeps the values without a control to the known ones", () => {
    const places: Record<string, Place> = PLACES
    expect(Object.keys(places).filter((key) => places[key] === "noControl").sort()).toEqual([
      "backdropOffsetX",
      "backdropOffsetY",
      "backdropScale",
      "ribbonSide",
    ])
  })
})
