import { describe, expect, it } from "vitest"
import { pickDisplayGenre, pickDisplayGenres } from "@/lib/genre-select"

const g = (id: number, name: string) => ({ id, name })

describe("pickDisplayGenres", () => {
  it("OFF: first genre only, no secondary (historic behaviour)", () => {
    const sel = pickDisplayGenres([g(16, "Animation"), g(18, "Drama")])
    expect(sel.primary).toEqual(g(16, "Animation"))
    expect(sel.secondary).toBeNull()
  })

  it("skipAnimation OFF + secondGenre ON: first two as listed", () => {
    const sel = pickDisplayGenres([g(16, "Animation"), g(18, "Drama")], { secondGenre: true })
    expect(sel.primary?.name).toBe("Animation")
    expect(sel.secondary?.name).toBe("Drama")
  })

  it("skipAnimation ON: drops Animation when alternatives exist", () => {
    const sel = pickDisplayGenres([g(16, "Animation"), g(18, "Drama"), g(35, "Comedy")], { skipAnimation: true })
    expect(sel.primary).toEqual(g(18, "Drama"))
    expect(sel.secondary).toBeNull()
  })

  it("skipAnimation ON + secondGenre ON: first two non-Animation genres", () => {
    const sel = pickDisplayGenres([g(16, "Animation"), g(18, "Drama"), g(35, "Comedy")], { skipAnimation: true, secondGenre: true })
    expect(sel.primary?.name).toBe("Drama")
    expect(sel.secondary?.name).toBe("Comedy")
  })

  it("skipAnimation ON with Animation only: stays Animation", () => {
    const sel = pickDisplayGenres([g(16, "Animation")], { skipAnimation: true, secondGenre: true })
    expect(sel.primary?.name).toBe("Animation")
    expect(sel.secondary).toBeNull()
  })

  it("secondGenre ON with a single genre: no secondary", () => {
    const sel = pickDisplayGenres([g(18, "Drama")], { secondGenre: true })
    expect(sel.primary?.name).toBe("Drama")
    expect(sel.secondary).toBeNull()
  })

  it("empty / null / undefined lists yield nulls", () => {
    expect(pickDisplayGenres([])).toEqual({ primary: null, secondary: null })
    expect(pickDisplayGenres(null)).toEqual({ primary: null, secondary: null })
    expect(pickDisplayGenres(undefined, { skipAnimation: true, secondGenre: true })).toEqual({ primary: null, secondary: null })
  })

  it("ignores entries without a finite numeric id or an empty name", () => {
    const sel = pickDisplayGenres(
      [{ id: Number.NaN, name: "Nope" } as never, g(18, "Drama"), { id: 35, name: "  " }],
      { secondGenre: true },
    )
    expect(sel.primary?.name).toBe("Drama")
    expect(sel.secondary).toBeNull()
  })

  it("never mutates the input list order", () => {
    const list = [g(16, "Animation"), g(18, "Drama")]
    pickDisplayGenres(list, { skipAnimation: true, secondGenre: true })
    expect(list.map((x) => x.id)).toEqual([16, 18])
  })
})

describe("pickDisplayGenre", () => {
  it("matches pickDisplayGenres primary", () => {
    const list = [g(16, "Animation"), g(18, "Drama")]
    expect(pickDisplayGenre(list)?.name).toBe(pickDisplayGenres(list).primary?.name)
    expect(pickDisplayGenre(list, { skipAnimation: true })?.name).toBe("Drama")
  })
})
