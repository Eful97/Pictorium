/**
 * Badge offset ranges shared by the per-title editor and the
 * Vertical/Horizontal defaults panels: full canvas crossing via drag.
 *
 * - Helper `getBadgeOffsetRange`: portrait X ±500 / Y ±750, landscape
 *   X ±768 / Y ±432; numeric edit ±2000 (server contract); fail-closed
 *   fallback to portrait for garbage/null shapes. Portrait constants mirror
 *   the canonical `STD_W`/`STD_H` (checked below); the helper itself never
 *   imports sharp/image-utils (client bundle guard, checked below).
 * - `TransformControls` (per-title), `TransformPanel` (defaults Verticale)
 *   and `LandscapeDefaultsSection` (defaults Orizzontale): all 5 offset
 *   families (top/genre/quality/separate/network) plus the default logo
 *   offsets use those ranges with pixel step; the `number` top X slider
 *   keeps showing the effective value (stored + baseline -20) and converts
 *   edits back to the stored adjustment; mount performs no writes.
 *   Per-title film-logo dynamic bounds are unchanged; scale/gradient
 *   sliders and existing disabled/hint constraints are untouched.
 */
import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { createElement, type ReactNode } from "react"
import { fireEvent, screen } from "@testing-library/react"
import { BadgePartPage } from "@/components/edit-view/BadgesTool"
import { renderWithCtx } from "@/__tests__/test-utils"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import {
  BADGE_OFFSET_NUMERIC_LIMIT,
  PORTRAIT_OFFSET_CANVAS_H,
  PORTRAIT_OFFSET_CANVAS_W,
  getBadgeOffsetRange,
} from "@/lib/badge-offset-ranges"
import { LAND_H, LAND_W } from "@/lib/constants"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

function seedDefaults(obj: Record<string, unknown>) {
  localStorage.setItem("badgeDefaults", JSON.stringify(obj))
}

function renderWithProbe(ui: ReactNode) {
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  const view = renderWithCtx(
    createElement("div", null, ui, createElement(Probe)),
  )
  return { view, ctx: () => ctx as PosterEditorCtx }
}

const ALL_ON = {
  globalBadges: true,
  rankingBadges: true,
  badgeRating: true,
  separateRatings: true,
  badgeQuality: true,
  networkLogo: true,
  // Quality offsets carry portrait defaults (-10/+15): pin explicit zeros so
  // the mount assertion below proves read-only mapping, not default values.
  qualityBadgeOffsetX: 0,
  qualityBadgeOffsetY: 0,
}

const FAMILIES = ["ranking", "labels", "genre", "quality", "ratings", "network"] as const

function renderPage(part: (typeof FAMILIES)[number]) {
  const page = renderWithProbe(createElement(BadgePartPage, { part, onLayout: () => {} }))
  fireEvent.click(screen.getByRole("button", { name: "ui.settingsPrecise" }))
  return page
}

const slider = (name: string) => screen.getByRole("slider", { name }) as HTMLInputElement
const bounds = (name: string) => [slider(name).min, slider(name).max, slider(name).getAttribute("step")]

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })))
})

describe("getBadgeOffsetRange", () => {
  it("portrait: X ±500, Y ±750, numeric ±2000", () => {
    expect(PORTRAIT_OFFSET_CANVAS_W).toBe(500)
    expect(PORTRAIT_OFFSET_CANVAS_H).toBe(750)
    expect(BADGE_OFFSET_NUMERIC_LIMIT).toBe(2000)
    expect(getBadgeOffsetRange("poster", "x")).toEqual({
      min: -500,
      max: 500,
      boundsMin: -2000,
      boundsMax: 2000,
    })
    expect(getBadgeOffsetRange("poster", "y")).toEqual({
      min: -750,
      max: 750,
      boundsMin: -2000,
      boundsMax: 2000,
    })
  })

  it("landscape: X ±768, Y ±432, numeric ±2000", () => {
    expect(LAND_W).toBe(768)
    expect(LAND_H).toBe(432)
    expect(getBadgeOffsetRange("landscape", "x")).toEqual({
      min: -768,
      max: 768,
      boundsMin: -2000,
      boundsMax: 2000,
    })
    expect(getBadgeOffsetRange("landscape", "y")).toEqual({
      min: -432,
      max: 432,
      boundsMin: -2000,
      boundsMax: 2000,
    })
  })

  it("fail-closed: garbage/null shapes fall back to portrait", () => {
    for (const shape of [undefined, null, "", "garbage", "LANDSCAPE"]) {
      expect(getBadgeOffsetRange(shape, "x")).toEqual(
        getBadgeOffsetRange("poster", "x"),
      )
      expect(getBadgeOffsetRange(shape, "y")).toEqual(
        getBadgeOffsetRange("poster", "y"),
      )
    }
  })
})

describe("badge pages: portrait offset ranges", () => {
  it.each(FAMILIES)("%s drags a full canvas crossing with pixel step", (part) => {
    seedDefaults(ALL_ON)
    const { ctx } = renderPage(part)
    // No step attribute: native pixel step.
    expect(bounds("ui.settingsMoveX")).toEqual(["-500", "500", null])
    expect(bounds("ui.settingsMoveY")).toEqual(["-750", "750", null])
    // Mount is read-only: no stored offset is rewritten.
    for (const key of ["topBadge", "genreBadge", "qualityBadge", "separateBadge"] as const) {
      expect(ctx()[`${key}OffsetX`]).toBe(0)
      expect(ctx()[`${key}OffsetY`]).toBe(0)
    }
    expect(ctx().networkLogoOffsetX).toBe(0)
    expect(ctx().networkLogoOffsetY).toBe(0)
  })
})

describe("badge pages: landscape offset ranges", () => {
  it.each(FAMILIES)("%s drags a full 16:9 canvas crossing", (part) => {
    seedDefaults({ ...ALL_ON, posterShape: "landscape" })
    renderPage(part)
    expect(bounds("ui.settingsMoveX")).toEqual(["-768", "768", null])
    expect(bounds("ui.settingsMoveY")).toEqual(["-432", "432", null])
  })
})

describe("ranking page: X with number baseline", () => {
  it("shows the effective value on the shifted range, edit stores the adjustment", () => {
    seedDefaults({ ...ALL_ON, rankingBadgeStyle: "number" })
    const { ctx } = renderPage("ranking")
    expect(bounds("ui.settingsMoveX")).toEqual(["-520", "480", null])
    expect(slider("ui.settingsMoveX").value).toBe("-20")
    expect(ctx().topBadgeOffsetX).toBe(0)
    fireEvent.change(slider("ui.settingsMoveX"), { target: { value: "-10" } })
    expect(ctx().topBadgeOffsetX).toBe(10)
  })

  it("numeric edit clamps to the shifted ±2000 contract (raw stays in contract)", () => {
    seedDefaults({ ...ALL_ON, rankingBadgeStyle: "number" })
    const { ctx } = renderPage("ranking")
    const editor = screen.getByRole("textbox", { name: "ui.settingsMoveX" })
    fireEvent.focus(editor)
    fireEvent.change(editor, { target: { value: "5000" } })
    fireEvent.blur(editor)
    // Displayed 1980 = raw 2000 (contract edge), never beyond.
    expect(ctx().topBadgeOffsetX).toBe(2000)
  })
})

describe("canonical portrait dims (no sharp in client bundle)", () => {
  it("helper portrait constants mirror STD_W/STD_H", async () => {
    // Canonical import lives in the test only: the helper itself must stay
    // sharp-free (guard below) since image-utils pulls sharp into the bundle.
    const { STD_W, STD_H } = await import("@/lib/image-utils")
    expect(PORTRAIT_OFFSET_CANVAS_W).toBe(STD_W)
    expect(PORTRAIT_OFFSET_CANVAS_H).toBe(STD_H)
  })

  it("helper module never imports sharp/image-utils", () => {
    // Static-import guard (comments may name the modules): no import
    // statement may pull sharp or image-utils into the client bundle.
    const src = readFileSync("src/lib/badge-offset-ranges.ts", "utf8")
    expect(src).not.toMatch(/^\s*import[^;]*sharp/m)
    expect(src).not.toMatch(/from\s+["'][^"']*image-utils["']/)
  })
})
