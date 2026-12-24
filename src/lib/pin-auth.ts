import fs from "node:fs/promises"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { DATA_DIR } from "@/lib/data-dir"
import { createLogger } from "@/lib/logger"
import { envWithFallback } from "@/lib/env-compat"
import { getKv, getStorageMode } from "@/lib/kv"
import { atomicWriteFile } from "@/lib/atomic-write"
import { StorageReadError } from "@/lib/storage-read-error"
import { hashSecretWithSalt, hexEqual, PasswordHashBusyError, scryptHex } from "@/lib/password-hash"

const log = createLogger("pin-auth")

export function getSecurityFile(): string {
  const dir = envWithFallback("DATA_DIR") || DATA_DIR
  return path.join(dir, "security.json")
}

function getDataDir(): string {
  return envWithFallback("DATA_DIR") || DATA_DIR
}

const KV_KEY = "security"

// Lettura live (mai a module level): i test mutano le env + resetModules.
// Nome senza prefisso `use`: la regola react-hooks lo scambierebbe per un Hook.
function isKvMode(): boolean {
  return getStorageMode() === "kv"
}

export const PIN_COOKIE_NAME = "pictorium_pin_session"
const SESSION_DURATION_SECONDS = 30 * 24 * 60 * 60 // 30 giorni

// Regole del segreto d'istanza (PIN numerico oppure password libera). Unica
// fonte autorevole lato server: la route e setPin usano `validatePinSecret`.
// Il formato salvato è già generico (salt:scrypt su stringa arbitraria), quindi
// nessuna migrazione: i PIN numerici esistenti restano validi byte-identici.
export const MIN_NUMERIC_PIN_LENGTH = 6
export const MIN_PASSPHRASE_LENGTH = 8
export const MAX_PIN_SECRET_LENGTH = 128

export type PinSecretError = "empty" | "too_short" | "too_long"

// Gli spazi esterni non fanno parte del segreto (le tastiere mobili ne
// aggiungono): stesso trim su set e verifica, così il confine è uno solo.
function normalizeSecret(input: unknown): string {
  return typeof input === "string" ? input.trim() : ""
}

export function isNumericPinSecret(value: string): boolean {
  return /^[0-9]+$/.test(value)
}

/**
 * Solo cifre: minimo 6 (compatibilità PIN legacy). Qualsiasi altro carattere
 * (lettere, simboli, misto): minimo 8. Vuoto/solo spazi e oltre 128 caratteri
 * sono sempre rifiutati.
 */
export function validatePinSecret(
  input: unknown,
): { ok: true; value: string } | { ok: false; reason: PinSecretError } {
  const value = normalizeSecret(input)
  if (!value) return { ok: false, reason: "empty" }
  if (value.length > MAX_PIN_SECRET_LENGTH) return { ok: false, reason: "too_long" }
  const minLength = isNumericPinSecret(value) ? MIN_NUMERIC_PIN_LENGTH : MIN_PASSPHRASE_LENGTH
  if (value.length < minLength) return { ok: false, reason: "too_short" }
  return { ok: true, value }
}

export interface SecurityConfig {
  pinHash?: string // format: `${salt}:${hash}`
  sessionSecret?: string
  // Hash sha256 dell'ADMIN_TOKEN in vigore quando il PIN è stato impostato
  // via token (mai via PIN): se il token ruota o sparisce, il binding non
  // combacia più e il PIN si auto-disabilita (v1.23.0, anti-persistenza).
  // Assente = impostato via PIN o senza token configurato: sempre attivo.
  adminHash?: string
  updatedAt?: string
}

let cachedConfig: SecurityConfig | null = null
let cacheAt = 0
const CACHE_TTL_MS = process.env.NODE_ENV === "test" ? 0 : 1000

export function _resetPinCache(): void {
  cachedConfig = null
  cacheAt = 0
}

function assertSecurityConfig(value: unknown): SecurityConfig {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Invalid security config")
  return value as SecurityConfig
}

/**
 * Throws StorageReadError when the config cannot be read: "unreadable" must
 * never look like "no PIN set", or anyone could claim the instance during a
 * storage outage.
 */
export async function readSecurityConfig(): Promise<SecurityConfig> {
  const now = Date.now()
  if (cachedConfig && now - cacheAt < CACHE_TTL_MS) {
    return cachedConfig
  }

  if (isKvMode()) {
    try {
      const data = await getKv().get<SecurityConfig>(KV_KEY)
      cachedConfig = assertSecurityConfig(data ?? {})
      cacheAt = now
      return cachedConfig
    } catch (err) {
      log.error("Failed to read security config from KV", { err })
      throw new StorageReadError("security settings", err)
    }
  }

  try {
    const file = getSecurityFile()
    if (!existsSync(file)) {
      cachedConfig = {}
      cacheAt = now
      return cachedConfig
    }
    const raw = await fs.readFile(file, "utf-8")
    cachedConfig = assertSecurityConfig(JSON.parse(raw))
    cacheAt = now
    return cachedConfig
  } catch (err) {
    log.error("Failed to read security config from file", { err })
    throw new StorageReadError("security settings", err)
  }
}

export function readSecurityConfigSync(): SecurityConfig {
  const now = Date.now()
  if (cachedConfig && now - cacheAt < CACHE_TTL_MS) {
    return cachedConfig
  }
  if (!isKvMode()) {
    try {
      const file = getSecurityFile()
      if (!existsSync(file)) {
        cachedConfig = {}
        cacheAt = now
        return cachedConfig
      }
      const raw = readFileSync(file, "utf-8")
      cachedConfig = assertSecurityConfig(JSON.parse(raw))
      cacheAt = now
      return cachedConfig
    } catch {
      return {}
    }
  }
  return cachedConfig ?? {}
}

export function verifySessionFromRequestSync(request: Request): boolean {
  const cfg = readSecurityConfigSync()
  if (!cfg.pinHash || !cfg.sessionSecret) return false
  if (!adminBindingOk(cfg)) return false

  const token = extractSessionToken(request)
  if (!token) return false

  const parts = token.split(".")
  if (parts.length !== 2) return false

  const [payload, signature] = parts
  const expiresAt = Number(payload)
  if (Number.isNaN(expiresAt) || expiresAt < Date.now()) return false

  const expectedSignature = crypto.createHmac("sha256", cfg.sessionSecret).update(payload).digest("hex")
  if (expectedSignature.length !== signature.length) return false
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))
}

export async function writeSecurityConfig(config: SecurityConfig): Promise<void> {
  const updated: SecurityConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  }

  if (isKvMode()) {
    try {
      await getKv().set(KV_KEY, updated)
      cachedConfig = updated
      cacheAt = Date.now()
      return
    } catch (err) {
      log.error("Failed to write security config to KV", { err })
      throw err
    }
  }

  try {
    const dataDir = getDataDir()
    const file = getSecurityFile()
    await fs.mkdir(dataDir, { recursive: true })
    // Holds the session secret: owner-only, like the other credential files.
    await atomicWriteFile(file, JSON.stringify(updated, null, 2), { mode: 0o600 })
    cachedConfig = updated
    cacheAt = Date.now()
  } catch (err) {
    log.error("Failed to write security config to file", { err })
    throw err
  }
}

export async function hashPin(pin: string, salt?: string): Promise<{ hash: string; salt: string; pinHash: string }> {
  const r = await hashSecretWithSalt(pin, salt)
  return { hash: r.hash, salt: r.salt, pinHash: r.stored }
}

function currentAdminTokenHash(): string | null {
  const t = envWithFallback("ADMIN_TOKEN") || process.env.ADMIN_TOKEN
  if (!t) return null
  return crypto.createHash("sha256").update(t, "utf-8").digest("hex")
}

/**
 * Binding PIN↔admin token (v1.23.0): un PIN impostato via admin token muore
 * con la rotazione. Senza binding (via PIN o senza token all'epoca) resta
 * attivo; se il token sparisce del tutto con binding presente, fail-closed
 * (recuperabile: senza PIN configurato il primo set torna libero).
 */
function adminBindingOk(cfg: SecurityConfig): boolean {
  if (!cfg.adminHash) return true
  const current = currentAdminTokenHash()
  if (!current || current.length !== cfg.adminHash.length) return false
  return crypto.timingSafeEqual(Buffer.from(current), Buffer.from(cfg.adminHash))
}

export async function hasPinConfigured(): Promise<boolean> {
  const cfg = await readSecurityConfig()
  return !!cfg.pinHash && cfg.pinHash.includes(":") && adminBindingOk(cfg)
}

export async function verifyPin(pin: string): Promise<boolean> {
  const value = normalizeSecret(pin)
  if (!value) return false
  const cfg = await readSecurityConfig()
  if (!cfg.pinHash) return false
  if (!adminBindingOk(cfg)) return false

  const [salt, storedHash] = cfg.pinHash.split(":")
  if (!salt || !storedHash) return false

  // Blocco progressivo (anti forza bruta): durante il blocco nessuno scrypt.
  if ((await getPinLockState()).locked) return false
  let candidate: string
  try {
    candidate = await scryptHex(value, salt)
  } catch (e) {
    if (e instanceof PasswordHashBusyError) return false
    throw e
  }
  if (hexEqual(candidate, storedHash)) {
    await resetPinFailures()
    return true
  }
  await recordPinFailure()
  return false
}

// ── Blocco progressivo del PIN ────────────────────────────────────────
// Il bucket `auth-pin` da solo lasciava ~2 tentativi/s per sempre: un PIN di
// 6 cifre cadeva in pochi giorni (ore con IP falsificabili). Qui si contano i
// fallimenti CONSECUTIVI a livello d'istanza, persistiti (KV o file in
// DATA_DIR) così valgono anche tra repliche e restart: dopo
// PIN_FREE_ATTEMPTS errori ogni ulteriore errore raddoppia il blocco (1 min,
// 2, 4, … fino a 24 h). Un successo azzera. Il token admin resta sempre una
// via d'accesso indipendente (non passa da qui).

const PIN_FREE_ATTEMPTS = 5
const PIN_LOCK_BASE_MS = 60_000
const PIN_LOCK_MAX_MS = 24 * 60 * 60 * 1000
const PIN_FAILS_KV_KEY = "security:pin-fails"

interface PinFailState {
  fails: number
  lockedUntil: number
}

function pinFailsFile(): string {
  return path.join(getDataDir(), "pin-fails.json")
}

async function readPinFails(): Promise<PinFailState> {
  try {
    if (isKvMode()) {
      const raw = await getKv().get<PinFailState>(PIN_FAILS_KV_KEY)
      if (raw && typeof raw.fails === "number" && typeof raw.lockedUntil === "number") return raw
      return { fails: 0, lockedUntil: 0 }
    }
    const raw = JSON.parse(await fs.readFile(pinFailsFile(), "utf-8")) as PinFailState
    if (raw && typeof raw.fails === "number" && typeof raw.lockedUntil === "number") return raw
  } catch {
    // assente/illeggibile → nessun fallimento registrato
  }
  return { fails: 0, lockedUntil: 0 }
}

async function writePinFails(state: PinFailState): Promise<void> {
  try {
    if (isKvMode()) {
      if (state.fails === 0) await getKv().del(PIN_FAILS_KV_KEY)
      else await getKv().set(PIN_FAILS_KV_KEY, state, { ex: Math.ceil(PIN_LOCK_MAX_MS / 1000) * 2 })
      return
    }
    if (state.fails === 0) {
      await fs.rm(pinFailsFile(), { force: true })
      return
    }
    await fs.mkdir(getDataDir(), { recursive: true })
    await atomicWriteFile(pinFailsFile(), JSON.stringify(state), { mode: 0o600 })
  } catch (err) {
    log.error("Failed to persist PIN failure counter", { err })
  }
}

/** Stato del blocco: `retryAfterSec` > 0 solo se bloccato. */
export async function getPinLockState(now = Date.now()): Promise<{ locked: boolean; retryAfterSec: number }> {
  const st = await readPinFails()
  if (st.lockedUntil > now) return { locked: true, retryAfterSec: Math.ceil((st.lockedUntil - now) / 1000) }
  return { locked: false, retryAfterSec: 0 }
}

async function recordPinFailure(now = Date.now()): Promise<void> {
  const st = await readPinFails()
  const fails = st.fails + 1
  const over = fails - PIN_FREE_ATTEMPTS
  const lockedUntil = over > 0 ? now + Math.min(PIN_LOCK_BASE_MS * 2 ** (over - 1), PIN_LOCK_MAX_MS) : 0
  if (over > 0) log.warn("Instance PIN locked after repeated failures", { fails, lockSeconds: Math.round((lockedUntil - now) / 1000) })
  await writePinFails({ fails, lockedUntil })
}

async function resetPinFailures(): Promise<void> {
  const st = await readPinFails()
  if (st.fails !== 0 || st.lockedUntil !== 0) await writePinFails({ fails: 0, lockedUntil: 0 })
}

export async function setPin(newPin: string, opts?: { viaAdminToken?: boolean }): Promise<boolean> {
  const validated = validatePinSecret(newPin)
  if (!validated.ok) {
    return false
  }
  const cleanPin = validated.value
  const cfg = await readSecurityConfig()
  const { pinHash } = await hashPin(cleanPin)
  // Rotazione sempre: cambiare PIN invalida tutte le sessioni precedenti
  // (prima il secret veniva riusato e i vecchi token restavano validi 30gg).
  const sessionSecret = crypto.randomBytes(32).toString("hex")

  await writeSecurityConfig({
    ...cfg,
    pinHash,
    sessionSecret,
    // Binding rotazione: impostato via token → hash corrente; via PIN →
    // resta il binding precedente; senza token → nessun binding.
    adminHash: opts?.viaAdminToken ? (currentAdminTokenHash() ?? undefined) : cfg.adminHash,
  })
  await resetPinFailures()
  return true
}

export async function removePin(currentPin: string): Promise<boolean> {
  const isValid = await verifyPin(currentPin)
  if (!isValid) return false

  await writeSecurityConfig({
    pinHash: undefined,
    sessionSecret: undefined,
  })
  return true
}

export async function createSessionToken(): Promise<string | null> {
  const cfg = await readSecurityConfig()
  if (!cfg.pinHash || !cfg.sessionSecret) return null

  const expiresAt = Date.now() + SESSION_DURATION_SECONDS * 1000
  const payload = String(expiresAt)
  const signature = crypto.createHmac("sha256", cfg.sessionSecret).update(payload).digest("hex")
  return `${payload}.${signature}`
}

export function buildSessionCookie(token: string): string {
  const isProd = process.env.NODE_ENV === "production"
  const secure = isProd ? "; Secure" : ""
  // Senza Max-Age: scade automaticamente alla chiusura della sessione del browser
  return `${PIN_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax${secure}`
}

export function buildClearSessionCookie(): string {
  return `${PIN_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
}

export async function verifySessionToken(token: string | null | undefined): Promise<boolean> {
  if (!token || typeof token !== "string") return false
  const parts = token.split(".")
  if (parts.length !== 2) return false

  const [payload, signature] = parts
  const expiresAt = Number(payload)
  if (Number.isNaN(expiresAt) || expiresAt < Date.now()) return false

  const cfg = await readSecurityConfig()
  if (!cfg.sessionSecret) return false
  if (!adminBindingOk(cfg)) return false

  const expectedSignature = crypto.createHmac("sha256", cfg.sessionSecret).update(payload).digest("hex")
  if (expectedSignature.length !== signature.length) return false
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))
}

export function extractSessionToken(request: Request): string | null {
  // 1. Header esplicito
  const headerToken = request.headers.get("x-pin-token")
  if (headerToken) return headerToken

  // 2. Cookie
  const cookieHeader = request.headers.get("cookie")
  if (!cookieHeader) return null

  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${PIN_COOKIE_NAME}=([^;]+)`))
  if (!match) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    // Malformed escape: hand back the raw value, its signature will not verify.
    return match[1]
  }
}

export async function verifySessionFromRequest(request: Request): Promise<boolean> {
  const hasPin = await hasPinConfigured()
  if (!hasPin) {
    // Se nessun PIN è configurato, la sessione non è richiesta
    return true
  }
  const token = extractSessionToken(request)
  return verifySessionToken(token)
}
