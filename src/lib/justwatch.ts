import { hasDigitalOffer, isDiscOffer } from "./pre-release"
import { combineAbortSignals } from "./abort-signal"
import { joinFlight, type Flight } from "./shared-flight"
import { timedFetch } from "./outbound-stats"
import { envWithFallback } from "@/lib/env-compat"
import { createCircuitBreaker } from "@/lib/circuit-breaker"
import { GLOBAL_REGION_CODE } from "./regions"
import type { VideoFormat } from "./av-specs"
import { cacheGetSharedUpstream, cacheSetSharedUpstream } from "./cache"
import { fixCrossedIds } from "./jw-crossed-ids"

// Sovrascrivibile via env: nei test E2E punta al mock server locale.
const JW_API = process.env.JUSTWATCH_API_URL || "https://apis.justwatch.com/graphql"

const QUERY = `query GetStreamingChartInfo($country: Country!, $countryStreamingCharts: Country, $language: Language!, $filter: StreamingChartsFilter, $first: Int!) {
  streamingCharts(country: $countryStreamingCharts, filter: $filter, first: $first) {
    edges {
      streamingChartInfo { rank trend trendDifference topRank daysInTop10 }
      node {
        ... on MovieOrShowOrSeason {
          content(country: $country, language: $language) {
            title
            externalIds { tmdbId imdbId }
          }
        }
      }
    }
  }
}`

export interface JWRankEntry {
  tmdbId: number
  /** IMDb id restituito da JustWatch stesso — evita la chiamata extra a TMDB. */
  imdbId: string | null
  rank: number
  title?: string | null
  /** Movimento di classifica JW (assente se il provider non lo fornisce). */
  trend?: "UP" | "DOWN" | "STABLE"
  trendDifference?: number
  /** Miglior posizione mai raggiunta. */
  topRank?: number
  daysInTop10?: number
}

export const PLATFORM_JW_PACKAGES: Record<string, string[]> = {
  netflix: ["nfx"],
  "amazon-prime": ["prv", "amp"],
  prime: ["prv", "amp"],
  disney: ["dnp"],
  "disney-plus": ["dnp"],
  now: ["ntv", "skg", "pct", "pcp"],
  "now-tv": ["ntv", "skg", "pct", "pcp"],
  "apple-tv": ["atp"],
  apple: ["atp"],
  "hbo-max": ["mxx"],
  hbo: ["mxx"],
  "paramount-plus": ["pmp", "sst"],
  paramount: ["pmp", "sst"],
  crunchyroll: ["cru"],
}

export const JW_GENRE_MAP: Record<string, string> = {
  azione: "act",
  action: "act",
  "action & adventure": "act",
  "acción": "act",
  accion: "act",
  "ação": "act",
  acao: "act",
  animazione: "ani",
  animation: "ani",
  "animación": "ani",
  animacion: "ani",
  "animação": "ani",
  animacao: "ani",
  commedia: "cmy",
  comedy: "cmy",
  "comédie": "cmy",
  comedie: "cmy",
  comedia: "cmy",
  "komödie": "cmy",
  "komodie": "cmy",
  "comédia": "cmy",
  crimine: "crm",
  crime: "crm",
  crimen: "crm",
  krimi: "crm",
  documentario: "doc",
  documentary: "doc",
  documentaire: "doc",
  documental: "doc",
  dokumentarfilm: "doc",
  "documentário": "doc",
  dramma: "drm",
  drama: "drm",
  drame: "drm",
  famiglia: "fml",
  family: "fml",
  famille: "fml",
  familia: "fml",
  familie: "fml",
  "família": "fml",
  fantascienza: "scf",
  "sci-fi": "scf",
  "science fiction": "scf",
  "science-fiction": "scf",
  "sci-fi & fantasy": "scf",
  "ciencia ficción": "scf",
  "ciencia ficcion": "scf",
  "ficção científica": "scf",
  "ficcao cientifica": "scf",
  fantasy: "fnt",
  fantastique: "fnt",
  "fantasía": "fnt",
  "fantasia": "fnt",
  guerra: "war",
  war: "war",
  "war & politics": "war",
  guerre: "war",
  horror: "hrr",
  horreur: "hrr",
  terror: "hrr",
  musica: "msc",
  music: "msc",
  musique: "msc",
  "música": "msc",
  musik: "msc",
  romance: "rma",
  romantico: "rma",
  romantik: "rma",
  storia: "hst",
  history: "hst",
  histoire: "hst",
  historia: "hst",
  geschichte: "hst",
  "história": "hst",
  thriller: "trl",
  western: "wsn",
  faroeste: "wsn",
  sport: "spt",
  deporte: "spt",
  esporte: "spt",
  desporto: "spt",
  policial: "crm",
  actiune: "act",
  "acțiune": "act",
  animatie: "ani",
  "animație": "ani",
  crima: "crm",
  "crimă": "crm",
  documentar: "doc",
  dramă: "drm",
  fantezie: "fnt",
  groaza: "hrr",
  "groază": "hrr",
  muzica: "msc",
  "muzică": "msc",
  romantism: "rma",
  istorie: "hst",
  razboi: "war",
  "război": "war",
  "stiintifico-fantastic": "scf",
  "științifico-fantastic": "scf",
  mister: "mys",
  // Polacco: le forme qui sono i generi TMDB in pl-PL e le varianti usate
  // dai nomi extra Stremio. "horror", "western", "thriller", "fantasy" e
  // "science fiction", "historia" e "sport" mancano perché identici alle voci
  // già presenti.
  // `lookupJWGenreCode` applica stripDiacritics (che mappa anche `ł`), quindi
  // "kryminal" copre "kryminał" senza una seconda voce.
  akcja: "act",
  "akcja i przygoda": "act",
  animacja: "ani",
  "animowany": "ani",
  przygodowy: "act",
  komedia: "cmy",
  "komedia obyczajowa": "cmy",
  kryminal: "crm",
  dokumentalny: "doc",
  dramat: "drm",
  familijny: "fml",
  romans: "rma",
  romantyczny: "rma",
  fantastyka: "fnt",
  "fantastyka naukowa": "scf",
  scifi: "scf",
  historyczny: "hst",
  wojenny: "war",
  "wojna i polityka": "war",
  sportowy: "spt",
  muzyczny: "msc",
  muzyka: "msc",
  tajemniczy: "mys",
  tajemnica: "mys",
  "film dokumentalny": "doc",
  "film animowany": "ani",
  "film akcji": "act",
  "film przygodowy": "act",
  // Taiwan TMDB labels; do not approximate highly specific editorial genres.
  動作: "act", 冒險: "act", "動作冒險": "act", "動作與冒險": "act",
  動畫: "ani", 喜劇: "cmy", 犯罪: "crm", 紀錄片: "doc", 劇情: "drm",
  家庭: "fml", 科幻: "scf", "科幻與奇幻": "scf", 奇幻: "fnt", 戰爭: "war",
  "戰爭與政治": "war", 恐怖: "hrr", 音樂: "msc", 愛情: "rma", 歷史: "hst",
  驚悚: "trl", 西部: "wsn", 運動: "spt", 懸疑: "mys",
}

export function resolveJWGenreCode(genreName?: string | null): string | null {
  if (!genreName) return null
  const direct = lookupJWGenreCode(genreName)
  if (direct) return direct
  // Stremio doppia-encoda i generi (es. "Science Fiction" → "%2520"): il parse
  // dell'extra decodifica una sola volta, quindi qui arriva ancora encodato.
  // Un secondo decode condizionale (solo se cambia la stringa) risolve il 100%
  // dei filtri rotti senza mai alterare un nome genuino.
  if (genreName.includes("%")) {
    try {
      const decoded = decodeURIComponent(genreName)
      if (decoded !== genreName) return lookupJWGenreCode(decoded)
    } catch {
      // Escape sequence malformata — resta irrisolto, il chiamante degrada al post-filtro
    }
  }
  return null
}

function stripDiacritics(str: string): string {
  // NFD + rimozione dei combining marks coprie acenti, cedille, caron e i
  // corone romene (ș/ț). NON copre il polacco `ł` (U+0142): è una lettera con
  // un tratto, non un diacritico, quindi NFD la lascia intatta — senza il
  // mapping esplicito "kryminał" non risolverebbe mai a `kryminal`.
  // L'input è già lowercase (vedi lookupJWGenreCode), basta la forma minuscola.
  return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l")
}

function lookupJWGenreCode(genreName: string): string | null {
  const cleaned = genreName.toLowerCase().trim()
  if (cleaned === "tutti" || cleaned === "all") return null
  const direct = JW_GENRE_MAP[cleaned]
  if (direct) return direct
  const stripped = stripDiacritics(cleaned)
  if (stripped !== cleaned) {
    return JW_GENRE_MAP[stripped] ?? null
  }
  return null
}

const rankingsCache = new Map<string, { data: JWRankEntry[]; timestamp: number }>()
// JustWatch source cache TTL: 6h. Covers rankings (streamingCharts),
// titles (popularTitles), quality and availability — same cache shared with
// `/api/trending/rank` and warmup. Platforms read this data via the
// JW fast-path, so they inherit 6h with no dedicated plumbing.
// Negative cache stays at 60s (NEGATIVE_TTL, unchanged).
const CACHE_TTL = 6 * 60 * 60 * 1000
// Cap allargato (v1.23.0): su istanze pubbliche le combinazioni
// regione/pacchetti/tipo sfrattavano le entry utili (ogni miss = GraphQL).
// Voci piccole (~1-2KB): 1000 ≈ pochi MB al massimo.
const CACHE_MAX = 1000

// A4: negative cache per i risultati vuoti (60s). Un JW che risponde
// 200-vuoto non fa scattare il circuit
// breaker (solo errori/throw lo fanno) e verrebbe rifetchato a ogni
// render/catalogo — thunder. Il timestamp retrodatato scade dopo NEGATIVE_TTL
// usando il check esistente, senza toccarne la semantica.
const NEGATIVE_TTL = 60 * 1000
function cacheRankingsResult(cacheKey: string, result: JWRankEntry[]): void {
  if (rankingsCache.size >= CACHE_MAX) rankingsCache.delete(rankingsCache.keys().next().value!)
  const timestamp = result.length > 0 ? Date.now() : Date.now() - CACHE_TTL + NEGATIVE_TTL
  rankingsCache.set(cacheKey, { data: result, timestamp })
  // Fase 4: L2 condivisa (chiave hashata da cache.ts). Un vuoto è un negative
  // cache e viaggia con la sua TTL reale di 60s, mai con il timestamp
  // retrodatato usato localmente (l'envelope deve scadere davvero).
  cacheSetSharedUpstream(`jw:${cacheKey}`, result, result.length > 0 ? CACHE_TTL : NEGATIVE_TTL)
}

/**
 * Fase 4: fallback sullo shared layer prima di breaker/upstream. Rispetta la
 * provenienza assoluta del writer (timestamp + TTL dell'envelope) e ripopola
 * la L1 locale con lo stesso timestamp (no sliding expiration). Un vuoto
 * condiviso resta soggetto alla regola strict dei chiamanti.
 */
async function readSharedRankings(
  cacheKey: string,
): Promise<{ data: JWRankEntry[]; timestamp: number } | null> {
  const shared = await cacheGetSharedUpstream<JWRankEntry[]>(`jw:${cacheKey}`)
  if (!shared || !Array.isArray(shared.data)) return null
  if (Date.now() - shared.timestamp >= (shared.ttlMs ?? CACHE_TTL)) return null
  if (rankingsCache.size >= CACHE_MAX) rankingsCache.delete(rankingsCache.keys().next().value!)
  rankingsCache.set(cacheKey, { data: shared.data, timestamp: shared.timestamp })
  return { data: shared.data, timestamp: shared.timestamp }
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"

let ddCookie: string | null = null

/**
 * Inflight coalescing for identical concurrent GraphQL reads (same cache-key
 * identity as the source cache below): a cold 20-row catalog fans out over
 * several concurrentMap workers that would otherwise fire the same query N
 * times. Same pattern as tmdb.ts — the waiter races the shared transport with
 * its own cap (own signal + JW_TIMEOUT_MS) so a slow owner never appends a
 * short-deadline caller; the owner/transport/entry are untouched.
 */
const jwRankingsInflight = new Map<string, Flight<JWRankEntry[]>>()
const jwTitlesInflight = new Map<string, Flight<JWRankEntry[]>>()

// Il trasporto gira sul signal POSSEDUTO (vedi shared-flight.ts): l'abort
// dell'owner non avvelena i waiter; `start` riceve quel signal.
function joinJwInflight(
  map: Map<string, Flight<JWRankEntry[]>>,
  cacheKey: string,
  signal: AbortSignal | undefined,
  start: (owned: AbortSignal) => Promise<JWRankEntry[]>,
): Promise<JWRankEntry[]> {
  return joinFlight(map, cacheKey, signal, JW_TIMEOUT_MS, start)
}

function captureCookie(headers?: Headers): void {
  if (!headers) return
  try {
    let raw: string[] = []
    if (typeof (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === "function") {
      raw = (headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
    } else {
      const single = headers.get("set-cookie")
      if (single) raw = [single]
    }
    for (const line of raw) {
      const m = /datadome=([^;\s]+)/.exec(line)
      if (m) {
        ddCookie = `datadome=${m[1]}`
        break
      }
    }
  } catch {
    // Ignora errori di parsing header
  }
}

function jwHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "Accept-Language": "it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7",
    "User-Agent": UA,
    Origin: "https://www.justwatch.com",
    Referer: "https://www.justwatch.com/",
    "X-Platform": "WEB",
    "sec-ch-ua": '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Windows"',
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-site",
  }
  if (ddCookie) {
    headers["Cookie"] = ddCookie
  }
  return headers
}

// Phase 3 (Provider Resilience): internal deadline for all four GraphQL
// queries (rankings, titles, quality, offers). Slow upstream used to hold a
// render slot or the pipeline up to 8s (quality/offers: 4s).
const JW_TIMEOUT_MS = (() => {
  const raw = envWithFallback("JUSTWATCH_TIMEOUT_MS")
  const n = raw ? parseInt(raw, 10) : 2500
  return Number.isFinite(n) && n >= 500 && n <= 10000 ? n : 2500
})()

const CIRCUIT_FAILURE_THRESHOLD = 5
const CIRCUIT_COOLDOWN_DEFAULT_MS = 60_000 // 60s per 5xx/timeout ripetuti
const CIRCUIT_COOLDOWN_BLOCK_MS = 300_000 // 5 min su 403 (DataDome block)

const justwatchBreaker = createCircuitBreaker({
  name: "justwatch",
  failureThreshold: CIRCUIT_FAILURE_THRESHOLD,
  backoffMs: CIRCUIT_COOLDOWN_DEFAULT_MS,
})

function isCircuitOpen(): boolean {
  return justwatchBreaker.isOpen()
}

export function isJustwatchBreakerOpen(): boolean {
  // Read-only telemetry (e.g. /api/cache/status): must never admit — and
  // orphan — the half-open trial. Request paths keep using isCircuitOpen()
  // (admission) so the admitted trial always runs and records its outcome.
  return justwatchBreaker.peekOpen()
}

function recordCircuitSuccess(): void {
  justwatchBreaker.recordSuccess()
}

function recordCircuitFailure(status?: number): void {
  // 403 DataDome: hard block, apre subito per 5 min senza aspettare i 5 colpi.
  if (status === 403) justwatchBreaker.trip(CIRCUIT_COOLDOWN_BLOCK_MS)
  else justwatchBreaker.recordFailure()
}

function releaseCircuitTrial(token: number | null): void {
  // Trial owner whose caller aborted (before or while the upstream request
  // ran) relinquishes the admitted half-open slot WITHOUT recording an
  // outcome — a genuine outage keeps its failure count and cooldown. Only the
  // live-trial owner releases: a null/stale token (request that was never the
  // trial, a joiner that shared a live transport, or a trial superseded by a
  // new trip) is a safe no-op.
  justwatchBreaker.releaseTrial(token)
}

function jwRankingsCacheKey(
  objectType: "MOVIE" | "SHOW",
  country: string,
  first: number,
  packages: readonly string[] | string[] | undefined,
  language: string,
): string {
  const pkgKey = packages && packages.length > 0 ? packages.join(",") : "all"
  // La lingua entra nella key: i titoli JW seguono la lingua query.
  return `${objectType}:${country}:${first}:${pkgKey}:${language}`
}

/**
 * Remaining lifetime (ms) of a rankings source entry from its ABSOLUTE
 * provenance (generation timestamp + 6h TTL), or null when absent/expired.
 * Read-only: never fetches, never renews (Task D poster freshness cap).
 * Negative-cache entries (backdated timestamp, 60s policy) naturally report
 * their short remainder through the same arithmetic.
 */
export function jwRankingsRemainingMs(
  objectType: "MOVIE" | "SHOW",
  country = "IT",
  first = 20,
  packages?: readonly string[] | string[],
  language = "it-IT",
  nowMs: number = Date.now(),
): number | null {
  const cached = rankingsCache.get(jwRankingsCacheKey(objectType, country, first, packages, language))
  if (!cached) return null
  const remaining = CACHE_TTL - (nowMs - cached.timestamp)
  return remaining > 0 ? remaining : null
}

function usablePayload(data: unknown): boolean {
  return (
    data !== null &&
    typeof data === "object" &&
    Object.values(data as Record<string, unknown>).some((v) => v !== null)
  )
}

/**
 * Minimal loose edge shape for the post-validation row mapping below. The
 * strict guards above already rejected malformed documents; this only types
 * the (possibly sparse) rows of a VALIDATED `edges: unknown[]` array.
 */
interface JWLooseEdge {
  readonly node?: {
    readonly content?: {
      readonly title?: string | null
      readonly originalReleaseDate?: string | null
      readonly externalIds?: { readonly tmdbId?: number | string | null; readonly imdbId?: string | null }
    }
  }
  readonly streamingChartInfo?: {
    readonly rank?: number | null
    readonly trend?: string | null
    readonly trendDifference?: number | null
    readonly topRank?: number | null
    readonly daysInTop10?: number | null
  }
}

/**
 * Narrow strict-only shape guard for the charts payload (cycle 3). Real
 * valid empty arrays stay allowed; anything else on HTTP 200 is a transport
 * failure (provider error page masquerading as JSON), never a genuine empty.
 * Legacy callers keep the old `|| []` fail-open path untouched.
 */
function assertStrictJWChartsShape(json: unknown, objectType: string): asserts json is { data: { streamingCharts: { edges: unknown[] } } } {
  const data = (json as { data?: unknown } | null)?.data as { streamingCharts?: unknown } | null | undefined
  const charts = (data as { streamingCharts?: unknown } | null | undefined)?.streamingCharts as { edges?: unknown } | null | undefined
  if (!json || typeof json !== "object" || !data || typeof data !== "object" || !charts || typeof charts !== "object" || !Array.isArray(charts.edges)) {
    throw new Error(`JustWatch ${objectType} malformed charts payload`)
  }
  if (charts.edges.length > 0) {
    const hasId = charts.edges.some((e) => {
      const raw = (e as { node?: { content?: { externalIds?: { tmdbId?: unknown } } } } | null)?.node?.content?.externalIds?.tmdbId
      const n = Number(raw)
      return Number.isFinite(n) && n > 0
    })
    if (!hasId) throw new Error(`JustWatch ${objectType} malformed charts rows (no valid tmdbId)`)
  }
}

/**
 * Same strict-only guard for the popular/trending payload (GetPopularTitles).
 * Valid empty `edges: []` stays a genuine empty; missing/null/wrong-typed
 * collections or rows without any valid tmdbId throw.
 */
function assertStrictJWTitlesShape(json: unknown, objectType: string): asserts json is { data: { popularTitles: { edges: unknown[] } } } {
  const data = (json as { data?: unknown } | null)?.data as { popularTitles?: unknown } | null | undefined
  const titles = (data as { popularTitles?: unknown } | null | undefined)?.popularTitles as { edges?: unknown } | null | undefined
  if (!json || typeof json !== "object" || !data || typeof data !== "object" || !titles || typeof titles !== "object" || !Array.isArray(titles.edges)) {
    throw new Error(`JustWatch titles ${objectType} malformed payload`)
  }
  if (titles.edges.length > 0) {
    const hasId = titles.edges.some((e) => {
      const raw = (e as { node?: { content?: { externalIds?: { tmdbId?: unknown } } } } | null)?.node?.content?.externalIds?.tmdbId
      const n = Number(raw)
      return Number.isFinite(n) && n > 0
    })
    if (!hasId) throw new Error(`JustWatch titles ${objectType} malformed rows (no valid tmdbId)`)
  }
}

/** Taiwan chart IDs/ranks stay country=TW. JW’s zh-TW title strings can be Simplified
 * Chinese, so use the English source title only for fallback; TMDB still
 * enriches titles using the canonical zh-TW locale. */
function jwChartTitleLanguage(country: string, language: string): string {
  return country.toUpperCase() === "TW" && language.toLowerCase().startsWith("zh") ? "en-US" : language
}

export async function getJWRankings(
  objectType: "MOVIE" | "SHOW",
  country = "IT",
  first = 20,
  packages?: readonly string[] | string[],
  language = "it-IT",
  // R3: signal esterno (es. deadline render) combinato col timeout interno —
  // senza, il fetch sopravvive al watchdog come zombie.
  signal?: AbortSignal,
  /**
   * Cycle-aware freshness floor (fixed chart cycles): cached entries fetched
   * BEFORE this instant are treated as stale and refreshed. Callers pinning a
   * chart generation pass the current slot start so pre-boundary payloads
   * never masquerade as freshly retrieved in-slot data. Quality/availability
   * caches are independent and untouched.
   */
  minFetchedAtMs?: number,
  /**
   * Strict chart-cycle mode: transport failure (including an open circuit
   * breaker) THROWS instead of resolving []. Legacy callers keep the
   * fail-open [] (unchanged default). Strict callers distinguish a genuine
   * successful empty (in-slot cached [] is provably genuine: failures never
   * populate this cache, they throw) from an outage, so a JW outage can never
   * publish as a genuine empty snapshot.
   */
  strict?: boolean,
): Promise<JWRankEntry[]> {
  const cacheKey = jwRankingsCacheKey(objectType, country, first, packages, language)
  const cached = rankingsCache.get(cacheKey)
  if (cached && Date.now() - cached.timestamp < CACHE_TTL && (minFetchedAtMs === undefined || cached.timestamp >= minFetchedAtMs)) {
    // Strict never trusts a cached empty: it may be a legacy error-negative
    // (a malformed HTTP-200 body admitted through the old unvalidated helper
    // as []), which must not poison a strict snapshot as a successful empty.
    if (!strict || cached.data.length > 0) return cached.data
  }

  // Fase 4: hit L2 condivisa (altra replica) prima di breaker/upstream, con le
  // stesse regole di freschezza/floor/strict della L1.
  const shared = await readSharedRankings(cacheKey)
  if (
    shared &&
    (minFetchedAtMs === undefined || shared.timestamp >= minFetchedAtMs) &&
    (!strict || shared.data.length > 0)
  ) {
    return shared.data
  }

  // Join PRIMA dell'ammissione: chi si unisce a un flight vivo non ammette il
  // trial half-open (il token verrebbe scartato e il breaker resterebbe
  // wedged). Nessun await tra questo check e `start`, che cattura il trial.
  if (!jwRankingsInflight.has(cacheKey) && isCircuitOpen()) {
    if (strict) throw new Error(`JustWatch circuit open (${objectType})`)
    return []
  }
  // Inflight coalescing (cold catalog fan-out): concurrent identical queries
  // share one transport; each waiter keeps its own cap (see joinJwInflight).
  return joinJwInflight(jwRankingsInflight, cacheKey, signal, async (signal) => {
  // Trial ownership, captured synchronously at admission (no await above or
  // below until the fetch): null when admitted while CLOSED (never the
  // trial), the live id when admitted as the half-open trial.
  const trial = justwatchBreaker.currentTrial()

  const filter: Record<string, unknown> = {
    objectType,
    category: "DAILY_POPULARITY_SAME_CONTENT_TYPE",
  }
  if (packages && packages.length > 0) {
    filter.packages = packages
  }

  // Both attempts share one deadline: an unsupported locale is a capability
  // error, not a provider outage. Only that error enables the global chart.
  const requestSignal = combineAbortSignals(signal, JW_TIMEOUT_MS)
  let json
  for (let attempt = 0; attempt < 2; attempt++) {
    const globalChart = country === GLOBAL_REGION_CODE || attempt === 1
    let res: Response
    try {
      res = await timedFetch(JW_API, {
        method: "POST",
        headers: jwHeaders(),
        signal: requestSignal,
        body: JSON.stringify({
          operationName: "GetStreamingChartInfo",
          query: QUERY,
          variables: {
            country: globalChart ? "US" : country,
            countryStreamingCharts: globalChart ? null : country,
            language: globalChart ? "en-US" : jwChartTitleLanguage(country, language),
            filter,
            first: Math.max(first * 2, 20),
          },
        }),
      })
    } catch (err) {
      // Cancellazione del chiamante (abort navigazione / fase JW chiusa dalla
      // route per deadline owner): non è un outage del provider — mai a carico
      // del breaker condiviso. Se era il trial half-open ammesso, lo slot
      // viene restituito senza esito (mai success/failure/reset fasulli).
      // Resta failure il timeout interno (signal esterno non abortito:
      // upstream lento davvero) e ogni errore HTTP/rete.
      if (signal?.aborted) {
        releaseCircuitTrial(trial)
        throw err
      }
      recordCircuitFailure()
      throw err
    }

    captureCookie(res.headers)

    if (!res.ok) {
      recordCircuitFailure(res.status)
      throw new Error(`JustWatch ${objectType} failed: ${res.status}`)
    }

    json = await res.json().catch((e) => {
      recordCircuitFailure()
      throw e instanceof Error ? e : new Error(`JustWatch ${objectType} invalid JSON`)
    })
    if (json.errors && !usablePayload(json.data)) {
      const unsupportedCountry = json.errors.some((error: { message?: string; extensions?: { code?: string } }) =>
        error.extensions?.code === "BAD_REQUEST"
        && error.message?.includes("couldn't get locale with country code")
      )
      if (!globalChart && unsupportedCountry) {
        if (country.toUpperCase() === "TW") {
          // A rejected TW locale is a capability mismatch, not a genuine
          // empty chart or outage. Never serve worldwide rows under a TW
          // key: callers may retain the last good Taiwan-only snapshot.
          recordCircuitSuccess()
          throw new Error("JustWatch Taiwan chart locale unavailable")
        }
        continue
      }
      recordCircuitFailure()
      throw new Error(`JustWatch ${objectType} GraphQL error: ${json.errors[0]?.message || "unknown"}`)
    }
    if (strict) {
      try {
        assertStrictJWChartsShape(json, objectType)
      } catch (e) {
        recordCircuitFailure()
        throw e
      }
    }
    break
  }

  recordCircuitSuccess()

  const edges = await fixCrossedIds((json?.data?.streamingCharts?.edges ?? []) as JWLooseEdge[], objectType, signal)
  const seenTmdb = new Set<number>()
  const result: JWRankEntry[] = []
  // La classifica rispecchia la fonte: i titoli annunciati ma non ancora usciti
  // restano al loro rank. Per nasconderli c'è l'opt-in `hideUnreleasedMovies`.

  for (const e of edges) {
    const tmdbId = Number(e?.node?.content?.externalIds?.tmdbId)
    const imdbId = e?.node?.content?.externalIds?.imdbId || null
    const title = e?.node?.content?.title || null
    const info = e?.streamingChartInfo
    const rank = info?.rank
    if (!tmdbId || !rank || seenTmdb.has(tmdbId)) continue
    seenTmdb.add(tmdbId)
    // Campi trend solo se presenti: le righe senza restano identiche a prima.
    const trend = info?.trend === "UP" || info?.trend === "DOWN" || info?.trend === "STABLE" ? info.trend : undefined
    result.push({
      tmdbId, imdbId, rank, title,
      ...(trend ? { trend } : {}),
      ...(typeof info?.trendDifference === "number" ? { trendDifference: info.trendDifference } : {}),
      ...(typeof info?.topRank === "number" ? { topRank: info.topRank } : {}),
      ...(typeof info?.daysInTop10 === "number" ? { daysInTop10: info.daysInTop10 } : {}),
    })
    if (result.length >= first) break
  }

  cacheRankingsResult(cacheKey, result)
  return result
  })
}

const GET_POPULAR_TITLES_QUERY = `query GetPopularTitles(
  $country: Country!
  $language: Language!
  $filter: TitleFilter
  $first: Int!
  $sortBy: PopularTitlesSorting!
  $offset: Int = 0
) {
  popularTitles(
    country: $country
    filter: $filter
    first: $first
    sortBy: $sortBy
    offset: $offset
  ) {
    edges {
      node {
        objectType
        content(country: $country, language: $language) {
          title
          originalReleaseDate
          externalIds { tmdbId imdbId }
        }
      }
    }
  }
}`

export const JW_DIGITAL_MONETIZATION_TYPES = ["FLATRATE", "FREE", "BUY", "RENT", "ADS"] as const

export interface JWTitleOptions {
  objectType: "MOVIE" | "SHOW"
  country?: string
  first?: number
  offset?: number
  packages?: readonly string[] | string[]
  genres?: readonly string[] | string[]
  sortBy?: "POPULAR" | "TRENDING" | "RELEASE_YEAR"
  language?: string
  monetizationTypes?: readonly string[] | string[]
  signal?: AbortSignal
  /**
   * Cycle-aware freshness floor (fixed chart cycles): cached entries fetched
   * BEFORE this instant are treated as stale and refreshed. See getJWRankings.
   */
  minFetchedAtMs?: number
  /**
   * Se false, richiede a JustWatch esattamente `first` elementi dall'offset specificato,
   * garantendo finestre strettamente disgiunte nella paginazione sequenziale (offset=0, 20, 40).
   * Default: true (conserva l'overfetch storico 2x per i consumer non paginati).
   */
  overfetch?: boolean
  /**
   * Strict chart-cycle mode (see getJWRankings): an open circuit breaker
   * THROWS instead of resolving []. Legacy callers keep fail-open [].
   */
  strict?: boolean
}

function jwTitlesCacheKey(args: {
  objectType: "MOVIE" | "SHOW"
  country: string
  first: number
  offset: number
  sortBy: string
  packages: readonly string[] | string[] | undefined
  genres: readonly string[] | string[] | undefined
  monetizationTypes: readonly string[] | string[] | undefined
  language: string
  overfetch: boolean
}): string {
  const pkgKey = args.packages && args.packages.length > 0 ? args.packages.join(",") : "all"
  const genreKey = args.genres && args.genres.length > 0 ? args.genres.join(",") : "all"
  const monetizationKey = args.monetizationTypes && args.monetizationTypes.length > 0 ? args.monetizationTypes.join(",") : "all"
  const ofKey = args.overfetch ? "of1" : "of0"
  return `titles:${args.objectType}:${args.country}:${args.first}:${args.offset}:${args.sortBy}:${pkgKey}:${genreKey}:${monetizationKey}:${args.language}:${ofKey}`
}

/**
 * Remaining lifetime (ms) of a popular/trending titles source entry from
 * its ABSOLUTE provenance, or null when absent/expired. Read-only: never
 * fetches, never renews (Task D poster freshness cap). Callers must pass
 * the EXACT fetch coordinates (see fetchTop20Ranking: first 20, offset 0,
 * digital monetization types, overfetch false) — a mismatch safely yields
 * null (no cap) instead of a wrong deadline.
 */
export function jwTitlesRemainingMs(
  args: Parameters<typeof jwTitlesCacheKey>[0],
  nowMs: number = Date.now(),
): number | null {
  const cached = rankingsCache.get(jwTitlesCacheKey(args))
  if (!cached) return null
  const remaining = CACHE_TTL - (nowMs - cached.timestamp)
  return remaining > 0 ? remaining : null
}

/**
 * Remaining lifetime (ms) of a title-availability (offers) source entry
 * from its ABSOLUTE provenance, or null when absent/expired. Read-only:
 * never fetches, never renews (Task D poster freshness cap for the
 * pre-release path, which bakes `hasJWOffers` into the poster).
 */
export function jwAvailabilityRemainingMs(
  objectType: "MOVIE" | "SHOW",
  country: string,
  tmdbId: number,
  nowMs: number = Date.now(),
): number | null {
  const cached = availabilityCache.get(`avail:${objectType}:${country}:${tmdbId}`)
  if (!cached) return null
  const remaining = CACHE_TTL - (nowMs - cached.timestamp)
  return remaining > 0 ? remaining : null
}

export async function getJWTitles(opts: JWTitleOptions): Promise<JWRankEntry[]> {
  const {
    objectType,
    country = "IT",
    first = 20,
    offset = 0,
    packages,
    genres,
    sortBy = "POPULAR",
    language = "it-IT",
    monetizationTypes,
    signal,
    overfetch = true,
    minFetchedAtMs,
    strict = false,
  } = opts

  const cacheKey = jwTitlesCacheKey({
    objectType, country, first, offset, sortBy, packages, genres, monetizationTypes, language, overfetch,
  })

  const cached = rankingsCache.get(cacheKey)
  if (cached && Date.now() - cached.timestamp < CACHE_TTL && (minFetchedAtMs === undefined || cached.timestamp >= minFetchedAtMs)) {
    // Strict never trusts a cached empty (legacy unvalidated [] must not
    // poison a strict snapshot as a successful empty).
    if (!strict || cached.data.length > 0) return cached.data
  }

  // Fase 4: hit L2 condivisa prima di breaker/upstream (stesse regole di L1).
  const shared = await readSharedRankings(cacheKey)
  if (
    shared &&
    (minFetchedAtMs === undefined || shared.timestamp >= minFetchedAtMs) &&
    (!strict || shared.data.length > 0)
  ) {
    return shared.data
  }

  // Join prima dell'ammissione (vedi getJWRankings).
  if (!jwTitlesInflight.has(cacheKey) && isCircuitOpen()) {
    if (strict) throw new Error(`JustWatch titles circuit open (${objectType})`)
    return []
  }

  // Inflight coalescing: same shared-transport rule as getJWRankings above.
  return joinJwInflight(jwTitlesInflight, cacheKey, signal, async (signal) => {
  // Come sopra: ownership del trial catturata in modo sincrono all'ammissione.
  const trial = justwatchBreaker.currentTrial()

  const filter: Record<string, unknown> = {
    objectTypes: [objectType],
  }
  if (packages && packages.length > 0) {
    filter.packages = packages
  }
  if (genres && genres.length > 0) {
    filter.genres = genres
  }
  if (monetizationTypes && monetizationTypes.length > 0) {
    filter.monetizationTypes = monetizationTypes
  }
  if (sortBy === "RELEASE_YEAR") {
    filter.releaseYear = { max: new Date().getFullYear() }
  }

  const requestSignal = combineAbortSignals(signal, JW_TIMEOUT_MS)
  let res: Response
  try {
    res = await timedFetch(JW_API, {
      method: "POST",
      headers: jwHeaders(),
      signal: requestSignal,
      body: JSON.stringify({
        operationName: "GetPopularTitles",
        query: GET_POPULAR_TITLES_QUERY,
        variables: {
          country,
          language: jwChartTitleLanguage(country, language),
          filter,
          first: overfetch ? Math.min(Math.max(first * 2, 20), 60) : first,
          sortBy,
          offset,
        },
      }),
    })
  } catch (err) {
    // Come getJWRankings: l'abort del chiamante non è un outage — restituisce
    // anche l'eventuale slot di trial half-open senza registrare esiti.
    if (signal?.aborted) {
      releaseCircuitTrial(trial)
      throw err
    }
    recordCircuitFailure()
    throw err
  }

  captureCookie(res.headers)

  if (!res.ok) {
    recordCircuitFailure(res.status)
    throw new Error(`JustWatch titles ${objectType} failed: ${res.status}`)
  }

  const json = await res.json().catch((e) => {
    recordCircuitFailure()
    throw e instanceof Error ? e : new Error(`JustWatch titles ${objectType} invalid JSON`)
  })
  if (json.errors && !usablePayload(json.data)) {
    recordCircuitFailure()
    throw new Error(`JustWatch titles ${objectType} GraphQL error: ${json.errors[0]?.message || "unknown"}`)
  }
  if (strict) {
    try {
      assertStrictJWTitlesShape(json, objectType)
    } catch (e) {
      recordCircuitFailure()
      throw e
    }
  }

  recordCircuitSuccess()

  const edges = await fixCrossedIds((json?.data?.popularTitles?.edges ?? []) as JWLooseEdge[], objectType, signal)
  const seenTmdb = new Set<number>()
  const result: JWRankEntry[] = []
  const today = new Date().toISOString().slice(0, 10)

  let rank = offset + 1
  for (const e of edges) {
    const tmdbId = Number(e?.node?.content?.externalIds?.tmdbId)
    const imdbId = e?.node?.content?.externalIds?.imdbId || null
    const title = e?.node?.content?.title || null
    const relDate = e?.node?.content?.originalReleaseDate

    if (sortBy === "RELEASE_YEAR" && relDate && relDate > today) {
      continue
    }

    if (!tmdbId || seenTmdb.has(tmdbId)) continue
    seenTmdb.add(tmdbId)
    result.push({ tmdbId, imdbId, rank, title })
    rank++
    if (result.length >= first) break
  }

  cacheRankingsResult(cacheKey, result)
  return result
  })
}

const TITLE_OFFERS_QUERY = `query GetTitleOffers($country: Country!, $language: Language!, $filter: TitleFilter) {
  popularTitles(country: $country, filter: $filter, first: 5) {
    edges {
      node {
        content(country: $country, language: $language) {
          title
          externalIds { tmdbId imdbId }
        }
        offers(country: $country, platform: WEB) {
          monetizationType
          presentationType
          videoTechnology
          audioTechnology
          availableTo
        }
      }
    }
  }
}`

export type JWQuality = "4K" | "FHD" | "SD"

export function resolveMaxQuality(presentationTypes: (string | null | undefined)[]): JWQuality | null {
  const types = presentationTypes.filter(Boolean).map((t) => String(t).toUpperCase())
  if (types.some((t) => t.includes("4K") || t.includes("UHD") || t.includes("2160") || t.includes("_4K"))) {
    return "4K"
  }
  if (types.some((t) => t.includes("HD") || t.includes("1080") || t.includes("720") || t.includes("_1080P") || t.includes("HD_1080"))) {
    return "FHD"
  }
  if (types.some((t) => t.includes("SD") || t.includes("480"))) {
    return "SD"
  }
  return null
}

/**
 * Formati A/V dalle offerte JW (`videoTechnology`/`audioTechnology`, unione su
 * tutte le offerte: alcune piattaforme lasciano i campi vuoti). Valori visti:
 * DOLBY_VISION, DOLBY_ATMOS, _5_POINT_1 (introspection chiusa → match per
 * sottostringa, i valori ignoti sono scartati). Ordine stabile = KNOWN order.
 */
export function resolveJWFormats(
  offers: ReadonlyArray<{ videoTechnology?: readonly (string | null)[] | null; audioTechnology?: readonly (string | null)[] | null }>,
): VideoFormat[] {
  const found = new Set<VideoFormat>()
  for (const o of offers) {
    for (const raw of [...(o.videoTechnology ?? []), ...(o.audioTechnology ?? [])]) {
      const t = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "")
      if (t.includes("DOLBYVISION")) found.add("dv")
      else if (t.includes("HDR10PLUS")) found.add("hdr10plus")
      else if (t.includes("HDR")) found.add("hdr")
      else if (t.includes("ATMOS")) found.add("atmos")
      else if (t.includes("IMAX")) found.add("imax")
    }
  }
  return (["dv", "hdr", "hdr10plus", "atmos", "imax"] as const).filter((f) => found.has(f))
}

/**
 * Data (YYYY-MM-DD) in cui il titolo lascia lo streaming incluso/gratuito:
 * la `availableTo` più vicina, non nel passato, tra le offerte FLATRATE/FREE/ADS.
 * Acquisto/noleggio non scadono per l'utente. Null se nessuna scadenza nota.
 */
export function resolveJWLeavingDate(
  offers: ReadonlyArray<{ monetizationType?: string | null; availableTo?: string | null }>,
  today: string = new Date().toISOString().slice(0, 10),
): string | null {
  let best: string | null = null
  let hasOpenEnded = false
  for (const o of offers) {
    const type = String(o.monetizationType ?? "").toUpperCase()
    if (type !== "FLATRATE" && type !== "FREE" && type !== "ADS") continue
    const to = typeof o.availableTo === "string" ? o.availableTo.slice(0, 10) : ""
    if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) { hasOpenEnded = true; continue }
    if (to < today) continue
    if (!best || to < best) best = to
  }
  // Una piattaforma senza scadenza nota tiene il titolo disponibile: non
  // dichiarare "in uscita" se c'è un'offerta streaming a tempo indeterminato.
  return hasOpenEnded ? null : best
}

const qualityCache = new Map<string, { data: JWQuality | null; formats: VideoFormat[]; leavingOn: string | null; timestamp: number }>()

export interface JWTitleQualityResult {
  readonly quality: JWQuality | null
  /** Formati A/V live (vuoto se ignoti o nessuna offerta li dichiara). */
  readonly formats: VideoFormat[]
  /** Scadenza più vicina dello streaming (YYYY-MM-DD), solo se nota e senza offerte aperte. */
  readonly leavingOn?: string
  /** False quando il null NON è un miss genuino: breaker aperto o fallimento
   *  di trasporto (ingoiato da fetchTitleOffersShared). Il chiamante decide
   *  il TTL effimero invece di cachare a lungo un degradato. */
  readonly ok: boolean
}

export async function getJWTitleQuality(
  tmdbId: number,
  objectType: "MOVIE" | "SHOW",
  searchTitle?: string | null,
  country = "IT",
  signal?: AbortSignal,
  language = "it-IT",
): Promise<JWQuality | null> {
  return (await getJWTitleQualityResult(tmdbId, objectType, searchTitle, country, signal, language)).quality
}

export async function getJWTitleQualityResult(
  tmdbId: number,
  objectType: "MOVIE" | "SHOW",
  searchTitle?: string | null,
  country = "IT",
  signal?: AbortSignal,
  language = "it-IT",
): Promise<JWTitleQualityResult> {
  const cacheKey = `${objectType}:${country}:${tmdbId}`
  const cached = qualityCache.get(cacheKey)
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return { quality: cached.data, formats: cached.formats, ...(cached.leavingOn ? { leavingOn: cached.leavingOn } : {}), ok: true }
  }

  const filter: Record<string, unknown> = {
    objectTypes: [objectType],
  }
  if (searchTitle) {
    filter.searchQuery = searchTitle
  }

  // Transport ownership BEFORE admission: when an identical GetTitleOffers is
  // already in flight, join it without admitting a half-open trial. Admitting
  // first would orphan the token (fetchTitleOffersShared returns the existing
  // promise and discards the new token) while the live transport still holds
  // the older token — the older abort then cannot release the joined trial
  // and the breaker wedges. Joiners hold null (never the trial), so their
  // abort is a safe no-op and only the executor records the outcome.
  const joined = titleOffersInflight.has(titleOffersInflightKey(country, language, filter))
  let trial: number | null = null
  if (!joined) {
    if (isCircuitOpen()) {
      return { quality: null, formats: [], ok: false }
    }
    trial = justwatchBreaker.currentTrial()
  }

  const payload = await fetchTitleOffersShared(country, language, filter, signal, trial)
  // Payload null = fallimento di trasporto (non miss genuina): ok=false così
  // il chiamante applica TTL effimero invece di congelare il degradato.
  // (hasJWOffers sotto resta fail-open a null: semantica invariata.)
  if (!payload) return { quality: null, formats: [], ok: false }
  {
    const edges = payload.edges

    let matchedNode = null
    for (const e of edges) {
      const edge = e as { node?: { content?: { externalIds?: { tmdbId?: unknown } } } }
      const edgeTmdbId = Number(edge?.node?.content?.externalIds?.tmdbId)
      if (edgeTmdbId === tmdbId) {
        matchedNode = (edge as { node?: unknown }).node
        break
      }
    }
    if (!matchedNode && searchTitle && edges.length > 0) {
      matchedNode = (edges[0] as { node?: unknown }).node
    }

    type Offer = { presentationType?: string; monetizationType?: string | null; availableTo?: string | null; videoTechnology?: string[] | null; audioTechnology?: string[] | null }
    const node = matchedNode as { offers?: Offer[] } | null
    // I dischi non dicono nulla sulla qualità in streaming (`BLURAY_4K` darebbe "4K").
    const offers = (node?.offers || []).filter((o) => !isDiscOffer(o))
    const presTypes = offers.map((o) => o.presentationType)
    const maxQ = resolveMaxQuality(presTypes)
    const formats = resolveJWFormats(offers)
    const leavingOn = resolveJWLeavingDate(offers)

    if (qualityCache.size >= CACHE_MAX) qualityCache.delete(qualityCache.keys().next().value!)
    qualityCache.set(cacheKey, { data: maxQ, formats, leavingOn, timestamp: Date.now() })
    return { quality: maxQ, formats, ...(leavingOn ? { leavingOn } : {}), ok: true }
  }
}

const availabilityCache = new Map<string, { data: boolean | null; timestamp: number }>()

interface TitleOffersPayload {
  readonly edges: Array<unknown>
}

// Dedup in-flight delle POST GetTitleOffers identiche (quality + availability
// sullo stesso titolo): una sola rete, N waiter. Stesso pattern di tmdb.ts —
// signal/timeout valgono per la PRIMA richiesta (quella che esegue il fetch);
// gli altri ricevono lo stesso esito, fail-open a null come oggi su errore.
// Le due cache per-risultato (quality/availability) e i parser restano
// invariati: cambia solo il trasporto condiviso, mai la semantica.
const titleOffersInflight = new Map<string, Flight<TitleOffersPayload | null>>()

function titleOffersInflightKey(
  country: string,
  language: string,
  filter: Record<string, unknown>,
): string {
  // Same normalization as the transport: offers are localized facts and
  // require a real country, so GLOBAL shares the US flight.
  const normalized = country === GLOBAL_REGION_CODE ? "US" : country
  return `${normalized}|${language}|${JSON.stringify(filter)}`
}

async function fetchTitleOffersShared(
  country: string,
  language: string,
  filter: Record<string, unknown>,
  signal?: AbortSignal,
  trial: number | null = null,
): Promise<TitleOffersPayload | null> {
  const key = titleOffersInflightKey(country, language, filter)
  // Offers are localized facts, not chart ranks, and require a real country.
  if (country === GLOBAL_REGION_CODE) country = "US"
  // Mai reject (null su errore/abort): il waiter che esce sul proprio signal
  // riceve null come l'owner cancellato.
  return joinFlight(titleOffersInflight, key, signal, JW_TIMEOUT_MS, async (signal): Promise<TitleOffersPayload | null> => {
    try {
      const res = await timedFetch(JW_API, {
        method: "POST",
        headers: jwHeaders(),
        signal: combineAbortSignals(signal, JW_TIMEOUT_MS),
        body: JSON.stringify({
          operationName: "GetTitleOffers",
          query: TITLE_OFFERS_QUERY,
          variables: {
            country,
            language,
            filter,
          },
        }),
      })
      captureCookie(res.headers)
      if (!res.ok) {
        recordCircuitFailure(res.status)
        return null
      }
      const json = await res.json()
      if (json.errors && !usablePayload(json.data)) {
        recordCircuitFailure()
        return null
      }
      recordCircuitSuccess()
      return { edges: json?.data?.popularTitles?.edges || [] }
    } catch {
      // Cancellazione del chiamante (deadline render già scattata): non è un
      // outage del provider — mai a carico del breaker condiviso. Se era il
      // trial half-open ammesso, lo slot viene restituito senza esito così un
      // trial cancellato non wedgia il breaker. Resta failure il timeout
      // interno (signal esterno non abortito) e ogni errore HTTP/rete.
      // Solo il proprietario del trial live lo restituisce: token null
      // (ammesso da chiuso) o stantio (trial superato da un nuovo trip) = no-op.
      if (signal?.aborted) releaseCircuitTrial(trial)
      else recordCircuitFailure()
      return null
    }
  }).catch(() => null)
}

/**
 * True se il titolo ha almeno un'offerta streaming/digitale (noleggio,
 * acquisto o abbonamento) nel paese dato, false se nessuna, null se il dato
 * è ignoto (errore fetch o titolo non trovato). Riusa `TITLE_OFFERS_QUERY`:
 * la presenza di offerte — non il loro tipo — è il segnale di disponibilità.
 * Solo film: le serie seguono la first_air_date, già coperta altrove.
 */
export async function hasJWOffers(
  tmdbId: number,
  objectType: "MOVIE" | "SHOW",
  searchTitle?: string | null,
  country = "IT",
  signal?: AbortSignal,
  language = "it-IT",
): Promise<boolean | null> {
  const cacheKey = `avail:${objectType}:${country}:${tmdbId}`
  const cached = availabilityCache.get(cacheKey)
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.data
  }

  const filter: Record<string, unknown> = {
    objectTypes: [objectType],
  }
  if (searchTitle) {
    filter.searchQuery = searchTitle
  }

  // Same transport-ownership rule as quality above: join a live identical
  // flight without admitting a trial, so a joined waiter never orphans one.
  const joined = titleOffersInflight.has(titleOffersInflightKey(country, language, filter))
  let trial: number | null = null
  if (!joined) {
    if (isCircuitOpen()) {
      return null
    }
    trial = justwatchBreaker.currentTrial()
  }

  const payload = await fetchTitleOffersShared(country, language, filter, signal, trial)
  if (!payload) return null
  {
    const edges = payload.edges

    let matchedNode: unknown = null
    for (const e of edges) {
      const edge = e as { node?: { content?: { externalIds?: { tmdbId?: unknown } } } }
      const edgeTmdbId = Number(edge?.node?.content?.externalIds?.tmdbId)
      if (edgeTmdbId === tmdbId) {
        matchedNode = edge.node
        break
      }
    }
    // Titolo non trovato tra i risultati: disponibilità ignota, mai false
    // (un miss non è una prova di assenza).
    if (!matchedNode) return null

    const node = matchedNode as { offers?: Array<{ presentationType?: string; monetizationType?: string | null }> }
    const offers = (node?.offers || []) as Array<{ presentationType?: string; monetizationType?: string | null }>
    // Solo offerte digitali: CINEMA (biglietti) non è disponibilità
    // digitale/streaming (vedi hasDigitalOffer in pre-release.ts).
    const available = hasDigitalOffer(offers)

    if (availabilityCache.size >= CACHE_MAX) availabilityCache.delete(availabilityCache.keys().next().value!)
    availabilityCache.set(cacheKey, { data: available, timestamp: Date.now() })
    return available
  }
}

/** Solo per i test: svuota la cache condivisa delle classifiche e qualità JustWatch, cookie e circuit breaker. */
/**
 * Chiamata GraphQL generica con lo stesso transport (header, cookie, circuit
 * breaker, timeout) delle chart: usata dai cataloghi dinamici. Lancia su
 * outage/errore (mai `[]` fasullo); il chiamante decide la degradazione.
 */
export async function jwGraphql<T = unknown>(
  operationName: string,
  query: string,
  variables: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs: number = JW_TIMEOUT_MS,
): Promise<T> {
  if (isCircuitOpen()) throw new Error(`JustWatch circuit open (${operationName})`)
  const trial = justwatchBreaker.currentTrial()
  let res: Response
  try {
    res = await timedFetch(JW_API, {
      method: "POST",
      headers: jwHeaders(),
      signal: combineAbortSignals(signal, timeoutMs),
      body: JSON.stringify({ operationName, query, variables }),
    })
  } catch (err) {
    if (signal?.aborted) {
      releaseCircuitTrial(trial)
      throw err
    }
    recordCircuitFailure()
    throw err
  }
  captureCookie(res.headers)
  if (!res.ok) {
    recordCircuitFailure(res.status)
    throw new Error(`JustWatch ${operationName} failed: ${res.status}`)
  }
  const json = await res.json().catch((e) => {
    recordCircuitFailure()
    throw e instanceof Error ? e : new Error(`JustWatch ${operationName} invalid JSON`)
  })
  if (json?.errors && !json?.data) {
    recordCircuitFailure()
    throw new Error(`JustWatch ${operationName} GraphQL error: ${json.errors[0]?.message || "unknown"}`)
  }
  recordCircuitSuccess()
  return json.data as T
}

// Voto IMDb via JustWatch `scoring` (fallback keyless dopo Cinemeta). Ricerca
// per titolo (searchQuery per id `tt…` non risolve) e match STRETTO per id
// esterno: mai il primo risultato, altrimenti un voto altrui finisce sul badge.
// Country/lingua fissi: lo score è globale e il match è per id, non per mercato.
const TITLE_IMDB_SCORE_QUERY = `query GetTitleImdbScore($filter: TitleFilter) {
  popularTitles(country: "US", filter: $filter, first: 5) {
    edges {
      node {
        content(country: "US", language: "en") {
          externalIds { tmdbId imdbId }
          scoring { imdbScore imdbVotes }
        }
      }
    }
  }
}`

export interface JWImdbScore {
  readonly score: number
  /** Numero di voti IMDb quando JW lo fornisce, altrimenti null. */
  readonly votes: number | null
}

const imdbScoreCache = new Map<string, { data: JWImdbScore | null; timestamp: number; ttl: number }>()
const imdbScoreInflight = new Map<string, Flight<JWImdbScore | null>>()
const IMDB_SCORE_NULL_TTL_MS = 60_000

/** Solo per i test/telemetria: parse puro del nodo JW → score valido o null. */
export function parseJWImdbScore(scoring: unknown): JWImdbScore | null {
  const s = scoring as { imdbScore?: unknown; imdbVotes?: unknown } | null | undefined
  const raw = typeof s?.imdbScore === "number" ? s.imdbScore : NaN
  if (!Number.isFinite(raw) || raw <= 0 || raw > 10) return null
  const v = typeof s?.imdbVotes === "number" && Number.isFinite(s.imdbVotes) && s.imdbVotes >= 0 ? Math.round(s.imdbVotes) : null
  return { score: Math.round(raw * 10) / 10, votes: v }
}

/**
 * Voto IMDb (0-10) da JustWatch per un titolo già identificato. Richiede il
 * titolo per la ricerca e almeno un id (imdb/tmdb) per il match stretto.
 * Null su miss, breaker aperto o errore (mai throw): il chiamante prosegue
 * col fallback successivo. Errori/abort non vengono cachati.
 */
export async function getJWImdbScore(args: {
  imdbId?: string | null
  tmdbId?: number | null
  objectType: "MOVIE" | "SHOW"
  searchTitle?: string | null
  signal?: AbortSignal
}): Promise<JWImdbScore | null> {
  const imdbId = args.imdbId ? args.imdbId.toLowerCase() : null
  const tmdbId = typeof args.tmdbId === "number" && Number.isInteger(args.tmdbId) && args.tmdbId > 0 ? args.tmdbId : null
  const title = args.searchTitle?.trim()
  if (!title || (!imdbId && tmdbId === null)) return null

  const cacheKey = `${args.objectType}:${imdbId ?? ""}:${tmdbId ?? ""}`
  const cached = imdbScoreCache.get(cacheKey)
  if (cached && Date.now() - cached.timestamp < cached.ttl) return cached.data
  // Nessuna ammissione qui: `peekOpen` è read-only, l'ammissione del trial
  // half-open spetta solo a `jwGraphql` (che lo esegue e registra l'esito).
  // Ammettere qui e poi lanciare in jwGraphql, o uscire per abort, lascerebbe
  // il trial orfano e il breaker wedged.
  if (args.signal?.aborted) return null
  if (justwatchBreaker.peekOpen()) return null

  return joinFlight(imdbScoreInflight, cacheKey, args.signal, JW_TIMEOUT_MS, async (signal): Promise<JWImdbScore | null> => {
    try {
      const data = await jwGraphql<{ popularTitles?: { edges?: unknown[] } }>(
        "GetTitleImdbScore",
        TITLE_IMDB_SCORE_QUERY,
        { filter: { objectTypes: [args.objectType], searchQuery: title } },
        signal,
      )
      let found: JWImdbScore | null = null
      for (const e of data?.popularTitles?.edges ?? []) {
        const content = (e as { node?: { content?: { externalIds?: { imdbId?: unknown; tmdbId?: unknown }; scoring?: unknown } } })?.node?.content
        const edgeImdb = typeof content?.externalIds?.imdbId === "string" ? content.externalIds.imdbId.toLowerCase() : null
        const edgeTmdb = Number(content?.externalIds?.tmdbId)
        if ((imdbId && edgeImdb === imdbId) || (tmdbId !== null && edgeTmdb === tmdbId)) {
          found = parseJWImdbScore(content?.scoring)
          break
        }
      }
      if (imdbScoreCache.size >= CACHE_MAX) imdbScoreCache.delete(imdbScoreCache.keys().next().value!)
      imdbScoreCache.set(cacheKey, { data: found, timestamp: Date.now(), ttl: found ? CACHE_TTL : IMDB_SCORE_NULL_TTL_MS })
      return found
    } catch {
      return null
    }
  }).catch(() => null)
}

export function __resetJWRankingsCache(): void {
  imdbScoreCache.clear()
  imdbScoreInflight.clear()
  rankingsCache.clear()
  qualityCache.clear()
  availabilityCache.clear()
  titleOffersInflight.clear()
  jwRankingsInflight.clear()
  jwTitlesInflight.clear()
  ddCookie = null
  justwatchBreaker.reset()
}
