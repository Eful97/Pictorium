import { effectiveMappingForShape, isPosterLayout, isPosterFreshScope, isPosterOtherLayout, isSceneLayout, DEFAULT_POSTER_FRESH_SCOPE, DEFAULT_POSTER_LAYOUT_OTHERS, type Mapping, type PosterLayout, type PosterFreshScope, type PosterOtherLayout, type PosterShape } from "./types"
import { isCardRankDisplayable } from "./card-layout-geometry"
import { isCardSkin } from "./card-layout-skins"
import type { LandscapeServerDefaults } from "./server-defaults"
import type { AgeBadgeStyle, AwardBadgeMode } from "./badge-styles"
import { DEFAULT_AWARD_BADGE_MODE, isAwardBadgeMode } from "./badge-styles"

/**
 * Effective shape default for the graphical poster layout (`land ?? flat`).
 * Matches the server `effectiveDefaultsForShape` rule for `posterLayout`:
 * in landscape a defined profile value wins, absent keys follow the flat.
 * Invalid flats fail closed to "standard" (same as the server resolver).
 */
export function effectiveShapeDefaultLayout(
  defaultPosterLayout: PosterLayout,
  landscape: LandscapeServerDefaults | null | undefined,
  shape: PosterShape,
): PosterLayout {
  const flat = isPosterLayout(defaultPosterLayout) ? defaultPosterLayout : "standard"
  if (shape !== "landscape") return flat
  const land = landscape?.posterLayout
  return isPosterLayout(land) ? land : flat
}

/**
 * Open/load resolution for the editor (no query/config at this layer:
 * those override at render). Precedence: effective mapping
 * (`mapping.landscape` > flat per key, via `effectiveMappingForShape`) >
 * effective shape default (`landscapeDefaults.posterLayout` > flat).
 * Matches the server `resolvePosterLayout` chain without query/config.
 */
export function resolveOpenPosterLayout(
  mapping: Mapping | null,
  shape: PosterShape,
  defaultPosterLayout: PosterLayout,
  landscape: LandscapeServerDefaults | null | undefined,
): PosterLayout {
  const eff = effectiveMappingForShape(mapping, shape)
  if (isPosterLayout(eff?.posterLayout)) return eff.posterLayout
  return effectiveShapeDefaultLayout(defaultPosterLayout, landscape, shape)
}

/**
 * Effective shape default for the Fresh apply scope (`land ?? flat`).
 * Matches the server `effectiveDefaultsForShape` rule for
 * `posterFreshScope`: in landscape a defined profile value wins, absent keys
 * follow the flat. Invalid flats fail closed to "ranked" (same as the server
 * resolver, the shared default).
 */
export function effectiveShapeDefaultFreshScope(
  defaultPosterFreshScope: PosterFreshScope,
  landscape: LandscapeServerDefaults | null | undefined,
  shape: PosterShape,
): PosterFreshScope {
  const flat = isPosterFreshScope(defaultPosterFreshScope) ? defaultPosterFreshScope : DEFAULT_POSTER_FRESH_SCOPE
  if (shape !== "landscape") return flat
  const land = landscape?.posterFreshScope
  return isPosterFreshScope(land) ? land : flat
}

/**
 * Open/load resolution for the editor scope (no query/config at this layer:
 * those override at render). Precedence: effective mapping
 * (`mapping.landscape` > flat per key, via `effectiveMappingForShape`) >
 * effective shape default (`landscapeDefaults.posterFreshScope` > flat).
 * Matches the server `resolvePosterFreshScope` chain without query/config.
 * The stored preference is kept even when Standard is selected, so switching
 * back to Fresh restores the choice.
 */
export function resolveOpenPosterFreshScope(
  mapping: Mapping | null,
  shape: PosterShape,
  defaultPosterFreshScope: PosterFreshScope,
  landscape: LandscapeServerDefaults | null | undefined,
): PosterFreshScope {
  const eff = effectiveMappingForShape(mapping, shape)
  if (isPosterFreshScope(eff?.posterFreshScope)) return eff.posterFreshScope
  return effectiveShapeDefaultFreshScope(defaultPosterFreshScope, landscape, shape)
}

/** Effective shape default for the layout of titles without a rank (`land ?? flat`). */
export function effectiveShapeDefaultLayoutOthers(
  defaultPosterLayoutOthers: PosterOtherLayout,
  landscape: LandscapeServerDefaults | null | undefined,
  shape: PosterShape,
): PosterOtherLayout {
  const land = shape === "landscape" ? landscape?.posterLayoutOthers : undefined
  if (isPosterOtherLayout(land)) return land
  return isPosterOtherLayout(defaultPosterLayoutOthers) ? defaultPosterLayoutOthers : DEFAULT_POSTER_LAYOUT_OTHERS
}

/** Open/load resolution for `posterLayoutOthers` (same chain as the layout). */
export function resolveOpenPosterLayoutOthers(
  mapping: Mapping | null,
  shape: PosterShape,
  defaultPosterLayoutOthers: PosterOtherLayout,
  landscape: LandscapeServerDefaults | null | undefined,
): PosterOtherLayout {
  const eff = effectiveMappingForShape(mapping, shape)
  if (isPosterOtherLayout(eff?.posterLayoutOthers)) return eff.posterLayoutOthers
  return effectiveShapeDefaultLayoutOthers(defaultPosterLayoutOthers, landscape, shape)
}

/**
 * Layout actually painted for ONE title (client-safe, shared with the
 * renderer). `layout` serves titles with a displayable rank (1..100, Card
 * 1..20); any other title gets `others`. Legacy scope "all" keeps `layout` on
 * every title.
 */
export function effectivePosterLayout(
  layout: string | null | undefined,
  scope: string | null | undefined,
  others: string | null | undefined,
  displayedRank: number | null | undefined,
): PosterLayout {
  const main = isPosterLayout(layout) ? layout : "standard"
  if (scope === "all" && main !== "standard") return main
  const ranked = isCardSkin(main)
    ? isCardRankDisplayable(displayedRank)
    : typeof displayedRank === "number" && Number.isInteger(displayedRank) && displayedRank >= 1 && displayedRank <= 100
  if (ranked) return main
  return isPosterOtherLayout(others) ? others : DEFAULT_POSTER_LAYOUT_OTHERS
}

/**
 * Effective shape default for the age certification trio (`land ?? flat`).
 * Matches the server `effectiveDefaultsForShape` rule for `ageBadge` /
 * `ageCountry` / `ageBadgeStyle`: in landscape a defined profile value wins,
 * absent/null keys follow the portrait flat. Open-title preview and template
 * (no per-title age state) resolve through here per editing shape; the
 * emitted query values are normalized downstream by the production builders
 * (`buildPreviewUrl` / `buildUrlPattern`) and the server
 * (`resolveAgeBadgeRequest`) exactly like the defaults preview.
 */
export function effectiveShapeDefaultAge(
  defaultAgeBadge: boolean,
  defaultAgeCountry: string,
  defaultAgeBadgeStyle: AgeBadgeStyle,
  landscape: LandscapeServerDefaults | null | undefined,
  shape: PosterShape,
): { ageBadge: boolean; ageCountry: string; ageBadgeStyle: AgeBadgeStyle } {
  if (shape !== "landscape") return { ageBadge: defaultAgeBadge, ageCountry: defaultAgeCountry, ageBadgeStyle: defaultAgeBadgeStyle }
  return {
    ageBadge: landscape?.ageBadge ?? defaultAgeBadge,
    ageCountry: landscape?.ageCountry ?? defaultAgeCountry,
    ageBadgeStyle: landscape?.ageBadgeStyle ?? defaultAgeBadgeStyle,
  }
}

/**
 * Effective shape default for the award top-badge mode (`land ?? flat`,
 * fail-closed on the historic textual `badge`). Same rule as the server
 * `resolveAwardBadgeStyle` effective-defaults level.
 */
export function effectiveShapeDefaultAwardMode(
  defaultAwardBadgeStyle: AwardBadgeMode,
  landscape: LandscapeServerDefaults | null | undefined,
  shape: PosterShape,
): AwardBadgeMode {
  const land = shape === "landscape" ? landscape?.awardBadgeStyle : undefined
  return isAwardBadgeMode(land) ? land : (isAwardBadgeMode(defaultAwardBadgeStyle) ? defaultAwardBadgeStyle : DEFAULT_AWARD_BADGE_MODE)
}

/** At least one kind of title is painted by a scene layout (UI hints). */
export function isAnySceneLayout(layout: unknown, others: unknown): boolean {
  return isSceneLayout(layout) || isSceneLayout(others)
}

/**
 * Every title is painted by a scene layout: badge styles, positions and sizes
 * have no effect anywhere, so their controls step aside.
 */
export function isOnlySceneLayouts(layout: unknown, others: unknown): boolean {
  return isSceneLayout(layout) && isSceneLayout(others)
}
