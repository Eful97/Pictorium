import { describe, expect, it } from "vitest"
import { unwrapPosterId } from "@/lib/poster-id-unwrap"

describe("unwrapPosterId", () => {
  it.each([
    "tt0121955",
    "603",
    "tmdb:2190",
    "tvdb:81189",
    "tvdbc:81189",
    "kitsu:7442",
    "anilist:101922",
    "mal:5114",
    "anidb:4563",
    "garbage",
    "",
  ])("leaves %j unchanged", (id) => {
    expect(unwrapPosterId(id)).toBe(id)
  })

  it.each([
    ["upnext_tt0121955_trakt123", "tt0121955"],
    ["mdblist_upnext_tmdb:2190_S1E1", "tmdb:2190"],
    ["simkl_upnext_tt0121955_S1E1", "tt0121955"],
    ["pmdb_resume_tmdb:2190_S1E1", "tmdb:2190"],
    ["pmdb_resume_tmdb:2190_", "tmdb:2190"],
    ["unwatched_tt0121955", "tt0121955"],
    ["unwatched_kitsu:7442", "kitsu:7442"],
  ])("unwraps synthetic row id %j", (id, expected) => {
    expect(unwrapPosterId(id)).toBe(expected)
  })

  it.each([
    ["tt0121955:1:2", "tt0121955"],
    ["had:episode:tt13491734:6:6", "tt13491734"],
    ["tt0121955/1/2", "tt0121955"],
  ])("extracts the single embedded IMDb id from %j", (id, expected) => {
    expect(unwrapPosterId(id)).toBe(expected)
  })

  it.each([
    "tt0121955:tt0944947",
    "tt0121955_tt0944947_x",
    "tmdb:2190:1:2",
    "kitsu:7442:3",
    "tvdb:81189:tt0121955",
    "upnext_garbage_x",
    "unwatched_notanid",
    "some:addon:1234",
    "tt12345678901",
  ])("fails closed for %j", (id) => {
    expect(unwrapPosterId(id)).toBe(id)
  })

  it("ignores ids longer than the raw cap", () => {
    const long = `tt0121955:${"1:".repeat(80)}`
    expect(long.length).toBeGreaterThan(128)
    expect(unwrapPosterId(long)).toBe(long)
  })

  it("only ever returns the input or a plain own-id shape", () => {
    for (const id of ["upnext_tt0121955_x", "tt0121955:1:2", "x:tt0121955", "unwatched_mal:5114"]) {
      const out = unwrapPosterId(id)
      expect(out === id || /^(?:tt\d{1,10}|(?:tmdb|tvdbc?|kitsu|anilist|mal|anidb):\d{1,10})$/.test(out)).toBe(true)
    }
  })

  it("does not unwrap an id that merely contains tt inside a word", () => {
    expect(unwrapPosterId("matt0121955")).toBe("matt0121955")
  })
})
