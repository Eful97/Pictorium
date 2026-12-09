import { describe, expect, it } from "vitest"
import { parseBadgeDragGeometry, resolveFramedFlags } from "@/lib/badge-drag-geometry"

const EXPLICIT_NONE = { network: false, quality: false, separate: false, logo: false, rank: false, extra: false, genre: false }

describe("resolveFramedFlags: server framed bit wins, explicit frame is the legacy fallback", () => {
  it("uses the report bit when present (even when it disagrees with the explicit frame)", () => {
    expect(resolveFramedFlags({ framed: { network: true, quality: true, separate: true, logo: true, rank: true, extra: true, genre: true } }, EXPLICIT_NONE)).toEqual({ network: true, quality: true, separate: true, logo: true, rank: true, extra: true, genre: true })
    expect(resolveFramedFlags({ framed: { network: false, quality: false, separate: false, logo: false, rank: false, extra: false, genre: false } }, { network: true, quality: true, separate: true, logo: true, rank: true, extra: true, genre: true })).toEqual({ network: false, quality: false, separate: false, logo: false, rank: false, extra: false, genre: false })
  })
  it("falls back to the explicit frame when the report has no framed key", () => {
    expect(resolveFramedFlags({}, { network: true, quality: true, separate: false, logo: false, rank: false, extra: false, genre: false })).toEqual({ network: true, quality: true, separate: false, logo: false, rank: false, extra: false, genre: false })
    expect(resolveFramedFlags(null, EXPLICIT_NONE)).toEqual(EXPLICIT_NONE)
  })
})

describe("parseBadgeDragGeometry: framed key is additive", () => {
  const base = {
    canvasW: 500, canvasH: 750,
    families: { quality: { top: 34, left: 24, w: 90, h: 30 } },
    fixedX: {},
  }
  it("parses a valid framed bit", () => {
    const parsed = parseBadgeDragGeometry({ badges: { ...base, framed: { network: false, quality: true } } })
    expect(parsed?.framed).toEqual({ network: false, quality: true, separate: false, logo: false, rank: false, extra: false, genre: false })
  })
  it("omits the key for legacy payloads (no framed block)", () => {
    const parsed = parseBadgeDragGeometry({ badges: base })
    expect(parsed).not.toHaveProperty("framed")
  })
  it("ignores a malformed framed block instead of guessing", () => {
    const parsed = parseBadgeDragGeometry({ badges: { ...base, framed: { quality: 1 } } })
    expect(parsed).not.toHaveProperty("framed")
  })
})
