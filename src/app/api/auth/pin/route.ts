import { NextRequest } from "next/server"
import {
  hasPinConfigured,
  verifyPin,
  setPin,
  getPinLockState,
  createSessionToken,
  buildSessionCookie,
  buildClearSessionCookie,
  verifySessionFromRequest,
  validatePinSecret,
  readSecurityConfig,
  writeSecurityConfig,
  MAX_PIN_SECRET_LENGTH,
} from "@/lib/pin-auth"
import { isSameOrigin, originMismatchResponse, checkAdminToken, hasAdminTokenConfigured, hasValidAdminTokenHeader } from "@/lib/auth"
import { isMultiUserEnabled } from "@/lib/user-auth"
import { StorageReadError, storageUnavailableResponse } from "@/lib/storage-read-error"
import { createLogger } from "@/lib/logger"
import { clientNetworkKey, rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { readJsonBody, BodyTooLargeError, DEFAULT_MAX_BODY_BYTES } from "@/lib/read-body"

const log = createLogger("auth-pin")

/** PIN bloccato dopo troppi errori consecutivi (vedi getPinLockState): 429 con Retry-After. */
function pinLockedResponse(retryAfterSec: number): Response {
  return new Response(
    JSON.stringify({ error: "Troppi tentativi errati: riprova più tardi", code: "pin_locked", retryAfter: retryAfterSec }),
    { status: 429, headers: { "Content-Type": "application/json", "Retry-After": String(retryAfterSec) } },
  )
}

async function handleGet(req: NextRequest) {
  const hasPin = await hasPinConfigured()
  const authenticated = hasPin ? await verifySessionFromRequest(req) : true
  // Flag pubblico (solo booleano, come hasInstanceKeys in /api/defaults): dice
  // al client se mostrare lo sblocco "Token admin" in Impostazioni. Il valore
  // resta dietro requireAdminToken/checkAdminToken — un booleano non espone
  // alcun segreto (e lo stato 401/aperto delle route lo rivela già da sé).
  return Response.json({ hasPin, authenticated, hasAdminToken: hasAdminTokenConfigured() })
}

async function handlePost(req: NextRequest) {
  const rl = await rateLimit(rateLimitKey(req), "auth-pin")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  if (!isSameOrigin(req)) return originMismatchResponse()

  let body: { pin?: string }
  try {
    body = (await readJsonBody(req, DEFAULT_MAX_BODY_BYTES)) as { pin?: string }
  } catch (e) {
    if (e instanceof BodyTooLargeError) return Response.json({ error: "Request body too large" }, { status: 413 })
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const pin = typeof body?.pin === "string" ? body.pin.trim() : ""
  if (!pin) {
    return Response.json({ error: "PIN mancante", code: "pin_missing" }, { status: 400 })
  }

  const hasPin = await hasPinConfigured()
  if (!hasPin) {
    return Response.json({ error: "Nessun PIN configurato", code: "pin_not_configured" }, { status: 400 })
  }

  const lock = await getPinLockState(clientNetworkKey(req))
  if (lock.locked) return pinLockedResponse(lock.retryAfterSec)

  const isValid = await verifyPin(pin, clientNetworkKey(req))
  if (!isValid) {
    // Messaggio unico per credenziale errata: nessun oracolo su PIN vs password.
    return Response.json({ error: "PIN non corretto", code: "pin_wrong" }, { status: 401 })
  }

  const token = await createSessionToken()
  if (!token) {
    return Response.json({ error: "Errore generazione sessione", code: "pin_session_error" }, { status: 500 })
  }

  const cookie = buildSessionCookie(token)
  // Il token viaggia solo nel cookie HttpOnly: non lo echoiamo nel JSON
  // (un XSS che legge il body non deve poter riusare la sessione altrove).
  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": cookie,
    },
  })
}

async function handlePut(req: NextRequest) {
  const rl = await rateLimit(rateLimitKey(req), "auth-pin")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  if (!isSameOrigin(req)) return originMismatchResponse()

  let body: { currentPin?: string; newPin?: string }
  try {
    body = (await readJsonBody(req, DEFAULT_MAX_BODY_BYTES)) as { currentPin?: string; newPin?: string }
  } catch (e) {
    if (e instanceof BodyTooLargeError) return Response.json({ error: "Request body too large" }, { status: 413 })
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  // PIN numerico (6+ cifre) oppure password libera (8+ caratteri), max 128.
  // Unica fonte della regola: validatePinSecret (stessa usata da setPin).
  const validated = validatePinSecret(body?.newPin)
  if (!validated.ok) {
    if (validated.reason === "too_long") {
      return Response.json(
        { error: `PIN o password troppo lunghi (max ${MAX_PIN_SECRET_LENGTH} caratteri)`, code: "pin_too_long" },
        { status: 400 },
      )
    }
    return Response.json(
      { error: "Il PIN o la password sono troppo corti (min. 6 cifre o 8 caratteri)", code: "pin_too_short" },
      { status: 400 },
    )
  }
  const newPin = validated.value

  const hasPin = await hasPinConfigured()
  const currentPin = typeof body?.currentPin === "string" ? body.currentPin.trim() : ""
  if (currentPin) {
    const lock = await getPinLockState(clientNetworkKey(req))
    if (lock.locked) return pinLockedResponse(lock.retryAfterSec)
  }
  const isCurrentValid = currentPin ? await verifyPin(currentPin, clientNetworkKey(req)) : false
  const isAdmin = await checkAdminToken(req)
  if (hasPin) {
    if (!isCurrentValid && !isAdmin) {
      return Response.json({ error: "PIN attuale non corretto", code: "pin_current_wrong" }, { status: 401 })
    }
  } else if (!isAdmin) {
    // Primo set (nessun PIN ancora attivo): questa richiesta CREA l'unica
    // credenziale d'istanza, quindi è un claim dell'istanza (= admin + chiavi
    // d'istanza), non un semplice salvataggio. Regole, in ordine:
    //  1. ADMIN_TOKEN configurato → serve il token (comportamento invariato).
    //  2. MULTI_USER=1 senza token → nessun claim libero: fail-closed, l'accesso
    //     admin passa dal token (la UI nasconde già la card PIN e il setup
    //     wizard salta lo step PIN in multi-utente). Un'istanza condivisa non
    //     deve poter essere conquistata dal primo visitatore.
    //  3. Istanza single-user senza token → il primo set resta libero per
    //     l'onboarding (contratto storico, README), ma con warning esplicito:
    //     finché il PIN non esiste chiunque raggiunga l'istanza può reclamarla.
    //     Chiude la finestra: impostare PICTORIUM_ADMIN_TOKEN.
    if (hasAdminTokenConfigured()) {
      return Response.json({ error: "Unauthorized. Set x-admin-token or Authorization: Bearer header." }, { status: 401 })
    }
    if (isMultiUserEnabled()) {
      log.warn(
        "First PIN set blocked: PICTORIUM_MULTI_USER=1 without PICTORIUM_ADMIN_TOKEN — the instance PIN cannot be claimed anonymously. Set PICTORIUM_ADMIN_TOKEN and retry with x-admin-token.",
      )
      return Response.json(
        {
          error: "Unauthorized. Set x-admin-token or Authorization: Bearer header.",
          code: "pin_claim_requires_admin_token",
        },
        { status: 401 },
      )
    }
    log.warn(
      "First PIN set is open to anyone who can reach this single-user instance (no ADMIN_TOKEN configured and no PIN yet). Set PICTORIUM_ADMIN_TOKEN to close the first-claim window.",
    )
  }

  // Binding rotazione (v1.23.0): impostato via token (non via PIN) → il PIN
  // muore con la rotazione dell'env. Via PIN o senza token: nessun binding.
  // Il binding al token vale solo per un set fatto col TOKEN admin: una
  // sessione PIN (che soddisfa checkAdminToken) non è il token e non deve
  // legare il nuovo PIN alla sua rotazione.
  const success = await setPin(newPin, { viaAdminToken: hasValidAdminTokenHeader(req) && !isCurrentValid })
  if (!success) {
    return Response.json({ error: "Impossibile salvare il PIN", code: "pin_save_error" }, { status: 500 })
  }

  const token = await createSessionToken()
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  if (token) {
    headers["Set-Cookie"] = buildSessionCookie(token)
  }

  // Come sopra: sessione solo via cookie HttpOnly, niente token nel JSON.
  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers,
  })
}

async function handleDelete(req: NextRequest) {
  const rl = await rateLimit(rateLimitKey(req), "auth-pin")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  if (!isSameOrigin(req)) return originMismatchResponse()

  let body: { currentPin?: string }
  try {
    body = (await readJsonBody(req, DEFAULT_MAX_BODY_BYTES)) as { currentPin?: string }
  } catch (e) {
    if (e instanceof BodyTooLargeError) return Response.json({ error: "Request body too large" }, { status: 413 })
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const currentPin = typeof body?.currentPin === "string" ? body.currentPin.trim() : ""
  if (currentPin) {
    const lock = await getPinLockState(clientNetworkKey(req))
    if (lock.locked) return pinLockedResponse(lock.retryAfterSec)
  }
  const isCurrentValid = currentPin ? await verifyPin(currentPin, clientNetworkKey(req)) : false
  const isAdmin = await checkAdminToken(req)

  if (!isCurrentValid && !isAdmin) {
    return Response.json({ error: "PIN attuale non corretto", code: "pin_current_wrong" }, { status: 401 })
  }

  // PIN corretto o admin: rimozione diretta. Prima, con token admin e un
  // `currentPin` sbagliato, la route passava da removePin (che rifiutava in
  // silenzio) e rispondeva comunque success senza togliere il PIN.
  const cfg = await readSecurityConfig()
  await writeSecurityConfig({ ...cfg, pinHash: undefined, sessionSecret: undefined, adminHash: undefined })

  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": buildClearSessionCookie(),
    },
  })
}

/** Unreadable security config: 503, never "no PIN set" (see readSecurityConfig). */
function guarded(handler: (req: NextRequest) => Promise<Response>) {
  return async (req: NextRequest): Promise<Response> => {
    try {
      return await handler(req)
    } catch (e) {
      if (e instanceof StorageReadError) return storageUnavailableResponse()
      throw e
    }
  }
}

export const GET = guarded(handleGet)
export const POST = guarded(handlePost)
export const PUT = guarded(handlePut)
export const DELETE = guarded(handleDelete)
