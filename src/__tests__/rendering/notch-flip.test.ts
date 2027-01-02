import { describe, it, expect } from "vitest"
import { buildHouseExtraSvg, buildHouseGenreSvg, buildHouseRankingSvg } from "@/lib/badge-svg/house"

const path = (svg: string) => /<path d="([^"]+)"/.exec(svg)![1]

describe("placca e split spostati in basso", () => {
  it("placca extra: spigoli vivi sul fondo, che coincide col fondo della tela", () => {
    const r = buildHouseExtraSvg({ label: "Al cinema", pw: 500, style: "default", attachEdge: "bottom" })
    expect(path(r.svg).endsWith(`,${r.h} Z`)).toBe(true)
  })

  it("placca e split classifica: stessa tela della versione in alto", () => {
    for (const style of ["default", "split"] as const) {
      const input = { rank: 3, label: "Oggi", pw: 500, style }
      const top = buildHouseRankingSvg(input)
      const bottom = buildHouseRankingSvg({ ...input, attachEdge: "bottom" })
      expect([bottom.w, bottom.h]).toEqual([top.w, top.h])
      expect(path(bottom.svg).endsWith(`,${bottom.h} Z`)).toBe(true)
    }
  })
})

describe("nastro spostato in basso", () => {
  it("stessa tela, lato dritto sul fondo", () => {
    for (const side of ["left", "right"] as const) {
      const input = { rank: 3, label: "Oggi", pw: 500, style: "netflix" as const, side }
      const top = buildHouseRankingSvg(input)
      const bottom = buildHouseRankingSvg({ ...input, attachEdge: "bottom" })
      expect([bottom.w, bottom.h]).toEqual([top.w, top.h])
      expect(path(bottom.svg)).toContain(` ${bottom.h} L `)
      expect(path(top.svg)).toContain(" 0 L ")
    }
  })
})

describe("notch spostato sul bordo opposto", () => {
  it("extra in basso: le ali partono dal bordo basso", () => {
    const top = buildHouseExtraSvg({ label: "Al cinema", pw: 500, style: "notch-crema" })
    const bottom = buildHouseExtraSvg({ label: "Al cinema", pw: 500, style: "notch-crema", attachEdge: "bottom" })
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
