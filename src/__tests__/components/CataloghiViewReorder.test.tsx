import { describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import { CataloghiView } from "@/components/CataloghiView"
import { moveKeys, reorderedIds } from "@/lib/catalog-reorder"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("@/lib/http", () => ({ userFetch: vi.fn(async () => new Response("{}")) }))
vi.mock("@/lib/contexts/TranslationContext", async (o) => ({ ...await o<object>(), useT: () => ({ t: (k: string) => k }) }))

const TOP = "🇮🇹 Top 20 Italia"
const NETFLIX = "🔴 Netflix"

const open = (overrides?: Parameters<typeof renderWithCtx>[1]) => {
  const setCatalogOrder = vi.fn()
  renderWithCtx(<CataloghiView />, { setCatalogOrder, ...overrides })
  fireEvent.click(screen.getByRole("button", { name: "ui.reorder" }))
  return setCatalogOrder
}
const press = (label: string, name: string) => fireEvent.click(screen.getByRole("button", { name: `${label}: ${name}` }))
const saved = (mock: ReturnType<typeof vi.fn>) => mock.mock.calls.at(-1)![0] as string[]

describe("moveKeys e reorderedIds", () => {
  const keys = ["a", "b", "c", "d"]
  it("sposta una scelta multipla restando compatta", () => {
    expect(moveKeys(keys, new Set(["b", "c"]), "up")).toEqual(["b", "c", "a", "d"])
    expect(moveKeys(keys, new Set(["a", "b"]), "up")).toEqual(keys)
    expect(moveKeys(keys, new Set(["a", "c"]), "bottom")).toEqual(["b", "d", "a", "c"])
    expect(moveKeys(keys, new Set(["d"]), "top")).toEqual(["d", "a", "b", "c"])
    expect(moveKeys(keys, new Set(["a"]), { to: 2 })).toEqual(["b", "c", "a", "d"])
    expect(moveKeys(keys, new Set(["d"]), { to: 1 })).toEqual(["a", "d", "b", "c"])
    expect(moveKeys(keys, new Set(["a", "b"]), { to: 1 })).toEqual(keys)
  })
  it("le voci non mostrate restano al loro posto e la coppia non si scambia", () => {
    expect(reorderedIds(["s", "m", "off", "x"], [["x"], ["m", "s"]])).toEqual(["x", "s", "off", "m"])
  })
})

describe("modalità Riordina", () => {
  it("una riga unita sposta insieme Film e Serie", () => {
    const setCatalogOrder = open()
    press("ui.moveDown", TOP)
    const ids = saved(setCatalogOrder)
    expect(ids.indexOf("pictorium-jw-series")).toBe(ids.indexOf("pictorium-jw-movies") + 1)
    expect(ids.indexOf("pictorium-netflix-movies")).toBeLessThan(ids.indexOf("pictorium-jw-movies"))
  })

  it("tastiera sulla maniglia e spostamento di più righe scelte", () => {
    const setCatalogOrder = open()
    fireEvent.keyDown(screen.getByRole("button", { name: `ui.dragOne: ${NETFLIX}` }), { key: "ArrowUp" })
    expect(saved(setCatalogOrder)[0]).toBe("pictorium-netflix-movies")
    fireEvent.click(screen.getByRole("checkbox", { name: NETFLIX }))
    fireEvent.click(screen.getByRole("checkbox", { name: "🏰 Disney+" }))
    fireEvent.click(screen.getByRole("button", { name: "ui.moveTop" }))
    expect(saved(setCatalogOrder).slice(0, 4)).toEqual([
      "pictorium-netflix-movies", "pictorium-netflix-series", "pictorium-disney-movies", "pictorium-disney-series",
    ])
  })

  it("gli anime restano in fondo finché non li si sposta", () => {
    const setCatalogOrder = open()
    press("ui.moveBottom", TOP)
    expect(saved(setCatalogOrder).slice(-2).every((id) => id.startsWith("pictorium-anime"))).toBe(true)
    expect(saved(setCatalogOrder)).not.toContain("pictorium-anime-free")

    press("ui.moveTop", "⛩️ ui.trendingAnime")
    expect(saved(setCatalogOrder)[0]).toMatch(/^pictorium-anime/)
    expect(saved(setCatalogOrder)).toContain("pictorium-anime-free")
  })

  it("eliminazione di gruppo con conferma; Fatto torna alla pagina", () => {
    const removeCustomCatalogs = vi.fn()
    const removeCustomCatalog = vi.fn()
    open({ removeCustomCatalog, removeCustomCatalogs, customCatalogs: [{ id: "mine", name: "Mine", type: "movie", url: "https://lists.example.com/x" }] })
    fireEvent.click(screen.getByRole("checkbox", { name: "Mine" }))
    fireEvent.click(screen.getByRole("button", { name: /ui\.deleteSelected/ }))
    expect(removeCustomCatalog).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "ui.confirmDeleteCatalog" }))
    expect(removeCustomCatalog).toHaveBeenCalledWith("mine")

    fireEvent.click(screen.getByRole("button", { name: "ui.done" }))
    expect(screen.getByRole("article", { name: TOP })).toBeTruthy()
  })
})
