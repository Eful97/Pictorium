import { describe, expect, it } from "vitest"
import { applyGenreAndDemoDates } from "@/app/api/poster/[type]/[id]/title-overrides"
import { mappingSchema, mappingUpdateSchema } from "@/lib/validation"

const base = { tmdbId: 1, mediaType: "movie", title: "Dune", posterPath: "/a.jpg" }

describe("saved mapping text bounds", () => {
  it("accepts ordinary values, rejects oversized ones on save and update", () => {
    expect(mappingSchema.safeParse({ ...base, genreName: "Fantascienza", cleanPosters: ["/b.jpg"] }).success).toBe(true)
    const huge = "x".repeat(5000)
    for (const field of ["title", "posterPath", "genreName", "networkLogoName", "logoPath"]) {
      expect(mappingSchema.safeParse({ ...base, [field]: huge }).success, field).toBe(false)
      expect(mappingUpdateSchema.safeParse({ [field]: huge }).success, field).toBe(false)
    }
  })

  it("shortens an oversized genre saved before the bound existed", () => {
    const meta = { genreName: "x".repeat(95_000), genreName2: null } as Parameters<typeof applyGenreAndDemoDates>[0]
    applyGenreAndDemoDates(meta, "it", false, "movie")
    expect(meta.genreName).toHaveLength(120)
  })
})
