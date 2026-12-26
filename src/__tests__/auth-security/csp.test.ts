import { describe, expect, it } from "vitest"
import { createHash } from "node:crypto"
import { buildCspHeader, cspExtraOrigins, inlineScriptHashes } from "@/lib/csp"

describe("cspExtraOrigins", () => {
  it("vuoto senza env (policy invariata)", () => {
    expect(cspExtraOrigins({})).toEqual([])
  })

  it("NEXT_PUBLIC vince su POSTER_CDN_URL, solo scheme+host", () => {
    expect(
      cspExtraOrigins({
        NEXT_PUBLIC_POSTER_CDN_URL: "https://cdn.example.com/some/path///",
        POSTER_CDN_URL: "https://other.example.com",
      }),
    ).toEqual(["https://cdn.example.com"])
  })

  it("fallback a POSTER_CDN_URL e tollera host nudo", () => {
    expect(cspExtraOrigins({ POSTER_CDN_URL: "cdn.example.com" })).toEqual(["https://cdn.example.com"])
  })

  it("scarta scheme non http(s) e valori malformati", () => {
    expect(cspExtraOrigins({ POSTER_CDN_URL: "ftp://cdn.example.com" })).toEqual([])
    expect(cspExtraOrigins({ POSTER_CDN_URL: "http://[invalid" })).toEqual([])
    expect(cspExtraOrigins({ POSTER_CDN_URL: "   " })).toEqual([])
  })
})

describe("buildCspHeader", () => {
  const BASE =
    "default-src 'self'; " +
    "script-src 'self' 'unsafe-inline'; " +
    "style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob: https://image.tmdb.org https://theposterdb.com https://artworks.thetvdb.com https://assets.fanart.tv https://i.pinimg.com https://i.imgur.com https://i.redd.it https://preview.redd.it https://share.redd.it https://postimages.org https://i.postimg.cc; " +
    "font-src 'self'; " +
    "connect-src 'self'; " +
    "object-src 'none'; " +
    "base-uri 'self'; " +
    "form-action 'self'; " +
    "frame-ancestors 'self'"

  it("byte-identico alla policy congelata storica senza CDN", () => {
    expect(buildCspHeader({})).toBe(BASE)
  })

  it("aggiunge scheme+host CDN a img-src e connect-src (stessa precedenza env)", () => {
    const header = buildCspHeader({ POSTER_CDN_URL: "https://cdn.example.com/x?y=1" })
    expect(header).toContain("https://cdn.example.com")
    expect(header).toContain("connect-src 'self' https://cdn.example.com")
    expect(header).not.toContain("/x")
  })

  it("CDN invalido = policy invariata", () => {
    expect(buildCspHeader({ POSTER_CDN_URL: "ftp://cdn.example.com" })).toBe(BASE)
  })

  it("img-src include i CDN delle sorgenti custom (tile anteprime esterne)", () => {
    const header = buildCspHeader({})
    for (const host of [
      "https://theposterdb.com",
      "https://assets.fanart.tv",
      "https://i.pinimg.com",
      "https://i.imgur.com",
      "https://i.redd.it",
      "https://preview.redd.it",
      "https://share.redd.it",
      "https://postimages.org",
      "https://i.postimg.cc",
    ]) {
      expect(header).toContain(host)
    }
  })

  it("dev aggiunge unsafe-eval e websocket HMR", () => {
    const header = buildCspHeader({}, { isDev: true })
    expect(header).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'")
    expect(header).toContain("connect-src 'self' ws://127.0.0.1:* ws://localhost:*")
  })

  it("su HF Spaces consente solo huggingface.co come antenato, mai *.hf.space (audit L1)", () => {
    const header = buildCspHeader({ SPACE_ID: "someone/pictorium" })
    expect(header).toContain("frame-ancestors 'self' https://huggingface.co https://*.huggingface.co")
    expect(header).not.toContain("hf.space")
    expect(buildCspHeader({ SPACE_HOST: "someone-pictorium.hf.space" })).toContain("https://huggingface.co")
  })

  it("PICTORIUM_FRAME_ANCESTORS sovrascrive il default (v1.23.0)", () => {
    const header = buildCspHeader({ PICTORIUM_FRAME_ANCESTORS: "'self' https://embed.example", SPACE_ID: "a/b" })
    expect(header).toContain("frame-ancestors 'self' https://embed.example")
    expect(header).not.toContain("huggingface")
  })
})

describe("inline scripts", () => {
  const hash = (code: string) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`

  it("hashes each inline script once and skips external files", () => {
    const html = `<script>a()</script><script src="/x.js" async=""></script><script id="_R_">b(\n)</script><script>a()</script>`
    expect(inlineScriptHashes(html)).toEqual([hash("a()"), hash("b(\n)")])
  })

  it("lists the allowed scripts instead of 'unsafe-inline', for scripts only", () => {
    const header = buildCspHeader({}, { inlineScripts: ["'nonce-abc'", hash("a()")] })
    expect(header).toContain(`script-src 'self' 'nonce-abc' ${hash("a()")}; style-src 'self' 'unsafe-inline'`)
  })

  it("an empty list keeps the old policy: a page is never left blank", () => {
    expect(buildCspHeader({}, { inlineScripts: [] })).toBe(buildCspHeader({}))
  })
})
