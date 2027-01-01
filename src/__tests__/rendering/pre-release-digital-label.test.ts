import { describe, expect, it } from "vitest"
import { selectTopBadge } from "@/lib/poster-top-badge-select"

type Args = Parameters<typeof selectTopBadge>[0]

const day = (offset: number) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
const dmy = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}`

function select(digitalReleaseDate: string | null, extra: Partial<Args> = {}) {
  const t = (key: string, params?: Record<string, unknown>) =>
    key === "badge.upcomingRelease" ? `Upcoming ${params?.date}` : key
  return selectTopBadge({
    input: { digitalReleaseDate, dateFormat: "dmy" } as Args["input"],
    mediaType: "movie", releaseDate: day(-60), firstAirDate: null, lastAirDate: null, seasonCount: null,
    nextEpisodeAirDate: null, nextEpisodeSeason: null, nextEpisodeNumber: null, numberOfEpisodes: null,
    originCountries: [], genreIds: [], voteAverage: 0, finalRank: null, animeRankResult: null, wikidataResult: { awards: [], nominations: [], studios: [], director: null },
    t: t as Args["t"], tvType: null, tvStatus: "Released", tmdbKeywords: [], imdbTop250: false, whatsonFeatures: null,
    disabledContentTags: [], locale: "en", sashOrder: undefined, queryExtra: null, qLabel: null, rankingEnabled: true,
    preRelease: true, preInTheaters: false, preBeige: false, badgePw: 500,
    ...extra,
  } as unknown as Args)
}

describe("pre-release label with a digital date", () => {
  it("shows the future digital date in the ribbon", () => {
    const sel = select(day(3))
    expect(sel.showComingSoon).toBe(true)
    expect(sel.ribbonTextLabel).toBe(`Upcoming ${dmy(day(3))}`)
  })

  it("keeps the generic label without a future digital date", () => {
    for (const d of [null, day(-3)]) {
      expect(select(d)).toMatchObject({ showComingSoon: true, ribbonTextLabel: "badge.comingSoon" })
    }
  })

  it("a future cinema date wins over the digital one", () => {
    expect(select(day(40), { releaseDate: day(10), tvStatus: null }).ribbonTextLabel).toBe(`Upcoming ${dmy(day(10))}`)
  })

  it("upcoming series: dated ribbon wins over the rank, whatever the badge order", () => {
    for (const sashOrder of [undefined, ["rank", "upcoming"]]) {
      const sel = select(null, { mediaType: "tv", firstAirDate: day(5), tvStatus: null, finalRank: 1, sashOrder } as never)
      expect(sel).toMatchObject({ showComingSoon: true, ribbonTextLabel: `Upcoming ${dmy(day(5))}` })
    }
  })

  it("in theaters stays in theaters, and pre OFF shows the date without ribbon", () => {
    expect(select(null, { preInTheaters: true }).ribbonTextLabel).toBe("badge.inTheaters")
    const beige = select(day(3), { preRelease: false, preBeige: true })
    expect(beige.showComingSoon).toBe(false)
    expect(beige.topBadge).toMatchObject({ type: "extra", label: `Upcoming ${dmy(day(3))}` })
  })
})

describe("Taiwan TODAY rank caption", () => {
  it("uses TODAY for a new or previously saved rank label and honors custom captions", () => {
    const t = ((key: string) => key === "badge.today" ? "TODAY" : key) as Args["t"]
    const base = { t, locale: "zh-TW", finalRank: 2, preRelease: false, sashOrder: ["rank"] } as Partial<Args>
    for (const qLabel of [null, "今日", "TODAY"]) {
      expect(select(null, { ...base, qLabel }).topBadge).toEqual({ type: "rank", rank: 2, label: "TODAY", ribbonLabel: "TODAY" })
    }
    expect(select(null, { ...base, qLabel: "CUSTOM" }).topBadge).toEqual({ type: "rank", rank: 2, label: "CUSTOM", ribbonLabel: "CUSTOM" })
  })
})
