import { describe, expect, it, vi } from "vitest"
import { fireEvent, screen, within } from "@testing-library/react"
import { CataloghiView } from "@/components/CataloghiView"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("@/lib/http", () => ({ userFetch: vi.fn(async () => new Response("{}")) }))
vi.mock("@/lib/contexts/TranslationContext", async (o) => ({ ...await o<object>(), useT: () => ({ t: (k: string) => k }) }))

const openMenu = () => {
  if (!screen.queryByRole("menu")) fireEvent.click(screen.getByRole("button", { name: "ui.moreActions: ui.catalogsTitle" }))
  return screen.getByRole("menu")
}

describe("menu della pagina Cataloghi", () => {
  it("emoji, riordina e parole stagionali", () => {
    const setCatalogShowEmojis = vi.fn()
    renderWithCtx(<CataloghiView />, { setCatalogShowEmojis })
    fireEvent.click(within(openMenu()).getByRole("menuitemcheckbox", { name: "ui.catalogEmojis" }))
    expect(setCatalogShowEmojis).toHaveBeenCalledWith(false)

    fireEvent.click(within(openMenu()).getByRole("menuitem", { name: "ui.seasonalKeywordsTitle" }))
    expect(screen.getByRole("dialog", { name: "ui.seasonalKeywordsTitle" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "ui.close" }))

    fireEvent.click(within(openMenu()).getByRole("menuitem", { name: "ui.reorder" }))
    expect(screen.getByRole("checkbox", { name: "⛩️ ui.trendingAnime" })).toBeTruthy()
  })

  it("senza nulla da ripristinare non offre ripristini; con modifiche chiede conferma", () => {
    const resetCatalogOrder = vi.fn()
    renderWithCtx(<CataloghiView />, { resetCatalogOrder, catalogOrder: ["pictorium-netflix-movies"] })
    const menu = openMenu()
    expect(within(menu).queryByRole("menuitem", { name: "ui.resetNames" })).toBeNull()
    fireEvent.click(within(menu).getByRole("menuitem", { name: "ui.resetOrder" }))
    expect(resetCatalogOrder).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "ui.confirmRestoreDefaults" }))
    expect(resetCatalogOrder).toHaveBeenCalled()
  })
})
