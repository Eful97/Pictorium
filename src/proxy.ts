import { randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { NextResponse, type NextRequest } from "next/server"
import { buildCspHeader, inlineScriptHashes } from "@/lib/csp"

/**
 * CSP calcolata dall'env viva (mai congelata a build time come prima in
 * next.config.ts): con POSTER_CDN_URL impostato gli URL poster escono
 * cross-origin e la policy deve ammetterne scheme+host, altrimenti il
 * browser blocca <img> e XHR delle preview ("Failed to load poster preview"
 * sul tasto Testa URL Stremio). Un cambio CDN richiede solo restart, mai
 * rebuild (verdetto Step 0 misurato su Next 16.3.3: l'env qui si legge a
 * runtime; il proxy gira di default sul runtime Node.js).
 *
 * Memoizzata a livello modulo: env e NODE_ENV sono immutabili per la vita
 * del processo (Docker/K8s: un cambio richiede restart, che azzera il
 * modulo) — niente parsing URL per-request sulla pipeline calda.
 */
const isDev = process.env.NODE_ENV === "development"

/** Prerendered pages: their inline scripts are fixed at build time. */
const STATIC_PAGES: Record<string, string> = {
  "/": "index",
  "/configure": "configure",
  "/status": "status",
}
/** Pages rendered per request: Next puts the nonce on its inline scripts. */
const DYNAMIC_PAGE_RE = /^\/[uc]\/[^/]+\/configure\/?$/

const cspCache = new Map<string, string>()

function buildHeader(inlineScripts?: readonly string[]): string {
  return buildCspHeader(process.env as unknown as Record<string, string | undefined>, { isDev, inlineScripts })
}

function readHashes(page: string): string[] {
  const dir = path.join(/* turbopackIgnore: true */ process.cwd(), process.env.NEXT_DIST_DIR || ".next", "server", "app")
  return inlineScriptHashes(readFileSync(/* turbopackIgnore: true */ path.join(dir, `${page}.html`), "utf8"))
}

const hashCache = new Map<string, readonly string[]>()

/**
 * Hashes of a prerendered page, plus those of the error page Next may serve in
 * its place. Empty (= `'unsafe-inline'`) in dev, when switched off, or when
 * the build output is not readable: a missing hash would leave a blank page.
 */
function pageHashes(page: string): readonly string[] {
  const cached = hashCache.get(page)
  if (cached) return cached
  let hashes: readonly string[] = []
  if (!isDev && process.env.PICTORIUM_CSP_ALLOW_INLINE !== "1") {
    try {
      hashes = [...new Set([...readHashes(page), ...readHashes("_global-error")])]
    } catch (e) {
      console.warn("[csp] Build output not readable, inline scripts stay allowed:", e instanceof Error ? e.message : e)
    }
  }
  hashCache.set(page, hashes)
  return hashes
}

function staticHeader(page: string | undefined): string {
  const key = page ?? ""
  let header = cspCache.get(key)
  if (header === undefined) {
    header = buildHeader(page ? pageHashes(page) : undefined)
    cspCache.set(key, header)
  }
  return header
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  // The hashes cover the two pre-paint scripts of the root layout, which are
  // the same on every page and carry no nonce.
  const shared = DYNAMIC_PAGE_RE.test(pathname) ? pageHashes("index") : []
  if (shared.length > 0) {
    const csp = buildHeader([`'nonce-${randomBytes(16).toString("base64")}'`, ...shared])
    const headers = new Headers(req.headers)
    headers.set("Content-Security-Policy", csp)
    const res = NextResponse.next({ request: { headers } })
    res.headers.set("Content-Security-Policy", csp)
    return res
  }
  const res = NextResponse.next()
  res.headers.set("Content-Security-Policy", staticHeader(STATIC_PAGES[pathname]))
  return res
}

// La CSP è applicata dai browser solo sui documenti HTML: API JSON,
// poster/binari, asset public e interni Next la ignorerebbero comunque —
// escluderli risparmia il passaggio proxy sulla pipeline ad alto throughput
// (poster) e sugli statici. Pagine HTML (/, /configure, /status, /u/*,
// /c/*) restano coperte.
export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
}
