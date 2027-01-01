import { describe, it, expect } from "vitest"
import { buildHouseExtraSvg, buildHouseGenreSvg } from "@/lib/badge-svg/house"

const path = (svg: string) => /<path d="([^"]+)"/.exec(svg)![1]

describe("notch spostato sul bordo opposto", () => {
  it("extra in basso: le ali partono dal bordo basso", () => {
    const top = buildHouseExtraSvg({ label: "Al cinema", pw: 500, style: "notch-crema" })
    const bottom = buildHouseExtraSvg({ label: "Al cinema", pw: 500, style: "notch-crema", notchEdge: "bottom" })
    expect(path(top.svg).startsWith("M 0,0")).toBe(true)
    expect(path(bottom.svg).startsWith(`M 0,${bottom.h}`)).toBe(true)
  })

  it("genere in alto: stessa placca con le ali, appesa al bordo alto", () => {
    const input = { genreName: "Avventura", voteStr: "8.4", yearStr: "2024", pw: 500, style: "notch-crema" as const }
    const bottom = buildHouseGenreSvg(input)
    const top = buildHouseGenreSvg({ ...input, notchFlip: true })
    expect(path(top.svg).startsWith("M 0,0")).toBe(true)
    expect(top.w).toBe(bottom.w)
    expect(top.h).toBe(bottom.h)
  })
})
