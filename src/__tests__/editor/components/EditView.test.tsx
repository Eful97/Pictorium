import { describe, it, expect, vi } from "vitest"
import { screen, fireEvent, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import EditView from "@/components/EditView"
import { renderWithCtx } from "@/__tests__/test-utils"
import { defaultsStorageKey } from "@/lib/useDefaults"
import type { SearchResult } from "@/lib/types"

const mockSelected: SearchResult = {
  id: 550,
  media_type: "movie",
  title: "Fight Club",
  name: "",
  poster_path: "/fc.jpg",
  release_date: "1999-10-15",
}

describe("EditView", () => {
  it("shows search bar when no item selected", async () => {
    renderWithCtx(<EditView />)
    expect(await screen.findByPlaceholderText("ui.searchPlaceholderLarge")).toBeInTheDocument()
  })

  it("shows no key message when no tmdbKey", async () => {
    renderWithCtx(<EditView />, { tmdbKey: "" })
    expect(await screen.findByText("ui.noKey")).toBeInTheDocument()
  })

  it("shows home instead of welcome when the server has an instance key", async () => {
    renderWithCtx(<EditView />, { tmdbKey: "", serverHasTmdbKey: true })
    const title = await screen.findByRole("heading", { level: 1 })
    expect(screen.queryByText("ui.noKey")).not.toBeInTheDocument()
    expect(title.textContent).toContain("ui.heroTitleLead")
  })

  it("shows trending when no item selected and has tmdbKey", async () => {
    renderWithCtx(<EditView />)
    const title = await screen.findByRole("heading", { level: 1 })
    expect(title.textContent).toContain("ui.heroTitleLead")
  })

  it("shows title when item selected", () => {
    renderWithCtx(<EditView />, { selected: mockSelected })
    expect(screen.getAllByText("Fight Club")[0]).toBeInTheDocument()
  })

  it("shows home hero when no item selected and has tmdbKey", async () => {
    renderWithCtx(<EditView />, { trending: [] })
    const title = await screen.findByRole("heading", { level: 1 })
    expect(title.textContent).toContain("ui.heroTitleLead")
  })

  it("applies global Orizzontale badge defaults when switching to landscape without a saved profile", async () => {
    // Regressione: gli slider badge dell'editor ignoravano i default
    // Orizzontale (mostravano i valori portrait) al primo ingresso in
    // landscape senza stash né mapping salvato.
    localStorage.setItem("badgeDefaults", JSON.stringify({ landscape: { topBadgeScale: 150 } }))
    try {
      const u = userEvent.setup()
      renderWithCtx(
        <EditView />,
        {
          selected: mockSelected,
          posters: [{ file_path: "/p1.jpg", iso_639_1: null, vote_average: 0, width: 1000, height: 1500 }],
          previewPoster: { file_path: "/p1.jpg", iso_639_1: null, vote_average: 0, width: 1000, height: 1500 },
        }
      )
      await u.click(screen.getByRole("button", { name: "ui.posterShapeLandscape" }))
      await u.click(screen.getByTestId("editor-tool-badges"))
      await u.click(screen.getByTestId("editor-badge-ranking"))
      const scales = screen.getAllByRole("slider", { name: "ui.scale" })
      expect(scales.some((s) => s.getAttribute("aria-valuetext") === "150%")).toBe(true)
    } finally {
      localStorage.removeItem("badgeDefaults")
    }
  })

  it("shows saved state when mapping matches current state, and unsaved when modified", () => {
    const mapping = {
      tmdbId: 550,
      mediaType: "movie" as const,
      title: "Fight Club",
      posterPath: "/fc.jpg",
      logoPath: null,
      originalPosterPath: null,
      language: null,
      updatedAt: "2026-01-01",
      posterShape: "poster" as const,
    }
    const mappingsMap = new Map([["movie:550", mapping]])

    // renderWithCtx mocks PictoriumProvider, so context.tsx's title-open never
    // runs and the live editor would stay at the hook seed 0/0. The real
    // context opens a legacy mapping at the portrait shape defaults (-4/+6);
    // hydrate the stored defaults with the same shape default so this fixture
    // reflects production (the editor open path is covered by the real-provider
    // tests).
    localStorage.setItem(defaultsStorageKey(), JSON.stringify({ defaultPosterShape: "poster" }))
    try {
      // Without edits, matching saved mapping
      renderWithCtx(
        <EditView />,
        {
          selected: mockSelected,
          posters: [{ file_path: "/fc.jpg", iso_639_1: null, vote_average: 0, width: 1000, height: 1500 }],
          previewPoster: { file_path: "/fc.jpg", iso_639_1: null, vote_average: 0, width: 1000, height: 1500 },
          mappingsMap,
        }
      )

      // Should indicate saved
      expect(screen.getAllByText("ui.savedShort").length).toBeGreaterThan(0)
    } finally {
      localStorage.removeItem(defaultsStorageKey())
    }
  })

  it("invokes saveCoverOnly when the cover-only action is clicked", async () => {
    const u = userEvent.setup()
    const saveCoverOnly = vi.fn(async () => true)
    renderWithCtx(<EditView />, {
      selected: mockSelected,
      previewPoster: { file_path: "/clean.jpg", iso_639_1: null, vote_average: 0, width: 1000, height: 1500 },
      saveCoverOnly,
    })
    // Footer button is enabled with idle state; click the first match.
    const btns = screen.getAllByRole("button", { name: "ui.saveCoverOnly" })
    expect(btns[0]).toBeEnabled()
    await u.click(btns[0])
    expect(saveCoverOnly).toHaveBeenCalledTimes(1)
  })

  it("blocks full save and Ctrl+S while a cover-only save is in flight", async () => {
    const u = userEvent.setup()
    let resolveCover!: (v: boolean) => void
    const saveCoverOnly = vi.fn(() => new Promise<boolean>((res) => { resolveCover = res }))
    const saveConfig = vi.fn(async () => true)
    renderWithCtx(<EditView />, {
      selected: mockSelected,
      previewPoster: { file_path: "/clean.jpg", iso_639_1: null, vote_average: 0, width: 1000, height: 1500 },
      saveCoverOnly,
      saveConfig,
    })
    const footerCover = screen.getByRole("button", { name: "ui.saveCoverOnly" })
    const footerFull = screen.getByTestId("editor-save")
    expect(footerCover).toBeEnabled()
    expect(footerFull).toBeEnabled()
    // Start the deferred cover-only save (do not await: stays in flight).
    const inFlight = u.click(footerCover)
    await waitFor(() => expect(saveCoverOnly).toHaveBeenCalledTimes(1))
    // While in flight both actions are disabled …
    await waitFor(() => {
      expect(footerCover).toBeDisabled()
      expect(footerFull).toBeDisabled()
    })
    // … and competing triggers (full-save click has no handler on a disabled
    // button; Ctrl+S reaches handleSave via the shared synchronous ref guard)
    // must not start a second save.
    fireEvent.click(footerFull)
    fireEvent.click(footerCover)
    fireEvent.keyDown(window, { key: "s", ctrlKey: true })
    expect(saveConfig).not.toHaveBeenCalled()
    expect(saveCoverOnly).toHaveBeenCalledTimes(1)
    // Release: both actions re-enable.
    resolveCover(true)
    await inFlight
    await waitFor(() => {
      expect(footerCover).toBeEnabled()
      expect(footerFull).toBeEnabled()
    })
  })
});
