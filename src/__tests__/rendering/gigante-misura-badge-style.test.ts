import { describe, expect, it } from "vitest"
import { BADGE_STYLES, EXTRA_BADGE_STYLES, RANKING_BADGE_STYLES } from "@/lib/badge-styles"
import { genreBadgeConsumesAccent, topBadgeConsumesAccent } from "@/lib/badge-layout"
import { buildHouseExtraSvg, buildHouseGenreSvg, buildHouseRankingSvg } from "@/lib/badge-svg-shared"

const genre = { genreName: "Fantascienza", voteStr: "8.0", yearStr: "2012", pw: 500, accentColor: "#3fb4d4" }
const lit = (svg: string) => (svg.match(/<rect(?![^>]*fill-opacity)/g) ?? []).length

describe("stili gigante e misura", () => {
  it("sono selezionabili per genere, classifica ed extra e usano l'accento", () => {
    for (const style of ["gigante", "misura"] as const) {
      for (const list of [BADGE_STYLES, RANKING_BADGE_STYLES, EXTRA_BADGE_STYLES]) expect(list).toContain(style)
      expect(genreBadgeConsumesAccent(style)).toBe(true)
      expect(topBadgeConsumesAccent({ topBadgeType: "rank", rankingBadgeStyle: style })).toBe(true)
      expect(topBadgeConsumesAccent({ topBadgeType: "extra", rankingBadgeStyle: style })).toBe(true)
    }
  })

  it("gigante rispetta i toggle del genere", () => {
    const all = buildHouseGenreSvg({ ...genre, style: "gigante" }).svg
    for (const t of [">8.0<", ">FANTASCIENZA<", ">2012<"]) expect(all).toContain(t)
    const noRating = buildHouseGenreSvg({ ...genre, style: "gigante", parts: { showRating: false } }).svg
    expect(noRating).not.toContain("8.0")
    expect(noRating).not.toContain("<rect")
  })

  it("gigante: classifica e premi contati hanno il numero grande, il testo libero no", () => {
    expect(buildHouseRankingSvg({ rank: 3, label: "Oggi", pw: 500, style: "gigante" }).svg).toContain(">TOP 10<")
    expect(buildHouseRankingSvg({ rank: 24, label: "Oggi", pw: 500, style: "gigante" }).svg).toContain(">TOP<")
    const counted = buildHouseExtraSvg({ label: "7 nomination Oscar", pw: 500, style: "gigante" }).svg
    for (const t of [">7<", ">NOMINATION<", ">OSCAR<"]) expect(counted).toContain(t)
    expect(buildHouseExtraSvg({ label: "Nuova stagione", pw: 500, style: "gigante" }).svg).toContain(">NUOVA STAGIONE<")
  })

  it("misura: tacche in base alla posizione, trattino fuori dalla top 10 e per gli extra", () => {
    const rank = (n: number) => buildHouseRankingSvg({ rank: n, label: "Oggi", pw: 500, style: "misura" }).svg
    expect(lit(rank(1))).toBe(10)
    expect(lit(rank(8))).toBe(3)
    expect(lit(rank(24))).toBe(1)
    expect(lit(buildHouseExtraSvg({ label: "Oscar", pw: 500, style: "misura" }).svg)).toBe(1)
  })

  it("misura: la barra del genere segue il voto", () => {
    const widths = (voteStr: string) => [...buildHouseGenreSvg({ ...genre, voteStr, style: "misura" }).svg.matchAll(/<rect[^>]*width="([\d.]+)"/g)].map((m) => Number(m[1]))
    const [track, fill] = widths("8.0")
    expect(fill / track).toBeCloseTo(0.8, 2)
    expect(widths("")).toHaveLength(1)
  })

  it("etichette lunghe restano nel poster e il markup è escapato", () => {
    for (const style of ["gigante", "misura"] as const) {
      const r = buildHouseExtraSvg({ label: "Una etichetta davvero molto molto molto lunga <b>&", pw: 500, style })
      expect(r.w).toBeLessThanOrEqual(500)
      expect(r.svg).not.toContain("<b>")
    }
  })
})

describe("pill e ink rinnovati", () => {
  it("pill usa il bianco caldo per genere, classifica ed extra", () => {
    const svgs = [
      buildHouseGenreSvg({ ...genre, style: "pill" }).svg,
      buildHouseRankingSvg({ rank: 1, label: "Oggi", pw: 500, style: "pill" }).svg,
      buildHouseExtraSvg({ label: "Oscar", pw: 500, style: "pill" }).svg,
    ]
    for (const svg of svgs) {
      expect(svg).toContain('stop-color="#e6e3da"')
      expect(svg).toContain('fill="#17222a"')
    }
  })

  it("ink scrive il voto in bianco sopra l'accento schiarito", () => {
    const svg = buildHouseGenreSvg({ ...genre, style: "ink" }).svg
    expect(svg).toMatch(/<text fill="#ffffff" [^>]*>8\.0<\/text>/)
    expect(svg).not.toContain('stop-color="#3fb4d4"')
  })
})
