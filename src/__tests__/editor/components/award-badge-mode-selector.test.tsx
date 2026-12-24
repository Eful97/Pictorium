// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { AwardBadgeModeSelector } from "@/components/ui/AwardBadgeModeSelector"

const t = (k: string) => k
const button = (name: string) => screen.getByRole("button", { name: new RegExp(name) })

describe("AwardBadgeModeSelector", () => {
  afterEach(cleanup)

  it("opens the plate variants from the logo tile and closes on a second press", () => {
    render(<AwardBadgeModeSelector value="logo" onChange={() => {}} t={t} />)
    const logo = button("ui.awardModeLogo")
    expect(logo.getAttribute("aria-expanded")).toBe("false")
    expect(screen.queryByRole("radio")).toBeNull()
    fireEvent.click(logo)
    expect(logo.getAttribute("aria-expanded")).toBe("true")
    expect(screen.getByRole("radio", { name: /ui.awardLogoPlate/ }).getAttribute("aria-checked")).toBe("true")
    fireEvent.click(logo)
    expect(screen.queryByRole("radio")).toBeNull()
  })

  it("picks a variant and restores it when coming back from another mode", () => {
    const onChange = vi.fn()
    const { rerender } = render(<AwardBadgeModeSelector value="logo" onChange={onChange} t={t} />)
    fireEvent.click(button("ui.awardModeLogo"))
    fireEvent.click(screen.getByRole("radio", { name: /ui.awardLogoBare/ }))
    expect(onChange).toHaveBeenLastCalledWith("logo-bare")
    fireEvent.click(button("ui.awardModeBadge"))
    expect(onChange).toHaveBeenLastCalledWith("badge")
    rerender(<AwardBadgeModeSelector value="badge" onChange={onChange} t={t} />)
    fireEvent.click(button("ui.awardModeLogo"))
    expect(onChange).toHaveBeenLastCalledWith("logo-bare")
  })
})
