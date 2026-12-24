import fsp from "node:fs/promises"
import path from "node:path"
import { createLogger } from "@/lib/logger"
import { userDir } from "@/lib/user-auth"
import { atomicWriteFile } from "@/lib/atomic-write"
import { getKv, getStorageMode } from "@/lib/kv"
import { setAsideCorruptFile, StorageReadError } from "@/lib/storage-read-error"
import {
  decryptProfileSecret,
  encryptProfileSecret,
  isProfileEncryptionAvailable,
  isValidEncBundle,
  profileEncryptionKey,
  type EncBundle,
} from "@/lib/profile-crypto"

const log = createLogger("user-keys")

// Lettura live (mai a module level): i test mutano le env + resetModules.
// Nome senza prefisso `use`: la regola react-hooks lo scambierebbe per un Hook.
function isKvMode(): boolean {
  return getStorageMode() === "kv"
}

export type UserKeyKind = "tmdb" | "mdblist" | "tvdb" | "simkl" | "fanart" | "omdb"
export const USER_KEY_KINDS: readonly UserKeyKind[] = ["tmdb", "mdblist", "tvdb", "simkl", "fanart", "omdb"]

export type UserKeys = Partial<Record<UserKeyKind, string>>

/** Salvataggio rifiutato: cifratura non disponibile → fail-closed, mai in chiaro. */
export class KeysEncryptionUnavailableError extends Error {
  constructor() {
    super("Profile key encryption is unavailable: set PROFILE_ENCRYPTION_KEY (openssl rand -hex 32)")
    this.name = "KeysEncryptionUnavailableError"
  }
}

/** Valore chiave non valido (vuoto oltre il consentito / troppo lungo). */
export class InvalidUserKeyError extends Error {
  constructor(kind: string) {
    super(`Invalid API key for ${kind}`)
    this.name = "InvalidUserKeyError"
  }
}

function assertValidUserId(userId: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) throw new Error("Invalid user id")
}

export function isUserKeysEncryptionAvailable(): boolean {
  return isProfileEncryptionAvailable()
}

interface KeysFile {
  version: 1
  keys: Partial<Record<UserKeyKind, EncBundle>>
  /** Soft-disable per kind (plaintext, mai segreti): la chiave resta cifrata
   * a riposo ma non viene usata per la risoluzione. Assente = tutto attivo. */
  disabled?: Partial<Record<UserKeyKind, boolean>>
  updatedAt: string
}

function keysFile(userId: string): string {
  return path.join(userDir(userId), "keys.json")
}

function keysKvKey(userId: string): string {
  return `user:${userId}:keys`
}

/** `strict` (writers): a failed read throws instead of looking like "no keys saved". */
async function readKeysFile(userId: string, strict = false): Promise<KeysFile | null> {
  if (isKvMode()) {
    try {
      const raw = await getKv().get<KeysFile>(keysKvKey(userId))
      if (raw && typeof raw === "object" && raw.version === 1 && raw.keys && typeof raw.keys === "object") {
        return raw
      }
      return null
    } catch (e) {
      log.warn("user keys KV read failed", { error: e instanceof Error ? e.message : String(e) })
      if (strict) throw new StorageReadError("API keys", e)
      return null
    }
  }
  try {
    const raw = await fsp.readFile(keysFile(userId), "utf-8")
    const parsed = JSON.parse(raw) as Partial<KeysFile>
    if (parsed?.version === 1 && parsed.keys && typeof parsed.keys === "object") {
      return parsed as KeysFile
    }
    return null
  } catch (e) {
    if (e instanceof Error && "code" in e && (e as NodeJS.ErrnoException).code === "ENOENT") return null
    log.warn("user keys read failed", { error: e instanceof Error ? e.message : String(e) })
    if (strict) await setAsideCorruptFile(keysFile(userId), "API keys", e)
    return null
  }
}

/**
 * Chiavi decifrate del namespace (solo memoria, mai loggate).
 * Bundle non decifrabili (env ruotata/rimossa — v1 non supporta rotazione) →
 * skippati con error log e trattati come assenti (degraded, mai throw).
 * Le kind disattivate (soft-disable) sono escluse di default: la risoluzione
 * (cataloghi, poster, meta) non le vede. Solo azioni esplicite del
 * proprietario (reveal, riattivazione) usano `includeDisabled: true`.
 */
export async function getUserKeys(userId: string, opts?: { includeDisabled?: boolean }): Promise<UserKeys> {
  assertValidUserId(userId)
  const file = await readKeysFile(userId)
  if (!file) return {}
  const key = profileEncryptionKey()
  if (!key) {
    log.error("user keys present but PROFILE_ENCRYPTION_KEY is missing/invalid — treating as key-missing")
    return {}
  }
  const disabled = file.disabled ?? {}
  const out: UserKeys = {}
  for (const kind of USER_KEY_KINDS) {
    if (!opts?.includeDisabled && disabled[kind] === true) continue
    const bundle = file.keys[kind]
    if (!isValidEncBundle(bundle)) continue
    try {
      const value = decryptProfileSecret(bundle, key)
      if (value) out[kind] = value
    } catch {
      // Tamper o env cambiata: la singola kind degrada ad assente.
      log.error("user key failed to decrypt — treating as missing", { kind })
    }
  }
  return out
}

/** Flag soft-disable per kind (tutto false se mai impostato). */
export async function getUserKeysDisabled(userId: string): Promise<Record<UserKeyKind, boolean>> {
  assertValidUserId(userId)
  const file = await readKeysFile(userId)
  const disabled = file?.disabled ?? {}
  return {
    tmdb: disabled.tmdb === true,
    mdblist: disabled.mdblist === true,
    tvdb: disabled.tvdb === true,
    simkl: disabled.simkl === true,
    fanart: disabled.fanart === true,
    omdb: disabled.omdb === true,
  }
}

/**
 * True when the space has any saved key bundle (no decryption). Used by the
 * unused-space cleanup, so it fails SAFE: a read error, or a record whose shape
 * is not recognised, counts as "has keys" and the space is kept.
 */
export async function hasStoredUserKeys(userId: string): Promise<boolean> {
  assertValidUserId(userId)
  let raw: unknown
  try {
    if (isKvMode()) {
      raw = await getKv().get<unknown>(keysKvKey(userId))
    } else {
      raw = JSON.parse(await fsp.readFile(keysFile(userId), "utf-8"))
    }
  } catch (e) {
    if (!isKvMode() && e instanceof Error && (e as NodeJS.ErrnoException).code === "ENOENT") return false
    return true
  }
  if (raw === null || raw === undefined) return false
  // Only a recognised record with no stored entries proves absence; any other
  // shape (malformed bundle, array, unknown version) keeps the space.
  if (typeof raw !== "object" || Array.isArray(raw)) return true
  const rec = raw as { version?: unknown; keys?: unknown }
  if (rec.version !== 1) return true
  const keys = rec.keys
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) return true
  return Object.values(keys as Record<string, unknown>).some((v) => v !== undefined && v !== null)
}

/** Solo presenza per kind (booleans): nessun valore, nessuna decifratura. */
export async function getUserKeysStatus(userId: string): Promise<Record<UserKeyKind, boolean>> {
  assertValidUserId(userId)
  const file = await readKeysFile(userId)
  return {
    tmdb: isValidEncBundle(file?.keys.tmdb),
    mdblist: isValidEncBundle(file?.keys.mdblist),
    tvdb: isValidEncBundle(file?.keys.tvdb),
    simkl: isValidEncBundle(file?.keys.simkl),
    fanart: isValidEncBundle(file?.keys.fanart),
    omdb: isValidEncBundle(file?.keys.omdb),
  }
}

/**
 * Stato chiavi onesto (presenza + decifrabilità): `present` = bundle salvato,
 * `decryptable` = decifrabile con la PROFILE_ENCRYPTION_KEY corrente.
 * Dopo una rotazione/rimozione dell'env i bundle restano `present:true` ma
 * `decryptable:false` — la UI deve mostrare "da riconfigurare" invece di un
 * verde bugiardo (i cataloghi degradano a key-missing, mai throw).
 */
export interface UserKeysHealth {
  present: Record<UserKeyKind, boolean>
  decryptable: Record<UserKeyKind, boolean>
  encryptionAvailable: boolean
}

export async function getUserKeysHealth(userId: string): Promise<UserKeysHealth> {
  assertValidUserId(userId)
  const file = await readKeysFile(userId)
  const present = {
    tmdb: isValidEncBundle(file?.keys.tmdb),
    mdblist: isValidEncBundle(file?.keys.mdblist),
    tvdb: isValidEncBundle(file?.keys.tvdb),
    simkl: isValidEncBundle(file?.keys.simkl),
    fanart: isValidEncBundle(file?.keys.fanart),
    omdb: isValidEncBundle(file?.keys.omdb),
  }
  const key = profileEncryptionKey()
  if (!key) {
    return { present, decryptable: { tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false }, encryptionAvailable: false }
  }
  const decryptable: Record<UserKeyKind, boolean> = { tmdb: false, mdblist: false, tvdb: false, simkl: false, fanart: false, omdb: false }
  for (const kind of USER_KEY_KINDS) {
    const bundle = file?.keys[kind]
    if (!isValidEncBundle(bundle)) continue
    try {
      decryptProfileSecret(bundle, key)
      decryptable[kind] = true
    } catch {
      decryptable[kind] = false
    }
  }
  return { present, decryptable, encryptionAvailable: true }
}

const MAX_KEY_LENGTH = 256

function normalizeKeyInput(kind: string, value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== "string") throw new InvalidUserKeyError(kind)
  const v = value.trim()
  if (!v) return null
  if (v.length > MAX_KEY_LENGTH || /[\s]/.test(v)) throw new InvalidUserKeyError(kind)
  return v
}

/**
 * Salva (merge) le chiavi del namespace. `null`/`""` = cancella la kind.
 * Forma oggetto per il soft-disable senza toccare il materiale:
 * `{ value?: string | null, disabled?: boolean }` (campo assente = invariato).
 * Richiede cifratura disponibile quando almeno una kind va scritta (fail-closed:
 * mai chiavi in chiaro a riposo). Le sole cancellazioni e i soli flag passano
 * anche senza env (niente da cifrare).
 */
export async function setUserKeys(userId: string, input: Partial<Record<UserKeyKind, unknown>>): Promise<void> {
  assertValidUserId(userId)
  const writes: Partial<Record<UserKeyKind, string>> = {}
  const deletes: UserKeyKind[] = []
  const flagSets: Partial<Record<UserKeyKind, boolean>> = {}
  const flagClears: UserKeyKind[] = []
  for (const kind of USER_KEY_KINDS) {
    if (!(kind in input)) continue
    const raw = input[kind]
    if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
      const obj = raw as Record<string, unknown>
      const hasValue = "value" in obj
      const hasDisabled = "disabled" in obj
      if (!hasValue && !hasDisabled) throw new InvalidUserKeyError(kind)
      if (hasDisabled) {
        if (typeof obj.disabled !== "boolean") throw new InvalidUserKeyError(kind)
        if (obj.disabled) flagSets[kind] = true
        else flagClears.push(kind)
      }
      if (hasValue) {
        const normalized = normalizeKeyInput(kind, obj.value)
        if (normalized === null) deletes.push(kind)
        else writes[kind] = normalized
      }
      continue
    }
    const normalized = normalizeKeyInput(kind, raw)
    if (normalized === null) deletes.push(kind)
    else writes[kind] = normalized
  }
  const current: KeysFile = (await readKeysFile(userId, true)) ?? { version: 1 as const, keys: {}, updatedAt: new Date().toISOString() }
  for (const kind of deletes) delete current.keys[kind]
  if (Object.keys(writes).length > 0) {
    const key = profileEncryptionKey()
    if (!key) throw new KeysEncryptionUnavailableError()
    for (const [kind, value] of Object.entries(writes) as [UserKeyKind, string][]) {
      current.keys[kind] = encryptProfileSecret(value, key)
    }
  }
  const disabled = current.disabled ?? {}
  for (const [kind] of Object.entries(flagSets) as [UserKeyKind, boolean][]) disabled[kind] = true
  for (const kind of flagClears) delete disabled[kind]
  if (Object.keys(disabled).length > 0) current.disabled = disabled
  else delete current.disabled
  current.updatedAt = new Date().toISOString()
  // Mai i valori nei log: solo le kind toccate (~ = flag soft-disable).
  log.info("User keys updated", { kinds: [...Object.keys(writes), ...deletes.map((k) => `-${k}`), ...Object.keys(flagSets).map((k) => `~${k}`), ...flagClears.map((k) => `~-${k}`)] })
  if (isKvMode()) {
    await getKv().set(keysKvKey(userId), current)
    return
  }
  await fsp.mkdir(userDir(userId), { recursive: true })
  await atomicWriteFile(keysFile(userId), JSON.stringify(current), { mode: 0o600 })
}
