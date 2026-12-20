import { describe, it, expect } from "vitest"
import { buildDefaultsPreviewUrl } from "@/lib/poster-url"

const base = { tmdbKey: "k", lang: "en" } as Parameters<typeof buildDefaultsPreviewUrl>[0]

describe("anteprima globale: toggle generi", () => {
  it("emette sempre gskip/g2 espliciti (OFF incluso)", () => {
    const off = buildDefaultsPreviewUrl(base)
    expect(off).toContain("gskip=0")
    expect(off).toContain("g2=0")
  })
  it("riflette i default non salvati", () => {
    const on = buildDefaultsPreviewUrl({ ...base, defaultBadgeSkipAnimationGenre: true, defaultBadgeSecondGenre: true })
    expect(on).toContain("gskip=1")
    expect(on).toContain("g2=1")
  })
})
