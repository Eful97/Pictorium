import { describe, expect, it } from "vitest"
import { buildStremioPosterUrl } from "@/lib/stremio-poster-url"
import { resolvePosterRenderConfig } from "@/lib/poster-config"
import type { Mapping } from "@/lib/types"
import type { ServerDefaults } from "@/lib/server-defaults"

// GATE: con cornici PORTRAIT impostate ovunque (mapping flat, config token,
// server defaults e il vecchio profilo landscape `mapping.landscape.networkFrame`
// inquinato) l'URL landscape e il render landscape restano byte-identici a quelli
// senza alcuna cornice. Il portrait non deve mai ereditare nel landscape.

const PORTRAIT_NET = "100,100,200,80"
const PORTRAIT_QUAL = "50,600,800,80"

function baseMapping(extra: Partial<Mapping> = {}): Mapping {
  return {
    tmdbId: 42,
    mediaType: "movie",
    title: "Test",
    posterPath: "/poster.jpg",
    logoPath: "/logo.png",
    originalPosterPath: null,
    language: null,
    updatedAt: "2026-07-16T10:15:30.000Z",
    ...extra,
  } as Mapping
}

const origin = "http://localhost:3000"

function landscapeUrl(defaults: ServerDefaults, mapping: Mapping | null): URL {
  return buildStremioPosterUrl({ origin, type: "movie", id: 42, defaults, mapping, forceShape: "landscape" })
}

function landscapeRenderFrames(url: URL, mapping: Mapping | null, defaults: ServerDefaults) {
  return resolvePosterRenderConfig({
    searchParams: url.searchParams,
    mapping,
    configOverride: null,
    sd: defaults,
    hasQuery: true,
    showBadges: true,
    rankingBadges: true,
    animeRank: null,
    rankingResult: null,
    finalRank: null,
    lang: "it",
  }).frames
}

describe("landscape frame gate: portrait frames never leak into landscape", () => {
  it("landscape URL and render stay byte-identical with portrait frames on every level", () => {
    const bareDefaults: ServerDefaults = { badgeStyle: "bar" }
    const bareMapping = baseMapping({ landscape: {} as Mapping["landscape"] })
    const bareUrl = landscapeUrl(bareDefaults, bareMapping)

    const polluted = baseMapping({
      networkFrame: PORTRAIT_NET,
      qualityFrame: PORTRAIT_QUAL,
      landscape: { networkFrame: PORTRAIT_NET } as unknown as Mapping["landscape"],
    })
    const pollutedDefaults: ServerDefaults = {
      badgeStyle: "bar",
      networkFrame: PORTRAIT_NET,
      qualityFrame: PORTRAIT_QUAL,
    } as ServerDefaults
    const pollutedUrl = landscapeUrl(pollutedDefaults, polluted)

    expect(pollutedUrl.toString()).toBe(bareUrl.toString())
    expect(pollutedUrl.searchParams.has("nfr")).toBe(false)
    expect(pollutedUrl.searchParams.has("qfr")).toBe(false)
    expect(landscapeRenderFrames(pollutedUrl, polluted, pollutedDefaults)).toEqual(
      landscapeRenderFrames(bareUrl, bareMapping, bareDefaults),
    )
  })

  it("landscape emits nfr only from the landscape key; the portrait key never reaches landscape", () => {
    const LAND = "200,300,400,100"
    const mapping = baseMapping({
      networkFrame: PORTRAIT_NET,
      networkFrameLandscape: LAND,
    } as Partial<Mapping>)
    const url = landscapeUrl({ badgeStyle: "bar" }, mapping)
    expect(url.searchParams.get("nfr")).toBe(LAND)
    const frames = landscapeRenderFrames(url, mapping, { badgeStyle: "bar" })
    expect(frames?.network).toEqual({ x: 200, y: 300, w: 400, h: 100 })
    // Portrait: il flat networkFrame emesso invariato, mai il landscape.
    const portrait = buildStremioPosterUrl({ origin, type: "movie", id: 42, defaults: { badgeStyle: "bar" }, mapping })
    expect(portrait.searchParams.get("nfr")).toBe(PORTRAIT_NET)
  })
})
