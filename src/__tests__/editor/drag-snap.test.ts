import { describe, expect, it } from "vitest"
import { dragGridLinePcts, effectiveSnapThreshold } from "@/lib/drag-snap"
import { computeBadgeDragSnap, type BadgeDragGeometry } from "@/lib/badge-drag-geometry"

describe("grid snapping on the live drag path (computeBadgeDragSnap)", () => {
  // Isolated genre box: no centre/other-badge target nearby, only grid lines.
  const loose: BadgeDragGeometry = {
    canvasW: 500,
    canvasH: 750,
    kind: null,
    layout: "fallback",
    boxes: { genre: { top: 700, left: 160, w: 40, h: 30 } },
    fixedX: {},
    items: [],
  }
  const base = { geometry: loose, family: "genre" as const, box: loose.boxes.genre!, delta: { x: 5, y: 0 } }

  it("grid ON snaps the leading edge onto the left third line (166.67)", () => {
    const snap = computeBadgeDragSnap({ ...base, threshold: 6, grid: true })
    expect(snap.delta.x).toBeCloseTo(500 / 3 - 160, 5)
  })

  it("grid OFF keeps the raw delta", () => {
    expect(computeBadgeDragSnap({ ...base, threshold: 6 }).delta.x).toBe(5)
  })

  it("Alt (threshold 0) disables grid snapping too", () => {
    const snap = computeBadgeDragSnap({ ...base, threshold: effectiveSnapThreshold(6, true), grid: true })
    expect(snap.delta.x).toBe(5)
  })
})

describe("effectiveSnapThreshold (Alt bypass)", () => {
  it("keeps the threshold normally", () => {
    expect(effectiveSnapThreshold(4.5, false)).toBe(4.5)
  })

  it("returns 0 while Alt is held (snapping off)", () => {
    expect(effectiveSnapThreshold(4.5, true)).toBe(0)
  })
})

describe("dragGridLinePcts", () => {
  it("is a uniform grid whose gaps are all equal, and includes the centre and both thirds", () => {
    const pcts = dragGridLinePcts()
    // Spaziatura uniforme: ogni salto tra linee consecutive è identico.
    const gaps = pcts.slice(1).map((v, i) => v - pcts[i])
    const first = gaps[0]
    for (const g of gaps) expect(g).toBeCloseTo(first, 9)
    // Centro e terzi cadono ESATTAMENTE sulle linee (nessuna linea extra).
    expect(pcts).toContainEqual(expect.closeTo(100 / 3, 6))
    expect(pcts).toContainEqual(expect.closeTo(200 / 3, 6))
    expect(pcts).toContainEqual(expect.closeTo(50, 9))
    expect([...pcts]).toEqual([...pcts].sort((a, b) => a - b))
  })
})
