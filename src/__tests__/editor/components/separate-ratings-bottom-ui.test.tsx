/**
 * UI bottom rating separati: con stile bottom attivo le scelte genere/anno
 * della pagina Genre sono visibili ma disabilitate e i valori salvati restano
 * intatti — tornando a colonna si ripristinano, mai distrutti.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import { BadgePartPage } from "@/components/edit-view/BadgesTool"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

function seedDefaults(obj: Record<string, unknown>) {
  localStorage.setItem("badgeDefaults", JSON.stringify(obj))
}

const SELECTED = {
  id: 1,
  media_type: "movie" as const,
  title: "T",
  name: "T",
  poster_path: "/p.jpg",
}

const SEP_BOTTOM = {
  globalBadges: true,
  badgeRating: true,
  separateRatings: true,
  separateRatingsStyle: "bottom-bar",
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })))
})

function renderPages() {
  renderWithCtx(
    <>
      <BadgePartPage part="ratings" onLayout={() => {}} />
      <BadgePartPage part="genre" onLayout={() => {}} />
    </>,
    { selected: SELECTED as never },
  )
}

const genreChoice = () => screen.getByRole("button", { name: "ui.badgeGenre" })
const yearChoice = () => screen.getByRole("button", { name: "ui.badgeYear" })
const side = (to: "Column" | "Bottom") => screen.getByRole("button", { name: `ui.sepGroup${to}` })
const look = (style: string) => screen.getByTestId(`style-family-${style}`)

describe("bottom: scelte genere/anno disabilitate, valori salvi", () => {
  it("in bottom-bar genere/anno disabilitati coi valori salvati intatti", () => {
    seedDefaults({ ...SEP_BOTTOM, badgeGenre: false, badgeYear: true })
    renderPages()
    const genre = genreChoice()
    const year = yearChoice()
    expect(genre).toBeDisabled()
    expect(year).toBeDisabled()
    expect(genre).toHaveAttribute("aria-pressed", "false")
    expect(year).toHaveAttribute("aria-pressed", "true")
    // Callback inattiva: il click sul disabilitato non cambia il valore.
    fireEvent.click(genre)
    expect(genre).toHaveAttribute("aria-pressed", "false")
    fireEvent.click(year)
    expect(year).toHaveAttribute("aria-pressed", "true")
  })

  it("tornando a colonna le scelte si riabilitano coi valori salvati", () => {
    seedDefaults({ ...SEP_BOTTOM, badgeGenre: false, badgeYear: true })
    renderPages()
    expect(genreChoice()).toBeDisabled()
    fireEvent.click(side("Column"))
    const genre = genreChoice()
    const year = yearChoice()
    expect(genre).not.toBeDisabled()
    expect(year).not.toBeDisabled()
    // Valori preservati attraverso il roundtrip di stile (mai mutati).
    expect(genre).toHaveAttribute("aria-pressed", "false")
    expect(year).toHaveAttribute("aria-pressed", "true")
    // ...e restano modificabili in colonna.
    fireEvent.click(genre)
    expect(genre).toHaveAttribute("aria-pressed", "true")
  })

  it("in colonna le scelte sono abilitate (nessuna soppressione)", () => {
    seedDefaults({
      globalBadges: true,
      badgeRating: true,
      separateRatings: true,
      separateRatingsStyle: "column",
      badgeGenre: true,
      badgeYear: true,
    })
    renderPages()
    expect(genreChoice()).not.toBeDisabled()
    expect(yearChoice()).not.toBeDisabled()
  })
})

describe("landscape: barra non offerta, pills attiva, raw intatto", () => {
  const LANDSCAPE_BAR = {
    ...SEP_BOTTOM,
    posterShape: "landscape",
    badgeGenre: true,
    badgeYear: true,
  }

  it("con barra salvata in landscape: barra mai selezionabile, pills attiva", () => {
    seedDefaults(LANDSCAPE_BAR)
    renderPages()
    expect(screen.queryByTestId("style-family-bottom-bar")).toBeNull()
    // Selezione sullo stile normalizzato: pills attiva.
    expect(look("bottom-pills")).toHaveAttribute("aria-pressed", "true")
    expect(side("Column")).toHaveAttribute("aria-pressed", "false")
    expect(side("Column")).not.toBeDisabled()
    expect(look("bottom-pills")).not.toBeDisabled()
    // Hint localizzato dell'assenza della barra.
    expect(screen.getByText("ui.separateRatingsBarLandscapeHint")).toBeInTheDocument()
    // Bottom resta attivo via pills: genere/anno sempre soppressi.
    expect(genreChoice()).toBeDisabled()
    expect(yearChoice()).toBeDisabled()
  })

  it("scelta esplicita pills in landscape: resta bottom, scelte soppresse", () => {
    seedDefaults(LANDSCAPE_BAR)
    renderPages()
    fireEvent.click(look("bottom-pills"))
    expect(look("bottom-pills")).toHaveAttribute("aria-pressed", "true")
    expect(genreChoice()).toBeDisabled()
    expect(yearChoice()).toBeDisabled()
  })

  it("in portrait la barra salvata torna offerta e selezionata (restore)", () => {
    seedDefaults({ ...SEP_BOTTOM, badgeGenre: false, badgeYear: true })
    renderPages()
    expect(look("bottom-bar")).toHaveAttribute("aria-pressed", "true")
    expect(screen.queryByText("ui.separateRatingsBarLandscapeHint")).not.toBeInTheDocument()
    // Roundtrip colonna → barra: valori genere/anno preservati.
    fireEvent.click(side("Column"))
    expect(genreChoice()).not.toBeDisabled()
    fireEvent.click(side("Bottom"))
    fireEvent.click(look("bottom-bar"))
    expect(look("bottom-bar")).toHaveAttribute("aria-pressed", "true")
    expect(genreChoice()).toBeDisabled()
    expect(genreChoice()).toHaveAttribute("aria-pressed", "false")
    expect(yearChoice()).toHaveAttribute("aria-pressed", "true")
  })
})
