import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { inlineScriptHashes } from "@/lib/csp"

const INDEX = "<script>theme()</script><script>home()</script>"
const ERROR = "<script>oops()</script>"
let dir: string

async function scriptSrc(url: string) {
  vi.resetModules()
  const { proxy } = await import("@/proxy")
  const res = proxy(new NextRequest(`http://localhost${url}`))
  const csp = res.headers.get("content-security-policy") ?? ""
  return { src: csp.split("; ").find((d) => d.startsWith("script-src")) ?? "", csp, res }
}

describe("proxy: inline script policy", () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "proxy-csp-"))
    const app = path.join(dir, ".next", "server", "app")
    fs.mkdirSync(app, { recursive: true })
    fs.writeFileSync(path.join(app, "index.html"), INDEX)
    fs.writeFileSync(path.join(app, "_global-error.html"), ERROR)
    vi.spyOn(process, "cwd").mockReturnValue(dir)
    vi.stubEnv("NEXT_DIST_DIR", "")
  })
  afterEach(() => {
    vi.restoreAllMocks()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it("a prerendered page allows only its own scripts and the error page's", async () => {
    const { src } = await scriptSrc("/")
    expect(src).toBe(["script-src 'self'", ...inlineScriptHashes(INDEX), ...inlineScriptHashes(ERROR)].join(" "))
  })

  it("a page rendered per request gets a fresh nonce, forwarded to Next", async () => {
    const a = await scriptSrc("/u/someone/configure")
    const b = await scriptSrc("/u/someone/configure")
    const nonce = /'nonce-[^']+'/
    expect(a.src).toMatch(nonce)
    expect(a.src).not.toContain("unsafe-inline")
    expect(a.src.match(nonce)![0]).not.toBe(b.src.match(nonce)![0])
    expect(a.res.headers.get("x-middleware-request-content-security-policy")).toBe(a.csp)
  })

  it("keeps inline scripts allowed when switched off, in dev, or without the build output", async () => {
    vi.stubEnv("PICTORIUM_CSP_ALLOW_INLINE", "1")
    expect((await scriptSrc("/")).src).toBe("script-src 'self' 'unsafe-inline'")
    vi.stubEnv("PICTORIUM_CSP_ALLOW_INLINE", "")
    vi.stubEnv("NODE_ENV", "development")
    expect((await scriptSrc("/")).src).toContain("'unsafe-inline'")
    vi.stubEnv("NODE_ENV", "production")
    vi.spyOn(console, "warn").mockImplementation(() => {})
    fs.rmSync(path.join(dir, ".next"), { recursive: true })
    expect((await scriptSrc("/")).src).toBe("script-src 'self' 'unsafe-inline'")
    expect((await scriptSrc("/c/x/configure")).src).toBe("script-src 'self' 'unsafe-inline'")
  })
})
