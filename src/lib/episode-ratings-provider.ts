/**
 * Episode ratings provider registry (the ★ of a TV episode thumbnail).
 *
 * The default is ShowGrid's per-episode IMDb poll, followed by the TMDB episode
 * vote as the fail-open fallback. This is an explicit product decision by the
 * operator, who accepted the third-party risk: ShowGrid has no licence and the
 * provider permission is still pending. No environment variable is required.
 *
 * Cinemeta is NO LONGER consulted on the episode path. Title ratings keep using
 * `lib/cinemeta.ts` untouched; only this episode-facing registry changed. Legacy
 * `cinemeta`/`imdb`/`imdb-cinemeta` values are accepted as aliases of the
 * default ShowGrid source so an existing deployment keeps working.
 *
 * The only other value is `tmdb`/`off` (TMDB episode vote only). Any unknown
 * value logs a warning and falls back to ShowGrid. This module only owns
 * selection, provenance and the provider contract.
 *
 * The env is read per call (never at module level) so tests, request handling
 * and future config reloads all observe the same resolver.
 */

import { imdbDatasetEpisodes, isImdbDatasetReady } from "@/lib/imdb-ratings-db"
import { fetchShowgridEpisodeRatings } from "@/lib/showgrid-episode-ratings"
import { createLogger } from "@/lib/logger"

const log = createLogger("episode-ratings")

/** Canonical provider ids. `imdb-datasets` is the default once its index is loaded. */
export const EPISODE_RATINGS_PROVIDERS = ["tmdb", "showgrid", "imdb-datasets"] as const
export type EpisodeRatingsProviderId = (typeof EPISODE_RATINGS_PROVIDERS)[number]

/** Everything a provider needs to resolve ONE episode rating. */
export interface EpisodeRatingQuery {
  readonly seriesId: number
  /** Series IMDb id when the caller could resolve one (may be null/invalid). */
  readonly imdbId: string | null
  readonly season: number
  readonly episode: number
  /** Caller abort signal (already carries the route's overall timeout). */
  readonly signal?: AbortSignal
  /**
   * Lazy TMDB regular-season structure (season → episode_count). `season` /
   * `episode` are TMDB numbering; a provider keyed on another numbering
   * (IMDb) uses it to translate. Null/absent/throwing = direct S:E lookup.
   */
  readonly loadSeasonEpisodeCounts?: () => Promise<ReadonlyMap<number, number> | null>
}

/**
 * A per-episode rating source. `fetch` resolves a 0-10 value or `null` on any
 * miss; the route owns the TMDB fallback leg, so a provider never has to throw
 * and never fabricates a value.
 */
export interface EpisodeRatingsProvider {
  readonly id: EpisodeRatingsProviderId
  fetch(query: EpisodeRatingQuery): Promise<number | null>
}

/**
 * The effective provider plus why it was chosen. `requested` keeps the raw
 * configured value so logs/diagnostics can explain a fallback.
 */
export interface EpisodeRatingsProviderSelection {
  readonly provider: EpisodeRatingsProviderId
  readonly requested: string
  readonly usedFallback: boolean
  readonly reason: string | null
}

/** Provenance of the ★ value, echoed in `X-Pictorium-Vote-Source`. */
export type EpisodeVoteProvenance = "imdb" | "tmdb" | "imdb-fallback"

/** ShowGrid until the IMDb index is loaded (or when datasets are `off`). */
function defaultProvider(): EpisodeRatingsProviderId {
  return isImdbDatasetReady() ? "imdb-datasets" : "showgrid"
}
/**
 * Legacy values that used to select Cinemeta on the episode path. Cinemeta is
 * gone here, so they resolve to the default IMDb source (never a fallback to
 * the removed one).
 */
const CINEMETA_ALIASES = new Set(["cinemeta", "imdb", "imdb-cinemeta"])

type EnvLike = Record<string, string | undefined>

function readEnv(env: EnvLike, name: string): string {
  const raw = env[name]
  return typeof raw === "string" ? raw.trim() : ""
}

const warnedKeys = new Set<string>()

function warnOnce(key: string, message: string, data?: Record<string, unknown>): void {
  if (warnedKeys.has(key)) return
  warnedKeys.add(key)
  log.warn(message, data)
}

/** Reset the warn-once state (tests only). */
export function __resetEpisodeRatingsProviderWarnings(): void {
  warnedKeys.clear()
}

/**
 * Resolve the configured provider for this process/request.
 *
 * No configuration selects the default: `imdb-datasets`, or ShowGrid while the
 * index is not loaded. Unknown values fall back to it with `usedFallback: true`
 * (and a warning log). `tmdb`/`off` select the route-owned TMDB leg explicitly
 * and are not a fallback. Legacy Cinemeta aliases resolve to the default.
 */
export function resolveEpisodeRatingsProvider(
  env: EnvLike = process.env,
): EpisodeRatingsProviderSelection {
  const configured = readEnv(env, "PICTORIUM_EPISODE_RATINGS_PROVIDER").toLowerCase()

  if (!configured) {
    const provider = defaultProvider()
    return { provider, requested: provider, usedFallback: false, reason: null }
  }

  if (configured === "imdb-datasets") {
    return { provider: defaultProvider(), requested: configured, usedFallback: false, reason: null }
  }

  if (configured === "showgrid") {
    // ShowGrid needs no key and no URL: its public origin is the built-in
    // default and `PICTORIUM_SHOWGRID_URL` is only an optional override.
    return { provider: "showgrid", requested: configured, usedFallback: false, reason: null }
  }

  if (CINEMETA_ALIASES.has(configured)) {
    // Cinemeta was removed from the episode path; keep old deployments working
    // by resolving their value to the default source.
    return { provider: defaultProvider(), requested: configured, usedFallback: false, reason: null }
  }

  if (configured === "tmdb" || configured === "off") {
    // `off` means "no external episode provider": the route skips the provider
    // leg and resolves the TMDB episode vote exactly as `tmdb` does.
    return { provider: "tmdb", requested: configured, usedFallback: false, reason: null }
  }

  warnOnce(
    `fallback:${configured}:unknown`,
    `Unknown PICTORIUM_EPISODE_RATINGS_PROVIDER value "${configured}"; using the default instead`,
    { provider: configured },
  )
  return { provider: defaultProvider(), requested: configured, usedFallback: true, reason: "unknown-provider" }
}

/**
 * Marker for the route-owned TMDB episode leg. The route resolves it with the
 * request language and key; the registry must never issue a second fetch.
 */
const tmdbProvider: EpisodeRatingsProvider = {
  id: "tmdb",
  async fetch() {
    return null
  },
}

/**
 * ShowGrid per-episode IMDb poll. Fail-open: an invalid id, transport error,
 * empty payload or missing/zero entry resolves to `null`, so the route's TMDB
 * leg still serves the ★. This is the default episode source (the operator
 * explicitly accepted the third-party risk: no licence, permission pending).
 */
/**
 * Translate a TMDB S:E into the IMDb S:E used by the ratings map.
 *
 * TMDB and IMDb can split the same episodes differently (Lupin: TMDB 10/7/8,
 * IMDb 5/5/7/8), so a direct `S:E` lookup reads another episode's score. When
 * the IMDb season structure matches TMDB (the highest IMDb season may be short:
 * unrated new episodes) the pair is used as-is; otherwise the TMDB absolute
 * episode is mapped onto the IMDb episodes in order. That needs gap-free IMDb
 * seasons and no more IMDb episodes than TMDB has; otherwise `null` (the route
 * falls back to the TMDB vote instead of drawing a wrong score). Specials and
 * an unknown TMDB structure keep the direct pair.
 */
export function mapTmdbEpisodeToImdb(
  tmdbCounts: ReadonlyMap<number, number> | null | undefined,
  imdbKeys: Iterable<string>,
  season: number,
  episode: number,
): { season: number; episode: number } | null {
  const direct = { season, episode }
  if (!tmdbCounts || season < 1) return direct
  const imdbMax = new Map<number, number>()
  const imdbCount = new Map<number, number>()
  for (const key of imdbKeys) {
    const [s, e] = key.split(":").map(Number)
    if (!(s! >= 1) || !(e! >= 1)) continue
    imdbMax.set(s!, Math.max(imdbMax.get(s!) ?? 0, e!))
    imdbCount.set(s!, (imdbCount.get(s!) ?? 0) + 1)
  }
  if (imdbMax.size === 0) return direct
  const imdbSeasons = [...imdbMax.keys()].sort((a, b) => a - b)
  const lastImdb = imdbSeasons[imdbSeasons.length - 1]!
  const maxTmdb = Math.max(...tmdbCounts.keys())
  let aligned = true
  for (let s = 1; s <= Math.min(lastImdb, maxTmdb); s++) {
    const tmdb = tmdbCounts.get(s) ?? 0
    const imdb = imdbMax.get(s) ?? 0
    if (s < lastImdb ? imdb !== tmdb : imdb > tmdb) {
      aligned = false
      break
    }
  }
  if (aligned) return direct
  // Some later season differs (e.g. Scrubs: TMDB merges the 2-part finale, S8
  // 18 vs IMDb 19) but every season up to this one matches in size, so the
  // absolute offsets are identical and the direct pair is exact. Only seasons
  // after the first mismatch need the guarded mapping below.
  let prefixAligned = true
  for (let s = 1; s <= season; s++) {
    const imdb = imdbMax.get(s) ?? 0
    if (imdb !== (tmdbCounts.get(s) ?? 0) && !(s === lastImdb && s === season && imdb < (tmdbCounts.get(s) ?? 0))) {
      prefixAligned = false
      break
    }
  }
  if (prefixAligned) return direct

  if (imdbSeasons.some((s) => imdbCount.get(s) !== imdbMax.get(s))) return null
  const imdbTotal = imdbSeasons.reduce((n, s) => n + imdbMax.get(s)!, 0)
  let tmdbTotal = 0
  let absolute = episode
  for (const [s, count] of tmdbCounts) {
    if (s < 1) continue
    tmdbTotal += count
    if (s < season) absolute += count
  }
  if (imdbTotal > tmdbTotal || absolute > imdbTotal) return null
  for (const s of imdbSeasons) {
    const count = imdbMax.get(s)!
    if (absolute <= count) return { season: s, episode: absolute }
    absolute -= count
  }
  return null
}

/** IMDb dataset first; series or episode it lacks (new releases) go to ShowGrid. */
const imdbDatasetsProvider: EpisodeRatingsProvider = {
  id: "imdb-datasets",
  async fetch(query) {
    const ratings = imdbDatasetEpisodes(query.imdbId)
    if (ratings.size > 0) {
      const counts = query.loadSeasonEpisodeCounts ? await query.loadSeasonEpisodeCounts().catch(() => null) : null
      const target = mapTmdbEpisodeToImdb(counts, ratings.keys(), query.season, query.episode)
      // Unmappable numbering: ShowGrid has the same structure, don't ask it.
      if (!target) return null
      const rating = ratings.get(`${target.season}:${target.episode}`)
      if (rating !== undefined) return rating
    }
    return showgridProvider.fetch(query)
  },
}

const showgridProvider: EpisodeRatingsProvider = {
  id: "showgrid",
  async fetch(query) {
    const ratings = await fetchShowgridEpisodeRatings(query.imdbId, query.signal)
    if (ratings.size === 0) return null
    const counts = query.loadSeasonEpisodeCounts ? await query.loadSeasonEpisodeCounts().catch(() => null) : null
    const target = mapTmdbEpisodeToImdb(counts, ratings.keys(), query.season, query.episode)
    if (!target) return null
    const entry = ratings.get(`${target.season}:${target.episode}`)
    if (!entry) return null
    if (!Number.isFinite(entry.rating) || entry.rating <= 0) return null
    return entry.rating
  },
}

const REGISTRY: Record<EpisodeRatingsProviderId, EpisodeRatingsProvider> = {
  "imdb-datasets": imdbDatasetsProvider,
  showgrid: showgridProvider,
  tmdb: tmdbProvider,
}

export function getEpisodeRatingsProvider(id: EpisodeRatingsProviderId): EpisodeRatingsProvider {
  return REGISTRY[id]
}

/**
 * Header value for the ★ actually drawn.
 *
 * `imdb-fallback` is only for an unknown configured provider that therefore
 * resolved through the default IMDb source: the pixels come from an IMDb
 * poll, but the response honestly discloses the configured provider did not
 * run. A genuine hit (and a legacy Cinemeta alias) stays `imdb`; any TMDB leg
 * values are `tmdb`.
 */
export function resolveEpisodeVoteProvenance(
  selection: EpisodeRatingsProviderSelection,
  effectiveSource: "imdb" | "tmdb",
): EpisodeVoteProvenance {
  if (effectiveSource === "tmdb") return "tmdb"
  return selection.usedFallback ? "imdb-fallback" : "imdb"
}
