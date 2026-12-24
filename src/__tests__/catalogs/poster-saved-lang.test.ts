import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"
import { SUPPORTED_UI_LANGS, CHART_REGIONS, GLOBAL_REGION_CODE } from "@/lib/regions"

const state = vi.hoisted(() => ({ mapping: null as unknown, sd: {} as Record<string, unknown> }))
vi.mock("@/lib/store", () => ({ getById: async () => state.mapping }))
vi.mock("@/lib/server-defaults", async (orig) => ({
  ...(await orig<typeof import("@/lib/server-defaults")>()),
  getServerDefaultsChecked: async () => state.sd,
  getServerDefaultsForUser: async () => state.sd,
}))

import { loadPosterRequestContext } from "@/app/api/poster/[type]/[id]/request-context"

const run = (qs: string, configLang?: string) =>
  loadPosterRequestContext(
    new NextRequest(`http://x/api/poster/movie/1?${qs}`),
    { mediaType: "movie", tmdbId: 1, scopedUser: null, configOverride: configLang ? { lang: configLang } : null } as never,
  )

describe("poster: saved UI language without ?lang=", () => {
  beforeEach(() => { state.mapping = null; state.sd = {} })

  const regions = [GLOBAL_REGION_CODE, ...CHART_REGIONS.map((r) => r.code)]
  it("every UI language x region: lang from defaults, region untouched", async () => {
    for (const lang of SUPPORTED_UI_LANGS) {
      for (const region of regions) {
        state.sd = { lang, region }
        const ctx = await run("")
        expect(ctx.canonicalLang).toBe(lang)
        expect(ctx.posterRegion.code).toBe(region)
      }
    }
  })
  it("precedence: ?lang= > token > defaults", async () => {
    state.sd = { lang: "vi", region: "IT" }
    expect((await run("lang=fr")).canonicalLang).toBe("fr")
    expect((await run("", "de")).canonicalLang).toBe("de")
  })
  it("the language of a saved artwork never replaces the user's language or country", async () => {
    for (const language of ["en", "it", "ja", null]) {
      state.mapping = { language, posterPath: "/p.jpg" }
      state.sd = { lang: "nl", region: "NL" }
      let ctx = await run("")
      expect([ctx.canonicalLang, ctx.posterRegion.code, ctx.rotationSelectedLang]).toEqual(["nl", "NL", "nl"])
      state.sd = { region: "NL" }
      ctx = await run("")
      expect([ctx.canonicalLang, ctx.posterRegion.code, ctx.rotationSelectedLang]).toEqual([null, "NL", "nl"])
    }
  })
  it("no saved lang: unchanged (null)", async () => {
    state.sd = { region: "IT" }
    expect((await run("")).canonicalLang).toBeNull()
  })
})
