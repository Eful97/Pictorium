/** Quality style gallery of the per-title editor: every enum style stays reachable. */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import { BadgePartPage } from "@/components/edit-view/BadgesTool"
import { renderWithCtx } from "@/__tests__/test-utils"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })))
})

describe("quality page style gallery", () => {
  it("offers the premium style inside the icons family", () => {
    localStorage.setItem("badgeDefaults", JSON.stringify({ globalBadges: true, badgeQuality: true }))
    renderWithCtx(<BadgePartPage part="quality" onLayout={() => {}} />, {
      selected: { id: 1, media_type: "movie", title: "T", poster_path: "/p.jpg" } as never,
    })
    fireEvent.click(screen.getByTestId("style-family-icons"))
    expect(screen.getByTestId("style-variant-premium")).toBeInTheDocument()
  })
})
