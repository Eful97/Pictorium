import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, within } from "@testing-library/react"
import { toast } from "sonner"
import { CataloghiView } from "@/components/CataloghiView"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), warning: vi.fn(), success: vi.fn() }), Toaster: () => null }))
vi.mock("@/lib/http", () => ({ userFetch: vi.fn(async () => new Response("{}")) }))
vi.mock("@/lib/contexts/TranslationContext", async (o) => ({ ...await o<object>(), useT: () => ({ t: (k: string) => k }) }))

const ROW = "🇮🇹 Top 20 Italia"
const MOVIES = "pictorium-jw-movies"
const SERIES = "pictorium-jw-series"

const row = (name = ROW) => screen.getByRole("article", { name })
const openMenu = (name = ROW) => fireEvent.click(within(row(name)).getByRole("button", { name: `ui.moreActions: ${name}` }))
const choose = (label: string) => fireEvent.click(within(screen.getByRole("menu")).getByText(label))

beforeEach(() => vi.mocked(toast).mockClear())

describe("comandi sulla riga del catalogo", () => {
  it("l'interruttore spegne Film e Serie insieme e Annulla li riaccende", () => {
    const toggleBuiltinCatalog = vi.fn()
    renderWithCtx(<CataloghiView />, { toggleBuiltinCatalog })
    fireEvent.click(within(row()).getByRole("switch", { name: `${ROW} — Stremio` }))
    expect(toggleBuiltinCatalog.mock.calls.map((c) => c[0])).toEqual([MOVIES, SERIES])

    const [, options] = vi.mocked(toast).mock.calls[0] as unknown as [string, { action: { onClick: () => void } }]
    act(() => options.action.onClick())
    expect(toggleBuiltinCatalog).toHaveBeenCalledTimes(4)
  })

  it("home e formato valgono per entrambi; se diversi il menu lo dice e non cambia nulla", () => {
    const toggleCatalogHome = vi.fn()
    const setCatalogShape = vi.fn()
    renderWithCtx(<CataloghiView />, {
      homeDisabledCatalogIds: [SERIES],
      catalogShapes: { [MOVIES]: "landscape" },
      toggleCatalogHome,
      setCatalogShape,
    })
    openMenu()
    const menu = screen.getByRole("menu")
    expect(within(menu).getByRole("menuitemcheckbox", { name: "ui.showInHome" }).getAttribute("aria-checked")).toBe("mixed")
    expect(within(menu).getByText("ui.homeDiffers")).toBeTruthy()
    expect(within(menu).getByText("ui.shapeDiffers")).toBeTruthy()
    expect(toggleCatalogHome).not.toHaveBeenCalled()
    expect(setCatalogShape).not.toHaveBeenCalled()

    choose("ui.showInHome")
    expect(toggleCatalogHome.mock.calls).toEqual([[SERIES]])
    choose("ui.posterShapePortrait")
    expect(setCatalogShape.mock.calls).toEqual([[MOVIES, "poster"], [SERIES, "poster"]])
  })

  it("rinomina con il suffisso per voce e non salva un nome confermato senza modifiche", () => {
    const renameCatalog = vi.fn()
    renderWithCtx(<CataloghiView />, { renameCatalog })
    openMenu()
    choose("ui.renameCatalog")
    fireEvent.submit(screen.getByRole("textbox", { name: "ui.renameCatalog" }).closest("form")!)
    expect(renameCatalog).not.toHaveBeenCalled()

    openMenu()
    choose("ui.renameCatalog")
    const input = screen.getByRole("textbox", { name: "ui.renameCatalog" })
    fireEvent.change(input, { target: { value: "Classifiche" } })
    fireEvent.submit(input.closest("form")!)
    expect(renameCatalog.mock.calls).toEqual([[MOVIES, "Classifiche — Film"], [SERIES, "Classifiche — Serie TV"]])
  })

  it("Separa mostra due righe senza salvare nulla, Unisci le ricompone", () => {
    const setCatalogOrder = vi.fn()
    renderWithCtx(<CataloghiView />, { setCatalogOrder })
    openMenu()
    choose("ui.splitRow")
    const movies = "🇮🇹 Top 20 Italia — Film"
    expect(screen.queryByRole("article", { name: ROW })).toBeNull()
    openMenu(movies)
    choose("ui.mergeRow")
    expect(row()).toBeTruthy()
    expect(setCatalogOrder).not.toHaveBeenCalled()
  })

  it("menu da tastiera: Escape chiude e il focus torna al pulsante; i Top 20 non si eliminano", () => {
    renderWithCtx(<CataloghiView />)
    openMenu()
    const menu = screen.getByRole("menu")
    expect(document.activeElement).toBe(within(menu).getByRole("menuitem", { name: "ui.renameCatalog" }))
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
    expect(document.activeElement).not.toBe(within(menu).getByRole("menuitem", { name: "ui.renameCatalog" }))
    expect(within(menu).queryByText("ui.deleteCatalog")).toBeNull()
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(screen.queryByRole("menu")).toBeNull()
    expect(document.activeElement).toBe(within(row()).getByRole("button", { name: `ui.moreActions: ${ROW}` }))
  })

  it("eliminare un catalogo personale chiede conferma", () => {
    const removeCustomCatalog = vi.fn()
    renderWithCtx(<CataloghiView />, {
      removeCustomCatalog,
      customCatalogs: [{ id: "mine", name: "Mine", type: "movie", url: "https://lists.example.com/x" }],
    })
    openMenu("Mine")
    choose("ui.deleteCatalog")
    expect(removeCustomCatalog).not.toHaveBeenCalled()
    choose("ui.confirmDeleteCatalog")
    expect(removeCustomCatalog).toHaveBeenCalledWith("mine")
  })

  it("un catalogo spento si riaccende da Non attivi", () => {
    const toggleBuiltinCatalog = vi.fn()
    renderWithCtx(<CataloghiView />, { disabledCatalogIds: [MOVIES], toggleBuiltinCatalog })
    fireEvent.click(screen.getByRole("button", { name: /ui\.catalogsInactive/ }))
    fireEvent.click(screen.getByRole("switch", { name: "🇮🇹 Top 20 Italia — Film — Stremio" }))
    expect(toggleBuiltinCatalog).toHaveBeenCalledWith(MOVIES)
  })
})

describe("layout dei poster per catalogo", () => {
  it("il sotto-elenco assegna il layout a Film e Serie, con il ritorno al menu", () => {
    const setCatalogLayout = vi.fn()
    renderWithCtx(<CataloghiView />, { setCatalogLayout })
    openMenu()
    choose("ui.catalogLayout")
    choose("ui.posterLayoutAlbo")
    expect(setCatalogLayout.mock.calls).toEqual([[MOVIES, "albo"], [SERIES, "albo"]])

    choose("ui.back")
    expect(within(screen.getByRole("menu")).getByText("ui.renameCatalog")).toBeTruthy()
  })
})
