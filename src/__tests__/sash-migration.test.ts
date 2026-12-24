import { describe, expect, it } from "vitest"
import { DEFAULT_SASH_ORDER, type SashBucket } from "@/lib/badge-priority"
import { sanitizeDisabledContentTags } from "@/lib/content-tags"
import { migrateRetiredSashSwitches as migrate } from "@/lib/sash-migration"

const full = [...DEFAULT_SASH_ORDER]
const without = (...b: SashBucket[]) => full.filter((x) => !b.includes(x))
const NEW_TAGS = ["newMovie", "newSeries", "justAdded", "newSeason", "nextEpisode"]

describe("migrateRetiredSashSwitches", () => {
  it("leaves the default configuration alone", () => {
    expect(migrate(full, null, [])).toEqual({ flat: full, landscape: null, tags: [] })
  })
  it("turns a category that is off everywhere into disabled tags", () => {
    expect(migrate(without("upcoming"), null, ["award"])).toEqual({ flat: full, landscape: null, tags: ["award", "upcoming"] })
    const both = migrate(without("new"), without("new"), [])
    expect(both).toEqual({ flat: full, landscape: full, tags: NEW_TAGS })
    expect(sanitizeDisabledContentTags(both.tags)).toEqual(NEW_TAGS)
  })
  it("brings back a category that is off in one shape only", () => {
    expect(migrate(without("new"), full, [])).toEqual({ flat: full, landscape: full, tags: [] })
    expect(migrate(full, without("new"), [])).toEqual({ flat: full, landscape: full, tags: [] })
  })
  it("never re-enables extras hidden by the master", () => {
    expect(migrate(["rank"], null, [])).toEqual({ flat: ["rank"], landscape: null, tags: [] })
    expect(migrate([], [], [])).toEqual({ flat: [], landscape: [], tags: [] })
    expect(migrate(["rank"], without("new"), [])).toEqual({ flat: ["rank"], landscape: full, tags: NEW_TAGS })
  })
  it("keeps a custom order and is idempotent", () => {
    const once = migrate(["extra", "award", "rank", "new"], null, [])
    expect(once.flat.filter((b) => b !== "upcoming")).toEqual(["extra", "award", "rank", "new"])
    expect(migrate(once.flat, once.landscape, once.tags)).toEqual(once)
  })
})
