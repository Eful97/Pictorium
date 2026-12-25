import { describe, expect, it } from "vitest"
import { BADGE_STYLES, EXTRA_BADGE_STYLES, RANKING_BADGE_STYLES } from "@/lib/badge-styles"
import { genreBadgeConsumesAccent, isCornerAnchoredStyle, topBadgeConsumesAccent } from "@/lib/badge-layout"
import { buildCostolaExtraSvg, buildCostolaGenreSvg, buildCostolaRankSvg, buildHouseExtraSvg, buildHouseGenreSvg, buildHouseRankingSvg } from "@/lib/badge-svg-shared"

const genre = { genreName: "Fantascienza", voteStr: "8.6", yearStr: "2024", pw: 500, accentColor: "#e07a30" }

describe("stile costola", () => {
  it("è selezionabile per genere, classifica ed extra e usa l'accento", () => {
    for (const list of [BADGE_STYLES, RANKING_BADGE_STYLES, EXTRA_BADGE_STYLES]) expect(list).toContain("costola")
    expect(genreBadgeConsumesAccent("costola")).toBe(true)
    expect(topBadgeConsumesAccent({ topBadgeType: "rank", rankingBadgeStyle: "costola" })).toBe(true)
    expect(isCornerAnchoredStyle("costola")).toBe(true)
  })

  it("i dispatcher usano i builder dedicati", () => {
    expect(buildHouseRankingSvg({ rank: 6, label: "Oggi", pw: 500, style: "costola" }).svg).toBe(buildCostolaRankSvg(6, "Oggi", 500).svg)
    expect(buildHouseExtraSvg({ label: "Oscar", pw: 500, style: "costola" }).svg).toBe(buildCostolaExtraSvg("Oscar", 500).svg)
    expect(buildHouseGenreSvg({ ...genre, style: "costola", columnH: 600 }).svg).toBe(buildCostolaGenreSvg({ ...genre, columnH: 600 }).svg)
  })

  it("il genere è una colonna con altezza, una riga senza", () => {
    const col = buildCostolaGenreSvg({ ...genre, columnH: 600 })
    const row = buildCostolaGenreSvg(genre)
    expect(col.bleed.h).toBeGreaterThan(col.bleed.w)
    expect(row.bleed.w).toBeGreaterThan(row.bleed.h)
    expect(col.svg).toContain("rotate(-90)")
    expect(row.svg).not.toContain("rotate(-90)")
  })

  it("se lo spazio manca toglie l'anno e non supera mai la colonna", () => {
    const long = { ...genre, genreName: "Azione e Avventura" }
    expect(buildCostolaGenreSvg({ ...long, columnH: 650 }).svg).toContain("2024")
    for (const columnH of [340, 260, 180]) {
      const r = buildCostolaGenreSvg({ ...long, columnH })
      expect(r.svg).not.toContain("2024")
      expect(r.bleed.h).toBeLessThanOrEqual(columnH + 1)
    }
  })

  it("rispetta i toggle e regge i testi vuoti", () => {
    const only = buildCostolaGenreSvg({ ...genre, columnH: 600, parts: { showGenre: false, showYear: false, showRating: true } })
    expect(only.svg).toContain("8.6")
    expect(only.svg).not.toContain("FANTASCIENZA")
    expect(only.bleed.h).toBeGreaterThan(0)
  })

  it("l'extra lungo resta entro la sua metà e parte a filo dell'angolo", () => {
    const r = buildCostolaExtraSvg("Una etichetta davvero molto molto molto lunga", 500)
    expect(r.bleed).toMatchObject({ x: 0, y: 0 })
    expect(r.bleed.h).toBeLessThan(375)
  })

  it("ebraico in Rubik senza tracking, markup sempre escapato", () => {
    expect(buildCostolaGenreSvg({ ...genre, genreName: "דרמה", columnH: 600 }).svg).toMatch(/font-family="Rubik"[^>]*letter-spacing="0"/)
    expect(buildCostolaExtraSvg("<b>&", 500).svg).toContain("&lt;B&gt;&amp;")
  })
})
