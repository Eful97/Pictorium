/**
 * Client Fanart.tv (poster verticali v1).
 *
 * Solo poster: film via ID TMDB (`/movies/{tmdbId}`), serie via ID TVDB
 * (`/tv/{tvdbId}`, risolto dagli external_ids TMDB — mai il TMDB-id della
 * serie passato diretto a Fanart). Niente SDK: fetch + `timedFetch`.
 *
 * Chiave progetto server-only, risolta dal chiamante (resolveUserApiKeys):
 * non entra mai in cache-key, mapping o URL.
 * La `client_key` personale è rinviata (richiederebbe cache per-contesto).
 */

import { z } from "zod"
import { createLogger } from "@/lib/logger"
import { combineAbortSignals } from "./abort-signal"
import { timedFetch } from "./outbound-stats"
import { joinFlight, type Flight } from "./shared-flight"
import { createHash } from "node:crypto"

const log = createLogger("fanart")

const FANART_BASE = process.env.FANART_API_URL || "https://webservice.fanart.tv/v3"

/** Deadline complessiva Fanart (rete upstream lenta = 502, mai hang). */
export const FANART_TIMEOUT_MS = 5000
/** Hit con poster: 24h. Assenza confermata (404/vuoto): 10 minuti. */
export const FANART_CACHE_TTL_MS = 24 * 60 * 60 * 1000
export const FANART_EMPTY_TTL_MS = 10 * 60 * 1000
const FANART_CACHE_MAX = 500

export interface FanartPoster {
  readonly url: string
  /** Codice lingua Fanart così com'è ("en", "it", "00", ...). "00"/assente
   *  = lingua ignota, MAI "senza scritte": la UI conserva la distinzione. */
  readonly lang: string | null
  readonly likes: number
  readonly width?: number
  readonly height?: number
}

export type FanartMediaType = "movie" | "tv"

/**
 * All artwork sections served by the Fanart client. `posters` is the original
 * vertical-poster contract; the other sections are additive landscape/logo/
 * thumbnail candidates (used by the landscape-base candidates helper and the
 * artwork pickers). Every entry carries the same normalized shape.
 */
export interface FanartSections {
  readonly posters: FanartPoster[]
  readonly backgrounds: FanartPoster[]
  readonly thumbs: FanartPoster[]
  readonly logos: FanartPoster[]
  readonly clearart: FanartPoster[]
}

const EMPTY_SECTIONS: FanartSections = {
  posters: [],
  backgrounds: [],
  thumbs: [],
  logos: [],
  clearart: [],
}

/** Errori tipizzati: solo questi distinguono "assenza" da "guasto". */
export class FanartError extends Error {
  readonly code: "not_configured" | "auth" | "upstream" | "timeout"
  constructor(code: FanartError["code"], message: string) {
    super(message)
    this.code = code
  }
}

const fanartItemSchema = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  url: z.string(),
  lang: z.string().nullable().optional(),
  likes: z.union([z.string(), z.number()]).nullable().optional(),
}).passthrough()

const fanartMovieSchema = z.object({
  movieposter: z.array(fanartItemSchema).optional(),
  moviebackground: z.array(fanartItemSchema).optional(),
  moviethumb: z.array(fanartItemSchema).optional(),
  hdmovielogo: z.array(fanartItemSchema).optional(),
  hdmovieclearart: z.array(fanartItemSchema).optional(),
}).passthrough()

const fanartTvSchema = z.object({
  tvposter: z.array(fanartItemSchema).optional(),
  tvbackground: z.array(fanartItemSchema).optional(),
  tvthumb: z.array(fanartItemSchema).optional(),
  hdtvlogo: z.array(fanartItemSchema).optional(),
  hdclearart: z.array(fanartItemSchema).optional(),
}).passthrough()

function toLikes(raw: string | number | null | undefined): number {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0
  if (typeof raw === "string") {
    const n = parseInt(raw, 10)
    return Number.isFinite(n) && n > 0 ? n : 0
  }
  return 0
}

/**
 * Normalizza+ordina una lista poster Fanart: scarta URL non-http(s),
 * deduplica per URL (tiene i likes massimi), ordina per likes desc.
 * Pura e testabile.
 */
export function normalizeFanartPosters(items: readonly unknown[]): FanartPoster[] {
  const byUrl = new Map<string, FanartPoster>()
  for (const raw of items) {
    const parsed = fanartItemSchema.safeParse(raw)
    if (!parsed.success) continue
    const url = parsed.data.url.trim()
    if (!url.startsWith("http://") && !url.startsWith("https://")) continue
    const entry: FanartPoster = {
      url,
      lang: typeof parsed.data.lang === "string" && parsed.data.lang.length > 0 ? parsed.data.lang : null,
      likes: toLikes(parsed.data.likes),
    }
    const prev = byUrl.get(url)
    if (!prev || entry.likes > prev.likes) byUrl.set(url, entry)
  }
  return [...byUrl.values()].sort((a, b) => b.likes - a.likes)
}

export interface FanartFetchOpts {
  /** Chiave TMDB per risolvere il tvdb_id delle serie (external_ids). */
  tmdbApiKey?: string
  /** Chiave progetto Fanart dello spazio utente: già risolta dal chiamante (spazio > istanza). */
  fanartKey?: string
}

interface FanartCacheEntry {
  sections: FanartSections
  expiry: number
}

const fanartCache = new Map<string, FanartCacheEntry>()
// Richieste concorrenti sullo stesso titolo (e stessa chiave): una sola fetch.
const fanartInflight = new Map<string, Flight<FanartSections>>()

function cacheKeyFor(type: FanartMediaType, id: number): string {
  // Solo tipo+id, volutamente senza chiave: le artwork sono pubbliche e la
  // route verifica la presenza della chiave (spazio/istanza) PRIMA di leggere
  // la cache, quindi un hit non aggira mai un accesso negato.
  return `${type}:${id}`
}

function cacheGetValid(key: string): FanartSections | null {
  const entry = fanartCache.get(key)
  if (!entry) return null
  if (Date.now() > entry.expiry) {
    fanartCache.delete(key)
    return null
  }
  return entry.sections
}

function cacheSetBounded(key: string, sections: FanartSections, ttlMs: number): void {
  if (fanartCache.size >= FANART_CACHE_MAX) fanartCache.delete(fanartCache.keys().next().value!)
  fanartCache.set(key, { sections, expiry: Date.now() + ttlMs })
}

/** Solo per i test. */
export function __resetFanartCache(): void {
  fanartCache.clear()
  fanartInflight.clear()
}

function isTimeoutError(e: unknown): boolean {
  return e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError")
}

async function fetchFanartJson(path: string, apiKey: string, signal: AbortSignal): Promise<Response> {
  const url = new URL(`${FANART_BASE}${path}`)
  // Chiave solo nella URL outbound (contratto Fanart v3 `?api_key=`), mai
  // in cache-key, log o risposta.
  url.searchParams.set("api_key", apiKey)
  return timedFetch(url.toString(), {
    signal: combineAbortSignals(signal, FANART_TIMEOUT_MS),
    headers: { Accept: "application/json" },
  })
}

/**
 * Artwork Fanart (tutte le sezioni) per un titolo TMDB.
 * - movie: `/movies/{tmdbId}` diretto.
 * - tv: risolve `tvdb_id` via TMDB external_ids (serve `opts.tmdbApiKey`), poi
 *   `/tv/{tvdbId}`. Senza tvdb_id → sezioni vuote (titolo non interrogabile,
 *   non un guasto). Il TMDB-id della serie non viene MAI passato a Fanart.
 *
 * Sezioni: poster (contratto storico), background/thumb/logo/clearart (extra
 * additive: candidati per la base landscape e per le gallery). Ogni sezione è
 * normalizzata e ordinata per likes.
 *
 * Chiave: solo `opts.fanartKey`, già risolta dal chiamante (spazio utente > istanza
 * via resolveUserApiKeys): nessun fallback env qui, o si aggirerebbe la guardia
 * scoped/multi-user. La cache
 * resta globale per titolo (come il neutral-cache TMDB): i risultati non
 * contengono segreti, solo URL CDN — nessuno spazio vede la chiave altrui.
 *
 * Lancia FanartError su: chiave mancante, auth (401/403), timeout, guasti
 * (429/5xx/rete). Solo 404 e 200-senza-artwork ritornano sezioni vuote (e solo
 * quelli finiscono nella negative cache da 10 minuti).
 */
export async function getFanartImages(
  type: FanartMediaType,
  tmdbId: number,
  opts?: FanartFetchOpts,
  signal?: AbortSignal,
): Promise<FanartSections> {
  const apiKey = opts?.fanartKey?.trim()
  if (!apiKey) throw new FanartError("not_configured", "Fanart.tv project key is not configured")
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return EMPTY_SECTIONS

  const key = cacheKeyFor(type, tmdbId)
  const hit = cacheGetValid(key)
  if (hit) return hit

  const work = async (transport: AbortSignal): Promise<FanartSections> => {
    const fetchSignal = AbortSignal.any([transport, AbortSignal.timeout(FANART_TIMEOUT_MS)])
    if (type === "movie") {
      const res = await fetchFanartJson(`/movies/${tmdbId}`, apiKey, fetchSignal)
      return await readSections(res, fanartMovieSchema, {
        posters: "movieposter",
        backgrounds: "moviebackground",
        thumbs: "moviethumb",
        logos: "hdmovielogo",
        clearart: "hdmovieclearart",
      })
    }
    // Serie: serve il TVDB id.
    let tvdbId: number | null = null
    try {
      const { getExternalIds } = await import("@/lib/tmdb")
      const ext = await getExternalIds("tv", tmdbId, opts?.tmdbApiKey, transport)
      tvdbId = ext?.tvdb_id && ext.tvdb_id > 0 ? ext.tvdb_id : null
    } catch {
      // external_ids fallito = guasto upstream, non "nessun artwork".
      throw new FanartError("upstream", "TMDB external_ids unavailable")
    }
    if (!tvdbId) return EMPTY_SECTIONS
    const res = await fetchFanartJson(`/tv/${tvdbId}`, apiKey, fetchSignal)
    return await readSections(res, fanartTvSchema, {
      posters: "tvposter",
      backgrounds: "tvbackground",
      thumbs: "tvthumb",
      logos: "hdtvlogo",
      clearart: "hdclearart",
    })
  }

  let sections: FanartSections
  try {
    const flightKey = `${key}:${createHash("sha256").update(apiKey).digest("hex").slice(0, 16)}`
    sections = await joinFlight(fanartInflight, flightKey, signal, 2 * FANART_TIMEOUT_MS, work)
  } catch (e) {
    if (e instanceof FanartError) throw e
    if (isTimeoutError(e) || signal?.aborted) throw new FanartError("timeout", "Fanart.tv request timed out")
    log.warn("Fanart fetch failed", { type, tmdbId })
    throw new FanartError("upstream", "Fanart.tv unavailable")
  }
  // Cache: hit 24h, assenza confermata 10min. Guasti non arrivano qui.
  const hasAny = Object.values(sections).some((list) => list.length > 0)
  cacheSetBounded(key, sections, hasAny ? FANART_CACHE_TTL_MS : FANART_EMPTY_TTL_MS)
  return sections
}

/**
 * Poster verticali Fanart per un titolo TMDB (contratto storico).
 * Delega a `getFanartImages` (una sola fetch/cache condivisa): le altre
 * sezioni restano disponibili additivamente.
 */
export async function getFanartPosters(
  type: FanartMediaType,
  tmdbId: number,
  opts?: FanartFetchOpts,
  signal?: AbortSignal,
): Promise<FanartPoster[]> {
  return (await getFanartImages(type, tmdbId, opts, signal)).posters
}

async function readSections(
  res: Response,
  schema: typeof fanartMovieSchema | typeof fanartTvSchema,
  fields: Record<keyof FanartSections, string>,
): Promise<FanartSections> {
  // 404 Fanart = voce assente: assenza confermata, non guasto.
  if (res.status === 404) return EMPTY_SECTIONS
  if (res.status === 401 || res.status === 403) throw new FanartError("auth", "Fanart.tv rejected the project key")
  if (res.status === 429 || res.status >= 500) throw new FanartError("upstream", `Fanart.tv responded with status ${res.status}`)
  if (!res.ok) throw new FanartError("upstream", `Fanart.tv responded with status ${res.status}`)
  const json = (await res.json().catch(() => null)) as unknown
  const parsed = schema.safeParse(json)
  if (!parsed.success) {
    log.warn("Fanart response shape changed", { field: fields.posters })
    throw new FanartError("upstream", "Fanart.tv returned an unexpected response")
  }
  const record = parsed.data as Record<string, unknown>
  const read = (field: string): FanartPoster[] => {
    const raw = record[field]
    return normalizeFanartPosters(Array.isArray(raw) ? raw : [])
  }
  return {
    posters: read(fields.posters),
    backgrounds: read(fields.backgrounds),
    thumbs: read(fields.thumbs),
    logos: read(fields.logos),
    clearart: read(fields.clearart),
  }
}
