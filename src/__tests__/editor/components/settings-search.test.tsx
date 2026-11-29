import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { SettingsSearch } from "@/components/settings/SettingsSearch"

vi.mock("@/lib/contexts/TranslationContext", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/contexts/TranslationContext")>(),
  useT: () => ({ t: (key: string) => key }),
}))

// `t(key)` returns the key, so queries match keys.
describe("SettingsSearch", () => {
  it("jumps to the tab that owns the matched control", () => {
    const onPick = vi.fn()
    render(<SettingsSearch onPick={onPick} tabLabel={(tab) => `tab:${tab}`} />)
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "uppercaseTop" } })
    fireEvent.click(screen.getByRole("button", { name: /ui\.uppercaseTop/ }))
    expect(onPick).toHaveBeenCalledWith("information")
  })

  it("shows an empty state and nothing for a blank query", () => {
    render(<SettingsSearch onPick={vi.fn()} tabLabel={() => ""} />)
    expect(screen.queryByRole("listbox")).toBeNull()
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzzz" } })
    expect(screen.getByText("ui.settingsSearchEmpty")).toBeInTheDocument()
  })
})
