import { DEFAULT_SASH_ORDER } from "./badge-priority"
import { DEFAULT_POSTER_FRESH_SCOPE, DEFAULT_POSTER_LAYOUT, type PosterLayout } from "./types"
import { visualPresetValuesSchema, type VisualPresetValues } from "./visual-presets"

/**
 * Guided preset builder: every answer is a patch of existing preset keys
 * (no new render parameter, so no client/server sync). Add a question here
 * and it shows up in the wizard; the pure builder below stays the only place
 * that knows which key an answer writes.
 */

export type WizardQuestionId = "rank" | "extra" | "year" | "rate" | "qual" | "age" | "net"
export type WizardRate = "compact" | "separate" | "none"
/** Families that offer a style choice right after a positive answer. */
export type WizardStyleFamily = "rank" | "extra" | "rateCompact" | "rateSeparate" | "qual" | "age"

export interface WizardAnswers {
  rank: boolean
  extra: boolean
  year: boolean
  rate: WizardRate
  qual: boolean
  age: boolean
  net: boolean
  /** Chosen style per family; absent = keep the current style. */
  styles: Partial<Record<WizardStyleFamily, string>>
  /** Ranking ribbon (Nastro) state, owned by the ranking style picker; absent = keep. */
  ribbonEnabled?: boolean
  ribbonSide?: "left" | "right"
  /** Ranking presentation: standard (Nastro/Numero/Badge), Fresh or a Card skin; absent = standard. */
  posterLayout?: PosterLayout
}

/** Everything off: the wizard starts from a bare poster and badges appear as they are answered. */
export const DEFAULT_WIZARD_ANSWERS: WizardAnswers = {
  rank: false, extra: false, year: false, rate: "none", qual: false, age: false, net: false, styles: {},
}

/** Badge switches forced off before the answers apply (genre, type icon, providers have no question). */
const WIZARD_BARE_BASE = {
  defaultGlobalBadges: false, defaultRankingBadges: false, defaultBadgeGenre: false, defaultBadgeYear: false,
  defaultBadgeRating: false, defaultBadgeQuality: false, defaultSeparateRatings: false, defaultAgeBadge: false,
  defaultPreRelease: false, defaultNetworkLogo: false, defaultTypeIcon: false, defaultWatchProviders: false,
  // Ranking picker offers Nastro/Numero/Badge only: a Fresh/Card default layout would ignore those styles.
  defaultPosterLayout: DEFAULT_POSTER_LAYOUT, defaultPosterFreshScope: DEFAULT_POSTER_FRESH_SCOPE,
} as const

/** Full flow (toolbar) and short flow (first setup: no style sub-steps). */
export const WIZARD_FULL_QUESTIONS: readonly WizardQuestionId[] = ["rank", "extra", "year", "rate", "qual", "age", "net"]
export const WIZARD_SHORT_QUESTIONS: readonly WizardQuestionId[] = ["rank", "extra", "rate", "qual"]

/** Question -> style family asked after a positive answer (rate depends on the answer). */
export function styleFamilyFor(q: WizardQuestionId, a: WizardAnswers): WizardStyleFamily | null {
  switch (q) {
    case "rank": return a.rank ? "rank" : null
    case "extra": return a.extra ? "extra" : null
    case "rate": return a.rate === "compact" ? "rateCompact" : a.rate === "separate" ? "rateSeparate" : null
    case "qual": return a.qual ? "qual" : null
    case "age": return a.age ? "age" : null
    default: return null
  }
}

/**
 * Applies the answers on top of `base` (the current look) and validates the
 * result against the preset schema, so the output is always a storable preset.
 * Landscape profile and every key not owned by a question stay untouched.
 */
export function buildWizardValues(base: VisualPresetValues, a: WizardAnswers): VisualPresetValues {
  const st = a.styles
  const patch: Record<string, unknown> = {
    ...WIZARD_BARE_BASE,
    defaultGlobalBadges: a.rank || a.extra || a.year || a.rate !== "none" || a.qual || a.age,
    defaultRankingBadges: a.rank,
    defaultPreRelease: a.extra,
    defaultBadgeYear: a.year,
    defaultBadgeRating: a.rate !== "none",
    defaultSeparateRatings: a.rate === "separate",
    defaultBadgeQuality: a.qual,
    defaultAgeBadge: a.age,
    defaultNetworkLogo: a.net,
    // Top badge buckets: rank follows the ranking answer, upcoming/new/award/extra follow the extra answer.
    defaultSashOrder: DEFAULT_SASH_ORDER.filter((b) => (b === "rank" ? a.rank : a.extra)),
  }
  if (a.rank && st.rank) patch.defaultRankingBadgeStyle = st.rank
  if (a.rank && a.posterLayout) {
    patch.defaultPosterLayout = a.posterLayout
    // Same one-way reset the Badge tab applies when switching to Fresh.
    if (a.posterLayout === "fresh") Object.assign(patch, { defaultGenreBadgeOffsetX: 0, defaultGenreBadgeOffsetY: 0, defaultLogoOffsetX: null, defaultLogoOffsetY: null })
  }
  if (a.rank && a.ribbonEnabled !== undefined) patch.defaultRibbonEnabled = a.ribbonEnabled
  if (a.rank && a.ribbonSide) patch.defaultRibbonSide = a.ribbonSide
  if (a.extra && st.extra) patch.defaultExtraBadgeStyle = st.extra
  if (a.rate === "compact" && st.rateCompact) patch.defaultBadgeStyle = st.rateCompact
  if (a.rate === "separate" && st.rateSeparate) patch.defaultSeparateRatingsStyle = st.rateSeparate
  if (a.qual && st.qual) patch.defaultQualityBadgeStyle = st.qual
  if (a.age && st.age) patch.defaultAgeBadgeStyle = st.age
  return visualPresetValuesSchema.parse({ ...base, ...patch })
}
