import { getDetails, getDetailsWithExternalIds, type TMDBDetails } from "@/lib/tmdb"
import { streamingRankingCatalogName } from "@/lib/ranking-source"
import { streamingRankingItemsFromPin } from "@/lib/streaming-ranking"
import { addonRankingRemainingMs, fetchAddonRanking } from "@/lib/addon-ranking"
import { fetchTop20Ranking } from "@/lib/top20-ranking"
import { buildNoticeMeta, noticeCatalogId, NOTICE_CUSTOM_RANKING_UNAVAILABLE, NOTICE_CUSTOM_RANKING_UNAVAILABLE_DESCRIPTION, NOTICE_CUSTOM_RANKING_UNAVAILABLE_TITLE } from "@/lib/notice-meta"
import { getOriginFromRequest } from "@/lib/poster-public-url"
import { getJWTitles, resolveJWGenreCode, JW_DIGITAL_MONETIZATION_TYPES } from "@/lib/justwatch"
import { GLOBAL_REGION_CODE } from "@/lib/regions"
import { concurrentMap } from "@/lib/episode-ordering"
import { CHART_LIVE_PIN_ID, pinnedFamilyRows } from "@/lib/chart-generation"
import { catalogLogo, catalogLogoForShape, catalogMetaId, cinemetaImdbOrTmdb, rowLogoSuppressed } from "./meta"
import { buildPosterRowUrls, catalogBackground } from "./poster-rows"
import { catalogResponse, isUnfilteredCatalogGenre } from "./request"
import { CATALOG_TMDB_TIMEOUT_MS, StremioMeta, catalogTimeoutSignal, log } from "./shared"
import type { BranchContext, BranchResult } from "./branch"

// Contatori key-missing per /api/status (solo memoria, mai segreti): quante
// risposte catalogo JW sono uscite vuote per mancanza chiave vs totale JW.
let jwCatalogRequests = 0

let jwKeyMissing = 0


export function getKeyMissingStats(): { catalogs: number; keyMissing: number } {
  return { catalogs: jwCatalogRequests, keyMissing: jwKeyMissing }
}

// Classifiche globali `pictorium-jw*` (Top 20, popular, trending).
export async function jwCatalog(ctx: BranchContext): Promise<Response | BranchResult> {
  const { req, extra, stType, catalogId, scopedUser, configParam, apiKey, mdblistKey, tvdbKey, userConfig, region, tmdbLang, titleLang, posterCtx, rankingSource, rankingCustom, chartPin, chartFloor, streamingRankingPin, streamingRankingCoords } = ctx
  let metas: StremioMeta[] = []
  let servedCanonical = false
  let isJwGenrePreFiltered = false
  let addonRankingExpiresAt: number | null = null
  // Legacy slot (Task F correction c2): JW ids are movie|series-only
  // (non-generic `all` already 404s at the route). Same fail-closed
  // narrowing as the sibling legacy branches above.
  if (stType === "all") {
    return catalogResponse({ metas: [] }, 404)
  }
  // Fix L12: la chiave si controlla PRIMA del fetch JustWatch
  jwCatalogRequests++
  if (!apiKey) {
    jwKeyMissing++
    log.debug("Catalog key-missing: no TMDB key", { catalogId })
    // No renewal drive here: the approved contract is zero upstream
    // calls on this path (renewal converges via keyed requests).
    return catalogResponse({
      metas: [buildNoticeMeta({ type: stType, poster: `${getOriginFromRequest(req)}/pictorium.png` })],
    })
  }
  // Custom-driven Top 20: the shared ranking service owns fetching,
  // slot filtering, id resolution and ordering. Provider errors surface
  // as an explicit (uncached) notice — never a silent JustWatch fallback.
  // The JW genre drill-down stays JustWatch-only; the tail post-filter
  // still applies to custom rows.
  let uniqueRows: Array<{ tmdbId: number; imdbId: string | null; title?: string | null | undefined; rank?: number | string | null }> = []
  const isJwPopularOrTrending =
    rankingSource.kind === "justwatch" &&
    (rankingSource.mode === "popular" || rankingSource.mode === "trending")

  if (isJwPopularOrTrending) {
    // Paginazione Stremio per Popolarità / Tendenze:
    // - Regione Mondiale (GL): popular/trending non supportati (fail-closed, nessun fallback nazionale).
    // - Genere: applicato server-side nella query JustWatch prima di offset; categorie non mappabili → vuoto.
    // - Pagine richieste via skip (offset=skip, first=20), overfetch disattivato per finestre disgiunte.
    if (region.code === GLOBAL_REGION_CODE) {
      return catalogResponse({ metas: [] })
    }
    const hasGenre = !isUnfilteredCatalogGenre(extra.genre)
    const jwGenreCode = hasGenre ? resolveJWGenreCode(extra.genre) : null
    if (hasGenre && !jwGenreCode) {
      // Categorie editoriali fuori scope (Supereroi, Vacanze, Commedie horror) → vuoto fail-closed
      return catalogResponse({ metas: [] })
    }
    if (hasGenre) {
      isJwGenrePreFiltered = true
    }
    const jwSortBy = rankingSource.mode === "popular" ? "POPULAR" : "TRENDING"
    const jwSkip = typeof extra.skip === "number" && extra.skip > 0 ? extra.skip : 0
    const isCanonicalWindow = !hasGenre && jwSkip === 0
    let servedFromPin = false
    if (isCanonicalWindow) {
      // Canonical default first page: content AND rank labels from the
      // SAME published family snapshot (ensured upfront) — never a live
      // window mixed with unrelated canonical ranks. Cold failure (no
      // snapshot) falls through to the live window below with
      // window-proven claims only.
      const pinnedPage = pinnedFamilyRows(chartPin)
      if (pinnedPage && pinnedPage.length > 0) {
        servedCanonical = true
        servedFromPin = true
        // No automatic rk= emission (Top-20-only contract): the badge
        // resolves live at render from the three authorized sources.
        uniqueRows = pinnedPage.slice(0, 20).map((it) => ({ tmdbId: it.tmdbId, imdbId: it.imdbId || null, title: it.title || null, rank: undefined }))
      }
    }
    if (!servedFromPin) {
      const rows = await getJWTitles({
        objectType: stType === "movie" ? "MOVIE" : "SHOW",
        country: region.code,
        first: 20,
        offset: jwSkip,
        sortBy: jwSortBy,
        language: tmdbLang,
        monetizationTypes: JW_DIGITAL_MONETIZATION_TYPES,
        genres: jwGenreCode ? [jwGenreCode] : undefined,
        overfetch: false,
        // Cycle-aware: variant windows stay live but in-slot fresh.
        minFetchedAtMs: chartFloor,
      })
      // Canonical Top-20 rows (the SAME published snapshot the default
      // page reads for order). No automatic rk= emission anywhere
      // (Top-20-only contract): badges resolve live at render.
      uniqueRows = rows.map((r) => {
        return { tmdbId: r.tmdbId, imdbId: r.imdbId || null, title: r.title || null, rank: undefined }
      })
    }
  } else {
    // Custom e Classifiche storiche: mantengono il comportamento Top 20 (skip >= 20 vuoto)
    const top20Skip = typeof extra.skip === "number" && extra.skip > 0 ? extra.skip : 0
    if (top20Skip >= 20) {
      // Windowed Top-N: pages past the Top 20 are strictly empty.
      uniqueRows = []
    } else {
      // Canonical rows come from the SAME published family snapshot the
      // rank badge reads (ensured upfront for this request): order and
      // rank labels never mix live ordering with unrelated canonical
      // ranks. Custom sources bypass chart snapshots entirely (their own
      // fetch owns ordering, as before).
      const ranking = rankingSource.kind === "justwatch"
        ? { status: "ok" as const, items: pinnedFamilyRows(chartPin) ?? [] }
        : rankingSource.kind === "streaming"
          ? streamingRankingItemsFromPin(
              streamingRankingPin ?? { id: CHART_LIVE_PIN_ID, snapshot: null },
              stType,
              streamingRankingCoords ?? {
                family: "",
                regionCode: region.code,
                regionLang: tmdbLang,
                section: stType === "movie" ? "movies" : "series",
              },
            )
          : rankingSource.kind === "addon"
            ? rankingCustom?.addon
              ? await fetchAddonRanking({
                custom: rankingCustom,
                slot: stType,
                apiKey,
                tvdbKey,
                userId: scopedUser,
                configParam,
                requestOrigin: getOriginFromRequest(req),
              }).then((res) => {
                if (res.status === "ok" || res.status === "empty") {
                  const remainingMs = addonRankingRemainingMs({
                    custom: rankingCustom,
                    slot: stType,
                    apiKey,
                    tvdbKey,
                    userId: scopedUser,
                    configParam,
                    requestOrigin: null,
                  })
                  addonRankingExpiresAt = Date.now() + (remainingMs ?? 0)
                }
                return res
              })
              : { status: "empty" as const, items: [], window: 20 as const, errorStatus: undefined }
            : await fetchTop20Ranking({
          slot: stType,
          source: rankingSource,
          regionCode: region.code,
          regionLang: tmdbLang,
          customCatalogs: userConfig?.customCatalogs,
          apiKey,
          mdblistKey,
          tvdbKey,
          userId: scopedUser,
        })
      if (ranking.status === "error") {
        log.debug("Top 20 ranking unavailable", { catalogId, status: ranking.errorStatus })
        return catalogResponse({
          metas: [buildNoticeMeta({
            type: stType,
            poster: `${getOriginFromRequest(req)}/pictorium.png`,
            id: noticeCatalogId(NOTICE_CUSTOM_RANKING_UNAVAILABLE),
            name: NOTICE_CUSTOM_RANKING_UNAVAILABLE_TITLE,
            description: `${NOTICE_CUSTOM_RANKING_UNAVAILABLE_DESCRIPTION} (lista: ${
              rankingCustom?.name ??
              (rankingSource.kind === "streaming" ? streamingRankingCatalogName(rankingSource.catalogId) : null) ??
              "custom"
            }, stato: ${ranking.errorStatus})`,
          })],
        })
      }
      // Imported sources keep real positions (including gaps after a
      // drop or a mixed-chart slot filter): page by rank, not array index.
      const rankedRows = rankingSource.kind === "addon" || rankingSource.kind === "streaming"
        ? ranking.items.filter((item) => item.rank > top20Skip && item.rank <= top20Skip + 20)
        : ranking.items.slice(top20Skip, top20Skip + 20)
      uniqueRows = rankedRows
        // No automatic rank override on any catalog row (Top-20-only
        // contract): the badge resolves live from the effective
        // ranking source at render.
        .map((item) => ({ tmdbId: item.tmdbId, imdbId: item.imdbId, title: item.title, rank: undefined }))
      // Canonical slice of the published snapshot: eligible for the
      // 12h fenced ready body (empty slices stay 60s via responseTtl).
      servedCanonical = true
    }
  }

  // Pipelined per-item (no whole-batch barrier): details then
  // imdb/poster/logo sequentially within each item task, concurrency 5
  // across titles. A fast item's enrichment no longer waits for a slow
  // item's details; order preserved by concurrentMap index slots.
  metas = (await concurrentMap(uniqueRows, async (row): Promise<StremioMeta | null> => {
    // H3: la riga JW porta già l'imdbId — niente append external_ids per
    // quelle righe (un solo fetch details invece di details+append); le
    // righe senza imdbId tengono il colpo singolo details+external_ids
    // (D4). Il logo non parte sulle righe landscape (verrebbe scartato).
    // Tetto fail-open: uno straggler non appende tutto il catalogo (la
    // sequenza details-prima resta quella storica: stesso ordine fetch).
    const rowMedia = stType === "movie" ? "movie" : "tv"
    let d: TMDBDetails | null = null
    try {
      const fetched = row.imdbId
        ? await getDetails(rowMedia, row.tmdbId, tmdbLang, apiKey, catalogTimeoutSignal(), CATALOG_TMDB_TIMEOUT_MS)
        : await getDetailsWithExternalIds(rowMedia, row.tmdbId, tmdbLang, apiKey, catalogTimeoutSignal(), CATALOG_TMDB_TIMEOUT_MS)
      // Fail-open come il ramo piattaforme: il titolo JustWatch resta
      // anche senza dettagli (prima la riga veniva scartata del tutto).
      if (fetched?.id) d = fetched
    } catch {
      d = null
    }
    if (!d && !(row.title && row.title.length > 0)) return null
    const posterAndShape = await buildPosterRowUrls(posterCtx, stType, row.tmdbId)
    const logo = rowLogoSuppressed(posterAndShape.posterShape, posterAndShape.landscapePoster) || !apiKey
      ? undefined
      : await catalogLogo(rowMedia, row.tmdbId, apiKey, titleLang)
    const imdbId = row.imdbId || d?.external_ids?.imdb_id || null
    const { poster, banner, landscapePoster, posterShape } = posterAndShape
    const background = catalogBackground(d?.backdrop_path ?? null)
    return {
      id: catalogMetaId(imdbId, row.tmdbId),
      type: stType,
      name: d?.title || d?.name || row.title || "",
      poster,
      posterShape,
      background,
      banner,
      landscapePoster,
      logo: catalogLogoForShape(posterShape, logo, landscapePoster),
      releaseInfo: (d?.release_date || d?.first_air_date || "").slice(0, 4) || undefined,
      imdbRating: await cinemetaImdbOrTmdb(imdbId, d?.vote_average, stType === "movie" ? "movie" : "tv"),
      genres: (d?.genres || []).map((g) => g.name).filter(Boolean),
      description: d?.overview ?? undefined,
    }
  }, 5)).filter((m): m is StremioMeta => m !== null)

  return { metas, servedCanonical, isJwGenrePreFiltered, addonRankingExpiresAt }
}
