import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { rateLimit, rateLimitKey } from "@/lib/rate-limit"

describe("rateLimitKey con POSTERIUM_TRUST_PROXY=1 (deploy dietro proxy fidato)", () => {
  beforeEach(() => { process.env.POSTERIUM_TRUST_PROXY = "1" })
  afterEach(() => { delete process.env.POSTERIUM_TRUST_PROXY })

  it("ignores cf-connecting-ip unless pinned (audit M1: any client can send it outside Cloudflare)", () => {
    const req = new NextRequest("http://localhost:3000/", {
      headers: { "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9, 198.51.100.10" },
    })
    expect(rateLimitKey(req)).toBe("198.51.100.10")
  })

  it("counts x-forwarded-for from the RIGHT: the first hop is client-written behind appending proxies", () => {
    // nginx $proxy_add_x_forwarded_for / Caddy / Traefik / Cloudflare append
    // the address they saw: "spoofed, real-client". The last element is the
    // one the trusted proxy wrote.
    const req = new NextRequest("http://localhost:3000/", {
      headers: { "x-forwarded-for": "9.9.9.9, 198.51.100.10" },
    })
    expect(rateLimitKey(req)).toBe("198.51.100.10")
  })

  it("rotating a spoofed first hop no longer creates fresh buckets", () => {
    const keys = new Set(
      Array.from({ length: 20 }, (_, i) =>
        rateLimitKey(new NextRequest("http://localhost:3000/", { headers: { "x-forwarded-for": `1.1.1.${i}, 203.0.113.7` } })),
      ),
    )
    expect([...keys]).toEqual(["203.0.113.7"])
  })

  it("PICTORIUM_TRUST_PROXY_HOPS skips the trusted proxies at the right end", () => {
    process.env.PICTORIUM_TRUST_PROXY_HOPS = "2"
    try {
      const req = new NextRequest("http://localhost:3000/", {
        headers: { "x-forwarded-for": "6.6.6.6, 9.9.9.9, 10.0.0.2" },
      })
      expect(rateLimitKey(req)).toBe("9.9.9.9")
    } finally {
      delete process.env.PICTORIUM_TRUST_PROXY_HOPS
    }
  })

  it("Cloudflare in front of the proxy: uses cf-connecting-ip when the hop the proxy saw is a Cloudflare edge", () => {
    // Cloudflare -> ingress -> app: the ingress appends the Cloudflare edge it saw.
    const req = new NextRequest("http://localhost:3000/", {
      headers: { "cf-connecting-ip": "203.0.113.50", "x-forwarded-for": "6.6.6.6, 203.0.113.50, 172.70.1.2" },
    })
    expect(rateLimitKey(req)).toBe("203.0.113.50")
    // Ingress that replaces XFF with the peer only (Traefik without trusted IPs).
    expect(rateLimitKey(new NextRequest("http://localhost:3000/", {
      headers: { "cf-connecting-ip": "2001:4860::1", "x-forwarded-for": "2606:4700:10::1" },
    }))).toBe("2001:4860:0:0::/64")
  })

  it("groups IPv6 by /64 in every trusted branch, leaves IPv4 alone", () => {
    const key = (headers: Record<string, string>) => rateLimitKey(new NextRequest("http://localhost:3000/", { headers }))
    expect(key({ "x-forwarded-for": "2001:db8:1:1::1" })).toBe(key({ "x-forwarded-for": "2001:db8:1:1:ffff::9" }))
    expect(key({ "x-forwarded-for": "2001:db8:1:2::1" })).not.toBe(key({ "x-forwarded-for": "2001:db8:1:1::1" }))
    expect(key({ "x-real-ip": "2001:db8:1:1::7" })).toBe("2001:db8:1:1::/64")
    expect(key({ "x-forwarded-for": "203.0.113.7" })).toBe("203.0.113.7")
  })

  it("Cloudflare edge without cf-connecting-ip: walks left to the entry Cloudflare appended", () => {
    const req = new NextRequest("http://localhost:3000/", {
      headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.50, 162.158.4.4" },
    })
    expect(rateLimitKey(req)).toBe("203.0.113.50")
  })

  it("skips internal hops (ingress, load balancer) at the right end", () => {
    const req = new NextRequest("http://localhost:3000/", {
      headers: { "cf-connecting-ip": "203.0.113.50", "x-forwarded-for": "203.0.113.50, 104.16.0.9, 10.42.0.7" },
    })
    expect(rateLimitKey(req)).toBe("203.0.113.50")
    expect(rateLimitKey(new NextRequest("http://localhost:3000/", {
      headers: { "x-forwarded-for": "6.6.6.6, 198.51.100.4, 10.42.0.7" },
    }))).toBe("198.51.100.4")
  })

  it("never trusts cf-connecting-ip when the proxy did not see a Cloudflare edge", () => {
    const keys = new Set(
      Array.from({ length: 10 }, (_, i) =>
        rateLimitKey(new NextRequest("http://localhost:3000/", {
          headers: { "cf-connecting-ip": `1.1.1.${i}`, "x-forwarded-for": `162.158.0.1, 198.51.100.4` },
        })),
      ),
    )
    expect([...keys]).toEqual(["198.51.100.4"])
  })

  it("falls back to x-real-ip without x-forwarded-for, trims values, 'local' with no IP headers", () => {
    expect(rateLimitKey(new NextRequest("http://localhost:3000/", { headers: { "x-real-ip": " 5.6.7.8 " } }))).toBe("5.6.7.8")
    expect(rateLimitKey(new NextRequest("http://localhost:3000/", { headers: { "x-forwarded-for": "9.9.9.9,   198.51.100.10 " } }))).toBe("198.51.100.10")
    expect(rateLimitKey(new NextRequest("http://localhost:3000/"))).toBe("local")
  })
})

describe("rateLimitKey con PICTORIUM_CLIENT_IP_HEADER", () => {
  const KEYS = ["PICTORIUM_CLIENT_IP_HEADER", "POSTERIUM_CLIENT_IP_HEADER", "PICTORIUM_TRUST_PROXY"] as const
  let saved: Record<string, string | undefined> = {}
  beforeEach(() => {
    saved = {}
    for (const k of KEYS) saved[k] = process.env[k]
    for (const k of KEYS) delete process.env[k]
  })
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  })
  const req = (headers: Record<string, string>) => new NextRequest("http://localhost:3000/", { headers })

  it("usa solo l'header indicato: x-real-ip inviato dal client viene ignorato", () => {
    process.env.PICTORIUM_TRUST_PROXY = "1"
    process.env.PICTORIUM_CLIENT_IP_HEADER = "CF-Connecting-IP"
    expect(rateLimitKey(req({ "cf-connecting-ip": "1.2.3.4", "x-real-ip": "6.6.6.6", "x-forwarded-for": "7.7.7.7" }))).toBe("1.2.3.4")
  })

  it("header indicato assente o vuoto: niente fallback su x-real-ip/XFF", () => {
    process.env.PICTORIUM_TRUST_PROXY = "1"
    process.env.PICTORIUM_CLIENT_IP_HEADER = "cf-connecting-ip"
    expect(rateLimitKey(req({ "x-real-ip": "6.6.6.6", "x-forwarded-for": "7.7.7.7", "user-agent": "curl/8" }))).toBe("ua:curl/8")
    expect(rateLimitKey(req({ "cf-connecting-ip": "   ", "x-real-ip": "6.6.6.6" }))).toBe("local")
  })

  it("valori con virgola rifiutati (header appendibile, es. XFF pinnato)", () => {
    process.env.PICTORIUM_TRUST_PROXY = "1"
    process.env.PICTORIUM_CLIENT_IP_HEADER = "x-forwarded-for"
    expect(rateLimitKey(req({ "x-forwarded-for": "6.6.6.6, 203.0.113.9", "user-agent": "curl/8" }))).toBe("ua:curl/8")
  })

  it("nome header non valido: ignorato (catena di default), mai eccezioni", () => {
    process.env.PICTORIUM_TRUST_PROXY = "1"
    for (const bad of ["CF-Connecting-IP:", "\"cf-connecting-ip\"", "cf connecting ip"]) {
      process.env.PICTORIUM_CLIENT_IP_HEADER = bad
      expect(() => rateLimitKey(req({ "x-real-ip": "5.6.7.8" }))).not.toThrow()
      expect(rateLimitKey(req({ "x-real-ip": "5.6.7.8" }))).toBe("5.6.7.8")
    }
  })

  it("legacy POSTERIUM_CLIENT_IP_HEADER supportato", () => {
    process.env.PICTORIUM_TRUST_PROXY = "1"
    process.env.POSTERIUM_CLIENT_IP_HEADER = "cf-connecting-ip"
    expect(rateLimitKey(req({ "cf-connecting-ip": "1.2.3.4", "x-real-ip": "6.6.6.6" }))).toBe("1.2.3.4")
  })

  it("senza TRUST_PROXY l'header indicato è ignorato", () => {
    process.env.PICTORIUM_CLIENT_IP_HEADER = "cf-connecting-ip"
    expect(rateLimitKey(req({ "cf-connecting-ip": "1.2.3.4" }))).toBe("local")
  })
})

describe("rateLimitKey senza flag (header IP spoofabili ignorati — v1.23.0)", () => {
  afterEach(() => { delete process.env.POSTERIUM_TRUST_PROXY })

  it("ignora x-real-ip/cf-connecting-ip/XFF senza trust (niente bucket spoofabili)", () => {
    const req = new NextRequest("http://localhost:3000/", {
      headers: {
        "cf-connecting-ip": "1.2.3.4",
        "x-real-ip": "5.6.7.8",
        "x-forwarded-for": "9.9.9.9, 10.10.10.10",
      },
    })
    const key = rateLimitKey(req)
    expect(key).not.toBe("5.6.7.8")
    expect(key).not.toBe("1.2.3.4")
    expect(key).not.toBe("9.9.9.9")
    expect(rateLimitKey(new NextRequest("http://localhost:3000/"))).toBe("local")
  })

  it("il flag con valore non '1' non abilita trust ma resta per-IP", () => {
    process.env.POSTERIUM_TRUST_PROXY = "true"
    const req = new NextRequest("http://localhost:3000/", {
      headers: { "x-real-ip": "5.6.7.8" },
    })
    expect(rateLimitKey(req)).not.toBe("5.6.7.8")
  })
})

// NOTA: il bucket map è module-level e condiviso tra i test del file: ogni
// test usa una chiave client univoca per non interferire con gli altri.
describe("rateLimit (token bucket per (bucket, key))", () => {
  afterEach(() => {
    vi.useRealTimers()
    delete process.env.POSTERIUM_TRUST_PROXY
  })

  it("scarica un bucket e risponde 429 con Retry-After quando è esaurito", async () => {
    const key = "h2-exhaust-1"
    // warmup ha maxTokens=5, refill 1/s → 6 richieste: le prime 5 ok, la 6a no
    for (let i = 0; i < 5; i++) {
      expect(await rateLimit(key, "warmup")).toEqual({ ok: true, retAfter: 0 })
    }
    const denied = await rateLimit(key, "warmup")
    expect(denied.ok).toBe(false)
    expect(denied.retAfter).toBeGreaterThan(0)
  })

  it("route diverse con la stessa chiave client NON condividono il bucket (chiave composta)", async () => {
    // Senza trust proxy la chiave client è sempre "shared": prima del fix il
    // bucket era unico e il cfg dell'ultima route chiamata vinceva.
    vi.useFakeTimers()
    try {
      for (let i = 0; i < 5; i++) expect((await rateLimit("shared", "warmup")).ok).toBe(true)
      expect((await rateLimit("shared", "warmup")).ok).toBe(false) // warmup esaurito

      // Il bucket poster (max 200) è intatto: non deve risentire del cap warmup.
      expect((await rateLimit("shared", "poster")).ok).toBe(true)
      for (let i = 0; i < 4; i++) expect((await rateLimit("shared", "poster")).ok).toBe(true)
      // E nemmeno il bucket default (max 120): riparte pieno.
      expect((await rateLimit("shared", "default")).ok).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it("ricarica i token dopo la finestra di refill (con clock finto)", async () => {
    vi.useFakeTimers()
    try {
      const key = "h2-refill-1"
      for (let i = 0; i < 5; i++) expect((await rateLimit(key, "warmup")).ok).toBe(true)
      expect((await rateLimit(key, "warmup")).ok).toBe(false)

      // Dopo 2 finestre da 1 s: 2 token aggiuntivi (capped al max di 5) → 2 richieste ok
      vi.setSystemTime(Date.now() + 2_000)
      expect((await rateLimit(key, "warmup")).ok).toBe(true)
      expect((await rateLimit(key, "warmup")).ok).toBe(true)
      expect((await rateLimit(key, "warmup")).ok).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it("bucket sconosciuti cadono sul default (120 burst)", async () => {
    const key = "h2-fallback-1"
    for (let i = 0; i < 120; i++) expect((await rateLimit(key, "non-esistente")).ok).toBe(true)
    expect((await rateLimit(key, "non-esistente")).ok).toBe(false)
  })

  it("il bucket 'availability' è definito (30 burst dedicati, non il default da 120)", async () => {
    const key = "availability-burst-1"
    for (let i = 0; i < 30; i++) expect((await rateLimit(key, "availability")).ok).toBe(true)
    expect((await rateLimit(key, "availability")).ok).toBe(false)
  })
})
