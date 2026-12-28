import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { CatalogRow, type CatalogRowSlot } from "@/components/catalogs/CatalogRow"

vi.mock("@/lib/contexts/TranslationContext", () => ({
  useT: () => ({ t: (key: string) => key, lang: "it" }),
}))

const movie: CatalogRowSlot = {
  key: "movie",
  status: "ready",
  items: [{ id: 1, media_type: "movie", title: "Dune", poster_path: "/dune.jpg" }],
  source: <span>JustWatch</span>,
}
const series: CatalogRowSlot = {
  key: "series",
  status: "ready",
  items: [{ id: 2, media_type: "tv", title: "Dark", poster_path: "/dark.jpg" }],
  source: <span>FlixPatrol</span>,
}

function renderRow(slots: CatalogRowSlot[], savedKeys?: Set<string>) {
  const props = { onOpenGrid: vi.fn(), onItemClick: vi.fn(), onRetry: vi.fn() }
  const view = render(<CatalogRow name="Top" slots={slots} savedKeys={savedKeys} {...props} />)
  return { ...props, ...view }
}

describe("CatalogRow", () => {
  it("Film e Serie affiancati, ciascuno con la sua fonte e la sua griglia", () => {
    const { onOpenGrid } = renderRow([movie, series])
    const films = screen.getByRole("region", { name: "ui.movie" })
    const shows = screen.getByRole("region", { name: "ui.tvSeries" })
    expect(within(films).getByAltText("Dune")).toBeTruthy()
    expect(within(films).getByText("JustWatch")).toBeTruthy()
    expect(within(shows).getByAltText("Dark")).toBeTruthy()
    expect(within(shows).getByText("FlixPatrol")).toBeTruthy()

    fireEvent.click(within(shows).getByRole("button", { name: "ui.tvSeries" }))
    expect(onOpenGrid).toHaveBeenCalledWith(series)
  })

  it("con una voce sola non divide la riga", () => {
    renderRow([movie])
    expect(screen.queryByRole("region")).toBeNull()
  })

  it("da tastiera il poster apre l'editor e non la griglia", () => {
    const { onItemClick, onOpenGrid } = renderRow([movie])
    fireEvent.keyDown(screen.getByAltText("Dune").closest("[role=button]")!, { key: "Enter" })
    expect(onItemClick).toHaveBeenCalledWith(movie.items[0], movie)
    expect(onOpenGrid).not.toHaveBeenCalled()
  })

  it("poster apre l'editor, fondo della striscia e nome aprono la griglia", () => {
    const { onItemClick, onOpenGrid, container } = renderRow([movie])
    fireEvent.click(screen.getByAltText("Dune"))
    expect(onItemClick).toHaveBeenCalledTimes(1)
    expect(onOpenGrid).not.toHaveBeenCalled()

    fireEvent.click(container.querySelector(".posters")!)
    fireEvent.click(screen.getByRole("button", { name: "Top" }))
    expect(onOpenGrid).toHaveBeenCalledTimes(2)
  })

  it("segna i titoli già salvati", () => {
    renderRow([movie], new Set(["movie:1"]))
    expect(screen.getByTitle("ui.alreadyCustomized")).toBeTruthy()
  })

  it("errore con Riprova, caricamento e chiave mancante", () => {
    const failed: CatalogRowSlot = { key: "movie", status: "error", error: "Rotto", items: [] }
    const { onRetry } = renderRow([failed])
    fireEvent.click(screen.getByRole("button", { name: "ui.retry" }))
    expect(onRetry).toHaveBeenCalledWith(failed)

    renderRow([{ key: "movie", status: "loading", items: [] }])
    renderRow([{ key: "movie", status: "noKey", items: [] }])
    expect(screen.getByText("ui.loadingCatalogs")).toBeTruthy()
    expect(screen.getByText("ui.streamNoKeyNotice")).toBeTruthy()
  })
})
