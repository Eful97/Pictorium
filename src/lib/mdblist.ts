import crypto from "node:crypto"
import { cacheFetchedAt, cacheGet, cacheGetShared, cacheRemainingMs, cacheSet } from "./cache"
import { combineAbortSignals, raceWithAbort } from "./abort-signal"
import { timedFetch } from "./outbound-stats"
import { recordMdbCacheHit, recordMdbRequest } from "./mdblist-stats"
import { hashMdbKeyForQuota, isMdbKeyParked, noteMdbQuotaExhausted429, noteMdbQuotaSuccess } from "./mdblist-quota"
import { buildMDBListListUrl, MAX_CATALOG_URL_LENGTH } from "./catalog-provider-detect"
import type { CustomCatalogSortOrder } from "./types"

export interface MDBListEntry {
  imdb: string
  title: string
  year: number
  tmdb?: number
  /** Id TVDB (liste TVDB: gli entity espongono solo questo + tipo). La
   *  pipeline lo risolve in TMDB via tmdbFindByTvdb, come per gli imdb-only. */
  tvdb?: number
  mediatype?: "movie" | "show" | "anime" | "tv"
  poster_path?: string | null
}

export const MDBLISTS = [
  { key: 'mdblistMovie', label: 'Di tendenza', url: 'https://mdblist.com/lists/snoak/trending-movies' },
  { key: 'mdblistShow', label: 'Serie di tendenza', url: 'https://mdblist.com/lists/snoak/trakt-s-trending-shows' },
  { key: 'mdblistAnime', label: 'Anime di tendenza', url: 'https://mdblist.com/lists/snoak/trending-anime-shows' },
  { key: 'mdblistAnimeMovie', label: 'Film anime di tendenza', url: 'https://mdblist.com/lists/snoak/trending-anime-movies' },
] as const

// A2: 12h list cache TTL. Only NON-empty results are cached long-term:
// a network error (catch → []) must not freeze the list, it retries on
// the next access (empties at 60s, unchanged).
const CACHE_TTL_MS = 12 * 60 * 60 * 1000

/**
 * Inflight coalescing for identical concurrent list reads (same cache-key
 * identity as the list cache): concurrent chart refreshes/requests share one
 * transport. Same pattern as tmdb.ts — a waiter races the shared work with
 * its own cap (own signal + fetch timeout) so a slow owner never appends a
 * short-deadline caller; the owner/transport/entry are untouched.
 */
const MDB_FETCH_TIMEOUT_MS = 8000
const mdbListInflight = new Map<string, Promise<MDBListEntry[]>>()

// Single cached block per list: Stremio paginates with skip=0,20,40...
// over 20-item windows, but upstream is called only once every 12h.
// Aligned with fetchCustomMDBList (default limit 500).
export const MDBLIST_BLOCK_SIZE = 500

// Last good copy of each list, served while MDBList is failing. Process memory
// only (LRU cache, never KV); a genuine empty answer overwrites it.
const LAST_GOOD_TTL_MS = 7 * 24 * 60 * 60 * 1000
const FAILURE_TTL_MS = 60_000

/** Lists served from the last good copy: callers must not re-cache them as fresh. */
export const staleMdbLists = new WeakSet<MDBListEntry[]>()

function rememberList(cacheKey: string, items: MDBListEntry[]): void {
  cacheSet(cacheKey, items, ["mdblist"], items.length > 0 ? CACHE_TTL_MS : FAILURE_TTL_MS)
  cacheSet(`lastgood:${cacheKey}`, items, ["mdblist"], LAST_GOOD_TTL_MS, { localOnly: true })
}

/** 60s backoff: no re-hit of MDBList while it is failing. */
function rememberFailure(cacheKey: string): void {
  cacheSet(cacheKey, [], ["mdblist"], FAILURE_TTL_MS, { localOnly: true })
  cacheSet(`failed:${cacheKey}`, true, ["mdblist"], FAILURE_TTL_MS, { localOnly: true })
}

function lastGoodList(cacheKey: string): MDBListEntry[] {
  const good = cacheGet<MDBListEntry[]>(`lastgood:${cacheKey}`)
  if (!good?.length) return []
  recordMdbCacheHit("ram")
  const copy = [...good]
  staleMdbLists.add(copy)
  return copy
}

function listCacheKey(listKey: string, apiKey?: string): string {
  const keyHash = apiKey ? hashMdbKeyForQuota(apiKey).slice(0, 16) : "none"
  return `mdblist:list:${listKey}:${keyHash}`
}

/** True when the latest fetch of this list failed (within the backoff window). */
export function mdblistRecentlyFailed(listKey: string, apiKey?: string): boolean {
  return cacheGet(`failed:${listCacheKey(listKey, apiKey)}`) !== null
}

/**
 * Remaining lifetime (ms) of an MDBList source list from its ABSOLUTE
 * provenance (generation timestamp + 12h TTL, 60s on empties), or null when
 * absent/expired. Read-only: never fetches, never renews (Task D poster
 * freshness cap for the anime-rank path). The key scheme mirrors
 * fetchMDBList exactly — a mismatch safely yields null (no cap).
 */
export function mdblistRemainingMs(
  listKey: string,
  apiKey?: string,
  nowMs: number = Date.now(),
): number | null {
  return cacheRemainingMs(listCacheKey(listKey, apiKey), nowMs)
}

export async function fetchMDBList(
  listKey: string,
  apiKey?: string,
  // R3: signal esterno (es. deadline render) combinato col timeout interno.
  signal?: AbortSignal,
  /**
   * Cycle-aware freshness floor (fixed chart cycles): a cached entry fetched
   * BEFORE this instant is treated as stale and refreshed, so pre-boundary
   * payloads never masquerade as freshly retrieved in-slot data. Unset =
   * today's TTL-only behavior (all non-chart consumers unchanged).
   */
  minFetchedAtMs?: number,
  /**
   * Strict chart-cycle mode: transport failure (HTTP !ok, invalid payload,
   * network error, abort) THROWS instead of resolving [], and a cached []
   * is never trusted (legacy failure paths cache [] as a 60s negative, so a
   * cached empty cannot prove a genuine success). Genuine successful empties
   * still resolve [] with the same legacy cache side effects. Legacy callers
   * keep the fail-open [] (unchanged default).
   */
  strict?: boolean,
): Promise<MDBListEntry[]> {
  const list = MDBLISTS.find(l => l.key === listKey)
  if (!list) {
    if (strict) throw new Error(`fetchMDBList strict: unknown list ${listKey}`)
    return []
  }
  // Solo la chiave esplicita della richiesta: non esiste più chiave d'istanza.
  const key = apiKey
  // La key cambia il payload → parte del cache key (hash, mai plaintext),
  // come in ratings.ts: due contesti con key diverse non collidono.
  const cacheKey = listCacheKey(listKey, key)
  const cached = cacheGet<MDBListEntry[]>(cacheKey)
  if (cached) {
    // Strict never trusts a cached empty: it may be a failure backoff, which
    // must not masquerade as a successful empty. Non-empty cached rows are
    // provably genuine and honor the same floor check as legacy.
    if (cached.length > 0 || !strict) {
      // Cycle-aware: only reuse entries actually fetched in-slot; otherwise
      // fall through to a real refresh below (both strict and legacy).
      if (minFetchedAtMs === undefined || (cacheFetchedAt(cacheKey) ?? -1) >= minFetchedAtMs) {
        if (cached.length > 0) recordMdbCacheHit("ram")
        return cached.length > 0 ? cached : lastGoodList(cacheKey)
      }
    }
  }
  /** Failures reject in the shared work; each caller picks its own outcome. */
  const settle = (error: unknown): MDBListEntry[] => {
    if (strict) throw error
    return lastGoodList(cacheKey)
  }
  if (signal?.aborted) return settle(new Error(`fetchMDBList strict: aborted (${listKey})`))
  // Inflight coalescing (chart fan-out): a concurrent identical read shares
  // the owner's transport; this waiter keeps its own cap.
  const mdbPending = mdbListInflight.get(cacheKey)
  if (mdbPending) return raceWithAbort(mdbPending, combineAbortSignals(signal, MDB_FETCH_TIMEOUT_MS)).catch(settle)
  // The shared transport has its own timeouts only: a caller's abort ends that
  // caller's wait, never the fetch the others are waiting for.
  const mdbWork: Promise<MDBListEntry[]> = (async (): Promise<MDBListEntry[]> => {
  const fail = (marker: string): never => {
    rememberFailure(cacheKey)
    throw new Error(`fetchMDBList strict: ${marker} (${listKey})`)
  }
  /**
   * Narrow strict-only shape guard (cycle 3): the supported shapes are an
   * array payload or an object carrying at least one collection array
   * (`items`/`movies`/`shows`, empty allowed as genuine empty). Anything
   * else on HTTP 200 (null body, wrong-typed field, explicit error object)
   * is a provider failure, never a genuine empty. Legacy keeps the old
   * fall-through to [] untouched.
   */
  const assertStrictMDBShape = (data: unknown, payload: unknown): void => {
    const hasCollectionArray =
      Array.isArray(payload) ||
      (!!payload && typeof payload === "object" && (
        Array.isArray((payload as { items?: unknown }).items) ||
        Array.isArray((payload as { movies?: unknown }).movies) ||
        Array.isArray((payload as { shows?: unknown }).shows)
      ))
    if (!hasCollectionArray) fail("malformed-payload")
  }
  const assertStrictMDBRows = (rawItems: Array<unknown>): void => {
    if (rawItems.length === 0) return
    const hasId = rawItems.some((it) => {
      const r = it as { imdb_id?: unknown; imdb?: unknown; tmdb_id?: unknown; tmdb?: unknown; ids?: { tmdb?: unknown }; id?: unknown } | null
      if (!r || typeof r !== "object") return false
      const rawTmdb = r.tmdb_id ?? r.tmdb ?? r.ids?.tmdb ?? r.id
      const n = Number(rawTmdb)
      if (Number.isFinite(n) && n > 0) return true
      const imdb = r.imdb_id ?? r.imdb
      return typeof imdb === "string" && imdb.trim().length > 0
    })
    if (!hasId) fail("malformed-rows")
  }
    // Riavvio o replica: la lista già pagata è in KV.
    let sharedSource: "ram" | "kv" | undefined
    const shared = await cacheGetShared<MDBListEntry[]>(cacheKey, ["mdblist"], undefined, (source) => { sharedSource = source })
    if (shared?.length && (minFetchedAtMs === undefined || (cacheFetchedAt(cacheKey) ?? -1) >= minFetchedAtMs)) {
      if (sharedSource) recordMdbCacheHit(sharedSource)
      cacheSet(`lastgood:${cacheKey}`, shared, ["mdblist"], LAST_GOOD_TTL_MS, { localOnly: true })
      return shared
    }
    let res: Response | null = null
    let data: unknown
    try {
    const slug = list.url.split('/').pop()
    // MDBLIST_API_URL esplicito (test E2E: punta al mock server locale) vince
    // sempre sulla key, così i test restano deterministici senza chiamate reali.
    // In produzione MDBLIST_API_URL è assente e si usa l'endpoint reale
    // (con key se disponibile).
    const explicitUrl = process.env.MDBLIST_API_URL

    if (explicitUrl) {
      recordMdbRequest("listItems")
      res = await timedFetch(`${explicitUrl}/lists/snoak/${slug}`, { signal: AbortSignal.timeout(MDB_FETCH_TIMEOUT_MS) }).catch(() => null)
    } else if (key) {
      // Daily-quota parking sits BEHIND the list cache above: cache hits are
      // still served, only the fresh keyed fetch is skipped in favor of the
      // same existing public fallback below (zero quota spend until reset).
      // Mock-server runs (MDBLIST_API_URL set) stay isolated: no quota state
      // is read or recorded there.
      if (!isMdbKeyParked(key)) {
        recordMdbRequest("listItems")
        res = await timedFetch(`https://api.mdblist.com/lists/snoak/${slug}/items?apikey=${encodeURIComponent(key)}&limit=${MDBLIST_BLOCK_SIZE}`, {
          headers: { "User-Agent": "Mozilla/5.0 Pictorium" },
          signal: AbortSignal.timeout(MDB_FETCH_TIMEOUT_MS),
        }).catch(() => null)
        if (res) {
          const headers = { get: (n: string) => { try { return res!.headers.get(n) } catch { return null } } }
          if (!res.ok && res.status === 429 && noteMdbQuotaExhausted429(headers, key)) {
            // Exhausted key: drop the keyed response so the public fallback
            // below runs; the key stays parked until its reset.
            res = null
          } else if (res.ok) {
            // Last-token success still returns its data; future keyed calls
            // park until reset.
            noteMdbQuotaSuccess(headers, key)
          }
        }
      }
    }

    if (!res || !res.ok) {
      // Fallback endpoint pubblico JSON diretto
      recordMdbRequest("publicList")
      res = await timedFetch(`https://mdblist.com/lists/snoak/${slug}/json`, {
        headers: { "User-Agent": "Mozilla/5.0 Pictorium" },
        signal: AbortSignal.timeout(MDB_FETCH_TIMEOUT_MS),
      }).catch(() => null)
    }
    } catch {
      return fail("transport")
    }

    if (!res || !res.ok) return fail(`http-${res?.status ?? "noresponse"}`)
    try {
      data = await res.json()
    } catch {
      return fail("invalid-json")
    }
    const payload = (
      Array.isArray(data) ? data : ((data as { data?: unknown } | null)?.data || data)
    ) as {
      items?: unknown
      movies?: unknown
      shows?: unknown
    } | unknown[]
    const isMovie = listKey === "mdblistMovie" || listKey === "mdblistAnimeMovie"
    type RawItem = { imdb_id?: string; imdb?: string; title?: string; year?: number | string; release_year?: number | string; tmdb_id?: number | string; tmdb?: number | string; ids?: { tmdb?: number | string }; id?: number | string }
    let rawItems: Array<RawItem> = []
    if (Array.isArray(payload)) {
      rawItems = payload as Array<RawItem>
    } else if (Array.isArray(payload?.items) && payload.items.length > 0) {
      rawItems = payload.items as Array<RawItem>
    } else if (isMovie && Array.isArray(payload?.movies) && payload.movies.length > 0) {
      rawItems = payload.movies as Array<RawItem>
    } else if (!isMovie && Array.isArray(payload?.shows) && payload.shows.length > 0) {
      rawItems = payload.shows as Array<RawItem>
    } else if (Array.isArray(payload?.movies) && payload.movies.length > 0) {
      rawItems = payload.movies as Array<RawItem>
    } else if (Array.isArray(payload?.shows) && payload.shows.length > 0) {
      rawItems = payload.shows as Array<RawItem>
    } else if (Array.isArray(payload?.items)) {
      rawItems = payload.items as Array<RawItem>
    }
    assertStrictMDBShape(data, payload)
    assertStrictMDBRows(rawItems)

    const seenIds = new Set<string>()
    const items: MDBListEntry[] = []
    for (const item of rawItems) {
      const imdb = item.imdb_id || item.imdb || ""
      const title = item.title || ""
      const year = Number(item.year || item.release_year) || 0
      const rawTmdb = item.tmdb_id || item.tmdb || item.ids?.tmdb || item.id || undefined
      const tmdb = rawTmdb !== undefined && Number.isFinite(Number(rawTmdb)) ? Number(rawTmdb) : undefined
      const dedupeKey = tmdb ? `tmdb:${tmdb}` : (imdb ? `imdb:${imdb}` : `title:${title}:${year}`)
      if (seenIds.has(dedupeKey)) continue
      seenIds.add(dedupeKey)
      items.push({ imdb, title, year, tmdb })
      if (items.length >= MDBLIST_BLOCK_SIZE) break
    }
    rememberList(cacheKey, items)
    return items
  })().finally(() => {
    if (mdbListInflight.get(cacheKey) === mdbWork) mdbListInflight.delete(cacheKey)
  })
  mdbWork.catch(() => {})
  mdbListInflight.set(cacheKey, mdbWork)
  return raceWithAbort(mdbWork, combineAbortSignals(signal, 2 * MDB_FETCH_TIMEOUT_MS)).catch(settle)
}

export function parseMDBListTarget(input: string): { user?: string; slug?: string; id?: string } | null {
  let trimmed = input.trim()
  if (!trimmed || trimmed.length > MAX_CATALOG_URL_LENGTH) return null
  // Rimuove eventuali /json, /items, query params e trailing slash
  trimmed = trimmed.replace(/\/json\/?$/i, "").replace(/\/items\/?$/i, "").replace(/\?.*$/, "").replace(/\/+$/, "")

  // https://mdblist.com/lists/user/slug
  const urlMatch = trimmed.match(/(?:https?:\/\/)?(?:api\.)?mdblist\.com\/lists\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)/i)
  if (urlMatch) {
    return { user: urlMatch[1], slug: urlMatch[2] }
  }

  // https://mdblist.com/lists/12345
  const idUrlMatch = trimmed.match(/(?:https?:\/\/)?(?:api\.)?mdblist\.com\/lists\/([0-9]+)/i)
  if (idUrlMatch) {
    return { id: idUrlMatch[1] }
  }

  // https://mdblist.com/lists/some-slug
  const singleSlugUrlMatch = trimmed.match(/(?:https?:\/\/)?(?:api\.)?mdblist\.com\/lists\/([a-zA-Z0-9_.-]+)/i)
  if (singleSlugUrlMatch) {
    return { slug: singleSlugUrlMatch[1] }
  }

  const slashParts = trimmed.split("/")
  if (slashParts.length === 2 && slashParts[0] && slashParts[1]) {
    return { user: slashParts[0], slug: slashParts[1] }
  }
  if (/^[0-9]+$/.test(trimmed)) {
    return { id: trimmed }
  }
  if (/^[a-zA-Z0-9_.-]+$/.test(trimmed)) {
    return { slug: trimmed }
  }
  return null
}

export async function fetchCustomMDBList(
  urlOrSlug: string,
  apiKey?: string,
  limit: number = 500,
  signal?: AbortSignal,
  sort?: { sortBy: string; sortHow: CustomCatalogSortOrder } | null,
): Promise<MDBListEntry[]> {
  const target = parseMDBListTarget(urlOrSlug)
  if (!target) return []

  // Solo la chiave risolta dal chiamante (resolveUserApiKeys): un fallback env
  // qui aggirerebbe la guardia scoped/multi-user (open-proxy sulla chiave d'istanza).
  const key = apiKey
  const keyHash = key ? crypto.createHash("sha1").update(key).digest("hex").slice(0, 8) : "none"
  const targetHash = crypto.createHash("sha1").update(urlOrSlug.trim()).digest("hex").slice(0, 8)
  // The explicit sort changes the payload, so it is part of the 12h source
  // key (legacy unsorted keys stay byte-identical).
  const sortFragment = sort ? `:so${sort.sortBy}:${sort.sortHow}` : ""
  // The limit truncates the cached payload, so it is part of the key too (a
  // 500-item entry must never answer a 1000-item request).
  const cacheKey = `mdblist:custom:${targetHash}:${keyHash}:l${limit}${sortFragment}`
  const cached = cacheGet<MDBListEntry[]>(cacheKey)
  if (cached) {
    if (cached.length > 0) recordMdbCacheHit("ram")
    return cached.length > 0 ? cached : lastGoodList(cacheKey)
  }
  if (signal?.aborted) return lastGoodList(cacheKey)
  // Inflight coalescing (same pattern as fetchMDBList): concurrent identical
  // cold reads share one upstream call; each caller keeps its own cap.
  let work = customMdbInflight.get(cacheKey)
  const cap = work ? 10_000 : 20_000
  if (!work) {
    const started: Promise<MDBListEntry[]> = (async () => {
      let sharedSource: "ram" | "kv" | undefined
      const shared = await cacheGetShared<MDBListEntry[]>(cacheKey, ["mdblist"], undefined, (source) => { sharedSource = source })
      if (shared?.length) {
        if (sharedSource) recordMdbCacheHit(sharedSource)
        cacheSet(`lastgood:${cacheKey}`, shared, ["mdblist"], LAST_GOOD_TTL_MS, { localOnly: true })
        return shared
      }
      return fetchCustomMDBListUpstream(target, key, limit, sort, cacheKey)
    })().finally(() => {
      if (customMdbInflight.get(cacheKey) === started) customMdbInflight.delete(cacheKey)
    })
    started.catch(() => {})
    customMdbInflight.set(cacheKey, started)
    work = started
  }
  return raceWithAbort(work, combineAbortSignals(signal, cap)).catch(() => lastGoodList(cacheKey))
}

const customMdbInflight = new Map<string, Promise<MDBListEntry[]>>()

async function fetchCustomMDBListUpstream(
  target: NonNullable<ReturnType<typeof parseMDBListTarget>>,
  key: string | undefined,
  limit: number,
  sort: { sortBy: string; sortHow: CustomCatalogSortOrder } | null | undefined,
  cacheKey: string,
): Promise<MDBListEntry[]> {

  // MDBList item sort query: `sort` field allowlist + `order` direction.
  // Applied to the keyed endpoint only (the public JSON fallback ignores
  // unknown query params and keeps its documented shape).
  const sortQuery = sort ? `&sort=${encodeURIComponent(sort.sortBy)}&order=${sort.sortHow}` : ""

  try {
    const explicitUrl = process.env.MDBLIST_API_URL
    let res: Response | null = null

    if (explicitUrl) {
      const slug = target.slug || target.id || "custom"
      recordMdbRequest("listItems")
      res = await timedFetch(`${explicitUrl}/lists/custom/${slug}${sortQuery ? `?${sortQuery.slice(1)}` : ""}`, { signal: AbortSignal.timeout(10000) }).catch(() => null)
    } else if (key) {
      // Same daily-quota parking as fetchMDBList above: a parked key skips
      // the keyed fetch and uses the public fallback below (zero quota
      // spend). Mock-server runs (MDBLIST_API_URL set) stay isolated.
      let keyUrl = ""
      if (!isMdbKeyParked(key)) {
        if (target.id) {
          keyUrl = `https://api.mdblist.com/lists/${target.id}/items?apikey=${encodeURIComponent(key)}&limit=${limit}${sortQuery}`
        } else if (target.user && target.slug) {
          keyUrl = `https://api.mdblist.com/lists/${encodeURIComponent(target.user)}/${encodeURIComponent(target.slug)}/items?apikey=${encodeURIComponent(key)}&limit=${limit}${sortQuery}`
        } else if (target.slug) {
          keyUrl = `https://api.mdblist.com/lists/${encodeURIComponent(target.slug)}/items?apikey=${encodeURIComponent(key)}&limit=${limit}${sortQuery}`
        }
      }
      if (keyUrl) {
        recordMdbRequest("listItems")
        res = await timedFetch(keyUrl, {
          headers: { "User-Agent": "Mozilla/5.0 Pictorium" },
          signal: AbortSignal.timeout(10000),
        }).catch(() => null)
        if (res) {
          const headers = { get: (n: string) => { try { return res!.headers.get(n) } catch { return null } } }
          if (!res.ok && res.status === 429 && noteMdbQuotaExhausted429(headers, key)) {
            res = null
          } else if (res.ok) {
            noteMdbQuotaSuccess(headers, key)
          }
        }
      }
    }

    // Se la chiamata con chiave è fallita o non c'è chiave, usa l'endpoint pubblico JSON
    if (!res || !res.ok) {
      let publicUrl = ""
      if (target.user && target.slug) {
        publicUrl = `https://mdblist.com/lists/${encodeURIComponent(target.user)}/${encodeURIComponent(target.slug)}/json`
      } else if (target.id) {
        publicUrl = `https://mdblist.com/lists/${encodeURIComponent(target.id)}/json`
      } else if (target.slug) {
        publicUrl = `https://mdblist.com/lists/${encodeURIComponent(target.slug)}/json`
      }
      if (publicUrl) {
        recordMdbRequest("publicList")
        res = await timedFetch(publicUrl, {
          headers: { "User-Agent": "Mozilla/5.0 Pictorium" },
          signal: AbortSignal.timeout(10000),
        }).catch(() => null)
      }
    }

    if (!res || !res.ok) throw new Error("fetchCustomMDBList: transport")
    const data = await res.json()
    const payload = Array.isArray(data) ? data : (data?.data || data)
    let rawItems: Array<{
      imdb_id?: string
      imdb?: string
      title?: string
      name?: string
      year?: number | string
      release_year?: number | string
      tmdb_id?: number | string
      tmdb?: number | string
      ids?: { tmdb?: number | string; imdb?: string }
      id?: number | string
      mediatype?: "movie" | "show" | "anime" | "tv"
      media_type?: "movie" | "show" | "anime" | "tv"
      type?: "movie" | "show" | "anime" | "tv"
      show?: boolean
    }> = []

    if (Array.isArray(payload)) {
      rawItems = payload
    } else if (Array.isArray(payload?.items)) {
      rawItems = payload.items
    } else if (Array.isArray(payload?.movies) || Array.isArray(payload?.shows)) {
      // Le sezioni movies/shows portano il tipo: lo si annota come default
      // (il campo proprio dell'item vince se presente) così i cataloghi
      // "mixed" non sdoppiano gli item senza tipo in film+serie.
      const movies = (payload.movies || []).map((m: { mediatype?: string }) => ({ mediatype: "movie" as const, ...m }))
      const shows = (payload.shows || []).map((s: { mediatype?: string }) => ({ mediatype: "show" as const, ...s }))
      rawItems = [...movies, ...shows]
    }

    const seenCustom = new Set<string>()
    const items: MDBListEntry[] = []
    for (const item of rawItems) {
      const imdb = item.imdb_id || item.imdb || item.ids?.imdb || ""
      const title = item.title || item.name || ""
      const year = Number(item.year || item.release_year) || 0
      const tmdb = item.tmdb_id ? Number(item.tmdb_id) : item.tmdb ? Number(item.tmdb) : item.ids?.tmdb ? Number(item.ids.tmdb) : (item.id && Number.isFinite(Number(item.id)) ? Number(item.id) : undefined)
      const mediatype = item.mediatype || item.media_type || item.type || (item.show ? "show" : undefined)
      const dedupeKey = tmdb ? `tmdb:${tmdb}` : (imdb ? `imdb:${imdb}` : `title:${title}:${year}`)
      if (seenCustom.has(dedupeKey)) continue
      seenCustom.add(dedupeKey)
      items.push({ imdb, title, year, tmdb, mediatype })
      if (items.length >= limit) break
    }
    rememberList(cacheKey, items)
    return items
  } catch (error) {
    rememberFailure(cacheKey)
    throw error
  }
}

// ---------------------------------------------------------------------------
// MDBList browse (read-only): top lists, list search, user lists.
//
// Read-only picker support for the "New catalog" dialog. Same key handling as
// the list fetch above: the key never enters a cache key, log, or response
// (only a short sha1 hash in the key), the daily-quota parking gate from
// `mdblist-quota.ts` skips the keyed fetch while exhausted (zero quota spend),
// and results are cached 60 minutes. No public fallback: browsing is a keyed
// feature (without a key the caller gets an empty list, never a guessed feed).
// ---------------------------------------------------------------------------

/** Browse cache lifetime (top/search/user lists). */
export const MDBLIST_BROWSE_TTL_MS = 60 * 60 * 1000
export const MDBLIST_BROWSE_MAX_LIMIT = 50

export interface MDBListSummary {
  readonly id: number | null
  readonly name: string
  readonly slug: string | null
  readonly userName: string | null
  readonly mediaType: "movie" | "show" | "anime" | "tv" | null
  readonly itemCount: number | null
  readonly likes: number
  readonly description: string | null
  /** Canonical import URL (`https://mdblist.com/lists/...`), null if unusable. */
  readonly url: string | null
}

/** Tolerant parser for the three browse payload shapes (array or envelope). */
export function parseMDBListSummaries(data: unknown): MDBListSummary[] {
  const envelope = data && typeof data === "object" ? (data as Record<string, unknown>) : null
  const raw = Array.isArray(data)
    ? data
    : Array.isArray(envelope?.lists)
      ? envelope?.lists
      : Array.isArray(envelope?.data)
        ? envelope?.data
        : Array.isArray(envelope?.items)
          ? envelope?.items
          : []
  const out: MDBListSummary[] = []
  const seen = new Set<string>()
  for (const item of raw as Array<Record<string, unknown>>) {
    if (!item || typeof item !== "object") continue
    const name = typeof item.name === "string" ? item.name.trim() : typeof item.title === "string" ? item.title.trim() : ""
    if (!name) continue
    const slugRaw = item.slug ?? item.list_slug
    const slug = typeof slugRaw === "string" && slugRaw.trim() ? slugRaw.trim() : null
    const rawId = item.id ?? item.list_id
    const idNum = Number(rawId)
    const id = Number.isFinite(idNum) && idNum > 0 ? Math.floor(idNum) : null
    if (!slug && id === null) continue
    const userRaw = item.user_name ?? item.username ?? item.user
    const userName =
      typeof userRaw === "string" && userRaw.trim()
        ? userRaw.trim()
        : userRaw && typeof userRaw === "object"
          ? (() => {
              const u = userRaw as Record<string, unknown>
              const v = u.username ?? u.name ?? u.user_name
              return typeof v === "string" && v.trim() ? v.trim() : null
            })()
          : null
    const mediaRaw = item.mediatype ?? item.media_type ?? item.type
    const mediaType =
      mediaRaw === "movie" || mediaRaw === "show" || mediaRaw === "anime" || mediaRaw === "tv"
        ? mediaRaw
        : null
    const rawCount = item.items_count ?? item.items
    const itemCount =
      typeof rawCount === "number" && Number.isFinite(rawCount) && rawCount >= 0
        ? Math.floor(rawCount)
        : Array.isArray(rawCount)
          ? rawCount.length
          : null
    const likesRaw = Number(item.likes)
    const likes = Number.isFinite(likesRaw) && likesRaw > 0 ? Math.floor(likesRaw) : 0
    const description = typeof item.description === "string" && item.description.trim() ? item.description.trim() : null
    const dedupeKey = `${userName ?? ""}:${slug ?? ""}:${id ?? ""}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    out.push({
      id,
      name,
      slug,
      userName,
      mediaType,
      itemCount,
      likes,
      description,
      url: buildMDBListListUrl({ userName, slug, id }),
    })
  }
  return out
}

function mdbListApiBase(): string {
  return (process.env.MDBLIST_API_URL || "https://api.mdblist.com").replace(/\/+$/, "")
}

function browseLimit(limit: number): number {
  if (!Number.isFinite(limit)) return 30
  return Math.max(1, Math.min(MDBLIST_BROWSE_MAX_LIMIT, Math.floor(limit)))
}

async function fetchMDBListBrowse(
  cacheNamespace: string,
  apiKey: string | undefined,
  path: string,
  signal?: AbortSignal,
): Promise<MDBListSummary[]> {
  if (!apiKey) return []
  const keyHash = crypto.createHash("sha1").update(apiKey).digest("hex").slice(0, 8)
  const cacheKey = `mdblist:browse:${cacheNamespace}:${keyHash}`
  const cached = await cacheGetShared<MDBListSummary[]>(cacheKey, ["mdblist"], undefined, recordMdbCacheHit)
  if (cached) return cached
  // Exhausted key: cached results above are still served, the fresh keyed
  // fetch is skipped (zero quota spend until reset).
  if (isMdbKeyParked(apiKey) || signal?.aborted) return []
  const url = `${mdbListApiBase()}${path}${path.includes("?") ? "&" : "?"}apikey=${encodeURIComponent(apiKey)}`
  recordMdbRequest("listBrowse")
  const res = await timedFetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 Pictorium" },
    signal: combineAbortSignals(signal, 8000),
  }).catch(() => null)
  if (!res) return []
  if (!res.ok) {
    if (res.status === 429) noteMdbQuotaExhausted429(res.headers, apiKey)
    return []
  }
  noteMdbQuotaSuccess(res.headers, apiKey)
  const data = await res.json().catch(() => null)
  if (data === null) return []
  const lists = parseMDBListSummaries(data)
  cacheSet(cacheKey, lists, ["mdblist"], MDBLIST_BROWSE_TTL_MS)
  return lists
}

/** Top MDBList lists (`GET /lists/top`). Empty without a key. */
export async function fetchMDBListTopLists(
  apiKey?: string,
  limit: number = 30,
  signal?: AbortSignal,
): Promise<MDBListSummary[]> {
  const bounded = browseLimit(limit)
  return fetchMDBListBrowse(`top:${bounded}`, apiKey, `/lists/top?limit=${bounded}`, signal)
}

/** Search MDBList lists (`GET /lists/search?query=`). Empty query = no I/O. */
export async function fetchMDBListListSearch(
  query: string,
  apiKey?: string,
  limit: number = 30,
  signal?: AbortSignal,
): Promise<MDBListSummary[]> {
  const q = query.trim().slice(0, 80)
  if (!q) return []
  const bounded = browseLimit(limit)
  const qHash = crypto.createHash("sha1").update(q).digest("hex").slice(0, 10)
  return fetchMDBListBrowse(
    `search:${qHash}:${bounded}`,
    apiKey,
    `/lists/search?query=${encodeURIComponent(q)}&limit=${bounded}`,
    signal,
  )
}

/** Lists owned by one MDBList user (`GET /lists/user/{username}`). */
export async function fetchMDBListUserLists(
  userName: string,
  apiKey?: string,
  limit: number = 30,
  signal?: AbortSignal,
): Promise<MDBListSummary[]> {
  const user = userName.trim()
  if (!user) return []
  if (!/^[A-Za-z0-9_.-]+$/.test(user)) return []
  const bounded = browseLimit(limit)
  const userHash = crypto.createHash("sha1").update(user).digest("hex").slice(0, 10)
  return fetchMDBListBrowse(
    `user:${userHash}:${bounded}`,
    apiKey,
    `/lists/user/${encodeURIComponent(user)}?limit=${bounded}`,
    signal,
  )
}
