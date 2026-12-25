import { NextRequest } from "next/server"
import { getOriginFromRequest } from "@/lib/poster-public-url"
import { rewriteMetasPosters, rewriteSingleMetaPoster, proxyDefaultsSignature, type StremioItemMeta } from "@/lib/addon-proxy"
import { getServerDefaultsForUser } from "@/lib/server-defaults"
import { touchUserActivity } from "@/lib/user-activity"
import { getScopedUserId } from "@/lib/user-auth"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { createLogger } from "@/lib/logger"
import { envWithFallback } from "@/lib/env-compat"
import { isPublicPosterInstance } from "@/lib/poster-params-hardening"
import { explicitProxyDomains, hostInDomains } from "@/lib/proxy-allowlist"
import { verifyProxyTarget } from "@/lib/proxy-target-signature"
import {
  BodyTooLargeError,
  hopSignal,
  readJsonCapped,
  redactUrlForLog,
  resolveAndCheckBlocked,
  safeFetchRemote,
  SafeFetchDeniedError,
} from "@/lib/safe-remote-fetch"

// Re-export per i consumer esistenti (test): l'implementazione vive in lib.
export { isIpv4Literal, isPrivateHost } from "@/lib/safe-remote-fetch"

const log = createLogger("addon-proxy")

// Cap del body proxyato. Su un'istanza condivisa (presets/public) il tetto è
// stretto: un addon remoto non deve poter trascinare payload enormi nella
// funzione. Su un'istanza privata (operatore fidato) resta il cap storico 5MB,
// che copre cataloghi grandi.
const MAX_RESPONSE_BYTES_PRIVATE = 5 * 1024 * 1024
const MAX_RESPONSE_BYTES_PUBLIC = 1 * 1024 * 1024

function maxResponseBytes(): number {
  return isPublicPosterInstance() ? MAX_RESPONSE_BYTES_PUBLIC : MAX_RESPONSE_BYTES_PRIVATE
}

// Deadline complessiva dell'intera operazione di proxy (fix H9): ogni hop ha
// il proprio timeout (10-12s), ma fino a 5 redirect × timeout + lettura body
// potevano superare il maxDuration della piattaforma, terminando la funzione a
// metà risposta. Un unico tetto globale avvolge safeFetch + readJsonCapped.
const PROXY_DEADLINE_MS = (() => {
  const raw = envWithFallback("PROXY_DEADLINE_MS")
  const n = raw ? parseInt(raw, 10) : 20000
  return Number.isFinite(n) && n >= 5000 && n <= 120000 ? n : 20000
})()

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    // Sempre JSON: i body proxati passano da readJsonCapped (JSON.parse) —
    // fare echo del Content-Type upstream (fix H9) permetterebbe a un addon
    // malevolo di servire text/html sulla nostra origin (XSS riflesso con
    // accesso al localStorage). nosniff chiude anche lo sniffing MIME.
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    // Le API sono fuori dal matcher CSP del middleware: la policy va messa
    // qui, per-risposta (i client JSON la ignorano, un HTML inatteso resta
    // inerte anche se qualcosa servisse mai text/html).
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Cache-Control": "no-cache, max-age=0, must-revalidate",
  }
}

let lastOpenRelayWarn = 0

/**
 * Allowlist dei domini proxy (`PICTORIUM_PROXY_ALLOW_DOMAINS`, legacy
 * `POSTERIUM_PROXY_ALLOW_DOMAINS`), con default DIVERSO per tipo di istanza:
 *
 * - lista esplicita → solo quei domini (+ sottodomini), sempre;
 * - lista assente su istanza PRIVATA (self-hosted, operatore fidato) → open
 *   legacy: la modale Proxy incolla qualunque addon e non c'è esposizione ad
 *   anonimi;
 * - lista assente su istanza CONDIVISA/pubblica (`MULTI_USER=1` o
 *   `HOSTED_BY=elfhosted`) → DEFAULT-DENY: un relay aperto a qualunque host
 *   pubblico sarebbe un open proxy/SSRF-by-proxy per chiunque. L'operatore
 *   può riaprire esplicitamente con `PICTORIUM_PROXY_ALLOW_ANY=1` (opt-in
 *   consapevole, commentato in `.env.example`).
 */
export function isAllowedByAllowlist(url: URL): boolean {
  const domains = explicitProxyDomains()
  if (domains.length > 0) return hostInDomains(url, domains)
  if (!isPublicPosterInstance()) return true
  if (envWithFallback("PROXY_ALLOW_ANY") === "1") return true
  // Denial throttled: una richiesta anonima su istanza pubblica non deve
  // riempire i log, ma l'operatore deve vedere che manca l'allowlist.
  const now = Date.now()
  if (now - lastOpenRelayWarn > 60_000) {
    lastOpenRelayWarn = now
    log.warn(
      "Proxy denied: PROXY_ALLOW_DOMAINS is unset on a shared instance (set it, or PROXY_ALLOW_ANY=1 to opt back into an open relay)",
      { target: redactUrlForLog(url.href) },
    )
  }
  return false
}

/**
 * Target non firmato ammesso? Solo se l'operatore l'ha previsto: host nella
 * lista esplicita `PROXY_ALLOW_DOMAINS`, oppure `PROXY_ALLOW_UNSIGNED=1`
 * (link proxy creati prima della firma). Altrimenti serve `sig` (vedi
 * proxy-target-signature): senza, l'istanza era un relay JSON aperto verso
 * qualunque host pubblico.
 */
function unsignedTargetAllowed(url: URL): boolean {
  if (envWithFallback("PROXY_ALLOW_UNSIGNED") === "1") return true
  return hostInDomains(url, explicitProxyDomains())
}

/**
 * True se il segmento, una volta nell'URL, non può risalire di cartella. Una
 * `/` da sola è legittima (es. un genere con lo slash) e viene ricodificata.
 */
function isSafeProxySegment(segment: string): boolean {
  let decoded = segment
  try {
    decoded = decodeURIComponent(segment)
  } catch {
    // Escape non valido: vale il testo com'è.
  }
  return [segment, decoded].every((s) => !s.split(/[/\\]/).some((part) => part === "." || part === ".."))
}

/** Ripristina i caratteri che cambierebbero la struttura dell'URL (percorso, query, frammento). */
function encodeProxySegment(segment: string): string {
  return segment.replace(/[/\\?#]/g, (c) => encodeURIComponent(c))
}

/** Converte un rifiuto di policy del fetch sicuro negli stessi status/body della route. */
function safeFetchDeniedResponse(e: SafeFetchDeniedError): Response {
  if (e.reason === "allowlist") {
    return Response.json({ error: "Target domain not allowed" }, { status: 403, headers: corsHeaders() })
  }
  if (e.reason === "private-target") {
    return Response.json({ error: "Invalid target URL" }, { status: 403, headers: corsHeaders() })
  }
  const body = e.reason === "redirect-target" ? "Redirect to blocked target" : "Too many redirects"
  return new Response(JSON.stringify({ error: body }), {
    status: 400,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  })
}

/** Esegue il fetch sicuro mappando i rifiuti di policy sulle risposte della route. */
async function proxySafeFetch(url: string, signal: AbortSignal): Promise<Response> {
  try {
    return await safeFetchRemote(url, { signal, isAllowedUrl: (u) => isAllowedByAllowlist(u) })
  } catch (e) {
    if (e instanceof SafeFetchDeniedError) return safeFetchDeniedResponse(e)
    throw e
  }
}

/**
 * Firma di cache-busting per i poster riscritti: gli URL proxy omettono tutti
 * i parametri visivi (li risolve la poster route da mapping > defaults),
 * quindi senza firma un cambio default lascerebbe URL identici e cache
 * stantie (Stremio/CDN). Copertura totale dei defaults via
 * `proxyDefaultsSignature` (stili + toggle + tuning): i param espliciti sono
 * esclusi di proposito — `bs=` dai defaults vincerebbe sul mapping
 * per-titolo (query > mapping) e clobbererebbe il lavoro salvato.
 * Fallback sicuro a null: niente `dv`, URL come prima.
 */
async function resolveProxyDv(userUuid: string | null): Promise<string | null> {
  try {
    const sd = await getServerDefaultsForUser(userUuid)
    return proxyDefaultsSignature(sd)
  } catch {
    return null
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  // Bucket più stretto del generico: il proxy rilancia traffico verso host
  // terzi, quindi non deve avere il burst largo delle route che servono solo
  // lo spazio locale (stesso bucket "catalog": 60 burst, 5/s).
  const rl = await rateLimit(rateLimitKey(req), "catalog")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)

  const { path } = await params
  const origin = getOriginFromRequest(req)
  const searchParams = req.nextUrl.searchParams
  const rawTargetUrl = searchParams.get("target") || searchParams.get("url")
  const userUuid = searchParams.get("u") || searchParams.get("user") || null
  // Activity for the inactive/unused cleanup (only real spaces are persisted).
  const scopedProxyUser = getScopedUserId(userUuid)
  if (scopedProxyUser) touchUserActivity(scopedProxyUser)

  if (!rawTargetUrl) {
    return Response.json({ error: "Missing target URL parameter (?url= or ?target=)" }, { status: 400, headers: corsHeaders() })
  }

  let targetUrl = rawTargetUrl.trim()
  if (!targetUrl.startsWith("http://") && !targetUrl.startsWith("https://")) {
    targetUrl = `https://${targetUrl}`
  }

  const sig = searchParams.get("sig")
  let parsedTarget: URL
  try {
    parsedTarget = new URL(targetUrl)
  } catch {
    return Response.json({ error: "Invalid target URL" }, { status: 400, headers: corsHeaders() })
  }
  if (!(await verifyProxyTarget(targetUrl, sig)) && !unsignedTargetAllowed(parsedTarget)) {
    return Response.json(
      { error: "Unsigned proxy target: create the proxy link again from Pictorium" },
      { status: 403, headers: corsHeaders() },
    )
  }

  // After the signature check: an unsigned request must not trigger DNS lookups.
  if (await resolveAndCheckBlocked(targetUrl)) {
    log.warn("Blocked SSRF attempt", { target: redactUrlForLog(targetUrl) })
    return Response.json({ error: "Invalid target URL" }, { status: 400, headers: corsHeaders() })
  }

  const firstPath = path[0] || ""

  // 1. Manifest Proxy
  if (firstPath === "manifest") {
    const { signal, deadline } = hopSignal(10000, PROXY_DEADLINE_MS)
    try {
      const manifestRes = await proxySafeFetch(targetUrl, signal)
      if (!manifestRes.ok) {
        return Response.json({ error: `Failed to fetch target manifest: ${manifestRes.statusText}` }, { status: manifestRes.status, headers: corsHeaders() })
      }
      const origManifest = (await readJsonCapped(manifestRes, maxResponseBytes())) as Record<string, unknown>
      const baseUrl = targetUrl.replace(/\/manifest\.json$/, "").replace(/\/$/, "")

      const userSuffix = userUuid ? `.${userUuid.slice(0, 8)}` : ""
      const proxiedManifest = {
        ...origManifest,
        id: `org.pictorium.proxy.${Buffer.from(baseUrl).toString("base64url").slice(0, 12)}${userSuffix}`,
        name: `${origManifest.name || "Addon"} (Pictorium)`,
        description: `${origManifest.description || ""} — Poster personalizzati via Pictorium`.trim(),
        logo: origManifest.logo || `${origin}/App.png`,
      }

      // Content-Type sempre JSON (corsHeaders): il body è comunque JSON
      // serializzato — l'echo dell'upstream aprirebbe a text/html malevolo.
      return Response.json(proxiedManifest, { headers: corsHeaders() })
    } catch (e) {
      log.error("Manifest proxy error", { error: e instanceof Error ? e.message : String(e) })
      if (deadline.aborted) {
        return Response.json({ error: "Proxy deadline exceeded" }, { status: 504, headers: corsHeaders() })
      }
      if (e instanceof BodyTooLargeError) {
        return Response.json({ error: "Target manifest too large" }, { status: 413, headers: corsHeaders() })
      }
      return Response.json({ error: "Error fetching manifest" }, { status: 500, headers: corsHeaders() })
    }
  }

  // 2. Resource Proxy (catalog, meta, etc.)
  // Il proxy è pensato per addon Stremio: accetta solo i path standard degli
  // addon, non qualunque percorso del target. Questo evita che l'istanza sia
  // usata come proxy HTTP generico / open relay per URL arbitrari.
  const RESOURCE_PREFIXES = new Set(["catalog", "meta", "stream", "subtitles", "search"])
  if (!RESOURCE_PREFIXES.has(firstPath)) {
    log.warn("Blocked non-addon proxy path", { path: firstPath })
    return Response.json({ error: "Invalid proxy resource path" }, { status: 400, headers: corsHeaders() })
  }
  // Next decodifica i segmenti (`%2f`, `%2e`): senza questo controllo uno solo
  // poteva risalire oltre il percorso firmato (`..%2f..%2faltro.json`).
  if (path.some((segment) => !isSafeProxySegment(segment))) {
    return Response.json({ error: "Invalid proxy resource path" }, { status: 400, headers: corsHeaders() })
  }
  let deadline: AbortSignal | null = null
  try {
    const subPath = path.map(encodeProxySegment).join("/")
    const targetBase = targetUrl.replace(/\/manifest\.json$/, "").replace(/\/$/, "")
    // Inoltra i query param originali della richiesta (genre/skip/type/id/...):
    // senza, i cataloghi/meta proxati perdono filtro e paginazione (finding 3).
    // Esclusi i parametri di controllo del proxy stesso e le chiavi API
    // (fix M6): la chiave TMDB/MDBList dell'utente non deve finire sul server
    // dell'addon proxyato.
    const STRIPPED_PARAMS = new Set(["target", "url", "u", "user", "sig", "api_key", "apikey", "x-api-key", "mdblist_key", "simkl_key", "tvdb_key", "fanart_key", "omdb_key"])
    const targetQuery = new URLSearchParams()
    for (const [k, v] of searchParams) {
      if (STRIPPED_PARAMS.has(k.toLowerCase())) continue
      targetQuery.append(k, v)
    }
    const qs = targetQuery.toString()
    const fullTargetUrl = `${targetBase}/${subPath}${qs ? `?${qs}` : ""}`
    const { signal, deadline: d } = hopSignal(12000, PROXY_DEADLINE_MS)
    deadline = d
    const res = await proxySafeFetch(fullTargetUrl, signal)
    if (!res.ok) {
      return Response.json({ error: `Failed to fetch proxy resource: ${res.statusText}` }, { status: res.status, headers: corsHeaders() })
    }

    const data = (await readJsonCapped(res, maxResponseBytes())) as Record<string, unknown> & { metas?: StremioItemMeta[]; meta?: StremioItemMeta }

    if (data && Array.isArray(data.metas)) {
      data.metas = rewriteMetasPosters(data.metas as StremioItemMeta[], origin, userUuid, await resolveProxyDv(userUuid))
    } else if (data && data.meta) {
      data.meta = rewriteSingleMetaPoster(data.meta as StremioItemMeta, origin, userUuid, await resolveProxyDv(userUuid))
    }

    // Content-Type sempre JSON (corsHeaders): `data` è JSON parsato e
    // ri-serializzato — l'echo dell'upstream (ex fix H9) servirebbe text/html
    // malevolo sulla nostra origin.
    return Response.json(data, { headers: corsHeaders() })
  } catch (e) {
    log.error("Resource proxy error", { error: e instanceof Error ? e.message : String(e) })
    if (deadline && deadline.aborted) {
      return Response.json({ error: "Proxy deadline exceeded" }, { status: 504, headers: corsHeaders() })
    }
    if (e instanceof BodyTooLargeError) {
      return Response.json({ error: "Proxy resource too large" }, { status: 413, headers: corsHeaders() })
    }
    return Response.json({ error: "Proxy resource error" }, { status: 500, headers: corsHeaders() })
  }
}
