import { cacheGet, cacheSet, hashUserFragment } from "@/lib/cache"
import { POSTER_URL_VERSION } from "@/lib/render-version"
import { getDetails, personMovieCredits, personTvCredits, searchMovies, searchPerson, searchTV, tmdbFindByImdb } from "@/lib/tmdb"
import { resolveImdbId } from "@/lib/imdb-cache"
import { buildNoticeMeta } from "@/lib/notice-meta"
import { getOriginFromRequest } from "@/lib/poster-public-url"
import { concurrentMap } from "@/lib/episode-ordering"
import { isPersonQuery, pickTopPerson } from "@/lib/person-search"
import { catalogMetaId, cinemetaImdbOrTmdb, genreNamesFromIds, tmdbGenreNames, withMovieCatalogHints } from "./meta"
import { buildPosterRowUrls, catalogBackground } from "./poster-rows"
import { catalogResponse, hashFragment } from "./request"
import { CATALOG_TMDB_TIMEOUT_MS, StremioMeta, catalogTimeoutSignal, log } from "./shared"
import type { SearchContext } from "./branch"

/** Versione identità per le chiavi search dedicate: v3 = `imdbRating` from Cinemeta IMDb with TMDB fail-open, v2 = id IMDb-first via
 *  external_ids + hints video film (`behaviorHints`/`videos:[]`, parità Easy).
 *  Ruota le entry search cachate pre-hints (10 min di TTL breve, scadono
 *  naturalmente) senza toccare le chiavi catalogo. */
const SEARCH_IDENTITY_VERSION = "idv3"

// Ricerca Stremio (barra di ricerca o catalogo dedicato): people, id IMDb, full-text.
export async function searchCatalog(ctx: SearchContext): Promise<Response> {
  const { req, extra, stType, catalogId, scopedUser, configParam, apiKey, mdblistKey, tmdbLang, posterCtx, regionFragment, themeFragment, freshness } = ctx
  // Legacy movie|series slot (Task F correction c2): `all` survives the
  // route guard above ONLY for a generic mixed id (dedicated branch serves
  // it per item with real media types). The global search pipeline stays
  // strict on movie|series — a mixed list is not searchable, so `all`
  // fails closed here instead of silently serving one sibling section.
  // Narrows `stType` for the whole search block below (no helper
  // broadening, no casts).
  if (stType === "all") {
    return catalogResponse({ metas: [] }, 404)
  }
  const isPeopleCatalog = catalogId.startsWith("pictorium-search-people-")
  if (isPeopleCatalog) {
    // Senza chiave (né richiesta, né namespace, né env): notice card
    // esplicativa invece di `metas: []` silenzioso. Mai cachata (return
    // prima di ogni cacheSet; la chiave è frammento del cache key).
    if (!apiKey) {
      log.debug("Catalog key-missing: no TMDB key", { catalogId })
      return catalogResponse({
        metas: [buildNoticeMeta({ type: stType, poster: `${getOriginFromRequest(req)}/pictorium.png` })],
      })
    }
    const page = Math.floor((extra.skip || 0) / 20) + 1
    const searchCacheKey = `stremio:search:people:${stType}:${hashFragment(extra.search)}:p${page}:pv${POSTER_URL_VERSION}:${SEARCH_IDENTITY_VERSION}${scopedUser ? `:u${hashUserFragment(scopedUser)}` : ""}:ak${hashFragment(apiKey)}${configParam ? `:cfg${hashFragment(configParam)}` : ""}${mdblistKey ? `:mk${hashFragment(mdblistKey)}` : ""}${regionFragment}${themeFragment}${freshness}`
    const cachedSearch = cacheGet<{ metas: StremioMeta[] }>(searchCacheKey)
    if (cachedSearch) return catalogResponse(cachedSearch)

    // Un id IMDb non è una persona: il ramo people torna sempre vuoto.
    if (/^tt\d{7,10}$/i.test(extra.search.trim())) {
      const body = { metas: [] as StremioMeta[] }
      cacheSet(searchCacheKey, body, ["stremio", "search"], 10 * 60 * 1000)
      return catalogResponse(body)
    }

    if (!isPersonQuery(extra.search)) {
      const body = { metas: [] as StremioMeta[] }
      cacheSet(searchCacheKey, body, ["stremio", "search"], 60_000)
      return catalogResponse(body)
    }

    try {
      const personRes = await searchPerson(extra.search, tmdbLang, apiKey, page)
      const candidates = personRes?.results || []
      const topPerson = pickTopPerson(candidates, extra.search)
      if (!topPerson) {
        const body = { metas: [] as StremioMeta[] }
        cacheSet(searchCacheKey, body, ["stremio", "search"], 60_000)
        return catalogResponse(body)
      }

      const credits = stType === "movie"
        ? await personMovieCredits(topPerson.id, tmdbLang, apiKey)
        : await personTvCredits(topPerson.id, tmdbLang, apiKey)

      const allCredits = [...(credits.cast || []), ...(credits.crew || [])]
      const seen = new Map<number, typeof allCredits[number]>()
      for (const item of allCredits) {
        if (!item || !item.id || seen.has(item.id)) continue
        // credits for movie endpoint are movies, tv endpoint are shows — but filter by media_type if present
        const mt = (item.media_type as string | undefined) || (stType === "movie" ? "movie" : "tv")
        if (stType === "movie" && mt !== "movie") continue
        if (stType === "series" && mt !== "tv" && mt !== "series") continue
        seen.set(item.id, item)
      }

      // Ordina per popolarità decrescente se disponibile, altrimenti mantieni ordine crediti
      const deduped = Array.from(seen.values()).sort((a, b) => {
        const pa = (a as unknown as { popularity?: number }).popularity || 0
        const pb = (b as unknown as { popularity?: number }).popularity || 0
        return pb - pa
      })

      const skip = extra.skip || 0
      const paged = deduped.slice(skip, skip + 20)
      const genreNames = await tmdbGenreNames(stType, apiKey, tmdbLang)

      const results: (StremioMeta | null)[] = await concurrentMap(paged, async (item) => {
        if (!item.id) return null
        // IMDb-first come gli altri cataloghi: external_ids leggero e
        // cachato (imdb-cache) con la chiave della richiesta e tetto
        // fail-open — assente/invalido/errore ricade su `tmdb:`, la riga
        // resta servita. Mai un secondo details fetch (i crediti bastano).
        const [imdbId, { poster, banner, landscapePoster, posterShape }] = await Promise.all([
          resolveImdbId(stType === "movie" ? "movie" : "tv", item.id, apiKey, CATALOG_TMDB_TIMEOUT_MS, catalogTimeoutSignal()),
          buildPosterRowUrls(posterCtx, stType, item.id),
        ])
        const releaseInfo = (item.release_date || item.first_air_date || "").slice(0, 4) || undefined
        return {
          id: catalogMetaId(imdbId, item.id),
          type: stType,
          name: item.title || item.name || "",
          poster,
          posterShape,
          banner,
          landscapePoster,
          background: catalogBackground(item.backdrop_path),
          releaseInfo,
          imdbRating: await cinemetaImdbOrTmdb(imdbId, item.vote_average, stType),
          genres: genreNamesFromIds(item.genre_ids, genreNames),
          description: item.overview ?? undefined,
        }
      }, 5)
      const metas = results.filter((m): m is StremioMeta => m !== null)
      const body = { metas: withMovieCatalogHints(metas, stType) }
      cacheSet(searchCacheKey, body, ["stremio", "search"], 10 * 60 * 1000)
      return catalogResponse(body)
    } catch (e) {
      log.error("People search failed", { error: e instanceof Error ? e.message : String(e) })
      return catalogResponse({ metas: [] })
    }
  }

  if (!apiKey) {
    log.debug("Catalog key-missing: no TMDB key", { catalogId })
    return catalogResponse({
      metas: [buildNoticeMeta({ type: stType, poster: `${getOriginFromRequest(req)}/pictorium.png` })],
    })
  }
  const page = Math.floor((extra.skip || 0) / 20) + 1
  const searchCacheKey = `stremio:search:${stType}:${hashFragment(extra.search)}:p${page}:pv${POSTER_URL_VERSION}:${SEARCH_IDENTITY_VERSION}${scopedUser ? `:u${hashUserFragment(scopedUser)}` : ""}:ak${hashFragment(apiKey)}${configParam ? `:cfg${hashFragment(configParam)}` : ""}${mdblistKey ? `:mk${hashFragment(mdblistKey)}` : ""}${regionFragment}${themeFragment}${freshness}`
  const cachedSearch = cacheGet<{ metas: StremioMeta[] }>(searchCacheKey)
  if (cachedSearch) return catalogResponse(cachedSearch)

  // Id IMDb esatto: risoluzione diretta via /find, senza full-text search.
  // Un solo risultato → le pagine oltre la prima sono vuote.
  const imdbQuery = extra.search.trim()
  if (/^tt\d{7,10}$/i.test(imdbQuery)) {
    if ((extra.skip || 0) > 0) {
      const emptyBody = { metas: [] as StremioMeta[] }
      cacheSet(searchCacheKey, emptyBody, ["stremio", "search"], 10 * 60 * 1000)
      return catalogResponse(emptyBody)
    }
    try {
      const foundId = await tmdbFindByImdb(imdbQuery, stType === "movie" ? "movie" : "tv", apiKey)
      if (!foundId) {
        const emptyBody = { metas: [] as StremioMeta[] }
        cacheSet(searchCacheKey, emptyBody, ["stremio", "search"], 10 * 60 * 1000)
        return catalogResponse(emptyBody)
      }
      const d = await getDetails(stType === "movie" ? "movie" : "tv", foundId, tmdbLang, apiKey)
      const genreNames = await tmdbGenreNames(stType, apiKey, tmdbLang)
      const { poster, banner, landscapePoster, posterShape } = await buildPosterRowUrls(posterCtx, stType, foundId)
      const body = {
        metas: withMovieCatalogHints([
          {
            id: catalogMetaId(imdbQuery, foundId),
            type: stType,
            name: d?.title || d?.name || imdbQuery,
            poster,
            posterShape,
            banner,
            landscapePoster,
            background: catalogBackground(d?.backdrop_path ?? null),
            releaseInfo: (d?.release_date || d?.first_air_date || "").slice(0, 4) || undefined,
            imdbRating: await cinemetaImdbOrTmdb(imdbQuery, d?.vote_average, stType === "movie" ? "movie" : "tv"),
            genres: genreNamesFromIds(d?.genres?.map((g) => g.id), genreNames),
            description: d?.overview ?? undefined,
          },
        ] as StremioMeta[], stType),
      }
      cacheSet(searchCacheKey, body, ["stremio", "search"], 10 * 60 * 1000)
      return catalogResponse(body)
    } catch (e) {
      log.error("IMDb id search failed", { error: e instanceof Error ? e.message : String(e) })
      return catalogResponse({ metas: [] })
    }
  }

  try {
    const searchRes = stType === "movie"
      ? await searchMovies(extra.search, tmdbLang, apiKey, page)
      : await searchTV(extra.search, tmdbLang, apiKey, page)

    const items = (searchRes?.results || []).slice(0, 20)

    const genreNames = await tmdbGenreNames(stType, apiKey, tmdbLang)
    const results: (StremioMeta | null)[] = await concurrentMap(items, async (item) => {
      if (!item.id) return null
      // IMDb-first come gli altri cataloghi: external_ids leggero e
      // cachato (imdb-cache) con la chiave della richiesta e tetto
      // fail-open — assente/invalido/errore ricade su `tmdb:`, la riga
      // resta servita. Mai un secondo details fetch (il full-text basta).
      const [imdbId, { poster, banner, landscapePoster, posterShape }] = await Promise.all([
        resolveImdbId(stType === "movie" ? "movie" : "tv", item.id, apiKey, CATALOG_TMDB_TIMEOUT_MS, catalogTimeoutSignal()),
        buildPosterRowUrls(posterCtx, stType, item.id),
      ])
      const releaseInfo = (item.release_date || item.first_air_date || "").slice(0, 4) || undefined
      return {
        id: catalogMetaId(imdbId, item.id),
        type: stType,
        name: item.title || item.name || "",
        poster,
        posterShape,
        banner,
        landscapePoster,
        background: catalogBackground(item.backdrop_path),
        releaseInfo,
        imdbRating: await cinemetaImdbOrTmdb(imdbId, item.vote_average, stType),
        genres: genreNamesFromIds(item.genre_ids, genreNames),
        description: item.overview ?? undefined,
      }
    }, 5)
    const metas = results.filter((m): m is StremioMeta => m !== null)
    const body = { metas: withMovieCatalogHints(metas, stType) }
    cacheSet(searchCacheKey, body, ["stremio", "search"], 10 * 60 * 1000)
    return catalogResponse(body)
  } catch (e) {
    log.error("Search failed", { error: e instanceof Error ? e.message : String(e) })
    return catalogResponse({ metas: [] })
  }
}
