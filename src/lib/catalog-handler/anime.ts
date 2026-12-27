import { getDetails, getDetailsWithExternalIds, tmdbFindByImdb, type TMDBDetails } from "@/lib/tmdb"
import { resolveImdbId } from "@/lib/imdb-cache"
import { concurrentMap } from "@/lib/episode-ordering"
import { pinnedFamilyRows } from "@/lib/chart-generation"
import { CATALOG_IMDB_ID_RE, catalogLogo, catalogLogoForShape, catalogMetaId, cinemetaImdbOrTmdb, rowLogoSuppressed } from "./meta"
import { buildPosterRowUrls, catalogBackground } from "./poster-rows"
import { catalogResponse } from "./request"
import { CATALOG_TMDB_TIMEOUT_MS, StremioMeta, catalogTimeoutSignal } from "./shared"
import type { BranchContext, BranchResult } from "./branch"

// Cataloghi `pictorium-anime*`.
export async function animeCatalog(ctx: BranchContext): Promise<Response | BranchResult> {
  const { extra, stType, catalogId, apiKey, tmdbLang, titleLang, posterCtx, chartPin } = ctx
  let metas: StremioMeta[] = []
  let servedCanonical = false
  // Legacy slot (Task F correction c2): anime ids are movie|series-only
  // (non-generic `all` already 404s at the route). Same fail-closed
  // narrowing as the sibling legacy branches above.
  if (stType === "all") {
    return catalogResponse({ metas: [] }, 404)
  }
  const isMovie = catalogId === "pictorium-anime-movies" || stType === "movie"
  const mediaType = isMovie ? "movie" : "tv"
  // Full-list canonicals come from the SAME published family snapshot
  // the badge reads (ensured upfront for this request, keyed vs public
  // isolated by group). All pages slice the canonical list, so every
  // anime window is canonical and fenced. Enrichment below
  // (resolve/details/logo) stays live per request.
  const pinnedAnime = pinnedFamilyRows(chartPin)
  const items = (pinnedAnime ?? []).map((r) => ({
    imdb: r.imdbId ?? "",
    title: r.title ?? "",
    year: r.year ?? 0,
    tmdb: r.tmdbId || undefined,
  }))
  // Every anime page slices the published list: eligible for the 12h
  // fenced ready body (empty lists stay 60s via responseTtl).
  servedCanonical = true

  // Block-paging: la lista intera resta in cache MDBList 30min, Stremio
  // pagina con skip sulla finestra da 20. Lo slice va PRIMA
  // dell'arricchimento TMDB così le pagine oltre la prima non rifanno
  // getDetails sui titoli già serviti.
  const animeSkip = typeof extra.skip === "number" && extra.skip > 0 ? extra.skip : 0
  const pagedItems = items.slice(animeSkip, animeSkip + 20)
  const seenTmdb = new Set<number>()
  // Pipelined per-item (no whole-batch barrier): resolve/details then
  // imdb/poster/logo sequentially within each item task, concurrency 5
  // across titles. Order preserved by concurrentMap index slots.
  metas = (await concurrentMap(pagedItems, async (item, idx): Promise<StremioMeta | null> => {
    let tmdbId = Number(item.tmdb)
    if (!tmdbId && item.imdb && apiKey) {
      tmdbId = await tmdbFindByImdb(item.imdb, mediaType, apiKey, catalogTimeoutSignal()).catch(() => 0) || 0
    }
    if (!tmdbId || seenTmdb.has(tmdbId)) return null
    seenTmdb.add(tmdbId)

    let d: TMDBDetails | null = null
    // C1: same contract as the custom branch - source-present rows keep
    // the plain details fetch; source-missing rows fetch
    // details+external_ids in one round trip, with the standalone
    // fallback when the append is absent/invalid or details fail.
    let appendedImdb: string | null = null
    if (apiKey) {
      try {
        // Tetto fail-open: il nome dalla lista MDBList resta comunque.
        if (item.imdb) {
          d = await getDetails(mediaType, tmdbId, tmdbLang, apiKey, catalogTimeoutSignal(), CATALOG_TMDB_TIMEOUT_MS)
        } else {
          d = await getDetailsWithExternalIds(mediaType, tmdbId, tmdbLang, apiKey, catalogTimeoutSignal(), CATALOG_TMDB_TIMEOUT_MS)
          const rawAppend = d?.external_ids?.imdb_id
          if (typeof rawAppend === "string" && CATALOG_IMDB_ID_RE.test(rawAppend.trim())) appendedImdb = rawAppend
        }
      } catch {
        d = null
      }
    }
    const rank = animeSkip + idx + 1
    // H3: poster URLs are synchronous from the request context; the logo
    // fetch is skipped on landscape rows (it would be dropped anyway).
    const posterAndShape = await buildPosterRowUrls(posterCtx, stType, tmdbId, rank)
    const [imdbId, logo] = await Promise.all([
      item.imdb ? Promise.resolve(item.imdb) : (appendedImdb ?? resolveImdbId(mediaType, tmdbId, apiKey, CATALOG_TMDB_TIMEOUT_MS)),
      rowLogoSuppressed(posterAndShape.posterShape, posterAndShape.landscapePoster) || !apiKey
        ? Promise.resolve(undefined)
        : catalogLogo(mediaType, tmdbId, apiKey, titleLang),
    ])
    const { poster, banner, landscapePoster, posterShape } = posterAndShape
    const background = catalogBackground(d?.backdrop_path ?? null)
    const name = d?.title || d?.name || item.title || "Anime"
    const releaseInfo = (d?.release_date || d?.first_air_date || (item.year ? String(item.year) : "")).slice(0, 4) || undefined
    return {
      id: catalogMetaId(imdbId, tmdbId),
      type: stType,
      name,
      poster,
      posterShape,
      background,
      banner,
      landscapePoster,
      logo: catalogLogoForShape(posterShape, logo, landscapePoster),
      releaseInfo,
      imdbRating: await cinemetaImdbOrTmdb(imdbId, d?.vote_average, mediaType),
      genres: (d?.genres || []).map((g) => g.name).filter(Boolean),
      description: d?.overview ?? undefined,
    }
  }, 5)).filter((m): m is StremioMeta => m !== null)

  return { metas, servedCanonical }
}
