import sharp from "sharp"
import { describe, it, expect } from "vitest"
import { BADGE_STYLES, RANKING_BADGE_STYLES, EXTRA_BADGE_STYLES, QUALITY_BADGE_STYLES, AGE_BADGE_STYLES, isBottomSeparateRatingsStyle, isSeparateRatingsStyle } from "@/lib/badge-styles"
import { genreBadgeConsumesAccent, topBadgeConsumesAccent } from "@/lib/badge-layout"
import { CREDITS_RULE_WIDTH_FACTOR, buildEditorialLabelSvg, buildEditorialMarkSvg, buildGenreCreditsSvg, buildGenreEditorialSvg, buildGenreGradientBorderSvg, buildGenreSplitSvg, buildGenreTintSvg, buildHouseRankingSvg, buildHouseExtraSvg, mixHex } from "@/lib/badge-svg-shared"
import { accessibleInkHex, buildGenreInkSvg } from "@/lib/badge-svg/genre-styles"
import { buildRankingNumberSvg } from "@/lib/badge-svg/top-badges"
import { renderSVG } from "@/lib/svg-badge"
import { renderSeparateRatingStack } from "@/lib/separate-rating-renderer"
import { insertFrostedGlassUnderlays, type PosterComposite } from "@/lib/poster-render-helpers"

const ACCENT = "#e5303a"

describe("new badge styles: enums and accent gating", () => {
  it("adds the new styles to their families", () => {
    for (const s of ["tinta", "sfumato", "split", "editoriale"]) expect(BADGE_STYLES as readonly string[]).toContain(s)
    for (const s of ["tinta", "sfumato"]) {
      expect(RANKING_BADGE_STYLES as readonly string[]).toContain(s)
      expect(EXTRA_BADGE_STYLES as readonly string[]).toContain(s)
    }
    expect(isSeparateRatingsStyle("rings")).toBe(true)
    // rings is a COLUMN variant, never a bottom row
    expect(isBottomSeparateRatingsStyle("rings")).toBe(false)
  })

  it("only accent-painting styles sample the accent", () => {
    expect(genreBadgeConsumesAccent("tinta")).toBe(true)
    expect(genreBadgeConsumesAccent("sfumato")).toBe(true)
    expect(genreBadgeConsumesAccent("split")).toBe(true)
    expect(genreBadgeConsumesAccent("editoriale")).toBe(false)
    expect(topBadgeConsumesAccent({ topBadgeType: "rank", rankingBadgeStyle: "tinta" })).toBe(true)
    expect(topBadgeConsumesAccent({ topBadgeType: "extra", rankingBadgeStyle: "default", extraBadgeStyle: "sfumato" })).toBe(true)
  })
})

describe("new genre builders", () => {
  it("tinta tints plate and ink from the accent, neutral without one", () => {
    const { svg } = buildGenreTintSvg("Crime", "8.0", "2006", 28, ACCENT, false)
    expect(svg).toContain(`fill="${ACCENT}" fill-opacity="0.32"`)
    expect(svg).toContain(`fill="${mixHex(ACCENT, 0.78)}"`)
    // Bordo accent al 60% (mai oltre 1).
    expect(svg).toContain(`stroke="${ACCENT}" stroke-opacity="0.6"`)
    expect(buildGenreTintSvg("Crime", "8.0", "2006", 28, "#555555", false).svg).toContain('fill="#ffffff" fill-opacity="0.32"')
  })

  it("sfumato strokes the plate with an accent gradient", () => {
    const { svg } = buildGenreGradientBorderSvg("Crime", "8.0", "2006", 28, ACCENT, false)
    expect(svg).toContain('stroke="url(#gsf)"')
    expect(svg).toContain(`stop-color="${ACCENT}"`)
  })

  it("split puts the vote in the accent cell and genre/year in the satin cell", () => {
    const both = buildGenreSplitSvg("Crime", "8.0", "2006", 28, ACCENT, false)
    expect(both.svg).toContain(`fill="${ACCENT}"`)
    expect(both.svg).toContain('fill="url(#gspl)"')
    expect(both.svg).toContain(">8.0<")
    expect(both.svg).toContain(">Crime<")
    // rating hidden → satin cell only
    const noVote = buildGenreSplitSvg("Crime", "8.0", "2006", 28, ACCENT, false, { showRating: false })
    expect(noVote.svg).not.toContain(`fill="${ACCENT}"`)
    expect(noVote.w).toBeLessThan(both.w)
  })

  it("editoriale is uppercase tracked Oswald with a rule, no plate", () => {
    const { svg } = buildGenreEditorialSvg("Crime", "8.0", "2006", 28)
    expect(svg).toContain(">CRIME<")
    expect(svg).toContain('font-family="Oswald"')
    expect(svg).toContain("letter-spacing=")
    expect(svg).toContain('height="1.5"')
  })

  it("credits is a full-width accent rule over a tracked left-aligned meta row", () => {
    const parts = { showGenre: true, showYear: true, showRating: true }
    const a = buildGenreCreditsSvg("Crime", "8.0", "2006", 37.6, false, ACCENT, 500, parts)
    expect(buildGenreCreditsSvg("Crime", "8.0", "2006", 37.6, false, ACCENT, 500, { ...parts, typeIcon: "movie" }).svg).toContain("fill-rule=\"evenodd\"")
    expect(BADGE_STYLES).toContain("credits")
    expect(genreBadgeConsumesAccent("credits")).toBe(true)
    expect(a.w).toBe(Math.round(500 * CREDITS_RULE_WIDTH_FACTOR))
    // Accent adjusted for contrast, same recipe as `ink`.
    expect(a.svg).toContain(`fill="${accessibleInkHex(ACCENT, false).base}"`)
    expect(a.svg).toContain(">CRIME<")
    expect(a.svg).toContain(">2006<")
    expect(a.svg).toContain("letter-spacing=")
    // Without accent the rule falls back to the neutral ink, never an invented colour.
    const b = buildGenreCreditsSvg("Crime", "8.0", "2006", 37.6, false, undefined, 500, parts)
    expect(b.svg).not.toContain(accessibleInkHex(ACCENT, false).base)
    // Toggles: no genre, no vote -> only the year segment.
    const c = buildGenreCreditsSvg("Crime", "8.0", "2006", 37.6, false, ACCENT, 500, { showGenre: false, showYear: true, showRating: false })
    expect(c.svg).not.toContain(">CRIME<")
    expect(c.svg).not.toContain("<path")
    // Light band flips the ink and drops the shadow filter.
    const d = buildGenreCreditsSvg("Crime", "8.0", "2006", 37.6, true, ACCENT, 500, parts)
    expect(d.svg).not.toContain("<filter")
    // Raster check: renders to a real bitmap of the declared size.
    return sharp(Buffer.from(a.svg)).png().toBuffer().then((png) => sharp(png).metadata()).then((m) => {
      expect(m.width).toBe(a.w)
      expect(m.height).toBe(a.h)
    })
  })
})

describe("top badges reuse the material builders", () => {
  it("rank and extra render tinta/sfumato plates", () => {
    expect(buildHouseRankingSvg({ rank: 1, label: "Oggi", pw: 380, style: "tinta", accentColor: ACCENT }).svg).toContain('fill-opacity="0.32"')
    expect(buildHouseExtraSvg({ label: "Oscar", pw: 380, style: "sfumato", accentColor: ACCENT }).svg).toContain('stroke="url(#gsf)"')
  })

  it("top tinta/sfumato carry a shadow bleed; bordo/vetro do not", () => {
    // tinta (capsula) e sfumato (forma corner) hanno
    // l'ombra 3D, quindi il loro canvas include il pad ombra e il corpo visibile
    // resta a filo del bordo alto (`bleed.y === 0`).
    for (const style of ["tinta", "sfumato"] as const) for (const light of [false, true]) {
      const sf = buildHouseRankingSvg({ rank: 1, label: "Oggi", pw: 380, style, accentColor: ACCENT, topLight: light })
      const bo = buildHouseRankingSvg({ rank: 1, label: "Oggi", pw: 380, style: "bordo", accentColor: ACCENT, topLight: light })
      // Ombra: il canvas cresce del pad ombra su tre lati, il corpo no.
      expect(sf.w).toBeGreaterThan(bo.w)
      expect(sf.h).toBeGreaterThan(bo.h)
      expect(sf.bleed).toBeDefined()
      expect(sf.bleed!.y).toBe(0)
      expect(sf.bleed!.h).toBeLessThan(sf.h)
      expect(sf.svg).toContain(`viewBox="0 0 ${sf.w} ${sf.h}"`)
      const ex = buildHouseExtraSvg({ label: "Oscar", pw: 380, style, accentColor: ACCENT, topLight: light })
      const exBo = buildHouseExtraSvg({ label: "Oscar", pw: 380, style: "bordo", accentColor: ACCENT, topLight: light })
      expect(ex.w).toBeGreaterThan(exBo.w)
      expect(ex.bleed).toBeDefined()
      expect(ex.bleed!.y).toBe(0)
    }
    // bordo/vetro restano rettangoli arrotondati senza pad ombra.
    for (const style of ["bordo", "vetro"] as const) {
      const b = buildHouseRankingSvg({ rank: 1, label: "Oggi", pw: 380, style, accentColor: ACCENT })
      expect(b.bleed).toBeUndefined()
    }
  })
})

describe("top frame styles share the corner shape", () => {
  it("bordo/vetro/sfumato use the corner height and radius", () => {
    const shape = (svg: string) => svg.match(/<rect [^>]*height="([\d.]+)" rx="(\d+)"/)!
    for (const build of [
      (style: "corner" | "bordo" | "vetro" | "sfumato") => buildHouseRankingSvg({ rank: 1, label: "Oggi", pw: 380, style }),
      (style: "corner" | "bordo" | "vetro" | "sfumato") => buildHouseExtraSvg({ label: "Oscar", pw: 380, style }),
    ]) {
      const [, h, rx] = shape(build("corner").svg)
      for (const style of ["bordo", "vetro", "sfumato"] as const) {
        const [, sh, srx] = shape(build(style).svg)
        expect(srx, style).toBe(rx)
        // bordo/sfumato disegnano il rect rientrato dello spessore del filo.
        expect(Math.abs(Number(h) - Number(sh)), style).toBeLessThanOrEqual(2)
      }
    }
  })
})

describe("editoriale across families", () => {
  it("is offered for rank, extra, quality and age", () => {
    for (const list of [RANKING_BADGE_STYLES, EXTRA_BADGE_STYLES, QUALITY_BADGE_STYLES, AGE_BADGE_STYLES]) {
      expect(list as readonly string[]).toContain("editoriale")
    }
  })

  it("top label is uppercase tracked Oswald with a rule below the text", () => {
    const { svg } = buildEditorialLabelSvg("#1 Oggi", 30)
    expect(svg).toContain(">#1 OGGI<")
    expect(svg).toContain('font-family="Oswald"')
    const textY = Number(svg.match(/<text[^>]* y="([\d.]+)"/)![1])
    const ruleY = Number(svg.match(/<rect[^>]* y="([\d.]+)"/)![1])
    expect(ruleY).toBeGreaterThan(textY)
    expect(buildHouseRankingSvg({ rank: 1, label: "Oggi", pw: 380, style: "editoriale" }).svg).toContain(">#1 OGGI<")
  })

  it("quality mark keeps the shared text box and pins the group column", () => {
    const natural = buildEditorialMarkSvg("4K", 17)
    const pinned = buildEditorialMarkSvg("HDR10+", 17, natural.w - 28)
    expect(pinned.w).toBe(natural.w)
    expect(pinned.svg).toContain(">HDR10+<")
  })
})

describe("ranking number optical centering", () => {
  it("keeps the '1' centred on its ink, not on its advance", async () => {
    const gutters = async (rank: number, font: "inter" | "oswald" | "barlow-condensed") => {
      const b = buildRankingNumberSvg(rank, 500, font)
      const png = await renderSVG(b.svg, b.w)
      const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      let minX = 1e9, maxX = -1
      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          if (data[(y * info.width + x) * 4 + 3] < 160) continue
          if (x < minX) minX = x
          if (x > maxX) maxX = x
        }
      }
      return minX - (info.width - 1 - maxX)
    }
    for (const font of ["inter", "oswald", "barlow-condensed"] as const) {
      // Prima della correzione: -7px su Inter/Oswald, -4px su Barlow.
      expect(Math.abs(await gutters(1, font))).toBeLessThanOrEqual(2)
      expect(Math.abs(await gutters(11, font))).toBeLessThanOrEqual(2)
      // Ogni altro numerale non è toccato.
      expect(Math.abs(await gutters(23, font))).toBeLessThanOrEqual(3)
    }
  })
})

describe("ink accent readability", () => {
  it("lifts a deep accent to 4.5:1 on a dark band, leaving a legible one intact", () => {
    // #032541 (TMDB navy) misurato 1.59:1 su una banda scura prima del lift.
    const lifted = buildGenreInkSvg("Action", "7.8", "2024", 28.6, "#032541", "rgba(229,231,235,1)", 0, undefined, "inter", undefined, false)
    expect(lifted.svg).not.toContain('stop-color="#032541"')
    // #22C55E è già a 9.5:1: nessun lift, solo lo schiarimento di stile.
    const intact = buildGenreInkSvg("Action", "7.8", "2024", 28.6, "#22C55E", "rgba(229,231,235,1)", 0, undefined, "inter", undefined, false)
    expect(intact.svg).toContain(`stop-color="${mixHex("#22C55E", 0.55)}"`)
    // Senza banda dichiarata (chiamanti storici) resta il gradiente storico.
    const legacy = buildGenreInkSvg("Action", "7.8", "2024", 28.6, "#032541", "rgba(229,231,235,1)", 0)
    expect(legacy.svg).toContain(`stop-color="${mixHex("#032541", 0.55)}"`)
  })
})

describe("rings separate ratings", () => {
  it("draws one progress ring per provider, score-colored", async () => {
    const stack = await renderSeparateRatingStack([{ id: "imdb", value: 8.7 }, { id: "tomatoes", value: 5.4 }], 380, false, "inter", 100, null, "rings")
    expect(stack).not.toBeNull()
    expect(stack!.items).toHaveLength(2)
    // rings are taller than the pill rows and stay one bitmap
    const pills = await renderSeparateRatingStack([{ id: "imdb", value: 8.7 }, { id: "tomatoes", value: 5.4 }], 380, false, "inter", 100)
    expect(stack!.h).toBeGreaterThan(pills!.h)
  })
})

describe("real frosted glass underlay", () => {
  it("inserts a blurred patch, shaped by the plate, right below the glass layer", async () => {
    const W = 100, H = 60
    // Base: left half red, right half blue → blur mixes them under the plate.
    const base = sharp(await sharp({ create: { width: W, height: H, channels: 3, background: "#ff0000" } })
      .composite([{ input: await sharp({ create: { width: W / 2, height: H, channels: 3, background: "#0000ff" } }).png().toBuffer(), left: W / 2, top: 0 }])
      .png().toBuffer())
    const plate = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="60" height="20"><rect width="60" height="20" rx="10" fill="#ffffff" fill-opacity="0.2"/></svg>`)).png().toBuffer()
    const glassLayer: PosterComposite = { input: plate, top: 20, left: 20 }
    const other: PosterComposite = { input: plate, top: 0, left: 0 }
    const layers = [other, glassLayer]
    await insertFrostedGlassUnderlays(base, layers, new Set([glassLayer]), W, H)
    expect(layers).toHaveLength(3)
    expect(layers[2]).toBe(glassLayer)
    const patch = layers[1]
    expect([patch.left, patch.top]).toEqual([20, 20])
    const { data, info } = await sharp(patch.input).raw().toBuffer({ resolveWithObject: true })
    const at = (x: number, y: number) => data.slice((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + info.channels)
    // Centre straddles the red/blue edge → blurred mix; plate corner → transparent.
    const c = at(30, 10)
    expect(c[0]).toBeGreaterThan(40)
    expect(c[2]).toBeGreaterThan(40)
    expect(at(0, 0)[3]).toBe(0)
  })

  it("does nothing without glass layers", async () => {
    const layers: PosterComposite[] = []
    await insertFrostedGlassUnderlays(sharp({ create: { width: 10, height: 10, channels: 3, background: "#000" } }), layers, new Set(), 10, 10)
    expect(layers).toHaveLength(0)
  })
})
