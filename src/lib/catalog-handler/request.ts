import crypto from "node:crypto"
import { NextRequest } from "next/server"
import type { ServerDefaults } from "@/lib/server-defaults"
import type { PictoriumUserConfig } from "@/lib/config-token"
import { getOriginFromRequest } from "@/lib/poster-public-url"
import { getRegionDef, normalizeRegion, parseRegion, type RegionDef } from "@/lib/regions"
import { GENERIC_STREAMING_CATALOG_ID_PREFIX, STREAMING_CATALOG_ID_PREFIX } from "@/lib/streaming-catalogs"
import { PLATFORM_SLUGS } from "./chart"
import { StremioCatalogType, StremioMeta } from "./shared"

export interface CatalogExtraParams {
  search?: string
  skip?: number
  genre?: string
}


/**
 * Estrae parametri extra da Stremio (sia da segmenti di path es. `search=Avatar&skip=0.json`
 * sia da query string `?search=Avatar`).
 *
 * Bound anti cache-flood (C4): skip entra in chiaro nel cache key
 * (`:s${skip}` — ogni valore distinto = entry), search/genre viaggiano verso
 * gli upstream. Cap generosi, nessun client legittimo li supera (liste max
 * 500 item, query di ricerca e label genere corte).
 */
export const MAX_CATALOG_SKIP = 1000

export const MAX_CATALOG_SEARCH_LENGTH = 100

export const MAX_CATALOG_GENRE_LENGTH = 40


function clampCatalogSkip(parsed: number): number | undefined {
  if (Number.isNaN(parsed) || parsed < 0) return undefined
  return Math.min(Math.floor(parsed), MAX_CATALOG_SKIP)
}


export function parseCatalogExtra(
  extraSegments?: string[] | string | null,
  searchParams?: URLSearchParams | null,
): CatalogExtraParams {
  const result: CatalogExtraParams = {}

  if (searchParams) {
    const s = searchParams.get("search")
    if (s && s.trim()) result.search = s.trim().slice(0, MAX_CATALOG_SEARCH_LENGTH)
    const sk = searchParams.get("skip")
    if (sk) {
      const clamped = clampCatalogSkip(parseInt(sk, 10))
      if (clamped !== undefined) result.skip = clamped
    }
    const g = searchParams.get("genre")
    if (g && g.trim()) result.genre = g.trim().slice(0, MAX_CATALOG_GENRE_LENGTH)
  }

  if (extraSegments) {
    const rawList = Array.isArray(extraSegments) ? extraSegments : [extraSegments]
    for (const seg of rawList) {
      if (!seg) continue
      const cleaned = seg.replace(/\.json$/, "")
      const pairs = cleaned.split("&")
      for (const pair of pairs) {
        const eqIdx = pair.indexOf("=")
        if (eqIdx !== -1) {
          try {
            const key = decodeURIComponent(pair.slice(0, eqIdx))
            const val = decodeURIComponent(pair.slice(eqIdx + 1))
            if (key === "search" && val.trim()) {
              result.search = val.trim().slice(0, MAX_CATALOG_SEARCH_LENGTH)
            } else if (key === "skip") {
              const clamped = clampCatalogSkip(parseInt(val, 10))
              if (clamped !== undefined) result.skip = clamped
            } else if (key === "genre" && val.trim()) {
              result.genre = val.trim().slice(0, MAX_CATALOG_GENRE_LENGTH)
            }
          } catch {
            // Ignora frammenti non decodificabili
          }
        }
      }
    }
  }

  return result
}


/**
 * "All" / "Tutti" (any case) and missing genre all mean unfiltered: no
 * server-side JW genre code, no tail post-filter, no custom-genre scan, and
 * no genre cache-key fragment. Editorial labels that map to no JW code stay
 * fail-closed (empty) at the call site — this helper only detects the
 * unfiltered set.
 */
export function isUnfilteredCatalogGenre(genre?: string | null): boolean {
  if (!genre) return true
  const g = genre.trim().toLowerCase()
  return g === "tutti" || g === "all"
}


/** Hash breve e stabile di una chiave per i cache key — mai il frammento grezzo. */
export function hashFragment(value: string): string {
  return crypto.createHash("sha1").update(value).digest("hex").slice(0, 8)
}

/**
 * Cached catalog/search/meta bodies embed absolute URLs on the request origin,
 * so the origin must be part of the key: without it a spoofed Host (or a LAN
 * address) served its own poster URLs to every other visitor.
 */
export function originCacheFragment(req: NextRequest): string {
  return `:o${hashFragment(getOriginFromRequest(req))}`
}


export function catalogResponse(
  body: { metas: StremioMeta[] },
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-cache, max-age=0, must-revalidate",
      "Access-Control-Allow-Origin": "*",
      ...extraHeaders,
    },
  })
}


/**
 * Tipi catalogo riconosciuti (C4): movie + famiglia tv/series + varianti anime
 * di Stremio + `all` (Task F: solo cataloghi misti `pictorium-stream2-*-all`).
 * Qualsiasi altro (es. `/catalog/garbage/...`) prima veniva
 * servito silenziosamente come series — ora null e la route risponde 400.
 * `all` su un id non-misto resta 404 (controllo al call site).
 */
const KNOWN_CATALOG_TYPES = new Set([
  "movie", "series", "tv", "show", "tvshow", "anime.movie", "anime.series", "anime", "all",
])


export function normalizeCatalogType(type: string): StremioCatalogType | null {
  const t = type.toLowerCase()
  if (!KNOWN_CATALOG_TYPES.has(t)) return null
  if (t === "all") return "all"
  return (t === "movie" || t === "anime.movie") ? "movie" : "series"
}


/**
 * ID catalogo riconosciuti (C4): built-in + custom dinamici (`pictorium-custom-`,
 * risolti contro userConfig) + ricerca. Gli ID ignoti prima producevano
 * `metas:[]` cachato 60s (riempimento cache su enumerazione) — ora 404 senza
 * scrittura in cache. Il confronto usa l'ID già normalizzato (alias legacy).
 */
export function isKnownCatalogId(catalogId: string): boolean {
  if (
    catalogId.startsWith("pictorium-search-") ||
    catalogId.startsWith("pictorium-custom-") ||
    catalogId.startsWith("pictorium-jw") ||
    catalogId.startsWith("pictorium-anime") ||
    catalogId.startsWith(STREAMING_CATALOG_ID_PREFIX) ||
    catalogId.startsWith(GENERIC_STREAMING_CATALOG_ID_PREFIX)
  ) return true
  for (const k of Object.keys(PLATFORM_SLUGS)) {
    if (catalogId === `pictorium-${k}-movies` || catalogId === `pictorium-${k}-series`) return true
  }
  return false
}




/**
 * Variante con defaults già risolti (multi-user: i defaults del namespace).
 * `resolveCatalogRegion` sopra resta il wrapper globale invariato.
 */
export function resolveCatalogRegionWithDefaults(
  req: NextRequest,
  userConfig: Partial<PictoriumUserConfig> | null,
  defaults: ServerDefaults,
): RegionDef {
  const fromQuery = parseRegion(req.nextUrl.searchParams.get("region") ?? req.nextUrl.searchParams.get("country"))
  if (fromQuery) return getRegionDef(fromQuery)
  const fromConfig = parseRegion((userConfig as { region?: string } | null)?.region)
  if (fromConfig) return getRegionDef(fromConfig)
  return getRegionDef(normalizeRegion(defaults.region))
}
