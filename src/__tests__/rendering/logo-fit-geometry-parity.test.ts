import { describe, expect, it } from "vitest"
import type { Mapping, PosterShape } from "@/lib/types"
import type { ServerDefaults } from "@/lib/server-defaults"
import { resolveLogoFitGeometry, resolvePosterRenderConfig, type PosterRenderConfigInput } from "@/lib/poster-config"

/**
 * Il best-fit deve misurare lo STESSO punto del poster che il render compone:
 * sono due consumer della stessa catena (`resolveLogoFitGeometry`). Questi test
 * bloccano la regressione in cui il best-fit usava i default (scale null,
 * offset 0, badges sempre ON) e sceglieva un poster diverso da quello servito.
 */
function renderInput(overrides: Partial<PosterRenderConfigInput> = {}): PosterRenderConfigInput {
  return {
    searchParams: new URLSearchParams(),
    mapping: null,
    configOverride: null,
    sd: {},
    hasQuery: false,
    showBadges: true,
    rankingBadges: true,
    animeRank: null,
    rankingResult: null,
    finalRank: null,
    ...overrides,
  }
}

function geometryFromRender(input: PosterRenderConfigInput) {
  const cfg = resolvePosterRenderConfig(input)
  return {
    logoScale: cfg.logoScale,
    logoOffsetX: cfg.logoOffsetX,
    logoOffsetY: cfg.logoOffsetY,
    logoAnchor: cfg.logoAnchor,
    badgesEnabled: cfg.badgesEnabled,
  }
}

function geometryForFit(input: PosterRenderConfigInput) {
  return resolveLogoFitGeometry({
    searchParams: input.searchParams,
    mapping: input.mapping,
    configOverride: input.configOverride,
    sd: input.sd,
    hasQuery: input.hasQuery,
    showBadges: input.showBadges,
  })
}

describe("resolveLogoFitGeometry — parità con resolvePosterRenderConfig", () => {
  it("default: entrambi senza scala utente (auto) e badge ON", () => {
    const input = renderInput()
    expect(geometryForFit(input)).toEqual(geometryFromRender(input))
  })

  it("scala e offset utente salvati nel mapping arrivano identici al best-fit", () => {
    const mapping: Mapping = {
      tmdbId: 1,
      mediaType: "movie",
      title: "X",
      posterPath: "/p.jpg",
      logoPath: "/l.png",
      originalPosterPath: null,
      language: null,
      updatedAt: "2026-01-01",
      logoScale: 130,
      logoOffsetX: 12,
      logoOffsetY: -34,
    }
    const input = renderInput({ mapping, hasQuery: true })
    const fit = geometryForFit(input)

    expect(fit).toEqual(geometryFromRender(input))
    expect(fit.logoScale).toBe(130)
    expect(fit.logoOffsetX).toBe(12)
    expect(fit.logoOffsetY).toBe(-34)
  })

  it("query esplicita (scale/ox/oy/lanc) vince anche nel best-fit", () => {
    const input = renderInput({
      searchParams: new URLSearchParams("scale=90&ox=-8&oy=16&lanc=tl"),
      hasQuery: true,
    })
    const fit = geometryForFit(input)

    expect(fit).toEqual(geometryFromRender(input))
    expect(fit.logoScale).toBe(90)
    expect(fit.logoOffsetX).toBe(-8)
    expect(fit.logoOffsetY).toBe(16)
    expect(fit.logoAnchor).toBe("tl")
  })

  it("badge master OFF arriva al best-fit (non più forzato a true)", () => {
    const input = renderInput({ searchParams: new URLSearchParams("badges=0"), hasQuery: true })
    const fit = geometryForFit(input)

    expect(fit).toEqual(geometryFromRender(input))
    expect(fit.badgesEnabled).toBe(false)
  })

  it("landscape: scala/offset del profilo per-forma coincidono col render", () => {
    const sd: ServerDefaults = {
      landscape: { logoScale: 110, logoOffsetX: 4, logoOffsetY: -6 },
    } as ServerDefaults
    const input = renderInput({
      searchParams: new URLSearchParams("shape=landscape"),
      sd,
      hasQuery: true,
    })
    const fit = geometryForFit(input)

    expect(fit).toEqual(geometryFromRender(input))
  })

  it("l'ancora segue la stessa catena in entrambi i consumer", () => {
    for (const anchor of ["auto", "tl", "tr", "bl", "bc", "br"] as const) {
      const mapping: Mapping = {
        tmdbId: 1,
        mediaType: "movie",
        title: "X",
        posterPath: "/p.jpg",
        logoPath: "/l.png",
        originalPosterPath: null,
        language: null,
        updatedAt: "2026-01-01",
        logoAnchor: anchor,
      }
      const input = renderInput({ mapping, hasQuery: true })
      expect(geometryForFit(input).logoAnchor).toBe(geometryFromRender(input).logoAnchor)
    }
  })

  it("portrait e landscape risolvono il profilo del formato giusto", () => {
    const sd = {
      logoScale: 75,
      landscape: { logoScale: 140 },
    } as ServerDefaults
    const portrait = geometryForFit(renderInput({ sd }))
    const landscape = geometryForFit(renderInput({
      sd,
      searchParams: new URLSearchParams("shape=landscape"),
    }))
    const shapes: PosterShape[] = ["poster", "landscape"]
    expect(shapes).toEqual(["poster", "landscape"])
    expect(portrait.logoScale).toBe(75)
    expect(landscape.logoScale).toBe(140)
  })
})
