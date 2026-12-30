import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { PosterCoverflow } from "@/components/PosterCoverflow"
import type { Mapping } from "@/lib/types"

const items = Array.from({ length: 60 }, (_, index) => ({
  tmdbId: index + 1,
  mediaType: "movie",
  title: `Poster ${index + 1}`,
  posterPath: "",
}) as Mapping)

function setup() {
  const onOpen = vi.fn()
  render(<PosterCoverflow items={items} listKey="all" onOpen={onOpen} t={(key) => key} />)
  const stage = screen.getByRole("listbox")
  stage.setPointerCapture = vi.fn()
  return { stage, onOpen }
}

function pointer(target: Element, type: string, clientX: number) {
  const event = new MouseEvent(type, { bubbles: true, clientX })
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: "touch" },
  })
  fireEvent(target, event)
}

describe("PosterCoverflow", () => {
  it("does not interpret a cancelled touch gesture as a tap on the active poster", () => {
    const { stage, onOpen } = setup()
    pointer(screen.getByRole("option", { selected: true }), "pointerdown", 100)
    pointer(stage, "pointercancel", 100)
    expect(onOpen).not.toHaveBeenCalled()
    expect(screen.getByRole("option", { selected: true })).toHaveAttribute("id", "cf-movie-1")
  })

  it("keeps the active descendant mounted during a long drag and selects the release position", () => {
    const { stage } = setup()
    pointer(screen.getByRole("option", { selected: true }), "pointerdown", 100)
    pointer(stage, "pointermove", -1000)
    expect(document.getElementById(stage.getAttribute("aria-activedescendant")!)).toBeInTheDocument()
    expect(screen.getAllByRole("option").length).toBeLessThanOrEqual(13)
    pointer(stage, "pointerup", -1110)
    expect(screen.getByRole("option", { selected: true })).toHaveAttribute("id", "cf-movie-12")
  })
})
