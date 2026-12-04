import { describe, expect, it } from "vitest"
import { isMappingDirty } from "@/lib/gradient-dirty"

// Apertura di un titolo: la bozza cornice = cornice DEL TITOLO (null = eredita).
// Aprire senza modifiche non deve risultare "modificato"; una bozza che contiene
// il globale copiato (vecchio bug) invece sì.
const gradient = {
  gradientHeight: 30, blurEnabled: true, blurIntensity: 20, blurFade: 50,
  blurDarkness: 30, tintStrength: 20, topShade: 50, topShadeHeight: 25,
}
const artwork = { posterPath: "/p.jpg", customPosterUrl: null, backdropPath: null, posterShape: "poster", logoPath: null }
const mapping = { tmdbId: 1, mediaType: "movie", title: "T", posterPath: "/p.jpg" }
const state = (draft: { qualityFrame: string | null }) =>
  ({ artwork, gradient, posterLayout: "standard", ...draft }) as never

describe("title frames: opening a title is not a change", () => {
  it("unchanged open of a title without its own frame is clean", () => {
    expect(isMappingDirty(state({ qualityFrame: null }), mapping as never, gradient, "poster")).toBe(false)
  })
  it("unchanged open of a title with its own frame is clean", () => {
    const saved = { ...mapping, qualityFrame: "10,20,30,40" }
    expect(isMappingDirty(state({ qualityFrame: "10,20,30,40" }), saved as never, gradient, "poster")).toBe(false)
  })
  it("a draft holding a copied GLOBAL frame that the title never saved is a change", () => {
    expect(isMappingDirty(state({ qualityFrame: "100,200,300,400" }), mapping as never, gradient, "poster")).toBe(true)
  })
})
