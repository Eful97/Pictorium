import { getTop10, resolveFlixPlatformSides } from "@/lib/flixpatrol"
import { getDetails, getDetailsWithExternalIds, type TMDBDetails } from "@/lib/tmdb"
import { resolveImdbId } from "@/lib/imdb-cache"
import { getJWTitles, resolveJWGenreCode, type JWRankEntry } from "@/lib/justwatch"
import { GLOBAL_REGION_CODE } from "@/lib/regions"
import { concurrentMap } from "@/lib/episode-ordering"
import { STREAMING_JW_PACKAGES, jwFallbackSupported } from "@/lib/streaming-catalogs"
import { pinnedFamilyRows } from "@/lib/chart-generation"
import { PLATFORM_JW_PACKAGES, PLATFORM_SLUGS, getJustWatchRankings } from "./chart"
import { catalogLogo, catalogLogoForShape, catalogMetaId, cinemetaImdbOrTmdb, rowLogoSuppressed } from "./meta"
import { buildPosterRowUrls, catalogBackground } from "./poster-rows"
import { catalogResponse } from "./request"
import { CATALOG_TMDB_TIMEOUT_MS, StremioMeta, catalogTimeoutSignal } from "./shared"
import type { BranchContext, BranchResult } from "./branch"

// Cataloghi piattaforma e selezioni streaming legacy.
export async function platformCatalog(ctx: BranchContext): Promise<Response | BranchResult> {
  const { extra, stType, catalogId, apiKey, region, tmdbLang, titleLang, posterCtx, chartPin, chartFloor, streamingSel } = ctx
  let metas: StremioMeta[] = []
  let servedCanonical = false
  // Legacy slot (Task F correction c2): this branch serves legacy
  // platform catalogs and legacy streaming selections only (both
  // movie|series ids — non-generic `all` already 404s at the route,
  // generic `all` is served by the dedicated branch above). Same
  // fail-closed narrowing as the sibling legacy branches.
  if (stType === "all") {
    return catalogResponse({ metas: [] }, 404)
  }
  let platformKey = ""
  let slug = ""
  if (streamingSel) {
    // Opt-in selection: the service is the platform key, the country is
    // the selection (region override above) — never the global region.
    platformKey = streamingSel.service
    slug = PLATFORM_SLUGS[platformKey] ?? ""
  } else {
    for (const [k, v] of Object.entries(PLATFORM_SLUGS)) {
      // Fix M4: match ancorato invece di includes(k) — "now" dentro "unknown"
      // o "snow-white" dava falso positivo su customCatalog id arbitrari
      if (catalogId === `pictorium-${k}-movies` || catalogId === `pictorium-${k}-series`) {
        platformKey = k
        slug = v
        break
      }
    }
  }
  if (platformKey) {
    // Fonte primaria: JustWatch streaming charts con filtro package (es. Netflix nfx, Prime prv, ecc.)
    // Come sopra: streamingCharts non pagina nativo (overfetch + slice),
    // popularTitles sì (first = finestra da 10).
    // Opt-in selections: strict own-brand packages only (no Peacock /
    // SkyShowtime alias — NOW+US is FP-only there, unavailable when the
    // index has no chart). Legacy platform catalogs keep the historic
    // unions (byte-identical). The JW fallback gate is per-policy:
    // streaming uses jwFallbackSupported (probe-backed allowlist), legacy always
    // allows (historic).
    const jwAllowed = !streamingSel || jwFallbackSupported(streamingSel.service, streamingSel.country)
    // Automatic badges read ONLY general JW Top 20 / Anime Top 20 (or
    // the explicitly selected custom Top 20, resolved live): platform
    // and stream rows never carry an automatic rank override, so the
    // poster resolves the badge live at render — same title in a
    // platform list and in the JW Top 20 shows the JW rank.
    // (Legacy platform rows already passed undefined here.)
    // Strict packages for selections (no sibling aliases); historic unions
    // for legacy (Peacock/SkyShowtime preserved byte-identical).
    const pkgs = !jwAllowed
      ? null
      : streamingSel
        ? [...STREAMING_JW_PACKAGES[streamingSel.service]]
        : PLATFORM_JW_PACKAGES[platformKey]
    const skipForPlatform = typeof extra.skip === "number" && extra.skip > 0 ? extra.skip : 0
    const jwGenre = region.code === GLOBAL_REGION_CODE ? null : resolveJWGenreCode(extra.genre)
    const jwFirst = jwGenre ? 10 : Math.min(50, 10 + skipForPlatform)
    // The canonical unfiltered top10 comes from the SAME published family
    // snapshot the badge reads (ensured upfront). Skip/genre variants
    // observe shifted/filtered windows and stay live (cycle-aware:
    // in-slot fresh via the floor, never published as canonical).
    // Gated selections (no-alias pairs) never trust a JustWatch snapshot:
    // pre-migration shared `platform:` pins may still hold JW rows for
    // the same group — serving them under the selection name would
    // silently reintroduce the alias. They fall through to the FP-only
    // probe below (unavailable when the index has no chart).
    const gatedSnapshot = !!streamingSel && !jwAllowed && chartPin.snapshot?.provenance === "justwatch"
    const pinnedPlatform = skipForPlatform === 0 && !jwGenre && !gatedSnapshot
      ? pinnedFamilyRows(chartPin)
      : null
    let jwRows: JWRankEntry[] = []
    if (pinnedPlatform) {
      jwRows = pinnedPlatform.map((r) => ({ tmdbId: r.tmdbId, imdbId: r.imdbId, rank: r.rank, title: r.title ?? null }))
    } else if (pkgs) {
      if (jwGenre) {
        jwRows = await getJWTitles({
          objectType: stType === "movie" ? "MOVIE" : "SHOW",
          country: region.code,
          first: jwFirst,
          offset: skipForPlatform,
          packages: pkgs,
          genres: [jwGenre],
          sortBy: "POPULAR",
          language: tmdbLang,
          minFetchedAtMs: chartFloor,
        })
      } else {
        jwRows = await getJustWatchRankings(stType === "movie" ? "MOVIE" : "SHOW", region.code, jwFirst, pkgs, tmdbLang, chartFloor)
      }
    }

    if (jwRows.length > 0) {
      const seenTmdb = new Set<number>()
      const sliceOffset = jwGenre ? 0 : skipForPlatform
      const uniqueJwRows = jwRows.filter((r) => {
        if (!r.tmdbId || seenTmdb.has(r.tmdbId)) return false
        seenTmdb.add(r.tmdbId)
        return true
      }).slice(sliceOffset, sliceOffset + 10)
      // The default unfiltered window serves the pinned family snapshot
      // (or its live fallback on cold failure): eligible for the 12h
      // fenced ready body ONLY when a snapshot backs it — a live
      // fallback under `:cglive` keeps the historical 1h so a persistent
      // outage cannot freeze live content for 12h. Variant windows keep
      // their historical TTL.
      if (skipForPlatform === 0 && !jwGenre && pinnedPlatform) servedCanonical = true

      // Pipelined per-item (no whole-batch barrier): details then
      // imdb/poster/logo sequentially within each item task, concurrency
      // 5 across titles. Order preserved by concurrentMap index slots.
      metas = (await concurrentMap(uniqueJwRows, async (row): Promise<StremioMeta | null> => {
        // H3: same rule as the global JW branch — rows that already carry
        // the source imdbId use the plain details fetch; logo skipped on
        // landscape rows (it would be dropped anyway). The historic
        // details-first fetch order is preserved.
        const rowMedia = stType === "movie" ? "movie" : "tv"
        let details: TMDBDetails | null = null
        if (apiKey) {
          try {
            // D4: tetto fail-open — il titolo JustWatch resta anche senza
            // dettagli, e il logo segue dopo (mai in parallelo prima).
            details = row.imdbId
              ? await getDetails(rowMedia, row.tmdbId, tmdbLang, apiKey, catalogTimeoutSignal(), CATALOG_TMDB_TIMEOUT_MS)
              : await getDetailsWithExternalIds(rowMedia, row.tmdbId, tmdbLang, apiKey, catalogTimeoutSignal(), CATALOG_TMDB_TIMEOUT_MS)
          } catch {
            details = null
          }
        }
        const title = details?.title || details?.name || row.title || ""
        if (title.length === 0) return null
        const posterAndShape = await buildPosterRowUrls(posterCtx, stType, row.tmdbId)
        const logo = !apiKey || rowLogoSuppressed(posterAndShape.posterShape, posterAndShape.landscapePoster)
          ? undefined
          : await catalogLogo(rowMedia, row.tmdbId, apiKey, titleLang)
        const imdbId = row.imdbId || details?.external_ids?.imdb_id || null
        const { poster, banner, landscapePoster, posterShape } = posterAndShape
        const background = catalogBackground(details?.backdrop_path ?? null)
        return {
          id: catalogMetaId(imdbId, row.tmdbId),
          type: stType,
          name: title,
          poster,
          posterShape,
          background,
          banner,
          landscapePoster,
          logo: catalogLogoForShape(posterShape, logo, landscapePoster),
          releaseInfo: (details?.release_date || details?.first_air_date || "").slice(0, 4) || undefined,
          imdbRating: await cinemetaImdbOrTmdb(imdbId, details?.vote_average, stType === "movie" ? "movie" : "tv"),
          genres: (details?.genres || []).map((g) => g.name).filter(Boolean),
          description: details?.overview ?? undefined,
        }
      }, 5)).filter((m): m is StremioMeta => m !== null)
    } else if (slug && apiKey && !pinnedPlatform) {
      // Fallback secondario: FlixPatrol Top 10 (cycle-aware floor).
      // Skipped when the request pinned a canonical snapshot: a pinned
      // EMPTY top10 is served as empty (strict cutover — a live fallback
      // would resurrect rows the published generation retired).
      // Gated selections (no-alias pairs): FlixPatrol-only live probe via
      // resolveFlixPlatformSides — getTop10 would fall back to JW group
      // packages on an FP miss and reintroduce the alias. Unavailable
      // when the index has no fresh chart for the requested side.
      const data = !jwAllowed
        ? await (async () => {
          const fp = await resolveFlixPlatformSides(slug, region.flixSlug).catch(() => null)
          const side = stType === "movie" ? fp?.movie : fp?.tv
          // A stale chart still beats an empty list (no JW alternative here).
          const entries = side?.kind === "hit" ? side.entries : side?.staleEntries
          if (!fp || !entries) return null
          const seen = new Set<number>()
          const pick = (list: typeof entries) => {
            const out: Array<{ tmdbId: number | null; title: string; rank: number; releaseDate: string | null }> = []
            for (const e of list) {
              const id = e.tmdb?.id ?? null
              if (!id || seen.has(id)) continue
              seen.add(id)
              out.push({ tmdbId: id, title: e.title, rank: e.rank, releaseDate: e.tmdb?.release_date ?? null })
              if (out.length >= 10) break
            }
            return out
          }
          return {
            movies: stType === "movie" ? pick(entries) : [],
            tv: stType === "series" ? pick(entries) : [],
          }
        })().catch(() => null)
        : await getTop10(slug, region.flixSlug, apiKey, { enrich: false, minFetchedAtMs: chartFloor }).catch(() => null)
      if (data) {
        // The fallback payload is inherently unfiltered: it observes both
        // sides' canonical top10s at once. This branch only SERVES the
        // requested side (the family snapshot, ensured upfront, owns
        // publishing — no cross-family writes here). GLOBAL empties are
        // legitimate by design (worldwide charts only); elsewhere serving
        // [] is fail-open and short-lived (60s).
        const items = stType === "movie" ? data.movies : data.tv
        const seenTmdb = new Set<number>()
        const allWithTmdb: Array<(typeof items)[number] & { tmdbId: number }> = []
        for (const item of items) {
          if (item.tmdbId && !seenTmdb.has(item.tmdbId)) {
            seenTmdb.add(item.tmdbId)
            allWithTmdb.push({ ...item, tmdbId: item.tmdbId })
          }
        }
        const itemsWithTmdb = allWithTmdb.slice(skipForPlatform, skipForPlatform + 10)

        metas = await concurrentMap(itemsWithTmdb, async (item) => {
          // Byte-identical fetch concurrency to the pre-task path: the FP
          // append optimization stays deliberately deferred on this branch
          // (concurrent details + standalone external_ids, see
          // catalog-details-append-c1.test.ts) — no fetch removed or
          // reordered here. Only the poster URLs come from the request
          // context (H2), and the logo is skipped on landscape rows (H3:
          // it would be dropped by catalogLogoForShape anyway).
          const posterAndShape = await buildPosterRowUrls(posterCtx, stType, item.tmdbId)
          const [imdbId, details, logo] = await Promise.all([
            resolveImdbId(stType === "movie" ? "movie" : "tv", item.tmdbId, apiKey, CATALOG_TMDB_TIMEOUT_MS),
            getDetails(stType === "movie" ? "movie" : "tv", item.tmdbId, tmdbLang, apiKey, catalogTimeoutSignal(), CATALOG_TMDB_TIMEOUT_MS).catch(() => null),
            rowLogoSuppressed(posterAndShape.posterShape, posterAndShape.landscapePoster)
              ? Promise.resolve(undefined)
              : catalogLogo(stType === "movie" ? "movie" : "tv", item.tmdbId, apiKey, titleLang),
          ])
          const { poster, banner, landscapePoster, posterShape } = posterAndShape
          const italianTitle = details?.title || details?.name || item.title
          const background = catalogBackground(details?.backdrop_path ?? null)
          return {
            id: catalogMetaId(imdbId, item.tmdbId),
            type: stType,
            name: italianTitle,
            poster,
            posterShape,
            background,
            banner,
            landscapePoster,
            logo: catalogLogoForShape(posterShape, logo, landscapePoster),
            releaseInfo: (details?.release_date || details?.first_air_date || item.releaseDate)?.slice(0, 4) || undefined,
            imdbRating: await cinemetaImdbOrTmdb(imdbId, details?.vote_average, stType === "movie" ? "movie" : "tv"),
            genres: (details?.genres || []).map((g) => g.name).filter(Boolean),
            description: details?.overview ?? undefined,
          }
        }, 5)
      }
    }
  }

  return { metas, servedCanonical }
}
