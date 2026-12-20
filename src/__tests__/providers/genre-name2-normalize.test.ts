import { describe, it, expect } from "vitest"
import { applyGenreAndDemoDates } from "@/app/api/poster/[type]/[id]/title-overrides"
import type { PosterTitleMeta } from "@/app/api/poster/[type]/[id]/sources"

describe("applyGenreAndDemoDates: secondo genere", () => {
  it("normalizza i composti TV anche su genreName2 (parità con la preview client)", () => {
    const meta = { genreName: "Drama", genreName2: "Sci-Fi & Fantasy" } as PosterTitleMeta
    applyGenreAndDemoDates(meta, "it", false, "tv")
    expect(meta.genreName2).toBe("Fantascienza")
  })
  it("null resta null", () => {
    const meta = { genreName: "Drama", genreName2: null } as PosterTitleMeta
    applyGenreAndDemoDates(meta, "en", false, "tv")
    expect(meta.genreName2).toBeNull()
  })
})
