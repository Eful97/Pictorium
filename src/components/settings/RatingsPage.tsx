"use client"

import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import { Toggle } from "@/components/Toggle"
import { SepSwatch, separateStyleLabel } from "@/components/ui/SeparateRatingsStylePicker"
import { standardAnchorsReachable } from "@/lib/badge-anchor"
import { SEPARATE_STYLE_GROUPS, type StyleGroup } from "@/lib/badge-style-groups"
import {
  SEPARATE_BADGE_SCALE_UI_MAX,
  SEPARATE_BADGE_SCALE_UI_MIN,
  SEPARATE_BOTTOM_COLORS,
  columnNotchMaterialOf,
  getSeparateBadgeDefaultScale,
  getSeparateRatingsStyleForShape,
  isBottomSeparateRatingsStyle,
  isRingBottomStyle,
  isRingColumnStyle,
  notchMaterialOf,
  ringVoteVariantOf,
  separateBadgeScaleToUI,
  uiToSeparateBadgeScale,
  type SeparateRatingsStyle,
} from "@/lib/badge-styles"
import { buildNotchSvg } from "@/lib/badge-svg-shared"
import { formatRating } from "@/lib/custom-rating/formatter"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { UI_RATING_SOURCES } from "@/lib/rating-weights"
import { LogoTiles } from "@/components/settings/LogoTiles"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { Choices, Group, LINK_BUTTON, Row, SecretField, SOFT_BUTTON } from "@/components/settings/SettingsRows"
import { SingleBadges } from "@/components/settings/SingleBadges"
import { FixedStyleNote, StyleGallery, previewAttrs, type StyleDrawing } from "@/components/settings/StyleGallery"
import { useCustomRatingTest } from "@/components/settings/useCustomRatingTest"
import type { PreviewTarget } from "@/components/settings/useNetworkFollow"
import { usePaintedPlacement, type PaintedPart } from "@/components/settings/usePaintedPlacement"
import { useShapeBadgeDefaults, useShapeBadgeGeometryDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"

type Side = "column" | "bottom"
const sideOf = (style: string): Side => (isBottomSeparateRatingsStyle(style) ? "bottom" : "column")
const isRing = (s: string) => isRingColumnStyle(s) || isRingBottomStyle(s)
const isNotch = (s: string) => notchMaterialOf(s) !== null || columnNotchMaterialOf(s) !== null

/** Same look in the other place; plain ones become the plain look of that place. */
function moveStyle(style: string, to: Side): SeparateRatingsStyle {
  if (sideOf(style) === to) return style as SeparateRatingsStyle
  if (to === "bottom") {
    if (isNotch(style)) return style.slice("column-".length) as SeparateRatingsStyle
    return (isRing(style) ? `bottom-${style}` : "bottom-pills") as SeparateRatingsStyle
  }
  if (isNotch(style)) return `column-${style}` as SeparateRatingsStyle
  return (isRing(style) ? style.slice("bottom-".length) : "column") as SeparateRatingsStyle
}

const COLOR_KEYS = { auto: "ui.sepColorAuto", white: "ui.sepColorWhite", black: "ui.sepColorBlack" } as const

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
export function drawRings(style: string): StyleDrawing {
  const variant = ringVoteVariantOf(style)
  const [R, stroke, D] = [25, 6, 64]
  const cell = variant === "capsule" ? 112 : D
  const [W, H] = [cell * 3 + 24, D + (variant === "label" ? 12 : 0) + 4]
  const text = (x: number, y: number, size: number, fill: string, vote: number) =>
    `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-family="Inter" font-weight="800" font-size="${size}" fill="${fill}">${vote.toFixed(1)}</text>`
  const cells = SAMPLES.map((s, i) => {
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

/** Slab of one material, from the builder of the real poster: bottom step or tab on the right edge. */
function drawNotch(style: string): StyleDrawing {
  const side = columnNotchMaterialOf(style)
  const { svg, w } = buildNotchSvg("8.4", "", "", side ? 17 : 24, null, false, side ?? notchMaterialOf(style) ?? "crema", side ? "right" : "bottom")
  return side
    ? { svg: svg.replace("<svg ", '<svg preserveAspectRatio="xMaxYMid meet" '), w: w * 2.2 }
    : { svg, w: w * 1.3 }
}

function useRatingsValues(shape: BadgeShapeTarget) {
  const ed = usePosterEditor()
  const { isLandscape, scoped, restore } = useShapeBadgeDefaults(shape)
  const [badgesOn, setBadgesOn] = scoped("globalBadges", ed.defaultGlobalBadges, ed.setDefaultGlobalBadges)
  const [rating, setRating] = scoped("badgeRating", ed.defaultBadgeRating, ed.setDefaultBadgeRating)
  const [separate, setSeparate] = scoped("separateRatings", ed.defaultSeparateRatings, ed.setDefaultSeparateRatings)
  const [saved, setStyle] = scoped("separateRatingsStyle", ed.defaultSeparateRatingsStyle, ed.setDefaultSeparateRatingsStyle)
  return {
    ed,
    isLandscape,
    scoped,
    restore,
    setStyle,
    // The horizontal poster has no full-width bar: it shows the pills.
    style: getSeparateRatingsStyleForShape(saved, isLandscape ? "landscape" : "poster") as string,
    shown: badgesOn !== false && rating,
    on: badgesOn !== false && rating && separate,
    sources: ed.defaultRatingSources ?? ["imdb", "tmdb"],
    // The separate ratings are the vote shown another way: they need both.
    turn: (on: boolean) => {
      setSeparate(on)
      if (on && !rating) setRating(true)
      if (on && badgesOn === false) setBadgesOn(true)
    },
  }
}

/** Value shown under the name of the part. */
export function useRatingsSummary(shape: BadgeShapeTarget): string {
  const { t } = useT()
  const { shown, on, sources } = useRatingsValues(shape)
  // The vote itself is hidden (Genre page): nothing of this part is on the poster.
  if (!shown) return t("ui.settingsOff")
  if (sources.length > 1) return t(on ? "ui.settingsRatingSplit" : "ui.settingsRatingAverage", { n: sources.length })
  const only = UI_RATING_SOURCES.find((s) => s.id === sources[0])
  const name = only ? t(only.labelKey) : ""
  return on ? `${t("ui.separateRatings")}, ${name}` : name
}

/** The user's own ratings site: on or off, its address, a test. */
function CustomRatings({ shape, dirty }: { shape: BadgeShapeTarget; dirty: boolean }) {
  const { t } = useT()
  const { ed, scoped } = useRatingsValues(shape)
  const [on, setOn] = scoped("customRatings", ed.defaultCustomRatings, ed.setDefaultCustomRatings)
  const { busy, result, run, errorLabel } = useCustomRatingTest({ blocked: dirty })
  return (
    <Row
      label={t("ui.customRatings")}
      hint={t("ui.customRatingsHint")}
      below={on && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <SecretField
              type="url"
              aria-label={t("ui.customRatingEndpoint")}
              value={ed.defaultCustomRatingEndpoint ?? ""}
              onChange={(e) => ed.setDefaultCustomRatingEndpoint(e.target.value)}
              placeholder="https://example.com/ratings/{imdbId}"
              maxLength={500}
              className="flex-1 basis-60"
            />
            <button type="button" className={SOFT_BUTTON} disabled={busy || dirty} onClick={run}>
              {t(busy ? "ui.customRatingTesting" : "ui.customRatingTest")}
            </button>
          </div>
          <p className="text-[13px] leading-snug text-muted">{t(dirty ? "ui.customRatingSaveFirstHint" : "ui.customRatingKeyHint")}</p>
          {result && (
            <div role="status" className="rounded-xl bg-surface2 px-4 py-3 text-[13px]">
              <p className={`font-semibold ${result.ok ? "text-foreground" : "text-danger"}`}>
                {result.ok ? t("ui.customRatingTestOk") : errorLabel(result.error)} ({result.status ? `${result.status}, ` : ""}{result.ms} ms)
              </p>
              {result.ok && result.ratings?.map((r) => (
                <p key={r.id} className="mt-1 flex justify-between gap-3">
                  <span className="line-clamp-2 min-w-0 leading-snug wrap-anywhere">{r.name}</span>
                  <span className="shrink-0 tabular-nums">{formatRating(r.value, r.format as "decimal" | "percent")}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    >
      <Toggle value={on} onChange={setOn} label={t("ui.customRatings")} />
    </Row>
  )
}

export function RatingsPage({ shape, demoMedia, previewFamily, onPreviewFamilyChange, onOpenLayout, dirty, painted }: {
  shape: BadgeShapeTarget
  demoMedia?: PreviewTarget["demoMedia"]
  previewFamily?: DefaultsPreviewFamily | null
  onPreviewFamilyChange?: (family: DefaultsPreviewFamily) => void
  onOpenLayout: () => void
  /** Unsaved changes: the provider test runs on the saved address. */
  dirty: boolean
  painted?: PaintedPart
}) {
  const { t } = useT()
  const { ed, isLandscape, scoped, restore, on, turn, style, setStyle, sources } = useRatingsValues(shape)
  const geometry = useShapeBadgeGeometryDefaults(isLandscape ? "landscape" : "poster")
  const placed = usePaintedPlacement("separate", shape, painted)
  const [layout] = scoped("posterLayout", ed.defaultPosterLayout, ed.setDefaultPosterLayout)
  const [layoutOthers] = scoped("posterLayoutOthers", ed.defaultPosterLayoutOthers, ed.setDefaultPosterLayoutOthers)
  const [freshScope] = scoped("posterFreshScope", ed.defaultPosterFreshScope, ed.setDefaultPosterFreshScope)
  const [anchor, setAnchor] = scoped("separateAnchor", ed.defaultSeparateAnchor ?? "auto", ed.setDefaultSeparateAnchor)
  const [scale, setScale] = scoped("separateBadgeScale", ed.defaultSeparateBadgeScale, ed.setDefaultSeparateBadgeScale)
  const [x, setX] = scoped("separateBadgeOffsetX", ed.defaultSeparateBadgeOffsetX, ed.setDefaultSeparateBadgeOffsetX)
  const [y, setY] = scoped("separateBadgeOffsetY", ed.defaultSeparateBadgeOffsetY, ed.setDefaultSeparateBadgeOffsetY)
  const side = sideOf(style)
  const styled = !isOnlySceneLayouts(layout, layoutOthers)
  const all = sources.length === UI_RATING_SOURCES.length

  return (
    <div data-testid="ratings-page" {...previewAttrs("ratings", onPreviewFamilyChange)}>
      <Group
        title={t("ui.ratingSources")}
        note={t(on ? "ui.settingsSourcesSeparate" : "ui.ratingSourcesHint")}
        action={(
          <span className="flex gap-4">
            {!all && (
              <button type="button" className={LINK_BUTTON} onClick={() => ed.setDefaultRatingSources(UI_RATING_SOURCES.map((s) => s.id))}>{t("ui.enableAll")}</button>
            )}
            <button type="button" className={LINK_BUTTON} disabled={sources.length === 1 && sources[0] === "imdb"} onClick={() => ed.setDefaultRatingSources(["imdb"])}>{t("ui.sourcesImdbOnly")}</button>
          </span>
        )}
      >
        <LogoTiles
          label={t("ui.ratingSources")}
          className="grid-cols-3 sm:grid-cols-5"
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
                ed.setDefaultRatingSources(picked ? sources.filter((id) => id !== s.id) : [...sources, s.id])
              },
            }
          })}
        />
      </Group>

      <Group>
        <Row label={t("ui.separateRatings")} hint={t("ui.settingsRatingSplitHint")}>
          <Toggle value={on} onChange={turn} label={t("ui.separateRatings")} />
        </Row>
        {on && styled && (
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
                onPick: () => { if (side !== s) setStyle(moveStyle(style, s)) },
              }))}
            />
          </Row>
        )}
      </Group>
      {on && !styled && <FixedStyleNote onOpenLayout={onOpenLayout} />}
      {on && styled && (
        <StyleGallery
          key={side}
          title={t("ui.preStyle")}
          value={style}
          options={membersOf(side).filter((s) => !(isLandscape && s === "bottom-bar"))}
          groups={groupsOf(side)}
          label={separateStyleLabel}
          icon={(s) => <span className="inline-flex"><span className="scale-125"><SepSwatch style={s} onDark /></span></span>}
          draw={(s) => (isNotch(s) ? drawNotch(s) : drawRings(s))}
          dock={(s) => (!isNotch(s) ? null : side === "bottom" ? "bottom" : "end")}
          onChange={(s) => setStyle(s as SeparateRatingsStyle)}
          note={isLandscape && side === "bottom" ? t("ui.separateRatingsBarLandscapeHint") : undefined}
        />
      )}

      <div className="mt-7">
        <Group title={t("ui.settingsVotes")}>
          {on && styled && (style === "bottom-bar" || style === "bottom-pills") && (
            <Row label={t("ui.sepColor")}>
              <Choices
                label={t("ui.sepColor")}
                options={SEPARATE_BOTTOM_COLORS.map((c) => ({
                  id: c,
                  name: t(COLOR_KEYS[c]),
                  active: ed.defaultSepColor === c,
                  onPick: () => ed.setDefaultSepColor(c),
                }))}
              />
            </Row>
          )}
          {on && (
            <Row label={t("ui.separateNativeScale")} hint={t("ui.separateNativeScaleHint")}>
              <Toggle value={ed.defaultSeparateNativeScale} onChange={ed.setDefaultSeparateNativeScale} label={t("ui.separateNativeScale")} />
            </Row>
          )}
          <CustomRatings shape={shape} dirty={dirty} />
        </Group>
      </div>

      {on && styled && (
        <div className="mt-7">
          <PlacementGroup
            anchorLabel={t("ui.separateAnchor")}
            anchor={side === "column" && standardAnchorsReachable(layout, freshScope, layoutOthers) ? anchor : undefined}
            onAnchor={(v) => setAnchor(v as typeof anchor)}
            autoOnly
            sized
            scale={separateBadgeScaleToUI(scale)}
            scaleRange={[SEPARATE_BADGE_SCALE_UI_MIN, SEPARATE_BADGE_SCALE_UI_MAX]}
            onScale={(v) => setScale(uiToSeparateBadgeScale(v))}
            x={x}
            y={y}
            onX={setX}
            onY={setY}
            lockedX={!isLandscape && style === "bottom-bar" ? t("ui.separateRatingsBarXDisabledHint") : undefined}
            shape={isLandscape ? "landscape" : "portrait"}
            onResetOne={(k) => {
              if (k === "scale") restore("separateBadgeScale", ed.setDefaultSeparateBadgeScale, getSeparateBadgeDefaultScale(ed.defaultSeparateRatingsStyle))
              else if (k === "x") restore("separateBadgeOffsetX", ed.setDefaultSeparateBadgeOffsetX, 0)
              else restore("separateBadgeOffsetY", ed.setDefaultSeparateBadgeOffsetY, 0)
            }}
            onReset={() => geometry.resetFamily("separate")}
            {...placed.props}
          >
            <SingleBadges family="separate" target={{ previewShape: shape, demoMedia, previewFamily }} />
          </PlacementGroup>
        </div>
      )}
    </div>
  )
}
