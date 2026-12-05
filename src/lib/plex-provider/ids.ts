/**
 * Identifiers, GUIDs and rating keys of the Plex metadata provider.
 *
 * These strings are a public contract: Plex stores them in the library
 * database when an item matches. Changing an identifier or the rating key
 * shape makes every already-matched item point to nothing, so they must stay
 * stable across releases (see docs/PLEX.md).
 */

export type PlexProviderKind = "movie" | "tv"

export type PlexMetadataType = "movie" | "show" | "season" | "episode"

/** Numeric Plex metadata types (provider spec, "Metadata Types Table"). */
export const PLEX_TYPE_NUMBER: Record<PlexMetadataType, number> = {
  movie: 1,
  show: 2,
  season: 3,
  episode: 4,
}

/**
 * Provider identifiers. Plex requires the `tv.plex.agents.custom.` prefix
 * followed by `[a-zA-Z0-9.]` only. One provider per library type, as the
 * spec recommends, so each one can be combined with the stock Plex agent of
 * the same type ("Plex Movie" / "Plex Series").
 */
export const PLEX_PROVIDER_IDENTIFIER: Record<PlexProviderKind, string> = {
  movie: "tv.plex.agents.custom.pictorium.movie",
  tv: "tv.plex.agents.custom.pictorium.tv",
}

export const PLEX_PROVIDER_TITLE: Record<PlexProviderKind, string> = {
  movie: "Pictorium Movies",
  tv: "Pictorium Series",
}

export function parseProviderKind(value: string | null | undefined): PlexProviderKind | null {
  return value === "movie" || value === "tv" ? value : null
}

/** Metadata types a provider kind serves. */
export function typesForKind(kind: PlexProviderKind): PlexMetadataType[] {
  return kind === "movie" ? ["movie"] : ["show", "season", "episode"]
}

export type ParsedRatingKey =
  | { type: "movie"; tmdbId: number }
  | { type: "show"; tmdbId: number }
  | { type: "season"; tmdbId: number; season: number }
  | { type: "episode"; tmdbId: number; season: number; episode: number }

// TMDB ids and S/E numbers are small positive integers. The bounds keep a
// crafted key from turning into an absurd upstream request.
const MAX_TMDB_ID = 100_000_000
const MAX_INDEX = 10_000

function positiveInt(raw: string, max: number, allowZero = false): number | null {
  if (!/^\d{1,9}$/.test(raw)) return null
  const n = Number(raw)
  if (!Number.isSafeInteger(n) || n > max) return null
  if (n === 0 && !allowZero) return null
  return n
}

export function movieRatingKey(tmdbId: number): string {
  return `tmdb-movie-${tmdbId}`
}

export function showRatingKey(tmdbId: number): string {
  return `tmdb-show-${tmdbId}`
}

export function seasonRatingKey(tmdbId: number, season: number): string {
  return `tmdb-season-${tmdbId}-${season}`
}

export function episodeRatingKey(tmdbId: number, season: number, episode: number): string {
  return `tmdb-episode-${tmdbId}-${season}-${episode}`
}

/**
 * Parses a rating key produced by this provider. Anything else (including
 * keys of other providers and malformed input) returns null, so the caller
 * answers 404 before any upstream request.
 */
export function parseRatingKey(ratingKey: string): ParsedRatingKey | null {
  if (ratingKey.length > 64 || !/^[a-z0-9-]+$/.test(ratingKey)) return null
  const parts = ratingKey.split("-")
  if (parts[0] !== "tmdb") return null
  const id = parts[2] !== undefined ? positiveInt(parts[2], MAX_TMDB_ID) : null
  if (id === null) return null
  switch (parts[1]) {
    case "movie":
      return parts.length === 3 ? { type: "movie", tmdbId: id } : null
    case "show":
      return parts.length === 3 ? { type: "show", tmdbId: id } : null
    case "season": {
      if (parts.length !== 4) return null
      // Season 0 holds the specials on TMDB.
      const season = positiveInt(parts[3], MAX_INDEX, true)
      return season === null ? null : { type: "season", tmdbId: id, season }
    }
    case "episode": {
      if (parts.length !== 5) return null
      const season = positiveInt(parts[3], MAX_INDEX, true)
      const episode = positiveInt(parts[4], MAX_INDEX)
      return season === null || episode === null ? null : { type: "episode", tmdbId: id, season, episode }
    }
    default:
      return null
  }
}

/** True when a parsed key belongs to the provider kind (a movie key is 404 on the TV provider). */
export function ratingKeyMatchesKind(key: ParsedRatingKey, kind: PlexProviderKind): boolean {
  return kind === "movie" ? key.type === "movie" : key.type !== "movie"
}

export function ratingKeyOf(key: ParsedRatingKey): string {
  switch (key.type) {
    case "movie":
      return movieRatingKey(key.tmdbId)
    case "show":
      return showRatingKey(key.tmdbId)
    case "season":
      return seasonRatingKey(key.tmdbId, key.season)
    case "episode":
      return episodeRatingKey(key.tmdbId, key.season, key.episode)
  }
}

export function buildGuid(kind: PlexProviderKind, type: PlexMetadataType, ratingKey: string): string {
  return `${PLEX_PROVIDER_IDENTIFIER[kind]}://${type}/${ratingKey}`
}

export function metadataKeyPath(ratingKey: string): string {
  return `/library/metadata/${ratingKey}`
}

/**
 * Parses one of OUR guids (`tv.plex.agents.custom.pictorium.tv://show/tmdb-show-1`).
 * Returns null for foreign schemes.
 */
export function parseOwnGuid(guid: string, kind: PlexProviderKind): ParsedRatingKey | null {
  const prefix = `${PLEX_PROVIDER_IDENTIFIER[kind]}://`
  if (!guid.startsWith(prefix)) return null
  const rest = guid.slice(prefix.length)
  const slash = rest.indexOf("/")
  if (slash <= 0) return null
  const parsed = parseRatingKey(rest.slice(slash + 1))
  if (!parsed || parsed.type !== rest.slice(0, slash)) return null
  return parsed
}

export type ExternalId =
  | { source: "tmdb"; id: number }
  | { source: "imdb"; id: string }
  | { source: "tvdb"; id: number }

/**
 * External ids Plex may pass in a match request, as `guid` (`imdb://tt123`,
 * `tmdb://550`, `tvdb://81189`) or embedded in a file or folder name with the
 * Plex naming convention (`{tmdb-550}`, `{imdb-tt0137523}`, `{tvdb-81189}`,
 * also `[tmdbid-550]` as used by other media servers).
 */
export function parseExternalGuid(value: string | null | undefined): ExternalId | null {
  if (!value) return null
  const m = /^(tmdb|imdb|tvdb):\/\/([A-Za-z0-9]{1,20})$/.exec(value.trim())
  if (!m) return null
  return toExternalId(m[1], m[2])
}

export function parseExternalIdFromPath(path: string | null | undefined): ExternalId | null {
  if (!path) return null
  // Bounded input: a filename is short, and the regex below is linear anyway.
  const s = path.slice(0, 1024)
  const re = /[{[](tmdb|imdb|tvdb)(?:id)?[-=]([A-Za-z0-9]{1,20})[}\]]/gi
  let found: ExternalId | null = null
  for (const m of s.matchAll(re)) {
    const parsed = toExternalId(m[1].toLowerCase(), m[2])
    // Prefer TMDB (no lookup needed), then the first id found.
    if (parsed && (parsed.source === "tmdb" || !found)) found = parsed
    if (found?.source === "tmdb") break
  }
  return found
}

function toExternalId(source: string, raw: string): ExternalId | null {
  if (source === "imdb") {
    const id = raw.toLowerCase()
    return /^tt\d{1,12}$/.test(id) ? { source: "imdb", id } : null
  }
  const n = positiveInt(raw, MAX_TMDB_ID)
  if (n === null) return null
  return source === "tmdb" ? { source: "tmdb", id: n } : source === "tvdb" ? { source: "tvdb", id: n } : null
}
