import fsp from "node:fs/promises"
import path from "node:path"
import type { Mapping } from "@/lib/types"
import { getCatalogEpoch } from "@/lib/catalog-epoch"
import { DATA_DIR } from "@/lib/data-dir"
import { createLogger } from "@/lib/logger"
import { setAsideCorruptFile } from "@/lib/storage-read-error"
import { envWithFallback } from "@/lib/env-compat"
import { getMaxMappingsPerUser } from "@/lib/user-auth"
import { getKv, getStorageMode as getKvStorageMode, KvTimeoutError, withKvTimeout } from "@/lib/kv"

export type { Mapping }

/** Superata la quota mapping del namespace utente → il caller risponde 413. */
export class QuotaExceededError extends Error {
  constructor(readonly max: number) {
    super(`Mapping quota exceeded (max ${max} mappings per user)`)
    this.name = "QuotaExceededError"
  }
}

// userId validati dai caller (sanitizeUserId); qui fail-closed difensivo:
// un id non-UUID non tocca mai path né chiavi KV.
function assertValidUserId(userId: string): void {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("Invalid user id")
}

const log = createLogger("store")

// Lettura live (mai a module level): i test mutano le env + resetModules.
// Nome senza prefisso `use`: la regola react-hooks lo scambierebbe per un Hook.
function isKvMode(): boolean {
  return getKvStorageMode() === "kv"
}

export function getStorageMode(): "kv" | "file" {
  return getKvStorageMode()
}

const debugStore = envWithFallback("DEBUG") === "1"

if (getKvStorageMode() === "file" && debugStore) {
  log.info("Data directory", { dir: DATA_DIR, file: path.join(DATA_DIR, "mappings.json") })
}

// ---- Vercel KV helpers ----

// The poster hot path reads a mapping on every render. The hash is downloaded
// whole (one command for a whole catalog grid) and then kept while the catalog
// epoch of the namespace is unchanged: every save bumps it, and the poster
// request reads it anyway (server defaults), so an unchanged hash costs no
// further transfer. The age cap covers what does not bump the epoch: automatic
// poster rotation on another instance, or a failed bump.
const KV_MAP_MAX_AGE_MS = process.env.NODE_ENV === "test" ? 0 : 30_000
const EPOCH_WAIT_MS = 500

interface KvMapCache<T> {
  map: Record<string, T> | null
  at: number
  /** null = unknown when loaded: valid only until the epoch is readable again. */
  epoch: string | null
  /** Local writes so far: a load that overlapped one must not be kept. */
  writes: number
  inflight: Promise<Record<string, T>> | null
  inflightEpoch: string | null
  loadId: number
}

function emptyKvMapCache<T>(): KvMapCache<T> {
  return { map: null, at: 0, epoch: null, writes: 0, inflight: null, inflightEpoch: null, loadId: 0 }
}

async function kvReadMap<T>(c: KvMapCache<T>, hash: string, userId: string | null): Promise<Record<string, T>> {
  // Epoch BEFORE the hash: a save in between leaves new data under the old
  // epoch (one extra reload), never old data under the new one.
  // Short cap: with a stalled KV the hash read below has its own full timeout.
  const epoch = await withKvTimeout(getCatalogEpoch(userId), EPOCH_WAIT_MS).catch(() => null)
  if (c.map && (epoch === null || c.epoch === epoch) && Date.now() - c.at < KV_MAP_MAX_AGE_MS) return c.map
  // Joining a load that started before the last save could return old data.
  if (c.inflight && c.inflightEpoch === epoch) return c.inflight
  const writes = c.writes
  const loadId = ++c.loadId
  const run = (async () => {
    let raw: Record<string, T> | null
    try {
      raw = await withKvTimeout(getKv().hgetall<Record<string, T>>(hash))
    } catch (e) {
      // KV stallato: fail-open sulla mappa stantia (o vuota), mai hang. La
      // promise si chiude sempre così il finally libera l'inflight.
      if (e instanceof KvTimeoutError) return c.map ?? {}
      throw e
    }
    const map = raw ?? {}
    if (c.writes === writes && c.loadId === loadId) {
      c.map = map
      c.at = Date.now()
      c.epoch = epoch
    }
    return map
  })().finally(() => { if (c.loadId === loadId) c.inflight = null })
  c.inflight = run
  c.inflightEpoch = epoch
  return run
}

/** Mirror a local write in the cached map (the user opens the poster right after a save). */
function patchKvMap<T>(c: KvMapCache<T> | undefined, patch: (map: Record<string, T>) => void): void {
  if (!c) return
  c.writes++
  c.inflight = null // later reads must not join a load older than this write
  if (c.map) patch(c.map)
}

const kvGlobalCache = emptyKvMapCache<Mapping>()

function kvReadAllCached(): Promise<Record<string, Mapping>> {
  return kvReadMap(kvGlobalCache, "mappings", null)
}

async function kvUpsert(mapping: Mapping, keepUpdatedAt = false) {
  const key = `${mapping.mediaType}:${mapping.tmdbId}`
  const next = keepUpdatedAt && mapping.updatedAt
    ? { ...mapping }
    : { ...mapping, updatedAt: new Date().toISOString() }
  await getKv().hset("mappings", { [key]: next })
  patchKvMap(kvGlobalCache, (map) => { map[key] = next })
}

async function kvRemove(type: "movie" | "tv", id: number) {
  const key = `${type}:${id}`
  await getKv().hdel("mappings", key)
  patchKvMap(kvGlobalCache, (map) => { delete map[key] })
}

async function kvRemoveAll() {
  await getKv().del("mappings")
  patchKvMap(kvGlobalCache, () => { kvGlobalCache.map = {} })
}

async function kvImportMappings(mappings: Mapping[]) {
  // Import vuoto: hset con 0 campi fa 500 su Redis — niente da scrivere.
  if (mappings.length === 0) return
  const entries: Record<string, Mapping> = {}
  const now = new Date().toISOString()
  for (const m of mappings) {
    // Timbra updatedAt come fa upsert(): i cache key dei poster includono
    // mapping.updatedAt (mapVersion), quindi senza timbro l'import resterebbe
    // invisibile alla cache e i poster continuerebbero ad essere serviti stantii.
    entries[`${m.mediaType}:${m.tmdbId}`] = { ...m, updatedAt: now }
  }
  await getKv().hset("mappings", entries)
  patchKvMap(kvGlobalCache, (map) => { Object.assign(map, entries) })
}

// ---- KV per-utente (multi-user) ----
// Stesso pattern del globale ma su hash `mappings:<uuid>` con cache per-utente
// (cap LRU: i namespace caldi restano in memoria senza OOM su istanze aperte).

const kvUserCaches = new Map<string, KvMapCache<Mapping>>()
const KV_USER_CACHE_CAP = 200

function userKvKey(userId: string): string {
  return `mappings:${userId}`
}

function kvUserCacheFor(userId: string): KvMapCache<Mapping> {
  let c = kvUserCaches.get(userId)
  if (c) {
    // Promote LRU.
    kvUserCaches.delete(userId)
    kvUserCaches.set(userId, c)
    return c
  }
  c = emptyKvMapCache<Mapping>()
  if (kvUserCaches.size >= KV_USER_CACHE_CAP) {
    const oldest = kvUserCaches.keys().next().value
    if (oldest !== undefined) kvUserCaches.delete(oldest)
  }
  kvUserCaches.set(userId, c)
  return c
}

function kvReadAllCachedFor(userId: string): Promise<Record<string, Mapping>> {
  return kvReadMap(kvUserCacheFor(userId), userKvKey(userId), userId)
}

/**
 * Profondità degli inflight KV (globale + namespace utente): early warning per
 * /api/status. Se sale e non scende, una lettura KV è appesa.
 */
export function getStoreInflightSize(): number {
  let n = kvGlobalCache.inflight ? 1 : 0
  for (const c of kvUserCaches.values()) if (c.inflight) n++
  return n
}

// ---- Atomic KV quota scripts (Q2b2, cross-instance) ----
// Single-hash check+write: the quota decision (HEXISTS/HLEN) and the HSET run
// in ONE server-side EVAL. Checks precede writes because a Lua runtime error
// aborts WITHOUT rolling back prior writes. JSON payloads travel as explicit
// strings (parity across the Redis/Upstash adapters, same as Q2b1 presets).
// Return codes: 0 stored, 1 quota exceeded, 3 unexpected key type
// (fail-closed, never a quota rejection).
const MAPPING_UPSERT_SCRIPT = `-- pictorium:mapping-upsert:v1
if redis.call('TYPE', KEYS[1])['ok'] ~= 'none' and redis.call('TYPE', KEYS[1])['ok'] ~= 'hash' then
  return 3
end
if redis.call('HEXISTS', KEYS[1], ARGV[2]) == 1 then
  redis.call('HSET', KEYS[1], ARGV[2], ARGV[3])
  return 0
end
if redis.call('HLEN', KEYS[1]) >= tonumber(ARGV[1]) then
  return 1
end
redis.call('HSET', KEYS[1], ARGV[2], ARGV[3])
return 0`

const MAPPING_IMPORT_SCRIPT = `-- pictorium:mapping-import:v1
if redis.call('TYPE', KEYS[1])['ok'] ~= 'none' and redis.call('TYPE', KEYS[1])['ok'] ~= 'hash' then
  return 3
end
local fresh = 0
for i = 2, #ARGV, 2 do
  if redis.call('HEXISTS', KEYS[1], ARGV[i]) == 0 then
    fresh = fresh + 1
  end
end
if redis.call('HLEN', KEYS[1]) + fresh > tonumber(ARGV[1]) then
  return 1
end
for i = 2, #ARGV, 2 do
  redis.call('HSET', KEYS[1], ARGV[i], ARGV[i + 1])
end
return 0`

// Alias insert with a counted companion hash (the mappings hash of the same
// namespace). Preserves the historical asymmetry ON PURPOSE: mapping writes
// never count aliases, but a NEW alias field is gated on
// HLEN(aliases)+HLEN(mappings) >= max, while an alias overwrite bypasses the
// gate. Global aliases keep counting against global mappings (historical).
// No symmetric aggregate cap is imposed on mapping writes here — that stays a
// residual contract decision, not a silent Q2b2 change.
const ALIAS_SET_SCRIPT = `-- pictorium:alias-set:v1
if redis.call('TYPE', KEYS[1])['ok'] ~= 'none' and redis.call('TYPE', KEYS[1])['ok'] ~= 'hash' then
  return 3
end
if redis.call('TYPE', KEYS[2])['ok'] ~= 'none' and redis.call('TYPE', KEYS[2])['ok'] ~= 'hash' then
  return 3
end
if redis.call('HEXISTS', KEYS[1], ARGV[2]) == 1 then
  redis.call('HSET', KEYS[1], ARGV[2], ARGV[3])
  return 0
end
if redis.call('HLEN', KEYS[1]) + redis.call('HLEN', KEYS[2]) >= tonumber(ARGV[1]) then
  return 1
end
redis.call('HSET', KEYS[1], ARGV[2], ARGV[3])
return 0`

/**
 * Strict fail-closed reply validation: only integer 0/1/3 is accepted
 * (number or numeric string — integer Redis reply on both adapters).
 * Number(null/false/'') coerces to 0 and would fake a successful store, so
 * the raw reply is inspected first; anything else fails closed generically
 * (never a quota rejection).
 */
function parseHashEvalCode(raw: unknown): number {
  let code = NaN
  if (typeof raw === "number") code = raw
  else if (typeof raw === "string" && raw.trim() !== "") code = Number(raw)
  if (!Number.isInteger(code) || (code !== 0 && code !== 1 && code !== 3)) {
    throw new Error("KV quota write failed: unexpected KV result")
  }
  return code
}

async function kvUpsertFor(userId: string, mapping: Mapping, keepUpdatedAt = false) {
  const key = `${mapping.mediaType}:${mapping.tmdbId}`
  const next = keepUpdatedAt && mapping.updatedAt
    ? { ...mapping }
    : { ...mapping, updatedAt: new Date().toISOString() }
  // Atomic cross-instance quota insert (Q2b2): the HEXISTS/HLEN check and the
  // HSET run in ONE server-side EVAL, so two instances racing at max-1 admit
  // exactly one writer. Overwrites (HEXISTS=1) bypass the quota, matching the
  // historical check-then-write semantics (allowed even at/over quota).
  // Only code 1 maps to QuotaExceededError (HTTP 413); transport errors and
  // timeouts propagate unchanged (unknown outcome, never a quota rejection).
  const raw: unknown = await getKv().eval<unknown>(
    MAPPING_UPSERT_SCRIPT,
    [userKvKey(userId)],
    [String(getMaxMappingsPerUser()), key, JSON.stringify(next)],
  )
  const code = parseHashEvalCode(raw)
  if (code === 1) throw new QuotaExceededError(getMaxMappingsPerUser())
  if (code === 3) throw new Error("Mapping save failed: unexpected KV key type")
  patchKvMap(kvUserCaches.get(userId), (map) => { map[key] = next })
}

async function kvRemoveFor(userId: string, type: "movie" | "tv", id: number) {
  const key = `${type}:${id}`
  await getKv().hdel(userKvKey(userId), key)
  patchKvMap(kvUserCaches.get(userId), (map) => { delete map[key] })
}

async function kvRemoveAllFor(userId: string) {
  await getKv().del(userKvKey(userId))
  const c = kvUserCaches.get(userId)
  patchKvMap(c, () => { if (c) c.map = {} })
}

// ---- File-based helpers (HF / local) ----

const DATA_FILE = path.join(DATA_DIR, "mappings.json")
let writeQueue = Promise.resolve()
// In-memory mirror so reads never go stale during a write
let memCache: Record<string, Mapping> | null = null
let memCacheTime = 0

// Leggere lo stat del file a ogni lettura è costoso su storage remoti
// (HF Spaces: bucket FUSE con round-trip di rete per ogni stat). Lo stat viene
// fatto al massimo ogni READ_STAT_TTL_MS; le scritture nostre aggiornano la
// memCache subito, quindi la staleness è limitata alle scritture di ALTRI
// processi (multi-istanza) ed è bounded a 500ms. Nei test il TTL è 0 per
// mantenere il determinismo (i test scrivono il file e lo rileggono subito).
const READ_STAT_TTL_MS = process.env.NODE_ENV === "test" ? 0 : 500
let lastStatAt = 0

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error
}

/**
 * Top-level shape guard for the JSON persistence files: valid JSON such as
 * `null`, arrays or scalars parses fine but is not a record map. Assigning it
 * to the in-memory caches makes callers throw (Object.values(null)) or
 * misinterpret records, and can break the next write. Reject it here so the
 * existing catch falls back to the last-known-good cache (or {} cold) with
 * the usual warning log.
 */
function assertRecordMap(value: unknown, file: string): asserts value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Invalid top-level shape in ${file}: expected a JSON object`)
  }
}

/** Consecutive write failures — resets to 0 on success */
let writeFailures = 0

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task)
  writeQueue = run.then(
    () => { writeFailures = 0 },
    (error) => {
      writeFailures++
      const msg = error instanceof Error ? error.message : String(error)
      log.error("Write queue task failed", { error: msg, consecutiveFailures: writeFailures })
      if (writeFailures >= 5) {
        log.error("Write queue has 5+ consecutive failures — check disk permissions or storage backend")
      }
      throw error
    },
  )
  // Il chiamante riceve l'errore da `run`; la catena memorizzata non deve
  // restare una rejection non gestita.
  writeQueue.catch(() => {})
  return run
}

async function ensureDataDir() {
  await fsp.mkdir(DATA_DIR, { recursive: true }).catch((e) => {
    const msg = e instanceof Error ? e.message : String(e)
    log.error(`Failed to create data dir '${DATA_DIR}': ${msg}`)
    throw new Error(`Cannot create data directory: ${msg}`)
  })
}

/**
 * Read from disk, then update the in-memory mirror. `forWrite` (here and in the
 * loaders below): with an unreadable file and no last known copy, never start
 * from `{}` over it — see setAsideCorruptFile.
 */
async function loadFromDisk(forWrite = false): Promise<Record<string, Mapping>> {
  try {
    const stat = await fsp.stat(DATA_FILE).catch(() => null)
    const raw = await fsp.readFile(DATA_FILE, "utf-8")
    const data = JSON.parse(raw) as Record<string, Mapping>
    assertRecordMap(data, DATA_FILE)
    memCache = data
    memCacheTime = stat ? stat.mtimeMs : Date.now()
    return data
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      memCache = {}
      // Sentinella: il file non esiste. Con memCacheTime=0 qualsiasi file
      // creato successivamente (anche nello stesso millisecondo da un altro
      // worker) ha mtime > 0 e viene rilevato al prossimo stat. Con Date.now()
      // una scrittura nello stesso ms non veniva vista (mtime == cacheTime) e
      // la cache restava stantia (race vista nei test CI).
      memCacheTime = 0
      return {}
    }
    const message = error instanceof Error ? error.message : String(error)
    log.warn("Failed to load mappings", { error: message })
    if (forWrite && !memCache) await setAsideCorruptFile(DATA_FILE, "posters", error)
    return memCache ?? {}
  }
}

/**
 * Fast read via in-memory mirror, refreshing from disk if file was modified.
 */
async function readFromMem(): Promise<Record<string, Mapping>> {
  const now = Date.now()
  if (memCache && now - lastStatAt < READ_STAT_TTL_MS) return memCache
  lastStatAt = now
  try {
    const stat = await fsp.stat(DATA_FILE)
    if (memCache && stat.mtimeMs <= memCacheTime) return memCache
  } catch {
    if (memCache) return memCache
  }
  return loadFromDisk()
}

async function persist(data: Record<string, Mapping>) {
  await ensureDataDir()
  const tmp = `${DATA_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  try {
    await fsp.writeFile(tmp, JSON.stringify(data))
    try {
      await fsp.rename(tmp, DATA_FILE)
    } catch (e) {
      if (isNodeError(e) && (e as NodeJS.ErrnoException).code === "EXDEV") {
        // HF Storage FUSE può dare EXDEV se tmp e DATA_FILE sono su mount diversi
        // (es. symlink o /tmp separato). Fallback come in flixpatrol.ts: copy+unlink
        await fsp.copyFile(tmp, DATA_FILE)
        await fsp.unlink(tmp).catch(() => {})
      } else {
        throw e
      }
    }
    // Aggiorna la memCache SOLO dopo la write riuscita: se la persist fallisce,
    // la memCache resta coerente con il disco e non serve dati mai persistiti.
    memCache = data
    memCacheTime = Date.now()
  } catch (e) {
    await fsp.unlink(tmp).catch(() => {})
    const msg = e instanceof Error ? e.message : String(e)
    log.error("Failed to write mappings", { file: DATA_FILE, error: msg })
    if (msg.includes("EACCES") || msg.includes("EPERM")) {
      log.error("Permission error — check that data dir is writable", { dir: DATA_DIR })
      log.error("If using HF Storage Bucket, verify it's linked in Space Settings -> Storage")
    }
    throw new Error(`Cannot persist mappings: ${msg}`)
  }
}

// ---- File-based per-utente (multi-user) ----
// Mirror in memoria per namespace con cap LRU + TTL: stessi 500ms del globale,
// evict oltre USER_MIRROR_CAP utenti caldi (bound su istanze aperte).

interface UserMirror {
  data: Record<string, Mapping> | null
  time: number
  lastStat: number
}

const userMirrors = new Map<string, UserMirror>()
const USER_MIRROR_CAP = 200

function userFile(userId: string): string {
  return path.join(DATA_DIR, "users", userId, "mappings.json")
}

function userMirrorFor(userId: string): UserMirror {
  let m = userMirrors.get(userId)
  if (m) {
    userMirrors.delete(userId)
    userMirrors.set(userId, m)
    return m
  }
  m = { data: null, time: 0, lastStat: 0 }
  if (userMirrors.size >= USER_MIRROR_CAP) {
    const oldest = userMirrors.keys().next().value
    if (oldest !== undefined) userMirrors.delete(oldest)
  }
  userMirrors.set(userId, m)
  return m
}

async function loadUserFromDisk(userId: string, forWrite = false): Promise<Record<string, Mapping>> {
  const file = userFile(userId)
  const mirror = userMirrorFor(userId)
  try {
    const stat = await fsp.stat(file).catch(() => null)
    const raw = await fsp.readFile(file, "utf-8")
    const data = JSON.parse(raw) as Record<string, Mapping>
    assertRecordMap(data, file)
    mirror.data = data
    mirror.time = stat ? stat.mtimeMs : Date.now()
    return data
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      mirror.data = {}
      mirror.time = 0
      return {}
    }
    const message = error instanceof Error ? error.message : String(error)
    log.warn("Failed to load user mappings", { error: message })
    if (forWrite && !mirror.data) await setAsideCorruptFile(file, "posters", error)
    return mirror.data ?? {}
  }
}

async function readUserFromMem(userId: string): Promise<Record<string, Mapping>> {
  const mirror = userMirrorFor(userId)
  const now = Date.now()
  if (mirror.data && now - mirror.lastStat < READ_STAT_TTL_MS) return mirror.data
  mirror.lastStat = now
  try {
    const stat = await fsp.stat(userFile(userId))
    if (mirror.data && stat.mtimeMs <= mirror.time) return mirror.data
  } catch (e) {
    // File sparito (wipe account): ricarica da disco (resetta il mirror a {}),
    // mai servire lo snapshot stantio. Altri errori → fallback al mirror.
    if (isNodeError(e) && e.code === "ENOENT") return loadUserFromDisk(userId)
    if (mirror.data) return mirror.data
  }
  return loadUserFromDisk(userId)
}

async function persistUser(userId: string, data: Record<string, Mapping>) {
  const file = userFile(userId)
  await fsp.mkdir(path.dirname(file), { recursive: true }).catch((e) => {
    const msg = e instanceof Error ? e.message : String(e)
    log.error(`Failed to create user data dir '${path.dirname(file)}': ${msg}`)
    throw new Error(`Cannot create user data directory: ${msg}`)
  })
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  try {
    await fsp.writeFile(tmp, JSON.stringify(data))
    try {
      await fsp.rename(tmp, file)
    } catch (e) {
      if (isNodeError(e) && (e as NodeJS.ErrnoException).code === "EXDEV") {
        await fsp.copyFile(tmp, file)
        await fsp.unlink(tmp).catch(() => {})
      } else {
        throw e
      }
    }
    const mirror = userMirrorFor(userId)
    mirror.data = data
    mirror.time = Date.now()
  } catch (e) {
    await fsp.unlink(tmp).catch(() => {})
    const msg = e instanceof Error ? e.message : String(e)
    log.error("Failed to write user mappings", { error: msg })
    throw new Error(`Cannot persist user mappings: ${msg}`)
  }
}

// Code di scrittura per-utente: la coda globale serializzava tutti i
// namespace insieme (uno stallo su un utente bloccava gli altri).
const userWriteQueues = new Map<string, Promise<unknown>>()
const userWriteFailures = new Map<string, number>()

function enqueueUserWrite<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const prev = userWriteQueues.get(userId) ?? Promise.resolve()
  const run = (prev as Promise<unknown>).then(task, task)
  const tracked = run.then(
    () => { userWriteFailures.set(userId, 0) },
    (error) => {
      const n = (userWriteFailures.get(userId) ?? 0) + 1
      userWriteFailures.set(userId, n)
      const msg = error instanceof Error ? error.message : String(error)
      log.error("User write queue task failed", { error: msg, consecutiveFailures: n })
      throw error
    },
  )
  userWriteQueues.set(userId, tracked)
  // L'errore viaggia sul `run` restituito al chiamante: questo catch evita
  // solo la unhandled-rejection sulla promise archiviata in coda.
  tracked.catch(() => {})
  return run
}

/** Quota per-utente: lancia QuotaExceededError se una chiave NUOVA sfora il cap. */
function assertUserQuota(data: Record<string, Mapping>, key: string): void {
  if (key in data) return
  const max = getMaxMappingsPerUser()
  if (Object.keys(data).length >= max) throw new QuotaExceededError(max)
}

/** Evict delle cache in-process del namespace (wipe account). Solo test + user-activity. */
export function __evictUserStoreCache(userId: string): void {
  userMirrors.delete(userId)
  kvUserCaches.delete(userId)
}

// ---- Exported API ----

export async function getAll(userId?: string | null): Promise<Mapping[]> {
  if (userId) {
    assertValidUserId(userId)
    if (isKvMode()) return Object.values(await kvReadAllCachedFor(userId))
    return Object.values(await readUserFromMem(userId))
  }
  if (isKvMode()) return Object.values(await kvReadAllCached())
  return Object.values(await readFromMem())
}

export async function getById(
  type: "movie" | "tv",
  id: number,
  userId?: string | null,
  /** `fresh`: in KV mode read the field itself, never the cache nor an older in-flight read. */
  options?: { fresh?: boolean },
): Promise<Mapping | null> {
  // Namespace stretto: con userId SOLO il namespace, mai fallback globale.
  if (userId) {
    assertValidUserId(userId)
    if (options?.fresh && isKvMode()) {
      return (await withKvTimeout(getKv().hget<Mapping>(userKvKey(userId), `${type}:${id}`))) ?? null
    }
    if (isKvMode()) return (await kvReadAllCachedFor(userId))[`${type}:${id}`] ?? null
    const data = await readUserFromMem(userId)
    return data[`${type}:${id}`] ?? null
  }
  if (options?.fresh && isKvMode()) {
    return (await withKvTimeout(getKv().hget<Mapping>("mappings", `${type}:${id}`))) ?? null
  }
  if (isKvMode()) return (await kvReadAllCached())[`${type}:${id}`] ?? null
  const key = `${type}:${id}`
  const data = await readFromMem()
  return data[key] ?? null
}

export interface UpsertOptions {
  /**
   * Preserve the mapping's own `updatedAt` instead of stamping a new one.
   *
   * Used ONLY by thumbnail-only writes: `updatedAt` feeds the poster `mv`
   * URL param and `:mu`/mapVersion poster cache identity, so a thumbnail
   * change must not rotate poster URLs/cache. Meta/catalog freshness for those
   * writes is carried by the catalog epoch bump (cross-instance), not by this
   * timestamp.
   */
  keepUpdatedAt?: boolean
}

export async function upsert(mapping: Mapping, userId?: string | null, options?: UpsertOptions) {
  const stamp = (): string => options?.keepUpdatedAt && mapping.updatedAt
    ? mapping.updatedAt
    : new Date().toISOString()
  if (userId) {
    assertValidUserId(userId)
    if (isKvMode()) {
      // No client pre-read: the authoritative quota decision lives inside the
      // atomic EVAL in kvUpsertFor (cross-instance safe).
      await kvUpsertFor(userId, mapping, options?.keepUpdatedAt)
      return
    }
    return enqueueUserWrite(userId, async () => {
      const data = await loadUserFromDisk(userId, true)
      const key = `${mapping.mediaType}:${mapping.tmdbId}`
      assertUserQuota(data, key)
      data[key] = { ...mapping, updatedAt: stamp() }
      await persistUser(userId, data)
    })
  }
  if (isKvMode()) {
    await kvUpsert(mapping, options?.keepUpdatedAt)
    return
  }
  return enqueueWrite(async () => {
    // Fix M13: rilettura FORZATA da disco dentro la coda di scrittura.
    // Prima readFromMem() poteva restituire la memCache stantia (TTL 500ms):
    // due istanze che scrivevano insieme si sovrascrivevano le entry (lost
    // update). La coda serializza le scritture di questo processo, ma il
    // merge deve partire dallo stato reale su disco, non dal mirror.
    const data = await loadFromDisk(true)
    const key = `${mapping.mediaType}:${mapping.tmdbId}`
    data[key] = { ...mapping, updatedAt: stamp() }
    await persist(data)
  })
}

export async function remove(type: "movie" | "tv", id: number, userId?: string | null) {
  if (userId) {
    assertValidUserId(userId)
    if (isKvMode()) {
      await kvRemoveFor(userId, type, id)
      return
    }
    return enqueueUserWrite(userId, async () => {
      const data = await loadUserFromDisk(userId, true)
      const key = `${type}:${id}`
      delete data[key]
      await persistUser(userId, data)
    })
  }
  if (isKvMode()) {
    await kvRemove(type, id)
    return
  }
  return enqueueWrite(async () => {
    const data = await loadFromDisk(true)
    const key = `${type}:${id}`
    delete data[key]
    await persist(data)
  })
}

export async function removeAll(userId?: string | null) {
  if (userId) {
    assertValidUserId(userId)
    if (isKvMode()) {
      await kvRemoveAllFor(userId)
      return
    }
    return enqueueUserWrite(userId, async () => {
      await persistUser(userId, {})
    })
  }
  if (isKvMode()) {
    await kvRemoveAll()
    return
  }
  return enqueueWrite(async () => {
    await persist({})
  })
}

export async function importMappings(mappings: Mapping[], userId?: string | null) {
  // Import vuoto: no-op (hset con 0 campi fa 500 su Redis — v1.23.0).
  if (mappings.length === 0) return
  if (userId) {
    assertValidUserId(userId)
    if (isKvMode()) {
      // Atomic cross-instance quota import (Q2b2): dedupe on the field key
      // first (last wins, same as the keyed-object write below), then ONE
      // EVAL counts fresh fields via HEXISTS and rejects all-or-nothing when
      // HLEN+fresh > max. That preserves the historical rule that an
      // all-overwrite import is still rejected while already over quota.
      const max = getMaxMappingsPerUser()
      const entries: Record<string, Mapping> = {}
      const now = new Date().toISOString()
      for (const m of mappings) {
        entries[`${m.mediaType}:${m.tmdbId}`] = { ...m, updatedAt: now }
      }
      const fields = Object.keys(entries)
      if (fields.length === 0) return
      const args: string[] = [String(max)]
      for (const f of fields) args.push(f, JSON.stringify(entries[f]))
      const raw: unknown = await getKv().eval<unknown>(MAPPING_IMPORT_SCRIPT, [userKvKey(userId)], args)
      const code = parseHashEvalCode(raw)
      if (code === 1) throw new QuotaExceededError(max)
      if (code === 3) throw new Error("Mapping import failed: unexpected KV key type")
      patchKvMap(kvUserCaches.get(userId), (map) => { Object.assign(map, entries) })
      return
    }
    return enqueueUserWrite(userId, async () => {
      const data = await loadUserFromDisk(userId, true) // Fix M13: merge sullo stato reale su disco
      const max = getMaxMappingsPerUser()
      const fresh = mappings.filter((m) => !(`${m.mediaType}:${m.tmdbId}` in data))
      if (Object.keys(data).length + fresh.length > max) throw new QuotaExceededError(max)
      const now = new Date().toISOString()
      for (const m of mappings) {
        const key = `${m.mediaType}:${m.tmdbId}`
        // Stesso motivo del ramo KV: updatedAt è parte del cache key dei poster.
        data[key] = { ...m, updatedAt: now }
      }
      await persistUser(userId, data)
    })
  }
  if (isKvMode()) {
    await kvImportMappings(mappings)
    return
  }
  return enqueueWrite(async () => {
    const data = await loadFromDisk(true) // Fix M13: merge sullo stato reale su disco
    const now = new Date().toISOString()
    for (const m of mappings) {
      const key = `${m.mediaType}:${m.tmdbId}`
      // Stesso motivo del ramo KV: updatedAt è parte del cache key dei poster.
      data[key] = { ...m, updatedAt: now }
    }
    await persist(data)
  })
}

// ---- IMDb aliases (tt... → show Saved, per-namespace) ----
// Un tt di franchise (es. Monster tt13207736, una sola scheda per 4 stagioni
// su Cinemeta/AIO) non si risolve via TMDB /find sulla entry di stagione
// (es. tv:299939, imdb_id vuoto): l'alias manuale cuce il ponte e vince sul
// /find. Stesso pattern dei mapping (KV + file, globale + per-utente), quota
// condivisa: un alias pesa come un rigo mapping.

export interface ImdbAlias {
  imdbId: string
  mediaType: "movie" | "tv"
  tmdbId: number
  updatedAt?: string
}

const IMDB_ALIAS_RE = /^tt\d{1,20}$/

export function isValidImdbAliasId(value: unknown): value is string {
  return typeof value === "string" && IMDB_ALIAS_RE.test(value.trim())
}

function normalizeAliasId(imdbId: string): string {
  return imdbId.trim()
}

function assertValidAlias(alias: ImdbAlias): void {
  if (!isValidImdbAliasId(alias.imdbId)) throw new Error("Invalid imdbId: must match tt<number>")
  if (alias.mediaType !== "movie" && alias.mediaType !== "tv") throw new Error("Invalid mediaType")
  if (!Number.isInteger(alias.tmdbId) || alias.tmdbId <= 0) throw new Error("Invalid tmdbId")
}

function userAliasKvKey(userId: string): string {
  return `aliases:${userId}`
}

// ---- KV per-utente + globale (stessa cache dei mapping, vedi kvReadMap) ----

let kvAliasGlobal = emptyKvMapCache<ImdbAlias>()
const kvAliasUserCaches = new Map<string, KvMapCache<ImdbAlias>>()
const KV_ALIAS_USER_CACHE_CAP = 200

function kvAliasUserCacheFor(userId: string): KvMapCache<ImdbAlias> {
  let c = kvAliasUserCaches.get(userId)
  if (c) {
    kvAliasUserCaches.delete(userId)
    kvAliasUserCaches.set(userId, c)
    return c
  }
  c = emptyKvMapCache<ImdbAlias>()
  if (kvAliasUserCaches.size >= KV_ALIAS_USER_CACHE_CAP) {
    const oldest = kvAliasUserCaches.keys().next().value
    if (oldest !== undefined) kvAliasUserCaches.delete(oldest)
  }
  kvAliasUserCaches.set(userId, c)
  return c
}

// ---- File-based (mirror del pattern mapping) ----

const ALIAS_FILE = path.join(DATA_DIR, "aliases.json")
let aliasMemCache: Record<string, ImdbAlias> | null = null
let aliasMemCacheTime = 0
let aliasLastStatAt = 0

function userAliasFile(userId: string): string {
  return path.join(DATA_DIR, "users", userId, "aliases.json")
}

interface UserAliasMirror {
  data: Record<string, ImdbAlias> | null
  time: number
  lastStat: number
}

const userAliasMirrors = new Map<string, UserAliasMirror>()

function userAliasMirrorFor(userId: string): UserAliasMirror {
  let m = userAliasMirrors.get(userId)
  if (m) {
    userAliasMirrors.delete(userId)
    userAliasMirrors.set(userId, m)
    return m
  }
  m = { data: null, time: 0, lastStat: 0 }
  if (userAliasMirrors.size >= USER_MIRROR_CAP) {
    const oldest = userAliasMirrors.keys().next().value
    if (oldest !== undefined) userAliasMirrors.delete(oldest)
  }
  userAliasMirrors.set(userId, m)
  return m
}

async function loadAliasesFromDisk(forWrite = false): Promise<Record<string, ImdbAlias>> {
  try {
    const stat = await fsp.stat(ALIAS_FILE).catch(() => null)
    const raw = await fsp.readFile(ALIAS_FILE, "utf-8")
    const data = JSON.parse(raw) as Record<string, ImdbAlias>
    assertRecordMap(data, ALIAS_FILE)
    aliasMemCache = data
    aliasMemCacheTime = stat ? stat.mtimeMs : Date.now()
    return data
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      aliasMemCache = {}
      aliasMemCacheTime = 0
      return {}
    }
    const message = error instanceof Error ? error.message : String(error)
    log.warn("Failed to load aliases", { error: message })
    if (forWrite && !aliasMemCache) await setAsideCorruptFile(ALIAS_FILE, "aliases", error)
    return aliasMemCache ?? {}
  }
}

async function readAliasesFromMem(): Promise<Record<string, ImdbAlias>> {
  const now = Date.now()
  if (aliasMemCache && now - aliasLastStatAt < READ_STAT_TTL_MS) return aliasMemCache
  aliasLastStatAt = now
  try {
    const stat = await fsp.stat(ALIAS_FILE)
    if (aliasMemCache && stat.mtimeMs <= aliasMemCacheTime) return aliasMemCache
  } catch {
    if (aliasMemCache) return aliasMemCache
  }
  return loadAliasesFromDisk()
}

async function persistAliases(data: Record<string, ImdbAlias>) {
  await ensureDataDir()
  const tmp = `${ALIAS_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  try {
    await fsp.writeFile(tmp, JSON.stringify(data))
    try {
      await fsp.rename(tmp, ALIAS_FILE)
    } catch (e) {
      if (isNodeError(e) && (e as NodeJS.ErrnoException).code === "EXDEV") {
        await fsp.copyFile(tmp, ALIAS_FILE)
        await fsp.unlink(tmp).catch(() => {})
      } else {
        throw e
      }
    }
    aliasMemCache = data
    aliasMemCacheTime = Date.now()
  } catch (e) {
    await fsp.unlink(tmp).catch(() => {})
    const msg = e instanceof Error ? e.message : String(e)
    log.error("Failed to write aliases", { file: ALIAS_FILE, error: msg })
    throw new Error(`Cannot persist aliases: ${msg}`)
  }
}

async function loadUserAliasesFromDisk(userId: string, forWrite = false): Promise<Record<string, ImdbAlias>> {
  const file = userAliasFile(userId)
  const mirror = userAliasMirrorFor(userId)
  try {
    const stat = await fsp.stat(file).catch(() => null)
    const raw = await fsp.readFile(file, "utf-8")
    const data = JSON.parse(raw) as Record<string, ImdbAlias>
    assertRecordMap(data, file)
    mirror.data = data
    mirror.time = stat ? stat.mtimeMs : Date.now()
    return data
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      mirror.data = {}
      mirror.time = 0
      return {}
    }
    const message = error instanceof Error ? error.message : String(error)
    log.warn("Failed to load user aliases", { error: message })
    if (forWrite && !mirror.data) await setAsideCorruptFile(file, "aliases", error)
    return mirror.data ?? {}
  }
}

async function readUserAliasesFromMem(userId: string): Promise<Record<string, ImdbAlias>> {
  const mirror = userAliasMirrorFor(userId)
  const now = Date.now()
  if (mirror.data && now - mirror.lastStat < READ_STAT_TTL_MS) return mirror.data
  mirror.lastStat = now
  try {
    const stat = await fsp.stat(userAliasFile(userId))
    if (mirror.data && stat.mtimeMs <= mirror.time) return mirror.data
  } catch (e) {
    if (isNodeError(e) && e.code === "ENOENT") return loadUserAliasesFromDisk(userId)
    if (mirror.data) return mirror.data
  }
  return loadUserAliasesFromDisk(userId)
}

async function persistUserAliases(userId: string, data: Record<string, ImdbAlias>) {
  const file = userAliasFile(userId)
  await fsp.mkdir(path.dirname(file), { recursive: true }).catch((e) => {
    const msg = e instanceof Error ? e.message : String(e)
    log.error(`Failed to create user data dir '${path.dirname(file)}': ${msg}`)
    throw new Error(`Cannot create user data directory: ${msg}`)
  })
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  try {
    await fsp.writeFile(tmp, JSON.stringify(data))
    try {
      await fsp.rename(tmp, file)
    } catch (e) {
      if (isNodeError(e) && (e as NodeJS.ErrnoException).code === "EXDEV") {
        await fsp.copyFile(tmp, file)
        await fsp.unlink(tmp).catch(() => {})
      } else {
        throw e
      }
    }
    const mirror = userAliasMirrorFor(userId)
    mirror.data = data
    mirror.time = Date.now()
  } catch (e) {
    await fsp.unlink(tmp).catch(() => {})
    const msg = e instanceof Error ? e.message : String(e)
    log.error("Failed to write user aliases", { error: msg })
    throw new Error(`Cannot persist user aliases: ${msg}`)
  }
}

async function readAliases(userId?: string | null): Promise<Record<string, ImdbAlias>> {
  if (userId) {
    assertValidUserId(userId)
    if (isKvMode()) return kvReadMap(kvAliasUserCacheFor(userId), userAliasKvKey(userId), userId)
    return readUserAliasesFromMem(userId)
  }
  if (isKvMode()) return kvReadMap(kvAliasGlobal, "aliases", null)
  return readAliasesFromMem()
}

/** Quota condivisa mapping+alias: un alias pesa come un rigo mapping. */
async function assertAliasQuota(
  aliases: Record<string, ImdbAlias>,
  key: string,
  userId?: string | null,
): Promise<void> {
  if (key in aliases) return
  const max = getMaxMappingsPerUser()
  const mappingCount = Object.keys(
    userId
      ? (isKvMode() ? await kvReadAllCachedFor(userId) : await readUserFromMem(userId))
      : (isKvMode() ? await kvReadAllCached() : await readFromMem()),
  ).length
  if (mappingCount + Object.keys(aliases).length >= max) throw new QuotaExceededError(max)
}

export async function getAllAliases(userId?: string | null): Promise<ImdbAlias[]> {
  return Object.values(await readAliases(userId))
}

/** Alias per-namespace stretto come getById: con userId mai fallback globale. */
export async function getImdbAlias(imdbId: string, userId?: string | null): Promise<ImdbAlias | null> {
  if (!isValidImdbAliasId(imdbId)) return null
  return (await readAliases(userId))[normalizeAliasId(imdbId)] ?? null
}

export async function setImdbAlias(alias: ImdbAlias, userId?: string | null) {
  assertValidAlias(alias)
  const key = normalizeAliasId(alias.imdbId)
  const next = { ...alias, imdbId: key, updatedAt: new Date().toISOString() }
  if (userId) {
    assertValidUserId(userId)
    if (isKvMode()) {
      // Atomic cross-instance alias insert (Q2b2): the combined
      // mappings+aliases gate and the write run in ONE EVAL. Overwrites
      // bypass the gate, matching the historical assertAliasQuota semantics.
      const max = getMaxMappingsPerUser()
      const raw: unknown = await getKv().eval<unknown>(
        ALIAS_SET_SCRIPT,
        [userAliasKvKey(userId), userKvKey(userId)],
        [String(max), key, JSON.stringify(next)],
      )
      const code = parseHashEvalCode(raw)
      if (code === 1) throw new QuotaExceededError(max)
      if (code === 3) throw new Error("Alias save failed: unexpected KV key type")
      patchKvMap(kvAliasUserCaches.get(userId), (map) => { map[key] = next })
      return
    }
    return enqueueUserWrite(userId, async () => {
      const data = await loadUserAliasesFromDisk(userId, true)
      await assertAliasQuota(data, key, userId)
      data[key] = next
      await persistUserAliases(userId, data)
    })
  }
  if (isKvMode()) {
    // Same atomic gate as the user branch, counting global aliases against
    // global mappings (historical behavior, preserved).
    const max = getMaxMappingsPerUser()
    const raw: unknown = await getKv().eval<unknown>(
      ALIAS_SET_SCRIPT,
      ["aliases", "mappings"],
      [String(max), key, JSON.stringify(next)],
    )
    const code = parseHashEvalCode(raw)
    if (code === 1) throw new QuotaExceededError(max)
    if (code === 3) throw new Error("Alias save failed: unexpected KV key type")
    patchKvMap(kvAliasGlobal, (map) => { map[key] = next })
    return
  }
  return enqueueWrite(async () => {
    const data = await loadAliasesFromDisk(true)
    await assertAliasQuota(data, key)
    data[key] = next
    await persistAliases(data)
  })
}

export async function removeImdbAlias(imdbId: string, userId?: string | null) {
  if (!isValidImdbAliasId(imdbId)) return
  const key = normalizeAliasId(imdbId)
  if (userId) {
    assertValidUserId(userId)
    if (isKvMode()) {
      await getKv().hdel(userAliasKvKey(userId), key)
      patchKvMap(kvAliasUserCaches.get(userId), (map) => { delete map[key] })
      return
    }
    return enqueueUserWrite(userId, async () => {
      const data = await loadUserAliasesFromDisk(userId, true)
      delete data[key]
      await persistUserAliases(userId, data)
    })
  }
  if (isKvMode()) {
    await getKv().hdel("aliases", key)
    patchKvMap(kvAliasGlobal, (map) => { delete map[key] })
    return
  }
  return enqueueWrite(async () => {
    const data = await loadAliasesFromDisk(true)
    delete data[key]
    await persistAliases(data)
  })
}

/**
 * Cascata alla cancellazione mapping: senza, un alias orfano continuerebbe a
 * dirottare il tt sul (vecchio) tmdbId anche dopo che l'utente ha eliminato il
 * poster. Ritorna gli imdbId rimossi.
 */
export async function removeAliasesFor(
  type: "movie" | "tv",
  id: number,
  userId?: string | null,
): Promise<string[]> {
  const data = await readAliases(userId)
  const doomed = Object.keys(data).filter(
    (k) => data[k].mediaType === type && data[k].tmdbId === id,
  )
  for (const k of doomed) {
    await removeImdbAlias(k, userId)
  }
  return doomed
}

/** Evict delle cache alias in-process (wipe account / test). */
export function __evictAliasCache(userId?: string | null): void {
  if (userId) {
    kvAliasUserCaches.delete(userId)
    userAliasMirrors.delete(userId)
    return
  }
  kvAliasGlobal = emptyKvMapCache<ImdbAlias>()
  aliasMemCache = null
}
