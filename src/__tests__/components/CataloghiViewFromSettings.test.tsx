import { describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import { CataloghiView } from "@/components/CataloghiView"
import { requestCatalogReorder } from "@/components/catalogs/reorder-request"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("@/lib/contexts/TranslationContext", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/contexts/TranslationContext")>()),
  useT: () => ({ t: (key: string) => key, lang: "it" }),
}))

describe("pagina Cataloghi: funzioni ereditate dal vecchio gestore", () => {
  it("la richiesta dalle impostazioni apre Riordina, e una sola volta", () => {
    requestCatalogReorder()
    const view = renderWithCtx(<CataloghiView />)
    expect(screen.getByRole("button", { name: "ui.done" })).toBeTruthy()
    view.unmount()
    renderWithCtx(<CataloghiView />)
    expect(screen.queryByRole("button", { name: "ui.done" })).toBeNull()
  })

  it("un catalogo personale spento si elimina da Non attivi, con conferma", () => {
    const removeCustomCatalog = vi.fn()
    renderWithCtx(<CataloghiView />, {
      customCatalogs: [{ id: "x", name: "Lista spenta", type: "movie", url: "https://mdblist.com/lists/a/b", enabled: false }],
      removeCustomCatalog,
    })
    fireEvent.click(screen.getByRole("button", { name: /ui.catalogsInactive/ }))
    fireEvent.click(screen.getByRole("button", { name: "ui.moreActions: Lista spenta" }))
    fireEvent.click(screen.getByRole("menuitem", { name: "ui.deleteCatalog" }))
    expect(removeCustomCatalog).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("menuitem", { name: "ui.confirmDeleteCatalog" }))
    expect(removeCustomCatalog).toHaveBeenCalled()
  })
})
