import crypto from "node:crypto"
import { MAX_SEPARATE_RATINGS } from "./rating-weights"
import { cacheGet, cacheGetShared, cacheSet } from "./cache"
import { timedFetch } from "./outbound-stats"
import { createLogger } from "@/lib/logger"
import { envWithFallback } from "@/lib/env-compat"
import { createCircuitBreaker, parseRetryAfterMs, type CircuitBreaker } from "@/lib/circuit-breaker"
import { hashMdbKeyForQuota, isMdbKeyParked, noteMdbQuotaExhausted429, noteMdbQuotaSuccess } from "@/lib/mdblist-quota"
import { inheritMdbPrefill, recordMdbCacheHit, recordMdbPrefill, recordMdbRequest } from "@/lib/mdblist-stats"
import { combineAbortSignals, raceWithAbort } from "@/lib/abort-signal"
import { fetchSimklRating } from "./simkl"
import { fetchOmdbRatings, OMDB_SOURCES, type OmdbResult, type OmdbSource } from "./omdb"
import { getPersistedMdbRaw, setPersistedMdbRaw } from "./mdblist-raw-cache"
import { TWO_WEEKS_MS } from "./constants"
import { fetchAnimeRatings, normalizeAnimeSide } from "./anime-ratings"
import { fetchTvmazeRating } from "./tvmaze"
import { fetchCinemetaRating } from "./cinemeta"
import { imdbDatasetRating, imdbDatasetVotes, isImdbDatasetReady } from "./imdb-ratings-db"
import { getJWImdbScore } from "./justwatch"
import type { MdbListWhatsonFeatures } from "./content-tags"

const log = createLogger("ratings")

// New MDBList media API base (task B): typed IMDb endpoints
// (`/imdb/{movie|show|any}/{imdbId}/?apikey=`, single point, no legacy
// fallback). The MDBLIST_API_URL override (mock/E2E) keeps working with the
// same deterministic NEW paths (mock base + suffix). Read lazily per call so
// tests can stub the env without module reloads.
function mdbApiBase(): string {
  return (process.env.MDBLIST_API_URL || "https://api.mdblist.com").replace(/\/+$/, "")
}

// Phase 2 (Provider Resilience): deadline interna 8000 → 1500ms. I caller
// fanno già race con RATING_WAIT_MS, ma il fetch restava zombie fino a 8s;
// la route tmdb-details non passa alcun signal, quindi questo è la sua unica
// guardia anti-starvation.
const MDBLIST_TIMEOUT_MS = (() => {
  const raw = envWithFallback("MDBLIST_TIMEOUT_MS")
  const n = raw ? parseInt(raw, 10) : 1500
  return Number.isFinite(n) && n >= 300 && n <= 10000 ? n : 1500
})()

// Fail-open breaker PER CREDENTIAL (not module-global): 3 consecutive
// failures → 30s cooldown for that key. A throttled or failing key
// (burst 429s, 5xx, timeouts) must not suppress the healthy keys of other
// namespaces on public/multi-user instances: each credential has its own
// counter and window. Outage safety stays per credential (same thresholds
// as before): a genuine outage still opens EVERY key's breaker after 3
// failures, so no credential hammers upstream. Absent/mock keys share the
// "none" bucket (no collision: ids are sha256 hex). Bounded map with
// oldest-first eviction: evicting a breaker is fail-open (restarts closed).
// Only sha256 digests in map/logs, never the plaintext key (same digest
// as quota parking in mdblist-quota.ts).
const mdblistBreakers = new Map<string, CircuitBreaker>()
const MDB_BREAKER_MAX_KEYS = 500
const MDB_BREAKER_KEYLESS_ID = "none"

function mdbBreakerId(key: string | undefined | null): string {
  return key ? hashMdbKeyForQuota(key) : MDB_BREAKER_KEYLESS_ID
}

function mdbBreakerFor(key: string | undefined | null): CircuitBreaker {
  const id = mdbBreakerId(key)
  let b = mdblistBreakers.get(id)
  if (!b) {
    b = createCircuitBreaker({ name: "mdblist", failureThreshold: 3, backoffMs: 30_000 })
    mdblistBreakers.set(id, b)
    while (mdblistBreakers.size > MDB_BREAKER_MAX_KEYS) {
      const oldest = mdblistBreakers.keys().next().value
      if (oldest === undefined) break
      mdblistBreakers.delete(oldest)
    }
  }
  return b
}

// 401/403 is deterministic for a key: skip it for a short while instead of
// retrying on every poster. Keyed by hash, so a new key is never affected.
const MDB_AUTH_FAIL_TTL_MS = 5 * 60 * 1000
const mdbAuthFailedUntil = new Map<string, number>()

/** Test-only: reset MDBList breaker state (all credentials). */
export function __resetMdblistBreaker(): void {
  mdblistBreakers.clear()
  mdbAuthFailedUntil.clear()
}

const RATINGS_NULL_TTL_MS = 60_000
/** Explicit TTL for valid aggregated results: 6h (success only, never null/fail). */
export const RATINGS_SUCCESS_TTL_MS = 6 * 60 * 60 * 1000
const RATINGS_NULL_MAX = 500
const ratingsNullAt = new Map<string, number>()

function ratingsNullSet(cacheKey: string): void {
  if (ratingsNullAt.size >= RATINGS_NULL_MAX) ratingsNullAt.delete(ratingsNullAt.keys().next().value!)
  ratingsNullAt.set(cacheKey, Date.now())
}

/**
 * Negative cache of GENUINE MDBList misses (404 / 200 without sources): the raw
 * cache stores only successes, so without it a title MDBList does not know
 * re-spends quota. Stored under the SAME raw key as a success, with a marker in
 * place of the sources: one lookup answers both, and it survives restarts
 * (L1 + KV, or disk in file mode). 24h for fresh/unknown releases and 404s
 * (which carry no date), 7d when a 200 without ratings shows a settled
 * release. Transient outcomes (429/5xx/401/403/timeout) never enter.
 */
const MDB_GENUINE_MISS_TTL_MS = 24 * 60 * 60 * 1000
/** Never a rating source name. */
const MDB_MISS_MARKER = { miss: 1 }

function mdbGenuineMissSet(rawKey: string, rawTtlMs: number): void {
  const ttlMs = rawTtlMs === MDB_RAW_SETTLED_TTL_MS ? MDB_RAW_SETTLED_TTL_MS : MDB_GENUINE_MISS_TTL_MS
  cacheSet(rawKey, writeRawCacheValue(MDB_MISS_MARKER), ["mdb"], ttlMs)
  void setPersistedMdbRaw(rawKey, MDB_MISS_MARKER, ttlMs).catch(() => {})
}

/** Solo per i test: svuota la negative cache dei null (e dei miss genuini MDBList). */
export function __resetRatingsNullForTest(): void {
  ratingsNullAt.clear()
}

/**
 * Read-only telemetry for the operator status surface (never admits a
 * trial): uses peekOpen, never isOpen — isOpen would admit the single
 * half-open trial to a monitoring poll that never runs it, wedging the
 * breaker (orphaned trial: every real request would then be rejected
 * forever). Without a key it reports any-open (same semantics as before);
 * with a key, that single credential's state (lookup only, never create).
 */
export function isMdblistBreakerOpen(key?: string | null): boolean {
  if (key !== undefined && key !== null) {
    return mdblistBreakers.get(mdbBreakerId(key))?.peekOpen() ?? false
  }
  for (const b of mdblistBreakers.values()) {
    if (b.peekOpen()) return true
  }
  return false
}

// SUPPORTED_RATING_SOURCES + parseRatingSources/resolveRatingSources vivono
// in rating-weights.ts (foglia client-safe senza import runtime): ratings.ts
// importa cache/KV e non può stare nel bundle browser. Ri-esportati qui per
// compatibilità (route, hardening, test esistenti importano da questo modulo).
// Il default assente è IMDb-only: `fetchAggregatedRating` con quella selezione
// usa Cinemeta come primario e MDBList solo come fallback degli irrisolti;
// il voto TMDB diretto resta un fallback dei caller (mai primario).
import { DEFAULT_RATING_SOURCES, UI_RATING_SOURCES, SUPPORTED_RATING_SOURCES, parseRatingSources, resolveRatingSources } from "./rating-weights"
export { DEFAULT_RATING_SOURCES, UI_RATING_SOURCES, SUPPORTED_RATING_SOURCES, parseRatingSources, resolveRatingSources }
export type { RatingSource } from "./rating-weights"

/** TTL breve dei risultati a cui manca OMDb per un errore temporaneo. */
export const RATINGS_PARTIAL_TTL_MS = 60_000

export interface AggregatedRatings {
  sources: Record<string, number>
  average: number
  count: number
  /** Numero di votanti per fonte, dalla stessa fonte del voto. Assente = ignoto. */
  votes?: Record<string, number>
  /**
   * Normalized MDBList/WhatsOn feature flags when they arrived with the SAME
   * successful MDBList response (zero extra fetch). Optional: cache entries
   * written before this field existed carry no features until the next fresh
   * upstream fetch; raw-cache rows now persist them alongside the sources.
   * Consumers must treat absence as "no automatic feature badge", never as a
   * negative certification.
   */
  whatsonFeatures?: MdbListWhatsonFeatures
  /** OMDb serviva ma ha fallito in modo temporaneo: da non tenere in cache a lungo. */
  partial?: true
}

/**
 * Strict parse of a new-API normalized score (contract: numeric 0-100).
 * Accepts finite numbers and strictly-numeric strings (full match, no
 * parseFloat-style partials like "9abc"); rejects NaN/Infinity, out-of-range
 * (>100, negative), empties and non-numeric junk. Returns null when missing
 * or malformed (caller treats it as unavailable, never as zero).
 */
function parseStrictScore(raw: unknown): number | null {
  let n: number
  if (typeof raw === "number") {
    n = raw
  } else if (typeof raw === "string") {
    const s = raw.trim()
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null
    n = Number(s)
  } else {
    return null
  }
  if (!Number.isFinite(n) || n < 0 || n > 100) return null
  return n
}

/**
 * Strict parse of a native (non-normalized) rating value: finite number or
 * strictly-numeric string, range checked by the caller (only the
 * documented/observed RogerEbert 0-4 scale uses this fallback).
 */
function parseStrictNative(raw: unknown): number | null {
  let n: number
  if (typeof raw === "number") {
    n = raw
  } else if (typeof raw === "string") {
    const s = raw.trim()
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null
    n = Number(s)
  } else {
    return null
  }
  if (!Number.isFinite(n)) return null
  return n
}

/**
 * Lenient integer parse for MDBList/WhatsOn numeric flags. Accepts finite
 * numbers and strictly-numeric strings in integer or integer-valued decimal
 * form ("123", "123.0" — observed payload shape) and the documented missing
 * tokens ("N/A", "na", empty). Non-integer values (e.g. "12.5") are refused:
 * a chart position is never rounded or reinterpreted. Returns null when the
 * value is missing/malformed.
 */
function parseLenientInteger(raw: unknown): number | null {
  let n: number
  if (typeof raw === "number") {
    n = raw
  } else if (typeof raw === "string") {
    const s = raw.trim()
    if (!s || /^n\/?a$/i.test(s)) return null
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null
    n = Number(s)
  } else {
    return null
  }
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null
  return n
}

/** IMDb Top-250 window: only real chart positions badge, never clamped. */
const IMDB_TOP_RANKING_MAX = 250

/**
 * Parse the top-level MDBList `whatson_features` object (also served by the
 * Jellyfin MDBList plugin contract):
 *
 * `{ imdb_top_ranking, metacritic_must_see,
 *    rotten_tomatoes_critics_certified, rotten_tomatoes_users_certified }`
 *
 * Lenient on the wire, strict on the meaning:
 * - booleans only badge on an explicit `true` (null/false/"true"/junk never
 *   invent a certification);
 * - `imdb_top_ranking` accepts numbers and numeric strings ("123.0"), only
 *   integer positions 1..250 (out of range/malformed = none);
 * - anything that is not a plain object yields null.
 *
 * Returns null when nothing is renderable, so callers never carry an empty
 * flag object. Zero network/cache side effects: pure function of the already
 * fetched payload.
 */
export function parseMdbWhatsOnFeatures(raw: unknown): MdbListWhatsonFeatures | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  const ranking = parseLenientInteger(rec.imdb_top_ranking)
  const features: MdbListWhatsonFeatures = {
    imdbTopRanking: ranking !== null && ranking >= 1 && ranking <= IMDB_TOP_RANKING_MAX ? ranking : null,
    metacriticMustSee: rec.metacritic_must_see === true,
    rottenTomatoesCriticsCertified: rec.rotten_tomatoes_critics_certified === true,
    rottenTomatoesUsersCertified: rec.rotten_tomatoes_users_certified === true,
  }
  const any =
    features.imdbTopRanking !== null ||
    features.metacriticMustSee ||
    features.rottenTomatoesCriticsCertified ||
    features.rottenTomatoesUsersCertified
  return any ? features : null
}

/**
 * New-API normalized score with the `score_average` alias: both fields carry
 * the same 0-100 contract. `score` keeps precedence; `score_average` is only
 * consulted when `score` is missing or malformed (never a second scale).
 */
function parseMdbScore(raw: { score?: unknown; score_average?: unknown } | null | undefined): number | null {
  return parseStrictScore(raw?.score) ?? parseStrictScore(raw?.score_average)
}

function avg(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((a, b) => a + b, 0) / values.length
}

// parseRatingSources/resolveRatingSources: definiti in rating-weights.ts
// (foglia client-safe), ri-esportati sopra per compatibilità.

export function calculateAverageRating(
  ratings: AggregatedRatings | null,
  requestedSources?: string[]
): number | null {
  if (!ratings || !ratings.sources) return null
  const targetSources = requestedSources && requestedSources.length > 0
    ? requestedSources.map((s) => {
        const lower = s.toLowerCase()
        if (lower === "tomatoesaudience" || lower === "popcorn") return "popcorntime"
        if (lower === "myanimelist") return "mal"
        return lower
      })
    : DEFAULT_RATING_SOURCES

  const values: number[] = []
  for (const src of targetSources) {
    const val = ratings.sources[src]
    if (typeof val === "number" && !isNaN(val) && val > 0) {
      values.push(val)
    }
  }

  if (values.length === 0) return null
  return avg(values)
}

/**
 * Votanti da mettere accanto al voto ★: solo quando il voto mostrato è quello
 * di UNA fonte (le medie non hanno un conteggio) e coincide con il suo.
 */
export function displayedVoteCount(
  ratings: Pick<AggregatedRatings, "sources" | "votes"> | null,
  requestedSources: readonly string[],
  shownVote: number | null,
): number | null {
  if (!ratings || shownVote === null) return null
  const present = requestedSources.filter((s) => (ratings.sources[s] ?? 0) > 0)
  if (present.length !== 1 || ratings.sources[present[0]].toFixed(1) !== shownVote.toFixed(1)) return null
  return ratings.votes?.[present[0]] ?? null
}

/** Cap display colonna rating separati: oltre, la colonna destra mangia il poster. */
export { MAX_SEPARATE_RATINGS }

/** Fonti mostrate in percentuale invece che in decimi (valore /10 → `88%`). Storico. */
const PERCENT_SOURCES: ReadonlySet<string> = new Set(["tomatoes", "popcorntime"])

/** Con "scala nativa" attiva: altre fonti nativamente 0-100 mostrate in percentuale. */
const NATIVE_PERCENT_SOURCES: ReadonlySet<string> = new Set(["trakt", "anilist", "kitsu"])

/** Con "scala nativa" attiva: scala ≠ /10 mostrata com'è (100 = intero, altrimenti 1 decimale su /max). */
const NATIVE_MAX: Readonly<Record<string, number>> = { letterboxd: 5, rogerebert: 4, metacritic: 100, mdblist: 100 }

export interface SeparateRating {
  readonly id: string
  readonly value: number
  /** Scala nativa del provider (interruttore `sepnat`); assente/false = decimale /10 storico. */
  readonly native?: boolean
  /** Votanti da mostrare accanto al voto; assente = solo voto. */
  readonly votes?: number
}

/** Firma cache degli item separati: `native` aggiunge un suffisso solo quando attivo (chiavi storiche invariate). */
export function separateItemsKey(items: ReadonlyArray<{ id: string; value: number; native?: boolean; votes?: number }>): string {
  return items.map((i) => `${i.id}${i.value}${i.native ? "n" : ""}${i.votes ? `v${i.votes}` : ""}`).join(",")
}

/**
 * Sottoinsieme ordinato delle fonti aggregate per la colonna separata:
 * ordine di selezione `requestedSources`, skip valori mancanti/0, cap
 * MAX_SEPARATE_RATINGS (=5). Ritorna [] quando niente è mostrabile (il chiamante
 * ripiega sulla media ★).
 */
export function pickSeparateRatings(
  ratings: AggregatedRatings | null,
  requestedSources?: string[],
  max: number = MAX_SEPARATE_RATINGS,
  native = false,
  /** Allega i votanti (opzione `votes`). */
  withVoteCounts = false,
): SeparateRating[] {
  if (!ratings || !ratings.sources) return []
  const wanted = requestedSources && requestedSources.length > 0
    ? requestedSources.map((s) => s.trim().toLowerCase())
    : [...DEFAULT_RATING_SOURCES]
  const out: SeparateRating[] = []
  for (const src of wanted) {
    if (out.length >= max) break
    const v = ratings.sources[src]
    if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) continue
    const voters = withVoteCounts ? ratings.votes?.[src] : undefined
    out.push({ id: src, value: v, ...(native ? { native: true } : {}), ...(voters ? { votes: voters } : {}) })
  }
  return out
}

/**
 * Formato display di una fonte separata: `7.3` decimale, `88%` per la famiglia
 * percent. Con `native` (default off) scale native del provider (`3.9`, `86`,
 * `78%`); il valore resta /10 ovunque, cambia solo il testo.
 */
export function formatSeparateValue(source: string, value: number, native = false): string {
  const id = source.toLowerCase()
  if (PERCENT_SOURCES.has(id) || (native && NATIVE_PERCENT_SOURCES.has(id))) return `${Math.round(value * 10)}%`
  const max = native ? NATIVE_MAX[id] : undefined
  if (max === 100) return String(Math.round(value * 10))
  if (max) return `${(Math.round(((value * max) / 10) * 10) / 10).toFixed(1)}`
  return (Math.round(value * 10) / 10).toFixed(1)
}

export interface FetchAggregatedOptions {
  simklKey?: string | null
  /** Chiave OMDb: riempie imdb/tomatoes/metacritic richiesti e ancora mancanti. */
  omdbKey?: string | null
  tmdbId?: number | string | null
  mediaType?: "movie" | "tv" | "series" | "anime" | null
  wantSimkl?: boolean
  wantAnilist?: boolean
  wantKitsu?: boolean
  /** Voto TVmaze (serie/anime): opt-in, senza chiave. Solo senza `requestedSources`. */
  wantTvmaze?: boolean
  /** Voto IMDb via Cinemeta quando MDBList non lo fornisce (fallback sequenziale). */
  wantImdb?: boolean
  /**
   * Titolo per la ricerca JustWatch: abilita il fallback IMDb keyless
   * Cinemeta → JustWatch → MDBList. Assente = JustWatch saltato (mai a caso).
   */
  jwTitle?: string | null
  /**
   * Selezione esplicita delle fonti richieste (rsrc risolta dai caller).
   * Guida il routing dei provider: con selezione la selezione vince sui
   * flag want* (difesa in profondità: niente upstream per fonti non
   * richieste). Assente = legacy all-source (tutti i provider condizionali
   * attivi secondo i flag). Normalizzata (sort/dedupe) per la cache key,
   * mai per l'ordine di display (quello resta al computeVote dei caller).
   */
  requestedSources?: readonly string[] | null
  /**
   * Budget complessivo (ms) per primario + fallback + side provider
   * (clamp 300–10000). Il primario ne riceve una share limitata (60%) così
   * il fallback resta genuinamente utilizzabile; il totale non supera mai
   * la deadline del chiamante. Assente = legacy (solo timeout interni).
   */
  ratingWaitMs?: number | null
  /**
   * Voto TMDB diretto genuino (details.vote_average) applicato come overlay
   * request-specific su `sources.tmdb`: prevale sempre sul TMDB di MDBList
   * sia sui risultati freschi sia sulle cache hit, e colma il valore quando
   * MDBList non lo fornisce (quota/outage). La base cachata resta sempre
   * senza diretto, l'overlay si applica su copia alla restituzione e il voto
   * diretto non entra mai nel cache key né nella cache success (congelarlo
   * maschererebbe il recovery del provider). Vale solo dove tmdb è
   * richiesto (legacy) o esplicito in selezione. Solo voto TMDB genuino —
   * mai medie congelate da mapping/query.
   */
  tmdbFallbackVote?: number | null
  /** `details.vote_count` che accompagna `tmdbFallbackVote`. */
  tmdbFallbackVoteCount?: number | null
}

interface MdbListFetchResult {
  sources: Record<string, number> | null
  votes?: Record<string, number>
  isGenuineMiss: boolean
  /**
   * TTL scelto per la cache grezza da questa risposta (24h default, 7d solo
   * per film vecchi con data+tipo affidabili). Usato solo sulle scritture
   * success: miss/errori/abort non scrivono mai.
   */
  rawTtlMs: number
  /**
   * Task C — controparti osservate nel corpo risposta (solo evidenza per
   * l'alias-dedup, MAI routing): scritte solo sui 200 con JSON parsato,
   * altrimenti undefined. Mai usate per mutare l'identità in-flight.
   */
  observedImdb?: string | null
  observedTmdb?: number | null
  /**
   * Task C correction-2 — true when this result was hydrated from a cache
   * (L1 hit, KV L2, local disk) rather than a fresh upstream fetch. A
   * hydrated `rawTtlMs` is only the policy default (24h), never the
   * remaining lifetime of the absolute expiry, so joiner alias publishes
   * must be skipped for hydrated results (serve without new writes).
   */
  hydrated?: boolean
  /**
   * Normalized `whatson_features` from the SAME successful response (null
   * when absent/empty). Raw-cache hits carry them when the row was written by
   * the current version; legacy rows omit them and no extra fetch is ever
   * made to recover a flag.
   */
  whatsonFeatures?: MdbListWhatsonFeatures | null
}

// Fonti servite SOLO dai direct provider condizionali (Simkl diretto,
// AniList/Kitsu/TVmaze diretti): da sole non sono mai un motivo per chiamare
// MDBList. MAL resta coperta dall'aggregatore MDBList (vedi sotto).
const DIRECT_ONLY_SOURCES: ReadonlySet<string> = new Set(["simkl", "anilist", "kitsu", "tvmaze"])

// Fonti che MDBList può fornire (imdb anche via Cinemeta, tmdb anche diretto).
// Partizionano la whitelist con DIRECT_ONLY_SOURCES: tutto ciò che non è
// direct-only (inclusa MAL) può richiedere l'aggregatore MDBList.

// Versione del namespace cache rating: v3 = nuova media API tipizzata
// (api.mdblist.com) + segmentazione per tipo media e policy min-votes. Le
// entry pre-migrazione (v2, legacy `mdblist.com/api`) non devono mai
// influenzare la nuova normalizzazione né la nuova precedenza.
const RATINGS_CACHE_VERSION = "v3"

export type MdbMediaSegment = "movie" | "show" | "any"

/**
 * Caller media type → segmento path della nuova API: tv/series/show
 * collassano su `show`, solo un movie esplicito resta `movie`; tutto il
 * resto (anime, assente, sconosciuto) usa `any` documentato — mai retry
 * automatico su tipo sbagliato (il 404 resta un miss genuino).
 */
export function mdbMediaSegment(mediaType: unknown): MdbMediaSegment {
  const t = String(mediaType ?? "").trim().toLowerCase()
  if (t === "movie") return "movie"
  if (t === "tv" || t === "series" || t === "show") return "show"
  return "any"
}

/**
 * Task C — copertura voti via identificativo TMDB quando l'IMDb manca.
 *
 * Precedenza invariata: l'IMDb resta l'unica identità MDBList quando presente
 * (nessun cambio d'ordine, nessuna seconda chiamata sul 404). Solo senza un
 * IMDb utilizzabile — e solo con TMDB id numerico affidabile + tipo
 * esplicitamente normalizzabile (movie → movie, tv/series/show → show) — si
 * tenta UNA chiamata all'endpoint tipizzato TMDB. Tutto il resto (tipo
 * mancante/ambiguo come anime/any/assente, id non intero-positivo, IMDb
 * bare-numeric) salta MDBList del tutto: fallback diretti disponibili o null,
 * mai una chiamata. Mai bare-numeric come IMDb, mai tt fabbricati, mai tmdb
 * passato come IMDb ai direct provider/Cinemeta.
 *
 * Verificato live 2026-10-15 (sei campioni autorizzati, valori anonimi, no
 * chiavi): /imdb/movie/tt0111161 ≡ /tmdb/movie/278 e /imdb/show/tt0944947 ≡
 * /tmdb/show/1399 (stessi corpi); tipo-sbagliato 404 ≡ ignoto (no retry).
 */

/** IMDb utilizzabile: stringa `tt…` non vuota, senza spazi né query/fragment junk. I bare-numeric ("278") sono id TMDB, mai IMDb. */
export function isValidImdbId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 2 &&
    value.toLowerCase().startsWith("tt") &&
    !/^\d+$/.test(value) &&
    !/[\s?#\/\\&]/.test(value)
  )
}

/** TMDB id rigoroso: intero positivo safe (numero o stringa tutta-cifre); altrimenti null. */
export function parseTmdbId(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }
  if (typeof value === "string") {
    const s = value.trim()
    if (!/^\d+$/.test(s)) return null
    const n = Number(s)
    return Number.isSafeInteger(n) && n > 0 ? n : null
  }
  return null
}

/**
 * Tipo caller esplicito → segmento path TMDB; anime/assente/sconosciuto →
 * null (ambiguo: nessuna chiamata MDBList via TMDB, solo fallback diretti).
 */
export function mdbTmdbSegment(mediaType: unknown): "movie" | "show" | null {
  const t = String(mediaType ?? "").trim().toLowerCase()
  if (t === "movie") return "movie"
  if (t === "tv" || t === "series" || t === "show") return "show"
  return null
}

/**
 * Single-point URL della nuova API TMDB: `/tmdb/{movie|show}/{id}/?apikey=`
 * (query key solo quando esiste una chiave; keyless solo su override mock).
 * Nessun fallback legacy, nessun retry sull'altro tipo.
 */
export function buildMdbTmdbRatingsUrl(tmdbId: number, key: string | undefined, seg: "movie" | "show"): string {
  const path = `/tmdb/${seg}/${encodeURIComponent(String(tmdbId))}/`
  return key ? `${mdbApiBase()}${path}?apikey=${encodeURIComponent(key)}` : `${mdbApiBase()}${path}`
}

/** Gate caller-side: TMDB id affidabile + tipo esplicitamente normalizzabile (guard dei caller route/poster). */
export function isMdbTmdbIdentityUsable(tmdbId: unknown, mediaType: unknown): boolean {
  return parseTmdbId(tmdbId) !== null && mdbTmdbSegment(mediaType) !== null
}

/**
 * Single-point URL della nuova API: `/imdb/{seg}/{imdbId}/?apikey=` (query
 * key solo quando esiste una chiave; keyless solo su override mock). Nessun
 * fallback legacy, nessun append, nessun poll.
 */
export function buildMdbRatingsUrl(imdbId: string, key: string | undefined, seg: MdbMediaSegment): string {
  const path = `/imdb/${seg}/${encodeURIComponent(imdbId)}/`
  return key ? `${mdbApiBase()}${path}?apikey=${encodeURIComponent(key)}` : `${mdbApiBase()}${path}`
}

/**
 * Policy per-source minimum-votes: `PICTORIUM_RATING_MIN_VOTES` (fallback
 * legacy `POSTERIUM_*` via envWithFallback), default 10, 0 = disabilitato.
 * Tutto ciò che non è un intero non-negativo sano torna al default. Lettura
 * lazy per chiamata (test stubbano la env senza reload del modulo).
 */
export const RATING_MIN_VOTES_DEFAULT = 10
export function resolveRatingMinVotes(rawEnv?: string): number {
  const raw = rawEnv ?? envWithFallback("RATING_MIN_VOTES")
  if (raw === undefined) return RATING_MIN_VOTES_DEFAULT
  const s = raw.trim()
  if (!/^\d+$/.test(s)) return RATING_MIN_VOTES_DEFAULT
  const n = Number(s)
  if (!Number.isSafeInteger(n) || n < 0) return RATING_MIN_VOTES_DEFAULT
  return n
}

// Share del budget complessivo riservata al primario: il fallback riceve il
// resto e resta genuinamente utilizzabile.
const PRIMARY_BUDGET_SHARE = 0.6
/** Tetto JustWatch (fallback IMDb) quando il caller non passa un budget complessivo. */
const JW_IMDB_SHARE_FALLBACK_MS = 1200

function normalizeRequestedSources(raw: readonly string[] | null | undefined): string[] | null {
  if (!raw) return null
  const seen = new Set<string>()
  for (const s of raw) {
    const t = String(s ?? "").trim().toLowerCase()
    if (t) seen.add(t)
  }
  return seen.size > 0 ? [...seen] : null
}

function clampOverallBudget(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null
  return Math.min(Math.max(Math.floor(raw), 300), 10000)
}

function isGenuineDirectVote(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v > 0
}

function roundVote(v: number): number {
  return Math.round(Math.min(v, 10) * 10) / 10
}

// Media aritmetica storica: imdb+tmdb quando presenti, altrimenti tutte le
// fonti disponibili. Unico comportamento (vedi rating-weights.ts).
function averageFor(sources: Record<string, number>): number {
  const defaults: number[] = []
  if (typeof sources.imdb === "number") defaults.push(sources.imdb)
  if (typeof sources.tmdb === "number") defaults.push(sources.tmdb)
  return avg(defaults.length > 0 ? defaults : Object.values(sources))
}

/**
 * Overlay del voto TMDB diretto genuino (mai aggregate salvate/query):
 * vince su MDBList ANCHE sulle cache hit. Non muta mai l'oggetto cachato
 * condiviso: ritorna la base invariata quando non c'è niente da applicare,
 * una copia altrimenti.
 */
function withDirectTmdbOverlay(base: AggregatedRatings, vote: number | null, voters?: number | null): AggregatedRatings {
  if (vote === null) return base
  if (base.sources.tmdb === roundVote(vote) && (!voters || base.votes?.tmdb === voters)) return base
  const sources = { ...base.sources, tmdb: roundVote(vote) }
  const next: AggregatedRatings = { sources, average: averageFor(sources), count: Object.keys(sources).length }
  // Feature flags are request-independent payload data: the direct TMDB
  // overlay only touches the numeric rating and must never drop them.
  if (base.whatsonFeatures) next.whatsonFeatures = base.whatsonFeatures
  if (base.partial) next.partial = true
  const votes = { ...base.votes }
  setVoters(votes, "tmdb", voters)
  return inheritMdbPrefill(base, withVotes(next, votes))
}

/** Conteggio valido oppure niente: mai il conteggio di un altro voto. */
function setVoters(votes: Record<string, number>, source: string, n: unknown): void {
  if (typeof n === "number" && Number.isInteger(n) && n > 0) votes[source] = n
  else delete votes[source]
}

function withVotes(result: AggregatedRatings, votes: Record<string, number>): AggregatedRatings {
  if (Object.keys(votes).length > 0) result.votes = { ...votes }
  return result
}

/** Risultato con il solo voto TMDB diretto. */
function directTmdbResult(vote: number, voters?: number | null): AggregatedRatings {
  const rounded = roundVote(vote)
  const votes: Record<string, number> = {}
  setVoters(votes, "tmdb", voters)
  return withVotes({ sources: { tmdb: rounded }, average: rounded, count: 1 }, votes)
}

/**
 * Signal di fase: scatta al primo tra abort del chiamante e budget di fase.
 * Timer e listener sempre puliti all'uscita (niente leak, niente zombie).
 */
function phaseSignal(
  parent: AbortSignal | undefined | null,
  ms: number | undefined,
): { signal: AbortSignal | undefined; cleanup: () => void } {
  if (ms === undefined) return { signal: parent ?? undefined, cleanup: () => undefined }
  const ctrl = new AbortController()
  const timer = setTimeout(() => {
    try {
      ctrl.abort(new DOMException("Aborted", "AbortError"))
    } catch { /* noop */ }
  }, Math.max(1, Math.floor(ms)))
  let onAbort: (() => void) | undefined
  if (parent) {
    if (parent.aborted) {
      clearTimeout(timer)
      try {
        ctrl.abort((parent as unknown as { reason?: unknown }).reason)
      } catch { /* noop */ }
    } else {
      onAbort = () => {
        clearTimeout(timer)
        try {
          ctrl.abort((parent as unknown as { reason?: unknown }).reason)
        } catch { /* noop */ }
      }
      parent.addEventListener("abort", onAbort, { once: true })
    }
  }
  return {
    signal: ctrl.signal,
    cleanup: () => {
      clearTimeout(timer)
      if (onAbort && parent) parent.removeEventListener("abort", onAbort)
    },
  }
}

// Join di un side provider col residuo di budget: oltre il budget vale come
// transient (null), mai oltre la deadline del chiamante. Timer sempre pulito;
// il fetch orfano viene abortito dal signal upstream (finally del chiamante).
async function joinSide<T>(promise: Promise<T> | null, ms: number | undefined, fallback: T): Promise<T> {
  if (!promise) return fallback
  if (ms === undefined) {
    try {
      return await promise
    } catch {
      return fallback
    }
  }
  if (ms <= 0) return fallback
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new DOMException("Aborted", "AbortError")), Math.max(1, Math.floor(ms)))
      }),
    ])
  } catch {
    return fallback
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * Task C — controparti osservate nel corpo risposta MDBList (solo campi id
 * espliciti `*_id`, mai bare `imdb`/`tmdb` che possono essere altro): evidenza
 * per l'alias-dedup della cache grezza, mai per il routing né per mutare
 * l'identità in-flight.
 */
function observeMdbCounterparts(data: unknown): { imdb: string | null; tmdb: number | null } {
  if (typeof data !== "object" || data === null) return { imdb: null, tmdb: null }
  const rec = data as Record<string, unknown>
  const imdbRaw = rec.imdb_id ?? rec.imdbid ?? rec.imdbId
  const tmdbRaw = rec.tmdb_id ?? rec.tmdbid ?? rec.tmdbId
  return {
    imdb: isValidImdbId(imdbRaw) ? (imdbRaw as string) : null,
    tmdb: parseTmdbId(tmdbRaw),
  }
}

/** One MDBList media object (GET body, or one batch item) as a fetch result. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseMdbMedia(data: any): MdbListFetchResult {
  const ratings = data?.ratings
  const sources: Record<string, number> = {}
  const votes: Record<string, number> = {}
  const minVotes = resolveRatingMinVotes()

  // Root mdblist score: 0-100 on the new API (either `score` or its
  // `score_average` alias — same strict contract), always /10. Strict:
  // only finite numbers (or strictly-numeric strings) in 0-100 count;
  // Infinity/>100/junk partials are unavailable, never normalized.
  const rootScore = parseMdbScore(data)
  if (rootScore !== null && rootScore > 0) {
    sources.mdblist = Math.round((rootScore / 10) * 10) / 10
  }

  if (Array.isArray(ratings) && ratings.length > 0) {
    const ALL_SOURCES = new Set<string>(SUPPORTED_RATING_SOURCES)

    for (const item of ratings) {
      let src = (item?.source || item?.name || item?.provider || "").toLowerCase().replace(/[-_]/g, "")
      if (src === "myanimelist") src = "mal"
      if (src === "popcorn" || src === "rtaudience" || src === "audience" || src === "tomatoesaudience") src = "popcorntime"
      if (!ALL_SOURCES.has(src)) continue

      // Per-source minimum votes (field `votes` only, no aliases): ONLY a
      // known finite NON-NEGATIVE INTEGER count below the threshold filters
      // the source out. Negative/fractional/NaN/Infinity/non-numeric counts
      // are malformed → kept as unknown (never invent a count); null/missing
      // likewise kept. RogerEbert is exempt (votes structurally null there).
      if (src !== "rogerebert" && minVotes > 0) {
        const vt: unknown = (item as { votes?: unknown })?.votes
        if (typeof vt === "number" && Number.isInteger(vt) && vt >= 0 && vt < minVotes) continue
      }

      // New-API contract: `score` is the numeric 0-100 normalized value for
      // EVERY source — always /10, never the legacy >10 heuristic. Only a
      // strict finite 0-100 score normalizes (Infinity/>100/junk partial
      // strings are unavailable, never rendered). When score is null/missing
      // the source is unavailable — EXCEPT the documented/observed
      // RogerEbert native 0-4 scale (verified live sample value 3.5 with
      // null score): native*2.5 there only. No generic toTen/value heuristic
      // for other sources (a missing-score trakt value in 100-scale must
      // never be reinterpreted as x/10).
      let normalized: number | null = null
      const scoreNum = parseMdbScore(item)
      if (scoreNum !== null && scoreNum > 0) {
        // New-API score is ALWAYS 0-100 (even below 10): unconditional /10,
        // never the legacy >10 heuristic.
        normalized = scoreNum / 10
      } else if (src === "rogerebert") {
        const native = parseStrictNative(item?.value ?? item?.rating)
        if (native !== null && native > 0 && native <= 4) {
          normalized = native * 2.5
        }
      }

      if (normalized !== null && !isNaN(normalized) && normalized > 0 && !sources[src]) {
        sources[src] = Math.round(normalized * 10) / 10
        setVoters(votes, src, (item as { votes?: unknown }).votes)
      }
    }
  }

  const hasSources = Object.keys(sources).length > 0
  const observed = observeMdbCounterparts(data)
  const whatsonFeatures = parseMdbWhatsOnFeatures(data?.whatson_features)
  return {
    sources: hasSources ? sources : null,
    votes,
    isGenuineMiss: !hasSources,
    rawTtlMs: mdbRawTtlForData(data),
    observedImdb: observed.imdb,
    observedTmdb: observed.tmdb,
    // Features travel only with a usable source map: a response without
    // ratings never produces an aggregated result to badge.
    whatsonFeatures: hasSources ? whatsonFeatures : null,
  }
}

/**
 * One MDBList request with the shared timeout, breaker and quota handling.
 * "miss" = a non-ok status that says the title is unknown (meaningful for the
 * single GET only), "transient" = never cached.
 */
async function requestMdb(
  url: string,
  init: RequestInit,
  key?: string,
  signal?: AbortSignal,
  batchSize = 0,
): Promise<{ status: "ok"; data: unknown } | { status: "miss" | "transient" }> {
  if (mdbBreakerFor(key).isOpen()) return { status: "transient" }
  if (key && (mdbAuthFailedUntil.get(mdbBreakerId(key)) ?? 0) > Date.now()) return { status: "transient" }

  try {
    const timeoutSignal = AbortSignal.timeout(MDBLIST_TIMEOUT_MS)
    let combined: AbortSignal = timeoutSignal
    if (signal) {
      if (typeof (AbortSignal as unknown as { any?: unknown }).any === "function") {
        combined = (AbortSignal as unknown as { any: (s: AbortSignal[]) => AbortSignal }).any([signal, timeoutSignal])
      } else {
        const ctrl = new AbortController()
        const onAbort = () => ctrl.abort((signal as unknown as { reason?: unknown })?.reason ?? timeoutSignal.reason)
        if (signal.aborted || timeoutSignal.aborted) ctrl.abort()
        else {
          signal.addEventListener("abort", onAbort, { once: true })
          timeoutSignal.addEventListener("abort", onAbort, { once: true })
        }
        combined = ctrl.signal
      }
    }
    recordMdbRequest(batchSize > 0 ? "ratingBatch" : "ratingGet", batchSize)
    const res = await timedFetch(
      url,
      { ...init, signal: combined }
    )
    // Mock-server runs (MDBLIST_API_URL set) stay isolated from quota state:
    // no parking is read or recorded there, keeping E2E deterministic.
    const quotaIsolated = !!process.env.MDBLIST_API_URL
    const quotaHeaders = { get: (n: string) => res.headers.get(n) }
    if (res.status === 429) {
      // Daily quota exhaustion (remaining 0 + trustworthy future reset) parks
      // ONLY this key until reset: no global breaker trip (healthy other-key
      // traffic must keep flowing) and no genuine-miss flag (the title exists,
      // the key is just spent). Any other 429 is burst throttling → existing
      // transient handling with Retry-After backoff.
      if (!quotaIsolated && key && noteMdbQuotaExhausted429(quotaHeaders, key)) {
        return { status: "transient" }
      }
      mdbBreakerFor(key).recordFailure(parseRetryAfterMs((n) => res.headers.get(n)))
      return { status: "transient" }
    }
    if (res.status >= 500) {
      mdbBreakerFor(key).recordFailure(parseRetryAfterMs((n) => res.headers.get(n)))
      return { status: "transient" }
    }
    if (res.status === 401 || res.status === 403) {
      // Auth failure (bad/revoked key): transient, never a title miss and
      // never a breaker trip — the title may exist, the credential does not.
      if (key) {
        if (mdbAuthFailedUntil.size >= MDB_BREAKER_MAX_KEYS) mdbAuthFailedUntil.delete(mdbAuthFailedUntil.keys().next().value!)
        mdbAuthFailedUntil.set(mdbBreakerId(key), Date.now() + MDB_AUTH_FAIL_TTL_MS)
      }
      return { status: "transient" }
    }
    if (!res.ok) {
      // Only "unknown title" answers are worth persisting as a miss.
      return { status: res.status === 404 || res.status === 400 ? "miss" : "transient" }
    }
    // Last-token success (remaining 0) still returns its data: parking only
    // affects FUTURE keyed calls, decided after the cache layers below.
    if (!quotaIsolated && key) noteMdbQuotaSuccess(quotaHeaders, key)
    mdbBreakerFor(key).recordSuccess()
    const raw = await res.json()
    return { status: "ok", data: raw?.data ?? raw }
  } catch (e) {
    if (!signal?.aborted) mdbBreakerFor(key).recordFailure()
    log.error("MDBList fetch failed", { error: e instanceof Error ? e.message : String(e) })
    return { status: "transient" }
  }
}

async function fetchMdbListSourcesUpstream(
  url: string,
  key?: string,
  signal?: AbortSignal,
): Promise<MdbListFetchResult> {
  const res = await requestMdb(url, {}, key, signal)
  if (res.status === "ok") return parseMdbMedia(res.data)
  return { ...transientMdbResult(), isGenuineMiss: res.status === "miss" }
}

// ---------------------------------------------------------------------------
// Micro-batcher: raw misses of the same (key, provider, type) collected for a
// short window go out as ONE `POST /{provider}/{type}/ {"ids":[…]}`, which
// MDBList counts as a single request (up to 200 ids). Unknown ids are omitted
// from the response and the order is not preserved. A lone id keeps the GET.
// A failed batch is transient for every id: never fan out to single GETs.
// ---------------------------------------------------------------------------

const MDB_BATCH_MAX_IDS = 200
const MDB_BATCH_WINDOW_DEFAULT_MS = 75

/** 0 = batching off (also under a mock MDBLIST_API_URL, which only serves GET). */
function mdbBatchWindowMs(): number {
  if (process.env.MDBLIST_API_URL) return 0
  const n = Number(envWithFallback("MDBLIST_BATCH_WINDOW_MS") || MDB_BATCH_WINDOW_DEFAULT_MS)
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 500) : MDB_BATCH_WINDOW_DEFAULT_MS
}

interface MdbBatchWaiter {
  id: string
  url: string
  signal: AbortSignal
  onSend: () => void
  resolve: (result: MdbListFetchResult) => void
}

interface MdbBatch {
  provider: "imdb" | "tmdb"
  seg: MdbMediaSegment
  key: string | undefined
  waiters: MdbBatchWaiter[]
  timer: ReturnType<typeof setTimeout>
}

const mdbBatches = new Map<string, MdbBatch>()

async function fetchMdbListSourcesBatched(
  provider: "imdb" | "tmdb",
  seg: MdbMediaSegment,
  id: string,
  url: string,
  key: string | undefined,
  signal: AbortSignal,
  onSend: () => void,
): Promise<MdbListFetchResult> {
  const windowMs = mdbBatchWindowMs()
  if (windowMs === 0) {
    if (signal.aborted) return transientMdbResult()
    if (key && !process.env.MDBLIST_API_URL) {
      if (isMdbKeyParked(key)) return transientMdbResult()
    }
    onSend()
    return fetchMdbListSourcesUpstream(url, key)
  }
  return new Promise((resolve) => {
    const groupKey = `${provider}:${seg}:${mdbBreakerId(key)}`
    let batch = mdbBatches.get(groupKey)
    if (!batch) {
      batch = { provider, seg, key, waiters: [], timer: setTimeout(() => void flushMdbBatch(groupKey), windowMs) }
      mdbBatches.set(groupKey, batch)
    }
    batch.waiters.push({ id, url, signal, onSend, resolve })
    if (batch.waiters.length >= MDB_BATCH_MAX_IDS) void flushMdbBatch(groupKey)
  })
}

async function flushMdbBatch(groupKey: string): Promise<void> {
  const batch = mdbBatches.get(groupKey)
  if (!batch) return
  mdbBatches.delete(groupKey)
  clearTimeout(batch.timer)
  const { provider, seg, key } = batch
  // Callers gone before the send cost nothing.
  const live = batch.waiters.filter((w) => {
    if (!w.signal.aborted) return true
    w.resolve(transientMdbResult())
    return false
  })
  if (live.length === 0) return
  // Another request may have exhausted the quota while this batch was queued.
  if (key && !process.env.MDBLIST_API_URL && isMdbKeyParked(key)) {
    for (const w of live) w.resolve(transientMdbResult())
    return
  }
  for (const w of live) w.onSend()
  if (live.length === 1) {
    const [only] = live
    only.resolve(await fetchMdbListSourcesUpstream(only.url, key))
    return
  }
  const query = key ? `?apikey=${encodeURIComponent(key)}` : ""
  const res = await requestMdb(
    `${mdbApiBase()}/${provider}/${seg}/${query}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: live.map((w) => w.id) }) },
    key,
    undefined,
    live.length,
  )
  const items = res.status === "ok" && Array.isArray(res.data) ? res.data : null
  const byId = new Map<string, unknown>()
  for (const item of items ?? []) {
    const id = item?.ids?.[provider]
    if (id !== undefined && id !== null) byId.set(String(id), item)
  }
  // Items that match nothing we asked for = unexpected shape, not 200 misses.
  const usable = items !== null && (items.length === 0 || live.some((w) => byId.has(w.id)))
  for (const w of live) {
    const item = byId.get(w.id)
    if (!usable) w.resolve(transientMdbResult())
    else if (item === undefined) w.resolve({ ...transientMdbResult(), isGenuineMiss: true })
    else w.resolve(parseMdbMedia(item))
  }
}

/**
 * Warm the raw cache for a catalog page about to be served, so its posters cost
 * one batched request instead of one each. Fire-and-forget; no-op without a key
 * or with batching off. Non tt / tmdb: ids are ignored.
 */
export function prefillMdbRatings(
  titles: { id: string; type: string }[],
  key: string | undefined,
  requestedSources?: readonly string[],
): void {
  if (!key || mdbBatchWindowMs() === 0) return
  if (requestedSources && !requestedSources.some((s) => s !== "imdb" && s !== "tmdb" && !DIRECT_ONLY_SOURCES.has(s))) return
  for (const { id, type } of titles) {
    const imdbId = /^tt\d+$/.test(id) ? id : null
    const tmdbId = imdbId ? null : parseTmdbId(/^tmdb:(\d+)$/.exec(id)?.[1])
    if (!imdbId && tmdbId === null) continue
    void fetchMdbListSources({ imdbId, tmdbId }, key, undefined, type, "catalog").catch(() => {})
  }
}

// ---------------------------------------------------------------------------
// MDBList request reduction: raw provider cache + inflight dedup.
//
// La risposta grezza MDBList dipende SOLO da (identità, chiave API): la
// selezione badge (rsrc) filtra a valle, mai sull'upstream. L'identità è la
// stringa IMDb (`tt…`) oppure `tmdb{numerico}` per il path TMDB (task C): i
// due namespace non collidono mai (`tt…` vs `tmdb…`) e il segmento tipo
// (movie/show/any) resta parte della chiave (film278 ≠ show278). La cache
// grezza riusa quindi una sola risposta di successo tra selezioni diverse
// dello stesso imdb/key; la cache aggregata per-selezione resta invariata
// sopra (6h). La grezza vive più a lungo: 24h di default, 7d solo per film
// vecchi con data di uscita + tipo affidabili dalla stessa risposta (mai
// richieste extra, mai TMDB solo per il TTL). Solo successi (sources
// non-vuoto); errori/abort/miss genuini non entrano mai qui (i miss genuini
// restano nella negative cache per-selezione) e quindi non raggiungono mai
// la KV.
// Alias-dedup (task C): quando il caller conosce GIÀ una coppia IMDb+TMDB
// (stessa chiamata: imdbId + tmdbId con tipo esplicito) oppure il corpo
// risposta osserva la controparte, il successo scrive ANCHE la entry grezza
// della controparte (stesse sources, stesso TTL, nessuna fetch extra).
// Coppia nota SIMULTANEA: la entry owned è pre-registrata sotto entrambe le
// chiavi (primaria + controparte caller-known, ≤2 chiavi bounded, rimosse al
// settle) e il join vale in entrambi gli ordini di arrivo — una sola fetch,
// trasporto del primo arrivato (IMDb-first quando il primo ha l'IMDb, TMDB
// quando solo il primo ha TMDB), stessa identità owned immutabile, abort di
// un subscriber non interrompe l'altro. Il joiner via controparte pubblica
// la propria chiave dopo il successo condiviso solo a evidenza unanime E solo
// su successo upstream fresco (correction-2: un risultato idratato dalla
// cache — KV/disco/L1 vicino alla scadenza — serve il joiner senza nuove
// scritture alias, mai con un TTL fresco che rinnovrebbe la scadenza
// assoluta originale); se
// la risposta condivisa smentisce la sua pretesa non consuma né pubblica
// nulla e rifetcha sotto la propria identità (coppie in conflitto: due fetch,
// nessun alias maligno in nessuna cache).
// Evidenza unanime o niente: se caller e risposta osservata si contraddicono,
// le entry restano intenzionalmente separate (mai coalescing maligno, mai
// mutazione dell'identità in-flight sulla base della risposta, mai mappa
// alias illimitata, mai richieste di risoluzione id). Coppie ignote restano
// entry separate documentate. Riuso sequenziale (correction-2): una entry
// TMDB-only cachata in precedenza (senza IMDb osservato, quindi senza alias)
// serve poi una coppia caller-known IMDb+TMDB senza nuova fetch e SENZA
// copia sulla chiave primaria (nessun rinnovo della scadenza assoluta).
// Persistenza al restart: la cacheSet grezza scrive già in KV L2 con
// envelope timestamp+TTL assoluti (stessa integrazione esistente degli altri
// namespace); la lettura idrata da KV su miss L1 conservando la scadenza
// originale (mai sliding). In file-mode (VPS senza KV) la stessa semantica
// vive su disco via lib/mdblist-raw-cache.ts (un JSON per identità sotto
// DATA_DIR/mdblist-raw, TTL assoluto conservato, solo successi, fail-open):
// idratazione posseduta dentro l'operazione condivisa, write fire-and-forget.
// Isolamento identità+hash-chiave (`tt…` o `tmdb…`), mai plaintext.
// ---------------------------------------------------------------------------

/** Freschezza della cache grezza MDBList per uscite recenti o ignote: 48h. */
export const MDB_RAW_TTL_MS = 48 * 60 * 60 * 1000
/** Titoli (film e serie) usciti da oltre la finestra recente: 7d, il massimo
 *  consentito da MDBList per la cache locale. */
export const MDB_RAW_SETTLED_TTL_MS = 7 * 24 * 60 * 60 * 1000

function mdbResponseYear(rec: Record<string, unknown>): number | null {
  // Conservative explicit field: only `year` (number or "YYYY"). Aliases such
  // as release_year/releaseYear are not documented for the detail endpoint.
  const v = rec.year
  const n = typeof v === "number"
    ? v
    : typeof v === "string" && /^\d{4}$/.test(v.trim()) ? parseInt(v.trim(), 10) : NaN
  if (Number.isFinite(n) && n >= 1800 && n <= 2100) return n
  return null
}

/**
 * Strict parse of a `released` value: Date.parse normalizes impossible ISO
 * calendar dates (e.g. 2020-02-30 becomes Mar 1) instead of returning NaN,
 * which would wrongly grant the 7d TTL. When an ISO date prefix is present
 * its components must form a real calendar date, otherwise NaN (→ 48h).
 * Non-ISO strings fall back to Date.parse as-is.
 */
function parseMdbReleasedMs(value: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim())
  if (m) {
    const y = Number(m[1])
    const mo = Number(m[2])
    const d = Number(m[3])
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return NaN
    const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate()
    if (d > dim) return NaN
  }
  return Date.parse(value)
}

/**
 * Anno che dimostra da solo un'età oltre la finestra recente: l'uscita può
 * essere tarda fino al 31 dicembre dell'anno, quindi l'anno prova >14 giorni
 * solo dall'anno successivo in poi con margine (15 gennaio in UTC, stessa
 * convenzione pass-only dei badge novità ma dal lato prudente).
 */
function isReliablyOldYear(year: number, nowMs: number): boolean {
  const nowYear = new Date(nowMs).getUTCFullYear()
  if (nowYear > year + 1) return true
  // A year-only value may mean as late as Dec 31 23:59 of that year, so the
  // previous year proves >14 full days only strictly AFTER Jan 15 00:00 UTC
  // (Jan 15 midnight exactly is not enough).
  if (nowYear === year + 1) return nowMs > Date.UTC(nowYear, 0, 15)
  return false
}

/**
 * TTL grezzo per una risposta MDBList già scaricata (shape `data`, dopo
 * l'unwrap `raw?.data ?? raw` dell'upstream): 7d per film e serie con uscita
 * affidabile oltre la finestra recente (TWO_WEEKS_MS, stessa dei badge novità;
 * per le serie è la prima messa in onda), 48h in ogni altro caso — data
 * mancante/futura/non parsabile. Pura e senza rete: i metadati temporali
 * vengono dalla risposta esistente, mai da fetch extra.
 */
export function mdbRawTtlForData(data: unknown, nowMs: number = Date.now()): number {
  if (typeof data !== "object" || data === null) return MDB_RAW_TTL_MS
  const rec = data as Record<string, unknown>
  const releasedRaw = rec.released
  const released = typeof releasedRaw === "string" && releasedRaw.trim() ? releasedRaw.trim() : null
  if (released !== null) {
    // Data anno-solo ("1994"): tratta come anno, non come 1° gennaio.
    const yearOnly = /^\d{4}$/.test(released) ? parseInt(released, 10) : NaN
    if (Number.isFinite(yearOnly)) {
      return isReliablyOldYear(yearOnly, nowMs) ? MDB_RAW_SETTLED_TTL_MS : MDB_RAW_TTL_MS
    }
    const ms = parseMdbReleasedMs(released)
    if (!Number.isFinite(ms)) return MDB_RAW_TTL_MS
    return ms <= nowMs - TWO_WEEKS_MS ? MDB_RAW_SETTLED_TTL_MS : MDB_RAW_TTL_MS
  }
  const y = mdbResponseYear(rec)
  if (y === null) return MDB_RAW_TTL_MS
  return isReliablyOldYear(y, nowMs) ? MDB_RAW_SETTLED_TTL_MS : MDB_RAW_TTL_MS
}

/**
 * Chiave grezza per identità MDBList: `identity` è la stringa IMDb (`tt…`)
 * oppure `tmdb{numerico}` per il path TMDB (mai bare-numeric: `tt…` vs
 * `tmdb…` non collidono mai; il segmento tipo isola film278 da show278).
 */
function mdbRawCacheKey(identity: string, key: string | undefined, seg: MdbMediaSegment, minVotes: number): string {
  const keyHash = key ? crypto.createHash("sha1").update(key).digest("hex").slice(0, 8) : "nomk"
  return `mdb:raw:${RATINGS_CACHE_VERSION}:${seg}:${identity}:${keyHash}:mv${minVotes}`
}

interface MdbRawInflight {
  promise: Promise<MdbListFetchResult>
  controller: AbortController
  subscribers: number
  settled: boolean
  /** Richiesta partita (quota spesa): non si abortisce più. */
  sent: boolean
  /** Chiavi che puntano a questa entry: primaria + eventuale controparte
   * caller-known (coppia IMDb+TMDB già nota). Sempre bounded (≤2). */
  keys: string[]
}

const mdbRawInflight = new Map<string, MdbRawInflight>()

/** Rimuove una entry da TUTTE le sue chiavi (solo dove punta ancora lei). */
function unregisterMdbRawInflight(entry: MdbRawInflight): void {
  for (const k of entry.keys) {
    if (mdbRawInflight.get(k) === entry) mdbRawInflight.delete(k)
  }
}

/** Solo per i test: abortisce e svuota le inflight grezze MDBList. */
export function __resetMdbRawForTest(): void {
  for (const entry of mdbRawInflight.values()) {
    try {
      entry.controller.abort(new DOMException("Aborted", "AbortError"))
    } catch { /* noop */ }
  }
  mdbRawInflight.clear()
  for (const batch of mdbBatches.values()) clearTimeout(batch.timer)
  mdbBatches.clear()
}

function transientMdbResult(): MdbListFetchResult {
  return { sources: null, isGenuineMiss: false, rawTtlMs: MDB_RAW_TTL_MS }
}

/**
 * L1/L2 raw cache payload (v2): sources plus the same-response feature flags.
 * Legacy entries written before this shape are plain numeric maps and are
 * still read fail-closed (sources served, features omitted) — no row is ever
 * discarded for lacking features, and no feature is ever invented.
 */
interface MdbRawCacheValue {
  s: Record<string, number>
  f?: MdbListWhatsonFeatures
  n?: Record<string, number>
}

function writeRawCacheValue(sources: Record<string, number>, features?: MdbListWhatsonFeatures | null, votes?: Record<string, number>): MdbRawCacheValue {
  const value: MdbRawCacheValue = features ? { s: { ...sources }, f: features } : { s: { ...sources } }
  if (votes && Object.keys(votes).length > 0) value.n = { ...votes }
  return value
}

function isNumericSources(raw: unknown): raw is Record<string, number> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false
  const entries = Object.entries(raw)
  if (entries.length === 0) return false
  for (const [, v] of entries) {
    if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return false
  }
  return true
}

function readRawCacheValue(raw: unknown): { sources: Record<string, number>; votes?: Record<string, number>; whatsonFeatures?: MdbListWhatsonFeatures } | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  if (rec.s !== undefined) {
    if (!isNumericSources(rec.s)) return null
    const votes = isNumericSources(rec.n) ? { votes: { ...rec.n } } : {}
    const rawFeatures = rec.f
    if (typeof rawFeatures !== "object" || rawFeatures === null || Array.isArray(rawFeatures)) {
      return { sources: { ...rec.s }, ...votes }
    }
    const f = rawFeatures as Record<string, unknown>
    const rank = typeof f.imdbTopRanking === "number" && Number.isInteger(f.imdbTopRanking)
      && f.imdbTopRanking >= 1 && f.imdbTopRanking <= 250
      ? f.imdbTopRanking
      : null
    const features: MdbListWhatsonFeatures = {
      imdbTopRanking: rank,
      metacriticMustSee: f.metacriticMustSee === true,
      rottenTomatoesCriticsCertified: f.rottenTomatoesCriticsCertified === true,
      rottenTomatoesUsersCertified: f.rottenTomatoesUsersCertified === true,
    }
    const any = features.imdbTopRanking !== null
      || features.metacriticMustSee
      || features.rottenTomatoesCriticsCertified
      || features.rottenTomatoesUsersCertified
    return any
      ? { sources: { ...rec.s }, ...votes, whatsonFeatures: features }
      : { sources: { ...rec.s }, ...votes }
  }
  // Legacy shape: bare numeric source map.
  if (isNumericSources(raw)) return { sources: { ...raw } }
  return null
}

/** Cached raw value (ratings or genuine-miss marker) as a fetch result. */
function cachedMdbResult(cached: {
  sources: Record<string, number>
  votes?: Record<string, number>
  whatsonFeatures?: MdbListWhatsonFeatures
}, raw?: unknown): MdbListFetchResult {
  if (cached.sources.miss) return { sources: null, isGenuineMiss: true, rawTtlMs: MDB_RAW_TTL_MS, hydrated: true }
  const result: MdbListFetchResult = { sources: { ...cached.sources }, votes: cached.votes, isGenuineMiss: false, rawTtlMs: MDB_RAW_TTL_MS, hydrated: true, whatsonFeatures: cached.whatsonFeatures ?? null }
  return raw && typeof raw === "object" ? inheritMdbPrefill(raw, result) : result
}

/**
 * Task C — chiavi grezze alias per una coppia IMDb+TMDB affidabile. Ritorna al
 * massimo la chiave della controparte (mai la primaria stessa). Regole:
 * - primaria IMDb: alias `tmdb{n}` sotto tmdbSeg (richiede tipo esplicito);
 *   candidati il tmdb del caller e/o quello osservato nella risposta; se
 *   entrambi presenti ma diversi → conflitto → nessun alias;
 * - primaria TMDB (gira solo senza IMDb): alias IMDb sotto mdbSeg dal solo id
 *   osservato nella risposta.
 * Entrambi i lati sono già validati (mai bare-numeric, mai tt fabbricati).
 */
function mdbAliasRawKeys(
  primary: "imdb" | "tmdb",
  lookup: { imdbId: string | null; tmdbId: number | null },
  mdbSeg: MdbMediaSegment,
  tmdbSeg: "movie" | "show" | null,
  minVotes: number,
  key: string | undefined,
  result: MdbListFetchResult,
  rawKey: string,
): string[] {
  if (primary === "imdb") {
    if (tmdbSeg === null) return []
    const callerTmdb = lookup.tmdbId
    const observedTmdb = result.observedTmdb ?? null
    if (callerTmdb !== null && observedTmdb !== null && callerTmdb !== observedTmdb) return []
    const aliasTmdb = callerTmdb ?? observedTmdb
    if (aliasTmdb === null) return []
    const aliasKey = mdbRawCacheKey(`tmdb${aliasTmdb}`, key, tmdbSeg, minVotes)
    return aliasKey === rawKey ? [] : [aliasKey]
  }
  const observedImdb = result.observedImdb ?? null
  if (observedImdb === null) return []
  const aliasKey = mdbRawCacheKey(observedImdb, key, mdbSeg, minVotes)
  return aliasKey === rawKey ? [] : [aliasKey]
}

/**
 * Ingresso unico all'upstream MDBList: cache grezza per identità
 * (imdbId o `tmdb{id}`+key hash, vedi mdbRawCacheKey) + coalescing delle fetch
 * concorrenti sulla stessa identità. Task C: l'IMDb vince quando presente
 * (stesso path/chiavi/ordine di prima); senza IMDb ma con TMDB id + tipo
 * esplicito si usa il path tipizzato TMDB; senza nessuna identità utilizzabile
 * si ritorna transient senza toccare la rete. L'upstream gira sul signal
 * POSSEDUTO dall'inflight (mai sul signal del chiamante): l'abort/timeout di
 * un subscriber interrompe solo la sua attesa (raceWithAbort), mai il lavoro
 * altrui. L'owned controller è abortito solo quando resta senza subscriber
 * oppure alla scadenza del timeout interno (fetchMdbListSourcesUpstream ha già
 * MDBLIST_TIMEOUT_MS), quindi niente leak oltre il timeout. Errori/abort non
 * sono mai cachati.
 */
async function fetchMdbListSources(
  lookup: { imdbId: string | null; tmdbId: number | null },
  key: string | undefined,
  signal?: AbortSignal,
  mediaType?: string | null,
  origin: "lookup" | "catalog" = "lookup",
): Promise<MdbListFetchResult> {
  const mdbSeg = mdbMediaSegment(mediaType)
  const tmdbSeg = mdbTmdbSegment(mediaType)
  const minVotes = resolveRatingMinVotes()
  // Primaria: IMDb quando presente (nessun cambio d'ordine, nessun secondo
  // tentativo sul 404); altrimenti il path TMDB solo con tipo esplicito.
  const useImdb = lookup.imdbId !== null
  const useTmdb = !useImdb && lookup.tmdbId !== null && tmdbSeg !== null
  if (!useImdb && !useTmdb) return transientMdbResult()
  const seg: MdbMediaSegment = useImdb ? mdbSeg : (tmdbSeg as MdbMediaSegment)
  const identity = useImdb ? (lookup.imdbId as string) : `tmdb${lookup.tmdbId as number}`
  const upstreamUrl = useImdb
    ? buildMdbRatingsUrl(lookup.imdbId as string, key, mdbSeg)
    : buildMdbTmdbRatingsUrl(lookup.tmdbId as number, key, tmdbSeg as "movie" | "show")
  const rawKey = mdbRawCacheKey(identity, key, seg, minVotes)
  // Keyless against the real base is futile (the new API requires
  // authentication): skip upstream, keep Cinemeta/native fallbacks. Mock
  // runs (MDBLIST_API_URL set) stay deterministic and are still served.
  if (!key && !process.env.MDBLIST_API_URL) return transientMdbResult()
  const hitRaw = cacheGet<unknown>(rawKey)
  const hit = hitRaw ? readRawCacheValue(hitRaw) : null
  if (hit) {
    recordMdbCacheHit("ram")
    return cachedMdbResult(hit, hitRaw)
  }
  if (signal?.aborted) return transientMdbResult()

  // Controparte caller-known (coppia IMDb+TMDB GIÀ nota al caller, nessuna
  // risoluzione/alias verificato, nessuna rete): stessa key/policy/seg-tipo
  // tipizzato della controparte TMDB-only. Solo primaria IMDb con tmdb
  // affidabile + tipo esplicito; mai per lookup TMDB-only (nessuna pretesa
  // sulla controparte IMDb da verificare). Coppie ignote: nessuna chiave.
  const callerCounterpartKey =
    useImdb && lookup.tmdbId !== null && tmdbSeg !== null
      ? mdbRawCacheKey(`tmdb${lookup.tmdbId}`, key, tmdbSeg, minVotes)
      : null
  const counterpartKey =
    callerCounterpartKey !== null && callerCounterpartKey !== rawKey ? callerCounterpartKey : null

  // Task C correction-2 — sequential counterpart reuse without renewal: a
  // TMDB-only entry cached earlier (no observed IMDb, hence no alias) still
  // serves a later caller-known IMDb+TMDB pair with zero fresh network.
  // Served WITHOUT copying: no cacheSet on the primary key and no disk
  // write, so the original absolute expiry is never renewed (no sliding).
  // Bounded to the caller-known typed counterpart (same key/policy/type
  // isolation as the simultaneous pre-registration below).
  if (counterpartKey !== null) {
    const counterpartRaw = cacheGet<unknown>(counterpartKey)
    const counterpartHit = counterpartRaw ? readRawCacheValue(counterpartRaw) : null
    if (counterpartHit && !counterpartHit.sources.miss) {
      recordMdbCacheHit("ram")
      return cachedMdbResult(counterpartHit, counterpartRaw)
    }
  }

  const releaseSubscriber = (entry: MdbRawInflight, owned: AbortController): void => {
    entry.subscribers -= 1
    if (entry.subscribers <= 0 && !entry.settled && !entry.sent) {
      try {
        owned.abort(new DOMException("Aborted", "AbortError"))
      } catch { /* noop */ }
      // Rimuove subito la entry abbandonata da TUTTE le sue chiavi
      // (identity-safe): un retry che arriva prima che l'upstream abortito
      // si sistemi deve creare una fetch fresca, mai accodarsi a una entry
      // condannata.
      unregisterMdbRawInflight(entry)
    }
  }

  // Join coalescente: stessa chiave primaria oppure controparte caller-known
  // (coppia nota simultanea, in entrambi gli ordini di arrivo). Il trasporto
  // resta quello del PRIMO arrivato (IMDb-first quando il primo ha l'IMDb,
  // TMDB quando solo il primo ha TMDB): nessuna seconda fetch, nessuna
  // mutazione dell'identità owned.
  const direct = mdbRawInflight.get(rawKey)
  const existing = direct ?? (counterpartKey !== null ? mdbRawInflight.get(counterpartKey) : undefined)
  if (existing) {
    // Mai accodarsi a una entry il cui owned è già abortito: l'upstream
    // orfano può restare pendente (es. parsing body dopo l'abort) finché non
    // si sistema, ma il retry deve partire fresco.
    if (existing.controller.signal.aborted) {
      unregisterMdbRawInflight(existing)
    } else {
      // Join via controparte (entry owned altrui, la cui chiave primaria è
      // diversa dalla mia: pre-registrazione alias o controparte caller-known).
      // A evidenza unanime il joiner con coppia nota pubblica la propria
      // chiave dopo il successo condiviso (vedi sotto); se la risposta
      // condivisa SMENTISCE la pretesa del joiner (osservato vs caller in
      // conflitto) il joiner non consuma né pubblica nulla e rifetcha sotto
      // la propria identità (mai alias maligno, mai avvelenamento
      // dell'aggregata altrui).
      const joinedViaCounterpart = existing.keys[0] !== rawKey
      existing.subscribers += 1
      let shared: MdbListFetchResult | null = null
      try {
        shared = await raceWithAbort(existing.promise, signal)
      } catch {
        shared = null
      }
      // Release prima di ogni eventuale create proprio (la entry condivisa è
      // settled a questo punto: nessun abort/unregister collaterale).
      releaseSubscriber(existing, existing.controller)
      if (shared !== null) {
        let conflicts = false
        if (joinedViaCounterpart) {
          const obsTmdb = shared.observedTmdb ?? null
          const obsImdb = shared.observedImdb ?? null
          conflicts =
            (obsTmdb !== null && lookup.tmdbId !== null && obsTmdb !== lookup.tmdbId) ||
            (obsImdb !== null && lookup.imdbId !== null && obsImdb !== lookup.imdbId)
          if (!conflicts && shared.sources && lookup.imdbId !== null && !shared.hydrated) {
            const value = inheritMdbPrefill(shared, writeRawCacheValue(shared.sources, shared.whatsonFeatures, shared.votes))
            cacheSet(rawKey, value, ["mdb"], shared.rawTtlMs)
            void setPersistedMdbRaw(rawKey, shared.sources, shared.rawTtlMs, shared.whatsonFeatures, shared.votes).catch(() => {})
          }
        }
        if (!conflicts) return shared
        // Conflitto: cade sotto alla creazione di una entry propria (stesso
        // flusso del retry post-abort: nessuna attesa sulla entry smentita,
        // la cui unregister è già avvenuta al settle).
      } else {
        return transientMdbResult()
      }
    }
  }

  const controller = new AbortController()
  let resolveShared!: (value: MdbListFetchResult) => void
  const shared = new Promise<MdbListFetchResult>((resolve) => {
    resolveShared = resolve
  })
  const entryKeys = counterpartKey !== null ? [rawKey, counterpartKey] : [rawKey]
  const entry: MdbRawInflight = { promise: shared, controller, subscribers: 1, settled: false, sent: false, keys: entryKeys }
  // Pre-registrazione della controparte caller-known sotto la STESSA entry
  // owned (nessuna mappa alias illimitata: ≤2 chiavi, rimosse al settle):
  // il TMDB-only simultaneo trova la fetch IMDb-first e la condivide.
  for (const k of entryKeys) mdbRawInflight.set(k, entry)

  void (async () => {
    try {
      // Recheck L1 dentro l'operazione posseduta: la lookup veloce
      // pre-inflight resta, ma un'altra path può aver popolato la L1 nel
      // frattempo — mai rifetchare ciò che è già cachato.
      const innerRaw = cacheGet<unknown>(rawKey)
      const innerHit = innerRaw ? readRawCacheValue(innerRaw) : null
      if (innerHit) {
        recordMdbCacheHit("ram")
        entry.settled = true
        resolveShared(cachedMdbResult(innerHit, innerRaw))
        return
      }
      // Idratazione L2 POSSEDUTA dall'operazione condivisa (mai prima della
      // registrazione inflight): i caller concorrenti — anche sfalsati mentre
      // la KV è pendente — condividono UNA sola lookup KV e al massimo UN solo
      // upstream. La wait KV è limitata dal timeout interno KV; ogni
      // subscriber lascia comunque sul proprio budget via raceWithAbort senza
      // mai abortire il lavoro altrui (l'owned cade solo a zero subscriber).
      if (controller.signal.aborted || entry.subscribers <= 0) {
        entry.settled = true
        resolveShared(transientMdbResult())
        return
      }
      let sharedSource: "ram" | "kv" | undefined
      const l2Raw = await cacheGetShared<unknown>(rawKey, ["mdb"], undefined, (source) => { sharedSource = source })
      const l2 = l2Raw ? readRawCacheValue(l2Raw) : null
      if (l2 && sharedSource) recordMdbCacheHit(sharedSource)
      // Dopo la KV: niente richiesta MDB senza subscriber attivi. Una hit L2
      // ha già ripopolato la L1 per i caller futuri; una miss si risolve
      // transient senza toccare l'upstream.
      if (controller.signal.aborted || entry.subscribers <= 0) {
        entry.settled = true
        if (l2) resolveShared(cachedMdbResult(l2, l2Raw))
        else resolveShared(transientMdbResult())
        return
      }
      if (l2) {
        entry.settled = true
        resolveShared(cachedMdbResult(l2, l2Raw))
        return
      }
      // Recheck L1 post-idratazione: la read KV ripopola la L1 su hit (caso
      // già ritornato sopra); su miss un'altra operazione settled nel
      // frattempo può aver cachato — mai duplicare una fetch riuscita.
      const afterRaw = cacheGet<unknown>(rawKey)
      const afterHydration = afterRaw ? readRawCacheValue(afterRaw) : null
      if (afterHydration) {
        recordMdbCacheHit("ram")
        entry.settled = true
        resolveShared(cachedMdbResult(afterHydration, afterRaw))
        return
      }
      // Persistenza locale L2 (solo file-mode: in KV è un no-op immediato,
      // senza I/O né latenza): idratazione posseduta dentro l'operazione
      // condivisa, come la KV sopra — un solo read disco per identità
      // concorrente, scadenza assoluta conservata (la L1 si ripopola col
      // residuo, mai sliding). Probe ASINCRONA di un singolo piccolo file
      // (≤64KiB): dopo l'await vale la stessa guardia subscriber — senza
      // subscriber attivi (o con owned abortito, es. lettura lenta e caller
      // cancellati) niente upstream MDB. Una hit legittima evita
      // correttamente l'upstream (cache hit, non fetch sprecato).
      const persisted = await getPersistedMdbRaw(rawKey, { signal: controller.signal })
      if (persisted) recordMdbCacheHit("disk")
      if (controller.signal.aborted || entry.subscribers <= 0) {
        entry.settled = true
        // Hit tardiva dopo la cancellazione: dato genuino della stessa
        // identità (qualunque retry lo rileggerebbe dal disco), quindi
        // convergenza — non poison. Il poison (risultati upstream orfani) non
        // scrive mai: vedi guardia sotto.
        if (persisted) {
          cacheSet(rawKey, writeRawCacheValue(persisted.sources, persisted.whatsonFeatures, persisted.votes), ["mdb"], persisted.remainingTtlMs)
          resolveShared(cachedMdbResult(persisted))
        } else {
          resolveShared(transientMdbResult())
        }
        return
      }
      if (persisted) {
        cacheSet(rawKey, writeRawCacheValue(persisted.sources, persisted.whatsonFeatures, persisted.votes), ["mdb"], persisted.remainingTtlMs)
        entry.settled = true
        resolveShared(cachedMdbResult(persisted))
        return
      }
      // Daily-quota parking sits BEHIND every cache layer above (L1, KV L2,
      // local disk): cache hits are still served for a parked key, only fresh
      // keyed upstream is skipped (zero quota spend until reset). Mock-server
      // runs (MDBLIST_API_URL set) stay isolated: parking never gates them.
      if (key && !process.env.MDBLIST_API_URL && isMdbKeyParked(key)) {
        entry.settled = true
        resolveShared(transientMdbResult())
        return
      }
      const result = await fetchMdbListSourcesBatched(
        useImdb ? "imdb" : "tmdb",
        seg,
        useImdb ? (lookup.imdbId as string) : String(lookup.tmdbId),
        upstreamUrl,
        key,
        controller.signal,
        () => { entry.sent = true },
      )
      // Risposta pagata = risposta cachata, anche se chi la aspettava è già
      // andato: è legata all'identità del titolo. Errori e timeout non hanno
      // né sources né miss genuino.
      if (result.isGenuineMiss && !result.sources) mdbGenuineMissSet(rawKey, result.rawTtlMs)
      if (result.sources) {
        if (origin === "catalog") recordMdbPrefill(result)
        const value = inheritMdbPrefill(result, writeRawCacheValue(result.sources, result.whatsonFeatures, result.votes))
        cacheSet(rawKey, value, ["mdb"], result.rawTtlMs)
        // L2 locale fire-and-forget (solo file-mode, no-op in KV): mai attesa
        // sul path caldo, solo successi con TTL assoluto.
        void setPersistedMdbRaw(rawKey, result.sources, result.rawTtlMs, result.whatsonFeatures, result.votes).catch(() => {})
        // Alias-dedup (task C): solo successi, stessa key/policy/TTL, nessuna
        // fetch extra. Evidenza unanime: il caller conosceva già la coppia
        // (imdbId + tmdbId con tipo esplicito) e/o il corpo risposta osserva la
        // controparte; in caso di conflitto le entry restano separate.
        for (const aliasKey of mdbAliasRawKeys(useImdb ? "imdb" : "tmdb", lookup, mdbSeg, tmdbSeg, minVotes, key, result, rawKey)) {
          const alias = inheritMdbPrefill(result, writeRawCacheValue(result.sources, result.whatsonFeatures, result.votes))
          cacheSet(aliasKey, alias, ["mdb"], result.rawTtlMs)
          void setPersistedMdbRaw(aliasKey, result.sources, result.rawTtlMs, result.whatsonFeatures, result.votes).catch(() => {})
        }
      }
      entry.settled = true
      resolveShared(result)
    } catch {
      entry.settled = true
      resolveShared(transientMdbResult())
    } finally {
      unregisterMdbRawInflight(entry)
    }
  })()

  try {
    return await raceWithAbort(shared, signal)
  } catch {
    return transientMdbResult()
  } finally {
    releaseSubscriber(entry, controller)
  }
}

export async function fetchAggregatedRating(
  imdbId: string | null | undefined,
  apiKey?: string,
  signal?: AbortSignal,
  opts?: FetchAggregatedOptions
): Promise<AggregatedRatings | null> {
  // Task C — identità: l'IMDb valido (`tt…`) resta l'unica via MDBList quando
  // presente; senza, TMDB id numerico + tipo esplicito abilita il path TMDB.
  // I bare-numeric non sono mai IMDb (niente tt fabbricati) e non vengono mai
  // passati come IMDb ai direct provider/Cinemeta (solo tmdbId normalizzato).
  const cleanImdb = isValidImdbId(imdbId) ? imdbId : null
  const tmdbNum = parseTmdbId(opts?.tmdbId)
  const tmdbMdbUsable = tmdbNum !== null && mdbTmdbSegment(opts?.mediaType ?? null) !== null
  const hasMdbIdentity = cleanImdb !== null || tmdbMdbUsable
  // Identità cache aggregata: byte-identica a prima con IMDb (`tt…`), `tmdb{n}`
  // senza (mai bare-numeric: impossibile collidere con un IMDb).
  const mdbIdentity = cleanImdb ?? (tmdbNum !== null ? `tmdb${tmdbNum}` : "noid")

  // Selezione esplicita (rsrc risolta dai caller): guida il routing. Assente
  // = legacy all-source (i flag want* decidono, come prima).
  const selection = normalizeRequestedSources(opts?.requestedSources ?? null)
  const selSet = selection ? new Set(selection) : null

  // Con selezione esplicita la selezione vince sui flag: niente upstream per
  // fonti non richieste (difesa in profondità se un caller passa flag stantii).
  const effWantSimkl = selSet ? selSet.has("simkl") && !!opts?.simklKey?.trim() : !!(opts?.wantSimkl && opts?.simklKey?.trim())
  const effWantAnilist = selSet ? selSet.has("anilist") : !!opts?.wantAnilist
  const effWantKitsu = selSet ? selSet.has("kitsu") : !!opts?.wantKitsu
  const effWantTvmaze = selSet ? selSet.has("tvmaze") : !!opts?.wantTvmaze
  const effWantAnime = effWantAnilist || effWantKitsu
  const effWantImdb = selSet ? selSet.has("imdb") : !!opts?.wantImdb

  const wantsOmdb = (s: OmdbSource) => (s === "imdb" ? effWantImdb : !selSet || selSet.has(s))
  const omdbKey = cleanImdb && OMDB_SOURCES.some(wantsOmdb) ? opts?.omdbKey?.trim() || null : null

  // Routing: simkl/anilist/kitsu/tvmaze da soli non chiamano mai MDBList (direct
  // provider condizionali); MAL resta MDBList-exclusive. Selezioni senza
  // fonti MDBList-exclusive (solo imdb/tmdb + direct-only) usano Cinemeta
  // primario + join diretto, MDBList solo per gli irrisolti; il resto resta
  // MDBList primario + fallback IMDb sequenziale.
  const needsMdblist = !selSet || selection!.some((s) => !DIRECT_ONLY_SOURCES.has(s))
  const hasMdblistExclusive = !!selSet && needsMdblist && selection!.some((s) => !DIRECT_ONLY_SOURCES.has(s) && s !== "imdb" && s !== "tmdb")
  // Famiglia imdb/tmdb (+ eventuali direct-only): Cinemeta primario + join
  // diretto quando nessuna fonte richiede MDBList in esclusiva.
  const familyDirectOnly = !!selSet && needsMdblist && !hasMdblistExclusive

  // Solo voto TMDB genuino diretto (details.vote_average): mai medie
  // congelate da mapping/query come "nativo". Vale solo dove tmdb è
  // richiesto (legacy) o esplicito in selezione.
  const directVote = isGenuineDirectVote(opts?.tmdbFallbackVote) ? (opts?.tmdbFallbackVote as number) : null
  const allowDirectOverlay = !selSet || selSet.has("tmdb")
  const effectiveDirectVote = allowDirectOverlay ? directVote : null
  const directVoters = opts?.tmdbFallbackVoteCount ?? null

  // Senza identità MDBList, senza tmdbId e senza voto diretto: null senza
  // alcun upstream. Con tmdbId ma tipo ambiguo per MDBList (o senza voto
  // diretto) si prosegue: niente MDBList, ma i direct provider capaci
  // (Simkl/Anime via tmdbId) restano disponibili più sotto.
  if (!hasMdbIdentity && tmdbNum === null && effectiveDirectVote === null) return null

  const overallMs = clampOverallBudget(opts?.ratingWaitMs)
  const startedAt = Date.now()
  const remainingMs = (): number | undefined =>
    overallMs === null ? undefined : Math.max(0, overallMs - (Date.now() - startedAt))
  // Il primario riceve una share limitata del budget complessivo (60%): il
  // fallback riceve il resto (40%) e resta genuinamente utilizzabile anche
  // a budget minimo (300ms → 180 primario + 120 fallback, nessun floor).
  const primaryShareMs = (): number | undefined => {
    if (overallMs === null) return undefined
    const rem = Math.max(0, overallMs - (Date.now() - startedAt))
    if (rem <= 0) return 0
    return Math.min(rem, Math.floor(overallMs * PRIMARY_BUDGET_SHARE))
  }

  // Solo la chiave esplicita della richiesta: non esiste più chiave d'istanza per MDBList.
  const key = apiKey
  // Segmento tipo-media + policy min-votes isolano la cache per endpoint e
  // per policy (mai riuso legacy Altro-tipo/altra-policy: v3 + movie/show/any
  // + mvN su entrambe le cache, grezza e aggregata).
  const mdbSeg = mdbMediaSegment(opts?.mediaType ?? null)
  const minVotesPolicy = resolveRatingMinVotes()
  const keyHash = key ? crypto.createHash("sha1").update(key).digest("hex").slice(0, 8) : "nomk"
  const simklHash = effWantSimkl && opts?.simklKey ? crypto.createHash("sha1").update(opts.simklKey.trim()).digest("hex").slice(0, 8) : "nosk"
  const omdbFlagKey = omdbKey ? `:om${crypto.createHash("sha1").update(omdbKey).digest("hex").slice(0, 8)}` : ""
  // Le fonti anime cambiano i sources → parte del cache key (flag, mai ID).
  // Stesso per wantImdb (Cinemeta): senza, togglare rsrc in editor servirebbe
  // entry con/senza imdb a caso dentro le 6h di TTL.
  // Il lato TMDB entra nella chiave quando le fonti anime sono attive: gli id
  // numerici sono condivisi tra movie e tv e lo stesso imdb non deve servire
  // entry con l'anime dell'altro lato (P1: tv/128 vs movie/128).
  // La selezione (sort/dedupe, mai ordine display) isola la cache per policy;
  // la versione invalida le entry pre-routing (mai vecchia precedenza).
  const animeSide = effWantAnime ? normalizeAnimeSide(opts?.mediaType ?? null) : null
  const animeFlag = `${effWantAnilist ? "al" : "x"}${effWantKitsu ? "ki" : "x"}`
  const selKey = selSet ? [...selSet].sort().join(",") : "all"
  // TVmaze via flag (nessuna selezione esplicita) non deve condividere l'entry
  // all-source: la selezione invece lo copre già dentro `selKey`.
  const tvmazeFlagKey = effWantTvmaze && !selSet ? ":tv" : ""
  const cacheKey = `mdb:ratings:${RATINGS_CACHE_VERSION}:${mdbIdentity}:${keyHash}${effWantSimkl ? `:${simklHash}` : ""}${effWantAnime ? `:${animeFlag}:${animeSide ?? "x"}` : ""}${effWantImdb ? `:ci:jw${isImdbDatasetReady() ? ":ds" : ""}` : ""}${tvmazeFlagKey}${omdbFlagKey}:sel:${selKey}:mdb:${mdbSeg}:mv${minVotesPolicy}`

  // Cache hit: overlay diretto su COPIA (mai mutare l'oggetto condiviso).
  const cached = cacheGet<AggregatedRatings>(cacheKey)
  if (cached) return effectiveDirectVote !== null ? withDirectTmdbOverlay(cached, effectiveDirectVote, directVoters) : cached

  const nulledAt = ratingsNullAt.get(cacheKey)
  if (nulledAt !== undefined) {
    if (Date.now() - nulledAt < RATINGS_NULL_TTL_MS) {
      // Negativa sul provider base: il voto nativo valido resta un risultato
      // da solo, senza refetch provider e senza avvelenare la cache.
      if (effectiveDirectVote !== null) {
        return directTmdbResult(effectiveDirectVote, directVoters)
      }
      return null
    }
    ratingsNullAt.delete(cacheKey)
  }

  // TMDB-only con voto diretto genuino: zero upstream di rating (né MDBList
  // né Cinemeta né TMDB: il voto è già in mano al caller). Mai in cache
  // success: congelarlo maschererebbe il recovery del provider.
  if (selSet && selection!.length === 1 && selection![0] === "tmdb" && effectiveDirectVote !== null) {
    return directTmdbResult(effectiveDirectVote, directVoters)
  }

  // Budget complessivo: abortisce l'upstream residuo alla scadenza; timer e
  // listener sempre puliti in finally (niente zombie oltre la race caller).
  let budgetTimer: ReturnType<typeof setTimeout> | undefined
  let onCallerAbort: (() => void) | undefined
  const budgetCtrl = overallMs !== null ? new AbortController() : null
  if (budgetCtrl && overallMs !== null) {
    budgetTimer = setTimeout(() => {
      try {
        budgetCtrl.abort(new DOMException("Aborted", "AbortError"))
      } catch { /* noop */ }
    }, Math.max(1, overallMs))
    if (signal) {
      if (signal.aborted) budgetCtrl.abort((signal as unknown as { reason?: unknown }).reason)
      else {
        onCallerAbort = () => budgetCtrl.abort((signal as unknown as { reason?: unknown }).reason)
        signal.addEventListener("abort", onCallerAbort, { once: true })
      }
    }
  }
  const upstream = budgetCtrl ? combineAbortSignals(signal, budgetCtrl.signal) : signal
  const cleanupBudget = () => {
    // Abortisce prima l'owned controller: i join laterali scaduti devono
    // terminare l'upstream anche senza signal esterno (niente side zombie).
    if (budgetCtrl && !budgetCtrl.signal.aborted) {
      try {
        budgetCtrl.abort(new DOMException("Aborted", "AbortError"))
      } catch { /* noop */ }
    }
    if (budgetTimer !== undefined) {
      clearTimeout(budgetTimer)
      budgetTimer = undefined
    }
    if (onCallerAbort && signal) {
      signal.removeEventListener("abort", onCallerAbort)
      onCallerAbort = undefined
    }
  }

  // Fallback IMDb keyless via JustWatch (dopo Cinemeta, prima di MDBList).
  // Share limitata del residuo (50%, 1200ms senza budget) così il fallback
  // MDBList resta utilizzabile; richiede titolo + tipo noti, altrimenti salta.
  const jwImdbFallback = async (): Promise<{ score: number; votes: number | null } | null> => {
    const mt = opts?.mediaType
    const title = opts?.jwTitle?.trim()
    if (!title || !mt || (cleanImdb === null && tmdbNum === null)) return null
    const rem = remainingMs()
    if (rem !== undefined && rem <= 0) return null
    const ph = phaseSignal(upstream, rem === undefined ? JW_IMDB_SHARE_FALLBACK_MS : Math.floor(rem * 0.5))
    try {
      const jw = await getJWImdbScore({
        imdbId: cleanImdb,
        tmdbId: tmdbNum,
        objectType: mt === "movie" ? "MOVIE" : "SHOW",
        searchTitle: title,
        signal: ph.signal,
      })
      if (!jw) return null
      if (minVotesPolicy > 0 && jw.votes !== null && jw.votes < minVotesPolicy) return null
      return jw
    } catch {
      return null
    } finally {
      ph.cleanup()
    }
  }

  // OMDb riempie solo i buchi: mai sopra un valore già presente. Una sola
  // richiesta porta tutte e tre le fonti, quindi la promise è condivisa.
  let omdbP: Promise<OmdbResult> | null = null
  const missingOmdb = (target: Record<string, number>) =>
    omdbKey ? OMDB_SOURCES.filter((s) => wantsOmdb(s) && target[s] === undefined) : []
  const startOmdb = () => (omdbP ??= fetchOmdbRatings(cleanImdb!, omdbKey!, upstream))
  /** Ritorna true se OMDb serviva ma ha fallito in modo temporaneo. */
  const fillFromOmdb = async (target: Record<string, number>, votes: Record<string, number>): Promise<boolean> => {
    const missing = missingOmdb(target)
    if (missing.length === 0) return false
    const { ratings, failed } = await joinSide(startOmdb(), remainingMs(), { ratings: null, failed: true })
    for (const s of missing) {
      const value = ratings?.sources[s]
      if (value === undefined) continue
      if (s === "imdb" && minVotesPolicy > 0 && ratings!.imdbVotes !== null && ratings!.imdbVotes < minVotesPolicy) continue
      target[s] = value
      setVoters(votes, s, s === "imdb" ? ratings!.imdbVotes : null)
    }
    return failed
  }

  try {
    // Ramo famiglia+diretti (solo imdb/tmdb + simkl/anilist/kitsu/tvmaze, nessuna
    // fonte MDBList-exclusive): Cinemeta primario con share limitata per
    // imdb, join dei direct provider sul residuo, MDBList solo per gli
    // irrisolti imdb/tmdb. Mai chiamate TMDB extra: il tmdb o è diretto
    // (overlay non cachato) o arriva dal fallback MDBList. La cache tiene
    // SOLO la base provider (mai il voto diretto request-specific).
    if (familyDirectOnly) {
      const base: Record<string, number> = {}
      const votes: Record<string, number> = {}
      const simklP = effWantSimkl
        ? fetchSimklRating(cleanImdb, opts!.simklKey!, { tmdbId: tmdbNum, mediaType: opts?.mediaType, signal: upstream }).catch(() => null)
        : null
      const animeP = effWantAnime
        ? fetchAnimeRatings(cleanImdb, { tmdbId: tmdbNum, mediaType: opts?.mediaType ?? null, wantAnilist: effWantAnilist, wantKitsu: effWantKitsu, signal: upstream }).catch(() => null)
        : null
      const tvmazeP = effWantTvmaze
        ? fetchTvmazeRating(cleanImdb, { mediaType: opts?.mediaType ?? null, signal: upstream }).catch(() => null)
        : null
      if (selSet!.has("imdb") && effWantImdb) {
        const ph = phaseSignal(upstream, primaryShareMs())
        try {
          const cinemetaRating = await fetchCinemetaRating(cleanImdb, opts?.mediaType, ph.signal).catch(() => null)
          if (typeof cinemetaRating === "number") {
            base.imdb = cinemetaRating
            // Il dataset è la prima fonte di fetchCinemetaRating: se ha il titolo, il voto è suo.
            setVoters(votes, "imdb", imdbDatasetVotes(cleanImdb))
          }
        } finally {
          ph.cleanup()
        }
      }
      // Cinemeta senza voto (titoli recenti): JustWatch, keyless, prima di MDBList.
      if (selSet!.has("imdb") && effWantImdb && base.imdb === undefined) {
        const jw = await jwImdbFallback()
        if (jw !== null) {
          base.imdb = jw.score
          setVoters(votes, "imdb", jw.votes)
        }
      }
      let mdbGenuineMiss = false
      // MDBList non ha risposto entro il budget: il risultato dura poco, così
      // la richiesta dopo prende i suoi voti (nel frattempo in cache grezza).
      let mdbLate = false
      let mdbFeatures: MdbListWhatsonFeatures | null = null
      let mdbContribution: MdbListFetchResult | undefined
      // tmdb diretto già risolto via overlay: non richiede fallback MDBList.
      const needFallback =
        (selSet!.has("imdb") && base.imdb === undefined) ||
        (selSet!.has("tmdb") && base.tmdb === undefined && effectiveDirectVote === null)
      if (needFallback) {
        const rem = remainingMs()
        mdbLate = rem !== undefined && rem <= 0 && !!key
        if (rem === undefined || rem > 0) {
          const ph = phaseSignal(upstream, rem)
          try {
            const mdbResult = await fetchMdbListSources({ imdbId: cleanImdb, tmdbId: tmdbNum }, key, ph.signal, opts?.mediaType ?? null)
            if (mdbResult.whatsonFeatures) mdbFeatures = mdbResult.whatsonFeatures
            if (mdbResult.sources) {
              for (const s of selection!) {
                if (DIRECT_ONLY_SOURCES.has(s)) continue
                if (base[s] === undefined && typeof mdbResult.sources[s] === "number") {
                  base[s] = mdbResult.sources[s]
                  setVoters(votes, s, mdbResult.votes?.[s])
                  mdbContribution = mdbResult
                }
              }
            } else {
              mdbGenuineMiss = mdbResult.isGenuineMiss
              mdbLate = !!key && !!ph.signal?.aborted && !mdbGenuineMiss
            }
          } finally {
            ph.cleanup()
          }
        }
      }
      const omdbFailed = await fillFromOmdb(base, votes)
      {
        const rem = remainingMs()
        const [simklRating, animeRatings, tvmazeRating] = await Promise.all([
          joinSide(simklP, rem, null),
          joinSide(animeP, rem, null),
          joinSide(tvmazeP, rem, null),
        ])
        if (typeof simklRating === "number" && Number.isFinite(simklRating) && simklRating > 0) {
          base.simkl = simklRating
        }
        if (typeof animeRatings?.anilist === "number") base.anilist = animeRatings.anilist
        if (typeof animeRatings?.kitsu === "number") base.kitsu = animeRatings.kitsu
        if (typeof tvmazeRating === "number" && Number.isFinite(tvmazeRating) && tvmazeRating > 0) {
          base.tvmaze = tvmazeRating
        }
      }
      if (Object.keys(base).length > 0) {
        // Con voto diretto il fallback MDBList per tmdb è saltato: la base
        // è parziale (manca il tmdb provider). Non cacharla: congelarla
        // servirebbe la parziale anche alle chiamate senza nativo.
        if (effectiveDirectVote !== null && selSet!.has("tmdb")) {
          const uncached: AggregatedRatings = { sources: { ...base }, average: averageFor(base), count: Object.keys(base).length }
          if (mdbContribution) inheritMdbPrefill(mdbContribution, uncached)
          if (mdbFeatures) uncached.whatsonFeatures = mdbFeatures
          if (omdbFailed || mdbLate) uncached.partial = true
          withVotes(uncached, votes)
          return withDirectTmdbOverlay(uncached, effectiveDirectVote, directVoters)
        }
        const cachedBase: AggregatedRatings = { sources: { ...base }, average: averageFor(base), count: Object.keys(base).length }
        if (mdbContribution) inheritMdbPrefill(mdbContribution, cachedBase)
        if (mdbFeatures) cachedBase.whatsonFeatures = mdbFeatures
        if (omdbFailed || mdbLate) cachedBase.partial = true
        withVotes(cachedBase, votes)
        cacheSet(cacheKey, cachedBase, ["mdb", "simkl", "anime"], cachedBase.partial ? RATINGS_PARTIAL_TTL_MS : RATINGS_SUCCESS_TTL_MS, { localOnly: true })
        return effectiveDirectVote !== null ? withDirectTmdbOverlay(cachedBase, effectiveDirectVote, directVoters) : cachedBase
      }
      // Solo voto diretto, nessuna base provider: risultato nativo senza
      // cache success (non deve mascherare il recovery del provider).
      if (effectiveDirectVote !== null && (selSet!.has("tmdb"))) {
        return directTmdbResult(effectiveDirectVote, directVoters)
      }
      if (mdbGenuineMiss && !omdbFailed) ratingsNullSet(cacheKey)
      return null
    }

    // Ramo direct-only (solo simkl/anilist/kitsu/tvmaze): zero MDBList, zero
    // Cinemeta. MAL resta MDBList e non entra mai qui (è covered).
    if (!needsMdblist) {
      const simklP = effWantSimkl
        ? fetchSimklRating(cleanImdb, opts!.simklKey!, { tmdbId: tmdbNum, mediaType: opts?.mediaType, signal: upstream }).catch(() => null)
        : null
      const animeP = effWantAnime
        ? fetchAnimeRatings(cleanImdb, { tmdbId: tmdbNum, mediaType: opts?.mediaType ?? null, wantAnilist: effWantAnilist, wantKitsu: effWantKitsu, signal: upstream }).catch(() => null)
        : null
      const tvmazeP = effWantTvmaze
        ? fetchTvmazeRating(cleanImdb, { mediaType: opts?.mediaType ?? null, signal: upstream }).catch(() => null)
        : null
      const rem = remainingMs()
      const [simklRating, animeRatings, tvmazeRating] = await Promise.all([
        joinSide(simklP, rem, null),
        joinSide(animeP, rem, null),
        joinSide(tvmazeP, rem, null),
      ])
      const sources: Record<string, number> = {}
      if (typeof simklRating === "number" && Number.isFinite(simklRating) && simklRating > 0) {
        sources.simkl = simklRating
      }
      if (typeof animeRatings?.anilist === "number") sources.anilist = animeRatings.anilist
      if (typeof animeRatings?.kitsu === "number") sources.kitsu = animeRatings.kitsu
      if (typeof tvmazeRating === "number" && Number.isFinite(tvmazeRating) && tvmazeRating > 0) {
        sources.tvmaze = tvmazeRating
      }
      if (Object.keys(sources).length === 0) return null
      const result: AggregatedRatings = { sources, average: averageFor(sources), count: Object.keys(sources).length }
      cacheSet(cacheKey, result, ["mdb", "simkl", "anime"], RATINGS_SUCCESS_TTL_MS, { localOnly: true })
      return result
    }

    // Ramo primario MDBList (legacy all-source + selezioni con fonti
    // MDBList-exclusive): side diretti lanciati subito ma joinati DOPO il
    // fallback IMDb — il fallback sequenziale non resta mai dietro la
    // Promise.all dei side provider.
    const simklP = effWantSimkl
      ? fetchSimklRating(cleanImdb, opts!.simklKey!, { tmdbId: tmdbNum, mediaType: opts?.mediaType, signal: upstream }).catch(() => null)
      : null
    const animeP = effWantAnime
      ? fetchAnimeRatings(cleanImdb, { tmdbId: tmdbNum, mediaType: opts?.mediaType ?? null, wantAnilist: effWantAnilist, wantKitsu: effWantKitsu, signal: upstream }).catch(() => null)
      : null
    const tvmazeP = effWantTvmaze
      ? fetchTvmazeRating(cleanImdb, { mediaType: opts?.mediaType ?? null, signal: upstream }).catch(() => null)
      : null

    let mdbResult: MdbListFetchResult
    let mdbLate = false
    {
      const ph = phaseSignal(upstream, primaryShareMs())
      try {
        mdbResult = await fetchMdbListSources({ imdbId: cleanImdb, tmdbId: tmdbNum }, key, ph.signal, opts?.mediaType ?? null)
      } catch {
        mdbResult = { sources: null, isGenuineMiss: false, rawTtlMs: MDB_RAW_TTL_MS }
      } finally {
        mdbLate = !!key && !!ph.signal?.aborted && !mdbResult!.sources && !mdbResult!.isGenuineMiss
        ph.cleanup()
      }
    }

    const sources: Record<string, number> = mdbResult.sources ? { ...mdbResult.sources } : {}
    // Il dataset IMDb vince anche sul voto `imdb` di MDBList.
    const datasetImdb = effWantImdb ? imdbDatasetRating(cleanImdb) : null
    const votes: Record<string, number> = { ...mdbResult.votes }
    if (datasetImdb !== null) {
      sources.imdb = datasetImdb
      setVoters(votes, "imdb", imdbDatasetVotes(cleanImdb))
    }
    // RT/Metacritic mancanti: OMDb parte subito, in parallelo ai fallback IMDb.
    // Se manca solo imdb resta l'ultima risorsa (quota giornaliera limitata).
    if (missingOmdb(sources).some((s) => s !== "imdb")) void startOmdb()
    // Fallback IMDb via Cinemeta (gratis, senza chiave): SOLO se MDBList non
    // lo fornisce e solo se richiesto. Sequenziale apposta: a chiave MDBList
    // funzionante zero chiamate extra; sul miss path costa dentro il residuo
    // di budget (fail-open oltre). MDBList vince sempre.
    if (sources.imdb === undefined && effWantImdb) {
      const rem = remainingMs()
      if (rem === undefined || rem > 0) {
        const ph = phaseSignal(upstream, rem)
        try {
          const cinemetaRating = await fetchCinemetaRating(cleanImdb, opts?.mediaType, ph.signal).catch(() => null)
          if (typeof cinemetaRating === "number") {
            sources.imdb = cinemetaRating
            setVoters(votes, "imdb", imdbDatasetVotes(cleanImdb))
          }
        } finally {
          ph.cleanup()
        }
      }
    }
    if (sources.imdb === undefined && effWantImdb) {
      const jw = await jwImdbFallback()
      if (jw !== null) {
        sources.imdb = jw.score
        setVoters(votes, "imdb", jw.votes)
      }
    }
    const omdbFailed = await fillFromOmdb(sources, votes)
    {
      const rem = remainingMs()
      const [simklRating, animeRatings, tvmazeRating] = await Promise.all([
        joinSide(simklP, rem, null),
        joinSide(animeP, rem, null),
        joinSide(tvmazeP, rem, null),
      ])
      if (typeof simklRating === "number" && Number.isFinite(simklRating) && simklRating > 0) {
        sources.simkl = simklRating
      }
      if (typeof animeRatings?.anilist === "number") {
        sources.anilist = animeRatings.anilist
      }
      if (typeof animeRatings?.kitsu === "number") {
        sources.kitsu = animeRatings.kitsu
      }
      if (typeof tvmazeRating === "number" && Number.isFinite(tvmazeRating) && tvmazeRating > 0) {
        sources.tvmaze = tvmazeRating
      }
    }

    if (Object.keys(sources).length > 0) {
      // Base cachata SENZA voto diretto (request-specific): l'overlay diretto
      // si applica sulla copia restituita, mai sull'oggetto condiviso.
      const result: AggregatedRatings = {
        sources,
        average: averageFor(sources),
        count: Object.keys(sources).length,
      }
      if (mdbResult.sources && Object.keys(mdbResult.sources).some((source) =>
        (!selSet || selSet.has(source)) && !DIRECT_ONLY_SOURCES.has(source) &&
        (source !== "imdb" || datasetImdb === null) && (source !== "tmdb" || effectiveDirectVote === null),
      )) {
        inheritMdbPrefill(mdbResult, result)
      }
      // Same-response feature flags (zero extra fetch): cached with the
      // aggregate so the 6h TTL serves them; raw-cache hits may lack them.
      if (mdbResult.whatsonFeatures) result.whatsonFeatures = mdbResult.whatsonFeatures
      if (omdbFailed || mdbLate) result.partial = true
      withVotes(result, votes)
      cacheSet(cacheKey, result, effWantAnime ? ["mdb", "simkl", "anime"] : ["mdb", "simkl"], result.partial ? RATINGS_PARTIAL_TTL_MS : RATINGS_SUCCESS_TTL_MS, { localOnly: true })
      return effectiveDirectVote !== null ? withDirectTmdbOverlay(result, effectiveDirectVote, directVoters) : result
    }
    // Outage totale ma voto diretto genuino: il tmdb diretto resta un
    // risultato valido da solo (legacy gap-fill, mai null che nasconde il
    // voto). Mai in cache success: congelarlo maschererebbe il recovery.
    if (effectiveDirectVote !== null) {
      return directTmdbResult(effectiveDirectVote, directVoters)
    }

    if (mdbResult.isGenuineMiss && !omdbFailed) {
      ratingsNullSet(cacheKey)
    }
    return null
  } catch (e) {
    log.error("Aggregated ratings fetch failed", { error: e instanceof Error ? e.message : String(e) })
    return null
  } finally {
    cleanupBudget()
  }
}
