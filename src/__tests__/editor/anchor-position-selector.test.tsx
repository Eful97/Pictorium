import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { PlacementGroup } from "@/components/settings/PlacementGroup"

vi.mock("@/lib/contexts/TranslationContext", () => ({
  useT: () => ({ t: (k: string) => k }),
}))

const LABELS = ["TL", "TC", "TR", "ML", "MC", "MR", "BL", "BC", "BR"].map((p) => `ui.anchor${p}`)
const noop = () => {}

function renderSel(value: string, onChange = vi.fn()) {
  render(
    <PlacementGroup anchorLabel="ui.logoAnchor" anchor={value} onAnchor={onChange} autoOnly sized={false}
      scale={100} onScale={noop} x={0} y={0} onX={noop} onY={noop} shape="portrait" onResetOne={noop} onReset={noop} />,
  )
  return onChange
}

const button = (name: string) => screen.getByRole("button", { name })

describe("anchor grid of the placement group", () => {
  it("renders Auto plus the 9 fixed positions", () => {
    renderSel("auto")
    for (const name of ["ui.auto", ...LABELS]) expect(button(name)).toBeInTheDocument()
    expect(screen.getAllByRole("button")).toHaveLength(10)
  })

  it("presses the button matching the value", () => {
    renderSel("mc")
    expect(button("ui.anchorMC")).toHaveAttribute("aria-pressed", "true")
    expect(button("ui.anchorTL")).toHaveAttribute("aria-pressed", "false")
    expect(button("ui.auto")).toHaveAttribute("aria-pressed", "false")
  })

  it("presses Auto for auto", () => {
    renderSel("auto")
    expect(button("ui.auto")).toHaveAttribute("aria-pressed", "true")
  })

  it("presses nothing for the legacy top value", () => {
    renderSel("top")
    for (const name of ["ui.auto", ...LABELS]) expect(button(name)).toHaveAttribute("aria-pressed", "false")
  })

  it("calls onChange with the clicked position and with auto", () => {
    const onChange = renderSel("auto")
    fireEvent.click(button("ui.anchorBR"))
    expect(onChange).toHaveBeenLastCalledWith("br")
    fireEvent.click(button("ui.auto"))
    expect(onChange).toHaveBeenLastCalledWith("auto")
  })
})
