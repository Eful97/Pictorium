import { describe, expect, it } from "vitest"
import {
  ALL_BACKUP_SECTIONS,
  buildBackupPayload,
  mergeMappingsForImport,
  sliceMappings,
  type BackupSections,
} from "@/lib/backup-sections"
import type { Mapping } from "@/lib/types"

const only = (k: keyof BackupSections): BackupSections => ({
  settings: false, catalogs: false, posters: false, thumbnails: false, orderings: false, plots: false, [k]: true,
})

const full = {
  tmdbId: 1, mediaType: "tv", title: "Full", posterPath: "/p.jpg", updatedAt: "2026-01-01",
  episodeThumbnailStills: { "1:1": "/a.jpg" }, thumbnailRotation: true, episodeGroupId: "g1",
} as unknown as Mapping
const settingsOnly = {
  tmdbId: 2, mediaType: "tv", title: "NoPoster", posterPath: "", updatedAt: "2026-01-02",
  episodeGroupId: "g2",
} as unknown as Mapping
const plain = { tmdbId: 3, mediaType: "movie", title: "Plain", posterPath: "/q.jpg", updatedAt: "2026-01-03" } as unknown as Mapping
const all = [full, settingsOnly, plain]

describe("sliceMappings", () => {
  it("posters only: poster records without thumbnail/ordering fields", () => {
    const out = sliceMappings(all, only("posters")) as unknown as Record<string, unknown>[]
    expect(out.map((m) => m.tmdbId)).toEqual([1, 3])
    expect(out[0]).not.toHaveProperty("episodeThumbnailStills")
    expect(out[0]).not.toHaveProperty("thumbnailRotation")
    expect(out[0]).not.toHaveProperty("episodeGroupId")
    expect(out[0].posterPath).toBe("/p.jpg")
  })

  it("thumbnails only: minimal records, never a posterPath", () => {
    const out = sliceMappings(all, only("thumbnails")) as unknown as Record<string, unknown>[]
    expect(out).toHaveLength(1)
    expect(out[0]).toEqual({
      tmdbId: 1, mediaType: "tv", title: "Full", updatedAt: "2026-01-01",
      episodeThumbnailStills: { "1:1": "/a.jpg" }, thumbnailRotation: true,
    })
  })

  it("orderings only: includes titles without a poster", () => {
    const out = sliceMappings(all, only("orderings")) as unknown as Record<string, unknown>[]
    expect(out.map((m) => [m.tmdbId, m.episodeGroupId])).toEqual([[1, "g1"], [2, "g2"]])
    expect(out.every((m) => !("posterPath" in m))).toBe(true)
  })

  it("posters + thumbnails keeps thumbnails on poster records but drops orderings", () => {
    const out = sliceMappings(all, { ...only("posters"), thumbnails: true }) as unknown as Record<string, unknown>[]
    expect(out[0]).toHaveProperty("episodeThumbnailStills")
    expect(out[0]).not.toHaveProperty("episodeGroupId")
  })
})

describe("buildBackupPayload", () => {
  const server = {
    schemaVersion: 2, exportedAt: "x", appVersion: "v", scope: null,
    mappings: all, aliases: [{ imdbId: "tt1" }], defaults: { a: 1 }, presets: [],
  }
  const local = { lang: "it", catalogs: { order: [] }, collections: [], personalKeys: { tmdb: "k" } }

  it("settings only: defaults + non-catalog local, no mappings/aliases", () => {
    const p = buildBackupPayload(server, local, only("settings"))!
    expect(p.defaults).toEqual({ a: 1 })
    expect(p.mappings).toBeUndefined()
    expect(p.aliases).toBeUndefined()
    expect(p.local).toEqual({ lang: "it", personalKeys: { tmdb: "k" } })
  })

  it("catalogs only: only catalog local entries", () => {
    const p = buildBackupPayload(server, { lang: "it", catalogs: { order: [] } }, only("catalogs"))!
    expect(p.local).toEqual({ catalogs: { order: [] } })
    expect(p.defaults).toBeUndefined()
  })

  it("posters bring the aliases along", () => {
    const p = buildBackupPayload(server, {}, only("posters"))!
    expect(p.aliases).toEqual([{ imdbId: "tt1" }])
  })

  it("returns null when nothing would be exported", () => {
    expect(buildBackupPayload({ ...server, mappings: [plain] }, {}, only("thumbnails"))).toBeNull()
    expect(buildBackupPayload(server, {}, only("catalogs"))).toBeNull()
  })

  it("all sections keeps a complete file", () => {
    const p = buildBackupPayload(server, local, ALL_BACKUP_SECTIONS)!
    expect((p.mappings as unknown[]).length).toBe(3)
    expect(p.defaults).toBeDefined()
    expect(p.local).toBeDefined()
  })
})

describe("mergeMappingsForImport", () => {
  it("thumbnail-only record keeps the local poster", () => {
    const file = [{ tmdbId: 1, mediaType: "tv", title: "Full", updatedAt: "n", thumbnailRotation: false }]
    const [m] = mergeMappingsForImport(file, [full]) as Record<string, unknown>[]
    expect(m.posterPath).toBe("/p.jpg")
    expect(m.thumbnailRotation).toBe(false)
    expect(m.episodeGroupId).toBe("g1")
  })

  it("poster-only record keeps local thumbnails", () => {
    const file = [{ tmdbId: 1, mediaType: "tv", title: "Full", posterPath: "/new.jpg" }]
    const [m] = mergeMappingsForImport(file, [full]) as Record<string, unknown>[]
    expect(m.posterPath).toBe("/new.jpg")
    expect(m.episodeThumbnailStills).toEqual({ "1:1": "/a.jpg" })
  })

  it("unknown title without poster becomes a settings-only record", () => {
    const file = [{ tmdbId: 9, mediaType: "tv", title: "New", episodeGroupId: "g" }]
    const [m] = mergeMappingsForImport(file, []) as Record<string, unknown>[]
    expect(m.posterPath).toBe("")
    expect(m.episodeGroupId).toBe("g")
  })

  it("unknown title with poster is left as is", () => {
    const file = [{ tmdbId: 9, mediaType: "tv", title: "New", posterPath: "/z.jpg" }]
    expect(mergeMappingsForImport(file, [])).toEqual(file)
  })
})

describe("customPlot in the plots section", () => {
  const plotOnly = {
    tmdbId: 9, mediaType: "movie", title: "OnlyPlot", posterPath: "", updatedAt: "2026-01-09",
    customPlot: "La mia trama",
  } as unknown as Mapping

  it("exports a plot-only record as a minimal record with the plots section", () => {
    const out = sliceMappings([plotOnly], only("plots")) as unknown as Record<string, unknown>[]
    expect(out).toEqual([{ tmdbId: 9, mediaType: "movie", title: "OnlyPlot", updatedAt: "2026-01-09", customPlot: "La mia trama" }])
  })

  it("does not export it when plots is off", () => {
    expect(sliceMappings([plotOnly], only("posters"))).toEqual([])
    expect(sliceMappings([plotOnly], only("thumbnails"))).toEqual([])
  })

  it("poster records drop the plot unless plots is selected", () => {
    const withPoster = { ...plotOnly, posterPath: "/p.jpg" } as unknown as Mapping
    const out = sliceMappings([withPoster], only("posters")) as unknown as Record<string, unknown>[]
    expect(out[0]).not.toHaveProperty("customPlot")
    const both = sliceMappings([withPoster], { ...only("posters"), plots: true }) as unknown as Record<string, unknown>[]
    expect(both[0].customPlot).toBe("La mia trama")
  })
})
