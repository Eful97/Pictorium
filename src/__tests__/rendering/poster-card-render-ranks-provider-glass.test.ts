import { describe, it } from "vitest"
import { assertRanksComplete, inputs } from "@/__tests__/helpers/card-render-fixtures"

// One skin per file (split out of poster-card-render.test.ts): each full
// 1..20 rank scan takes ~25s, and Vitest shards balance by file.

describe("poster card render (isolated shared compositor)", () => {
  it("provider-glass: ranks 1..20 show complete unoccluded glyphs with margins (measured final pixels)", async () => {
    const c = await inputs()
    await assertRanksComplete("provider-glass", c)
  }, 180000)
})
