import { describe, expect, it } from "vitest"
import { resolveBadgePlacement } from "@/lib/poster-badge-placement"
import { parseBadgeFrame } from "@/lib/badge-frame"

// Stessa correzione per-item: con cornice qualità (bitmap senza correzione)
// e senza (bitmap con correzione) la chiave di cache del gruppo DEVE differire.
const corr = { "quality:tier": { scale: 100, offsetX: 0, offsetY: 60 } }

/** Test shim: le chiavi flat `networkFrame`/`qualityFrame` diventano la mappa `frames` (absent = none). */
function withFrameMap(o: Record<string, unknown>): Record<string, unknown> {
  const { networkFrame, qualityFrame, ...rest } = o
  const frames: Record<string, unknown> = {}
  if (networkFrame) frames.network = networkFrame
  if (qualityFrame) frames.quality = qualityFrame
  return { ...rest, frames }
}

function place(extra: Record<string, unknown>) {
  return resolveBadgePlacement({
    topBadge: null, animeRankResult: null, rankingBadgeStyle: "default", extraBadgeStyle: "default",
    extraBadgeScale: 100, topBadgeScale: 100, extraBadgeOffsetX: 0, topBadgeOffsetX: 0, extraBadgeOffsetY: 0, topBadgeOffsetY: 0,
    badgeQuality: true, quality: "4K", shape: "poster",
    ...extra,
    input: withFrameMap({ ...(extra.input as object) }),
  } as never)
}

describe("quality group cache key follows the rendered corrections (#1)", () => {
  it("framed and unframed renders of the same corrections never share a key", () => {
    const unframed = place({ badgeItemTransforms: corr, input: { qualityFrame: null } })
    const framed = place({ badgeItemTransforms: corr, input: { qualityFrame: parseBadgeFrame("60,600,880,80") } })
    expect(unframed.qualityBadgeKey).not.toBe(framed.qualityBadgeKey)
    expect(framed.qualityBadgeKey).toContain("items0")
    expect(unframed.qualityBadgeKey).not.toContain("items0")
  })
})
