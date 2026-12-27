import { getDetails, getDetailsWithExternalIds, type TMDBDetails } from "@/lib/tmdb"
import { resolveImdbId } from "@/lib/imdb-cache"
import { concurrentMap } from "@/lib/episode-ordering"
import { parseGenericStreamingCatalogId } from "@/lib/streaming-catalogs"
import { pinnedFamilyRows } from "@/lib/chart-generation"
import { CATALOG_IMDB_ID_RE, catalogLogo, catalogLogoForShape, catalogMetaId, cinemetaImdbOrTmdb, movieCatalogVideoHints, rowLogoSuppressed } from "./meta"
import { buildPosterRowUrls, catalogBackground } from "./poster-rows"
import { isUnfilteredCatalogGenre } from "./request"
import { CATALOG_TMDB_TIMEOUT_MS, StremioMeta, catalogTimeoutSignal } from "./shared"
import type { BranchContext, BranchResult } from "./branch"

// Selezioni streaming generiche (`pictorium-stream2-*`).
export async function genericStreamingCatalog(ctx: BranchContext, genericSel: NonNullable<ReturnType<typeof parseGenericStreamingCatalogId>>): Promise<Response | BranchResult> {
  const { extra, apiKey, tmdbLang, titleLang, posterCtx, chartPin } = ctx
  let metas: StremioMeta[] = []
  let servedCanonical = false
  // Generic opt-in selection (Task F: `pictorium-stream2-*`, any indexed
  // service x chart-country x section/source/variant). Rows come from the
  // SAME isolated published family snapshot the header reports (ensured
  // upfront): order + rank labels never mix live ordering with unrelated
  // canonical ranks, and no blended/invented ranks ever publish. Mixed
  // `all` rows keep their real per-item media type (never duplicated or
  // renumbered). Enrichment reuses the shared TMDB details/logo caches;
  // a title without details still serves with its chart title (fail-open).
  // Cold failure (no snapshot: the refresh already failed) serves empty
  // short-lived — never a fake list, never another source's rows.
  const pinnedRows = pinnedFamilyRows(chartPin) ?? []
  const skipForGeneric = typeof extra.skip === "number" && extra.skip > 0 ? extra.skip : 0
  const windowRows = pinnedRows.slice(skipForGeneric, skipForGeneric + 10)
  if (skipForGeneric === 0 && isUnfilteredCatalogGenre(extra.genre) && pinnedRows.length > 0) {
    servedCanonical = true
  }
  const sectionDefaultMedia = genericSel.section === "series" ? "tv" : "movie"
  metas = (await concurrentMap(windowRows, async (row): Promise<StremioMeta | null> => {
    if (!row.tmdbId) return null
    const itemType = row.mediaType === "tv" || row.mediaType === "movie" ? row.mediaType : sectionDefaultMedia
    const stremioType = itemType === "tv" ? "series" : "movie"
    // H3: poster URLs are synchronous from the request context. Rows that
    // already carry the source imdbId use the plain details fetch; the
    // rest get details+external_ids in one round trip and only fall back
    // to the standalone lookup when the append is absent/invalid. No logo
    // fetch on landscape rows (it would be dropped anyway). The historic
    // sequential fetch order (details → imdb → logo) is preserved.
    const posterAndShape = await buildPosterRowUrls(posterCtx, stremioType, row.tmdbId)
    let details: TMDBDetails | null = null
    let imdbId: string | null = row.imdbId ?? null
    let logo: string | undefined = undefined
    if (apiKey) {
      try {
        details = imdbId
          ? await getDetails(itemType, row.tmdbId, tmdbLang, apiKey, catalogTimeoutSignal(), CATALOG_TMDB_TIMEOUT_MS)
          : await getDetailsWithExternalIds(itemType, row.tmdbId, tmdbLang, apiKey, catalogTimeoutSignal(), CATALOG_TMDB_TIMEOUT_MS)
      } catch {
        details = null
      }
      if (!imdbId) {
        const rawAppend = details?.external_ids?.imdb_id
        if (typeof rawAppend === "string" && CATALOG_IMDB_ID_RE.test(rawAppend.trim())) {
          imdbId = rawAppend
        } else {
          try {
            imdbId = await resolveImdbId(itemType, row.tmdbId, apiKey, CATALOG_TMDB_TIMEOUT_MS)
          } catch {
            // fail-open: the row still serves as tmdb:<id>
          }
        }
      }
      if (!rowLogoSuppressed(posterAndShape.posterShape, posterAndShape.landscapePoster)) {
        try {
          logo = await catalogLogo(itemType, row.tmdbId, apiKey, titleLang)
        } catch {
          logo = undefined
        }
      }
    }
    const { poster, banner, landscapePoster, posterShape } = posterAndShape
    const metaId = catalogMetaId(imdbId, row.tmdbId)
    const title = details?.title || details?.name || row.title || ""
    if (title.length === 0) return null
    return {
      id: metaId,
      type: stremioType,
      name: title,
      poster,
      posterShape,
      background: catalogBackground(details?.backdrop_path ?? null),
      banner,
      landscapePoster,
      logo: catalogLogoForShape(posterShape, logo, landscapePoster),
      releaseInfo: (details?.release_date || details?.first_air_date || "").slice(0, 4) || undefined,
      imdbRating: await cinemetaImdbOrTmdb(imdbId, details?.vote_average, itemType),
      genres: (details?.genres || []).map((g) => g.name).filter(Boolean),
      description: details?.overview ?? undefined,
      // Video navigation parity for movie items in mixed lists (same
      // shape as `withMovieCatalogHints`, per item — the tail call below
      // is a no-op for `all` and must not double-apply).
      ...(stremioType === "movie" ? movieCatalogVideoHints(metaId) : {}),
    }
  }, 5)).filter((m): m is StremioMeta => m !== null)

  return { metas, servedCanonical }
}
