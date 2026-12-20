import { describe, it, expect } from "vitest"
import { buildHouseGenreSvg } from "@/lib/badge-svg/house"
import { BADGE_STYLES, isFullWidthGenreStyle } from "@/lib/badge-styles"

const base = { genreName: "Drama", genreName2: null, voteStr: "8.3", yearStr: "2024", pw: 380, accentColor: undefined, parts: { showGenre: true, showYear: true, showRating: true } }
const xs = (svg: string) => [...svg.matchAll(/<text x="([\d.]+)"/g)].map((m) => Number(m[1]))

describe("stile genere corners", () => {
  it("è uno stile valido e full-width", () => {
    expect(BADGE_STYLES).toContain("corners")
    expect(isFullWidthGenreStyle("corners")).toBe(true)
    expect(isFullWidthGenreStyle("bar")).toBe(true)
    expect(isFullWidthGenreStyle("shadow")).toBe(false)
  })
  it("canvas largo quanto il poster, genere a sinistra e voto a destra", () => {
    const r = buildHouseGenreSvg({ ...base, style: "corners" } as never)
    expect(r.w).toBe(380)
    const x = xs(r.svg)
    expect(Math.min(...x)).toBeLessThan(380 / 2)
    expect(Math.max(...x)).toBeGreaterThan(380 / 2)
  })
  it("senza voto il gruppo rimasto va al centro", () => {
    const r = buildHouseGenreSvg({ ...base, style: "corners", parts: { showGenre: true, showYear: true, showRating: false } } as never)
    const x = xs(r.svg)
    expect(Math.abs((Math.min(...x) + Math.max(...x)) / 2 - 190)).toBeLessThan(40)
  })
  it("il secondo genere sta nel gruppo sinistro", () => {
    const r = buildHouseGenreSvg({ ...base, genreName2: "History", style: "corners", parts: { showGenre: true, showGenre2: true, showYear: false, showRating: true } } as never)
    expect(r.svg).toContain("History")
  })
})
