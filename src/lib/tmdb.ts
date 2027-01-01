import { isTaiwanTitleLang, taiwanTitleText } from "./title-language"
import { localizeTaiwanGenreList } from "./genre-normalize"
import { z } from "zod"
import { createHash } from "node:crypto"
import { createLogger } from "@/lib/logger"
import { envWithFallback } from "@/lib/env-compat"
import { isMultiUserEnabled } from "@/lib/user-auth"
import { combineAbortSignals, raceWithAbort, signalAbortReason } from "./abort-signal"
import { timedFetch } from "./outbound-stats"
import { cacheGetSharedUpstream, cacheSetSharedUpstream } from "./cache"

const log = createLogger("tmdb")

// ── Validazione runtime delle risposte TMDB ─────────────────────────────
// TMDB v3 è un contratto stabile ma NON viziato: i cast `data as X` ciechi
// fanno sì che un cambio di forma della risposta propaghi undefined/garbage
// in silenzio. Questi schemi validano SOLO i campi strutturali usati dal
// codice (quelli che, se mancanti/cambiati di tipo, romperebbero la logica)
// e passano attraverso tutto il resto (passthrough): l'intera risposta viene
// preservata, ma un cambio di contratto reale emerge come errore descrittivo
// nei percorsi try/catch già previsti — non più spazzatura silenziosa.
//
// Il catching dei campi è intenzionalmente permissivo: TMDB omette campi
// a seconda del tipo (`title` solo sui film, `name` solo sulle serie, nessun
// `media_type` su /popular e /trending, ecc.). Gli schemi devono accettare
// BOTH la forma reale E quella del mock server e2e (e2e/mock-server.mjs).

const tmdbMediaItemSchema = z.object({
  id: z.number().int().positive(),
  media_type: z.string().optional(),
  title: z.string().optional(),
  name: z.string().optional(),
  poster_path: z.string().nullable().optional(),
  release_date: z.string().nullable().optional(),
  first_air_date: z.string().nullable().optional(),
  // Campi extra presenti nei payload di search/trending/credits (TMDB li
  // omette a seconda dell'endpoint): servono alle righe di catalogo/ricerca
  // (rating, backdrop, trama, generi — vedi catalog-handler).
  vote_average: z.number().nullable().optional(),
  backdrop_path: z.string().nullable().optional(),
  overview: z.string().nullable().optional(),
  genre_ids: z.array(z.number()).optional(),
}).passthrough()

const tmdbSearchResponseSchema = z.object({
  results: z.array(tmdbMediaItemSchema).default([]),
  page: z.number().optional(),
  total_pages: z.number().optional(),
  total_results: z.number().optional(),
}).passthrough()

const tmdbTrendingResponseSchema = z.object({
  results: z.array(tmdbMediaItemSchema).default([]),
  page: z.number().optional(),
  total_pages: z.number().optional(),
  total_results: z.number().optional(),
}).passthrough()

const tmdbImageSchema = z.object({
  file_path: z.string(),
  aspect_ratio: z.number().optional(),
  height: z.number().optional(),
  width: z.number().optional(),
  iso_639_1: z.string().nullable().optional(),
  iso_3166_1: z.string().nullable().optional(),
  vote_average: z.number().optional(),
  vote_count: z.number().optional(),
}).passthrough()

const tmdbImagesResponseSchema = z.object({
  id: z.number().int().positive(),
  backdrops: z.array(tmdbImageSchema).default([]),
  posters: z.array(tmdbImageSchema).default([]),
  logos: z.array(tmdbImageSchema).default([]),
}).passthrough()

// Still di un singolo episodio (`/tv/{id}/season/{n}/episode/{e}/images`).
// Contratto TMDB: `still` sempre con file_path + dimensioni reali; i campi di
// voto sono opzionali e il resto passa attraverso.
const tmdbEpisodeImageSchema = z.object({
  file_path: z.string(),
  width: z.number(),
  height: z.number(),
  aspect_ratio: z.number().optional(),
  iso_639_1: z.string().nullable().optional(),
  vote_average: z.number().optional(),
  vote_count: z.number().optional(),
}).passthrough()

const tmdbEpisodeImagesResponseSchema = z.object({
  // TMDB restituisce l'id della serie (o dell'episodio, a seconda della
  // versione API): non è un'ancora necessaria al rendering, quindi opzionale.
  id: z.number().int().positive().optional(),
  stills: z.array(tmdbEpisodeImageSchema).default([]),
}).passthrough()

const tmdbExternalIdsSchema = z.object({
  id: z.number().int().positive(),
  imdb_id: z.string().nullable().optional(),
  tvdb_id: z.number().nullable().optional(),
  wikidata_id: z.string().nullable().optional(),
}).passthrough()

const tmdbKeywordItemSchema = z.object({
  id: z.number().int(),
  name: z.string(),
}).passthrough()

const tmdbKeywordsResponseSchema = z.object({
  id: z.number().int().positive().optional(),
  keywords: z.array(tmdbKeywordItemSchema).default([]),
  results: z.array(tmdbKeywordItemSchema).optional(),
}).passthrough()

const tmdbCompanySchema = z.object({
  id: z.number().int().optional(),
  name: z.string().optional(),
  logo_path: z.string().nullable().optional(),
  origin_country: z.string().optional(),
}).passthrough()

const tmdbGenreSchema = z.object({
  id: z.number().int(),
  name: z.string(),
}).passthrough()

const tmdbGenreListResponseSchema = z.object({
  genres: z.array(tmdbGenreSchema).default([]),
}).passthrough()

const tmdbEpisodeSchema = z.object({
  id: z.number().int(),
  episode_number: z.number().optional(),
  season_number: z.number().optional(),
  name: z.string().nullable().optional(),
  overview: z.string().nullable().optional(),
  still_path: z.string().nullable().optional(),
  air_date: z.string().nullable().optional(),
}).passthrough()

const tmdbSeasonDetailsSchema = z.object({
  id: z.number().int().positive(),
  season_number: z.number().optional(),
  name: z.string().optional(),
  overview: z.string().nullable().optional(),
  episodes: z.array(tmdbEpisodeSchema).default([]),
}).passthrough()

// Dettagli di UN episodio (`/tv/{id}/season/{s}/episode/{e}`). Payload minimo
// usato dalle miniature: serve solo il voto reale dell'episodio (il voto della
// serie non è il dato giusto per una thumbnail di puntata). `vote_average` può
// mancare o essere 0 su episodi non votati: il chiamante deve degradare senza
// pill, mai alla media della serie.
const tmdbEpisodeDetailsSchema = z.object({
  id: z.number().int(),
  episode_number: z.number().optional(),
  season_number: z.number().optional(),
  name: z.string().nullable().optional(),
  vote_average: z.number().nullable().optional(),
  vote_count: z.number().optional(),
}).passthrough()

const tmdbEpisodeGroupItemSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  order: z.number().optional(),
  description: z.string().optional(),
}).passthrough()

const tmdbEpisodeGroupsResponseSchema = z.object({
  results: z.array(tmdbEpisodeGroupItemSchema).default([]),
}).passthrough()

// I dettagli sono il payload più ricco: la maggior parte dei campi è opzionale
// e varia per tipo di contenuto (film vs serie). `id` resta l'ancora
// obbligatoria; tutto il resto passa attraverso.
const tmdbDetailsSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().nullable().optional(),
  name: z.string().nullable().optional(),
  overview: z.string().nullable().optional(),
  tagline: z.string().nullable().optional(),
  backdrop_path: z.string().nullable().optional(),
  poster_path: z.string().nullable().optional(),
  genres: z.array(tmdbGenreSchema).optional(),
  vote_average: z.number().optional(),
  vote_count: z.number().optional(),
  runtime: z.number().optional(),
  episode_run_time: z.array(z.number()).optional(),
  type: z.string().optional(),
  status: z.string().optional(),
  release_date: z.string().nullable().optional(),
  first_air_date: z.string().nullable().optional(),
  last_air_date: z.string().nullable().optional(),
  original_language: z.string().optional(),
  networks: z.array(tmdbCompanySchema).optional(),
  production_companies: z.array(tmdbCompanySchema).optional(),
  production_countries: z.array(z.object({ name: z.string().optional() }).passthrough()).optional(),
  created_by: z.array(z.object({ name: z.string().optional() }).passthrough()).optional(),
}).passthrough()

// Stessa cosa per i gruppi di episodi: struttura annidata, tutto opzionale
// tranne l'ancora `id`.
const tmdbEpisodeGroupDetailsSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  description: z.string().optional(),
  group_count: z.number().optional(),
  groups: z.array(z.object({
    id: z.string(),
    name: z.string().optional(),
    order: z.number().optional(),
    episodes: z.array(tmdbEpisodeSchema).default([]),
  }).passthrough()).default([]),
}).passthrough()

const tmdbFindResponseSchema = z.object({
  movie_results: z.array(z.object({ id: z.number().int().positive() }).passthrough()).default([]),
  tv_results: z.array(z.object({ id: z.number().int().positive() }).passthrough()).default([]),
}).passthrough()

const tmdbPersonSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  popularity: z.number().optional(),
  profile_path: z.string().nullable().optional(),
  known_for: z.array(z.object({
    id: z.number().int().positive(),
    media_type: z.string().optional(),
    vote_count: z.number().optional(),
  }).passthrough()).optional(),
}).passthrough()

const tmdbPersonSearchResponseSchema = z.object({
  results: z.array(tmdbPersonSchema).default([]),
  page: z.number().optional(),
  total_pages: z.number().optional(),
  total_results: z.number().optional(),
}).passthrough()

const tmdbPersonCreditsSchema = z.object({
  id: z.number().int().positive(),
  cast: z.array(tmdbMediaItemSchema).default([]),
  crew: z.array(tmdbMediaItemSchema).default([]),
}).passthrough()

/**
 * Valida una risposta TMDB con lo schema dato. Su successo restituisce la
 * risposta (i campi conosciuti tipizzati, il resto passthrough). Su fallimento
 * logga un warning COL nome dell'endpoint e i path dei problemi (mai dati o
 * chiavi API) e lancia un errore descrittivo: i chiamanti hanno già try/catch
 * o `.catch()` per gli errori TMDB, quindi degradano con grazia — ma il cambio
 * di contratto non passa più inosservato.
 */
function parseTmdb<T>(endpoint: string, schema: z.ZodType<unknown>, data: unknown): T {
  const parsed = schema.safeParse(data)
  if (!parsed.success) {
    const problems = parsed.error.issues.slice(0, 5).map((i) => i.path.join(".") || "(root)").join(", ")
    log.warn(`TMDB ${endpoint}: risposta non conforme allo schema — contratto cambiato?`, { problems })
    throw new Error(`TMDB ${endpoint}: risposta inattesa dal provider (${problems})`)
  }
  return parsed.data as T
}

// Base URL sovrascrivibili via env: usate dai test E2E per puntare al mock
// server locale (e2e/mock-server.mjs) senza chiave TMDB reale.
// Esportata (finding 14): imdb-resolver.ts la usa invece di hardcodare la URL.
export const TMDB_BASE_URL = process.env.TMDB_BASE_URL || "https://api.themoviedb.org/3"
const TMDB_BASE = TMDB_BASE_URL
const IMG_BASE = process.env.TMDB_IMG_URL || "https://image.tmdb.org/t/p"

const fetchCache = new Map<string, { data: unknown; timestamp: number; ttlMs?: number }>()
const CACHE_TTL = 5 * 60 * 1000

/**
 * Details (`/movie/{id}`, `/tv/{id}`) get an ADAPTIVE lifetime instead of the
 * flat 5 minutes: up to 24h when nothing is imminent, short when the title is
 * unreleased/recent/undated, and never past the day a date-driven fact flips
 * (release, first air, next episode). Other endpoints: see tmdbCacheTtlMs.
 */
const DETAILS_PATH = /^\/(movie|tv)\/\d+(\?|$)/
const DETAILS_MAX_TTL = 24 * 60 * 60 * 1000
const DETAILS_MIN_TTL = 60 * 1000
const DETAILS_STALE_NEXT_RETRY = 6 * 60 * 60 * 1000
const DETAILS_RECENT_MS = 14 * 24 * 60 * 60 * 1000

function localDayStartMs(value: unknown): number | null {
  if (typeof value !== "string") return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!m) return null
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3])
  const date = new Date(y, mo - 1, d)
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date.getTime() : null
}

/** Cache lifetime (ms) of a TMDB details body; pure, exported for tests. */
export function detailsCacheTtlMs(data: unknown, mediaType: "movie" | "tv", now: number = Date.now()): number {
  if (!data || typeof data !== "object") return CACHE_TTL
  const d = data as { release_date?: unknown; first_air_date?: unknown; next_episode_to_air?: { air_date?: unknown } | null }
  let ttl = DETAILS_MAX_TTL
  const date = localDayStartMs(mediaType === "movie" ? d.release_date : d.first_air_date)
  if (date === null) return CACHE_TTL
  if (date > now) ttl = Math.min(ttl, date - now)
  else if (now - date < DETAILS_RECENT_MS) return CACHE_TTL
  if (mediaType === "tv") {
    const next = localDayStartMs(d.next_episode_to_air?.air_date)
    if (next !== null) {
      // Valid through its own day; once past, TMDB is lagging: retry sooner.
      ttl = Math.min(ttl, next + 24 * 60 * 60 * 1000 > now ? next + 24 * 60 * 60 * 1000 - now : DETAILS_STALE_NEXT_RETRY)
    }
  }
  return Math.max(DETAILS_MIN_TTL, ttl)
}

const STABLE_PATH = /^\/(?:movie|tv)\/\d+\/(keywords|content_ratings|release_dates)(?:\?|$)/
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Cache lifetime (ms) of any TMDB body. Facts that rarely change live longer:
 * keywords 7 days, age ratings 24h (new shows gain countries over time),
 * release dates 24h once the movie is over a year old with nothing scheduled.
 * Empty answers, recent movies and every other endpoint keep CACHE_TTL.
 */
export function tmdbCacheTtlMs(path: string, data: unknown, now: number = Date.now()): number {
  const details = DETAILS_PATH.exec(path)
  if (details) return detailsCacheTtlMs(data, details[1] as "movie" | "tv", now)
  const kind = STABLE_PATH.exec(path)?.[1]
  if (!kind || !data || typeof data !== "object") return CACHE_TTL
  const body = data as { keywords?: unknown; results?: unknown }
  const rows = [body.keywords, body.results].find((v): v is unknown[] => Array.isArray(v) && v.length > 0)
  if (!rows) return CACHE_TTL
  if (kind === "keywords") return 7 * DAY_MS
  if (kind === "content_ratings") return DAY_MS
  const dates = (rows as { release_dates?: { release_date?: unknown }[] }[])
    .flatMap((r) => r?.release_dates ?? [])
    .map((r) => Date.parse(String(r?.release_date)))
    .filter(Number.isFinite)
  const settled = dates.length > 0 && Math.min(...dates) < now - 365 * DAY_MS && Math.max(...dates) <= now
  return settled ? DAY_MS : CACHE_TTL
}
/**
 * Cold-catalog enlargement (H4, capacity only): 500 entries thrash when cold
 * catalogs fan out across regions/languages/users on the shared layer (each
 * cold 20-row catalog is ~60 details/images/external_ids entries before the
 * 5min TTL even matters). 2500 small entries stay a few MB. The 5min TTL is
 * intentionally unchanged except where tmdbCacheTtlMs says otherwise — catalog/chart tests pin short-TTL refetch
 * semantics on this layer, and body freshness stays owned by the catalog
 * (1h) and chart-cycle TTLs above it.
 */
const CACHE_MAX = 2500

export type ApiKeyKind = "tmdb" | "mdblist" | "tvdb" | "simkl" | "fanart" | "omdb"
export type ApiKeySource = "header" | "query" | "namespace" | "instance" | "env" | "none"

export interface ResolvedApiKey {
  key: string | undefined
  source: ApiKeySource
}

export interface ResolvedUserApiKeys {
  tmdb: ResolvedApiKey
  mdblist: ResolvedApiKey
  tvdb: ResolvedApiKey
  simkl: ResolvedApiKey
  fanart: ResolvedApiKey
  omdb: ResolvedApiKey
}

type KeyRequest = {
  headers: Headers | { get: (name: string) => string | null }
  nextUrl?: { searchParams: URLSearchParams }
  url?: string
}

function searchParamsOf(req: KeyRequest): URLSearchParams | undefined {
  if (req.nextUrl?.searchParams) return req.nextUrl.searchParams
  if (req.url) {
    try {
      return new URL(req.url, "http://localhost").searchParams
    } catch {
      return undefined
    }
  }
  return undefined
}

/**
 * Chiave API effettiva per kind (multi-user):
 * esplicita della richiesta > namespace utente (solo con `userId`) > chiavi
 * d'istanza salvate (store dedicato, cifrate a riposo) > env globale
 * d'istanza (opt-in). Con `userId` null le due sorgenti d'istanza si
 * applicano in quest'ordine; con `userId` presente vincono namespace e
 * richiesta esplicita.
 *
 * Su istanza pubblica multi-user (flag ON) i fallback d'istanza (store E env)
 * sono DISABILITATI solo per le richieste scoped (`userId` presente):
 * altrimenti ogni `?u=` senza chiave brucia la quota dell'operatore
 * (open-proxy sulla chiave d'istanza). Le richieste globali senza uuid
 * tengono i fallback storici; opt-in esplicito con
 * `PICTORIUM_MULTI_USER_ALLOW_ENV_FALLBACK=1` per gli operatori che li
 * vogliono anche sugli scoped. Con flag OFF tutto è byte-identico a oggi.
 *
 * - tmdb: header `x-api-key` > query `api_key` > namespace.tmdb > istanza > env TMDB.
 * - mdblist: query `mdblist_key` > header `x-mdblist-key` > namespace.mdblist > istanza > env MDBLIST.
 * - tvdb: header `x-tvdb-key` > query `tvdb_key` > namespace.tvdb > istanza > env TVDB.
 * - simkl: query `simkl_key` > header `x-simkl-key`/`simkl-api-key` > namespace.simkl > istanza > env SIMKL_CLIENT_ID/SIMKL_API_KEY.
 * - fanart: query `fanart_key` > header `x-fanart-key` > namespace.fanart > istanza > env FANART (chiave progetto: spazio vince sull'istanza).
 * - omdb: query `omdb_key` > header `x-omdb-key` > namespace.omdb > istanza > env OMDB_KEY/OMDB_API_KEY.
 */
export async function resolveUserApiKeys(
  req: KeyRequest,
  userId: string | null | undefined,
): Promise<ResolvedUserApiKeys> {
  const out: ResolvedUserApiKeys = {
    tmdb: { key: undefined, source: "none" },
    mdblist: { key: undefined, source: "none" },
    tvdb: { key: undefined, source: "none" },
    simkl: { key: undefined, source: "none" },
    fanart: { key: undefined, source: "none" },
    omdb: { key: undefined, source: "none" },
  }
  // 1. Richiesta esplicita (ogni kind indipendente: l'header TMDB non deve
  // oscurare le query mdblist_key/tvdb_key/simkl_key).
  const headerTmdb = req.headers.get("x-api-key")
  if (headerTmdb) out.tmdb = { key: headerTmdb, source: "header" }
  const sp = searchParamsOf(req)
  if (!out.tmdb.key) {
    const queryTmdb = sp?.get("api_key")
    if (queryTmdb) out.tmdb = { key: queryTmdb, source: "query" }
  }
  const queryMdblist = sp?.get("mdblist_key")
  if (queryMdblist) out.mdblist = { key: queryMdblist, source: "query" }
  else {
    const headerMdblist = req.headers.get("x-mdblist-key")
    if (headerMdblist) out.mdblist = { key: headerMdblist, source: "header" }
  }
  const queryTvdb = sp?.get("tvdb_key")
  if (queryTvdb) out.tvdb = { key: queryTvdb, source: "query" }
  else {
    const headerTvdb = req.headers.get("x-tvdb-key")
    if (headerTvdb) out.tvdb = { key: headerTvdb, source: "header" }
  }
  const querySimkl = sp?.get("simkl_key")
  if (querySimkl) out.simkl = { key: querySimkl, source: "query" }
  else {
    const headerSimkl = req.headers.get("x-simkl-key") || req.headers.get("simkl-api-key")
    if (headerSimkl) out.simkl = { key: headerSimkl, source: "header" }
  }
  const queryFanart = sp?.get("fanart_key")
  if (queryFanart) out.fanart = { key: queryFanart, source: "query" }
  else {
    const headerFanart = req.headers.get("x-fanart-key")
    if (headerFanart) out.fanart = { key: headerFanart, source: "header" }
  }
  const queryOmdb = sp?.get("omdb_key")
  if (queryOmdb) out.omdb = { key: queryOmdb, source: "query" }
  else {
    const headerOmdb = req.headers.get("x-omdb-key")
    if (headerOmdb) out.omdb = { key: headerOmdb, source: "header" }
  }
  // 2. Namespace utente (una sola lettura per tutte le kind).
  if (userId && (!out.tmdb.key || !out.mdblist.key || !out.tvdb.key || !out.simkl.key || !out.fanart.key || !out.omdb.key)) {
    try {
      const { getUserKeys } = await import("@/lib/user-keys")
      const scoped = await getUserKeys(userId)
      if (!out.tmdb.key && scoped.tmdb) out.tmdb = { key: scoped.tmdb, source: "namespace" }
      if (!out.mdblist.key && scoped.mdblist) out.mdblist = { key: scoped.mdblist, source: "namespace" }
      if (!out.tvdb.key && scoped.tvdb) out.tvdb = { key: scoped.tvdb, source: "namespace" }
      if (!out.simkl.key && scoped.simkl) out.simkl = { key: scoped.simkl, source: "namespace" }
      if (!out.fanart.key && scoped.fanart) out.fanart = { key: scoped.fanart, source: "namespace" }
      if (!out.omdb.key && scoped.omdb) out.omdb = { key: scoped.omdb, source: "namespace" }
    } catch {
      // getUserKeys logga già: qui fallback all'env sotto (degraded, mai throw).
    }
  }
  // 3. Chiavi d'istanza (store dedicato, chiavi cifrate a riposo configurate
  // dalla UI) e 4. fallback env condividono la STESSA guardia. Con flag
  // multi-user ON sono disabilitati SOLO per le richieste scoped (`userId`
  // presente): altrimenti ogni `?u=` senza chiave brucia la quota
  // dell'operatore (open-proxy sulla chiave d'istanza). Le richieste globali
  // (senza uuid, path legacy) tengono il fallback invariato; opt-in esplicito
  // con `PICTORIUM_MULTI_USER_ALLOW_ENV_FALLBACK=1` per gli operatori che lo
  // vogliono anche sugli scoped.
  const allowInstanceFallback = !userId
    || !isMultiUserEnabled()
    || process.env.PICTORIUM_MULTI_USER_ALLOW_ENV_FALLBACK === "1"
    || process.env.POSTERIUM_MULTI_USER_ALLOW_ENV_FALLBACK === "1"
  // 3. Store d'istanza: dopo header/query/namespace, prima dell'env. Una
  // lettura sola per tutte le kind; qualsiasi errore degrada alla catena env
  // (un outage dello store non deve mai rompere cataloghi/poster).
  if (
    allowInstanceFallback &&
    (!out.tmdb.key || !out.mdblist.key || !out.tvdb.key || !out.simkl.key || !out.fanart.key || !out.omdb.key)
  ) {
    try {
      const { getInstanceKeys } = await import("@/lib/instance-keys")
      const instance = await getInstanceKeys()
      if (!out.tmdb.key && instance.tmdb) out.tmdb = { key: instance.tmdb, source: "instance" }
      if (!out.mdblist.key && instance.mdblist) out.mdblist = { key: instance.mdblist, source: "instance" }
      if (!out.tvdb.key && instance.tvdb) out.tvdb = { key: instance.tvdb, source: "instance" }
      if (!out.simkl.key && instance.simkl) out.simkl = { key: instance.simkl, source: "instance" }
      if (!out.fanart.key && instance.fanart) out.fanart = { key: instance.fanart, source: "instance" }
      if (!out.omdb.key && instance.omdb) out.omdb = { key: instance.omdb, source: "instance" }
    } catch {
      // Lo store logga già: qui si prosegue con l'env (degraded, mai throw).
    }
  }
  // 4. Fallback d'istanza env (stesse catene env di oggi, invariate).
  if (allowInstanceFallback && !out.tmdb.key) {
    const env = envWithFallback("TMDB_KEY") || process.env.TMDB_KEY || process.env.TMDB_API_KEY
    if (env) out.tmdb = { key: env, source: "env" }
  }
  if (allowInstanceFallback && !out.mdblist.key) {
    const env = envWithFallback("MDBLIST_KEY") || process.env.MDBLIST_API_KEY
    if (env) out.mdblist = { key: env, source: "env" }
  }
  if (allowInstanceFallback && !out.tvdb.key) {
    const env = envWithFallback("TVDB_API_KEY") || process.env.TVDB_API_KEY
    if (env) out.tvdb = { key: env, source: "env" }
  }
  if (allowInstanceFallback && !out.simkl.key) {
    const env = envWithFallback("SIMKL_CLIENT_ID") || process.env.SIMKL_CLIENT_ID || process.env.SIMKL_API_KEY
    if (env) out.simkl = { key: env, source: "env" }
  }
  if (allowInstanceFallback && !out.fanart.key) {
    const env = envWithFallback("FANART_KEY")
    if (env) out.fanart = { key: env, source: "env" }
  }
  if (allowInstanceFallback && !out.omdb.key) {
    const env = envWithFallback("OMDB_KEY") || process.env.OMDB_API_KEY
    if (env) out.omdb = { key: env, source: "env" }
  }
  return out
}

/** Singola kind sopra la risoluzione unificata (una lettura namespace). */
export async function resolveUserApiKey(
  req: KeyRequest,
  userId: string | null | undefined,
  kind: ApiKeyKind,
): Promise<ResolvedApiKey> {
  return (await resolveUserApiKeys(req, userId))[kind]
}

/**
 * Chiave effettiva per le route proxy upstream: esplicita della richiesta >
 * namespace (`?u=`) > chiavi d'istanza salvate > env d'istanza. Sostituisce le
 * letture dirette di `api_key`/env nelle route, che ignoravano le chiavi
 * salvate nel profilo (chiave salvata ma poster vuoti su profilo fresco) e lo
 * store d'istanza (Stremio anonimo senza env).
 */
export async function resolveRouteApiKey(req: KeyRequest, kind: ApiKeyKind = "tmdb"): Promise<string | undefined> {
  const { getScopedUserId, extractUserParam } = await import("@/lib/user-auth")
  return (await resolveUserApiKeys(req, getScopedUserId(extractUserParam(req))))[kind].key
}

// Ogni entry possiede un controller: il trasporto condiviso gira sul signal
// POSSEDUTO (mai su quello del primo chiamante) e ogni subscriber — owner
// incluso — gareggia col proprio signal+cap. L'owned è abortito solo quando
// resta senza subscriber (o al timeout interno): l'abort dell'owner non
// avvelena più i waiter. Stesso schema di cinemeta.ts.
interface TmdbInflight {
  promise: Promise<unknown>
  controller: AbortController
  subscribers: number
  settled: boolean
}
const inflight = new Map<string, TmdbInflight>()

// Cap FISSO del trasporto condiviso (come CINEMETA_TIMEOUT_MS in cinemeta.ts):
// mai il timeoutMs del creatore — i subscriber hanno cap eterogenei (catalogo
// 2.5s, poster 8s, default 30s) e ognuno gareggia col proprio; il trasporto
// vive finché resta un subscriber vivo o questo tetto, mai meno.
const TMDB_TRANSPORT_TIMEOUT_MS = 30 * 1000

function releaseTmdbSubscriber(cacheKey: string, entry: TmdbInflight): void {
  entry.subscribers -= 1
  if (entry.subscribers <= 0 && !entry.settled) {
    try {
      entry.controller.abort(new DOMException("Aborted", "AbortError"))
    } catch { /* noop */ }
    if (inflight.get(cacheKey) === entry) inflight.delete(cacheKey)
  }
}

/**
 * Un subscriber (owner o waiter) gareggia col proprio signal+cap. L'abort del
 * chiamante rilascia SUBITO (sincrono, come la catena AbortSignal.any di prima)
 * così, se è l'ultimo, il transport posseduto parte/risulta abortito senza
 * attendere il microtask del reject.
 */
async function awaitTmdbEntry(
  cacheKey: string,
  entry: TmdbInflight,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<unknown> {
  let released = false
  const release = () => {
    if (released) return
    released = true
    releaseTmdbSubscriber(cacheKey, entry)
  }
  signal?.addEventListener("abort", release, { once: true })
  try {
    return await raceWithAbort(entry.promise, combineAbortSignals(signal, timeoutMs))
  } finally {
    signal?.removeEventListener("abort", release)
    release()
  }
}

// Negative cache per chiavi 401 (v1.23.0): un 401 TMDB significa chiave
// invalida (deterministico, non transient) — senza, un catalogo con chiave
// errata spara decine di fetch condannati. Keyed per hash della chiave (mai
// in chiaro), TTL breve: una chiave corretta nel frattempo si riprende.
const KEY_401_TTL_MS = 5 * 60 * 1000
const KEY_401_CAP = 500
const key401At = new Map<string, number>()

function key401Hash(key: string): string {
  return createHash("sha256").update(key, "utf-8").digest("hex").slice(0, 16)
}

function isKey401(key: string): boolean {
  const at = key401At.get(key401Hash(key))
  if (at === undefined) return false
  if (Date.now() - at > KEY_401_TTL_MS) {
    key401At.delete(key401Hash(key))
    return false
  }
  return true
}

function markKey401(key: string): void {
  if (key401At.size >= KEY_401_CAP) key401At.delete(key401At.keys().next().value!)
  key401At.set(key401Hash(key), Date.now())
}

/** Solo per i test: azzera la negative cache 401. */
export function __resetKey401Cache(): void {
  key401At.clear()
}

// Negative cache per errori 5xx TMDB: un upstream in outage risponde 5xx a
// ogni richiesta, quindi un catalogo freddo (decine di getDetails per pagina)
// martella TMDB e amplifica il guasto. Keyed per URL neutra senza api_key
// (condivisa tra utenti, come `fetchCache`), TTL breve perché il 5xx è
// transiente: scaduto, il primo chiamante riprova davvero. Cap come il 401.
// Solo 5xx: un 404 è un miss genuino e non va mai memorizzato.
const ERR_5XX_TTL_MS = 10 * 1000
const ERR_5XX_CAP = 500
const err5xxAt = new Map<string, { at: number; status: number }>()

function err5xxStatus(cacheKey: string): number | null {
  const entry = err5xxAt.get(cacheKey)
  if (!entry) return null
  if (Date.now() - entry.at > ERR_5XX_TTL_MS) {
    err5xxAt.delete(cacheKey)
    return null
  }
  return entry.status
}

function markErr5xx(cacheKey: string, status: number): void {
  if (err5xxAt.size >= ERR_5XX_CAP) err5xxAt.delete(err5xxAt.keys().next().value!)
  err5xxAt.set(cacheKey, { at: Date.now(), status })
}

/** Solo per i test: azzera la negative cache 5xx. */
export function __resetErr5xxCache(): void {
  err5xxAt.clear()
}

// Negative cache per 429 TMDB: il rate-limit è per chiave, non per URL. Senza,
// i worker di riga e la richiesta successiva continuano a sparare durante il
// throttling e allungano la finestra. Keyed per hash chiave (mai in chiaro),
// TTL da `Retry-After` (secondi) con default e tetto brevi.
const KEY_429_DEFAULT_MS = 5 * 1000
const KEY_429_MAX_MS = 30 * 1000
const key429Until = new Map<string, number>()

function isKey429(key: string): boolean {
  const h = key401Hash(key)
  const until = key429Until.get(h)
  if (until === undefined) return false
  if (Date.now() >= until) {
    key429Until.delete(h)
    return false
  }
  return true
}

function markKey429(key: string, retryAfter: string | null): void {
  const secs = retryAfter === null ? NaN : Number(retryAfter)
  let ttl: number
  if (Number.isFinite(secs) && secs > 0) {
    ttl = Math.min(secs * 1000, KEY_429_MAX_MS)
  } else if (retryAfter !== null) {
    // Forma HTTP-date di Retry-After (RFC 9110): delta dall'istante dichiarato.
    const at = Date.parse(retryAfter)
    ttl = Number.isFinite(at) ? Math.min(Math.max(at - Date.now(), 0), KEY_429_MAX_MS) : KEY_429_DEFAULT_MS
    if (ttl <= 0) ttl = KEY_429_DEFAULT_MS
  } else {
    ttl = KEY_429_DEFAULT_MS
  }
  if (key429Until.size >= KEY_401_CAP) key429Until.delete(key429Until.keys().next().value!)
  key429Until.set(key401Hash(key), Date.now() + ttl)
}

/** Solo per i test: azzera la negative cache 429. */
export function __resetKey429Cache(): void {
  key429Until.clear()
}

interface TMDBStats {
  totalCalls: number
  cacheHits: number
  networkCalls: number
  lastCallTime: string | null
}

const tmdbStats: TMDBStats = {
  totalCalls: 0,
  cacheHits: 0,
  networkCalls: 0,
  lastCallTime: null,
}

export function getTMDBStats() {
  const cacheHitRate = tmdbStats.totalCalls > 0
    ? Math.round((tmdbStats.cacheHits / tmdbStats.totalCalls) * 1000) / 10
    : 0
  return {
    totalCalls: tmdbStats.totalCalls,
    cacheHits: tmdbStats.cacheHits,
    networkCalls: tmdbStats.networkCalls,
    cacheHitRate: `${cacheHitRate}%`,
    lastCallTime: tmdbStats.lastCallTime,
  }
}

/**
 * Profondità dell'inflight dedup TMDB: early warning per /api/status. Se sale
 * e non scende, un upstream è appeso e i waiter si accumulano.
 */
export function getTmdbInflightSize(): number {
  return inflight.size
}

async function tmdbFetch(path: string, apiKey?: string, signal?: AbortSignal, timeoutMs = 30000): Promise<unknown> {
  tmdbStats.totalCalls++
  // mock-key solo fuori produzione (v1.23.0): con TMDB_BASE_URL impostato
  // (caching proxy frontale) una prod senza chiave usciva keyless verso la
  // rete. Test/e2e girano con NODE_ENV=test e restano funzionanti.
  const mockKey = process.env.TMDB_BASE_URL && process.env.NODE_ENV !== "production" ? "mock-key" : undefined
  const key = apiKey || mockKey
  if (!key) throw new Error("TMDB API key is missing")
  // Chiave già marchiata 401: fallisci subito senza rete (anti-amplificazione).
  if (isKey401(key)) throw new Error("TMDB fetch failed: 401")

  // Cache key is the URL WITHOUT the api_key so that:
  //   1. The per-endpoint cache is shared across users (not fragmented by key).
  //   2. API keys never appear in Map keys (memory safety).
  const neutralUrl = new URL(`${TMDB_BASE}${path}`)
  const cacheKey = neutralUrl.toString()

  // In-memory cache (5 min) — promote on hit for LRU eviction
  const cached = fetchCache.get(cacheKey)
  if (cached && Date.now() - cached.timestamp < (cached.ttlMs ?? CACHE_TTL)) {
    tmdbStats.cacheHits++
    // Move to end of Map (= most-recently-used position)
    fetchCache.delete(cacheKey)
    fetchCache.set(cacheKey, cached)
    return cached.data
  }

  // 5xx già osservato su questa URL entro il TTL: fallisci subito senza rete
  // (anti-thunder in outage), preservando lo status nel messaggio.
  const err5xx = err5xxStatus(cacheKey)
  if (err5xx !== null) throw new Error(`TMDB fetch failed: ${err5xx}`)

  // Deduplicate concurrent requests for the same URL
  const existing = inflight.get(cacheKey)
  // Il waiter gareggia col proprio signal invece di ereditare il deadline del
  // primo: senza, una fetch da 30s appende anche chi aveva 2.5s di tetto.
  // Il cap proprio (timeoutMs combinato col signal del chiamante) scatta solo
  // sul waiter: l'owner, il transport e l'entry condivisa restano intatti.
  if (existing) {
    if (!existing.controller.signal.aborted) {
      existing.subscribers += 1
      return awaitTmdbEntry(cacheKey, existing, signal, timeoutMs)
    }
    // Entry condannata (owned già abortito): mai accodarsi, parte una fetch fresca.
    if (inflight.get(cacheKey) === existing) inflight.delete(cacheKey)
  }

  // Actual fetch URL includes the api_key (kept separate from cacheKey)
  const fetchUrl = new URL(neutralUrl.toString())
  fetchUrl.searchParams.set("api_key", key)

  // Nota: l'inflight coalescing è condiviso tra richieste concorrenti sulla
  // stessa URL — il transport è unico e gira sul signal POSSEDUTO dall'entry
  // con cap fisso (TMDB_TRANSPORT_TIMEOUT_MS), mai su signal/timeout del
  // creatore. Ogni subscriber applica comunque il proprio cap (signal +
  // timeoutMs) solo sulla propria attesa: scade rilasciando la propria
  // sottoscrizione, senza abortire il transport finché resta un waiter vivo.
  //
  // Il cap fisso del transport garantisce comunque una deadline FORZATA: un
  // transport che ignora l'abort o un body che non completa mai (`res.json()`
  // non ha signal) non trattengono l'entry oltre il tetto — scaduto il tetto
  // l'entry si libera e la chiave si riprende al retry.
  // `raceWithAbort` su signal già abortito rigetta senza sottoscrivere la
  // promise creata comunque dall'argomento, lasciandone il reject orfano
  // (unhandled rejection nei log). L'assorbimento conserva il comportamento
  // osservabile storico (il transport viene comunque tentato e abortisce
  // subito) senza orfani.
  const raceOwner = <T>(promise: Promise<T>, sig: AbortSignal): Promise<T> => {
    if (sig.aborted) promise.catch(() => {})
    return raceWithAbort(promise, sig)
  }
  const controller = new AbortController()
  // Chiamante già cancellato: il transport viene comunque tentato ma parte
  // abortito (nessun lavoro upstream), come prima dell'owned-controller.
  if (signal?.aborted) controller.abort(signalAbortReason(signal))
  const entry: TmdbInflight = { promise: undefined as unknown as Promise<unknown>, controller, subscribers: 1, settled: false }
  const work = (async () => {
    // Fase 4: L2 condivisa dei metadati (chiave hashata, mai URL/chiave API).
    // La Map locale resta autoritativa per capacità/LRU/TTL; la L2 evita che
    // una replica con L1 fredda rifaccia lo stesso upstream. Il timestamp del
    // writer conserva la scadenza assoluta nella L1 ripopolata.
    const shared = await cacheGetSharedUpstream<unknown>(`tmdb:${cacheKey}`)
    if (shared && Date.now() - shared.timestamp < (shared.ttlMs ?? CACHE_TTL)) {
      tmdbStats.cacheHits++
      if (inflight.get(cacheKey) === entry) {
        if (fetchCache.size >= CACHE_MAX) fetchCache.delete(fetchCache.keys().next().value!)
        fetchCache.set(cacheKey, { data: shared.data, timestamp: shared.timestamp, ttlMs: shared.ttlMs })
      }
      entry.settled = true
      return shared.data
    }
    // Chiave in throttling (429 recente): niente rete fino a scadenza
    // Retry-After. Il controllo sta DOPO L1 e L2 (chiave neutra, nessun
    // upstream): un dato già fresco si serve anche durante il blocco.
    if (isKey429(key)) throw new Error("TMDB fetch failed: 429")
    tmdbStats.networkCalls++
    tmdbStats.lastCallTime = new Date().toISOString()
    // Cap fisso del transport (TMDB_TRANSPORT_TIMEOUT_MS): il timeoutMs del
    // singolo chiamante resta il cap della SUA attesa (race in subscribe);
    // se è l'ultimo subscriber a scadere, il release abortisce l'owned e il
    // transport muore lì — un TMDB appeso non tiene uno slot di render.
    const transportSignal = combineAbortSignals(controller.signal, TMDB_TRANSPORT_TIMEOUT_MS)
    try {
      const res = (await raceOwner(
        timedFetch(fetchUrl.toString(), { signal: transportSignal }),
        transportSignal,
      )) as Response
      if (res.status === 401) markKey401(key)
      if (res.status === 429) markKey429(key, res.headers?.get("retry-after") ?? null)
      if (res.status >= 500) markErr5xx(cacheKey, res.status)
      if (!res.ok) throw new Error(`TMDB fetch failed: ${res.status}`)
      // Il body non ha signal: stessa deadline del transport, mai attesa
      // illimitata con l'entry trattenuta.
      const data = await raceOwner(res.json(), transportSignal)
      // Late settlement dopo un ricambio (scaduto e già liberato): non deve
      // né cancellare l'entry del nuovo owner né scriverci sopra dati stantii.
      if (inflight.get(cacheKey) !== entry) return data
      // Evict LRU (first key = least-recently-used) when at capacity
      if (fetchCache.size >= CACHE_MAX) fetchCache.delete(fetchCache.keys().next().value!)
      const timestamp = Date.now()
      const ttlMs = tmdbCacheTtlMs(path, data, timestamp)
      fetchCache.set(cacheKey, { data, timestamp, ttlMs })
      // Fase 4: pubblica sullo shared layer con la stessa TTL (5 min). La
      // guardia 64KB/no-Buffer di cache.ts scarta i payload grandi (es.
      // immagini/crediti): restano locali, nessun cambio di resa.
      cacheSetSharedUpstream(`tmdb:${cacheKey}`, data, ttlMs, timestamp)
      return data
    } finally {
      entry.settled = true
      if (inflight.get(cacheKey) === entry) inflight.delete(cacheKey)
    }
  })()
  entry.promise = work.finally(() => {
    if (inflight.get(cacheKey) === entry) inflight.delete(cacheKey)
  })

  // Nessun subscriber può aver agganciato la promise (signal già abortito).
  entry.promise.catch(() => {})
  inflight.set(cacheKey, entry)
  // Owner = primo subscriber: gareggia col proprio signal+cap senza toccare il
  // trasporto condiviso; se è l'ultimo a restare, il release abortisce l'owned.
  return awaitTmdbEntry(cacheKey, entry, signal, timeoutMs)
}

/**
 * Health check verso un path TMDB: restituisce ok/status/time SENZA esporre la
 * chiave nella risposta né nei messaggi d'errore. Usata da /api/health, che non
 * deve conoscere la chiave reale né interpolarla in URL propri (S9). La chiave
 * in query nell'URL outbound è imposta dalla v3 TMDB (vedi commento tmdbFetch).
 */
export async function checkTmdbEndpoint(path: string, apiKey?: string): Promise<{ ok: boolean; status: number; time: number }> {
  const key = apiKey
  if (!key) return { ok: false, status: 401, time: 0 }
  const start = performance.now()
  try {
    const url = new URL(`${TMDB_BASE}${path}`)
    url.searchParams.set("api_key", key)
    const res = await timedFetch(url.toString(), { signal: AbortSignal.timeout(8000) })
    return { ok: res.ok, status: res.status, time: Math.round(performance.now() - start) }
  } catch {
    return { ok: false, status: 0, time: Math.round(performance.now() - start) }
  }
}

export interface TMDBImage {
  /** Country of the artwork as supplied by TMDB, not the film origin. */
  iso_3166_1?: string | null
  aspect_ratio: number
  file_path: string
  height: number
  iso_639_1: string | null
  vote_average: number
  vote_count: number
  width: number
}

export interface TMDBCompany {
  id: number
  name: string
  logo_path: string | null
  origin_country: string
}

export interface TMDBImagesResponse {
  id: number
  backdrops: TMDBImage[]
  posters: TMDBImage[]
  logos: TMDBImage[]
}

export interface TMDBMediaResult {
  id: number
  media_type: "movie" | "tv"
  title?: string
  name?: string
  poster_path: string | null
  release_date?: string
  first_air_date?: string
  vote_average?: number | null
  backdrop_path?: string | null
  overview?: string | null
  genre_ids?: number[]
}

export interface TMDBSearchResponse {
  page: number
  results: TMDBMediaResult[]
  total_pages: number
  total_results: number
}

/**
 * Provider-facing TMDB language for a requested locale.
 * Alias-only mapping: es-419 (UI-only, never a valid TMDB locale) becomes
 * the canonical es-MX, and pt-br (explicit Brazilian UI choice) becomes the
 * canonical pt-BR. Every other locale passes through untouched, so
 * region flows (es-ES, it-IT, ...) and their cache entries are unchanged.
 * The normalized locale enters the tmdbFetch cache key: es-419 requests
 * share the es-MX entries (identical provider content), while es stays
 * a separate entry; pt-br shares the pt-BR entries, while pt stays separate.
 */
export function toProviderLanguage(lang: string): string {
  const lower = lang.toLowerCase()
  if (lower === "es-419") return "es-MX"
  if (lower === "pt-br") return "pt-BR"
  return lang
}

/**
 * Token list for `include_image_language` (ISO 639-1 codes only): only the
 * Spanish variants collapse to their base (es-419/es-MX -> es, case
 * insensitive) and the Brazilian Portuguese variants to theirs
 * (pt-br/pt-BR -> pt, case insensitive), matching what region flows already
 * request. Every other token is preserved byte-identically (including
 * whitespace and locales such as it-IT/en-US), and the current en/null
 * fallback order is unchanged.
 */
export function toImageLanguages(languages: string): string {
  return languages
    .split(",")
    .map((token) => {
      const c = token.toLowerCase()
      if (c === "es-419" || c === "es-mx") return "es"
      if (c === "pt-br") return "pt"
      return token
    })
    .join(",")
}

export async function searchMulti(query: string, language = "it-IT", apiKey?: string, page = 1): Promise<TMDBSearchResponse> {
  const data = await tmdbFetch(`/search/multi?query=${encodeURIComponent(query)}&language=${toProviderLanguage(language)}&page=${page}`, apiKey)
  return parseTmdb<TMDBSearchResponse>("search/multi", tmdbSearchResponseSchema, data)
}

export async function searchMovies(query: string, language = "it-IT", apiKey?: string, page = 1): Promise<TMDBSearchResponse> {
  const data = await tmdbFetch(`/search/movie?query=${encodeURIComponent(query)}&language=${toProviderLanguage(language)}&page=${page}`, apiKey)
  const res = parseTmdb<TMDBSearchResponse>("search/movie", tmdbSearchResponseSchema, data)
  if (res?.results) {
    res.results = res.results.map((r) => ({ ...r, media_type: "movie" }))
  }
  return res
}

export async function searchTV(query: string, language = "it-IT", apiKey?: string, page = 1): Promise<TMDBSearchResponse> {
  const data = await tmdbFetch(`/search/tv?query=${encodeURIComponent(query)}&language=${toProviderLanguage(language)}&page=${page}`, apiKey)
  const res = parseTmdb<TMDBSearchResponse>("search/tv", tmdbSearchResponseSchema, data)
  if (res?.results) {
    res.results = res.results.map((r) => ({ ...r, media_type: "tv" }))
  }
  return res
}

export interface TMDBGenre {
  id: number
  name: string
}

export interface TMDBGenreListResponse {
  genres: TMDBGenre[]
}

/**
 * Lista generi TMDB localizzata (`/genre/{movie|tv}/list`). Usata per mappare
 * i `genre_ids` delle risposte di ricerca sui nomi — le liste sono stabili e
 * tmdbFetch le cachа in memoria (LRU 5 min) condividendo l'URL tra richieste.
 */
export async function getGenreList(mediaType: "movie" | "tv", language = "it-IT", apiKey?: string): Promise<TMDBGenreListResponse> {
  const data = await tmdbFetch(`/genre/${mediaType}/list?language=${toProviderLanguage(language)}`, apiKey)
  const result = parseTmdb<TMDBGenreListResponse>("genre/list", tmdbGenreListResponseSchema, data)
  return { ...result, genres: localizeTaiwanGenreList(result.genres, language) }
}

export async function getPopularMovies(page = 1, language = "it-IT", apiKey?: string): Promise<TMDBSearchResponse> {
  const data = await tmdbFetch(`/movie/popular?language=${toProviderLanguage(language)}&page=${page}&region=IT`, apiKey)
  return parseTmdb<TMDBSearchResponse>("movie/popular", tmdbSearchResponseSchema, data)
}

export async function getPopularTV(page = 1, language = "it-IT", apiKey?: string): Promise<TMDBSearchResponse> {
  const data = await tmdbFetch(`/tv/popular?language=${toProviderLanguage(language)}&page=${page}&region=IT`, apiKey)
  return parseTmdb<TMDBSearchResponse>("tv/popular", tmdbSearchResponseSchema, data)
}

export async function getImages(mediaType: "movie" | "tv", id: number, languages = "en,null", apiKey?: string, signal?: AbortSignal, timeoutMs = 30000): Promise<TMDBImagesResponse> {
  const data = await tmdbFetch(`/${mediaType}/${id}/images?include_image_language=${encodeURIComponent(toImageLanguages(languages))}`, apiKey, signal, timeoutMs)
  const images = parseTmdb<TMDBImagesResponse>("images", tmdbImagesResponseSchema, data)
  // TMDB a volte elenca lo stesso file_path due volte: le gallery lo usano come key React.
  const unique = <T extends { file_path: string }>(list: T[] | undefined) => [...new Map((list ?? []).map((img) => [img.file_path, img])).values()]
  return { ...images, posters: unique(images.posters), logos: unique(images.logos), backdrops: unique(images.backdrops) }
}

export interface TMDBEpisodeImage {
  file_path: string
  width: number
  height: number
  iso_639_1: string | null
  aspect_ratio?: number
  vote_average?: number
  vote_count?: number
}

export interface TMDBEpisodeImagesResponse {
  id?: number
  stills: TMDBEpisodeImage[]
}

/**
 * Still di un singolo episodio (`/tv/{seriesId}/season/{seasonNumber}/episode/{episodeNumber}/images`).
 * A differenza di `getTVSeason` (che espone un solo `still_path` per episodio),
 * qui arrivano TUTTI gli still con dimensioni e voti, così il client può
 * scegliere quello da usare come miniatura. Stesso trasporto/cache di
 * `getImages`: `languages` viaggia in `include_image_language`. Gli id non
 * validi falliscono PRIMA della rete con un errore descrittivo (mai un
 * `TypeError`/stack grezzo dal provider).
 */
export async function getTVEpisodeImages(
  seriesId: number,
  seasonNumber: number,
  episodeNumber: number,
  languages = "en,null",
  apiKey?: string,
  signal?: AbortSignal,
  timeoutMs = 30000,
): Promise<TMDBEpisodeImagesResponse> {
  if (!Number.isInteger(seriesId) || seriesId <= 0) {
    throw new Error("TMDB episode images: invalid series id (must be a positive integer)")
  }
  if (!Number.isInteger(seasonNumber) || seasonNumber < 0) {
    throw new Error("TMDB episode images: invalid season number (must be a non-negative integer)")
  }
  if (!Number.isInteger(episodeNumber) || episodeNumber < 0) {
    throw new Error("TMDB episode images: invalid episode number (must be a non-negative integer)")
  }
  const data = await tmdbFetch(
    `/tv/${seriesId}/season/${seasonNumber}/episode/${episodeNumber}/images?include_image_language=${encodeURIComponent(toImageLanguages(languages))}`,
    apiKey,
    signal,
    timeoutMs,
  )
  return parseTmdb<TMDBEpisodeImagesResponse>("episode_images", tmdbEpisodeImagesResponseSchema, data)
}

export function posterUrl(path: string, size = "w500"): string {
  return `${IMG_BASE}/${size}${path}`
}

export function posterUrlOriginal(path: string): string {
  return `${IMG_BASE}/original${path}`
}

const tmdbReleaseDateItemSchema = z.object({
  certification: z.string().optional(),
  iso_639_1: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  release_date: z.string(),
  type: z.number().int(),
}).passthrough()

const tmdbReleaseDatesSchema = z.object({
  id: z.number().int().positive(),
  results: z.array(z.object({
    iso_3166_1: z.string(),
    release_dates: z.array(tmdbReleaseDateItemSchema).default([]),
  }).passthrough()).default([]),
}).passthrough()

export interface TMDBReleaseDatesResponse {
  id: number
  results: {
    iso_3166_1: string
    release_dates: {
      certification?: string
      iso_639_1?: string | null
      note?: string | null
      release_date: string
      type: number
    }[]
  }[]
}

export interface TMDBExternalIds {
  imdb_id: string | null
  tvdb_id?: number | null
  wikidata_id?: string | null
}

export async function getExternalIds(mediaType: "movie" | "tv", id: number, apiKey?: string, signal?: AbortSignal, timeoutMs = 30000): Promise<TMDBExternalIds> {
  const data = await tmdbFetch(`/${mediaType}/${id}/external_ids`, apiKey, signal, timeoutMs)
  return parseTmdb<TMDBExternalIds>("external_ids", tmdbExternalIdsSchema, data)
}

/**
 * Date di uscita per tipo (theatrical/digital/physical) e paese
 * (`/{type}/{id}/release_dates`). Usata dal rilevamento pre-digitale:
 * il type 4 (Digital) dice quando il film arriva in digitale.
 */
export async function getReleaseDates(mediaType: "movie" | "tv", id: number, apiKey?: string, signal?: AbortSignal, timeoutMs = 30000): Promise<TMDBReleaseDatesResponse> {
  const data = await tmdbFetch(`/${mediaType}/${id}/release_dates`, apiKey, signal, timeoutMs)
  return parseTmdb<TMDBReleaseDatesResponse>("release_dates", tmdbReleaseDatesSchema, data)
}

export interface TMDBWatchProvidersResponse {
  id: number
  results?: Record<string, Record<string, unknown> | undefined>
}

/** Provider streaming per paese (`/{type}/{id}/watch/providers`), chiave tmdbId. */
export async function getWatchProviders(mediaType: "movie" | "tv", id: number, apiKey?: string, signal?: AbortSignal, timeoutMs = 30000): Promise<TMDBWatchProvidersResponse> {
  const data = await tmdbFetch(`/${mediaType}/${id}/watch/providers`, apiKey, signal, timeoutMs)
  return data as TMDBWatchProvidersResponse
}

const tmdbContentRatingItemSchema = z.object({
  iso_3166_1: z.string(),
  rating: z.string().nullable().optional(),
  descriptors: z.array(z.string()).optional(),
}).passthrough()

const tmdbContentRatingsSchema = z.object({
  id: z.number().int().positive(),
  results: z.array(tmdbContentRatingItemSchema).default([]),
}).passthrough()

export interface TMDBContentRatingsResponse {
  id: number
  results: {
    iso_3166_1: string
    rating?: string | null
    descriptors?: string[]
  }[]
}

/**
 * Content rating per paese per le serie TV (`/tv/{id}/content_ratings`).
 * Stesso layer condiviso di getReleaseDates (tmdbFetch: cache 5min a chiave
 * neutra senza api_key, inflight coalescing, timeout combinato col signal
 * esterno, 401 negative cache): chiave/cancellazione/caching allineati.
 * Nessuna normalizzazione qui: la selezione deterministica per paese vive in
 * `src/lib/certification.ts` (data layer puro, nessun fallback cross-country).
 */
export async function getContentRatings(tvId: number, apiKey?: string, signal?: AbortSignal, timeoutMs = 30000): Promise<TMDBContentRatingsResponse> {
  const data = await tmdbFetch(`/tv/${tvId}/content_ratings`, apiKey, signal, timeoutMs)
  return parseTmdb<TMDBContentRatingsResponse>("content_ratings", tmdbContentRatingsSchema, data)
}

export interface TMDBKeywordsResponse {
  id: number
  keywords?: { id: number; name: string }[]
  results?: { id: number; name: string }[]
}

/** Lancia in caso di errore: il chiamante distingue "nessuna parola chiave" da "non lette". */
export async function getKeywords(mediaType: "movie" | "tv", id: number, apiKey?: string, signal?: AbortSignal, timeoutMs = 30000): Promise<string[]> {
  const data = parseTmdb<TMDBKeywordsResponse>("keywords", tmdbKeywordsResponseSchema, await tmdbFetch(`/${mediaType}/${id}/keywords`, apiKey, signal, timeoutMs))
  const list = data.keywords || data.results || []
  return list.map((k) => k.name)
}

export interface TMDBDetails {
  id: number
  title?: string
  name?: string
  original_title?: string
  original_name?: string
  translations?: unknown
  overview?: string
  tagline?: string | null
  backdrop_path?: string | null
  genres: { id: number; name: string }[]
  vote_average: number
  vote_count: number
  runtime?: number
  episode_run_time?: number[]
  type?: string
  status?: string
  release_date?: string
  first_air_date?: string
  last_air_date?: string
  next_episode_to_air?: { air_date: string; episode_number: number; season_number: number } | null
  number_of_seasons?: number
  number_of_episodes?: number
  networks?: { id: number; name: string; logo_path: string | null; origin_country: string }[]
  production_companies?: { id: number; name: string; logo_path: string | null; origin_country: string }[]
  production_countries?: { iso_3166_1?: string; name: string }[]
  created_by?: { id?: number; name: string }[]
  original_language?: string
  poster_path?: string | null
  seasons?: { id: number; season_number: number; name: string; episode_count: number; air_date?: string; poster_path?: string | null }[]
  credits?: {
    cast?: { id: number; name: string; character?: string; profile_path?: string | null }[]
    crew?: { id: number; name: string; job: string; department?: string }[]
  }
  videos?: {
    results?: { id: string; key: string; site: string; type: string; name: string }[]
  }
  external_ids?: {
    imdb_id?: string | null
    // Stesso shape di tmdbExternalIdsSchema: lo schema details è passthrough,
    // quindi tvdb_id/wikidata_id arrivano già a runtime — qui solo il tipo
    // li ammette.
    tvdb_id?: number | null
    wikidata_id?: string | null
  }
}

/**
 * Senza nome tradotto TMDB restituisce quello originale, non l'inglese: chi
 * legge in alfabeto latino si ritrova un titolo in arabo, giapponese, ecc.
 * In quel caso si usa il titolo inglese; se manca anche quello (o il fetch
 * fallisce) resta l'originale. I titoli originali latini non si toccano.
 */
async function withEnglishTitle(details: TMDBDetails, mediaType: "movie" | "tv", id: number, language: string, apiKey?: string, signal?: AbortSignal, timeoutMs = 30000, taiwanTitle = false): Promise<TMDBDetails> {
  if (Array.isArray(details.genres)) details = { ...details, genres: localizeTaiwanGenreList(details.genres, language) }
  const key = mediaType === "movie" ? "title" : "name"
  if (taiwanTitle || isTaiwanTitleLang(language)) {
    const title = taiwanTitleText(details)
    return title ? { ...details, [key]: title } : details
  }
  const title = details[key]
  if (!title || !/\p{L}/u.test(title) || /\p{Script=Latin}/u.test(title)) return details
  const locale = new Intl.Locale(toProviderLanguage(language)).maximize()
  if (locale.language === "en" || locale.script !== "Latn") return details
  const english = await tmdbFetch(`/${mediaType}/${id}?language=en-US`, apiKey, signal, timeoutMs)
    .then((data) => parseTmdb<TMDBDetails>("details", tmdbDetailsSchema, data)[key])
    .catch(() => undefined)
  return english ? { ...details, [key]: english } : details
}

export async function getDetails(mediaType: "movie" | "tv", id: number, language = "it-IT", apiKey?: string, signal?: AbortSignal, timeoutMs = 30000, taiwanTitle = false): Promise<TMDBDetails> {
  const append = taiwanTitle || isTaiwanTitleLang(language) ? "&append_to_response=translations" : ""
  const data = await tmdbFetch(`/${mediaType}/${id}?language=${toProviderLanguage(language)}${append}`, apiKey, signal, timeoutMs)
  return withEnglishTitle(parseTmdb<TMDBDetails>("details", tmdbDetailsSchema, data), mediaType, id, language, apiKey, signal, timeoutMs, taiwanTitle)
}

/**
 * Dettagli + external_ids in UN colpo (D4). I cataloghi facevano per ogni
 * titolo `getDetails` + `getExternalIds` (via resolveImdbId): ~40 fetch per
 * catalogo freddo invece di ~20. Solo `external_ids` in append — NON
 * getFullDetails (credits+videos gonfierebbero payload e validazione per
 * dati che il catalogo scarta).
 */
export async function getDetailsWithExternalIds(mediaType: "movie" | "tv", id: number, language = "it-IT", apiKey?: string, signal?: AbortSignal, timeoutMs = 30000, taiwanTitle = false): Promise<TMDBDetails> {
  const append = taiwanTitle || isTaiwanTitleLang(language) ? ",translations" : ""
  const data = await tmdbFetch(`/${mediaType}/${id}?language=${toProviderLanguage(language)}&append_to_response=external_ids${append}`, apiKey, signal, timeoutMs)
  return withEnglishTitle(parseTmdb<TMDBDetails>("details_with_external_ids", tmdbDetailsSchema, data), mediaType, id, language, apiKey, signal, timeoutMs, taiwanTitle)
}

const tmdbMovieCrewSchema = z.object({
  crew: z.array(z.object({ name: z.string(), job: z.string().nullable().optional() })).default([]),
})

/** Nomi dei registi del film (crew con job "Director"). */
export async function getMovieDirector(id: number, apiKey?: string, signal?: AbortSignal, timeoutMs = 30000): Promise<string[]> {
  const data = parseTmdb<z.infer<typeof tmdbMovieCrewSchema>>("movie_credits", tmdbMovieCrewSchema, await tmdbFetch(`/movie/${id}/credits`, apiKey, signal, timeoutMs))
  return data.crew.filter((c) => c.job === "Director").map((c) => c.name)
}

/** Raw `/watch/providers` payload (parsed by `watch-providers.ts`). */
export async function getWatchProvidersRaw(mediaType: "movie" | "tv", id: number, apiKey?: string, signal?: AbortSignal, timeoutMs = 30000): Promise<unknown> {
  return tmdbFetch(`/${mediaType}/${id}/watch/providers`, apiKey, signal, timeoutMs)
}

export async function getFullDetails(mediaType: "movie" | "tv", id: number, language = "it-IT", apiKey?: string, signal?: AbortSignal): Promise<TMDBDetails> {
  const append = isTaiwanTitleLang(language) ? ",translations" : ""
  const data = await tmdbFetch(`/${mediaType}/${id}?language=${toProviderLanguage(language)}&append_to_response=credits,videos,external_ids${append}`, apiKey, signal)
  return withEnglishTitle(parseTmdb<TMDBDetails>("full_details", tmdbDetailsSchema, data), mediaType, id, language, apiKey, signal)
}

export interface TMDBEpisode {
  id: number
  episode_number: number
  season_number: number
  name: string
  overview: string
  still_path: string | null
  air_date: string
  vote_average?: number
  order?: number
}

export interface TMDBSeasonDetails {
  id: number
  season_number: number
  name: string
  overview: string
  episodes: TMDBEpisode[]
}

export async function getTVSeason(tvId: number, seasonNumber: number, language = "it-IT", apiKey?: string, signal?: AbortSignal): Promise<TMDBSeasonDetails | null> {
  try {
    const data = await tmdbFetch(`/tv/${tvId}/season/${seasonNumber}?language=${toProviderLanguage(language)}`, apiKey, signal)
    return parseTmdb<TMDBSeasonDetails>("season", tmdbSeasonDetailsSchema, data)
  } catch {
    return null
  }
}

export interface TMDBEpisodeDetails {
  id: number
  episode_number?: number
  season_number?: number
  name?: string | null
  vote_average?: number | null
  vote_count?: number
}

/**
 * Dettagli di UN episodio (`/tv/{seriesId}/season/{seasonNumber}/episode/{episodeNumber}`).
 *
 * Thin fetch rispetto a `getTVSeason` (che trascina l'intera stagione):
 * la miniatura di una puntata ha bisogno solo del `vote_average` di QUELLA
 * puntata, non della media della serie. Stesso trasporto/cache di 5 minuti di
 * `tmdbFetch` (chiave neutra senza api_key, inflight coalescing). A differenza
 * di `getTVSeason` gli errori risalgono: la route decide il fail-closed, non
 * un `null` silenzioso che diventerebbe una miniatura senza voto.
 */
export async function getTVEpisodeDetails(
  seriesId: number,
  seasonNumber: number,
  episodeNumber: number,
  language = "it-IT",
  apiKey?: string,
  signal?: AbortSignal,
  timeoutMs = 30000,
): Promise<TMDBEpisodeDetails> {
  const data = await tmdbFetch(
    `/tv/${seriesId}/season/${seasonNumber}/episode/${episodeNumber}?language=${toProviderLanguage(language)}`,
    apiKey,
    signal,
    timeoutMs,
  )
  return parseTmdb<TMDBEpisodeDetails>("episode_details", tmdbEpisodeDetailsSchema, data)
}

export interface TMDBEpisodeGroupItem {
  id: string
  name: string
  order?: number
  description?: string
  type?: number
  group_count?: number
  episode_count?: number
}

export interface TMDBEpisodeGroupsResponse {
  results: TMDBEpisodeGroupItem[]
}

export interface TMDBEpisodeGroupDetails {
  id: string
  name: string
  description: string
  group_count: number
  groups: {
    id: string
    name: string
    order: number
    episodes: TMDBEpisode[]
  }[]
}

export async function getTVEpisodeGroups(tvId: number, apiKey?: string, signal?: AbortSignal): Promise<TMDBEpisodeGroupItem[]> {
  try {
    const data = await tmdbFetch(`/tv/${tvId}/episode_groups`, apiKey, signal)
    return parseTmdb<TMDBEpisodeGroupsResponse>("episode_groups", tmdbEpisodeGroupsResponseSchema, data)?.results || []
  } catch {
    return []
  }
}

export async function getTVEpisodeGroup(groupId: string, language = "it-IT", apiKey?: string, signal?: AbortSignal): Promise<TMDBEpisodeGroupDetails | null> {
  try {
    const data = await tmdbFetch(`/tv/episode_group/${groupId}?language=${toProviderLanguage(language)}`, apiKey, signal)
    return parseTmdb<TMDBEpisodeGroupDetails>("episode_group", tmdbEpisodeGroupDetailsSchema, data)
  } catch {
    return null
  }
}

export interface TMDBTrendingItem {
  id: number
  media_type: string
  popularity: number
}

export interface TMDBTrendingResponse {
  page: number
  results: TMDBTrendingItem[]
  total_pages: number
  total_results: number
}

export async function getTrending(mediaType: "movie" | "tv", timeWindow: "day" | "week" = "day", apiKey?: string, page = 1): Promise<TMDBTrendingResponse> {
  const data = await tmdbFetch(`/trending/${mediaType}/${timeWindow}?language=it-IT&page=${page}`, apiKey)
  return parseTmdb<TMDBTrendingResponse>("trending", tmdbTrendingResponseSchema, data)
}

export interface TMDBPerson {
  id: number
  name: string
  popularity?: number
  profile_path: string | null
  known_for?: { id: number; media_type?: string; vote_count?: number }[]
}

export interface TMDBPersonSearchResponse {
  page: number
  results: TMDBPerson[]
  total_pages: number
  total_results: number
}

export interface TMDBPersonCredits {
  id: number
  cast: TMDBMediaResult[]
  crew: TMDBMediaResult[]
}

export async function searchPerson(query: string, language = "it-IT", apiKey?: string, page = 1, signal?: AbortSignal): Promise<TMDBPersonSearchResponse> {
  const data = await tmdbFetch(`/search/person?query=${encodeURIComponent(query)}&language=${toProviderLanguage(language)}&page=${page}`, apiKey, signal)
  return parseTmdb<TMDBPersonSearchResponse>("search/person", tmdbPersonSearchResponseSchema, data)
}

export async function personMovieCredits(personId: number, language = "it-IT", apiKey?: string, signal?: AbortSignal): Promise<TMDBPersonCredits> {
  const data = await tmdbFetch(`/person/${personId}/movie_credits?language=${toProviderLanguage(language)}`, apiKey, signal)
  return parseTmdb<TMDBPersonCredits>("person/movie_credits", tmdbPersonCreditsSchema, data)
}

export async function personTvCredits(personId: number, language = "it-IT", apiKey?: string, signal?: AbortSignal): Promise<TMDBPersonCredits> {
  const data = await tmdbFetch(`/person/${personId}/tv_credits?language=${toProviderLanguage(language)}`, apiKey, signal)
  return parseTmdb<TMDBPersonCredits>("person/tv_credits", tmdbPersonCreditsSchema, data)
}

/** Fix L26: svuota la cache TMDB condivisa (per /api/cache/clear). */
export function __clearTMDBCache(): void {
  fetchCache.clear()
  key401At.clear()
  key429Until.clear()
  err5xxAt.clear()
}

/**
 * Evicts cached TMDB season payloads for one series/season (all languages).
 * Successful-but-partial season responses must not linger in the 5-minute
 * shared fetch cache past the short meta (60s) / preview (30s) TTL: callers
 * evict a season as soon as they flag it partial, so the retry after expiry
 * refetches upstream instead of re-serving the stale truncated list.
 */
export function evictTVSeasonCache(tvId: number, seasonNumber: number): void {
  const needle = `/tv/${tvId}/season/${seasonNumber}`
  for (const key of [...fetchCache.keys()]) {
    if (key.includes(needle)) fetchCache.delete(key)
  }
}

/**
 * Risolve un id IMDb (tt...) al corrispondente id TMDB via /find (fix L22).
 * Riusa il layer condiviso (cache 5min a chiave neutra + inflight coalescing)
 * invece di un fetch dedicato come faceva imdb-resolver.
 */
export async function tmdbFindByImdb(imdbId: string, mediaType: "movie" | "tv", apiKey?: string, signal?: AbortSignal): Promise<number | null> {
  const data = await tmdbFetch(`/find/${encodeURIComponent(imdbId)}?external_source=imdb_id`, apiKey, signal)
  return resolveFindId(parseTmdbFind("find/imdb_id", data), mediaType)
}

export async function tmdbFindByTvdb(tvdbId: string | number, mediaType: "movie" | "tv", apiKey?: string, signal?: AbortSignal): Promise<number | null> {
  const data = await tmdbFetch(`/find/${encodeURIComponent(String(tvdbId))}?external_source=tvdb_id`, apiKey, signal)
  return resolveFindId(parseTmdbFind("find/tvdb_id", data), mediaType)
}

/**
 * Come `tmdbFindByImdb`, ma dice anche in QUALE lista TMDB vive il titolo:
 * un `tt` richiesto come serie che per TMDB e' un film (o viceversa) torna con
 * il suo tipo reale, cosi' il chiamante non interroga mai lo spazio id sbagliato
 * (gli id film e serie di TMDB si sovrappongono). Preferisce il tipo richiesto.
 */
export async function tmdbFindByImdbTyped(
  imdbId: string,
  mediaType: "movie" | "tv",
  apiKey?: string,
  signal?: AbortSignal,
): Promise<{ id: number; mediaType: "movie" | "tv" } | null> {
  const data = parseTmdbFind("find/imdb_id", await tmdbFetch(`/find/${encodeURIComponent(imdbId)}?external_source=imdb_id`, apiKey, signal))
  if (!data) return null
  const pick = (id: number | undefined, type: "movie" | "tv") => (typeof id === "number" && id > 0 ? { id, mediaType: type } : null)
  const movie = pick(data.movie_results?.[0]?.id, "movie")
  const tv = pick(data.tv_results?.[0]?.id, "tv")
  return mediaType === "movie" ? (movie ?? tv) : (tv ?? movie)
}

// Il find degrada a null (id non risolvibile) anche su un contratto rotto, esattamente
// come farebbe su una risposta di rete vuota: un id "non trovato" non deve mai 500are il meta.
function parseTmdbFind(endpoint: string, data: unknown): { movie_results?: { id?: number }[]; tv_results?: { id?: number }[] } | null {
  try {
    return parseTmdb<{ movie_results?: { id?: number }[]; tv_results?: { id?: number }[] }>(endpoint, tmdbFindResponseSchema, data)
  } catch {
    return null
  }
}

function resolveFindId(data: { movie_results?: { id?: number }[]; tv_results?: { id?: number }[] } | null, mediaType: "movie" | "tv"): number | null {
  if (!data) return null
  const id = mediaType === "movie"
    ? data.movie_results?.[0]?.id
    : (data.tv_results?.[0]?.id ?? data.movie_results?.[0]?.id)
  return typeof id === "number" && id > 0 ? id : null
}
