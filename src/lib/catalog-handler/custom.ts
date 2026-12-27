import { getDetails, getDetailsWithExternalIds, tmdbFindByImdb, tmdbFindByTvdb, type TMDBDetails } from "@/lib/tmdb"
import { resolveImdbId } from "@/lib/imdb-cache"
import { buildNoticeMeta, noticeCatalogId, NOTICE_MISSING_TVDB_KEY, NOTICE_MISSING_TVDB_KEY_TITLE, NOTICE_MISSING_TVDB_KEY_DESCRIPTION } from "@/lib/notice-meta"
import { fetchUnifiedCatalogResult } from "@/lib/custom-catalog-providers"
import { detectCatalogProvider } from "@/lib/catalog-provider-detect"
import { addonCatalogCacheNamespace, fetchAddonCatalogPage } from "@/lib/stremio-addon-server"
import { tokenAddonHostFilter } from "@/lib/proxy-allowlist"
import { parseSupportedTmdbRef } from "@/lib/stremio-addon"
import { getOriginFromRequest } from "@/lib/poster-public-url"
import { concurrentMap } from "@/lib/episode-ordering"
import { combineAbortSignals } from "@/lib/abort-signal"
import { CATALOG_IMDB_ID_RE, catalogLogo, catalogLogoForShape, catalogMetaId, cinemetaImdbOrTmdb, filterMetasByCatalogGenre, normalizeCatalogRatingString, rowLogoSuppressed, tmdbGenreNames } from "./meta"
import { buildPosterRowUrls, catalogBackground } from "./poster-rows"
import { catalogResponse, isUnfilteredCatalogGenre } from "./request"
import { CATALOG_TMDB_TIMEOUT_MS, StremioMeta, log } from "./shared"
import type { BranchContext, BranchResult } from "./branch"

/** Budget massimo complessivo per la risoluzione/arricchimento di liste custom non indicizzate */
const CATALOG_CUSTOM_BUDGET_MS = 10000

// Liste custom: addon Stremio importati e liste provider (MDBList, Trakt, TVDB, ...).
export async function customCatalog(ctx: BranchContext): Promise<Response | BranchResult> {
  const { req, extra, stType, catalogId, scopedUser, configParam, apiKey, mdblistKey, tvdbKey, userConfig, tmdbLang, titleLang, posterCtx, rankingSource, traktUnfencedPrivate } = ctx
  let metas: StremioMeta[] = []
  let isAddonCatalog = false
  let isCustomGenreFiltered = false
  let customBudgetIncomplete = false
  let traktPrivateServed = false
  let addonRankingExpiresAt: number | null = null
  // Legacy slot (Task F correction c2): custom ids are movie|series-only
  // (guarded at the route: non-generic `all` already 404s). Re-checked
  // here so the shared helpers below keep strict contracts; narrows
  // `stType` for the whole custom block.
  if (stType === "all") {
    return catalogResponse({ metas: [] }, 404)
  }
  let customId = catalogId.replace(/^pictorium-custom-/, "")
  if (customId.startsWith("movie-")) customId = customId.slice(6)
  else if (customId.startsWith("series-")) customId = customId.slice(7)

  const customCat = userConfig?.customCatalogs?.find((c: { id: string }) => c.id === customId) as
    | {
      id: string
      url: string
      type?: string
      enabled?: boolean
      datasetId?: string
      sortBy?: string
      sortHow?: "asc" | "desc"
      addon?: import("@/lib/stremio-addon").StremioAddonSource
    }
    | undefined
  // Ramo dedicato addon Stremio: preserva ordine, duplicati, ID e metadati
  // originali; arricchisce best-effort col poster Pictorium esistente.
  if (customCat?.addon && customCat.enabled !== false) {
    isAddonCatalog = true
    const addon = customCat.addon
    const remoteType = addon.catalogType === "series" ? "series" : "movie"
    // Tipo richiesto deve corrispondere a quello importato (manifest a
    // singolo tipo; niente split mixed per gli addon).
    if ((stType === "series" ? "series" : "movie") !== remoteType) {
      return catalogResponse({ metas: [] })
    }
    const addonQuery = {
      ...(extra.search ? { search: extra.search } : {}),
      ...(typeof extra.skip === "number" ? { skip: extra.skip } : {}),
      ...(extra.genre ? { genre: extra.genre } : {}),
    }
    const nsKey = addonCatalogCacheNamespace(scopedUser, configParam, apiKey)
    const page = await fetchAddonCatalogPage(
      addon.manifestUrl,
      remoteType,
      addon.catalogId,
      addonQuery,
      getOriginFromRequest(req),
      nsKey,
      undefined,
      tokenAddonHostFilter(configParam, addon.manifestUrl),
    ).catch(() => ({ items: [] as Array<Record<string, unknown>>, error: "unavailable" as const }))
    if (rankingSource.kind === "addon" && rankingSource.customId === customCat.id && "expiresAt" in page) {
      addonRankingExpiresAt = page.expiresAt ?? Date.now()
    }
    const remoteItems = ("items" in page && Array.isArray(page.items) ? page.items : []) as Array<Record<string, unknown>>
    // Conserva ordine/duplicati/ID: nessuna dedup, nessun ordinamento,
    // nessuna ricerca per titolo. Un errore di arricchimento non elimina il titolo.
    const enriched = await concurrentMap(remoteItems, async (raw) => {
      const rawId = typeof raw.id === "string" ? raw.id : ""
      if (!rawId) return null
      const name = typeof raw.name === "string" && raw.name
        ? raw.name
        : typeof raw.title === "string" && raw.title ? raw.title : rawId
      const base: StremioMeta = {
        id: rawId,
        type: stType,
        name,
        poster: typeof raw.poster === "string" ? raw.poster : null,
        background: typeof raw.background === "string" ? raw.background : undefined,
        banner: typeof raw.banner === "string" ? raw.banner : undefined,
        logo: typeof raw.logo === "string" ? raw.logo : undefined,
        releaseInfo: typeof raw.releaseInfo === "string" ? raw.releaseInfo
          : typeof raw.year === "string" || typeof raw.year === "number" ? String(raw.year).slice(0, 4) || undefined : undefined,
        imdbRating: normalizeCatalogRatingString(raw.imdbRating),
        genres: Array.isArray(raw.genres)
          ? (raw.genres as unknown[]).filter((g): g is string => typeof g === "string").slice(0, 10)
          : Array.isArray(raw.genre)
            ? (raw.genre as unknown[]).filter((g): g is string => typeof g === "string").slice(0, 10)
            : undefined,
        description: typeof raw.description === "string" ? raw.description : undefined,
      }
      try {
        const ref = parseSupportedTmdbRef(rawId)
        if (!ref) return base
        let tmdbId: number | null = null
        if (ref.kind === "tmdb") tmdbId = ref.tmdbId
        else if (ref.kind === "imdb" && apiKey) {
          tmdbId = await tmdbFindByImdb(ref.imdb, stType === "movie" ? "movie" : "tv", apiKey).catch(() => null)
        } else if (ref.kind === "tvdb" && apiKey) {
          tmdbId = await tmdbFindByTvdb(ref.tvdb, stType === "movie" ? "movie" : "tv", apiKey).catch(() => null)
        }
        if (!tmdbId) return base
        const posterAndShape = await buildPosterRowUrls(posterCtx, stType, tmdbId)
        // H3: niente fetch logo quando la riga espone il canvas landscape
        // (verrebbe scartato: logo baked-in + Nuvio overlay).
        const logo = rowLogoSuppressed(posterAndShape.posterShape, posterAndShape.landscapePoster)
          ? undefined
          : await (apiKey
            ? catalogLogo(stType === "movie" ? "movie" : "tv", tmdbId, apiKey, titleLang).catch(() => undefined)
            : Promise.resolve(undefined))
        return {
          ...base,
          poster: posterAndShape.poster,
          posterShape: posterAndShape.posterShape,
          banner: posterAndShape.banner,
          landscapePoster: posterAndShape.landscapePoster,
          logo: catalogLogoForShape(posterAndShape.posterShape, logo ?? base.logo, posterAndShape.landscapePoster),
        }
      } catch {
        return base
      }
    }, 5)
    metas = (enriched.filter((m): m is StremioMeta => m !== null) as StremioMeta[])
  } else {
  // Come il ramo JW: senza chiave TMDB niente getDetails e i poster
  // Pictorium risponderebbero 404 → notice esplicita invece di item rotti.
  if (!apiKey) {
    log.debug("Catalog key-missing: no TMDB key", { catalogId })
    return catalogResponse({
      metas: [buildNoticeMeta({ type: stType, poster: `${getOriginFromRequest(req)}/pictorium.png` })],
    })
  }
  const customCat2 = customCat as
    | { id: string; url: string; type?: string; enabled?: boolean; datasetId?: string; sortBy?: string; sortHow?: "asc" | "desc" }
    | undefined
  if (customCat2 && customCat2.enabled !== false) {
    // TVDB senza chiave: notice esplicita invece di item rotti o vuoto
    // generico (stesso pattern del ramo apiKey sopra, mai cachata).
    if (!tvdbKey && detectCatalogProvider(customCat2.url)?.provider === "tvdb") {
      log.debug("Catalog key-missing: no TVDB key", { catalogId })
      return catalogResponse({
        metas: [buildNoticeMeta({
          type: stType,
          poster: `${getOriginFromRequest(req)}/pictorium.png`,
          id: noticeCatalogId(NOTICE_MISSING_TVDB_KEY),
          name: NOTICE_MISSING_TVDB_KEY_TITLE,
          description: NOTICE_MISSING_TVDB_KEY_DESCRIPTION,
        })],
      })
    }
    // Shared whole-upstream budget (10s): starts BEFORE the provider
    // fetch and covers list fetch, id resolution, details and final
    // IMDb/logo enrichment. Combined with the incoming request signal
    // (client disconnect) — first abort wins, no Promise.race leaks.
    // Per-step caps stay via combineAbortSignals(budget, STEP_MS).
    const incomingSignal = (req as unknown as { signal?: AbortSignal }).signal ?? undefined
    const customBudgetSignal = combineAbortSignals(incomingSignal, CATALOG_CUSTOM_BUDGET_MS)

    const providerResult = await fetchUnifiedCatalogResult(customCat2.url, { apiKey, mdblistKey, tvdbKey, limit: 500, datasetId: customCat2.datasetId, userId: scopedUser, traktUserId: scopedUser, sortBy: customCat2.sortBy, sortHow: customCat2.sortHow, signal: customBudgetSignal })
    // Interrupted provider pagination (abort/page error) is servable
    // but partial: flag it so the body caches short (60s) and the retry
    // refetches instead of freezing a shifted window for an hour.
    if (providerResult.incomplete) customBudgetIncomplete = true
    // Auth Trakt non risolta (disconnesso/transient/fencing illeggibile):
    // il body (vuoto o pubblico) non deve mai congelare a lungo — stati
    // espliciti, mai downgrade silenziosi, retry alla riconnessione.
    // Su identità non verificata la cache esterna è comunque bypassata
    // (vedi lookup sopra e coda prima del cacheSet).
    if (
      providerResult.status === "connection_required" ||
      providerResult.status === "temporary" ||
      traktUnfencedPrivate
    ) {
      customBudgetIncomplete = true
    }
    traktPrivateServed = providerResult.traktPrivate === true
    let items = providerResult.items
    // Se la lista è mista o contiene mediatype, filtra in base al tipo di catalogo richiesto
    if (customCat2.type === "mixed") {
      if (stType === "movie") {
        items = items.filter((it) => it.mediatype !== "show" && it.mediatype !== "tv" && it.mediatype !== "anime")
      } else {
        items = items.filter((it) => it.mediatype !== "movie")
      }
    }

    const skip = typeof extra.skip === "number" && extra.skip > 0 ? extra.skip : 0
    isCustomGenreFiltered = !isUnfilteredCatalogGenre(extra.genre)

    // Stable pagination in source order: dedupe on globally-unique
    // resolved TMDB ids BEFORE applying skip/page-20 — never slice raw
    // candidates first (raw duplicates/unresolvable rows before the
    // window would otherwise short-change the page and shift later
    // pages). The scan resolves bounded 20-row strides in order and
    // stops once the window proves full (skip+20 unique, or the first
    // 100 unique when a genre filter applies at the tail), so the first
    // page of an indexed list costs zero /find calls and a late-tail
    // page never resolves all 500 rows. Direct tmdb ids dedupe with no
    // I/O but keep source order.
    const uniqueTarget = isCustomGenreFiltered ? 100 : skip + 20
    const seenTmdb = new Set<number>()
    const uniqueResolved: typeof items = []
    const RESOLVE_STRIDE = 20
    // A /find that THROWS (timeout/outage/abort) is transient: the row
    // drops but later rows shift into its rank, so the window is only a
    // prefix guess — flag incomplete (short TTL, retry recovers). A
    // confirmed miss (resolves null, no throw) is NOT transient: the row
    // genuinely has no TMDB id and later rows legitimately take its place.
    let scanTransientFailure = false
    let scanned = 0
    for (; scanned < items.length && uniqueResolved.length < uniqueTarget; scanned += RESOLVE_STRIDE) {
      if (customBudgetSignal.aborted) break
      const stride = items.slice(scanned, scanned + RESOLVE_STRIDE)
      const resolvedStride = await concurrentMap(stride, async (item) => {
        if (customBudgetSignal.aborted) return null
        const direct = Number(item.tmdb)
        if (direct > 0) return item
        const itemSignal = combineAbortSignals(customBudgetSignal, CATALOG_TMDB_TIMEOUT_MS)
        if (item.imdb && apiKey) {
          try {
            const found = (await tmdbFindByImdb(item.imdb, stType === "movie" ? "movie" : "tv", apiKey, itemSignal)) || 0
            if (found) {
              item.tmdb = found
              return item
            }
          } catch {
            // transient /find failure (not a confirmed miss) → the
            // window may have shifted: drop the row but flag it.
            scanTransientFailure = true
          }
        }
        if (item.tvdb && apiKey) {
          try {
            const found = (await tmdbFindByTvdb(item.tvdb, stType === "movie" ? "movie" : "tv", apiKey, itemSignal)) || 0
            if (found) {
              item.tmdb = found
              return item
            }
          } catch {
            scanTransientFailure = true
          }
        }
        return null
      }, 5)
      for (const entry of resolvedStride) {
        if (!entry) continue
        const entryId = Number(entry.tmdb)
        if (entryId > 0 && !seenTmdb.has(entryId)) {
          seenTmdb.add(entryId)
          uniqueResolved.push(entry)
          if (uniqueResolved.length >= uniqueTarget) break
        }
      }
    }
    // Honesty about stable skip: when the budget dies (or the scan stops
    // early) before proving skip+20 unique, earlier unresolved rows may
    // shift the window — serve what resolved but flag partial so the
    // body caches short and the retry recovers instead of freezing.
    if (customBudgetSignal.aborted) customBudgetIncomplete = true
    if (uniqueResolved.length < uniqueTarget && scanned < items.length) customBudgetIncomplete = true
    // A transient /find failure (throw, not confirmed miss) may have
    // shifted the window: serve what resolved but short-TTL the body.
    if (scanTransientFailure) customBudgetIncomplete = true

    const pagedItems = isCustomGenreFiltered ? uniqueResolved.slice(0, 100) : uniqueResolved.slice(skip, skip + 20)

    // Pipelined per-item (no whole-batch barrier): details then
    // imdb/poster/logo sequentially within each item task, concurrency 5
    // across titles. A fast item's enrichment no longer waits for a slow
    // item's details; order preserved by concurrentMap index slots.
    let detailsTransientFailure = false
    const enrichCustomItem = async (item: (typeof uniqueResolved)[number]): Promise<StremioMeta | null> => {
      const tmdbId = Number(item.tmdb)
      if (!tmdbId) return null
      let details: TMDBDetails | null = null
      // C1: source-present rows keep the plain details fetch (no append
      // payload); source-missing rows fetch details+external_ids in one
      // round trip and only fall back to the standalone lookup when the
      // appended id is absent/invalid - an independently available/cached
      // external_ids may still resolve, so a missing append is never
      // treated as a standalone miss.
      let appendedImdb: string | null = null
      if (apiKey) {
        try {
          const detailsSignal = combineAbortSignals(customBudgetSignal, CATALOG_TMDB_TIMEOUT_MS)
          if (item.imdb) {
            details = await getDetails(stType === "movie" ? "movie" : "tv", tmdbId, tmdbLang, apiKey, detailsSignal, CATALOG_TMDB_TIMEOUT_MS)
          } else {
            details = await getDetailsWithExternalIds(stType === "movie" ? "movie" : "tv", tmdbId, tmdbLang, apiKey, detailsSignal, CATALOG_TMDB_TIMEOUT_MS)
            const rawAppend = details?.external_ids?.imdb_id
            if (typeof rawAppend === "string" && CATALOG_IMDB_ID_RE.test(rawAppend.trim())) appendedImdb = rawAppend
          }
        } catch {
          details = null
          detailsTransientFailure = true
        }
      }
      const title = details?.title || details?.name || item.title || "Titolo"
      const releaseInfo = (details?.release_date || details?.first_air_date || (item.year ? String(item.year) : "")).slice(0, 4) || undefined
      const r = {
        tmdbId,
        imdb: item.imdb,
        title,
        releaseInfo,
        genres: (details?.genres || []).map((g) => g.name).filter(Boolean),
        backdropPath: details?.backdrop_path ?? null,
        description: details?.overview ?? undefined,
        voteAverage: details?.vote_average ?? undefined,
      }
      // Final enrichment rides the same shared deadline: per-step caps
      // via combined signals, cancellation at the 10s bound, no extra
      // background work past it.
      const enrichSignal = combineAbortSignals(customBudgetSignal, CATALOG_TMDB_TIMEOUT_MS)
      // No list-positional rank is injected here: the badge rank resolves
      // live at render from the explicitly selected ranking source
      // (JustWatch default, or a deliberately chosen custom list via the
      // trendRank channel). Passing the list position as `animerank`
      // made every imported list behave as its own ranking source and
      // let it override the selected source (animeRank wins over
      // trendRank in badge precedence). The anime catalog branch below
      // keeps its genuine MDBList-chart `animerank`.
      // H3: poster URLs are synchronous from the request context (mapping
      // + shape resolved once) — no per-row defaults/store work; the logo
      // fetch is skipped on landscape rows (it would be dropped anyway).
      const posterAndShape = await buildPosterRowUrls(posterCtx, stType, r.tmdbId)
      const [imdbId, logo] = await Promise.all([
        r.imdb ? Promise.resolve(r.imdb) : (appendedImdb ?? resolveImdbId(stType === "movie" ? "movie" : "tv", r.tmdbId, apiKey, CATALOG_TMDB_TIMEOUT_MS, enrichSignal)),
        rowLogoSuppressed(posterAndShape.posterShape, posterAndShape.landscapePoster)
          ? Promise.resolve(undefined)
          : (apiKey ? catalogLogo(stType === "movie" ? "movie" : "tv", r.tmdbId, apiKey, titleLang, customBudgetSignal) : Promise.resolve(undefined)),
      ])
      const { poster, banner, landscapePoster, posterShape } = posterAndShape
      const background = catalogBackground(r.backdropPath)
      return {
        id: catalogMetaId(imdbId, r.tmdbId),
        type: stType,
        name: r.title,
        poster,
        posterShape,
        background,
        banner,
        landscapePoster,
        logo: catalogLogoForShape(posterShape, logo, landscapePoster),
        releaseInfo: r.releaseInfo,
        // Final enrichment rides the shared custom budget (same deadline as
        // the details/logo steps): no per-row cap that can outlive it.
        imdbRating: await cinemetaImdbOrTmdb(imdbId, r.voteAverage, stType === "movie" ? "movie" : "tv", enrichSignal),
        genres: r.genres,
        description: r.description,
      }
    }
    if (isCustomGenreFiltered) {
      // M6: genre-filtered customs used to enrich up to 100 rows (each a
      // details + logo fetch) before the tail genre filter dropped most
      // of them. Enrich in strides of 20 and stop as soon as enough rows
      // survive the same genre predicate the tail filter applies. The
      // tail window slice (`slice(skip)`) below is preserved verbatim, so
      // the stride target accounts for it (skip + 20 survivors).
      const genreNameMap = await tmdbGenreNames(stType, apiKey, tmdbLang)
      const strideSurvivors: StremioMeta[] = []
      const ENRICH_STRIDE = 20
      const skipForStride = typeof extra.skip === "number" && extra.skip > 0 ? extra.skip : 0
      const wantSurvivors = skipForStride + 20
      for (let s = 0; s < pagedItems.length && strideSurvivors.length < wantSurvivors; s += ENRICH_STRIDE) {
        if (customBudgetSignal.aborted) break
        const strideRows = (await concurrentMap(pagedItems.slice(s, s + ENRICH_STRIDE), enrichCustomItem, 5))
          .filter((m): m is StremioMeta => m !== null)
        strideSurvivors.push(...filterMetasByCatalogGenre(strideRows, extra.genre as string, genreNameMap))
      }
      if (customBudgetSignal.aborted) customBudgetIncomplete = true
      metas = strideSurvivors
    } else {
      metas = (await concurrentMap(pagedItems, enrichCustomItem, 5)).filter((m): m is StremioMeta => m !== null)
    }
    if (customBudgetSignal.aborted) customBudgetIncomplete = true
    if (detailsTransientFailure) customBudgetIncomplete = true
  }
  }

  return { metas, isAddonCatalog, isCustomGenreFiltered, customBudgetIncomplete, traktPrivateServed, addonRankingExpiresAt }
}
