import { describe, it, expect, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import { renderWithCtx } from "@/__tests__/test-utils"
import { AddCatalogStudio } from "@/components/AddCatalogStudio"

describe("AddCatalogStudio", () => {
  it("keeps what was typed while switching tabs and closes on Escape", () => {
    const onClose = vi.fn()
    renderWithCtx(<AddCatalogStudio onClose={onClose} renderPanel={(tab) => <input aria-label={tab} />} />, {})
    fireEvent.change(screen.getByLabelText("top10"), { target: { value: "abc" } })
    const tabs = screen.getByTestId("add-catalog-menu").querySelectorAll("button")
    fireEvent.click(tabs[1])
    expect(screen.getByLabelText("custom")).toBeTruthy()
    fireEvent.click(tabs[0])
    expect((screen.getByLabelText("top10") as HTMLInputElement).value).toBe("abc")
    fireEvent.keyDown(window, { key: "Escape" })
    expect(onClose).toHaveBeenCalled()
  })

  it("closes on a backdrop click, not on a click inside", () => {
    const onClose = vi.fn()
    renderWithCtx(<AddCatalogStudio onClose={onClose} renderPanel={() => <p>panel</p>} />, {})
    fireEvent.click(screen.getByText("panel"))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("dialog"))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
