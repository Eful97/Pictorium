import { NextRequest } from "next/server"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { cacheGetShared, cacheSet, hashUserFragment } from "@/lib/cache"
import { getServerDefaultsChecked, getServerDefaultsForUser } from "@/lib/server-defaults"
import { getScopedUserId, userExists, userRateLimitKey } from "@/lib/user-auth"
import { touchUserActivity } from "@/lib/user-activity"
import { POSTER_URL_VERSION } from "@/lib/render-version"
import { decodeConfig, type PictoriumUserConfig } from "@/lib/config-token"
import { resolveUserApiKeys } from "@/lib/tmdb"
import { resolveRankingSource } from "@/lib/ranking-source"
import { streamingRankingCoordinates } from "@/lib/streaming-ranking"
import { addonRankingSourceKey } from "@/lib/addon-ranking"
import { findRankingCustomCatalog } from "@/lib/custom-ranking"
import { detectCatalogProvider, isTraktUserContentUrl } from "@/lib/catalog-provider-detect"
import { resolveJWGenreCode } from "@/lib/justwatch"
import { getRegionDef, pickSavedUiLang, sanitizeWatchRegion } from "@/lib/regions"
import { withRankUrlTokens, type RankUrlContext } from "@/lib/rank-url-token"
import { getCatalogEpoch } from "@/lib/catalog-epoch"
import { filterUnreleasedMovies, isUnreleasedFilterCatalog, type UnreleasedFilterCtx } from "./catalog-handler/unreleased-filter"
import { prefillMdbRatings } from "@/lib/ratings"
import { resolveRatingSources } from "@/lib/rating-weights"
import { normalizeCatalogId, normalizeCatalogIdKeys, normalizeCatalogIdList } from "@/lib/catalog-definitions"
import { STREAMING_CATALOG_ID_PREFIX, STREAMING_SOURCE_HEADER, genericSelectionRegionDef, isGenericStreamingCatalogId, jwFallbackSupported, parseGenericStreamingCatalogId, parseStreamingCatalogId, type StreamingActualSource } from "@/lib/streaming-catalogs"
import { sanitizeSeasonalCustomKeywords } from "@/lib/seasonal-theme"
import { CHART_LIVE_PIN_ID, chartPinCacheFragment, familySlotEndMs, familySlotFloorMs, pinChartFamily, CHART_READY_TTL_MS, type ChartFamilyPin } from "@/lib/chart-generation"
import { ensureFreshChartFamily } from "@/lib/chart-renewal"
import { normalizeCatalogShapeKeys } from "@/lib/catalog-shape"
import { sanitizeCatalogLayouts } from "@/lib/catalog-layout"
import { resolveTitleLang } from "@/lib/title-language"
import { customCatalogSortFragment, type CustomCatalogConfig } from "@/lib/types"
import { PLATFORM_JW_PACKAGES, chartFamilyForCatalogRequest, resolveCatalogSeasonalTheme } from "./catalog-handler/chart"
import { filterMetasByCatalogGenre, tmdbGenreNames, withMovieCatalogHints } from "./catalog-handler/meta"
import { buildPosterRowContext } from "./catalog-handler/poster-rows"
import { catalogResponse, hashFragment, isKnownCatalogId, isUnfilteredCatalogGenre, normalizeCatalogType, originCacheFragment, parseCatalogExtra, resolveCatalogRegionWithDefaults } from "./catalog-handler/request"
import { StremioMeta, log } from "./catalog-handler/shared"
import { animeCatalog } from "./catalog-handler/anime"
import type { BranchContext, BranchResult } from "./catalog-handler/branch"
import { customCatalog } from "./catalog-handler/custom"
import { jwCatalog } from "./catalog-handler/jw"
import { platformCatalog } from "./catalog-handler/platform"
import { searchCatalog } from "./catalog-handler/search"
import { genericStreamingCatalog } from "./catalog-handler/stream"

export { parseCatalogExtra, resolveCatalogRegionWithDefaults } from "./catalog-handler/request"
export { normalizeCatalogRating, normalizeCatalogRatingString } from "./catalog-handler/meta"
export { chartFamilyForCatalogRequest, resolveCatalogSeasonalTheme } from "./catalog-handler/chart"
export { getKeyMissingStats } from "./catalog-handler/jw"

/** TTL cache risposte catalogo non vuote: 1h dalla generazione (esplicito,
 *  vince sul refresh schedulato del tag `catalog`, che resta per poster/logo). */
export const CATALOG_TTL_MS = 60 * 60 * 1000

/** TTL catalogo vuoto: resta 60s (errori transient non congelati). */
export const CATALOG_EMPTY_TTL_MS = 60_000

/**
 * Risposta catalogo Stremio. Il profilo arriva da query (`?u=`) o dal path
 * (`/u/<uuid>/catalog/...`): il parametro è esplicito così entrambi i route
 * condividono la stessa logica.
 */
export async function pictoriumCatalog(
  req: NextRequest,
  mediaType: string,
  rawId: string,
  userParam: string | null,
  configParam: string | null,
  extraSegments?: string[] | string | null,
): Promise<Response> {
  const post: { ctx?: UnreleasedFilterCtx; rank?: RankUrlContext } = {}
  const res = await pictoriumCatalogInner(req, mediaType, rawId, userParam, configParam, extraSegments, post)
  // Opt-in `hideUnreleasedMovies`: filtro sulla risposta, dopo la cache del body.
  const visible = post.ctx ? await filterUnreleasedMovies(res, post.ctx) : res
  // `rc=` (rank version in the poster URL): also after the body cache, so a
  // cached body never serves the URL of a previous rank.
  return post.rank ? withRankUrlTokens(visible, post.rank) : visible
}

async function pictoriumCatalogInner(
  req: NextRequest,
  mediaType: string,
  rawId: string,
  userParam: string | null,
  configParam: string | null,
  extraSegments: string[] | string | null | undefined,
  post: { ctx?: UnreleasedFilterCtx; rank?: RankUrlContext },
): Promise<Response> {
  // Namespace per il rate-limit (multi-user): risolto PRIMA del bucket così
  // il flood su `?u=vittima` non brucia la quota del proprietario.
  // NB: userParam qui è già canonico (path vince, vedi route /u/): nessuna
  // doppia identità a questo livello.
  // Spazi inventati → anonimo PRIMA del rate-limit (v1.23.0): un UUID
  // inesistente non crea un bucket nuovo a ogni rotazione, e niente cache key
  // separate per gli spazi fantasma.
  let scopedUser = getScopedUserId(userParam)
  if (scopedUser && !(await userExists(scopedUser))) scopedUser = null
  const rl = await rateLimit(scopedUser ? userRateLimitKey(req, scopedUser) : rateLimitKey(req), "catalog")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)

  // Alias legacy: gli addon Stremio installati prima del rename usano ID
  // `posterium-*` — vengono normalizzati al canonico `pictorium-*`.
  const catalogId = normalizeCatalogId(rawId.replace(/\.json$/, ""))
  // Generic `pictorium-stream2-*` ids encode service + chart-country +
  // section + source + variant (up to 160 chars); legacy ids stay under 80.
  if (catalogId.length > 160) return catalogResponse({ metas: [] })
  // C4: tipo ignoto → 400 invece di servire silenziosamente dati series.
  // `all` è valido solo per i cataloghi misti generici (controllo sotto).
  const stType = normalizeCatalogType(mediaType)
  if (!stType) return catalogResponse({ metas: [] }, 400)
  const extra = parseCatalogExtra(extraSegments, req.nextUrl.searchParams)
  // Namespace utente (multi-user): null con flag OFF o senza `?u=` → path
  // globale byte-identico a oggi. Con `u` → SOLO namespace, mai fallback.
  // Già risolto sopra insieme alla verifica di esistenza (spazi inventati →
  // anonimo, niente cache key separate): nessuna seconda lettura qui.
  // Attività di lettura per il cleanup inattivi (throttled, fire-and-forget).
  if (scopedUser) touchUserActivity(scopedUser)
  // Chiavi effettive (slice 2): esplicite della richiesta > namespace utente
  // (solo con `?u=`) > env d'istanza. La chiave effettiva entra nel cache key
  // (hash) così un catalogo vuoto servito senza chiave non avvelena quelli
  // keyed (D3) e due namespace non collidono.
  const resolvedKeys = await resolveUserApiKeys(req, scopedUser)
  const apiKey = resolvedKeys.tmdb.key
  // Chiave MDBList (anime/custom): senza chiave né fallback la lista usa il
  // fallback pubblico (vedi ramo anime sotto).
  const mdblistKey = resolvedKeys.mdblist.key
  // Chiave TVDB (liste custom TVDB, BYOK): richiesta esplicita > namespace
  // utente > env d'istanza. Senza, i cataloghi TVDB escono con notice.
  const tvdbKey = resolvedKeys.tvdb.key
  const effectiveDefaults = scopedUser ? await getServerDefaultsForUser(scopedUser) : await getServerDefaultsChecked()
  let userConfig: Partial<PictoriumUserConfig> | null = null
  if (configParam) {
    userConfig = decodeConfig(configParam)
  }
  if (!userConfig) {
    userConfig = {
      disabledCatalogIds: effectiveDefaults.disabledCatalogIds,
      customCatalogs: effectiveDefaults.customCatalogs,
      rankingSourceMovie: effectiveDefaults.rankingSourceMovie,
      rankingSourceSeries: effectiveDefaults.rankingSourceSeries,
      catalogRenames: effectiveDefaults.catalogRenames,
      catalogOrder: effectiveDefaults.catalogOrder,
      catalogShapes: effectiveDefaults.catalogShapes,
      catalogLayouts: effectiveDefaults.catalogLayouts,
      hideUnreleasedMovies: effectiveDefaults.hideUnreleasedMovies,
    } as PictoriumUserConfig
  }
  if (userConfig.hideUnreleasedMovies === undefined) userConfig.hideUnreleasedMovies = effectiveDefaults.hideUnreleasedMovies
  // Config salvate prima del rename possono contenere ID `pictorium-*`:
  // normalizza al canonico `pictorium-*` così filtri/ordini/rinomine restano validi.
  userConfig.disabledCatalogIds = normalizeCatalogIdList(userConfig.disabledCatalogIds)
  userConfig.catalogOrder = normalizeCatalogIdList(userConfig.catalogOrder)
  userConfig.catalogRenames = normalizeCatalogIdKeys(userConfig.catalogRenames)
  userConfig.catalogShapes = normalizeCatalogShapeKeys(userConfig.catalogShapes as Record<string, string> | undefined)
  // Partial token merge: a token carrying only the ranking selection must not
  // lose the custom catalogs stored in the namespace defaults (the selection
  // references them by id). Same rule as the manifest composition.
  if (userConfig.customCatalogs === undefined) userConfig.customCatalogs = effectiveDefaults.customCatalogs
  if (userConfig.rankingSourceMovie === undefined) userConfig.rankingSourceMovie = effectiveDefaults.rankingSourceMovie
  if (userConfig.rankingSourceSeries === undefined) userConfig.rankingSourceSeries = effectiveDefaults.rankingSourceSeries
  // Per-catalog shapes follow the same partial-token rule: a token carrying
  // only the ranking selection must not lose the namespace shape map.
  if (userConfig.catalogShapes === undefined) userConfig.catalogShapes = normalizeCatalogShapeKeys(effectiveDefaults.catalogShapes)
  if (userConfig.catalogLayouts === undefined) userConfig.catalogLayouts = effectiveDefaults.catalogLayouts
  userConfig.catalogLayouts = sanitizeCatalogLayouts(userConfig.catalogLayouts)
  // Opt-in streaming selections (service + country): same partial-token
  // rule. Absent in BOTH token and namespace = legacy behavior; explicit
  // [] anywhere wins over the other side (device cleared is real, never
  // backfilled from the namespace/instance fill).
  if (userConfig.streamingSelections === undefined) userConfig.streamingSelections = effectiveDefaults.streamingSelections
  // Epoch globale + hash dei server defaults: frammenti di freschezza per TUTTI
  // i cache key di questo handler (ricerche + catalogo). Su deploy
  // multi-istanza la `cacheInvalidate("stremio")` del save non raggiunge le
  // altre istanze — senza questi frammenti un body cachato (con vecchi poster
  // URL) resterebbe servito fino alla scadenza (1h). Ogni save
  // (mapping/defaults) fa bump dell'epoch.
  const epoch = await getCatalogEpoch(scopedUser)
  // Freshness covers the whole defaults blob (catalogShapes included) plus the
  // config-token hash below: a per-catalog format change rotates the key via
  // sdHash (namespace save) or cfg (token override) with no extra fragment.
  const sdHash = hashFragment(JSON.stringify(effectiveDefaults))
  const freshness = `:e${epoch}:sd${sdHash}${originCacheFragment(req)}`
  // Regione classifiche (JustWatch + FlixPatrol) e lingua titoli: entra in ogni
  // cache key così cataloghi di paesi diversi non si avvelenano a vicenda.
  // Opt-in streaming selection (service + country): a malformed or
  // unresolvable selection id is 404 (never a legacy-region fallback), and
  // the media section is part of the identity — a movies id under
  // /catalog/series (or vice versa) is 404 instead of serving the sibling
  // section. The selection country OVERRIDES the global region for every
  // coordinate below (chart group, metadata language, poster region), so
  // e.g. Netflix Italy and Hulu USA coexist with isolated cache rows and no
  // false global-region rank context.
  // Generic selections (Task F: `pictorium-stream2-*`, any indexed service ×
  // chart-country × section/source/variant) follow the same rules. `all`
  // (mixed overall) is only valid on a generic `all` id under
  // /catalog/all — anywhere else it is 404, never a silent series fill.
  const streamingSel = catalogId.startsWith(STREAMING_CATALOG_ID_PREFIX)
    ? parseStreamingCatalogId(catalogId)
    : null
  if (catalogId.startsWith(STREAMING_CATALOG_ID_PREFIX) && !streamingSel) {
    return catalogResponse({ metas: [] }, 404)
  }
  if (streamingSel && (streamingSel.section === "movies") !== (stType === "movie")) {
    return catalogResponse({ metas: [] }, 404)
  }
  const genericSel = isGenericStreamingCatalogId(catalogId)
    ? parseGenericStreamingCatalogId(catalogId)
    : null
  if (isGenericStreamingCatalogId(catalogId) && !genericSel) {
    return catalogResponse({ metas: [] }, 404)
  }
  if (genericSel) {
    const wantType = genericSel.section === "movies" ? "movie" : genericSel.section === "series" ? "series" : "all"
    if (stType !== wantType) {
      return catalogResponse({ metas: [] }, 404)
    }
  } else if (stType === "all") {
    return catalogResponse({ metas: [] }, 404)
  }
  const baseRegion = resolveCatalogRegionWithDefaults(req, userConfig, effectiveDefaults)
  const region = streamingSel
    ? getRegionDef(streamingSel.country)
    : genericSel
      ? genericSelectionRegionDef(genericSel)
      : baseRegion
  post.rank = { req, region, defaults: effectiveDefaults, userConfig, configParam, scopedUser, apiKey, mdblistKey, tvdbKey }
  const tmdbLang = region.lang
  const titleLang = resolveTitleLang(tmdbLang, userConfig?.titleLang, effectiveDefaults.titleLang)
  // Saved UI language (token > defaults) wins over the region language: regions
  // without a national chart (e.g. vi) would otherwise fall back to Global/en.
  const savedLang = pickSavedUiLang(userConfig?.lang, effectiveDefaults.lang)
  const posterLang = savedLang ?? tmdbLang.slice(0, 2).toLowerCase()
  const regionFragment = `:r${region.code}${savedLang ? `:l${savedLang}` : ""}`
  // Filtro titoli non ancora usciti (film e serie): stessa regione del poster (region.code).
  // Liste JW dinamiche "upcoming" escluse: sono per definizione solo titoli non ancora usciti.
  const isUpcomingList = userConfig.customCatalogs?.some((c) => c.id === catalogId && /^justwatch:upcoming\b/.test(c.url ?? "")) === true
  if (userConfig.hideUnreleasedMovies === true && apiKey && !isUpcomingList && isUnreleasedFilterCatalog(catalogId)) {
    post.ctx = { regionCode: region.code, extraRegionCode: sanitizeWatchRegion(userConfig.preRegion2 ?? effectiveDefaults.preRegion2), lang: tmdbLang, apiKey }
  }

  // Global Top 20 ranking source for this slot (movie/series). Platform,
  // anime and streaming catalogs never read it, and the cache fragment below
  // applies to global JustWatch catalogs only, so switching the selection
  // never invalidates platform/anime entries. Credential/namespace isolation
  // rides on the existing ak/mk/tv/u/cfg/sd hashes plus the unified fetch key.
  // Resolved BEFORE the refresh below: a custom-sourced JW catalog never
  // triggers JW refresh traffic (approved no-JW contract for custom).
  // (`all` has no ranking slot: it resolves as series, unused downstream.)
  const rankingSource = resolveRankingSource(
    {
      customCatalogs: userConfig?.customCatalogs,
      streamingSelections: userConfig?.streamingSelections,
      rankingSourceMovie: userConfig?.rankingSourceMovie,
      rankingSourceSeries: userConfig?.rankingSourceSeries,
    },
    stType === "all" ? "series" : stType,
  )
  const rankingCustom = rankingSource.kind === "custom" || rankingSource.kind === "addon"
    ? findRankingCustomCatalog(userConfig?.customCatalogs, rankingSource.customId)
    : undefined
  const rankingFragment = !catalogId.startsWith("pictorium-jw")
    ? ""
    : rankingSource.kind === "custom" && rankingCustom
      ? `:rs${hashFragment(`${rankingSource.customId}:${rankingCustom.url}:${rankingCustom.datasetId ?? ""}`)}`
      : rankingSource.kind === "addon" && rankingCustom?.addon
        ? `:rsa${addonRankingSourceKey(rankingCustom.addon)}`
        : rankingSource.kind === "streaming"
          ? `:rss${hashFragment(rankingSource.catalogId)}`
          : rankingSource.kind === "justwatch" && rankingSource.mode !== "charts"
            ? `:rsjw_${rankingSource.mode}`
          : ":rsjw"

  // Fixed chart cycles, simplified: ONE independent snapshot per canonical
  // family (no all-source barrier). The family for this request resolves from
  // the catalog id + ranking selection upfront. One request to its catalog
  // refreshes THAT stale list only — never unrelated platforms, anime, or
  // modes. The pin is immutable for this request and carries the generation
  // fence for ready-body keys plus the canonical rows for order + rank
  // labels. Group identity is region + language (plus the effective
  // MDBList key hash for anime only): keyed vs public anime never share rows,
  // while JW/platform rows never depend on unrelated MDB credentials.
  // Requests that cannot serve rows do zero chart I/O (fail-closed before
  // any fetch): keyless JW catalogs (notice path), GLOBAL popular/trending
  // (unsupported), and unmapped-genre popular/trending windows (empty path).
  // Same approved contracts as before.
  let chartFamily = chartFamilyForCatalogRequest(catalogId, stType, rankingSource, region.code)
  if (chartFamily && catalogId.startsWith("pictorium-jw") && !apiKey) {
    chartFamily = null
  } else if (
    chartFamily &&
    rankingSource.kind === "justwatch" &&
    (rankingSource.mode === "popular" || rankingSource.mode === "trending") &&
    !isUnfilteredCatalogGenre(extra.genre) &&
    !resolveJWGenreCode(extra.genre)
  ) {
    chartFamily = null
  }
  // Charts pages past the Top 20 serve []: nothing consumes the snapshot, so
  // the pin is read-only (no refresh fetch for an empty page).
  const chartEnsure =
    chartFamily !== null &&
    !(catalogId.startsWith("pictorium-jw") &&
      rankingSource.kind === "justwatch" &&
      (rankingSource.mode === undefined || rankingSource.mode === "charts") &&
      (typeof extra.skip === "number" && extra.skip >= 20))
  // Cycle-aware freshness floor for in-scope source caches: the family's own
  // slot start (00/06/12/18 for JW families, 00/12 otherwise). Entries fetched
  // before the current slot start are refreshed, never stamped as in-slot.
  const chartFloor = chartFamily ? familySlotFloorMs(chartFamily) : undefined

  const chartPin: ChartFamilyPin = chartFamily
    ? (chartEnsure
      ? await ensureFreshChartFamily({
        regionCode: region.code,
        regionLang: tmdbLang,
        mdblistKey,
        tmdbLang,
        tmdbKey: apiKey,
        family: chartFamily,
      })
      : await pinChartFamily({ regionCode: region.code, regionLang: tmdbLang, mdblistKey, family: chartFamily }))
    : { id: CHART_LIVE_PIN_ID, snapshot: null }
  const chartCgFragment = chartFamily ? chartPinCacheFragment(chartPin) : ""

  // Imported Top 10 ranking source: the global Top 20 catalog reads the SAME
  // pinned family its own list serves (official ranks 1..10, no invented
  // 11..20). Pinned BEFORE the response cache key so a publish invalidates
  // ready bodies immediately, and only when this request actually consumes
  // the rows (JW catalog, TMDB key present, window inside the Top 20). Other
  // catalogs keep zero ranking chart I/O (their badges resolve at render).
  const streamingRankingNeeded =
    rankingSource.kind === "streaming" &&
    stType !== "all" &&
    catalogId.startsWith("pictorium-jw") &&
    !!apiKey &&
    !(typeof extra.skip === "number" && extra.skip >= 20)
  const streamingRankingCoords = streamingRankingNeeded
    ? streamingRankingCoordinates(rankingSource.catalogId)
    : null
  const streamingRankingPin: ChartFamilyPin | null = streamingRankingCoords
    ? await ensureFreshChartFamily({
      regionCode: streamingRankingCoords.regionCode,
      regionLang: streamingRankingCoords.regionLang,
      tmdbLang: streamingRankingCoords.regionLang,
      family: streamingRankingCoords.family,
    })
    : null
  const streamingRankingCgFragment = streamingRankingPin
    ? chartPinCacheFragment(streamingRankingPin)
    : ""

  // Actual source disclosure for opt-in streaming selections (honest public
  // labels): the family pin was resolved upfront with zero extra I/O, so its
  // provenance is free. The predicate below is request-window-only plus pin
  // state, so cache HIT and MISS agree for the identical request: the old hit
  // path keyed on snapshot existence alone and overclaimed the canonical
  // provenance for cached skip/genre variant windows whose miss says
  // "unknown". Only the canonical DEFAULT window (skip 0, no genre filter
  // of any kind — mapped, unmapped or GLOBAL-local — and ungated) reports
  // the winning snapshot source, even when the snapshot is a genuine empty
  // (same provenance, empty body). Every variant window (skip/genre, gated
  // alias pairs, live/unpinned) reports "unknown" — never a guess, never a
  // laundered alias. Custom rank sources never apply to selection ids (they
  // always take the platform branch below), so no extra case is needed here.
  // Legacy catalogs (no selection) send no header: byte-identical responses.
  // Generic `stream2:` selections (Task F) follow the same canonical-window
  // rule on their isolated family pin (no legacy gate applies: pins are
  // never shared across sources). `Access-Control-Expose-Headers` lets
  // HTTP-cache CORS readers (and the Cataloghi UI) read the header
  // cross-origin; same-origin stays trivially readable.
  const streamingHeaderCanonicalWindow =
    !!streamingSel &&
    !(typeof extra.skip === "number" && extra.skip > 0) &&
    isUnfilteredCatalogGenre(extra.genre) &&
    (jwFallbackSupported(streamingSel.service, streamingSel.country) ||
      chartPin.snapshot?.provenance !== "justwatch") &&
    !!chartPin.snapshot
  const genericHeaderCanonicalWindow =
    !!genericSel &&
    !(typeof extra.skip === "number" && extra.skip > 0) &&
    isUnfilteredCatalogGenre(extra.genre) &&
    !!chartPin.snapshot
  const streamingSourceHeaders = (): Record<string, string> | undefined => {
    if (!streamingSel && !genericSel) return undefined
    const source: StreamingActualSource =
      ((streamingSel && streamingHeaderCanonicalWindow) ||
        (genericSel && genericHeaderCanonicalWindow)) &&
        chartPin.snapshot
        ? (chartPin.snapshot.provenance ?? "unknown")
        : "unknown"
    return {
      [STREAMING_SOURCE_HEADER]: source,
      "Access-Control-Expose-Headers": STREAMING_SOURCE_HEADER,
    }
  }

  // Seasonal frame (ephemeral originating-list context): detected from the
  // effective visible catalog name (rename > ranking override > regional JW
  // > base — same precedence as the manifest). The fragment isolates themed
  // bodies even where the other fragments already differ; the poster URLs
  // below carry `theme=` so the poster cache splits per title too. Custom
  // user keywords (namespace defaults, token override wins) extend the same
  // list-name match; the per-title mapping override is applied per item in
  // `buildPosterRowUrls` (mapping version already in the poster key, so
  // no extra fragment is needed here).
  const seasonalKeywords = {
    halloween: sanitizeSeasonalCustomKeywords(
      userConfig?.seasonalHalloweenKeywords ?? effectiveDefaults.seasonalHalloweenKeywords,
    ),
    christmas: sanitizeSeasonalCustomKeywords(
      userConfig?.seasonalChristmasKeywords ?? effectiveDefaults.seasonalChristmasKeywords,
    ),
  }
  const catalogTheme = resolveCatalogSeasonalTheme(catalogId, stType, {
    customCatalogs: userConfig?.customCatalogs,
    streamingSelections: userConfig?.streamingSelections,
    catalogRenames: userConfig?.catalogRenames,
    rankingSourceMovie: userConfig?.rankingSourceMovie,
    rankingSourceSeries: userConfig?.rankingSourceSeries,
    region,
    seasonalKeywords,
  })
  const themeFragment = catalogTheme ? `:th${catalogTheme}` : ""

  // Lazy per-request poster context (H2, single build): effectiveDefaults +
  // decoded userConfig + one getAll-derived mapping Map feed every row below.
  // decodeConfig already ran once at the call site above — never per row.
  // Deferred past the outer-body cache lookup: on an `if (cached)` hit the
  // mapping Map is pure waste (posterCtx never enters the cache key, which
  // rides on epoch/sdHash already computed above). The search branch below
  // resolves it through `ensurePosterCtx()` before dispatching.
  type PosterCtx = Awaited<ReturnType<typeof buildPosterRowContext>>
  let posterCtxCache: PosterCtx | null = null
  const ensurePosterCtx = async (): Promise<PosterCtx> => {
    if (!posterCtxCache) {
      posterCtxCache = await buildPosterRowContext({
        scopedUser,
        effectiveDefaults,
        userConfig,
        configParam,
        req,
        posterLang,
        posterRegion: region.code,
        userParam,
        catalogId,
        seasonalTheme: catalogTheme,
      })
    }
    return posterCtxCache
  }

  // --- Gestione Ricerca Stremio (sia via barra di ricerca che catalogo dedicato) ---
  // Eccezione addon: se il catalogo importato dichiara `search`, la query va
  // inoltrata alla fonte (ramo addon sotto), non alla ricerca TMDB globale.
  const addonSearchPassthrough = (() => {
    if (!extra.search) return false
    if (!catalogId.startsWith("pictorium-custom-")) return false
    let cid = catalogId.replace(/^pictorium-custom-/, "")
    if (cid.startsWith("movie-")) cid = cid.slice(6)
    else if (cid.startsWith("series-")) cid = cid.slice(7)
    const customs = userConfig?.customCatalogs as Array<{ id: string; addon?: { extra?: Array<{ name: string }> } }> | undefined
    const found = customs?.find((c) => c.id === cid)
    const extras = found?.addon?.extra
    const ok = !!extras && extras.some((e) => e.name === "search")
    return ok
  })()
  if (extra.search && !addonSearchPassthrough) {
    return searchCatalog({ req, stType, catalogId, scopedUser, configParam, apiKey, mdblistKey, tmdbLang, posterCtx: await ensurePosterCtx(), regionFragment, themeFragment, freshness, extra: { ...extra, search: extra.search } })
  }

  // Se è un catalogo di ricerca dedicato ma non è stata passata alcuna query
  if (catalogId.startsWith("pictorium-search-")) {
    return catalogResponse({ metas: [] })
  }

  // C4: ID non riconosciuto → 404 SENZA scrittura in cache. Prima produceva
  // `metas:[]` cachato 60s: enumerazione di skip/search/genre riempiva la
  // cache (MAX_ENTRIES) di spazzatura.
  if (!isKnownCatalogId(catalogId)) {
    return catalogResponse({ metas: [] }, 404)
  }

  const skipFragment = typeof extra.skip === "number" && extra.skip > 0 ? `:s${extra.skip}` : ""
  const genreFragment = !isUnfilteredCatalogGenre(extra.genre) ? `:g${hashFragment(extra.genre!)}` : ""
  // Frammento search: i cataloghi non-addon non arrivano mai qui con search
  // (intercettata dal ramo TMDB globale), ma gli addon con `search` dichiarato
  // la inoltrano alla fonte — senza, due ricerche diverse colliderebbero.
  const searchFragment = extra.search ? `:q${hashFragment(extra.search)}` : ""
  // Isolamento Trakt autenticato (task 4, correction cycle 1): per i custom
  // catalog Trakt di contenuto-utente (`users/<name>/lists|watchlist`) nel
  // namespace del proprietario, una identità verificata token+generation
  // (snapshot coerente via `getTraktCatalogLease` — mai un token vecchio
  // legato a un fence nuovo) entra nel key come hash (mai plaintext né
  // token). L'identità è stabilita PRIMA di qualsiasi lookup L1/L2: senza
  // identità verificata (fencing illeggibile, connessione persa/transient,
  // OAuth non configurato) la cache esterna è interamente bypassata — né
  // lettura né scrittura di item privati sotto chiavi indovinate (mai più
  // `:tgunknown`). I fallback pubblici indipendenti restano cachabili con
  // le semantiche invariate. Dopo disconnect/wipe/reconnect la chiave
  // cambia: un body con item privati cachato prima del disconnect (L1 o KV
  // L2 condivisa) non viene più servito. Path non-Trakt, globali e
  // `/lists/<id>` numeriche: frammento vuoto, key byte-identiche a prima.
  // (`traktFencedGen` porta il fence verificato per la rivalidazione
  // post-fetch; l'access token dello snapshot non viene mai letto qui.)
  let traktGenFragment = ""
  let traktPrivatePath = false
  let traktFencedGen: string | null | undefined
  let traktUnfencedPrivate = false
  if (scopedUser && catalogId.startsWith("pictorium-custom-")) {
    let customIdForGen = catalogId.replace(/^pictorium-custom-/, "")
    if (customIdForGen.startsWith("movie-")) customIdForGen = customIdForGen.slice(6)
    else if (customIdForGen.startsWith("series-")) customIdForGen = customIdForGen.slice(7)
    const genCat = (userConfig?.customCatalogs as Array<{ id: string; url?: string; enabled?: boolean; addon?: unknown }> | undefined)
      ?.find((c) => c.id === customIdForGen)
    if (genCat && genCat.enabled !== false && !genCat.addon && typeof genCat.url === "string" && isTraktUserContentUrl(genCat.url)) {
      traktPrivatePath = true
      try {
        const { getTraktCatalogLease } = await import("@/lib/trakt-auth")
        const lease = await getTraktCatalogLease(scopedUser)
        if (lease.ok && !lease.noCache) {
          traktFencedGen = lease.generation ?? null
          traktGenFragment = `:tg${hashFragment(lease.generation ?? "none")}`
        } else {
          traktUnfencedPrivate = true
        }
      } catch {
        traktUnfencedPrivate = true
      }
    }
  }
  // Custom list explicit sort (MDBList/Trakt allowlists): a differently
  // sorted config must not share the outer body key even when the token hash
  // happens to collide. Provider-validated fragment (legacy unsorted configs
  // keep byte-identical keys), other catalog families carry no fragment.
  let customSortFragment = ""
  if (catalogId.startsWith("pictorium-custom-")) {
    let customIdForSort = catalogId.replace(/^pictorium-custom-/, "")
    if (customIdForSort.startsWith("movie-")) customIdForSort = customIdForSort.slice(6)
    else if (customIdForSort.startsWith("series-")) customIdForSort = customIdForSort.slice(7)
    const sortCat = (userConfig?.customCatalogs as CustomCatalogConfig[] | undefined)
      ?.find((c) => c.id === customIdForSort)
    if (sortCat && !sortCat.addon) {
      customSortFragment = customCatalogSortFragment(
        detectCatalogProvider(sortCat.url)?.provider,
        sortCat.sortBy,
        sortCat.sortHow,
      )
    }
  }
  // v6: rows carry the Cinemeta IMDb `imdbRating` (TMDB fail-open), so v5
  // bodies with TMDB-only ratings must not be reused.
  // v5: dual-format saved titles emit BOTH `poster` (portrait) and
  // `landscapePoster` (landscape) — the v4 body served a single collapsed
  // shape, so old entries must not be reused.
  // Episode provider (TMDB <-> TVDB) is deliberately NOT a fragment here:
  // catalog rows never carry episode covers/thumbnails (`videos:[]` is the
  // movie navigation hint only) and `episodeMetadataSource` is a
  // catalog-only default excluded from `pickVisualDefaults`, so the body is
  // byte-identical across the switch. `/meta` owns the `:es` fragment.
  const cacheKey = `stremio:catalog:v6:${stType}:${catalogId}:pv${POSTER_URL_VERSION}${scopedUser ? `:u${hashUserFragment(scopedUser)}` : ""}:ak${apiKey ? hashFragment(apiKey) : "none"}${configParam ? `:cfg${hashFragment(configParam)}` : ""}${mdblistKey ? `:mk${hashFragment(mdblistKey)}` : ""}${tvdbKey ? `:tv${hashFragment(tvdbKey)}` : ""}${genreFragment}${skipFragment}${searchFragment}${regionFragment}${rankingFragment}${chartCgFragment}${streamingRankingCgFragment}${traktGenFragment}${themeFragment}${customSortFragment}${freshness}`
  // C1: L1 + L2 condivisa (KV su multi-istanza, no-op locale/VPS).
  // Il selettore conserva il TTL originale anche dopo il ripopolamento L1
  // da KV (il payload KV non trasporta la scadenza): pieno → 1h, vuoto → 60s.
  // Su identità Trakt non verificata il lookup è interamente saltato
  // (fail-closed): un body privato cachato prima del disconnect non deve mai
  // essere servito quando la connessione non è più dimostrabile.
  let cached: { metas: StremioMeta[] } | null = null
  if (!traktUnfencedPrivate) {
    cached = await cacheGetShared<{ metas: StremioMeta[] }>(cacheKey, ["stremio", "catalog"], (body) =>
      body?.metas?.length ? CATALOG_TTL_MS : CATALOG_EMPTY_TTL_MS,
    )
    // Rivalidazione dell'hit (correction cycle 1): la sola generation non è
    // identità — a parità di fence ma connessione persa/transient (store
    // token illeggibile, encryption rimossa) l'hit va ignorato e la
    // richiesta prosegue come miss verso il provider (che risponderà con lo
    // stato tipizzato, senza mai servire titoli privati cached).
    if (cached && traktPrivatePath && scopedUser) {
      try {
        const { getTraktCatalogLease: getHitLease } = await import("@/lib/trakt-auth")
        const hitLease = await getHitLease(scopedUser)
        if (!hitLease.ok || hitLease.noCache || (hitLease.generation ?? null) !== traktFencedGen) {
          cached = null
        }
      } catch {
        cached = null
      }
    }
  }
  if (cached) return catalogResponse(cached, 200, streamingSourceHeaders())

  const posterCtx = await ensurePosterCtx()
  try {
    const ctx: BranchContext = { req, extra, stType, catalogId, scopedUser, configParam, apiKey, mdblistKey, tvdbKey, userConfig, region, tmdbLang, titleLang, posterCtx, rankingSource, rankingCustom, chartPin, chartFloor, streamingRankingPin, streamingRankingCoords, streamingSel, traktUnfencedPrivate, regionFragment, themeFragment, freshness }
    let branch: Response | BranchResult
    if (catalogId.startsWith("pictorium-custom-")) {
      branch = await customCatalog(ctx)
    } else if (catalogId.startsWith("pictorium-jw")) {
      branch = await jwCatalog(ctx)
    } else if (catalogId.startsWith("pictorium-anime")) {
      branch = await animeCatalog(ctx)
    } else if (genericSel) {
      branch = await genericStreamingCatalog(ctx, genericSel)
    } else {
      branch = await platformCatalog(ctx)
    }
    // Early return degli handler (notice, 404, vuoti): mai cachati.
    if (branch instanceof Response) return branch
    const {
      servedCanonical = false,
      isCustomGenreFiltered = false,
      isJwGenrePreFiltered = false,
      addonRankingExpiresAt = null,
      traktPrivateServed = false,
      customBudgetIncomplete = false,
      isAddonCatalog = false,
    } = branch
    let { metas } = branch

    // Filtro locale per nome genere (built-in/custom liste): gli addon e
    // le query JustWatch già pre-filtrate server-side sono escluse.
    if (!isUnfilteredCatalogGenre(extra.genre) && metas.length > 0 && !isAddonCatalog && !isJwGenrePreFiltered) {
      // Nome del genere nella lingua della regione (vedi MANIFEST_GENRE_TMDB_IDS).
      // Le liste miste (`all`) consultano entrambe le tabelle (movie + series,
      // cachate): nessun allargamento di `tmdbGenreNames`, nessun cast.
      const genreNameMap = stType === "all"
        ? new Map([...(await tmdbGenreNames("movie", apiKey, tmdbLang)), ...(await tmdbGenreNames("series", apiKey, tmdbLang))])
        : await tmdbGenreNames(stType, apiKey, tmdbLang)
      metas = filterMetasByCatalogGenre(metas, extra.genre as string, genreNameMap)
    }

    // Match ancorato come in `platform.ts`: un includes()
    // generico su "now" darebbe falsi positivi su id custom ("unknown",
    // "snow-white"). PLATFORM_JW_PACKAGES ha le stesse chiavi di PLATFORM_SLUGS.
    const isPlatformOrJw = catalogId.startsWith("pictorium-jw") || Object.keys(PLATFORM_JW_PACKAGES).some((k) => catalogId === `pictorium-${k}-movies` || catalogId === `pictorium-${k}-series`)
    // Generic `stream2:` windows are already sliced at the snapshot above —
    // a second slice here would double-skip them.
    const isGenericStream = !!genericSel
    if (typeof extra.skip === "number" && extra.skip > 0 && (!catalogId.startsWith("pictorium-custom-") || isCustomGenreFiltered) && !isPlatformOrJw && !isGenericStream) {
      metas = metas.slice(extra.skip)
    }

    // Navigazione video solo film (parità Easy Catalogs): il ramo addon
  // preserva il passthrough remoto (nessun hint sintetico Pictorium).
  const body = { metas: !isAddonCatalog ? withMovieCatalogHints(metas, stType) : metas }
    // One batched MDBList request for the page, ahead of its posters.
    if (!isAddonCatalog) prefillMdbRatings(metas, mdblistKey, resolveRatingSources(null, userConfig?.ratingSources, effectiveDefaults.ratingSources))
    // Coerenza outer-cache — provider fetch (correction cycle 1, solo path
    // Trakt privati con item owner-fetchati): un fence mai verificato per
    // questa richiesta serve fresco senza mai persistere; un fence
    // verificato pre-fetch è ricontrollato dopo il fetch e, se mosso
    // (disconnect/wipe/reconnect durante la fetch), il body è soppresso
    // invece di essere servito o cachato sotto il vecchio fence.
    if (traktPrivatePath && traktPrivateServed && metas.length > 0) {
      if (traktUnfencedPrivate) {
        return catalogResponse(body)
      }
      if (scopedUser) {
        try {
          const { getTraktCatalogLease: getPostLease } = await import("@/lib/trakt-auth")
          const postLease = await getPostLease(scopedUser)
          if (!postLease.ok || postLease.noCache || (postLease.generation ?? null) !== traktFencedGen) {
            return catalogResponse({ metas: [] })
          }
        } catch {
          return catalogResponse({ metas: [] })
        }
      }
    }
    // Budget-incomplete custom pages (deadline hit mid-scan/details, lost
    // genre data, unproven stable skip) must not poison the long cache:
    // short TTL like empties so the retry refetches. Healthy TTLs and all
    // source TTLs (FlixPatrol/MDBList 12h, JW 6h) are untouched.
    // In-scope built-in canonical windows reuse nonempty ready bodies up to
    // the PINNED family end (6h JW vs 12h legacy, never a blind 12h), fenced
    // by the published family generation (renewal invalidates immediately);
    // excluded (custom/search/addon/variant) catalogs keep their historical
    // 1h, empties/errors 60s.
    const canonicalTtl = (() => {
      // Imported addon ranking: cap the ready body at the effective source
      // freshness (10 min / 60s empty), never the chart-cycle window.
      if (addonRankingExpiresAt !== null) {
        return Math.max(0, Math.min(CHART_READY_TTL_MS, addonRankingExpiresAt - Date.now()))
      }
      // The pinned family that produced this body: JW channels or the imported
      // Top 10 ranking source (its own 6h/12h cadence, never a blind 12h).
      const servedFamily = chartFamily ?? (streamingRankingCoords ? streamingRankingCoords.family : null)
      const servedPin = chartFamily ? chartPin : streamingRankingPin
      if (!servedCanonical || !servedFamily || !servedPin?.snapshot) return CHART_READY_TTL_MS
      const remaining = familySlotEndMs(servedFamily, servedPin.snapshot.generation) - Date.now()
      return remaining > 0 ? Math.min(CHART_READY_TTL_MS, remaining) : CATALOG_EMPTY_TTL_MS
    })()
    const responseTtl = metas.length > 0
      ? (customBudgetIncomplete ? CATALOG_EMPTY_TTL_MS : (servedCanonical ? canonicalTtl : CATALOG_TTL_MS))
      : CATALOG_EMPTY_TTL_MS
    const sourceTtl = addonRankingExpiresAt === null
      ? responseTtl
      : Math.min(responseTtl, addonRankingExpiresAt - Date.now())
    if (sourceTtl > 0) cacheSet(cacheKey, body, ["stremio", "catalog"], sourceTtl)
    return catalogResponse(body, 200, streamingSourceHeaders())
  } catch (e) {
    log.error("Catalog error", { error: e instanceof Error ? e.message : String(e) })
    return catalogResponse({ metas: [] })
  }
}
