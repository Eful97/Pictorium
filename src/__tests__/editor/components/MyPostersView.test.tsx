import { beforeEach, describe, it, expect, vi } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MyPostersView } from "@/components/MyPostersView"
import { renderWithCtx } from "@/__tests__/test-utils"
import type { Mapping } from "@/lib/types"

const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }))
vi.mock("sonner", () => ({ toast: toastMock, Toaster: () => null }))

const mockMappings: Mapping[] = [
  { mediaType: "movie", tmdbId: 550, title: "Fight Club", posterPath: "/fc.jpg", logoPath: null, originalPosterPath: null, logoScale: 75, logoOffsetX: 0, logoOffsetY: 0, backdropPath: null, backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0, customBadge: null, showBadges: true, rankingBadges: true, gradientHeight: 30, blurIntensity: 5, blurFade: 60, blurDarkness: 40, blurEnabled: false, badgeStyle: "shadow", rankingBadgeStyle: "default", language: "en", cleanPosters: [], excludedPosters: [], autoRotateClean: false, logoDisabled: false, trendRank: null, updatedAt: "2024-01-01", genreName: "Drama" },
  { mediaType: "tv", tmdbId: 1399, title: "Game of Thrones", posterPath: "/got.jpg", logoPath: "/got_logo.png", originalPosterPath: null, logoScale: 75, logoOffsetX: 0, logoOffsetY: 0, backdropPath: null, backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0, customBadge: null, showBadges: true, rankingBadges: true, gradientHeight: 30, blurIntensity: 5, blurFade: 60, blurDarkness: 40, blurEnabled: false, badgeStyle: "shadow", rankingBadgeStyle: "default", language: "en", cleanPosters: [], excludedPosters: [], autoRotateClean: false, logoDisabled: false, trendRank: null, updatedAt: "2024-01-02", genreName: "Action" },
  { mediaType: "tv", tmdbId: 999, title: "Attack on Titan", posterPath: "/aot.jpg", logoPath: "/aot_logo.png", originalPosterPath: null, logoScale: 75, logoOffsetX: 0, logoOffsetY: 0, backdropPath: null, backdropScale: 100, backdropOffsetX: 0, backdropOffsetY: 0, customBadge: null, showBadges: true, rankingBadges: true, gradientHeight: 30, blurIntensity: 5, blurFade: 60, blurDarkness: 40, blurEnabled: false, badgeStyle: "shadow", rankingBadgeStyle: "default", language: "en", cleanPosters: [], excludedPosters: [], autoRotateClean: false, logoDisabled: false, trendRank: null, updatedAt: "2024-01-03", genreName: "Animation" },
]

describe("MyPostersView", () => {
  it("shows empty state when no mappings", () => {
    renderWithCtx(<MyPostersView />)
    expect(screen.getByText("ui.emptyPosters")).toBeInTheDocument()
  })

  it("renders poster items", () => {
    renderWithCtx(<MyPostersView />, { mappings: mockMappings })
    expect(screen.getByText("Fight Club")).toBeInTheDocument()
    expect(screen.getByText("Game of Thrones")).toBeInTheDocument()
    expect(screen.getByText("Attack on Titan")).toBeInTheDocument()
  })

  it("filters by title", async () => {
    const u = userEvent.setup()
    renderWithCtx(<MyPostersView />, { mappings: mockMappings })
    const input = screen.getByPlaceholderText("ui.filterPlaceholder")
    await u.type(input, "Fight")
    expect(screen.getByText("Fight Club")).toBeInTheDocument()
    expect(screen.queryByText("Game of Thrones")).not.toBeInTheDocument()
  })

  it("shows select mode button", () => {
    renderWithCtx(<MyPostersView />, { mappings: mockMappings })
    expect(screen.getByText("ui.select")).toBeInTheDocument()
  })

  it("shows poster count in title", () => {
    renderWithCtx(<MyPostersView />, { mappings: mockMappings })
    expect(screen.getAllByText("3").length).toBeGreaterThanOrEqual(1)
  })

  describe("bulk actions and coverflow", () => {
    beforeEach(() => {
      vi.clearAllMocks()
      localStorage.clear()
    })

    const activeOption = () => screen.getByRole("option", { selected: true })
    const deleteButton = () => screen.getByRole("button", { name: "ui.delete" })

    it("deletes only the selected posters that are still visible", async () => {
      const u = userEvent.setup()
      const removeMapping = vi.fn(async () => {})
      renderWithCtx(<MyPostersView />, { mappings: mockMappings, removeMapping })
      await u.click(screen.getByText("ui.select"))
      await u.click(screen.getByRole("checkbox", { name: "ui.selectAll" }))
      const count = screen.getByText("ui.selectedCount")
      expect(count).toHaveAttribute("data-count", "3")
      await u.type(screen.getByPlaceholderText("ui.filterPlaceholder"), "Fight")
      await waitFor(() => expect(count).toHaveAttribute("data-count", "1"))
      await u.click(deleteButton())
      await u.click(within(screen.getByRole("dialog")).getByRole("button", { name: "ui.delete" }))
      await waitFor(() => expect(removeMapping).toHaveBeenCalled())
      expect(removeMapping).toHaveBeenCalledTimes(1)
      expect(removeMapping).toHaveBeenCalledWith(mockMappings[0], { silent: true })
    })

    it("shows a single toast when deleting several posters", async () => {
      const u = userEvent.setup()
      const removeMapping = vi.fn(async () => {})
      renderWithCtx(<MyPostersView />, { mappings: mockMappings, removeMapping })
      await u.click(screen.getByText("ui.select"))
      await u.click(screen.getByRole("checkbox", { name: "ui.selectAll" }))
      await u.click(deleteButton())
      await u.click(within(screen.getByRole("dialog")).getByRole("button", { name: "ui.delete" }))
      await waitFor(() => expect(toastMock).toHaveBeenCalledWith("ui.mappingRemoved"))
      expect(removeMapping).toHaveBeenCalledTimes(3)
      expect(toastMock).toHaveBeenCalledTimes(1)
    })

    it("starts the coverflow on the first item and resets it when the list changes", async () => {
      const u = userEvent.setup()
      renderWithCtx(<MyPostersView />, { mappings: mockMappings })
      expect(activeOption()).toHaveTextContent("Attack on Titan")
      await u.click(screen.getByRole("button", { name: "→" }))
      expect(activeOption()).toHaveTextContent("Game of Thrones")
      await u.click(screen.getByRole("button", { name: "ui.sortRecent" }))
      await u.click(screen.getByRole("button", { name: "ui.sortAlpha" }))
      await waitFor(() => expect(activeOption()).toHaveTextContent("Attack on Titan"))
    })

    it("distinguishes an empty collection from filtered-out results", async () => {
      const u = userEvent.setup()
      localStorage.setItem("pictorium_collections", JSON.stringify([
        { id: "a", name: "Vuota", posterIds: [], createdAt: "2024-01-01" },
        { id: "b", name: "Piena", posterIds: ["movie:550"], createdAt: "2024-01-01" },
      ]))
      renderWithCtx(<MyPostersView />, { mappings: mockMappings })
      await u.click(await screen.findByRole("button", { name: /Vuota/ }))
      expect(screen.getByText("Collezione vuota")).toBeInTheDocument()
      await u.click(screen.getByRole("button", { name: /Piena/ }))
      await u.type(screen.getByPlaceholderText("ui.filterPlaceholder"), "zzz")
      expect(await screen.findByText("ui.noFilteredResults")).toBeInTheDocument()
      expect(screen.queryByText("Collezione vuota")).not.toBeInTheDocument()
    })

    it("shows an error toast when a single delete is rejected", async () => {
      const u = userEvent.setup()
      localStorage.setItem("pictorium:myposters-view", "grid")
      const removeMapping = vi.fn(async () => { throw new Error("500") })
      const view = renderWithCtx(<MyPostersView />, { mappings: [mockMappings[0]!], removeMapping })
      await u.click(view.container.querySelector<HTMLElement>('[aria-haspopup="menu"]')!)
      await u.click(screen.getByRole("menuitem", { name: /ui\.delete/ }))
      await u.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "ui.delete" }))
      await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Errore nella cancellazione di 1 poster"))
    })
  })
})
