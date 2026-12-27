/**
 * UI della scala voti separati: visibilità gated, interazione, reset.
 *
 * La scala vive nella pagina Ratings dell'editor: visibile solo con voti
 * separati attivi (globalBadges + badgeRating + separateRatings).
 *
 * La scala mostrata è RELATIVA (100 = resa standard raw 130, solo
 * presentazione): i raw persistiti non migrano mai (`separateBadgeScaleToUI` /
 * `uiToSeparateBadgeScale` in badge-styles.ts).
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, within } from "@testing-library/react"
import { BadgePartPage } from "@/components/edit-view/BadgesTool"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

function seedDefaults(obj: Record<string, unknown>) {
  localStorage.setItem("badgeDefaults", JSON.stringify(obj))
}

const SEP_ON = {
  globalBadges: true,
  badgeRating: true,
  separateRatings: true,
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })))
})

/** Ratings page of the open title; X/Y sit behind "precise". */
function RatingsPage() {
  return <BadgePartPage part="ratings" onLayout={() => {}} />
}

function sepCardControls() {
  const card = screen.getByTestId("editor-badge-placement")
  const precise = within(card).queryByRole("button", { name: "ui.settingsPrecise" })
  if (precise) fireEvent.click(precise)
  return card
}

describe("ratings page: separate scale", () => {
  it("nascosta di default (separati OFF)", () => {
    renderWithCtx(<RatingsPage />)
    expect(screen.queryByTestId("editor-badge-placement")).not.toBeInTheDocument()
  })

  it("nascosta con badgeRating OFF anche se separati ON", () => {
    seedDefaults({ ...SEP_ON, badgeRating: false })
    renderWithCtx(<RatingsPage />)
    expect(screen.queryByTestId("editor-badge-placement")).not.toBeInTheDocument()
  })

  it("default UI 100 (raw 130) senza valore salvato", () => {
    seedDefaults({ ...SEP_ON })
    renderWithCtx(<RatingsPage />)
    const slider = within(sepCardControls()).getByRole("slider", { name: "ui.scale" })
    expect(slider.getAttribute("aria-valuetext")).toBe("100%")
  })

  it("visibile con valore live quando i separati sono attivi (raw 130 → UI 100)", () => {
    seedDefaults({ ...SEP_ON, separateBadgeScale: 130 })
    renderWithCtx(<RatingsPage />)
    const slider = within(sepCardControls()).getByRole("slider", { name: "ui.scale" })
    expect(slider.getAttribute("aria-valuetext")).toBe("100%")
  })

  it("raw 100 storico si mostra come UI 77", () => {
    seedDefaults({ ...SEP_ON, separateBadgeScale: 100 })
    renderWithCtx(<RatingsPage />)
    const slider = within(sepCardControls()).getByRole("slider", { name: "ui.scale" })
    expect(slider.getAttribute("aria-valuetext")).toBe("77%")
  })

  it("trascinare lo slider aggiorna il valore (preview segue lo stato)", () => {
    seedDefaults({ ...SEP_ON, separateBadgeScale: 100 })
    renderWithCtx(<RatingsPage />)
    const slider = within(sepCardControls()).getByRole("slider", { name: "ui.scale" })
    expect(slider.getAttribute("aria-valuetext")).toBe("77%")
    fireEvent.change(slider, { target: { value: "150" } })
    expect(slider.getAttribute("aria-valuetext")).toBe("150%")
  })

  it("reset e doppio click tornano al default (raw 100 → UI 77)", () => {
    seedDefaults({ ...SEP_ON, separateBadgeScale: 150, defaultSeparateBadgeScale: 100 })
    renderWithCtx(<RatingsPage />)
    const card = sepCardControls()
    const slider = within(card).getByRole("slider", { name: "ui.scale" })
    expect(slider.getAttribute("aria-valuetext")).toBe("115%")
    fireEvent.click(within(card).getByRole("button", { name: "ui.settingsResetPlacement" }))
    expect(slider.getAttribute("aria-valuetext")).toBe("77%")
    fireEvent.change(slider, { target: { value: "140" } })
    expect(slider.getAttribute("aria-valuetext")).toBe("140%")
    fireEvent.doubleClick(slider)
    expect(slider.getAttribute("aria-valuetext")).toBe("77%")
  })
})
