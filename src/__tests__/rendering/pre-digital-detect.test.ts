import { beforeEach, describe, expect, it, vi } from "vitest"

const { getReleaseDates, getWatchProviders, hasJWOffers, lookupTheatrical } = vi.hoisted(() => ({
  getReleaseDates: vi.fn(),
  getWatchProviders: vi.fn(),
  hasJWOffers: vi.fn(),
  lookupTheatrical: vi.fn(),
}))

vi.mock("@/lib/tmdb", () => ({ getReleaseDates, getWatchProviders }))
vi.mock("@/lib/justwatch", () => ({ hasJWOffers }))
vi.mock("@/lib/theatrical-remote", () => ({ lookupTheatrical }))

import { detectPreDigital } from "@/lib/pre-digital-detect"
import { availabilityProbeCanMatter } from "@/lib/pre-release"

const daysFromNow = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10)

const input = (theatricalDate: string | null) => ({
  tmdbId: 1, title: "T", theatricalDate, regionCode: "IT", timeoutMs: 1000,
})
const releaseDates = (digital: string | null) => ({
  results: digital ? [{ iso_3166_1: "IT", release_dates: [{ type: 4, release_date: `${digital}T00:00:00.000Z` }] }] : [],
})

beforeEach(() => {
  vi.clearAllMocks()
  getReleaseDates.mockResolvedValue(releaseDates(null))
  getWatchProviders.mockResolvedValue({ id: 1, results: {} })
  hasJWOffers.mockResolvedValue(null)
  lookupTheatrical.mockReturnValue({ covered: false, entry: null })
})

describe("availabilityProbeCanMatter", () => {
  it("false when the verdict is already decided, true when JW can still change it", () => {
    expect(availabilityProbeCanMatter(daysFromNow(-10), daysFromNow(-1))).toBe(false) // digital already out
    expect(availabilityProbeCanMatter(daysFromNow(-300), null)).toBe(false) // old, outside the window
    expect(availabilityProbeCanMatter(null, null)).toBe(false)
    expect(availabilityProbeCanMatter(daysFromNow(-10), null)).toBe(true) // recent, no digital date
    expect(availabilityProbeCanMatter(daysFromNow(20), null)).toBe(true) // upcoming
    expect(availabilityProbeCanMatter(daysFromNow(-10), daysFromNow(15))).toBe(true) // digital in the future
  })
})

describe("detectPreDigital: snapshot path", () => {
  it("covered region, id not listed: normal poster, zero network", async () => {
    lookupTheatrical.mockReturnValue({ covered: true, entry: null })
    expect(await detectPreDigital(input(daysFromNow(-5)))).toEqual({ phase: null, digitalDate: null, jwAvailable: false })
    expect(getReleaseDates).not.toHaveBeenCalled()
    expect(hasJWOffers).not.toHaveBeenCalled()
  })

  it("listed id: phase from the snapshot entry, JustWatch never called", async () => {
    lookupTheatrical.mockReturnValue({ covered: true, entry: { phase: "inTheaters", theatrical: daysFromNow(-5), digital: null } })
    const det = await detectPreDigital(input(null))
    expect(det.phase).toBe("inTheaters")
    expect(hasJWOffers).not.toHaveBeenCalled()
  })

  it("listed id but TMDB now has providers: early exit, normal poster", async () => {
    lookupTheatrical.mockReturnValue({ covered: true, entry: { phase: "inTheaters", theatrical: daysFromNow(-5), digital: null } })
    getWatchProviders.mockResolvedValue({ id: 1, results: { IT: { flatrate: [{ provider_id: 8 }] } } })
    const det = await detectPreDigital(input(null))
    expect(det).toMatchObject({ phase: null, jwAvailable: true })
  })

  it("listed id but TMDB digital date already passed: normal poster", async () => {
    lookupTheatrical.mockReturnValue({ covered: true, entry: { phase: "inTheaters", theatrical: daysFromNow(-5), digital: null } })
    getReleaseDates.mockResolvedValue(releaseDates(daysFromNow(-1)))
    expect((await detectPreDigital(input(null))).phase).toBeNull()
  })

  it("listed id, TMDB unreachable: snapshot verdict stands (fail-open to the proof we have)", async () => {
    lookupTheatrical.mockReturnValue({ covered: true, entry: { phase: "upcoming", theatrical: daysFromNow(10), digital: null } })
    getReleaseDates.mockRejectedValue(new Error("down"))
    getWatchProviders.mockRejectedValue(new Error("down"))
    expect((await detectPreDigital(input(null))).phase).toBe("upcoming")
  })
})

describe("detectPreDigital: live fallback (no snapshot)", () => {
  it("providers on TMDB: JustWatch is not called", async () => {
    getWatchProviders.mockResolvedValue({ id: 1, results: { IT: { rent: [{ provider_id: 2 }] } } })
    const det = await detectPreDigital(input(daysFromNow(-10)))
    expect(det).toMatchObject({ phase: null, jwAvailable: true })
    expect(hasJWOffers).not.toHaveBeenCalled()
  })

  it("digital date already passed: JustWatch is not called", async () => {
    getReleaseDates.mockResolvedValue(releaseDates(daysFromNow(-2)))
    const det = await detectPreDigital(input(daysFromNow(-10)))
    expect(hasJWOffers).not.toHaveBeenCalled()
    expect(det).toMatchObject({ phase: null, jwAvailable: false }) // decided, never null (null = ephemeral poster TTL)
  })

  it("old film outside the theatrical window: JustWatch is not called", async () => {
    const det = await detectPreDigital(input(daysFromNow(-200)))
    expect(hasJWOffers).not.toHaveBeenCalled()
    expect(det.jwAvailable).toBe(false)
  })

  it("doubtful recent film: JustWatch decides (false => in theaters)", async () => {
    hasJWOffers.mockResolvedValue(false)
    const det = await detectPreDigital(input(daysFromNow(-10)))
    expect(hasJWOffers).toHaveBeenCalledTimes(1)
    expect(det.phase).toBe("inTheaters")
  })

  it("JustWatch error on a doubtful film: unknown => normal poster", async () => {
    hasJWOffers.mockRejectedValue(new Error("429"))
    expect((await detectPreDigital(input(daysFromNow(-10)))).phase).toBeNull()
  })
})

describe("detectPreDigital: regional theatrical date (live)", () => {
  const regional = (date: string) => ({
    results: [{ iso_3166_1: "IT", release_dates: [{ type: 3, release_date: `${date}T00:00:00.000Z` }] }],
  })

  it("past release_date, future regional date, no offers => upcoming", async () => {
    getReleaseDates.mockResolvedValue(regional(daysFromNow(30)))
    hasJWOffers.mockResolvedValue(false)
    expect((await detectPreDigital(input(daysFromNow(-90)))).phase).toBe("upcoming")
  })

  it("future regional date, JustWatch unknown => upcoming, jwAvailable stays null", async () => {
    getReleaseDates.mockResolvedValue(regional(daysFromNow(30)))
    const det = await detectPreDigital(input(daysFromNow(-90)))
    expect(det).toMatchObject({ phase: "upcoming", jwAvailable: null })
    expect(hasJWOffers).toHaveBeenCalled()
  })

  it("future regional date but JustWatch has offers => null", async () => {
    getReleaseDates.mockResolvedValue(regional(daysFromNow(30)))
    hasJWOffers.mockResolvedValue(true)
    expect((await detectPreDigital(input(daysFromNow(-90)))).phase).toBeNull()
  })

  it("old release_date, recent regional date, no offers => inTheaters", async () => {
    getReleaseDates.mockResolvedValue(regional(daysFromNow(-20)))
    hasJWOffers.mockResolvedValue(false)
    expect((await detectPreDigital(input(daysFromNow(-200)))).phase).toBe("inTheaters")
  })

  it("no regional date (premiere/other region only): release_date rules as before", async () => {
    getReleaseDates.mockResolvedValue({
      results: [
        { iso_3166_1: "IT", release_dates: [{ type: 1, release_date: `${daysFromNow(30)}T00:00:00.000Z` }] },
        { iso_3166_1: "US", release_dates: [{ type: 3, release_date: `${daysFromNow(30)}T00:00:00.000Z` }] },
      ],
    })
    // Future release_date fallback without a JW answer is still unknown.
    expect((await detectPreDigital(input(daysFromNow(30)))).phase).toBeNull()
    hasJWOffers.mockResolvedValue(false)
    expect((await detectPreDigital(input(daysFromNow(-10)))).phase).toBe("inTheaters")
  })
})

describe("detectPreDigital: second country (extraRegionCode)", () => {
  const withUs = (extra: Record<string, unknown> = {}) => ({ ...input(daysFromNow(-10)), extraRegionCode: "US", ...extra })
  const usDigital = (date: string) => ({
    results: [{ iso_3166_1: "US", release_dates: [{ type: 4, release_date: `${date}T00:00:00.000Z` }] }],
  })

  it("live: US digital date passed => normal poster, JustWatch not called, date = the earliest", async () => {
    getReleaseDates.mockResolvedValue({
      results: [...releaseDates(daysFromNow(60)).results, ...usDigital(daysFromNow(-3)).results],
    })
    const det = await detectPreDigital(withUs())
    expect(det.phase).toBeNull()
    expect(det.digitalDate).toBe(daysFromNow(-3))
    expect(hasJWOffers).not.toHaveBeenCalled()
  })

  it("live: US providers => available, JustWatch skipped", async () => {
    getWatchProviders.mockResolvedValue({ id: 1, results: { US: { rent: [{ provider_id: 2 }] } } })
    expect(await detectPreDigital(withUs())).toMatchObject({ phase: null, jwAvailable: true })
    expect(hasJWOffers).not.toHaveBeenCalled()
  })

  it("live: without the second country the same title stays in theaters (control)", async () => {
    getWatchProviders.mockResolvedValue({ id: 1, results: { US: { rent: [{ provider_id: 2 }] } } })
    hasJWOffers.mockResolvedValue(false)
    expect((await detectPreDigital({ ...withUs(), extraRegionCode: null })).phase).toBe("inTheaters")
  })

  it("snapshot-listed in the primary but digital in the US: early exit, normal poster", async () => {
    lookupTheatrical.mockReturnValue({ covered: true, entry: { phase: "inTheaters", theatrical: daysFromNow(-5), digital: null } })
    getReleaseDates.mockResolvedValue(usDigital(daysFromNow(-1)))
    expect((await detectPreDigital(withUs())).phase).toBeNull()
  })

  it("same as primary or invalid: no-op", async () => {
    getWatchProviders.mockResolvedValue({ id: 1, results: { IT: {} } })
    hasJWOffers.mockResolvedValue(false)
    expect((await detectPreDigital(withUs({ extraRegionCode: "IT" }))).phase).toBe("inTheaters")
    expect((await detectPreDigital(withUs({ extraRegionCode: "__proto__" }))).phase).toBe("inTheaters")
  })

  it("US data missing / TMDB down: never flips the primary verdict", async () => {
    getReleaseDates.mockRejectedValue(new Error("down"))
    getWatchProviders.mockRejectedValue(new Error("down"))
    hasJWOffers.mockResolvedValue(false)
    expect((await detectPreDigital(withUs())).phase).toBe("inTheaters")
  })

  describe("snapshot covers the primary but does not list the title", () => {
    const listedOnlyIn = (region: string, digital: string | null) =>
      lookupTheatrical.mockImplementation((_id: number, code: string) => ({
        covered: true,
        entry: code === region ? { phase: digital ? "upcoming" : "inTheaters", theatrical: daysFromNow(-60), digital } : null,
      }))

    it("future digital date in the second country => upcoming with that date", async () => {
      listedOnlyIn("US", daysFromNow(3))
      expect(await detectPreDigital(withUs())).toMatchObject({ phase: "upcoming", digitalDate: daysFromNow(3) })
      expect((await detectPreDigital({ ...withUs(), extraRegionCode: null })).phase).toBeNull()
    })

    it("already digital in the primary => normal poster", async () => {
      listedOnlyIn("US", daysFromNow(3))
      getReleaseDates.mockResolvedValue(releaseDates(daysFromNow(-20)))
      expect((await detectPreDigital(withUs())).phase).toBeNull()
    })

    it("only in theaters in the second country => normal poster, zero network", async () => {
      listedOnlyIn("US", null)
      expect((await detectPreDigital(withUs())).phase).toBeNull()
      expect(getReleaseDates).not.toHaveBeenCalled()
    })
  })
})
