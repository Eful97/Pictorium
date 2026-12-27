import type { NextRequest } from "next/server"
import type { ChartFamilyPin } from "@/lib/chart-generation"
import type { PictoriumUserConfig } from "@/lib/config-token"
import type { findRankingCustomCatalog } from "@/lib/custom-ranking"
import type { resolveRankingSource } from "@/lib/ranking-source"
import type { getRegionDef } from "@/lib/regions"
import type { parseStreamingCatalogId } from "@/lib/streaming-catalogs"
import type { streamingRankingCoordinates } from "@/lib/streaming-ranking"
import type { resolveUserApiKeys } from "@/lib/tmdb"
import type { buildPosterRowContext } from "./poster-rows"
import type { normalizeCatalogType, parseCatalogExtra } from "./request"
import type { StremioMeta } from "./shared"

type Keys = Awaited<ReturnType<typeof resolveUserApiKeys>>

/** Contesto di richiesta già risolto da `pictoriumCatalog`, condiviso dagli handler per famiglia. */
export interface BranchContext {
  readonly req: NextRequest
  readonly extra: ReturnType<typeof parseCatalogExtra>
  readonly stType: NonNullable<ReturnType<typeof normalizeCatalogType>>
  readonly catalogId: string
  readonly scopedUser: string | null
  readonly configParam: string | null
  readonly apiKey: Keys["tmdb"]["key"]
  readonly mdblistKey: Keys["mdblist"]["key"]
  readonly tvdbKey: Keys["tvdb"]["key"]
  readonly userConfig: Partial<PictoriumUserConfig>
  readonly region: ReturnType<typeof getRegionDef>
  readonly tmdbLang: string
  /** Language of the title logo: the chosen title language, else `tmdbLang`. */
  readonly titleLang: string
  readonly posterCtx: Awaited<ReturnType<typeof buildPosterRowContext>>
  readonly rankingSource: ReturnType<typeof resolveRankingSource>
  readonly rankingCustom: ReturnType<typeof findRankingCustomCatalog>
  readonly chartPin: ChartFamilyPin
  readonly chartFloor: number | undefined
  readonly streamingRankingPin: ChartFamilyPin | null
  readonly streamingRankingCoords: ReturnType<typeof streamingRankingCoordinates> | null
  readonly streamingSel: ReturnType<typeof parseStreamingCatalogId> | null
  /** Catalogo Trakt privato senza fence verificato: mai cachare. */
  readonly traktUnfencedPrivate: boolean
  readonly regionFragment: string
  readonly themeFragment: string
  readonly freshness: string
}

/** La ricerca gira prima di ranking/chart/Trakt: solo questi campi, con la query garantita. */
export type SearchContext = Pick<BranchContext,
  | "req" | "stType" | "catalogId" | "scopedUser" | "configParam" | "apiKey" | "mdblistKey"
  | "tmdbLang" | "posterCtx" | "regionFragment" | "themeFragment" | "freshness"
> & { readonly extra: BranchContext["extra"] & { search: string } }

/** Righe prodotte da un handler + flag che governano post-filtro, TTL e cache. */
export interface BranchResult {
  metas: StremioMeta[]
  // True when this response serves an in-scope canonical window (default
  // first page / canonical slices) from the pinned family snapshot: the
  // ready body may be reused up to 12h (fenced by the family generation).
  // Variant windows (skip/genre beyond the canonical slice), custom, search
  // and addon responses keep their historical TTLs.
  servedCanonical?: boolean
  isCustomGenreFiltered?: boolean
  /** Genere già filtrato server-side da JustWatch. */
  isJwGenrePreFiltered?: boolean
  // Imported addon ranking sources have no chart cycle: their ready body is
  // capped by the effective addon ranking freshness (10 min), never a blind
  // 1h/12h window. Null = no addon source consumed by this request.
  addonRankingExpiresAt?: number | null
  // Provenienza privata del provider per la coerenza outer-cache (correction
  // cycle 1): true quando il body in costruzione contiene item fetchati con
  // il Bearer del proprietario. Vedi coda della funzione prima del cacheSet.
  traktPrivateServed?: boolean
  // Budget-incomplete flag (task B): when the shared 10s deadline fires
  // before the scan/details/enrichment prove the window, the body stays
  // servable but caches short (60s, like empties) so a retry refetches
  // instead of freezing a shifted/partial window for an hour.
  customBudgetIncomplete?: boolean
  // Ramo addon: la fonte ha già filtrato (genre/search inoltrati) — il filtro
  // locale per nome genere non deve girare (es. Cinemeta year con genre=2024
  // contro genres=['Drama'] eliminerebbe risultati validi).
  isAddonCatalog?: boolean
}
