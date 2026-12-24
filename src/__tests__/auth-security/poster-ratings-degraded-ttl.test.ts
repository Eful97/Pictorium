import { describe, expect, it } from "vitest"
import { resolveEphemeralPolicy, type EphemeralPolicyContext } from "@/app/api/poster/[type]/[id]/freshness"
import { QUALITY_EPHEMERAL_TTL_SEC } from "@/app/api/poster/[type]/[id]/constants"
import type { PosterTitleMeta } from "@/app/api/poster/[type]/[id]/sources"

// Audit M5: a request that brings its own (possibly bogus) rating key must not
// pin a ratings-less render in the shared cache for the full 6h/24h TTL.
function baseCtx(overrides: Partial<EphemeralPolicyContext> = {}): EphemeralPolicyContext {
  return {
    mediaType: "movie",
    tmdbId: 550,
    mapping: null,
    sd: {} as EphemeralPolicyContext["sd"],
    hardenedParams: new URLSearchParams(),
    canonicalLang: "en",
    posterRegion: { lang2: "en" } as EphemeralPolicyContext["posterRegion"],
    t: (k: string) => k,
    demoSamples: false,
    badgesEnabled: false,
    rankingEnabled: false,
    badgeQuality: false,
    ageBadge: false,
    preRelease: false,
    queryExtra: null,
    sashOrder: [],
    disabledContentTags: [],
    qQualityParam: null,
    liveQualityResult: { status: "resolved" } as EphemeralPolicyContext["liveQualityResult"],
    ageCert: { label: null, ok: true },
    wikidataResult: { awards: [], nominations: [], studios: [], director: null } as unknown as EphemeralPolicyContext["wikidataResult"],
    effectiveCustomUrl: null,
    originalBase: null,
    preDigital: null,
    preJw: null,
    preReleaseDetected: false,
    finalRank: null,
    animeRankResult: null,
    tmdbKeywords: [],
    imdbTop250: false,
    aggregated: null,
    dynamicTtlSec: 21600,
    immutablePoster: true,
    ...overrides,
  }
}

const titleMeta = { originCountries: [] } as unknown as PosterTitleMeta

describe("poster TTL when request-supplied rating keys return nothing (audit M5)", () => {
  it("keeps the full TTL when ratings are not degraded", () => {
    const p = resolveEphemeralPolicy(baseCtx(), titleMeta)
    expect(p.ephemeralTtl).toBe(false)
    expect(p.effectiveTtlSec).toBe(21600)
    expect(p.effectiveImmutable).toBe(true)
  })

  it("drops to the short ephemeral TTL when TMDB keywords could not be read", () => {
    const p = resolveEphemeralPolicy(baseCtx({ keywordsDegraded: true }), titleMeta)
    expect(p.effectiveTtlSec).toBe(QUALITY_EPHEMERAL_TTL_SEC)
    expect(p.effectiveImmutable).toBe(false)
  })

  it("drops to the short ephemeral TTL and is never immutable when ratings are degraded", () => {
    const p = resolveEphemeralPolicy(baseCtx({ ratingsDegraded: true }), titleMeta)
    expect(p.ephemeralTtl).toBe(true)
    expect(p.effectiveTtlSec).toBe(QUALITY_EPHEMERAL_TTL_SEC)
    expect(p.effectiveImmutable).toBe(false)
  })
})
