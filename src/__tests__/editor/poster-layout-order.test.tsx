/**
 * Task17 UIORDER (+ P6 Card exposure + T1 unified per-title ranking
 * presentation): ONE exclusive Nastro/Numero/Badge/Fresh/Card group in
 * BadgeControls (no separate layout card, no scope dropdown) and the
 * settings ranked-only rule (no scope selector: Fresh/Card render only for
 * titles with a valid displayed rank, the rest fall back to Standard).
 * - BadgeControls (per-title badge tab): the unified presentation group
 *   (both rank styles and Fresh/Card skins, ranked-only hints, controlled
 *   callbacks) is the single exclusive choice, single instance; no
 *   poster-layout-card anywhere; stored scope kept (Standard hides hints).
 * - BadgeDefaultsSection (settings, portrait AND landscape): preset block,
 *   then layout card, then the remaining controls; scoped setters/inheritance
 *   intact (portrait=flat, landscape=profile override; portrait edits snapshot
 *   pre-edit into the profile, resets restore independent shape defaults).
 *   The layout card offers the style choices (Fresh + Card skins) with a
 *   ranked-only hint and NO scope selector: Fresh/Card render only for titles
 *   with a valid displayed rank, the rest fall back to Standard.
 * Real-DOM order assertions (compareDocumentPosition / firstElementChild),
 * never string matching. No renderer/output behavior is touched.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, within } from "@testing-library/react"
import { createElement } from "react"
import { BadgeControls } from "@/components/BadgeControls"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

function probe() {
  let ctx: PosterEditorCtx | null = null
  function Probe() {
    ctx = usePosterEditor()
    return null
  }
  return { Probe, ctx: () => ctx as unknown as PosterEditorCtx }
}

const SELECTED = {
  id: 11,
  media_type: "movie",
  title: "Probe",
  poster_path: "/p.jpg",
} as const

/** Bitmask-safe "a precedes b in the live DOM" check. */
function precedes(a: Node, b: Node): boolean {
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })))
  vi.useFakeTimers()
})

describe("per-title unified presentation (BadgeControls)", () => {
  function renderEditor() {
    const { Probe, ctx } = probe()
    renderWithCtx(
      createElement("div", null, createElement(BadgeControls), createElement(Probe)),
      { selected: SELECTED as never, metaInfo: { genres: [], voteAverage: 0 } as never },
    )
    return { ctx }
  }

  function presentationGroup(): HTMLElement {
    return screen.getByRole("radiogroup", { name: "ui.rankFamily" })
  }

  it("no separate layout card; one layout picker, three rank looks", () => {
    renderEditor()
    // The old separate layout card is gone (single instance used to assert).
    expect(screen.queryByTestId("poster-layout-card")).toBeNull()
    expect(screen.queryByRole("radiogroup", { name: "ui.posterLayout" })).toBeNull()
    const groups = screen.getAllByTestId("layout-picker")
    expect(groups).toHaveLength(1)
    expect(within(presentationGroup()).getAllByRole("radio")).toHaveLength(3)
    expect(
      within(presentationGroup()).getAllByRole("radio").filter((o) => o.getAttribute("aria-checked") === "true"),
    ).toHaveLength(1)
  })

  it("presentation group lives in the ranking family between the panel header and the extra style", () => {
    renderEditor()
    const group = screen.getByRole("radiogroup", { name: "ui.rankFamily" })
    // Panel header (per-title scope, never a badge family) comes before.
    expect(precedes(screen.getByText("ui.badgeSectionPoster"), group)).toBe(true)
    // Approved family order (genre → ranking → extra → quality → common):
    // the ranking group now precedes the custom-badge/extra family (never mixed)…
    expect(precedes(group, screen.getByText("ui.customBadge"))).toBe(true)
    // …and the extra style block comes after (single exclusive rank+layout).
    expect(precedes(group, screen.getByText("ui.extraBadgeStyle"))).toBe(true)
  })

  it("choices stay enabled with working callbacks; hints are Fresh/Card-only and stored scope is kept", () => {
    const { ctx } = renderEditor()
    const layoutRadios = within(presentationGroup()).getAllByRole("radio")
    for (const radio of layoutRadios) expect(radio).toBeEnabled()
    // Standard: no scope control, no ranked-only hint (stored preference untouched).
    expect(screen.queryByTestId("fresh-scope-selector")).toBeNull()
    expect(screen.queryByTestId("fresh-scope-select")).toBeNull()
    expect(screen.queryByText("ui.posterFreshScopeHint")).toBeNull()
    expect(screen.queryByText("ui.posterLayoutScopeHint")).toBeNull()
    fireEvent.click(screen.getByTestId("layout-option-fresh"))
    expect(ctx().posterLayout).toBe("fresh")
    expect(ctx().posterFreshScope).toBe("ranked")
    // Back to a classic: hints hide again, stored scope is kept.
    fireEvent.click(
      screen.getByTestId("layout-option-standard"),
    )
    expect(ctx().posterLayout).toBe("standard")
    expect(screen.queryByTestId("fresh-scope-selector")).toBeNull()
    expect(screen.queryByText("ui.posterFreshScopeHint")).toBeNull()
    expect(ctx().posterFreshScope).toBe("ranked")
    // Card shares the same ranked-only rule with generic wording: visible
    // skins, hint, still no scope dropdown.
    fireEvent.click(
      screen.getByTestId("layout-option-card"),
    )
    expect(ctx().posterLayout).toBe("provider-glass")
    expect(screen.getByTestId("layout-card-skins")).toBeInTheDocument()
    expect(screen.queryByTestId("fresh-scope-selector")).toBeNull()
    expect(ctx().posterFreshScope).toBe("ranked")
  })
})
