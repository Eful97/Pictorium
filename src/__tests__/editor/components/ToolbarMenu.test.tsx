import { describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import { ToolbarMenu } from "@/components/ToolbarMenu"
import { renderWithCtx } from "@/__tests__/test-utils"

function setup(disabled = false) {
  const first = vi.fn()
  renderWithCtx(
    <ToolbarMenu disabled={disabled} triggerClassName="" testId="more" items={[
      { key: "a", label: "Alpha", icon: null, onSelect: first },
      { key: "b", label: "Beta", icon: null, onSelect: vi.fn() },
    ]}>x</ToolbarMenu>,
  )
  const trigger = screen.getByTestId("more")
  fireEvent.click(trigger)
  return { trigger, first }
}

describe("ToolbarMenu", () => {
  it("opens on the first item and moves with the arrows", () => {
    setup()
    const alpha = screen.getByRole("button", { name: "Alpha" })
    expect(alpha).toHaveFocus()
    fireEvent.keyDown(alpha, { key: "ArrowDown" })
    expect(screen.getByRole("button", { name: "Beta" })).toHaveFocus()
  })

  it("closes on Escape and returns focus to the trigger", () => {
    const { trigger } = setup()
    fireEvent.keyDown(document, { key: "Escape" })
    expect(screen.queryByRole("button", { name: "Alpha" })).toBeNull()
    expect(trigger).toHaveFocus()
  })

  it("closes on an outside press", () => {
    setup()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole("button", { name: "Alpha" })).toBeNull()
  })

  it("focuses the trigger before running the chosen action", () => {
    const { trigger, first } = setup()
    first.mockImplementation(() => expect(document.activeElement).toBe(trigger))
    fireEvent.click(screen.getByRole("button", { name: "Alpha" }))
    expect(first).toHaveBeenCalledOnce()
    expect(screen.queryByRole("button", { name: "Alpha" })).toBeNull()
  })

  it("locked: items disabled, theme still reachable", () => {
    setup(true)
    expect(screen.getByRole("button", { name: "Alpha" })).toBeDisabled()
    expect(screen.getAllByRole("radio")).toHaveLength(3)
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeEnabled()
  })
})
