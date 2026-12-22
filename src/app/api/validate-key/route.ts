import { NextRequest } from "next/server"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { isSameOrigin, originMismatchResponse } from "@/lib/auth"
import { createLogger } from "@/lib/logger"
import { readJsonBody, BodyTooLargeError } from "@/lib/read-body"

const log = createLogger("validate-key")

// Risposta indistinguibile tra chiave invalida e upstream irraggiungibile
// (C6): il 502 separato faceva da oracolo sullo stato della rete server.
function invalidOrUnreachable(provider: string): Response {
  return Response.json({ valid: false, message: `Chiave ${provider} non valida o servizio non raggiungibile` })
}

export async function POST(req: NextRequest): Promise<Response> {
  const rl = await rateLimit(rateLimitKey(req), "validate-key")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  // Solo same-origin (la UI): niente probing cross-site. Senza Origin
  // (curl/tooling) passa come altrove.
  if (!isSameOrigin(req)) return originMismatchResponse()

  let body: { provider?: string; key?: string }
  try {
    // Body cappato (anti-OOM v1.23.0): req.json() bufferizzava payload
    // arbitrari prima del controllo lunghezza chiave qui sotto.
    body = (await readJsonBody(req, 4096)) as { provider?: string; key?: string }
  } catch (e) {
    if (e instanceof BodyTooLargeError) return Response.json({ valid: false, message: "Request body too large" }, { status: 413 })
    return Response.json({ valid: false, message: "Invalid JSON body" }, { status: 400 })
  }

  const { provider, key } = body
  const cleanKey = (key || "").trim()

  if (!cleanKey) {
    return Response.json({ valid: false, message: "Missing key" }, { status: 400 })
  }
  if (cleanKey.length > 512) {
    return Response.json({ valid: false, message: "Missing key" }, { status: 400 })
  }

  if (provider === "tmdb") {
    try {
      const res = await fetch(`https://api.themoviedb.org/3/authentication?api_key=${encodeURIComponent(cleanKey)}`, {
        signal: AbortSignal.timeout(6000),
      })
      if (res.ok) {
        const data = await res.json()
        if (data.success === true) {
          return Response.json({ valid: true })
        }
      }
      return Response.json({ valid: false, message: "Chiave TMDB non valida" })
    } catch (e) {
      log.warn("TMDB key validation failed", { error: e instanceof Error ? e.message : String(e) })
      return invalidOrUnreachable("TMDB")
    }
  }

  if (provider === "mdblist") {
    // Intentionally live and exempt from daily-quota parking
    // (lib/mdblist-quota.ts): key validation is an explicit user action, not
    // a background spend path, so it always probes upstream. New media API
    // (task B): typed IMDb endpoint; success carries no `error`, unknown
    // titles and bad keys answer 404/401 (both invalid here).
    try {
      const res = await fetch(`https://api.mdblist.com/imdb/movie/tt0111161/?apikey=${encodeURIComponent(cleanKey)}`, {
        signal: AbortSignal.timeout(6000),
      })
      if (res.ok) {
        const data = await res.json()
        if (data && data.response !== false && !data.error) {
          return Response.json({ valid: true })
        }
      }
      return Response.json({ valid: false, message: "Chiave MDBList non valida" })
    } catch (e) {
      log.warn("MDBList key validation failed", { error: e instanceof Error ? e.message : String(e) })
      return invalidOrUnreachable("MDBList")
    }
  }

  if (provider === "tvdb") {
    try {
      const res = await fetch("https://api4.thetvdb.com/v4/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apikey: cleanKey }),
        signal: AbortSignal.timeout(6000),
      })
      if (res.ok) {
        const data = await res.json()
        if (data?.data?.token) {
          return Response.json({ valid: true })
        }
      }
      return Response.json({ valid: false, message: "Chiave TVDB non valida" })
    } catch (e) {
      log.warn("TVDB key validation failed", { error: e instanceof Error ? e.message : String(e) })
      return invalidOrUnreachable("TVDB")
    }
  }

  if (provider === "simkl") {
    // Stesso code path di produzione (lib/simkl.ts): /redirect con redirect
    // manuale — 301/302 + Location = Client ID funzionante.
    try {
      const res = await fetch("https://api.simkl.com/redirect?imdb=tt0111161", {
        method: "GET",
        redirect: "manual",
        headers: { "simkl-api-key": cleanKey },
        signal: AbortSignal.timeout(6000),
      })
      const location = res.headers.get("location")
      if ((res.status === 301 || res.status === 302) && location) {
        return Response.json({ valid: true })
      }
      return Response.json({ valid: false, message: "Chiave Simkl non valida" })
    } catch (e) {
      log.warn("Simkl key validation failed", { error: e instanceof Error ? e.message : String(e) })
      return invalidOrUnreachable("Simkl")
    }
  }

  if (provider === "fanart") {
    // Chiave progetto: basta un titolo noto (Fight Club, tt0137523 → TMDB 550).
    // 200 = chiave accettata; 401/403 = rifiutata; il resto è indistinguibile
    // (C6: mai oracolo sullo stato della rete).
    try {
      const res = await fetch(`https://webservice.fanart.tv/v3/movies/550?api_key=${encodeURIComponent(cleanKey)}`, {
        signal: AbortSignal.timeout(6000),
      })
      if (res.ok) {
        return Response.json({ valid: true })
      }
      if (res.status === 401 || res.status === 403) {
        return Response.json({ valid: false, message: "Chiave Fanart.tv non valida" })
      }
      return invalidOrUnreachable("Fanart.tv")
    } catch (e) {
      log.warn("Fanart.tv key validation failed", { error: e instanceof Error ? e.message : String(e) })
      return invalidOrUnreachable("Fanart.tv")
    }
  }

  if (provider === "omdb") {
    // 401 copre sia la chiave errata (o non ancora confermata via email) sia
    // la quota giornaliera esaurita: in quel caso la chiave è valida.
    try {
      const res = await fetch(`https://www.omdbapi.com/?i=tt0111161&apikey=${encodeURIComponent(cleanKey)}`, {
        signal: AbortSignal.timeout(6000),
      })
      const data = await res.json().catch(() => null)
      if ((res.ok && data?.Response === "True") || (res.status === 401 && /limit reached/i.test(String(data?.Error)))) {
        return Response.json({ valid: true })
      }
      return invalidOrUnreachable("OMDb")
    } catch (e) {
      log.warn("OMDb key validation failed", { error: e instanceof Error ? e.message : String(e) })
      return invalidOrUnreachable("OMDb")
    }
  }

  return Response.json({ valid: false, message: "Unknown provider" }, { status: 400 })
}
