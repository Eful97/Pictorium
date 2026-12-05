import crypto from "node:crypto"
import fsp from "node:fs/promises"
import path from "node:path"
import { DATA_DIR } from "@/lib/data-dir"
import { envWithFallback } from "@/lib/env-compat"
import { getKv, getStorageMode } from "@/lib/kv"
import { atomicWriteFile } from "@/lib/atomic-write"
import { createLogger } from "@/lib/logger"

/**
 * Firma dei target del proxy addon (`/api/proxy/*?url=…&sig=…`).
 *
 * Senza firma il proxy inoltrava QUALSIASI URL pubblico per chiunque (relay
 * JSON aperto con l'IP dell'operatore). Ora l'URL d'installazione viene
 * generato da chi gestisce l'istanza (admin/PIN, o il proprietario dello
 * spazio) tramite `POST /api/proxy-sign`, che restituisce un HMAC della base
 * del target: Stremio ripete `url` e `sig` su ogni risorsa, il proxy verifica.
 *
 * Segreto: `PICTORIUM_PROXY_SIGNING_SECRET` se impostato (deploy stateless),
 * altrimenti 32 byte generati e persistiti in KV o in DATA_DIR. La verifica
 * non crea mai materiale (solo la firma lo fa).
 */

const log = createLogger("proxy-signature")
const KV_KEY = "security:proxy-signing-key"
const FILE_NAME = "proxy-signing.key"
const SIG_PREFIX = "proxy:v1:"

let cachedKey: Buffer | null = null
let cachedAt = 0
// Con più repliche su KV condiviso due istanze possono generare il segreto
// insieme: chi perde la corsa rilegge il valore salvato. Cache breve e una
// rilettura forzata su firma non valida, così nessuna replica resta per
// sempre su un segreto sovrascritto.
const KEY_CACHE_MS = 5 * 60_000
const FORCED_RELOAD_MIN_MS = 5_000

function isKvMode(): boolean {
  return getStorageMode() === "kv"
}

function keyFile(): string {
  return path.join(envWithFallback("DATA_DIR") || DATA_DIR, FILE_NAME)
}

function envKey(): Buffer | null {
  const raw = envWithFallback("PROXY_SIGNING_SECRET")?.trim()
  return raw ? Buffer.from(raw, "utf-8") : null
}

function parseHex(raw: unknown): Buffer | null {
  if (typeof raw !== "string" || !/^[0-9a-f]{64}$/i.test(raw.trim())) return null
  return Buffer.from(raw.trim(), "hex")
}

async function readKey(force = false): Promise<Buffer | null> {
  const env = envKey()
  if (env) return env
  if (cachedKey && !force && Date.now() - cachedAt < KEY_CACHE_MS) return cachedKey
  try {
    const key = isKvMode()
      ? parseHex(await getKv().get<unknown>(KV_KEY))
      : parseHex(await fsp.readFile(keyFile(), "utf-8"))
    if (key) {
      cachedKey = key
      cachedAt = Date.now()
    }
    return key ?? cachedKey
  } catch {
    return cachedKey
  }
}

async function ensureKey(): Promise<Buffer> {
  const existing = await readKey()
  if (existing) return existing
  const key = crypto.randomBytes(32)
  if (isKvMode()) {
    await getKv().set(KV_KEY, key.toString("hex"))
  } else {
    await fsp.mkdir(path.dirname(keyFile()), { recursive: true })
    await atomicWriteFile(keyFile(), key.toString("hex"), { mode: 0o600 })
  }
  log.info("Proxy signing key generated")
  // Rilegge: se un'altra replica ha scritto dopo di noi vince il suo valore.
  return (await readKey(true)) ?? key
}

/**
 * Base canonica del target, identica a quella usata dalla route proxy:
 * schema https di default, senza `/manifest.json` finale né slash finale.
 * null se non è un URL http(s) valido.
 */
export function canonicalProxyTarget(raw: string): string | null {
  let value = raw.trim()
  if (!value) return null
  if (!value.startsWith("http://") && !value.startsWith("https://")) value = `https://${value}`
  try {
    const u = new URL(value)
    if (u.protocol !== "http:" && u.protocol !== "https:") return null
  } catch {
    return null
  }
  return value.replace(/\/manifest\.json$/, "").replace(/\/$/, "")
}

function hmac(key: Buffer, base: string): string {
  return crypto.createHmac("sha256", key).update(`${SIG_PREFIX}${base}`).digest("base64url")
}

/** Firma un target (crea il segreto se manca). null se l'URL non è valido. */
export async function signProxyTarget(raw: string): Promise<string | null> {
  const base = canonicalProxyTarget(raw)
  if (!base) return null
  return hmac(await ensureKey(), base)
}

/** Verifica `sig` per il target. Mai throw; false senza segreto. */
export async function verifyProxyTarget(raw: string, sig: string | null | undefined): Promise<boolean> {
  if (!sig || typeof sig !== "string" || sig.length > 128) return false
  const base = canonicalProxyTarget(raw)
  if (!base) return false
  const key = await readKey()
  if (!key) return false
  if (sigMatches(key, base, sig)) return true
  // Firma non valida: forse il segreto è stato rigenerato da un'altra replica.
  if (envKey() || Date.now() - cachedAt < FORCED_RELOAD_MIN_MS) return false
  const fresh = await readKey(true)
  return !!fresh && !fresh.equals(key) && sigMatches(fresh, base, sig)
}

function sigMatches(key: Buffer, base: string, sig: string): boolean {
  const expected = hmac(key, base)
  if (expected.length !== sig.length) return false
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))
}
