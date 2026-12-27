/**
 * Demonstration badge data for the Settings defaults preview.
 *
 * Preview-only samples: they fill badge slots the chosen demo title leaves
 * empty, and demo every ENABLED A/V mark, so the user sees each style. Real
 * data always wins where it exists — samples only fill gaps or add the enabled
 * marks on top (formats union), never override a real value. Toggles and
 * styles keep gating the render downstream.
 *
 * Server-side only in effect: the route applies these after the existing
 * preview auth/downgrade check, and only with `preview=1` plus the explicit
 * `demosamples=1` flag (emitted solely by `buildDefaultsPreviewUrl`). No new
 * upstream fetch, no key usage, no mapping writes, no cache writes for
 * previews. Pure module: no side effects (its only imports are the pure AV
 * format list and the client-safe quality-mark registry, reused instead of
 * second copies).
 */
import { KNOWN_VIDEO_FORMATS } from "./av-specs"
import { isQualityMarkId } from "./quality-badge-pack"

/** Query flag enabling demo samples (Settings preview builder only). */
export const DEMOSAMPLES_FLAG = "demosamples"

/** Preview-only (needs `demosamples=1`): show a sample award on the demo title. */
export const AWARD_SAMPLE_FLAG = "awardsample"

/** Sample award: a canonical `AWARD_BADGE_KEYS` entry (every mode has a mark for it). */
export const DEMO_SAMPLE_AWARD = "Oscar" as const

/** Sample trend rank shown when the title is in no chart. */
export const DEMO_SAMPLE_RANK = 11

/** Sample streaming tier shown when no offers resolve (top tier: it always
 *  passes the `qmin` minimum-quality gate). */
export const DEMO_SAMPLE_QUALITY = "4K" as const

/** Sample network shown when no network/company data resolves. The name
 *  matches a brand SVG already bundled in `public/networks/` (zero network
 *  fetch, real icon asset). */
export const DEMO_SAMPLE_NETWORK = { name: "Netflix", logoPath: null } as const

/** Sample genre shown only when TMDB details provide none. */
export const DEMO_SAMPLE_GENRE = "Avventura"

/**
 * Sample age label shown only when the title resolves no certification for the
 * selected country. Style demo only (never a claim about the title), and kept
 * inside the real label charset so it renders exactly like a genuine one.
 */
export const DEMO_SAMPLE_AGE_LABEL = "12"

/** Sample release dates used only when details provide none (fixed past
 *  dates: no upcoming/new side effects, deterministic output). */
export const DEMO_SAMPLE_MOVIE_DATE = "2009-12-10"
export const DEMO_SAMPLE_TV_DATE = "2017-05-02"

/**
 * Sample provider ratings on the /10 scale used by aggregated sources
 * (percent-family sources render as `value * 10`, same as real data).
 * Only the user-selected sources are ever filled.
 */
export const DEMO_SAMPLE_RATING_SOURCES: Readonly<Record<string, number>> = {
  imdb: 8.2,
  tmdb: 7.6,
  mdblist: 7.9,
  tomatoes: 8.8,
  popcorntime: 9.1,
  letterboxd: 8.0,
  metacritic: 7.5,
  metacriticuser: 7.8,
  trakt: 8.0,
  simkl: 7.7,
  filmweb: 7.4,
  filmwebcritics: 7.0,
  rogerebert: 8.0,
  mal: 8.1,
  anilist: 8.0,
  kitsu: 8.3,
}

/** Fallback sample for a selected source without a curated value. */
export const DEMO_SAMPLE_RATING_DEFAULT = 7.5

export interface DemoSampledRatings {
  votes?: Record<string, number>
  sources: Record<string, number>
  average: number
  count: number
}

/**
 * Merge real aggregated ratings with samples for the MISSING requested
 * sources only (absent keys — real scores, including 0, are never touched).
 * Average mirrors the fetch rule exactly: imdb+tmdb when present (typeof
 * number check included), otherwise all values. Returns the input untouched
 * when nothing is missing, null when nothing is renderable.
 */
export function mergeDemoSampleRatings(
  aggregated: { sources: Record<string, number>; average: number; count: number; votes?: Record<string, number> } | null | undefined,
  requestedSources: readonly string[],
): DemoSampledRatings | null {
  const sources: Record<string, number> = { ...(aggregated?.sources ?? {}) }
  let filled = false
  for (const raw of requestedSources) {
    const src = raw.trim().toLowerCase()
    if (!src || sources[src] !== undefined) continue
    const curated = DEMO_SAMPLE_RATING_SOURCES[src]
    sources[src] = typeof curated === "number" ? curated : DEMO_SAMPLE_RATING_DEFAULT
    filled = true
  }
  if (!filled) {
    if (!aggregated || Object.keys(aggregated.sources).length === 0) return null
    return { ...aggregated, sources: { ...aggregated.sources } }
  }
  const values = Object.values(sources)
  if (values.length === 0) return null
  const reference = [sources.imdb, sources.tmdb].filter((v): v is number => typeof v === "number")
  const pool = reference.length > 0 ? reference : values
  const average = pool.reduce((a, b) => a + b, 0) / pool.length
  return { sources, average, count: values.length, ...(aggregated?.votes ? { votes: { ...aggregated.votes } } : {}) }
}

/**
 * Neutral style sample (preset thumbnails), accepted on an effective preview
 * WITH demo samples. Every badge value is fixed (genre/year/rating/rank/
 * network/quality/age) and no badge data is fetched.
 * - `sample=neutral` (Preset tab, community page, wizard): bundled neutral
 *   base and Pictorium logo, zero TMDB calls or image downloads.
 * - `sample=title` (per-title preset chooser): artwork of the requested title;
 *   without a TMDB key it falls back to the neutral artwork.
 */
export const NEUTRAL_SAMPLE_FLAG = "sample"
export const NEUTRAL_SAMPLE_VALUE = "neutral"
export const NEUTRAL_SAMPLE_TITLE_VALUE = "title"
export const NEUTRAL_SAMPLE_GENRE = "Drama"
export const NEUTRAL_SAMPLE_MOVIE_DATE = "2026-01-01"
export const NEUTRAL_SAMPLE_TV_DATE = "2026-01-01"
export const NEUTRAL_SAMPLE_RATING = 8.0

/** Accepted only together with an accepted demo-samples request. */
export function isNeutralSampleRequest(input: {
  demoSamples: boolean
  flag: string | null | undefined
}): boolean {
  return input.demoSamples === true && (input.flag === NEUTRAL_SAMPLE_VALUE || input.flag === NEUTRAL_SAMPLE_TITLE_VALUE)
}

/** Every requested source at the fixed neutral rating (same shape as the fetch). */
export function neutralSampleRatings(requestedSources: readonly string[]): DemoSampledRatings {
  const sources: Record<string, number> = {}
  for (const raw of requestedSources) {
    const src = raw.trim().toLowerCase()
    if (src) sources[src] = NEUTRAL_SAMPLE_RATING
  }
  const count = Object.keys(sources).length
  return { sources, average: count > 0 ? NEUTRAL_SAMPLE_RATING : 0, count }
}

/**
 * Accepted demo-samples request: effective preview (post downgrade) plus the
 * explicit flag at exactly "1". Anything else (absent, garbage, non-preview)
 * renders the genuine data path.
 */
export function isDemoSamplesRequest(input: {
  isPreview: boolean
  flag: string | null | undefined
}): boolean {
  return input.isPreview === true && input.flag === "1"
}

/**
 * Sample A/V marks for the Settings demo preview: every ENABLED mark is
 * demoed so its style stays visible even when the title's real spec is only
 * partial. The ENABLED selection is the only gate (`formats=none` = nothing
 * enabled → no marks; a restricted list = exactly that list; no restriction =
 * every known format) and it applies to the real specs too: a mark the user
 * turned off is never resurrected.
 *
 * Real specs are kept, never replaced — the result is the real marks first,
 * then the remaining enabled ones. Mutual exclusions (HDR10+ over plain HDR)
 * and the merged Dolby Vision + Atmos lockup stay where they belong, in the
 * single renderer, which normalizes the list it is given.
 */
export function sampleDemoVideoFormats(
  realFormats: readonly string[],
  enabled: readonly string[] | null | undefined,
): string[] {
  // No explicit selection = the historic built-in set. Pack marks demo only
  // when the operator/user actually selected them (never invented by the
  // sample, same rule as the real render path).
  const selection = (enabled == null ? KNOWN_VIDEO_FORMATS : enabled).filter(isQualityMarkId)
  const allowed = new Set(selection)
  const sampled: string[] = []
  for (const format of [...realFormats, ...selection]) {
    if (!allowed.has(format) || sampled.includes(format)) continue
    sampled.push(format)
  }
  return sampled
}

/**
 * Synthetic aggregated ratings for the requested sources only (same shape as
 * `fetchAggregatedRating`, same downstream path: average upgrade, custom row,
 * separate column). Average mirrors the fetch rule: imdb+tmdb when present,
 * otherwise all sampled values.
 */
export function sampleAggregatedRatings(requestedSources: readonly string[]): DemoSampledRatings {
  return (
    mergeDemoSampleRatings(null, requestedSources) ?? { sources: {}, average: 0, count: 0 }
  )
}
