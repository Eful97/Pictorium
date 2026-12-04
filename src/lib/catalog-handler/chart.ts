import { rankingSourceCatalogName } from "@/lib/ranking-source"
import { getJWRankings, type JWRankEntry } from "@/lib/justwatch"
import { GLOBAL_REGION_CODE, type RegionDef } from "@/lib/regions"
import { PICTORIUM_CATALOGS, regionJwName } from "@/lib/catalog-definitions"
import { genericStreamFamily, parseGenericStreamingCatalogId, parseStreamingCatalogId, type GenericStreamingSelectionInput } from "@/lib/streaming-catalogs"
import { detectSeasonalThemeFromCatalogName, resolveEffectiveCatalogDisplayName, type SeasonalCustomKeywordsInput, type SeasonalTheme } from "@/lib/seasonal-theme"
import { isBuiltInChartCatalogId } from "@/lib/chart-generation"
import { CHART_PLATFORM_SOURCES } from "@/lib/chart-renewal"
import type { CustomCatalogConfig } from "@/lib/types"

/** Riutilizza getJWRankings (cache condivisa 6h + mock server nei test).
 *  Cycle-aware: il floor forza il refresh in-slot delle entry pre-boundary
 *  (fixed chart cycles); assente = comportamento TTL storico.
 *  Ritorna le righe complete: JustWatch fornisce già l'imdbId, così il
 *  catalogo non deve rifare una chiamata extra a TMDB per ogni titolo. */
export async function getJustWatchRankings(
  type: "MOVIE" | "SHOW",
  country = "IT",
  first = 20,
  packages?: readonly string[] | string[],
  language = "it-IT",
  minFetchedAtMs?: number,
): Promise<JWRankEntry[]> {
  try {
    return await getJWRankings(type, country, first, packages, language, undefined, minFetchedAtMs)
  } catch {
    return []
  }
}


// Coordinate canoniche delle piattaforme (pacchetti JW + slug FlixPatrol):
// UNICA tabella condivisa tra serving e renewal driver (chart-renewal.ts) —
export const PLATFORM_JW_PACKAGES: Record<string, string[]> = Object.fromEntries(
  Object.entries(CHART_PLATFORM_SOURCES).map(([k, v]) => [k, v.jwPackages]),
)


export const PLATFORM_SLUGS: Record<string, string> = Object.fromEntries(
  Object.entries(CHART_PLATFORM_SOURCES).map(([k, v]) => [k, v.flixSlug]),
)


/**
 * Canonical family for a Stremio catalog request (null = zero chart I/O).
 * Global JustWatch catalogs resolve the effective Top 20 mode (charts /
 * popular / trending); custom-sourced JW catalogs and GLOBAL
 * popular/trending stay out (approved no-JW / unsupported contracts).
 * Platform + anime catalogs map 1:1 to their family. Custom, search, and
 * addon catalogs never touch chart snapshots.
 */
export function chartFamilyForCatalogRequest(
  catalogId: string,
  stType: "movie" | "series" | "all",
  rankingSource: { kind: string; mode?: string },
  regionCode: string,
): string | null {
  if (!isBuiltInChartCatalogId(catalogId)) return null
  // Generic opt-in selections (Task F): the descriptor fully encodes the
  // `stream2:` family (source + service + chart-country + section + variant),
  // isolated from legacy `stream:`/`platform:` pins and from other source
  // choices — never shared, never fenced together.
  const generic = parseGenericStreamingCatalogId(catalogId)
  if (generic) return genericStreamFamily(generic)
  // Opt-in streaming selections: isolated `stream:` families (strict own-brand
  // JW packages, no sibling aliases), never the shared legacy `platform:`
  // pins. The group (region + language) is the SELECTION country — never the
  // global region. Legacy platform catalogs keep `platform:` (historic unions
  // preserved). A shared old JW pin is never trusted where the policy
  // differs.
  const streaming = parseStreamingCatalogId(catalogId)
  if (streaming) return `stream:${streaming.service}:${stType}`
  if (catalogId === "pictorium-jw-movies" || catalogId === "pictorium-jw-series") {
    if (rankingSource.kind !== "justwatch") return null
    const mode = (rankingSource as { mode?: string }).mode ?? "charts"
    if ((mode === "popular" || mode === "trending") && (regionCode || "").toUpperCase() === GLOBAL_REGION_CODE) return null
    return `jw:${stType}:${mode}`
  }
  if (catalogId === "pictorium-anime-movies") return "anime:movie"
  if (catalogId === "pictorium-anime") return "anime:series"
  const m = /^pictorium-(.+)-(movies|series)$/.exec(catalogId)
  if (m) return `platform:${m[1]}:${stType}`
  return null
}


/**
 * Seasonal frame theme for a Stremio catalog response: detected from the
 * EFFECTIVE visible catalog name (same precedence as the manifest in
 * `build-manifest.ts`: rename > ranking-source override > regional
 * JustWatch name > base name — see `resolveEffectiveCatalogDisplayName`).
 * Custom user keywords (`opts.seasonalKeywords`, same whole-word/phrase
 * rules as the built-ins, Halloween precedence kept) extend the match;
 * built-ins are always retained. Custom lists mirror the manifest split
 * names (`<name> — Film/Serie TV` for `mixed`). Unknown/search ids
 * contribute no base name (ids NEVER match — only display names do). Same
 * title in another list stays unframed; no per-title state is read here
 * (the per-title override is applied per item in
 * `buildPosterRowUrls`).
 */
export function resolveCatalogSeasonalTheme(
  catalogId: string,
  stType: "movie" | "series" | "all",
  opts: {
    customCatalogs?: readonly CustomCatalogConfig[] | null
    streamingSelections?: readonly GenericStreamingSelectionInput[] | null
    catalogRenames?: Record<string, string> | null | undefined
    rankingSourceMovie?: string | null
    rankingSourceSeries?: string | null
    region: RegionDef
    seasonalKeywords?: SeasonalCustomKeywordsInput | null
  },
): SeasonalTheme | null {
  // `all` (Task F mixed catalogs) has no ranking/JW/custom split slot:
  // theme detection falls back to the series slot (generic ids never match
  // those branches, so the value is cosmetic-only there).
  const themeSlot = stType === "all" ? "series" : stType
  const rankingName = rankingSourceCatalogName(
    catalogId,
    themeSlot,
    {
      customCatalogs: opts.customCatalogs,
      streamingSelections: opts.streamingSelections,
      rankingSourceMovie: opts.rankingSourceMovie,
      rankingSourceSeries: opts.rankingSourceSeries,
    },
  )
  const jwName = regionJwName(catalogId, themeSlot, opts.region)
  let baseName = PICTORIUM_CATALOGS.find((c) => c.id === catalogId)?.name ?? ""
  if (!baseName && catalogId.startsWith("pictorium-custom-")) {
    let customId = catalogId.replace(/^pictorium-custom-/, "")
    if (customId.startsWith("movie-")) customId = customId.slice(6)
    else if (customId.startsWith("series-")) customId = customId.slice(7)
    const found = opts.customCatalogs?.find((c) => c.id === customId)
    if (found && found.enabled !== false && typeof found.name === "string") {
      // Only slots the manifest actually declares (see build-manifest.ts):
      // `mixed` splits into both, single-type (incl. addon) only into its own.
      if (found.type === "mixed") {
        baseName = `${found.name} — ${themeSlot === "movie" ? "Film" : "Serie TV"}`
      } else if (found.type === themeSlot) {
        baseName = found.name
      }
    }
  }
  const effective = resolveEffectiveCatalogDisplayName({
    baseName,
    customName: opts.catalogRenames?.[catalogId],
    rankingName,
    jwName,
  })
  return detectSeasonalThemeFromCatalogName(effective, opts.seasonalKeywords ?? null)
}
