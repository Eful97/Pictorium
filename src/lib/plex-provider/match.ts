/**
 * Match feature of the Plex metadata provider
 * (`POST {provider}/library/metadata/matches`).
 *
 * Resolution order, cheapest and most precise first:
 * 1. an external id in `guid` (`tmdb://`, `imdb://`, `tvdb://`) or one of
 *    our own guids;
 * 2. an id tag in the file or folder name (`{tmdb-550}`, `{imdb-tt…}`,
 *    `{tvdb-…}`, Plex naming convention);
 * 3. a TMDB title search, ranked by normalized title and year.
 */
import { z } from "zod"
import { searchMovies, searchTV, tmdbFindByImdb, tmdbFindByTvdb, posterUrlOriginal, type TMDBMediaResult } from "@/lib/tmdb"
import {
  buildGuid,
  metadataKeyPath,
  movieRatingKey,
  parseExternalGuid,
  parseExternalIdFromPath,
  parseOwnGuid,
  showRatingKey,
  type ExternalId,
} from "./ids"
import {
  buildEpisodeMetadata,
  buildMovieMetadata,
  buildSeasonMetadata,
  buildShowMetadata,
  findEpisodeByDate,
  type PlexMetadata,
  type PlexRequestContext,
} from "./metadata"

const intLike = z.union([z.number(), z.string().regex(/^-?\d{1,9}$/)]).transform((v) => Number(v))
const flag = z.union([z.number(), z.string(), z.boolean()]).transform((v) => v === 1 || v === "1" || v === true)

/** Match request body. Unknown fields (includeFields, …) are ignored. */
export const plexMatchBodySchema = z.object({
  type: intLike,
  title: z.string().max(300).optional(),
  parentTitle: z.string().max(300).optional(),
  grandparentTitle: z.string().max(300).optional(),
  year: intLike.optional(),
  guid: z.string().max(300).optional(),
  parentGuid: z.string().max(300).optional(),
  grandparentGuid: z.string().max(300).optional(),
  index: intLike.optional(),
  parentIndex: intLike.optional(),
  filename: z.string().max(2048).optional(),
  date: z.string().max(20).optional(),
  manual: flag.optional(),
  includeChildren: flag.optional(),
}).passthrough()

export type PlexMatchBody = z.infer<typeof plexMatchBodySchema>

/** Maximum candidates returned for a manual ("Fix match") search. */
export const MAX_MANUAL_RESULTS = 10

export class PlexMatchInputError extends Error {}

export function normalizeTitle(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "")
}

function resultTitle(r: TMDBMediaResult): string {
  return r.title || r.name || ""
}

function resultYear(r: TMDBMediaResult): number | null {
  const d = r.release_date || r.first_air_date
  return d && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null
}

/**
 * Ranks search results for a title + year. TMDB already sorts by relevance,
 * so the rank only reorders on strong signals: an exact normalized title and
 * the release year (±1 tolerates festival vs. theatrical dates).
 */
export function rankResults(results: TMDBMediaResult[], title: string, year?: number | null): TMDBMediaResult[] {
  const wanted = normalizeTitle(title)
  const scored = results.map((r, position) => {
    let score = 0
    if (wanted && normalizeTitle(resultTitle(r)) === wanted) score += 4
    const y = resultYear(r)
    if (year && y) {
      if (y === year) score += 3
      else if (Math.abs(y - year) === 1) score += 1
      else score -= 2
    }
    return { r, score, position }
  })
  scored.sort((a, b) => b.score - a.score || a.position - b.position)
  return scored.map((s) => s.r)
}

async function resolveExternal(ctx: PlexRequestContext, ext: ExternalId, mediaType: "movie" | "tv"): Promise<number | null> {
  if (ext.source === "tmdb") return ext.id
  if (ext.source === "imdb") return tmdbFindByImdb(ext.id, mediaType, ctx.apiKey, ctx.signal)
  return tmdbFindByTvdb(ext.id, mediaType, ctx.apiKey, ctx.signal)
}

/** Light candidate for the manual match list: plain TMDB poster, no render. */
function candidate(ctx: PlexRequestContext, r: TMDBMediaResult, type: "movie" | "show"): PlexMetadata {
  const ratingKey = type === "movie" ? movieRatingKey(r.id) : showRatingKey(r.id)
  const date = r.release_date || r.first_air_date
  const meta: PlexMetadata = {
    ratingKey,
    key: metadataKeyPath(ratingKey),
    guid: buildGuid(ctx.kind, type, ratingKey),
    type,
    title: resultTitle(r) || `TMDB ${r.id}`,
  }
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    meta.originallyAvailableAt = date
    meta.year = Number(date.slice(0, 4))
  }
  if (r.overview) meta.summary = r.overview
  if (r.poster_path) meta.thumb = posterUrlOriginal(r.poster_path)
  return meta
}

/** Tmdb id of a movie or show from guid / filename, without a search. */
async function directId(
  ctx: PlexRequestContext,
  body: PlexMatchBody,
  mediaType: "movie" | "tv",
  ownGuids: (string | undefined)[],
): Promise<number | null> {
  for (const g of ownGuids) {
    const own = g ? parseOwnGuid(g, ctx.kind) : null
    if (own) return own.tmdbId
  }
  for (const g of ownGuids) {
    const ext = parseExternalGuid(g)
    if (ext) {
      const id = await resolveExternal(ctx, ext, mediaType)
      if (id) return id
    }
  }
  const fromPath = parseExternalIdFromPath(body.filename)
  if (fromPath) return resolveExternal(ctx, fromPath, mediaType)
  return null
}

async function searchRanked(
  ctx: PlexRequestContext,
  mediaType: "movie" | "tv",
  title: string,
  year?: number | null,
): Promise<TMDBMediaResult[]> {
  const res = mediaType === "movie"
    ? await searchMovies(title, ctx.tmdbLang, ctx.apiKey)
    : await searchTV(title, ctx.tmdbLang, ctx.apiKey)
  return rankResults(res?.results ?? [], title, year)
}

/** Tmdb id of the show a season/episode match refers to. */
async function resolveShowId(ctx: PlexRequestContext, body: PlexMatchBody, guids: (string | undefined)[], title?: string): Promise<number | null> {
  const direct = await directId(ctx, body, "tv", guids)
  if (direct) return direct
  if (!title?.trim()) return null
  return (await searchRanked(ctx, "tv", title.trim()))[0]?.id ?? null
}

/**
 * Runs a match. Returns the matching Metadata items (best first); an empty
 * list is a valid "no match" answer (200 with size 0).
 */
export async function runMatch(ctx: PlexRequestContext, body: PlexMatchBody): Promise<PlexMetadata[]> {
  const manual = body.manual === true
  const includeChildren = body.includeChildren === true
  switch (body.type) {
    case 1:
    case 2: {
      const isMovie = body.type === 1
      if (isMovie !== (ctx.kind === "movie")) throw new PlexMatchInputError("Type not served by this provider")
      const mediaType = isMovie ? "movie" : "tv"
      const direct = await directId(ctx, body, mediaType, [body.guid])
      if (direct && !manual) {
        return [isMovie ? await buildMovieMetadata(ctx, direct) : await buildShowMetadata(ctx, direct, includeChildren)]
      }
      const title = body.title?.trim()
      if (!title) {
        if (direct) return [isMovie ? await buildMovieMetadata(ctx, direct) : await buildShowMetadata(ctx, direct, includeChildren)]
        throw new PlexMatchInputError("title is required")
      }
      const ranked = await searchRanked(ctx, mediaType, title, body.year ?? null)
      if (manual) {
        const list = ranked.slice(0, MAX_MANUAL_RESULTS).map((r) => candidate(ctx, r, isMovie ? "movie" : "show"))
        if (direct && !list.some((m) => m.ratingKey === (isMovie ? movieRatingKey(direct) : showRatingKey(direct)))) {
          list.unshift(isMovie ? await buildMovieMetadata(ctx, direct) : await buildShowMetadata(ctx, direct))
        }
        return list.slice(0, MAX_MANUAL_RESULTS)
      }
      const best = ranked[0]
      if (!best) return []
      return [isMovie ? await buildMovieMetadata(ctx, best.id) : await buildShowMetadata(ctx, best.id, includeChildren)]
    }
    case 3: {
      if (ctx.kind !== "tv") throw new PlexMatchInputError("Type not served by this provider")
      if (body.index === undefined || body.index < 0) throw new PlexMatchInputError("index is required")
      const own = body.guid ? parseOwnGuid(body.guid, ctx.kind) : null
      const showId = own?.tmdbId ?? (await resolveShowId(ctx, body, [body.parentGuid], body.parentTitle))
      if (!showId) return []
      const season = await buildSeasonMetadata(ctx, showId, body.index, includeChildren)
      return season ? [season] : []
    }
    case 4: {
      if (ctx.kind !== "tv") throw new PlexMatchInputError("Type not served by this provider")
      const own = body.guid ? parseOwnGuid(body.guid, ctx.kind) : null
      if (own?.type === "episode") {
        const ep = await buildEpisodeMetadata(ctx, own.tmdbId, own.season, own.episode)
        return ep ? [ep] : []
      }
      const showId = own?.tmdbId ?? (await resolveShowId(ctx, body, [body.grandparentGuid], body.grandparentTitle))
      if (!showId) return []
      if (body.parentIndex !== undefined && body.index !== undefined && body.parentIndex >= 0 && body.index > 0) {
        const ep = await buildEpisodeMetadata(ctx, showId, body.parentIndex, body.index)
        return ep ? [ep] : []
      }
      if (body.date) {
        const ep = await findEpisodeByDate(ctx, showId, body.date)
        return ep ? [ep] : []
      }
      throw new PlexMatchInputError("parentIndex and index, or date, are required")
    }
    default:
      throw new PlexMatchInputError("Unsupported type")
  }
}
