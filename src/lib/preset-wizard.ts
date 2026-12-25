import { DEFAULT_SASH_ORDER } from "./badge-priority"
import { PRE_EFFECTS_ALL } from "./pre-effects"
import { DEFAULT_POSTER_FRESH_SCOPE, DEFAULT_POSTER_LAYOUT, isSceneLayout, type PosterLayout, type PosterOtherLayout } from "./types"
import { visualPresetValuesSchema, type VisualPresetValues } from "./visual-presets"

/**
 * Guided preset builder: every answer is a patch of existing preset keys
 * (no new render parameter, so no client/server sync). Add a question here
 * and it shows up in the wizard; the pure builder below stays the only place
 * that knows which key an answer writes.
 */

/** `rate` is yes/no; `rateMode` (average vs per source) and `rateSources` follow only after a yes. */
export type WizardQuestionId =
  | "rank" | "layout" | "atmo" | "extra" | "pre" | "genre" | "year" | "rate" | "rateMode" | "rateSources"
  | "qual" | "age" | "net" | "type"
export type WizardRate = "compact" | "separate" | "none"
/** Network logo and watch providers share one poster slot (providers win): one choice, never both. */
export type WizardNet = "none" | "network" | "watch"
export type WizardAtmo = "clean" | "soft" | "cinema"

/** Overall look: bundles of the blur/gradient keys (values from the ready Lite, Glass and Cinema presets). */
export const WIZARD_ATMOSPHERES: Record<WizardAtmo, Partial<VisualPresetValues>> = {
  clean: { defaultBlurEnabled: false, defaultBlurIntensity: 20, defaultBlurFade: 50, defaultBlurDarkness: 30, defaultTintStrength: 0, defaultGradientHeight: 25, defaultTopShade: 30, defaultTopShadeHeight: 25 },
  soft: { defaultBlurEnabled: true, defaultBlurIntensity: 50, defaultBlurFade: 60, defaultBlurDarkness: 40, defaultTintStrength: 40, defaultGradientHeight: 40, defaultTopShade: 50, defaultTopShadeHeight: 25 },
  cinema: { defaultBlurEnabled: true, defaultBlurIntensity: 1, defaultBlurFade: 100, defaultBlurDarkness: 85, defaultTintStrength: 0, defaultGradientHeight: 45, defaultTopShade: 70, defaultTopShadeHeight: 30 },
}
/** Families that offer a style choice right after a positive answer. */
export type WizardStyleFamily = "rank" | "extra" | "rateCompact" | "rateSeparate" | "qual" | "age" | "net"

export interface WizardAnswers {
  /** Absent = keep the current look / position / sources. */
  atmo?: WizardAtmo
  sources?: string[]
  type: boolean
  rank: boolean
  extra: boolean
  /** Pre-digital effect (veil + "coming soon" ribbon on movies still in theaters). */
  pre: boolean
  /** Effect parts (`prefx`: b/g/l subset); absent = all. Only used with `pre`. */
  preEffects?: string
  genre: boolean
  year: boolean
  rate: WizardRate
  qual: boolean
  age: boolean
  net: WizardNet
  /** Chosen style per family; absent = keep the current style. */
  styles: Partial<Record<WizardStyleFamily, string>>
  /** Ranking ribbon (Nastro) state, owned by the ranking style picker; absent = keep. */
  ribbonEnabled?: boolean
  ribbonSide?: "left" | "right"
  /** Layout of ranked titles; absent = standard. Only used with `rank`. */
  posterLayout?: PosterLayout
  /** Layout of every other title (all of them without `rank`); absent = standard. */
  posterLayoutOthers?: PosterOtherLayout
}

/** Everything off: the wizard starts from a bare poster and badges appear as they are answered. */
export const DEFAULT_WIZARD_ANSWERS: WizardAnswers = {
  rank: false, extra: false, pre: false, genre: false, year: false, rate: "none", qual: false, age: false, net: "none", type: false, styles: {},
}

/** Badge switches forced off before the answers apply. */
const WIZARD_BARE_BASE = {
  defaultGlobalBadges: false, defaultRankingBadges: false, defaultBadgeGenre: false, defaultBadgeYear: false,
  defaultBadgeRating: false, defaultBadgeQuality: false, defaultSeparateRatings: false, defaultAgeBadge: false,
  defaultPreRelease: false, defaultNetworkLogo: false, defaultTypeIcon: false, defaultWatchProviders: false,
  defaultPosterLayout: DEFAULT_POSTER_LAYOUT, defaultPosterFreshScope: DEFAULT_POSTER_FRESH_SCOPE, defaultPosterLayoutOthers: "standard",
  defaultPreEffects: PRE_EFFECTS_ALL,
  // Title and bottom row always centered at the bottom.
  defaultLogoAnchor: "auto", defaultBottomAnchor: "auto",
} as const

/** Full flow (toolbar) and short flow (first setup: no style sub-steps). */
export const WIZARD_FULL_QUESTIONS: readonly WizardQuestionId[] = [
  "rank", "layout", "atmo", "extra", "genre", "year", "rate", "rateMode", "rateSources", "qual", "age", "net", "type", "pre",
]
export const WIZARD_SHORT_QUESTIONS: readonly WizardQuestionId[] = ["rank", "layout", "atmo", "extra", "genre", "year", "rate", "rateMode", "qual", "pre"]

/** Layouts these answers put on posters: ranked titles count only with the ranking on. */
export function usedLayouts(a: WizardAnswers): readonly PosterLayout[] {
  const others = a.posterLayoutOthers ?? "standard"
  return a.rank ? [a.posterLayout ?? "standard", others] : [others]
}

/**
 * Questions actually asked with these answers: rating follow-ups only after a yes to ratings, blur and
 * type icon only when some title keeps a layout that draws them (the scene layouts do not).
 */
export function activeQuestions(flow: readonly WizardQuestionId[], a: WizardAnswers): WizardQuestionId[] {
  const allScenes = usedLayouts(a).every(isSceneLayout)
  return flow.filter((q) => {
    if (q === "rateMode" || q === "rateSources") return a.rate !== "none"
    return (q !== "atmo" && q !== "type") || !allScenes
  })
}

/** Question -> style families asked, in order, after a positive answer.
 * Genre, year and compact rating share one badge: its style is asked once, when its content is final
 * (after the rating mode, or right after a no to ratings), so the preview shows the real badge.
 * Only Standard can be styled: under any other layout there is nothing to choose. */
export function styleFamiliesFor(q: WizardQuestionId, a: WizardAnswers): WizardStyleFamily[] {
  if (!usedLayouts(a).includes("standard")) return []
  const shared: WizardStyleFamily[] = a.genre || a.year || a.rate === "compact" ? ["rateCompact"] : []
  switch (q) {
    case "layout": return a.rank && (a.posterLayout ?? "standard") === "standard" ? ["rank"] : []
    // An extra badge takes the place of the rank, so it is always painted by the fallback layout.
    case "extra": return a.extra && (a.posterLayoutOthers ?? "standard") === "standard" ? ["extra"] : []
    case "rate": return a.rate === "none" ? shared : []
    case "rateMode": return a.rate === "none" ? [] : a.rate === "separate" ? [...shared, "rateSeparate"] : shared
    case "qual": return a.qual ? ["qual"] : []
    case "age": return a.age ? ["age"] : []
    case "net": return a.net === "network" ? ["net"] : []
    default: return []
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
    defaultGlobalBadges: a.rank || a.extra || a.genre || a.year || a.rate !== "none" || a.qual || a.age,
    // Master of the whole top slot: extras need it too (the rank itself follows the sash order below).
    defaultRankingBadges: a.rank || a.extra,
    defaultPreRelease: a.pre,
    ...(a.pre && a.preEffects ? { defaultPreEffects: a.preEffects } : {}),
    defaultBadgeGenre: a.genre,
    defaultBadgeYear: a.year,
    defaultBadgeRating: a.rate !== "none",
    defaultSeparateRatings: a.rate === "separate",
    defaultBadgeQuality: a.qual,
    defaultAgeBadge: a.age,
    defaultNetworkLogo: a.net === "network",
    defaultWatchProviders: a.net === "watch",
    defaultTypeIcon: a.type,
    ...(a.atmo ? WIZARD_ATMOSPHERES[a.atmo] : {}),
    ...(a.rate !== "none" && a.sources?.length ? { defaultRatingSources: a.sources } : {}),
    // Top badge buckets: rank follows the ranking answer, upcoming/new/award/extra follow the extra answer.
    defaultSashOrder: DEFAULT_SASH_ORDER.filter((b) => (b === "rank" ? a.rank : a.extra)),
  }
  if (a.rank && st.rank) patch.defaultRankingBadgeStyle = st.rank
  const others = a.posterLayoutOthers ?? "standard"
  patch.defaultPosterLayoutOthers = others
  patch.defaultPosterLayout = a.rank ? a.posterLayout ?? "standard" : others
  // Same one-way reset the Badge tab applies when switching to Fresh.
  if (usedLayouts(a).includes("fresh")) {
    Object.assign(patch, { defaultGenreBadgeOffsetX: 0, defaultGenreBadgeOffsetY: 0, defaultLogoOffsetX: null, defaultLogoOffsetY: null })
  }
  if (a.rank && a.ribbonEnabled !== undefined) patch.defaultRibbonEnabled = a.ribbonEnabled
  if (a.rank && a.ribbonSide) patch.defaultRibbonSide = a.ribbonSide
  if (a.extra && st.extra) patch.defaultExtraBadgeStyle = st.extra
  if ((a.genre || a.year || a.rate === "compact") && st.rateCompact) patch.defaultBadgeStyle = st.rateCompact
  if (a.rate === "separate" && st.rateSeparate) patch.defaultSeparateRatingsStyle = st.rateSeparate
  if (a.qual && st.qual) patch.defaultQualityBadgeStyle = st.qual
  if (a.age && st.age) patch.defaultAgeBadgeStyle = st.age
  if (a.net === "network" && st.net) patch.defaultNetworkLogoStyle = st.net
  return visualPresetValuesSchema.parse({ ...base, ...patch })
}
