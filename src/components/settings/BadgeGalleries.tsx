"use client"

/** Style galleries and choices of the badges, the same in the settings and in the title editor. */
import type { ReactNode } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import { separateStyleLabel } from "@/components/ui/SeparateRatingsStylePicker"
import {
  RANK_BADGE_VARIANTS,
  RANK_RIBBON_VARIANTS,
  rankSwatch,
  type RankBadgeVariant,
  type RankingAppearance,
  type RankRibbonVariant,
} from "@/components/RankingAppearanceSelector"
import { extraOptions } from "@/components/settings/badge-defaults/extra-style-options"
import { LogoTiles } from "@/components/settings/LogoTiles"
import { Choices, LINK_BUTTON, Row, RowSelect } from "@/components/settings/SettingsRows"
import { SAMPLE_ACCENT, STRIP, StyleGallery, styleSummary, type StyleDrawing } from "@/components/settings/StyleGallery"
import { styleLabel } from "@/components/ui/BadgeStyleSelector"
import { EXTRA_STYLE_GROUPS, GENRE_STYLE_GROUPS, QUALITY_STYLE_GROUPS, RANK_VARIANT_GROUPS, SEPARATE_STYLE_GROUPS, type StyleGroup } from "@/lib/badge-style-groups"
import {
  AGE_BADGE_STYLES, BADGE_STYLES, QUALITY_BADGE_STYLES, columnNotchMaterialOf, isAgeBadgeStyle, isBottomSeparateRatingsStyle,
  isRingBottomStyle, isRingColumnStyle, notchMaterialOf, ringVoteVariantOf,
  type AgeBadgeStyle, type AwardBadgeMode, type BadgeFont, type BadgeStyle, type ExtraBadgeStyle, type QualityGroupLayout, type SeparateRatingsStyle,
} from "@/lib/badge-styles"
import {
  buildAgeArtworkSvg, buildAgeEmphasisSvg, buildAgeKnockoutSvg, buildEditorialMarkSvg, buildGradientMarkSvg,
  buildNotchSvg, buildQualityBadgeSvg, buildQualityKnockoutSvg, buildQualityNakedSvg, buildQualityNotchGroupSvg,
  buildStripBadgeSvg, type AgeEmphasisStyle,
} from "@/lib/badge-svg-shared"
import { buildQualityListSvg } from "@/lib/badge-svg/quality-list"
import { QUALITY_MARK_OPTIONS } from "@/lib/quality-badge-pack"
import { GRADIENT_TIER_INK, PREMIUM_PLATE_BG, PREMIUM_PLATE_STROKE, premiumAccentHex, qualityBadgeIconPath } from "@/lib/quality-badge-styles"
import { UI_RATING_SOURCES } from "@/lib/rating-weights"
import { REGIONS, regionName } from "@/lib/regions"
import type { NetworkLogoStyle } from "@/lib/types"
import type { GenreSeparator, GenreStarTone } from "@/lib/badge-svg/genre-basic"
import { buildHouseExtraSvg, buildHouseGenreSvg, buildHouseRankingSvg } from "@/lib/badge-svg/house"

// One list of looks for ribbon, plain number and badge, which are three saved values today.
type RankLook = `ribbon-${RankRibbonVariant}` | "number" | RankBadgeVariant
const RIBBON_LOOKS = RANK_RIBBON_VARIANTS.map((v): RankLook => `ribbon-${v}`)
export const RANK_LOOKS: readonly RankLook[] = [...RIBBON_LOOKS, "number", ...RANK_BADGE_VARIANTS]
const GROUPS: readonly StyleGroup[] = [
  { id: "ribbon", labelKey: "ui.ribbon", members: RIBBON_LOOKS },
  ...RANK_VARIANT_GROUPS,
]
const lookLabel = (look: string, t: (key: string) => string) => styleLabel(look.replace("ribbon-", ""), t)

/** Renderer input of one look: the same pairs the old selector previews. */
function lookSwatch(look: string) {
  if (look === "number") return { style: "number" as const, ribbon: true }
  return look.startsWith("ribbon-")
    ? rankSwatch("ribbon", look.slice("ribbon-".length) as RankRibbonVariant)
    : rankSwatch("badge", look as RankBadgeVariant)
}

/** Sample number in one look, from the builder of the real poster. */
export function drawRankLook(look: string, period: string, font: BadgeFont, side: "left" | "right" = "left"): StyleDrawing {
  const { style, ribbon } = lookSwatch(look)
  return buildHouseRankingSvg({ rank: 3, label: period, pw: STRIP, style, ribbon, accentColor: SAMPLE_ACCENT, font, side })
}

/** The three saved values of the ranking badge, read and written as one look. */
export function rankLook(top: {
  appearance: RankingAppearance
  variant: RankBadgeVariant
  ribbonVariant: RankRibbonVariant
  handleAppearance: (a: RankingAppearance) => void
  handleVariant: (v: RankBadgeVariant) => void
  handleRibbonVariant: (v: RankRibbonVariant) => void
}) {
  const look: RankLook =
    top.appearance === "nastro" ? `ribbon-${top.ribbonVariant}` : top.appearance === "numero" ? "number" : top.variant
  const setLook = (next: string) => {
    if (next === "number") top.handleAppearance("numero")
    else if (next.startsWith("ribbon-")) top.handleRibbonVariant(next.slice("ribbon-".length) as RankRibbonVariant)
    else top.handleVariant(next as RankBadgeVariant)
  }
  return { look, setLook }
}

export const rankLookSummary = (look: string, t: (key: string) => string) => styleSummary(look, GROUPS, t, lookLabel)

export function RankLookGallery({ value, onChange, font, side, note }: {
  value: string
  onChange: (look: string) => void
  font: BadgeFont
  side: "left" | "right"
  note?: ReactNode
}) {
  const { t } = useT()
  return (
    <StyleGallery
      title={t("ui.preStyle")}
      value={value}
      options={RANK_LOOKS}
      groups={GROUPS}
      label={lookLabel}
      draw={(l) => drawRankLook(l, t("badge.today"), font, side)}
      mark={(l) => drawRankLook(l, "", font, side)}
      dock={(l) => (l === "standard" || l === "colored" || l.startsWith("ribbon-") || notchMaterialOf(l) !== null ? "top" : null)}
      onChange={onChange}
      note={note}
    />
  )
}

/** Sample label in one style, from the builder of the real poster. */
export function drawExtraStyle(style: string, label: string, font: BadgeFont): StyleDrawing {
  return buildHouseExtraSvg({ label, pw: STRIP, style: style as ExtraBadgeStyle, accentColor: SAMPLE_ACCENT, font })
}

export function LabelStyleGallery({ value, onChange, font, sample, note }: {
  value: ExtraBadgeStyle
  onChange: (style: ExtraBadgeStyle) => void
  font: BadgeFont
  sample: string
  note?: ReactNode
}) {
  const { t } = useT()
  return (
    <StyleGallery
      title={t("ui.preStyle")}
      value={value}
      options={extraOptions}
      groups={EXTRA_STYLE_GROUPS}
      draw={(s) => drawExtraStyle(s, sample, font)}
      mark={(s) => drawExtraStyle(s, "Aa", font)}
      dock={(s) => (s === "default" || s === "colored" || notchMaterialOf(s) !== null ? "top" : null)}
      onChange={(s) => onChange(s as ExtraBadgeStyle)}
      note={note}
    />
  )
}

export function AwardChoices({ value, onChange }: { value: AwardBadgeMode; onChange: (mode: AwardBadgeMode) => void }) {
  const { t } = useT()
  const awards: ReadonlyArray<{ id: AwardBadgeMode; name: string }> = [
    { id: "badge", name: t("ui.awardModeBadge") },
    { id: "logo", name: t("ui.awardModeLogo") },
    { id: "logo-bare", name: `${t("ui.awardModeLogo")}, ${t("ui.awardLogoBare").toLocaleLowerCase()}` },
    { id: "laurel", name: t("ui.awardModeLaurel") },
  ]
  return <Choices label={t("ui.settingsAwardAs")} options={awards.map((a) => ({ ...a, active: value === a.id, onPick: () => onChange(a.id) }))} />
}

/** Sample row in one style, from the builder of the real poster. */
export function drawGenreStyle(style: string, look: {
  genre: string
  year?: string
  vote?: string
  font: BadgeFont
  separator: GenreSeparator
  starTone: GenreStarTone
}): StyleDrawing {
  return buildHouseGenreSvg({
    genreName: look.genre,
    voteStr: look.vote ?? "8.6",
    yearStr: look.year ?? "2024",
    pw: STRIP,
    style: style as BadgeStyle,
    accentColor: SAMPLE_ACCENT,
    font: look.font,
    parts: { separator: look.separator, starTone: look.starTone },
  })
}

export function GenreStyleGallery({ value, onChange, look, options = BADGE_STYLES, note }: {
  value: BadgeStyle
  onChange: (style: BadgeStyle) => void
  look: Parameters<typeof drawGenreStyle>[1]
  options?: readonly BadgeStyle[]
  note?: ReactNode
}) {
  const { t } = useT()
  return (
    <StyleGallery
      title={t("ui.preStyle")}
      value={value}
      options={options}
      groups={GENRE_STYLE_GROUPS}
      draw={(s) => drawGenreStyle(s, look)}
      mark={(s) => drawGenreStyle(s, { ...look, genre: "", year: "" })}
      dock={(s) => (notchMaterialOf(s) !== null ? "bottom" : null)}
      onChange={(s) => onChange(s as BadgeStyle)}
      note={note}
    />
  )
}

/* Separate ratings */

export type Side = "column" | "bottom"
export const sideOf = (style: string): Side => (isBottomSeparateRatingsStyle(style) ? "bottom" : "column")
const isRing = (s: string) => isRingColumnStyle(s) || isRingBottomStyle(s)
export const isNotch = (s: string) => notchMaterialOf(s) !== null || columnNotchMaterialOf(s) !== null

/** Same look in the other place; plain ones become the plain look of that place. */
function moveStyle(style: string, to: Side): SeparateRatingsStyle {
  if (sideOf(style) === to) return style as SeparateRatingsStyle
  if (to === "bottom") {
    if (style === "column-ticks") return "bottom-ticks"
    if (style === "column-bare") return "bottom-verdict"
    if (isNotch(style)) return style.slice("column-".length) as SeparateRatingsStyle
    return (isRing(style) ? `bottom-${style}` : "bottom-pills") as SeparateRatingsStyle
  }
  if (isNotch(style)) return `column-${style}` as SeparateRatingsStyle
  if (style === "bottom-ticks") return "column-ticks"
  if (style === "bottom-verdict") return "column-bare"
  return (isRing(style) ? style.slice("bottom-".length) : "column") as SeparateRatingsStyle
}

const membersOf = (side: Side) => SEPARATE_STYLE_GROUPS.find((g) => g.id === side)?.members ?? []
const groupsOf = (side: Side): readonly StyleGroup[] => [
  { id: "rings", labelKey: "ui.sepRings", members: membersOf(side).filter(isRing) },
  { id: "notch", labelKey: "ui.notch", members: membersOf(side).filter(isNotch) },
]

const SAMPLES = [
  { logo: "/rating/imdb.svg", plate: "#f6c700", arc: "#f6c700", vote: 8.4, inset: 0.14 },
  { logo: "/rating/tmdb.svg", plate: "#032541", arc: "#3cbec9", vote: 8.1, inset: 0.14 },
  { logo: "/rating/tomatoes.svg", plate: "none", arc: "#f93208", vote: 9.2, inset: 0 },
] as const

/**
 * Three votes in one ring look. The poster draws them on the server around
 * bitmap logos: same proportions here (`ringVoteMarkup`), with the logo files.
 */
export function drawRings(style: string, count: number = SAMPLES.length): StyleDrawing {
  const variant = ringVoteVariantOf(style)
  const [R, stroke, D] = [25, 6, 64]
  const cell = variant === "capsule" ? 112 : D
  const [W, H] = [(cell + 8) * count, D + (variant === "label" ? 12 : 0) + 4]
  const text = (x: number, y: number, size: number, fill: string, vote: number) =>
    `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-family="Inter" font-weight="800" font-size="${size}" fill="${fill}">${vote.toFixed(1)}</text>`
  const cells = SAMPLES.slice(0, count).map((s, i) => {
    const left = 4 + i * (cell + 8)
    const [cx, cy] = [left + D / 2, 2 + D / 2]
    const turn = 2 * Math.PI * R
    const mark = (x: number, y: number, d: number) => {
      const size = d * (1 - 2 * s.inset)
      return `<circle cx="${x}" cy="${y}" r="${d / 2}" fill="${s.plate}"/><image href="${s.logo}" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}"/>`
    }
    const ring = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="${stroke}"/>` +
      `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${s.arc}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${(turn * s.vote) / 10} ${turn}" transform="rotate(-90 ${cx} ${cy})"/>`
    const disc = `<circle cx="${cx}" cy="${cy}" r="${R + stroke}" fill="rgba(8,10,16,0.72)" stroke="rgba(255,255,255,0.3)"/>`
    if (variant === "number") {
      const b = R * 0.76
      return disc + ring + text(cx, cy, 18, "#fff", s.vote) + `<circle cx="${cx + b}" cy="${cy + b}" r="13" fill="rgba(8,10,16,0.78)"/>` + mark(cx + b, cy + b, 23)
    }
    if (variant === "capsule") {
      return `<rect x="${left}" y="2" width="${cell}" height="${D}" rx="${D / 2}" fill="rgba(8,10,16,0.78)" stroke="rgba(255,255,255,0.3)"/>` +
        ring + mark(cx, cy, 37) + text(left + D + 20, cy, 21, "#fff", s.vote)
    }
    if (variant === "label") {
      return disc + ring + mark(cx, cy, 37) + `<rect x="${cx - 17}" y="${D - 8}" width="34" height="20" rx="10" fill="#f8f8fa"/>` + text(cx, D + 2, 14, "#000", s.vote)
    }
    return disc + ring + mark(cx, cy, 37)
  })
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${cells.join("")}</svg>`, w: variant === "capsule" ? 330 : 250 }
}

/** Verdict, bare numbers and tick slab, with the logo files (the poster draws them on the server). */
function drawEditorial(style: string): StyleDrawing {
  const text = (x: number, y: number, size: number, value: string, anchor = "middle") =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="Inter" font-weight="900" font-size="${size}" fill="#fff">${value}</text>`
  const logo = (s: (typeof SAMPLES)[number], x: number, y: number, size: number) =>
    `<image href="${s.logo}" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}"/>`
  const ticks = (x: number, y: number, vote: number) =>
    [0, 1, 2, 3, 4].map((i) => `<rect x="${x + i * 9}" y="${y}" width="7" height="10" rx="2" fill="${i < Math.round(vote / 2) ? "#22c55e" : "rgba(255,255,255,0.22)"}"/>`).join("")
  const slab = (w: number, h: number) => `<rect width="${w}" height="${h}" rx="12" fill="#0d0f12"/>`
  let body: string
  let W = 150
  const H = 74
  if (style === "bottom-verdict") {
    body = slab(W, H) + text(75, 40, 36, SAMPLES[0].vote.toFixed(1)) +
      SAMPLES.slice(1).map((s, i) => logo(s, 34 + i * 64, 59, 14) + text(46 + i * 64, 64, 14, s.vote.toFixed(1), "start")).join("")
  } else if (style === "column-bare") {
    W = 84
    body = slab(W, H) + logo(SAMPLES[0], 42, 18, 24) + text(42, 62, 34, SAMPLES[0].vote.toFixed(1))
  } else if (style === "column-ticks") {
    body = slab(W, H) + SAMPLES.map((s, i) => logo(s, 18, 15 + i * 22, 17) + ticks(40, 10 + i * 22, s.vote) + text(138, 20 + i * 22, 15, s.vote.toFixed(1), "end")).join("")
  } else {
    body = slab(W, H) + SAMPLES.map((s, i) => {
      const cx = 25 + i * 50
      return logo(s, cx, 18, 20) + text(cx, 48, 18, s.vote.toFixed(1)) + ticks(cx - 21.5, 56, s.vote)
    }).join("")
  }
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${body}</svg>`, w: W }
}

/**
 * Family mark of the styles without rings or slab: they have no variant tile,
 * so this stands only for the shape of the badge.
 */
function drawPlain(style: string): StyleDrawing {
  if (style === "bottom-verdict" || style === "column-bare" || style.endsWith("-ticks")) return drawEditorial(style)
  const column = style === "column"
  const bare = style === "bottom-mono" || style === "bottom-color"
  const [step, H] = [column ? 44 : 50, 56]
  const shown = SAMPLES.slice(0, column ? 1 : SAMPLES.length)
  const W = step * shown.length
  const plate = (x: number, w: number, r: number) => `<rect x="${x}" width="${w}" height="${H}" rx="${r}" fill="#f4f4f5"/>`
  const cells = shown.map((s, i) => {
    const mid = step * i + step / 2
    const face = bare ? "" : style === "bottom-bar" ? "" : plate(mid - 22, 44, 13)
    const logo = `<circle cx="${mid}" cy="18" r="13" fill="${style === "bottom-mono" ? "#d4d4d8" : s.plate}"/><image href="${s.logo}" x="${mid - 10}" y="8" width="20" height="20"${style === "bottom-mono" ? ' style="filter:grayscale(1)"' : ""}/>`
    return `${face}${logo}<text x="${mid}" y="43" text-anchor="middle" dominant-baseline="central" font-family="Inter" font-weight="900" font-size="18" fill="${bare ? "#fff" : "#111"}">${s.vote.toFixed(1)}</text>`
  })
  const band = style === "bottom-bar" ? plate(0, W, 0) : ""
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${band}${cells.join("")}</svg>`, w: W }
}

/** Slab of one material, from the builder of the real poster: bottom step or tab on the right edge. */
function drawNotch(style: string): StyleDrawing {
  const side = columnNotchMaterialOf(style)
  const { svg, w } = buildNotchSvg("8.4", "", "", side ? 17 : 24, null, false, side ?? notchMaterialOf(style) ?? "crema", side ? "right" : "bottom")
  return side
    ? { svg: svg.replace("<svg ", '<svg preserveAspectRatio="xMaxYMid meet" '), w: w * 2.2 }
    : { svg, w: w * 1.3 }
}

/** "Enable all" and "IMDb only". */
export function RatingSourceActions({ sources, onChange }: { sources: readonly string[]; onChange: (sources: string[]) => void }) {
  const { t } = useT()
  return (
    <span className="flex flex-wrap justify-end gap-x-4">
      {sources.length !== UI_RATING_SOURCES.length && (
        <button type="button" className={LINK_BUTTON} onClick={() => onChange(UI_RATING_SOURCES.map((s) => s.id))}>{t("ui.enableAll")}</button>
      )}
      <button type="button" className={LINK_BUTTON} disabled={sources.length === 1 && sources[0] === "imdb"} onClick={() => onChange(["imdb"])}>{t("ui.sourcesImdbOnly")}</button>
    </span>
  )
}

export function RatingSourceTiles({ sources, onChange, className }: {
  sources: readonly string[]
  onChange: (sources: string[]) => void
  /** Columns of the grid. */
  className: string
}) {
  const { t } = useT()
  return (
    <LogoTiles
      label={t("ui.ratingSources")}
      className={className}
      tiles={UI_RATING_SOURCES.map((s) => {
        const picked = sources.includes(s.id)
        return {
          id: s.id,
          name: t(s.labelKey),
          on: picked,
          logo: <RatingSourceIcon id={s.id} className="h-7 w-12" />,
          onPick: () => {
            // At least one always stays on.
            if (picked && sources.length === 1) return
            onChange(picked ? sources.filter((id) => id !== s.id) : [...sources, s.id])
          },
        }
      })}
    />
  )
}

/** Column on the side or strip at the bottom. */
export function SeparateSideRow({ style, onChange }: { style: string; onChange: (style: SeparateRatingsStyle) => void }) {
  const { t } = useT()
  const side = sideOf(style)
  return (
    <Row
      label={t("ui.settingsWhere")}
      hint={side === "bottom" ? t(isNotch(style) ? "ui.separateRatingsNotchHint" : "ui.separateRatingsBottomHint") : undefined}
    >
      <Choices
        label={t("ui.settingsWhere")}
        options={(["column", "bottom"] as const).map((s) => ({
          id: s,
          name: t(s === "column" ? "ui.sepGroupColumn" : "ui.sepGroupBottom"),
          active: side === s,
          onPick: () => { if (side !== s) onChange(moveStyle(style, s)) },
        }))}
      />
    </Row>
  )
}

export function SeparateStyleGallery({ style, isLandscape, onChange, note }: {
  style: string
  isLandscape: boolean
  onChange: (style: SeparateRatingsStyle) => void
  note?: ReactNode
}) {
  const { t } = useT()
  const side = sideOf(style)
  return (
    <StyleGallery
      key={side}
      title={t("ui.preStyle")}
      value={style}
      options={membersOf(side).filter((s) => !(isLandscape && s === "bottom-bar"))}
      groups={groupsOf(side)}
      label={separateStyleLabel}
      draw={(s) => (isNotch(s) ? drawNotch(s) : drawRings(s))}
      mark={(s) => (isNotch(s) ? drawNotch(s) : isRing(s) ? drawRings(s, 1) : drawPlain(s))}
      dock={(s) => (s === "bottom-bar" ? "bottom" : !isNotch(s) ? null : side === "bottom" ? "bottom" : "end")}
      onChange={(s) => onChange(s as SeparateRatingsStyle)}
      note={note}
    />
  )
}

/* Quality and age */

/** Size of the badge text on the strip, as on the poster. */
const FS = Math.round((17 * STRIP) / 380)
/** These badges are small: the tile shows them from closer. */
const ZOOM = 2.2

/** Finished picture the poster embeds as it is. */
const picture = (href: string, w: number, h: number): StyleDrawing => ({
  // Root-relative: the settings also live under `/configure`, where a bare path 404s.
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><image href="${href.startsWith("/") ? href : `/${href}`}" width="${w}" height="${h}"/></svg>`,
  w: (40 * w) / h,
})

/** The poster repaints the color badge: outer frame, plate and gold letters. */
function premiumPicture(): StyleDrawing {
  const gold = premiumAccentHex("gold")
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(gold.slice(i, i + 2), 16) / 255)
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 414.888"><defs><clipPath id="in"><rect x="17" y="17" width="478" height="380.888" rx="63"/></clipPath>` +
      `<filter id="gold" color-interpolation-filters="sRGB"><feColorMatrix values="${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0"/></filter></defs>` +
      `<rect x="8" y="8" width="496" height="398.888" rx="72" fill="${PREMIUM_PLATE_BG}" stroke="${PREMIUM_PLATE_STROKE}" stroke-width="16"/>` +
      `<g clip-path="url(#in)"><image href="/${qualityBadgeIconPath("color", "4K")}" width="512" height="414.888" filter="url(#gold)"/></g></svg>`,
    w: (31 * 512) / 414.888,
  }
}

/** Notch slab, flush with the right edge as on the poster. */
function notchSlab(style: string, content: { tier?: string; age?: string }): StyleDrawing | null {
  const material = notchMaterialOf(style)
  if (!material) return null
  const { svg, w } = buildQualityNotchGroupSvg(content, FS, null, false, material, "right")
  return { svg: svg.replace("<svg ", '<svg preserveAspectRatio="xMaxYMid meet" '), w: w * ZOOM }
}

const zoomed = ({ svg, w }: { svg: string; w: number }): StyleDrawing => ({ svg, w: w * ZOOM })

/** 4K badge in one style, from the builders and the files of the real poster. */
export function drawQualityStyle(style: string): StyleDrawing {
  const label = "4K"
  switch (style) {
    case "color": return zoomed(picture(qualityBadgeIconPath("color", label) ?? "", 512, 414.888))
    case "premium": return zoomed(premiumPicture())
    case "cinema": return zoomed(picture("/quality-badges/cinema/4k.png", 287, 149))
    case "artwork": return zoomed(picture("/quality-badges/artwork/4k.png", 284, 171))
    case "standard": return zoomed(buildQualityBadgeSvg(label, FS, "", "", false))
    case "strip": return zoomed(buildStripBadgeSvg([label], FS))
    case "gradient": return zoomed(buildGradientMarkSvg(label, FS, GRADIENT_TIER_INK))
    case "knockout": return zoomed(buildQualityKnockoutSvg(label, FS))
    case "naked": return zoomed(buildQualityNakedSvg(label, FS))
    case "editoriale": return zoomed(buildEditorialMarkSvg(label, FS))
    case "gerarchia":
    case "filetto": return zoomed(buildQualityListSvg(label, FS, style, true, false))
    default: return notchSlab(style, { tier: label }) ?? zoomed(buildAgeEmphasisSvg(label, FS, style as AgeEmphasisStyle))
  }
}

/** Age badge in one style, from the builders of the real poster. */
export function drawAgeStyle(style: string): StyleDrawing {
  const label = "14"
  switch (style) {
    case "standard": return zoomed(buildQualityBadgeSvg(label, FS, "", "", false))
    case "gradient": return zoomed(buildGradientMarkSvg(label, FS, GRADIENT_TIER_INK))
    case "knockout": return zoomed(buildAgeKnockoutSvg(label, FS))
    case "editoriale": return zoomed(buildEditorialMarkSvg(label, FS))
    case "artwork": return zoomed(buildAgeArtworkSvg(label, FS))
    default: return notchSlab(style, { age: label }) ?? zoomed(buildAgeEmphasisSvg(label, FS, style as AgeEmphasisStyle))
  }
}

const dockOf = (style: string) => (notchMaterialOf(style) !== null ? "end" as const : null)

/** Quality marks in a column or side by side. */
export function QualityDirectionRow({ value, onChange }: { value: QualityGroupLayout; onChange: (v: QualityGroupLayout) => void }) {
  const { t } = useT()
  return (
    <Row label={t("ui.qualityGroupLayout")}>
      <Choices
        label={t("ui.qualityGroupLayout")}
        options={([["stacked", "ui.qualityGroupLayoutStacked"], ["row", "ui.qualityGroupLayoutRow"]] as const)
          .map(([id, name]) => ({ id, name: t(name), active: value === id, onPick: () => onChange(id) }))}
      />
    </Row>
  )
}

export function QualityStyleGallery({ value, onChange }: { value: string; onChange: (style: string) => void }) {
  const { t } = useT()
  return (
    <StyleGallery
      title={t("ui.preStyle")}
      value={value}
      options={QUALITY_BADGE_STYLES}
      groups={QUALITY_STYLE_GROUPS}
      draw={drawQualityStyle}
      dock={dockOf}
      onChange={onChange}
    />
  )
}

export function AgeStyleGallery({ value, onChange }: { value: string; onChange: (style: AgeBadgeStyle) => void }) {
  const { t } = useT()
  return (
    <StyleGallery
      title={t("ui.ageBadgeStyle")}
      value={value}
      options={AGE_BADGE_STYLES}
      groups={QUALITY_STYLE_GROUPS}
      draw={drawAgeStyle}
      // The age chip alone makes a smaller slab than the other families: the mark fills it.
      mark={(s) => notchSlab(s, { tier: "14" }) ?? drawAgeStyle(s)}
      dock={dockOf}
      onChange={(s) => { if (isAgeBadgeStyle(s)) onChange(s) }}
    />
  )
}

export function QualityMarkChoices({ label, selected, onChange }: {
  label: string
  selected: readonly string[]
  onChange: (marks: string[]) => void
}) {
  return (
    <Choices
      label={label}
      options={QUALITY_MARK_OPTIONS.map((o) => {
        const on = selected.includes(o.id)
        return { id: o.id, name: o.label, active: on, onPick: () => onChange(on ? selected.filter((f) => f !== o.id) : [...selected, o.id]) }
      })}
    />
  )
}

export function AgeCountrySelect({ value, onChange }: { value: string; onChange: (country: string) => void }) {
  const { t, lang } = useT()
  return (
    <RowSelect label={t("ui.ageBadgeCountry")} value={value} onChange={onChange}>
      {REGIONS.map((r) => <option key={r.code} value={r.code}>{r.flag} {regionName(r, lang)} ({r.code})</option>)}
    </RowSelect>
  )
}

/* Network */

export function NetworkStyleChoices({ value, onChange }: { value: NetworkLogoStyle; onChange: (style: NetworkLogoStyle) => void }) {
  const { t } = useT()
  return (
    <Choices
      label={t("ui.networkLogo")}
      options={[
        { id: "logo", name: t("ui.awardModeLogo"), active: value === "logo", onPick: () => onChange("logo") },
        { id: "icon", name: t("ui.networkStyleIcon"), active: value === "icon", onPick: () => onChange("icon") },
      ]}
    />
  )
}
