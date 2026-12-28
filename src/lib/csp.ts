import { createHash } from "node:crypto"

/**
 * Origini extra per la Content-Security-Policy (img-src/connect-src).
 *
 * Quando POSTER_CDN_URL (o NEXT_PUBLIC_POSTER_CDN_URL) è impostato, gli URL
 * poster escono con quell'origin mentre la pagina gira altrove: senza
 * allowlist la CSP bloccherebbe <img> e XHR delle preview. Solo
 * scheme+host, mai path/query; env assente → lista vuota (policy invariata).
 * Lettura env iniettata per testabilità (la config passa process.env).
 */
export function cspExtraOrigins(env: Record<string, string | undefined>): string[] {
  const raw = (env.NEXT_PUBLIC_POSTER_CDN_URL || env.POSTER_CDN_URL || "").trim().replace(/\/+$/, "")
  if (!raw) return []
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`)
    if (url.protocol !== "http:" && url.protocol !== "https:") return []
    return [`${url.protocol}//${url.host}`]
  } catch {
    return []
  }
}

export interface CspHeaderOptions {
  /** `true` sotto `next dev`: aggiunge 'unsafe-eval' (React Refresh) e i
   *  websocket HMR, come faceva la CSP congelata in next.config.ts. */
  readonly isDev?: boolean
  /** Inline scripts allowed on the page, as `'sha256-…'` / `'nonce-…'`
   *  sources. Empty or absent = `'unsafe-inline'`. */
  readonly inlineScripts?: readonly string[]
}

const INLINE_SCRIPT_RE = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g

/** `'sha256-…'` source of every inline script of a prerendered page. */
export function inlineScriptHashes(html: string): string[] {
  return [...new Set(Array.from(html.matchAll(INLINE_SCRIPT_RE), (m) =>
    `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`))]
}

/**
 * Stringa `Content-Security-Policy` completa dalla stessa env di
 * cspExtraOrigins. Puro (solo URL parsing): sicuro da importare nel
 * middleware Edge. Chiamato per-request così un cambio di POSTER_CDN_URL
 * richiede solo restart, mai rebuild (prima la policy era congelata a
 * build time in next.config.ts e il CDN restava bloccato fuori).
 */
export function buildCspHeader(env: Record<string, string | undefined>, opts: CspHeaderOptions = {}): string {
  const isDev = opts.isDev === true
  const inline = opts.inlineScripts?.length ? opts.inlineScripts.join(" ") : "'unsafe-inline'"
  const cdn = cspExtraOrigins(env).join(" ")
  const cdnSuffix = cdn ? ` ${cdn}` : ""
  // Frame embedding (audit L1): di default solo 'self'. Su HF Spaces (che
  // espone SPACE_ID/SPACE_HOST a runtime) la pagina dello Space su
  // huggingface.co incorpora l'app in iframe, quindi si aggiunge solo
  // quell'origine: mai *.hf.space, che sono Space di chiunque e
  // permetterebbero clickjacking dell'editor. PICTORIUM_FRAME_ANCESTORS
  // sovrascrive sempre.
  const onHfSpaces = !!(env.SPACE_ID || env.SPACE_HOST || "").trim()
  const frameAncestors = (env.PICTORIUM_FRAME_ANCESTORS || "").trim() ||
    (onHfSpaces ? "'self' https://huggingface.co https://*.huggingface.co" : "'self'")
  return [
    "default-src 'self'",
    `script-src 'self' ${inline}${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://image.tmdb.org https://theposterdb.com https://artworks.thetvdb.com https://assets.fanart.tv https://i.pinimg.com https://i.imgur.com https://i.redd.it https://preview.redd.it https://share.redd.it https://postimages.org https://i.postimg.cc${cdnSuffix}`,
    "font-src 'self'",
    `connect-src 'self'${cdnSuffix}${isDev ? " ws://127.0.0.1:* ws://localhost:*" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
  ].join("; ")
}
