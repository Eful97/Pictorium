import { describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { buildPosterCacheParams } from "@/app/api/poster/[type]/[id]/phases"

// A thumbnail that reaches the route without credentials (downgraded preview)
// must keep the neutral artwork, never fall through to the real demo title.
function downgraded(query: string) {
  const req = new NextRequest(`http://localhost/api/poster/movie/19995?${query}`)
  return buildPosterCacheParams(req, {
    isPreview: false, rawPreview: true, previewUnlocked: false, scopedUser: null,
    mapping: null, earlyEffMapping: null, earlyLandscape: false,
    canonicalQuality: null, canonicalLang: "it", canonicalTitleLang: "it",
    effMdblistKey: null, effSimklKey: null, effOmdbKey: null,
  } as unknown as Parameters<typeof buildPosterCacheParams>[1])
}

describe("neutral sample on a downgraded preview", () => {
  it("stays neutral, under its own cache key", () => {
    const out = downgraded("preview=1&demosamples=1&sample=neutral")
    expect(out.demoSamples).toBe(true)
    expect(out.hardenedParams.get("sample")).toBe("neutral")
    expect(out.cacheParams.get("sample")).toBe("neutral")
    expect(out.hardenedParams.has("preview")).toBe(false)
  })

  it("still drops demo samples for every other request", () => {
    for (const query of ["preview=1&demosamples=1", "preview=1&demosamples=1&sample=title"]) {
      const out = downgraded(query)
      expect(out.demoSamples).toBe(false)
      expect(out.hardenedParams.has("demosamples")).toBe(false)
      expect(out.hardenedParams.has("sample")).toBe(false)
    }
  })
})
