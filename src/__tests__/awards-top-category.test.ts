/**
 * Short winner/nominee badge texts for the main awards: the category only
 * selects which titles qualify, it is never rendered.
 */
import { describe, it, expect } from "vitest"
import { getAwardBadgeLabel, getNominationBadgeLabel } from "@/lib/badge-labels"
import { computeTopBadge } from "@/lib/poster-badge"
import { withIdAwards } from "@/lib/award-ids"
import { createT } from "@/lib/i18n"
import enDict from "@/lib/translations/en.json"

const t = createT("it")

describe("short winner/nominee badge texts (category is selection-only, i18n)", () => {
  const base = {
    releaseDate: null,
    firstAirDate: null,
    lastAirDate: null,
    seasonCount: null,
    originCountries: [] as string[],
    voteAverage: 8,
    trendRank: null,
    animeRank: null,
    awards: [] as string[],
    nominations: [] as string[],
    studios: [] as string[],
    director: null,
    tvType: null,
    tvStatus: null,
    keywords: [] as string[],
    imdbTop250: false,
  }

  // NOTE: the global test setup mocks "@/lib/i18n" (createT => Italian
  // mockT), so English assertions below use the real en dictionary
  // directly instead of createT("en").
  function enT(key: string, params?: Record<string, string | number>): string {
    let val: string = (enDict as unknown as Record<string, string>)[key] ?? key
    if (params) {
      for (const [k, v] of Object.entries(params)) val = val.replace(`{${k}}`, String(v))
    }
    return val
  }

  it("winners are explicit short forms, nominees stay short (it + en exact)", () => {
    expect(getAwardBadgeLabel(["Oscar"], t)).toBe("Vincitore Oscar")
    expect(getNominationBadgeLabel(["Oscar"], t)).toBe("Candidato Oscar")
    expect(getAwardBadgeLabel(["Emmy"], t)).toBe("Vincitore Emmy")
    expect(getNominationBadgeLabel(["Emmy"], t)).toBe("Candidato Emmy")
    expect(getAwardBadgeLabel(["Golden Globe"], t)).toBe("Vincitore Golden Globe")
    expect(getNominationBadgeLabel(["Golden Globe"], t)).toBe("Candidato Golden Globe")
    expect(getAwardBadgeLabel(["Oscar"], enT)).toBe("Oscar Winner")
    expect(getAwardBadgeLabel(["Emmy"], enT)).toBe("Emmy Winner")
    expect(getAwardBadgeLabel(["Golden Globe"], enT)).toBe("Golden Globe Winner")
    expect(getNominationBadgeLabel(["Oscar"], enT)).toBe("Nominee Oscar")
    expect(getNominationBadgeLabel(["Emmy"], enT)).toBe("Nominee Emmy")
    expect(getNominationBadgeLabel(["Golden Globe"], enT)).toBe("Nominee Golden Globe")
  })

  it("fallback without t stays explicit for winners", () => {
    expect(getAwardBadgeLabel(["Oscar"])).toBe("Oscar Winner")
    expect(getAwardBadgeLabel(["Emmy"])).toBe("Emmy Winner")
    expect(getAwardBadgeLabel(["Golden Globe"])).toBe("Golden Globe Winner")
    // Legacy fallback quirk preserved (Italian "Candidato", as before).
    expect(getNominationBadgeLabel(["Oscar"])).toBe("Candidato Oscar")
    expect(getNominationBadgeLabel(["Golden Globe"])).toBe("Candidato Golden Globe")
  })

  it("other orgs keep their legacy labels byte-identically (bare winner, short nominee)", () => {
    expect(getAwardBadgeLabel(["BAFTA"], t)).toBe("BAFTA")
    expect(getNominationBadgeLabel(["Cannes"], t)).toBe("Candidato Cannes")
    expect(getAwardBadgeLabel(["Venezia"], t)).toBe("Venezia")
    expect(getNominationBadgeLabel(["David"], t)).toBe("Candidato David")
    expect(getAwardBadgeLabel(["BAFTA"])).toBe("BAFTA")
    expect(getNominationBadgeLabel(["Cannes"])).toBe("Candidato Cannes")
    // Other-org winners never gain the explicit top-winner form.
    expect(getAwardBadgeLabel(["Cannes"], t)).toBe("Cannes")
    expect(getAwardBadgeLabel(["David"], t)).toBe("David")
  })

  it("no category text is ever rendered (it + en + fallback)", () => {
    const banned = [
      "Miglior",
      "Outstanding",
      "Best Picture",
      "Best Motion Picture",
      "Best Television Series",
      "Serie TV",
    ]
    const labels = [
      getAwardBadgeLabel(["Oscar"], t),
      getNominationBadgeLabel(["Oscar"], t),
      getAwardBadgeLabel(["Emmy"], t),
      getNominationBadgeLabel(["Emmy"], t),
      getAwardBadgeLabel(["Golden Globe"], t),
      getNominationBadgeLabel(["Golden Globe"], t),
      getAwardBadgeLabel(["Oscar"], enT),
      getNominationBadgeLabel(["Emmy"], enT),
      getAwardBadgeLabel(["Golden Globe"], enT),
      getAwardBadgeLabel(["Oscar"]),
      getAwardBadgeLabel(["Emmy"]),
      getNominationBadgeLabel(["Golden Globe"]),
    ]
    for (const label of labels) {
      expect(label).not.toBeNull()
      for (const word of banned) expect(label).not.toContain(word)
    }
  })

  it("computeTopBadge renders the same short labels as the dropdown helper", () => {
    // BadgeControls builds its manual dropdown options through the same
    // shared helpers, so helper parity covers the manual path too.
    const movie = computeTopBadge({ ...base, mediaType: "movie", awards: ["Golden Globe"] }, t, "it")
    expect(movie.awardBadge).toBe(getAwardBadgeLabel(["Golden Globe"], t))
    expect(movie.awardBadge).toBe("Vincitore Golden Globe")
    const tv = computeTopBadge(
      { ...base, mediaType: "tv", awards: [], nominations: ["Emmy"] },
      t,
      "it",
    )
    expect(tv.badge?.label).toBe(getNominationBadgeLabel(["Emmy"], t))
    expect(tv.badge?.label).toBe("Candidato Emmy")
    // Winner still suppresses the nominee (unchanged precedence).
    const both = computeTopBadge(
      { ...base, mediaType: "tv", awards: ["Emmy"], nominations: ["Golden Globe"] },
      t,
      "it",
    )
    expect(both.awardBadge).toBe(getAwardBadgeLabel(["Emmy"], t))
    expect(both.awardBadge).toBe("Vincitore Emmy")
    expect(both.badge?.label).toBe("Vincitore Emmy")
  })

  it("dropdown mirror (withIdAwards + shared helper) renders short labels", () => {
    // Mirrors BadgeControls: curated IDs merge first, then the shared helper
    // renders — manual options never see category text either.
    const mergedAwards = withIdAwards(872585, "movie", [])
    expect(mergedAwards).toContain("Oscar")
    const label = getAwardBadgeLabel(mergedAwards, t)
    expect(label).toBe("Vincitore Oscar")
    expect(label).not.toContain("Miglior")
  })
})
