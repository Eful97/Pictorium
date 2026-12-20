import { describe, it, expect } from "vitest"
import { getAllSubGenreMatches, getSubGenreLabel } from "@/lib/subgenres"
import { computeTopBadge, isAnimeDemographicEligible, isAnimeDemographicKey } from "@/lib/poster-badge"
import { createT } from "@/lib/i18n"

const t = createT("it")

const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

function baseInput(over: Record<string, unknown> = {}) {
  return {
    mediaType: "tv" as const,
    releaseDate: null,
    firstAirDate: daysAgo(400),
    lastAirDate: null as string | null,
    nextEpisodeAirDate: null as string | null,
    nextEpisodeSeason: null as number | null,
    nextEpisodeNumber: null as number | null,
    numberOfEpisodes: 24,
    seasonCount: 2,
    tmdbId: 12345,
    originCountries: ["JP"],
    genreIds: [16, 18],
    awards: [] as string[],
    nominations: [] as string[],
    studios: [] as string[],
    director: null,
    tvType: null,
    tvStatus: null,
    keywords: [] as string[],
    voteAverage: 0,
    trendRank: null,
    animeRank: null,
    imdbTop250: false,
    ...over,
  }
}

describe("anime demographic matcher (subgenres)", () => {
  it("matches TMDB demographic keywords by word boundary", () => {
    expect(getSubGenreLabel(["shounen"], "it")).toBe("Shounen")
    expect(getSubGenreLabel(["seinen"], "en")).toBe("Seinen")
    expect(getSubGenreLabel(["shoujo"], "it")).toBe("Shoujo")
    // TMDB ha anche "shoujo-ai" (yuri): non è la demografica Shoujo.
    expect(getSubGenreLabel(["shoujo-ai", "bishoujo"], "it")).toBeNull()
    expect(getSubGenreLabel(["josei"], "it")).toBe("Josei")
    expect(getAllSubGenreMatches(["shounen"], "it").map((m) => m.key)).toContain("demographic-shounen")
  })

  it("does not match substrings", () => {
    expect(getSubGenreLabel(["shounenjump"], "it")).toBeNull()
  })
})

describe("anime demographic gate", () => {
  it("only animated TV is eligible", () => {
    expect(isAnimeDemographicEligible("tv", [16, 18])).toBe(true)
    expect(isAnimeDemographicEligible("tv", [18])).toBe(false)
    expect(isAnimeDemographicEligible("movie", [16])).toBe(false)
    expect(isAnimeDemographicEligible("tv", null)).toBe(false)
    expect(isAnimeDemographicEligible(undefined, [16])).toBe(false)
  })

  it("animated series with keyword gets the demographic badge", () => {
    const c = computeTopBadge(baseInput({ keywords: ["seinen"] }), t, "it")
    expect(c.badge).toEqual({ type: "extra", label: "Seinen" })
    expect(c.subGenreBadge).toBe("Seinen")
  })

  it("same keyword on a live-action series: no demographic badge", () => {
    const c = computeTopBadge(baseInput({ keywords: ["seinen"], genreIds: [18] }), t, "it")
    expect(c.badge).toBeNull()
    expect(c.subGenreBadge).toBeNull()
  })

  it("same keyword on an animated film: no demographic badge", () => {
    const c = computeTopBadge(baseInput({ mediaType: "movie" as const, keywords: ["shounen"] }), t, "it")
    expect(c.badge).toBeNull()
  })

  it("demographic wins over the generic sub-genre on animated series only", () => {
    const anime = computeTopBadge(baseInput({ keywords: ["cyberpunk", "seinen"] }), t, "it")
    expect(anime.badge).toEqual({ type: "extra", label: "Seinen" })
    // Live-action with the same keywords: demographic filtered out, generic remains.
    const live = computeTopBadge(baseInput({ keywords: ["cyberpunk", "seinen"], genreIds: [878] }), t, "it")
    expect(live.badge).toEqual({ type: "extra", label: "Cyberpunk" })
  })

  it("disabled demographic yields to the next enabled match", () => {
    const c = computeTopBadge(
      baseInput({ keywords: ["seinen", "cyberpunk"], disabledContentTags: ["subgenre:demographic-seinen"] }),
      t,
      "it",
    )
    expect(c.badge).toEqual({ type: "extra", label: "Cyberpunk" })
  })

  it("family exclusion still disables every demographic", () => {
    const c = computeTopBadge(
      baseInput({ keywords: ["shounen"], disabledContentTags: ["subgenre"] }),
      t,
      "it",
    )
    expect(c.badge).toBeNull()
  })

  it("demographic keys are recognized as such", () => {
    expect(isAnimeDemographicKey("demographic-seinen")).toBe(true)
    expect(isAnimeDemographicKey("cyberpunk")).toBe(false)
    expect(isAnimeDemographicKey(null)).toBe(false)
  })

  it("appended rules displace zero existing badges on non-demographic keywords", () => {
    // Regression guard (subgenres.ts coda note): existing matches unchanged.
    expect(getSubGenreLabel(["cyberpunk"], "it")).toBe("Cyberpunk")
    expect(getSubGenreLabel(["superhero"], "it")).toBe("Supereroi")
    expect(getSubGenreLabel(["romantic comedy"], "it")).toBeNull()
  })
})
