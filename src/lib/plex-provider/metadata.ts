/**
 * TMDB → Plex Metadata objects for the Plex metadata provider.
 *
 * Pictorium is meant to be the PRIMARY provider of a Plex agent whose
 * secondary provider is the stock "Plex Movie" / "Plex Series" agent: here we
 * return what Plex needs to identify the item (guid, title, year, external
 * ids) plus the Pictorium artwork. Cast, crew, reviews and the rest come from
 * the secondary provider, so they are deliberately left out.
 *
 * Image URLs never carry secrets: the poster URL is the same one the Stremio
 * add-on serves (`buildStremioPosterUrl`, no keys), and the TMDB images are
 * public CDN URLs.
 */
import { buildEpisodeThumbnailUrl } from "@/lib/episode-stills"
import { getPosterPublicBaseUrl } from "@/lib/poster-public-url"
import type { ServerDefaults } from "@/lib/server-defaults"
import { getById } from "@/lib/store"
import { buildStremioPosterUrl } from "@/lib/stremio-poster-url"
import {
  getDetailsWithExternalIds,
  getTVSeason,
  posterUrlOriginal,
  type TMDBDetails,
  type TMDBEpisode,
  type TMDBSeasonDetails,
} from "@/lib/tmdb"
import {
  buildGuid,
  episodeRatingKey,
  metadataKeyPath,
  movieRatingKey,
  seasonRatingKey,
  showRatingKey,
  type PlexProviderKind,
} from "./ids"

export interface PlexImage {
  type: "coverPoster" | "background" | "snapshot" | "clearLogo" | "backgroundSquare"
  url: string
  alt?: string
}

export type PlexMetadata = Record<string, unknown> & {
  ratingKey: string
  key: string
  guid: string
  type: "movie" | "show" | "season" | "episode"
  title: string
}

export interface PlexRequestContext {
  readonly kind: PlexProviderKind
  /** Public origin used for Pictorium image URLs. */
  readonly origin: string
  /** Verified space UUID, or null for the global (single-user) namespace. */
  readonly user: string | null
  /**
   * Media server token naming the space in image URLs instead of its UUID
   * (multi-user). Null on single-user instances.
   */
  readonly mediaToken?: string | null
  readonly apiKey: string
  /** TMDB language for texts (library language sent by Plex). */
  readonly tmdbLang: string
  /** Pictorium poster language (space setting first). */
  readonly posterLang: string
  readonly defaults: ServerDefaults
  readonly signal?: AbortSignal
}

/** TMDB detail payloads keep unknown fields (passthrough schema). */
type DetailsWithExtras = TMDBDetails & { original_title?: string; original_name?: string }

function tmdbImage(path: string | null | undefined): string | undefined {
  return typeof path === "string" && path.startsWith("/") ? posterUrlOriginal(path) : undefined
}

function yearOf(date: string | null | undefined): number | undefined {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined
  return Number(date.slice(0, 4))
}

function validDate(date: string | null | undefined): string | undefined {
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined
}

function compact<T extends Record<string, unknown>>(obj: T): T {
  for (const k of Object.keys(obj)) if (obj[k] === undefined) delete obj[k]
  return obj
}

function externalGuids(d: TMDBDetails): { id: string }[] {
  const out: { id: string }[] = []
  const imdb = d.external_ids?.imdb_id
  if (imdb && /^tt\d+$/.test(imdb)) out.push({ id: `imdb://${imdb}` })
  out.push({ id: `tmdb://${d.id}` })
  const tvdb = d.external_ids?.tvdb_id
  if (typeof tvdb === "number" && tvdb > 0) out.push({ id: `tvdb://${tvdb}` })
  return out
}

function tmdbRating(d: TMDBDetails): { image: string; type: string; value: number }[] | undefined {
  if (!(d.vote_count > 0) || !Number.isFinite(d.vote_average)) return undefined
  return [{ image: "themoviedb://image.rating", type: "audience", value: Math.round(d.vote_average * 10) / 10 }]
}

/**
 * The Pictorium poster for a movie or show: always portrait (Plex posters
 * are 2:3), with the space's saved per-title mapping and defaults, exactly
 * the URL the Stremio add-on would serve for the same title.
 */
/**
 * Swaps the space UUID (`u`) of an image URL for the media server token
 * (`mst`): Plex stores these URLs and shows them to every administrator, so
 * they must name the space only through the revocable token.
 */
export function withMediaToken(url: URL, ctx: PlexRequestContext): URL {
  if (ctx.mediaToken) {
    url.searchParams.delete("u")
    url.searchParams.set("mst", ctx.mediaToken)
  }
  return url
}

export async function pictoriumPosterUrl(
  ctx: PlexRequestContext,
  type: "movie" | "series",
  tmdbId: number,
): Promise<string> {
  const mapping = await getById(type === "series" ? "tv" : "movie", tmdbId, ctx.user)
  return withMediaToken(buildStremioPosterUrl({
    origin: ctx.origin,
    type,
    id: tmdbId,
    defaults: ctx.defaults,
    mapping,
    lang: ctx.posterLang,
    user: ctx.user ?? undefined,
    forceShape: "poster",
    forcePosterShape: true,
  }), ctx).toString()
}

/**
 * Cover images: the Pictorium poster first (Plex uses the first one as the
 * default), then the plain TMDB poster. When Pictorium cannot render a poster
 * (rate limit, upstream outage) the user still has a normal poster to pick
 * in Plex, instead of an empty one.
 */
function coverImages(pictorium: string, d: TMDBDetails, title: string): PlexImage[] {
  const images: PlexImage[] = [{ type: "coverPoster", url: pictorium, alt: title }]
  const raw = tmdbImage(d.poster_path)
  if (raw) images.push({ type: "coverPoster", url: raw, alt: title })
  const backdrop = tmdbImage(d.backdrop_path)
  if (backdrop) images.push({ type: "background", url: backdrop, alt: title })
  return images
}

export async function buildMovieMetadata(ctx: PlexRequestContext, tmdbId: number): Promise<PlexMetadata> {
  const d = (await getDetailsWithExternalIds("movie", tmdbId, ctx.tmdbLang, ctx.apiKey, ctx.signal)) as DetailsWithExtras
  const ratingKey = movieRatingKey(d.id)
  const title = d.title || d.original_title || `TMDB ${d.id}`
  const poster = await pictoriumPosterUrl(ctx, "movie", d.id)
  const images = coverImages(poster, d, title)
  return compact({
    ratingKey,
    key: metadataKeyPath(ratingKey),
    guid: buildGuid(ctx.kind, "movie", ratingKey),
    type: "movie" as const,
    title,
    originalTitle: d.original_title && d.original_title !== title ? d.original_title : undefined,
    originallyAvailableAt: validDate(d.release_date),
    year: yearOf(d.release_date),
    summary: d.overview || undefined,
    tagline: d.tagline || undefined,
    duration: typeof d.runtime === "number" && d.runtime > 0 ? d.runtime * 60_000 : undefined,
    studio: d.production_companies?.[0]?.name,
    thumb: poster,
    art: tmdbImage(d.backdrop_path),
    Image: images,
    Genre: d.genres?.length ? d.genres.map((g) => ({ tag: g.name })) : undefined,
    Guid: externalGuids(d),
    Rating: tmdbRating(d),
  })
}

async function showDetails(ctx: PlexRequestContext, tmdbId: number): Promise<DetailsWithExtras> {
  return (await getDetailsWithExternalIds("tv", tmdbId, ctx.tmdbLang, ctx.apiKey, ctx.signal)) as DetailsWithExtras
}

function showTitle(d: DetailsWithExtras): string {
  return d.name || d.original_name || `TMDB ${d.id}`
}

/** Seasons in TMDB order (specials, season 0, first when present). */
function seasonsOf(d: TMDBDetails): NonNullable<TMDBDetails["seasons"]> {
  return [...(d.seasons ?? [])]
    .filter((s) => Number.isInteger(s.season_number) && s.season_number >= 0)
    .sort((a, b) => a.season_number - b.season_number)
}

interface ShowParent {
  readonly details: DetailsWithExtras
  readonly title: string
  readonly ratingKey: string
  readonly guid: string
  readonly poster: string
}

async function loadShowParent(ctx: PlexRequestContext, tmdbId: number): Promise<ShowParent> {
  const details = await showDetails(ctx, tmdbId)
  const ratingKey = showRatingKey(details.id)
  return {
    details,
    title: showTitle(details),
    ratingKey,
    guid: buildGuid(ctx.kind, "show", ratingKey),
    poster: await pictoriumPosterUrl(ctx, "series", details.id),
  }
}

function seasonFromSummary(
  ctx: PlexRequestContext,
  show: ShowParent,
  s: NonNullable<TMDBDetails["seasons"]>[number],
): PlexMetadata {
  const ratingKey = seasonRatingKey(show.details.id, s.season_number)
  const thumb = tmdbImage(s.poster_path)
  return compact({
    ratingKey,
    key: metadataKeyPath(ratingKey),
    guid: buildGuid(ctx.kind, "season", ratingKey),
    type: "season" as const,
    title: s.name || `Season ${s.season_number}`,
    index: s.season_number,
    originallyAvailableAt: validDate(s.air_date),
    year: yearOf(s.air_date),
    thumb,
    Image: thumb ? [{ type: "coverPoster" as const, url: thumb, alt: s.name }] : undefined,
    parentRatingKey: show.ratingKey,
    parentKey: metadataKeyPath(show.ratingKey),
    parentGuid: show.guid,
    parentType: "show",
    parentTitle: show.title,
    parentThumb: show.poster,
  })
}

export async function buildShowMetadata(
  ctx: PlexRequestContext,
  tmdbId: number,
  includeChildren = false,
): Promise<PlexMetadata> {
  const show = await loadShowParent(ctx, tmdbId)
  const d = show.details
  const seasons = seasonsOf(d)
  const meta: PlexMetadata = compact({
    ratingKey: show.ratingKey,
    key: metadataKeyPath(show.ratingKey),
    guid: show.guid,
    type: "show" as const,
    title: show.title,
    originalTitle: d.original_name && d.original_name !== show.title ? d.original_name : undefined,
    originallyAvailableAt: validDate(d.first_air_date),
    year: yearOf(d.first_air_date),
    summary: d.overview || undefined,
    tagline: d.tagline || undefined,
    studio: d.production_companies?.[0]?.name,
    thumb: show.poster,
    art: tmdbImage(d.backdrop_path),
    Image: coverImages(show.poster, d, show.title),
    Genre: d.genres?.length ? d.genres.map((g) => ({ tag: g.name })) : undefined,
    Guid: externalGuids(d),
    Rating: tmdbRating(d),
    Network: d.networks?.length ? d.networks.map((n) => ({ tag: n.name })) : undefined,
  })
  if (includeChildren) {
    const children = seasons.map((s) => seasonFromSummary(ctx, show, s))
    meta.Children = { size: children.length, Metadata: children }
  }
  return meta
}

/** Show children: its seasons. */
export async function buildShowChildren(ctx: PlexRequestContext, tmdbId: number): Promise<PlexMetadata[]> {
  const show = await loadShowParent(ctx, tmdbId)
  return seasonsOf(show.details).map((s) => seasonFromSummary(ctx, show, s))
}

async function loadSeason(ctx: PlexRequestContext, tmdbId: number, season: number): Promise<TMDBSeasonDetails | null> {
  return getTVSeason(tmdbId, season, ctx.tmdbLang, ctx.apiKey, ctx.signal)
}

/**
 * Episode still: the Pictorium composite (rating badge, space Miniature
 * settings) when the space enabled episode thumbnails, else the plain TMDB
 * still. The thumbnail route resolves the saved Miniature settings from `u=`.
 */
function episodeStill(ctx: PlexRequestContext, tmdbId: number, ep: TMDBEpisode): string | undefined {
  const raw = tmdbImage(ep.still_path)
  if (!raw) return undefined
  if (ctx.defaults.episodeThumbnails !== true) return raw
  const path = buildEpisodeThumbnailUrl({
    seriesId: tmdbId,
    season: ep.season_number,
    episode: ep.episode_number,
    still: ep.still_path ?? "",
    width: 640,
    user: ctx.user,
  })
  return path ? withMediaToken(new URL(`${getPosterPublicBaseUrl({ origin: ctx.origin })}${path}`), ctx).toString() : raw
}

function episodeFromSeason(
  ctx: PlexRequestContext,
  show: ShowParent,
  season: TMDBSeasonDetails,
  seasonThumb: string | undefined,
  ep: TMDBEpisode,
): PlexMetadata {
  const ratingKey = episodeRatingKey(show.details.id, season.season_number, ep.episode_number)
  const seasonKey = seasonRatingKey(show.details.id, season.season_number)
  const still = episodeStill(ctx, show.details.id, ep)
  const rawStill = tmdbImage(ep.still_path)
  const images: PlexImage[] = []
  if (still) images.push({ type: "snapshot", url: still, alt: ep.name })
  if (rawStill && rawStill !== still) images.push({ type: "snapshot", url: rawStill, alt: ep.name })
  return compact({
    ratingKey,
    key: metadataKeyPath(ratingKey),
    guid: buildGuid(ctx.kind, "episode", ratingKey),
    type: "episode" as const,
    title: ep.name || `Episode ${ep.episode_number}`,
    index: ep.episode_number,
    parentIndex: season.season_number,
    originallyAvailableAt: validDate(ep.air_date),
    year: yearOf(ep.air_date),
    summary: ep.overview || undefined,
    thumb: still,
    Image: images.length ? images : undefined,
    parentRatingKey: seasonKey,
    parentKey: metadataKeyPath(seasonKey),
    parentGuid: buildGuid(ctx.kind, "season", seasonKey),
    parentType: "season",
    parentTitle: season.name || `Season ${season.season_number}`,
    parentThumb: seasonThumb,
    grandparentRatingKey: show.ratingKey,
    grandparentKey: metadataKeyPath(show.ratingKey),
    grandparentGuid: show.guid,
    grandparentType: "show",
    grandparentTitle: show.title,
    grandparentThumb: show.poster,
  })
}

function seasonThumbOf(show: ShowParent, season: number): string | undefined {
  return tmdbImage(show.details.seasons?.find((s) => s.season_number === season)?.poster_path)
}

export async function buildSeasonMetadata(
  ctx: PlexRequestContext,
  tmdbId: number,
  seasonNumber: number,
  includeChildren = false,
): Promise<PlexMetadata | null> {
  const show = await loadShowParent(ctx, tmdbId)
  const summary = show.details.seasons?.find((s) => s.season_number === seasonNumber)
  const season = await loadSeason(ctx, show.details.id, seasonNumber)
  if (!season) return null
  const base = seasonFromSummary(ctx, show, {
    id: season.id,
    season_number: season.season_number,
    name: season.name || summary?.name || `Season ${season.season_number}`,
    episode_count: season.episodes.length,
    air_date: summary?.air_date ?? season.episodes[0]?.air_date,
    poster_path: summary?.poster_path ?? null,
  })
  if (season.overview) base.summary = season.overview
  if (includeChildren) {
    const thumb = seasonThumbOf(show, seasonNumber)
    const children = season.episodes.map((ep) => episodeFromSeason(ctx, show, season, thumb, ep))
    base.Children = { size: children.length, Metadata: children }
  }
  return base
}

/** Season children: its episodes. */
export async function buildSeasonChildren(
  ctx: PlexRequestContext,
  tmdbId: number,
  seasonNumber: number,
): Promise<PlexMetadata[] | null> {
  const show = await loadShowParent(ctx, tmdbId)
  const season = await loadSeason(ctx, show.details.id, seasonNumber)
  if (!season) return null
  const thumb = seasonThumbOf(show, seasonNumber)
  return season.episodes.map((ep) => episodeFromSeason(ctx, show, season, thumb, ep))
}

/**
 * Cap on the seasons walked for a show's grandchildren: each season is one
 * TMDB request (cached), and a long daily show can list hundreds of them.
 */
export const MAX_GRANDCHILDREN_SEASONS = 60

/** Show grandchildren: every episode of every season, in order. */
export async function buildShowGrandchildren(ctx: PlexRequestContext, tmdbId: number): Promise<PlexMetadata[]> {
  const show = await loadShowParent(ctx, tmdbId)
  const out: PlexMetadata[] = []
  for (const s of seasonsOf(show.details).slice(0, MAX_GRANDCHILDREN_SEASONS)) {
    const season = await loadSeason(ctx, show.details.id, s.season_number)
    if (!season) continue
    const thumb = tmdbImage(s.poster_path)
    for (const ep of season.episodes) out.push(episodeFromSeason(ctx, show, season, thumb, ep))
  }
  return out
}

export async function buildEpisodeMetadata(
  ctx: PlexRequestContext,
  tmdbId: number,
  seasonNumber: number,
  episodeNumber: number,
): Promise<PlexMetadata | null> {
  const show = await loadShowParent(ctx, tmdbId)
  const season = await loadSeason(ctx, show.details.id, seasonNumber)
  const ep = season?.episodes.find((e) => e.episode_number === episodeNumber)
  if (!season || !ep) return null
  return episodeFromSeason(ctx, show, season, seasonThumbOf(show, seasonNumber), ep)
}

/**
 * Finds an episode by air date (Plex sends `date` for date-based shows when
 * it has no season/episode numbers). Walks the seasons whose first air year
 * is not after the requested date, newest first.
 */
export async function findEpisodeByDate(
  ctx: PlexRequestContext,
  tmdbId: number,
  date: string,
): Promise<PlexMetadata | null> {
  if (!validDate(date)) return null
  const show = await loadShowParent(ctx, tmdbId)
  const candidates = seasonsOf(show.details)
    .filter((s) => s.season_number > 0 && (!s.air_date || s.air_date <= date))
    .reverse()
    .slice(0, MAX_GRANDCHILDREN_SEASONS)
  for (const s of candidates) {
    const season = await loadSeason(ctx, show.details.id, s.season_number)
    const ep = season?.episodes.find((e) => e.air_date === date)
    if (season && ep) return episodeFromSeason(ctx, show, season, tmdbImage(s.poster_path), ep)
  }
  return null
}

/** Image list of an item (`/library/metadata/{ratingKey}/images`). */
export function imagesOf(meta: PlexMetadata): PlexImage[] {
  return Array.isArray(meta.Image) ? (meta.Image as PlexImage[]) : []
}
