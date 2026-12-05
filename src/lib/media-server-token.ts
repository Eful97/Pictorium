/**
 * Media server token: a per-space, revocable credential for URLs that a
 * media server stores (the Plex provider URL and the poster/thumbnail URLs it
 * returns).
 *
 * - The token is 256 random bits (`mst_` + base64url). It carries nothing:
 *   no space UUID, no key, no expiry to decode.
 * - Only `sha256(token)` is persisted: a per-space record (`hash`,
 *   `createdAt`) and an index `hash → uuid` to find the space. The clear
 *   token is shown once, when it is created.
 * - Creating a new token revokes the previous one; revoking deletes both
 *   entries. Resolution checks the index AND the space record, so a stale
 *   index entry (crash between writes, wiped space) never resolves.
 * - Positive resolutions are cached in-process for 30 s; this process evicts
 *   on revoke, other replicas follow within the TTL.
 */
import crypto from "node:crypto"
import fsp from "node:fs/promises"
import path from "node:path"
import { atomicWriteFile } from "@/lib/atomic-write"
import { DATA_DIR } from "@/lib/data-dir"
import { getKv, getStorageMode } from "@/lib/kv"
import { createLogger } from "@/lib/logger"
import { sanitizeUserId, userDir } from "@/lib/user-auth"

const log = createLogger("media-server-token")

const TOKEN_PREFIX = "mst_"
const TOKEN_RE = /^mst_[A-Za-z0-9_-]{43}$/

interface SpaceTokenRecord {
  hash: string
  createdAt: string
}

export interface MediaServerTokenStatus {
  active: boolean
  createdAt: string | null
}

function isKvMode(): boolean {
  return getStorageMode() === "kv"
}

export function isMediaServerTokenFormat(value: string | null | undefined): value is string {
  return typeof value === "string" && TOKEN_RE.test(value)
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf-8").digest("hex")
}

function hexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || !/^[0-9a-f]+$/.test(a) || !/^[0-9a-f]+$/.test(b)) return false
  return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"))
}

// ---- storage ----

const spaceKvKey = (uuid: string) => `user:${uuid}:mst`
const indexKvKey = (hash: string) => `mst:${hash}`
const spaceFile = (uuid: string) => path.join(userDir(uuid), "media-server-token.json")
const INDEX_FILE = () => path.join(DATA_DIR, "media-server-tokens.json")

// File mode: one writer at a time for the shared index.
let fileQueue: Promise<unknown> = Promise.resolve()
function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const run = fileQueue.then(fn, fn)
  fileQueue = run.catch(() => undefined)
  return run
}

async function readFileIndex(): Promise<Record<string, string>> {
  try {
    const parsed = JSON.parse(await fsp.readFile(INDEX_FILE(), "utf-8")) as unknown
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {}
  } catch {
    return {}
  }
}

async function writeFileIndex(index: Record<string, string>): Promise<void> {
  await fsp.mkdir(DATA_DIR, { recursive: true })
  await atomicWriteFile(INDEX_FILE(), JSON.stringify(index), { mode: 0o600 })
}

function validRecord(raw: unknown): SpaceTokenRecord | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Partial<SpaceTokenRecord>
  return typeof r.hash === "string" && /^[0-9a-f]{64}$/.test(r.hash) && typeof r.createdAt === "string"
    ? { hash: r.hash, createdAt: r.createdAt }
    : null
}

async function readSpaceRecord(uuid: string): Promise<SpaceTokenRecord | null> {
  if (isKvMode()) return validRecord(await getKv().get(spaceKvKey(uuid)))
  try {
    return validRecord(JSON.parse(await fsp.readFile(spaceFile(uuid), "utf-8")))
  } catch {
    return null
  }
}

async function lookupIndex(hash: string): Promise<string | null> {
  const raw = isKvMode() ? await getKv().get<string>(indexKvKey(hash)) : (await readFileIndex())[hash]
  return sanitizeUserId(typeof raw === "string" ? raw : null)
}

// ---- cache ----

const CACHE_TTL_MS = 30_000
const CACHE_MAX = 5_000
const resolved = new Map<string, { uuid: string; at: number }>()

function evictUser(uuid: string): void {
  for (const [hash, v] of resolved) if (v.uuid === uuid) resolved.delete(hash)
}

/** Test only. */
export function __resetMediaServerTokenCache(): void {
  resolved.clear()
}

// ---- API ----

/** Creates (or replaces) the space token. Returns the clear token, once. */
export async function createMediaServerToken(uuid: string): Promise<{ token: string; createdAt: string }> {
  const userId = sanitizeUserId(uuid)
  if (!userId) throw new Error("Invalid user id")
  const token = TOKEN_PREFIX + crypto.randomBytes(32).toString("base64url")
  const record: SpaceTokenRecord = { hash: hashToken(token), createdAt: new Date().toISOString() }
  const previous = await readSpaceRecord(userId)
  evictUser(userId)
  if (isKvMode()) {
    const kv = getKv()
    // Index first, record second: until the record is written the new token
    // does not resolve, and the old one stops as soon as the record changes.
    await kv.set(indexKvKey(record.hash), userId)
    await kv.set(spaceKvKey(userId), record)
    if (previous && previous.hash !== record.hash) await kv.del(indexKvKey(previous.hash)).catch(() => 0)
  } else {
    await serialized(async () => {
      const index = await readFileIndex()
      index[record.hash] = userId
      if (previous) delete index[previous.hash]
      await writeFileIndex(index)
      await fsp.mkdir(userDir(userId), { recursive: true })
      await atomicWriteFile(spaceFile(userId), JSON.stringify(record), { mode: 0o600 })
    })
  }
  log.info("Media server token created", { uuid: userId })
  return { token, createdAt: record.createdAt }
}

/** Revokes the space token. Returns true when there was one. */
export async function revokeMediaServerToken(uuid: string): Promise<boolean> {
  const userId = sanitizeUserId(uuid)
  if (!userId) return false
  const previous = await readSpaceRecord(userId)
  evictUser(userId)
  if (isKvMode()) {
    const kv = getKv()
    await kv.del(spaceKvKey(userId))
    if (previous) await kv.del(indexKvKey(previous.hash)).catch(() => 0)
  } else {
    await serialized(async () => {
      await fsp.rm(spaceFile(userId), { force: true })
      if (previous) {
        const index = await readFileIndex()
        if (previous.hash in index) {
          delete index[previous.hash]
          await writeFileIndex(index)
        }
      }
    })
  }
  if (previous) log.info("Media server token revoked", { uuid: userId })
  return previous !== null
}

export async function getMediaServerTokenStatus(uuid: string): Promise<MediaServerTokenStatus> {
  const userId = sanitizeUserId(uuid)
  const record = userId ? await readSpaceRecord(userId) : null
  return { active: record !== null, createdAt: record?.createdAt ?? null }
}

/**
 * Space UUID of a token, or null for a malformed, unknown or revoked token.
 * Throws only when the store is unreachable (callers answer 503, never
 * "anonymous").
 */
export async function resolveMediaServerToken(token: string | null | undefined): Promise<string | null> {
  if (!isMediaServerTokenFormat(token)) return null
  const hash = hashToken(token)
  const now = Date.now()
  const hit = resolved.get(hash)
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.uuid
  resolved.delete(hash)
  const uuid = await lookupIndex(hash)
  if (!uuid) return null
  const record = await readSpaceRecord(uuid)
  if (!record || !hexEqual(record.hash, hash)) return null
  if (resolved.size >= CACHE_MAX) resolved.clear()
  resolved.set(hash, { uuid, at: now })
  return uuid
}
