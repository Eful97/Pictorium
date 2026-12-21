import { describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import { DataPanel } from "@/components/settings/DataPanel"
import { renderWithCtx } from "@/__tests__/test-utils"
import { t } from "@/lib/i18n"

function renderDataPanel(overrides: {
  exportData?: (opts?: unknown) => void
  importData?: (opts?: unknown) => void
  setSettingsOpen?: (v: boolean) => void
} = {}) {
  const exportData = overrides.exportData ?? vi.fn()
  const importData = overrides.importData ?? vi.fn()
  const setSettingsOpen = overrides.setSettingsOpen ?? vi.fn()
  renderWithCtx(
    <DataPanel
      active
      exportData={exportData}
      importData={importData}
      setSettingsOpen={setSettingsOpen}
    />,
  )
  return { exportData, importData, setSettingsOpen }
}

function checkboxes() {
  const includeExport = screen.getByRole("checkbox", { name: t("ui.backupIncludePersonalKeys") })
  const importBox = screen.getByRole("checkbox", { name: t("ui.backupImportPersonalKeys") })
  const overwriteBox = screen.getByRole("checkbox", { name: t("ui.backupOverwritePersonalKeys") })
  return { includeExport, importBox, overwriteBox }
}

describe("DataPanel personal keys opt-ins", () => {
  it("all OFF by default, overwrite disabled", () => {
    renderDataPanel()
    const { includeExport, importBox, overwriteBox } = checkboxes()
    expect(includeExport).not.toBeChecked()
    expect(importBox).not.toBeChecked()
    expect(overwriteBox).not.toBeChecked()
    expect(overwriteBox).toBeDisabled()
    expect(screen.getByText(t("ui.backupKeysPlaintextWarn"))).toBeInTheDocument()
  })

  it("export passes the opt-in snapshot and closes settings", () => {
    const exportData = vi.fn()
    const setSettingsOpen = vi.fn()
    renderDataPanel({ exportData, setSettingsOpen })
    // Default: explicit false.
    fireEvent.click(screen.getByText(t("ui.exportJson")))
    expect(exportData).toHaveBeenCalledWith(expect.objectContaining({ includePersonalKeys: false }))
    expect(setSettingsOpen).toHaveBeenCalledWith(false)
    // Opt-in.
    fireEvent.click(checkboxes().includeExport)
    fireEvent.click(screen.getByText(t("ui.exportJson")))
    expect(exportData).toHaveBeenLastCalledWith(expect.objectContaining({ includePersonalKeys: true }))
  })

  it("export passes the chosen sections (all on by default)", () => {
    const exportData = vi.fn()
    renderDataPanel({ exportData })
    fireEvent.click(screen.getByText(t("ui.exportJson")))
    expect(exportData).toHaveBeenLastCalledWith({
      includePersonalKeys: false,
      sections: { settings: true, catalogs: true, posters: true, thumbnails: true, orderings: true, plots: true },
    })
    fireEvent.click(screen.getByRole("checkbox", { name: t("ui.myPosters") }))
    fireEvent.click(screen.getByRole("checkbox", { name: t("ui.orderingsNav") }))
    fireEvent.click(screen.getByText(t("ui.exportJson")))
    expect(exportData).toHaveBeenLastCalledWith({
      includePersonalKeys: false,
      sections: { settings: true, catalogs: true, posters: false, thumbnails: true, orderings: false, plots: true },
    })
  })

  it("disables export when no section is selected", () => {
    const exportData = vi.fn()
    renderDataPanel({ exportData })
    for (const key of ["ui.settingsGlobal", "ui.catalogs", "ui.myPosters", "ui.thumbnailsNav", "ui.orderingsNav", "ui.plotsMode"]) {
      fireEvent.click(screen.getByRole("checkbox", { name: t(key) }))
    }
    const btn = screen.getByText(t("ui.exportJson")).closest("button") as HTMLButtonElement
    expect(btn).toBeDisabled()
    expect(screen.getByText(t("ui.backupNothingSelected"))).toBeInTheDocument()
    fireEvent.click(btn)
    expect(exportData).not.toHaveBeenCalled()
  })

  it("import passes the flags snapshot and closes settings", () => {
    const importData = vi.fn()
    const setSettingsOpen = vi.fn()
    renderDataPanel({ importData, setSettingsOpen })
    fireEvent.click(screen.getByText(t("ui.importJson")))
    expect(importData).toHaveBeenCalledWith({ importPersonalKeys: false, overwritePersonalKeys: false })
    fireEvent.click(checkboxes().importBox)
    fireEvent.click(checkboxes().overwriteBox)
    fireEvent.click(screen.getByText(t("ui.importJson")))
    expect(importData).toHaveBeenLastCalledWith({ importPersonalKeys: true, overwritePersonalKeys: true })
    expect(setSettingsOpen).toHaveBeenCalledWith(false)
  })

  it("overwrite enables with import and resets when import is unchecked", () => {
    renderDataPanel()
    const { importBox, overwriteBox } = checkboxes()
    expect(overwriteBox).toBeDisabled()
    fireEvent.click(importBox)
    expect(screen.getByRole("checkbox", { name: t("ui.backupOverwritePersonalKeys") })).not.toBeDisabled()
    fireEvent.click(screen.getByRole("checkbox", { name: t("ui.backupOverwritePersonalKeys") }))
    expect(screen.getByRole("checkbox", { name: t("ui.backupOverwritePersonalKeys") })).toBeChecked()
    // Unchecking import resets overwrite to false and disables it.
    fireEvent.click(importBox)
    const reset = screen.getByRole("checkbox", { name: t("ui.backupOverwritePersonalKeys") })
    expect(reset).not.toBeChecked()
    expect(reset).toBeDisabled()
  })
})
