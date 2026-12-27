import { describe, it, expect, vi } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import EditView from "@/components/EditView"
import { renderWithCtx } from "@/__tests__/test-utils"
import { t } from "@/lib/i18n"
import type { SearchResult } from "@/lib/types"

const mockSelected: SearchResult = {
  id: 550,
  media_type: "movie",
  title: "Fight Club",
  name: "",
  poster_path: "/fc.jpg",
  release_date: "1999-10-15",
}

const previewPoster = { file_path: "/clean.jpg", iso_639_1: null, vote_average: 0, width: 1000, height: 1500 }

const savedMapping = {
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

function renderActions(overrides?: Parameters<typeof renderWithCtx>[1]) {
  return renderWithCtx(<EditView />, { selected: mockSelected, previewPoster, ...overrides })
}
const button = (name: string) => screen.getByRole("button", { name })

describe("EditView save, test and remove actions", () => {
  it("shows Remove and deletes the mapping only after explicit confirmation", async () => {
    const u = userEvent.setup()
    const removeMapping = vi.fn(async () => {})
    const mappingsMap = new Map([["movie:550", savedMapping]])
    renderActions({ mappingsMap, removeMapping })

    // Cancel keeps the title and the saved mapping: no DELETE.
    await u.click(button("ui.remove"))
    const cancelDialog = await screen.findByRole("dialog", { name: t("ui.confirmDelete") })
    await u.click(within(cancelDialog).getByRole("button", { name: t("ui.cancelAction") }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: t("ui.confirmDelete") })).toBeNull())
    expect(removeMapping).not.toHaveBeenCalled()

    // Explicit confirm deletes with the saved mapping.
    await u.click(button("ui.remove"))
    const confirmDialog = await screen.findByRole("dialog", { name: t("ui.confirmDelete") })
    await u.click(within(confirmDialog).getByRole("button", { name: t("ui.delete") }))
    await waitFor(() => expect(removeMapping).toHaveBeenCalledTimes(1))
    expect(removeMapping).toHaveBeenCalledWith(savedMapping)
  })

  it("preserves cover-only click semantics and hint", async () => {
    const u = userEvent.setup()
    const saveCoverOnly = vi.fn(async () => true)
    renderActions({ saveCoverOnly })
    const cover = button("ui.saveCoverOnly")
    expect(cover).toHaveAttribute("title", "ui.saveCoverOnlyHint")
    await u.click(cover)
    expect(saveCoverOnly).toHaveBeenCalledTimes(1)
  })

  it("routes the Test action through the Stremio preview trigger", async () => {
    const u = userEvent.setup()
    const setStremioPreview = vi.fn()
    renderActions({ setStremioPreview })
    await u.click(button(t("ui.testStremioUrl")))
    expect(setStremioPreview).toHaveBeenCalledWith(true)
  })

  it("shows the saving state and disables both saves while a save is in flight", async () => {
    const u = userEvent.setup()
    let resolveSave!: (v: boolean) => void
    const saveConfig = vi.fn(() => new Promise<boolean>((res) => { resolveSave = res }))
    renderActions({ saveConfig })
    const save = screen.getByTestId("editor-save")
    const cover = button("ui.saveCoverOnly")
    const inFlight = u.click(save)
    await waitFor(() => expect(saveConfig).toHaveBeenCalledTimes(1))
    await waitFor(() => {
      expect(save).toBeDisabled()
      expect(cover).toBeDisabled()
    })
    expect(save.textContent).toBe("ui.saving")
    resolveSave(true)
    await inFlight
    await waitFor(() => {
      expect(save).toBeEnabled()
      expect(cover).toBeEnabled()
    })
  })
})
