import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { SettingsSearch } from "@/components/settings/SettingsSearch"

vi.mock("@/lib/contexts/TranslationContext", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/contexts/TranslationContext")>(),
  useT: () => ({ t: (key: string) => key }),
}))

/** Single active control: the input is a combobox owning the listbox. */
function searchInput(): HTMLInputElement {
  return screen.getByRole("combobox", { name: "ui.settingsSearchPlaceholder" }) as HTMLInputElement
}

// `t(key)` returns the key, so queries match keys.
describe("SettingsSearch", () => {
  it("jumps to the tab that owns the matched control", () => {
    const onPick = vi.fn()
    render(<SettingsSearch onPick={onPick} tabLabel={(tab) => `tab:${tab}`} />)
    fireEvent.change(searchInput(), { target: { value: "uppercaseTop" } })
    fireEvent.click(screen.getByRole("option", { name: /ui\.uppercaseTop/ }))
    expect(onPick).toHaveBeenCalledWith("poster", "ui.uppercaseTop")
  })

  it("shows an empty state and nothing for a blank query", () => {
    render(<SettingsSearch onPick={vi.fn()} tabLabel={() => ""} />)
    expect(screen.queryByRole("listbox")).toBeNull()
    fireEvent.change(searchInput(), { target: { value: "zzzz" } })
    expect(screen.getByText("ui.settingsSearchEmpty")).toBeInTheDocument()
  })

  it("Enter opens the highlighted option and the arrows move it", () => {
    const onPick = vi.fn()
    render(<SettingsSearch onPick={onPick} tabLabel={() => ""} />)
    const input = searchInput()
    // Two entries in the index start with "ui.badge": the arrows must switch
    // the active option without leaving the input (combobox pattern).
    fireEvent.change(input, { target: { value: "badge" } })
    const options = screen.getAllByRole("option")
    expect(options.length).toBeGreaterThan(1)
    expect(input).toHaveAttribute("aria-activedescendant", options[0].closest("li")!.id)
    fireEvent.keyDown(input, { key: "ArrowDown" })
    expect(input).toHaveAttribute("aria-activedescendant", options[1].closest("li")!.id)
    fireEvent.keyDown(input, { key: "Enter" })
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(input).toHaveValue("")
  })

  it("prefers prefix matches over substring matches", () => {
    render(<SettingsSearch onPick={vi.fn()} tabLabel={() => ""} />)
    // "ui.region" starts with the query; a longer label only contains it.
    fireEvent.change(searchInput(), { target: { value: "ui.region" } })
    const options = screen.getAllByRole("option")
    expect(options[0].textContent).toContain("ui.region")
  })
})
