"use client"

import {
  setStoredUserPassword,
  setStoredUserToken,
  USER_UNLOCK_EVENT,
} from "@/lib/user-token"

/**
 * Logica d'accesso agli spazi personali, condivisa tra ingresso a tutta
 * pagina, pagina di sblocco del link diretto e impostazioni
 * (`UserSpacesList` resta com'è nelle sue presentazioni: qui vivono solo le
 * chiamate, estratte una volta sola).
 *
 * Contratto invariato: nessuna modifica API. Le credenziali vivono solo in
 * memoria di sessione (+ secret sul dispositivo), mai in URL/log/toast.
 */

/** Esito delle chiamate d'accesso: la UI mappa ogni variante su un testo. */
export type SpaceAuthError = "auth" | "ratelimit" | "conn" | "save"

const UUID_IN_TEXT_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

export interface ExtractedSpace {
  uuid: string | null
  /** L'input era un URL verso un altro host: la UI avvisa, non naviga. */
  foreignHost: boolean
  /** Input incompleto: nessun UUID trovato. */
  incomplete: boolean
}

/**
 * Estrae lo UUID dell spazio da un codice nudo o da un indirizzo incollato
 * (`https://host/u/<uuid>/configure`, path relativi, query `?u=`/`?user=`).
 * L'host incollato non viene mai usato per navigare o fetchare: le chiamate
 * restano relative all'istanza corrente. Se punta ad altro host, la UI dice
 * di aprire quell'indirizzo lì invece di provare un login fuorviante qui.
 */
export function extractSpaceUuid(input: string): ExtractedSpace {
  const raw = input.trim()
  if (!raw) return { uuid: null, foreignHost: false, incomplete: true }
  let foreignHost = false
  let candidate = raw
  try {
    const url = new URL(raw)
    candidate = `${url.pathname} ${url.search}`
    foreignHost = url.host !== window.location.host
  } catch {
    // Non è un URL assoluto: codice nudo o path relativo, si cerca dentro.
    candidate = raw
  }
  const m = candidate.match(UUID_IN_TEXT_RE)
  if (!m) return { uuid: null, foreignHost, incomplete: true }
  return { uuid: m[0].toLowerCase(), foreignHost, incomplete: false }
}

function authErrorFromStatus(status: number): SpaceAuthError {
  if (status === 429) return "ratelimit"
  return "auth"
}

export interface CreatedSpace {
  uuid: string
  secret: string
}

/** Crea uno spazio e sblocca subito la sessione (come oggi nelle impostazioni). */
export async function createSpace(
  password: string,
): Promise<{ ok: true; created: CreatedSpace } | { ok: false; error: SpaceAuthError }> {
  const pw = password.trim()
  if (pw.length < 8) return { ok: false, error: "auth" }
  try {
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pw }),
    })
    if (!res.ok) {
      if (res.status === 429) return { ok: false, error: "ratelimit" }
      return { ok: false, error: "save" }
    }
    const data = (await res.json()) as { uuid: string; secret: string }
    setStoredUserPassword(data.uuid, pw)
    setStoredUserToken(data.uuid, data.secret)
    window.dispatchEvent(new CustomEvent(USER_UNLOCK_EVENT, { detail: { uuid: data.uuid } }))
    return { ok: true, created: data }
  } catch {
    return { ok: false, error: "conn" }
  }
}

/** Verifica la password e sblocca la sessione. Non naviga: decide la UI. */
export async function loginSpace(
  uuid: string,
  password: string,
): Promise<{ ok: true } | { ok: false; error: SpaceAuthError }> {
  const id = uuid.trim().toLowerCase()
  if (!id || !password) return { ok: false, error: "auth" }
  try {
    const res = await fetch(`/api/users/${encodeURIComponent(id)}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    })
    if (!res.ok) return { ok: false, error: authErrorFromStatus(res.status) }
    setStoredUserPassword(id, password)
    window.dispatchEvent(new CustomEvent(USER_UNLOCK_EVENT, { detail: { uuid: id } }))
    return { ok: true }
  } catch {
    return { ok: false, error: "conn" }
  }
}

/**
 * Verifica la chiave di recupero sul server prima di accettarla (mai
 * auto-creduta). Il 404 qui è errore di connessione: non deve rivelare se
 * lo spazio esiste.
 */
export async function verifyRecoveryKey(
  uuid: string,
  secret: string,
): Promise<{ ok: true } | { ok: false; error: SpaceAuthError }> {
  const id = uuid.trim().toLowerCase()
  const v = secret.trim()
  if (!id || !v) return { ok: false, error: "auth" }
  try {
    const res = await fetch(`/api/users/${encodeURIComponent(id)}/keys`, {
      headers: { "x-user-token": v },
    })
    if (res.status === 404) return { ok: false, error: "conn" }
    if (!res.ok) return { ok: false, error: authErrorFromStatus(res.status) }
    setStoredUserToken(id, v)
    window.dispatchEvent(new CustomEvent(USER_UNLOCK_EVENT, { detail: { uuid: id } }))
    return { ok: true }
  } catch {
    return { ok: false, error: "conn" }
  }
}

/**
 * Imposta una nuova password usando la chiave di recupero appena verificata
 * (l'API accetta già il secret come credenziale corrente). La sessione resta
 * sbloccata con la nuova password.
 */
export async function resetPasswordWithRecoveryKey(
  uuid: string,
  secret: string,
  newPassword: string,
): Promise<{ ok: true } | { ok: false; error: SpaceAuthError }> {
  const id = uuid.trim().toLowerCase()
  const next = newPassword.trim()
  if (!id || next.length < 8) return { ok: false, error: "auth" }
  try {
    const res = await fetch(`/api/users/${encodeURIComponent(id)}/password`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-user-token": secret.trim() },
      body: JSON.stringify({ password: next }),
    })
    if (!res.ok) return { ok: false, error: authErrorFromStatus(res.status) }
    setStoredUserPassword(id, next)
    window.dispatchEvent(new CustomEvent(USER_UNLOCK_EVENT, { detail: { uuid: id } }))
    return { ok: true }
  } catch {
    return { ok: false, error: "conn" }
  }
}

/** Download nel browser del file con indirizzo + chiave di recupero. */
export function downloadSpaceAccessFile(address: string, secret: string): void {
  const text = `${address}\n${secret}\n`
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement("a")
    a.href = url
    a.download = "pictorium-spazio.txt"
    document.body.appendChild(a)
    a.click()
    a.remove()
  } finally {
    URL.revokeObjectURL(url)
  }
}
