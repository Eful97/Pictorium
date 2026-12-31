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
      part="backup"
      exportData={exportData}
      importData={importData}
      setSettingsOpen={setSettingsOpen}
    />,
  )
  return { exportData, importData, setSettingsOpen }
}

const includeExport = () => screen.getByRole("checkbox", { name: /^ui\.backupIncludePersonalKeys/ })
const keySwitches = () => ({
  importBox: screen.getByRole("switch", { name: "ui.backupImportPersonalKeys" }),
  overwriteBox: screen.getByRole("switch", { name: "ui.backupOverwritePersonalKeys" }),
})

const backupFile = (body: unknown) =>
  new File([typeof body === "string" ? body : JSON.stringify(body)], "b.json", { type: "application/json" })
const WITH_KEYS = { schemaVersion: 2, local: { personalKeys: { tmdb: "test" } } }
async function choose(body: unknown) {
  fireEvent.change(screen.getByTestId("backup-file"), { target: { files: [backupFile(body)] } })
  await screen.findByText("b.json")
}

const section = (key: string) => screen.getByRole("checkbox", { name: new RegExp(`^${key.replace(".", "\.")}`) })

describe("DataPanel personal keys opt-ins", () => {
  it("all OFF by default, overwrite disabled", async () => {
    renderDataPanel()
    expect(includeExport()).not.toBeChecked()
    expect(screen.getByText(t("ui.backupKeysPlaintextWarn"))).toBeInTheDocument()
    await choose(WITH_KEYS)
    const { importBox, overwriteBox } = keySwitches()
    expect(importBox).not.toBeChecked()
    expect(overwriteBox).not.toBeChecked()
    expect(overwriteBox).toBeDisabled()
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
    fireEvent.click(includeExport())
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
    fireEvent.click(section("ui.myPosters"))
    fireEvent.click(section("ui.orderingsNav"))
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
      fireEvent.click(section(key))
    }
    const btn = screen.getByText(t("ui.exportJson")).closest("button") as HTMLButtonElement
    expect(btn).toBeDisabled()
    expect(screen.getByText(t("ui.backupNothingSelected"))).toBeInTheDocument()
    fireEvent.click(btn)
    expect(exportData).not.toHaveBeenCalled()
  })

  it("import waits for confirmation, then sends the file and flags", async () => {
    const importData = vi.fn()
    const setSettingsOpen = vi.fn()
    renderDataPanel({ importData, setSettingsOpen })
    await choose(WITH_KEYS)
    expect(importData).not.toHaveBeenCalled()
    fireEvent.click(keySwitches().importBox)
    fireEvent.click(keySwitches().overwriteBox)
    fireEvent.click(screen.getByRole("button", { name: "ui.backupImport" }))
    expect(importData).toHaveBeenCalledWith({ file: expect.any(File), importPersonalKeys: true, overwritePersonalKeys: true })
    expect(setSettingsOpen).toHaveBeenCalledWith(false)
  })

  it("an unreadable file cannot be imported", async () => {
    renderDataPanel()
    await choose("not json")
    expect(screen.getByRole("alert")).toHaveTextContent("ui.importError")
    expect(screen.queryByRole("button", { name: "ui.backupImport" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "ui.cancel" }))
    expect(screen.getByRole("button", { name: "ui.settingsChooseFile" })).toBeInTheDocument()
  })

  it("a dropped file is previewed, key switches only when it has keys", async () => {
    renderDataPanel()
    fireEvent.drop(screen.getByTestId("backup-restore"), {
      dataTransfer: { files: [backupFile({ schemaVersion: 2, defaults: { region: "IT" } })] },
    })
    await screen.findByText("b.json")
    expect(screen.queryByRole("switch")).toBeNull()
  })

  it("overwrite enables with import and resets when import is unchecked", async () => {
    renderDataPanel()
    await choose(WITH_KEYS)
    const { importBox, overwriteBox } = keySwitches()
    fireEvent.click(importBox)
    expect(overwriteBox).not.toBeDisabled()
    fireEvent.click(overwriteBox)
    expect(overwriteBox).toBeChecked()
    fireEvent.click(importBox)
    expect(overwriteBox).not.toBeChecked()
    expect(overwriteBox).toBeDisabled()
  })
})
