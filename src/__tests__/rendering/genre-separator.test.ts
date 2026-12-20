/**
 * Separatore del badge genere/voto/anno (`gsep`): `auto` = resa storica per
 * stile (byte-identico), gli altri valori cambiano solo il glifo; dims e flow
 * restano coerenti e `none` non lascia un <text> vuoto.
 */
import { describe, it, expect } from "vitest"
import { buildGenreTextFlow, genreBadgeSvgDims, genreSeparatorGlyph, isGenreSeparator, type GenreSeparator } from "@/lib/badge-svg/genre-basic"
import { buildGenreCreditsSvg, buildGenreEditorialSvg } from "@/lib/badge-svg/editorial-credits"
import { resolveGenreSelectionFlags, resolveGenreSeparator, resolveGenreStarTone } from "@/lib/poster-config"

const flow = (separator?: GenreSeparator, style = "pill") =>
  buildGenreTextFlow({ genreName: "Drama", voteStr: "8.3", yearStr: "2024", fs: 30, centerX: 200, y: 20, style, parts: { separator } })

describe("genre separator", () => {
  it("auto e assente sono byte-identici alla resa storica", () => {
    expect(flow("auto")).toBe(flow(undefined))
    expect(flow("auto")).toContain("\u2022")
    expect(flow("auto", "minimal")).toContain(">|<")
    expect(flow("auto", "minimal")).not.toContain("\u2022")
  })

  it("dot/bar/slash scelti esplicitamente valgono per ogni stile", () => {
    expect(flow("bar")).toContain(">|<")
    expect(flow("slash")).toContain(">/<")
    expect(flow("dot", "minimal")).toContain("\u2022")
  })

  it("none: nessun <text> vuoto, 2 testi in meno, larghezza invariata nel ritmo gap+0+gap", () => {
    const withDot = (flow("dot").match(/<text /g) ?? []).length
    const none = flow("none")
    expect((none.match(/<text /g) ?? []).length).toBe(withDot - 2)
    expect(none).not.toContain("></text>")
    const d = genreBadgeSvgDims(30, "Drama", "8.3", "2024", { separator: "none" })
    const base = genreBadgeSvgDims(30, "Drama", "8.3", "2024", { separator: "dot" })
    expect(d.bulletW).toBe(0)
    expect(base.textContentW - d.textContentW).toBe(2 * base.bulletW)
  })

  it("glifi e larghezze", () => {
    expect(genreSeparatorGlyph("auto", "minimal", 30)).toEqual({ text: "|", w: 8 })
    expect(genreSeparatorGlyph(undefined, "pill", 30)).toEqual({ text: "\u2022", w: 11 })
    expect(genreSeparatorGlyph("none", "pill", 30)).toEqual({ text: "", w: 0 })
    expect(isGenreSeparator("slash")).toBe(true)
    expect(isGenreSeparator("x")).toBe(false)
  })

  it("editorial e credits: auto storico, override sostituisce solo il glifo, none lo toglie", () => {
    const e = (s?: GenreSeparator) => buildGenreEditorialSvg("Drama", "8.3", "2024", 30, { separator: s }).svg
    expect(e("auto")).toBe(e(undefined))
    expect(e("auto")).toContain(">\u00b7<")
    expect(e("slash")).toContain(">/<")
    expect(e("none")).not.toContain(">\u00b7<")
    const c = (s?: GenreSeparator) => buildGenreCreditsSvg("Drama", "8.3", "2024", 30, false, "#ff0000", 300, { separator: s }).svg
    expect(c("auto")).toBe(c(undefined))
    expect(c("auto")).toContain(">/<")
    expect(c("bar")).toContain(">|<")
    expect(c("none")).not.toContain(">/<")
  })

  it("resolver: query valida > token > server default > auto; invalido = assente", () => {
    const q = (s: string) => new URLSearchParams(s)
    expect(resolveGenreSeparator(q("gsep=slash"), "bar", "dot")).toBe("slash")
    expect(resolveGenreSeparator(q("gsep=zzz"), "bar", "dot")).toBe("bar")
    expect(resolveGenreSeparator(q(""), undefined, "dot")).toBe("dot")
    expect(resolveGenreSeparator(q(""), undefined, undefined)).toBe("auto")
  })
})

describe("second genre segment", () => {
  const flow2 = (genreName2?: string | null, separator?: GenreSeparator, style = "pill") =>
    buildGenreTextFlow({ genreName: "Drama", genreName2, voteStr: "8.3", yearStr: "2024", fs: 30, centerX: 200, y: 20, style, parts: { separator, showGenre2: true } })

  it("OFF (nessun secondo genere): byte-identico allo storico", () => {
    expect(flow2(null)).toBe(flow("dot"))
    expect(flow2(undefined)).toBe(flow("dot"))
    const d = genreBadgeSvgDims(30, "Drama", "8.3", "2024", { showGenre2: true }, undefined, "inter", null)
    const base = genreBadgeSvgDims(30, "Drama", "8.3", "2024", { separator: "dot" })
    expect(d.genre2W).toBe(0)
    expect(d.textContentW).toBe(base.textContentW)
  })

  it("ON: il secondo genere entra nella riga con lo stesso separatore gsep", () => {
    expect(flow2("History")).toContain(">History<")
    expect(flow2("History", "slash")).toContain(">/<")
    expect(flow2("History", "bar")).toContain(">|<")
    const d = genreBadgeSvgDims(30, "Drama", "8.3", "2024", { showGenre2: true }, undefined, "inter", "History")
    const base = genreBadgeSvgDims(30, "Drama", "8.3", "2024", { separator: "dot" })
    expect(d.genre2W).toBeGreaterThan(0)
    // Un segmento in più = genre2W + gap+bullet+gap (stesso ritmo degli altri).
    expect(d.textContentW - base.textContentW).toBe(d.genre2W + d.gap * 2 + d.bulletW)
  })

  it("gsep=none: nessun glifo tra i generi ma ritmo invariato", () => {
    const d = genreBadgeSvgDims(30, "Drama", "8.3", "2024", { showGenre2: true, separator: "none" }, undefined, "inter", "History")
    const withDot = genreBadgeSvgDims(30, "Drama", "8.3", "2024", { showGenre2: true, separator: "dot" }, undefined, "inter", "History")
    expect(d.bulletW).toBe(0)
    expect(withDot.textContentW - d.textContentW).toBe(3 * withDot.bulletW)
    expect(flow2("History", "none")).not.toContain("></text>")
  })

  it("resolver gskip/g2: query esplicita vince (anche OFF), poi token > effettivo > flat > false", () => {
    const q = (s: string) => new URLSearchParams(s)
    expect(resolveGenreSelectionFlags({ searchParams: q("gskip=1&g2=1") })).toEqual({ skipAnimationGenre: true, secondGenre: true })
    expect(resolveGenreSelectionFlags({ searchParams: q("gskip=0&g2=0"), tokenSkipAnimation: true, tokenSecondGenre: true })).toEqual({ skipAnimationGenre: false, secondGenre: false })
    expect(resolveGenreSelectionFlags({ searchParams: q("gskip=x"), flatSkipAnimation: true })).toEqual({ skipAnimationGenre: false, secondGenre: false })
    expect(resolveGenreSelectionFlags({ searchParams: q(""), tokenSecondGenre: true })).toEqual({ skipAnimationGenre: false, secondGenre: true })
    expect(resolveGenreSelectionFlags({ searchParams: q(""), effectiveSkipAnimation: true, flatSecondGenre: true })).toEqual({ skipAnimationGenre: true, secondGenre: true })
  })
})

describe("genre star tone", () => {
  const f = (starTone?: "auto" | "mono" | "gold", style = "pill") =>
    buildGenreTextFlow({ genreName: "Drama", voteStr: "8.3", yearStr: "2024", fs: 30, centerX: 200, y: 20, style, parts: { starTone }, starFill: "#112233" })

  it("auto = resa storica (starFill dello stile o oro)", () => {
    expect(f("auto")).toBe(f(undefined))
    expect(f("auto")).toContain('fill="#112233"')
  })
  it("mono eredita il fill del testo, gold forza il gradiente", () => {
    expect(f("mono")).toContain('fill="inherit"')
    expect(f("mono")).not.toContain("#112233")
    expect(f("gold")).toContain('fill="url(#starg)"')
  })
  it("gold porta la def del gradiente anche negli stili che non l'avevano", () => {
    const sep = (t?: "auto" | "gold") => buildGenreEditorialSvg("Drama", "8.3", "2024", 30, { starTone: t }).svg
    expect(sep("auto")).toBe(sep(undefined))
    expect(sep("auto")).not.toContain("starg")
    expect(sep("gold")).toContain('id="starg"')
    expect(sep("gold")).toContain('fill="url(#starg)"')
  })
  it("resolver gstar", () => {
    const q = (s: string) => new URLSearchParams(s)
    expect(resolveGenreStarTone(q("gstar=mono"), "gold", "auto")).toBe("mono")
    expect(resolveGenreStarTone(q("gstar=x"), "gold", "auto")).toBe("gold")
    expect(resolveGenreStarTone(q(""), undefined, undefined)).toBe("auto")
  })
})
