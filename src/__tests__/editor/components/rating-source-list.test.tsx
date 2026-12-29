/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { defaultSourceOrder, RatingSourceList } from "@/components/settings/RatingSourceList"

vi.mock("@/lib/contexts/TranslationContext", () => ({ useT: () => ({ t: (k: string) => k }) }))

afterEach(cleanup)

describe("rating source list", () => {
  it("moves a source with the arrows and marks those past the limit", () => {
    const onChange = vi.fn()
    render(<RatingSourceList sources={["imdb", "tmdb", "trakt"]} onChange={onChange} ordered max={2} />)
    expect(screen.getAllByText("ui.ratingReserve")).toHaveLength(1)
    const up = screen.getAllByRole("button", { name: /^ui\.moveUp:/ })
    expect((up[0] as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(up[2])
    expect(onChange).toHaveBeenCalledWith(["imdb", "trakt", "tmdb"])
  })

  it("resets the order without changing which sources are on", () => {
    expect(defaultSourceOrder(["trakt", "imdb", "tmdb"])).toEqual(["imdb", "tmdb", "trakt"])
  })

  it("has no ordering controls when the ratings are averaged", () => {
    render(<RatingSourceList sources={["imdb"]} onChange={vi.fn()} ordered={false} max={5} />)
    expect(screen.queryByRole("button")).toBeNull()
  })
})
