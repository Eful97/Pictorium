/**
 * UI: le posizioni "Sopra il logo" / "Sotto il logo" compaiono solo per i badge
 * che possono agganciarsi al logo (non con `autoOnly`).
 */
import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import { PlacementGroup } from "@/components/settings/PlacementGroup"

vi.mock("@/lib/contexts/TranslationContext", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/contexts/TranslationContext")>()),
  useT: () => ({ t: (k: string) => k }),
}))

const noop = () => {}
const group = (anchor: string, onAnchor: () => void, autoOnly: boolean) =>
  createElement(PlacementGroup, {
    anchorLabel: "ui.networkLogoPosition", anchor, onAnchor, autoOnly, sized: false,
    scale: 100, onScale: noop, x: 0, y: 0, onX: noop, onY: noop, shape: "portrait", onResetOne: noop, onReset: noop,
  })

describe("PlacementGroup: posizioni relative al logo", () => {
  it("con autoOnly: nessun bottone sopra/sotto il logo", () => {
    render(group("auto", vi.fn(), true))
    expect(screen.queryByRole("button", { name: "ui.anchorAboveLogo" })).toBeNull()
    expect(screen.queryByRole("button", { name: "ui.anchorBelowLogo" })).toBeNull()
    expect(screen.getAllByRole("button")).toHaveLength(10)
  })

  it("senza autoOnly: due bottoni in più, click = above/below", () => {
    const onChange = vi.fn()
    render(group("below", onChange, false))
    expect(screen.getByRole("button", { name: "ui.anchorBelowLogo" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("button", { name: "ui.anchorAboveLogo" })).toHaveAttribute("aria-pressed", "false")
    fireEvent.click(screen.getByRole("button", { name: "ui.anchorAboveLogo" }))
    expect(onChange).toHaveBeenLastCalledWith("above")
    fireEvent.click(screen.getByRole("button", { name: "ui.anchorBR" }))
    expect(onChange).toHaveBeenLastCalledWith("br")
  })
})
