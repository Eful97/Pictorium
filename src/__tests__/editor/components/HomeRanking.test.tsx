import { describe, expect, it } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import { HomeRanking } from "@/components/HomeRanking"
import { renderWithCtx } from "@/__tests__/test-utils"

const items = (type: "movie" | "tv", n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: (type === "tv" ? 500 : 0) + i + 1, media_type: type, title: `${type} ${i + 1}`, name: `${type} ${i + 1}`, poster_path: `/${type}${i}.jpg`, rank: i + 1 }))

describe("HomeRanking", () => {
  it("shows ten titles of one type at a time, with raw TMDB images only", () => {
    const { container } = renderWithCtx(<HomeRanking />, { trending: [...items("movie", 12), ...items("tv", 3)] })
    expect(screen.getAllByRole("listitem")).toHaveLength(10)
    const movies = screen.getByRole("button", { name: "ui.movie" })
    const series = screen.getByRole("button", { name: "ui.tvSeries" })
    expect(movies).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(series)
    expect(screen.getAllByRole("listitem")).toHaveLength(3)
    for (const img of container.querySelectorAll("img")) expect(img.getAttribute("src")).not.toContain("/api/poster")
  })

  it("has no switch with a single type", () => {
    renderWithCtx(<HomeRanking />, { trending: items("tv", 2) })
    expect(screen.queryByRole("button", { pressed: true })).toBeNull()
    expect(screen.getAllByRole("listitem")).toHaveLength(2)
  })
})
