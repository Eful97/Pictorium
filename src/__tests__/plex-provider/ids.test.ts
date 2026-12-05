import { describe, expect, it } from "vitest"
import {
  buildGuid,
  episodeRatingKey,
  movieRatingKey,
  parseExternalGuid,
  parseExternalIdFromPath,
  parseOwnGuid,
  parseRatingKey,
  ratingKeyMatchesKind,
  ratingKeyOf,
  seasonRatingKey,
  showRatingKey,
  PLEX_PROVIDER_IDENTIFIER,
} from "@/lib/plex-provider/ids"

describe("plex provider identifiers", () => {
  it("uses the custom agent prefix and only [a-zA-Z0-9.] after it", () => {
    for (const id of Object.values(PLEX_PROVIDER_IDENTIFIER)) {
      expect(id.startsWith("tv.plex.agents.custom.")).toBe(true)
      expect(id).toMatch(/^[a-zA-Z0-9.]+$/)
    }
  })

  it("keeps the public identifiers stable", () => {
    // Plex stores these in the library database: changing them orphans every match.
    expect(PLEX_PROVIDER_IDENTIFIER).toEqual({
      movie: "tv.plex.agents.custom.pictorium.movie",
      tv: "tv.plex.agents.custom.pictorium.tv",
    })
  })
})

describe("rating keys", () => {
  it("round-trips every type", () => {
    for (const key of [movieRatingKey(550), showRatingKey(1399), seasonRatingKey(1399, 0), episodeRatingKey(1399, 2, 7)]) {
      const parsed = parseRatingKey(key)
      expect(parsed).not.toBeNull()
      expect(ratingKeyOf(parsed!)).toBe(key)
      expect(key).toMatch(/^[a-zA-Z0-9_-]+$/)
    }
  })

  it("rejects foreign, malformed and out-of-range keys", () => {
    for (const bad of [
      "", "550", "tmdb-movie", "tmdb-movie-0", "tmdb-movie-abc", "tmdb-movie-550-1", "plex-movie-550",
      "tmdb-season-1399", "tmdb-episode-1399-1-0", "tmdb-episode-1399-1", "tmdb-movie-999999999",
      "tmdb-movie-../550", "TMDB-MOVIE-550", "tmdb-movie-1e3", `tmdb-movie-${"1".repeat(80)}`,
    ]) {
      expect(parseRatingKey(bad), bad).toBeNull()
    }
  })

  it("binds keys to their provider kind", () => {
    expect(ratingKeyMatchesKind(parseRatingKey(movieRatingKey(1))!, "movie")).toBe(true)
    expect(ratingKeyMatchesKind(parseRatingKey(movieRatingKey(1))!, "tv")).toBe(false)
    expect(ratingKeyMatchesKind(parseRatingKey(showRatingKey(1))!, "movie")).toBe(false)
    expect(ratingKeyMatchesKind(parseRatingKey(episodeRatingKey(1, 1, 1))!, "tv")).toBe(true)
  })
})

describe("guids", () => {
  it("builds and parses our own guids", () => {
    const guid = buildGuid("tv", "season", seasonRatingKey(1399, 3))
    expect(guid).toBe("tv.plex.agents.custom.pictorium.tv://season/tmdb-season-1399-3")
    expect(parseOwnGuid(guid, "tv")).toEqual({ type: "season", tmdbId: 1399, season: 3 })
    expect(parseOwnGuid(guid, "movie")).toBeNull()
    // Type segment must agree with the rating key.
    expect(parseOwnGuid("tv.plex.agents.custom.pictorium.tv://show/tmdb-season-1399-3", "tv")).toBeNull()
  })

  it("parses external guids", () => {
    expect(parseExternalGuid("tmdb://550")).toEqual({ source: "tmdb", id: 550 })
    expect(parseExternalGuid("imdb://tt0137523")).toEqual({ source: "imdb", id: "tt0137523" })
    expect(parseExternalGuid("tvdb://81189")).toEqual({ source: "tvdb", id: 81189 })
    expect(parseExternalGuid("plex://movie/5d776")).toBeNull()
    expect(parseExternalGuid("imdb://550")).toBeNull()
    expect(parseExternalGuid("tmdb://550/../1")).toBeNull()
  })

  it("reads id tags from file and folder names", () => {
    expect(parseExternalIdFromPath("/Movies/Fight Club (1999) {imdb-tt0137523}/x.mkv")).toEqual({ source: "imdb", id: "tt0137523" })
    expect(parseExternalIdFromPath("/Movies/Fight Club (1999) {imdb-tt0137523} {tmdb-550}/x.mkv")).toEqual({ source: "tmdb", id: 550 })
    expect(parseExternalIdFromPath("/TV/Breaking Bad [tvdbid-81189]/S01E01.mkv")).toEqual({ source: "tvdb", id: 81189 })
    expect(parseExternalIdFromPath("/Movies/Fight Club (1999)/x.mkv")).toBeNull()
    expect(parseExternalIdFromPath(undefined)).toBeNull()
  })
})
