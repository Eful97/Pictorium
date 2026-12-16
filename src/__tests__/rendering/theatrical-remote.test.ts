import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
// URL e refresh sono letti all'import: la suite ha il remoto spento (setup.ts),
// qui si riattiva con stubEnv + moduli freschi.
let mod: typeof import("@/lib/theatrical-remote")
const lookupTheatrical: typeof mod.lookupTheatrical = (...a) => mod.lookupTheatrical(...a)
const refreshTheatricalNow: typeof mod.refreshTheatricalNow = () => mod.refreshTheatricalNow()
const theatricalRuntimeInfo: typeof mod.theatricalRuntimeInfo = () => mod.theatricalRuntimeInfo()
const __resetTheatricalRemoteForTests: typeof mod.__resetTheatricalRemoteForTests = () => mod.__resetTheatricalRemoteForTests()

function snapshot(count: number, overrides: Record<string, unknown> = {}) {
  const IT: Record<string, unknown> = {}
  for (let i = 1; i <= count; i++) IT[String(1000 + i)] = { phase: i % 2 ? "inTheaters" : "upcoming", theatrical: "2026-11-25", digital: null }
  return { version: 1, generatedAt: new Date().toISOString(), regions: { IT, US: {} }, ...overrides }
}

const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), { status: 200, ...init })

function mockFetch(impl: () => Promise<Response>) {
  const fn = vi.fn(impl)
  vi.stubGlobal("fetch", fn)
  return fn
}

describe("theatrical remote snapshot", () => {
  beforeEach(async () => {
    vi.stubEnv("PICTORIUM_THEATRICAL_URL", "https://example.test/theatrical.json")
    vi.resetModules()
    mod = await import("@/lib/theatrical-remote")
    __resetTheatricalRemoteForTests()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it("disabled with URL off: never loads, never fetches", async () => {
    vi.stubEnv("PICTORIUM_THEATRICAL_URL", "off")
    vi.resetModules()
    mod = await import("@/lib/theatrical-remote")
    const fetchFn = mockFetch(async () => json(snapshot(30)))
    expect(await refreshTheatricalNow()).toBe(false)
    expect(lookupTheatrical(1001, "IT")).toEqual({ covered: false, entry: null })
    expect(fetchFn).not.toHaveBeenCalled()
    expect(theatricalRuntimeInfo().enabled).toBe(false)
  })

  it("not covered before any load (callers use the live detection)", () => {
    mockFetch(() => new Promise(() => {}))
    expect(lookupTheatrical(1001, "IT")).toEqual({ covered: false, entry: null })
    expect(theatricalRuntimeInfo()).toMatchObject({ source: "bundled", active: false, recordCount: 0, refreshedAt: null })
  })

  it("covered region: listed id returns its entry, absent id returns null entry", async () => {
    mockFetch(async () => json(snapshot(30)))
    expect(await refreshTheatricalNow()).toBe(true)
    expect(lookupTheatrical(1001, "it")).toEqual({
      covered: true,
      entry: { phase: "inTheaters", theatrical: "2026-11-25", digital: null },
    })
    expect(lookupTheatrical(9999, "IT")).toEqual({ covered: true, entry: null })
    // region present in the file but empty is still covered; unknown region is not
    expect(lookupTheatrical(1001, "US")).toEqual({ covered: true, entry: null })
    expect(lookupTheatrical(1001, "JP")).toEqual({ covered: false, entry: null })
  })

  it("coverage: complete region keeps absent = certain negative", async () => {
    mockFetch(async () => json(snapshot(30, { coverage: { IT: { complete: true, truncated: false }, US: { complete: true } } })))
    await refreshTheatricalNow()
    expect(lookupTheatrical(9999, "IT")).toEqual({ covered: true, entry: null })
  })

  it("coverage: truncated region -> absent title is unknown (live detection), present title still positive", async () => {
    mockFetch(async () => json(snapshot(30, { coverage: { IT: { complete: false, truncated: true }, US: { complete: true } } })))
    await refreshTheatricalNow()
    expect(lookupTheatrical(9999, "IT")).toEqual({ covered: false, entry: null })
    expect(lookupTheatrical(1001, "IT")).toMatchObject({ covered: true, entry: { phase: "inTheaters" } })
    expect(lookupTheatrical(9999, "US")).toEqual({ covered: true, entry: null })
  })

  it("coverage: region missing from a present coverage block, or malformed, is never a certain negative", async () => {
    mockFetch(async () => json(snapshot(30, { coverage: { IT: "yes", US: null } })))
    await refreshTheatricalNow()
    expect(lookupTheatrical(9999, "IT")).toEqual({ covered: false, entry: null })
    expect(lookupTheatrical(9999, "US")).toEqual({ covered: false, entry: null })
  })

  it("coverage: absent coverage (older snapshots) keeps the previous behaviour", async () => {
    mockFetch(async () => json(snapshot(30)))
    await refreshTheatricalNow()
    expect(lookupTheatrical(9999, "IT")).toEqual({ covered: true, entry: null })
  })

  it("coverage: a present but malformed block (array, string, number, null) makes every region incomplete", async () => {
    for (const bad of [[1, 2], "yes", 7, null]) {
      __resetTheatricalRemoteForTests()
      mockFetch(async () => json(snapshot(30, { coverage: bad })))
      await refreshTheatricalNow()
      expect(lookupTheatrical(9999, "IT")).toEqual({ covered: false, entry: null })
    }
  })

  it("coverage: contradictory flags never count as complete", async () => {
    mockFetch(async () => json(snapshot(30, { coverage: { IT: { complete: true, truncated: true }, US: { complete: true, errors: 2 } } })))
    await refreshTheatricalNow()
    expect(lookupTheatrical(9999, "IT")).toEqual({ covered: false, entry: null })
    expect(lookupTheatrical(9999, "US")).toEqual({ covered: false, entry: null })
    expect(theatricalRuntimeInfo().incompleteRegions).toEqual(["IT", "US"])
  })

  it("coverage: a region going complete -> truncated between two refreshes flips absent titles to unknown", async () => {
    let body: unknown = snapshot(30, { coverage: { IT: { complete: true } } })
    mockFetch(async () => json(body))
    await refreshTheatricalNow()
    expect(lookupTheatrical(9999, "IT")).toEqual({ covered: true, entry: null })
    body = snapshot(30, { coverage: { IT: { complete: false, truncated: true } } })
    await refreshTheatricalNow()
    expect(lookupTheatrical(9999, "IT")).toEqual({ covered: false, entry: null })
  })

  it("runtime info exposes the snapshot date and counts", async () => {
    const snap = snapshot(30)
    mockFetch(async () => json(snap))
    await refreshTheatricalNow()
    expect(theatricalRuntimeInfo()).toMatchObject({
      enabled: true,
      source: "remote",
      active: true,
      recordCount: 30,
      snapshotDate: snap.generatedAt,
      inTheatersCount: 15,
      upcomingCount: 15,
    })
  })

  it("a stale snapshot (dead daily run) is ignored", async () => {
    const old = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString()
    mockFetch(async () => json(snapshot(30, { generatedAt: old })))
    await refreshTheatricalNow()
    expect(lookupTheatrical(1001, "IT")).toEqual({ covered: false, entry: null })
    expect(theatricalRuntimeInfo().active).toBe(false)
  })

  it("drops invalid entries and rejects bad schema", async () => {
    mockFetch(async () => json(snapshot(30, {
      regions: { IT: { "1": { phase: "bogus" }, abc: { phase: "inTheaters" }, "2": { phase: "upcoming", theatrical: "not-a-date", digital: "2027-01-01" }, ...snapshot(30).regions.IT } },
    })))
    await refreshTheatricalNow()
    expect(lookupTheatrical(1, "IT").entry).toBeNull()
    expect(lookupTheatrical(2, "IT").entry).toEqual({ phase: "upcoming", theatrical: null, digital: "2027-01-01" })

    __resetTheatricalRemoteForTests()
    mockFetch(async () => json(snapshot(30, { version: 2 })))
    expect(await refreshTheatricalNow()).toBe(false)
  })

  it("detectPreDigital: id absent from a truncated region goes through the live detection", async () => {
    mockFetch(async () => json(snapshot(30, { coverage: { IT: { complete: false, truncated: true } } })))
    await refreshTheatricalNow()
    const getReleaseDates = vi.fn(async () => ({ results: [] }))
    vi.doMock("@/lib/tmdb", () => ({ getReleaseDates, getWatchProviders: vi.fn(async () => ({ id: 1, results: {} })) }))
    vi.doMock("@/lib/justwatch", () => ({ hasJWOffers: vi.fn(async () => null) }))
    const { detectPreDigital } = await import("@/lib/pre-digital-detect")
    await detectPreDigital({ tmdbId: 9999, title: "T", theatricalDate: null, regionCode: "IT", timeoutMs: 1000 })
    expect(getReleaseDates).toHaveBeenCalled()
    vi.doUnmock("@/lib/tmdb")
    vi.doUnmock("@/lib/justwatch")
  })

  it("fail-closed: too few entries, bad status, bad JSON and a big shrink keep the previous snapshot", async () => {
    mockFetch(async () => json(snapshot(100)))
    await refreshTheatricalNow()
    for (const bad of [
      () => json(snapshot(5)),
      () => new Response("x", { status: 500 }),
      () => new Response("not json", { status: 200 }),
      () => json(snapshot(30)), // < 50% of 100
    ]) {
      mockFetch(async () => bad())
      expect(await refreshTheatricalNow()).toBe(false)
    }
    expect(theatricalRuntimeInfo().recordCount).toBe(100)
    expect(lookupTheatrical(1001, "IT").covered).toBe(true)
  })
})
