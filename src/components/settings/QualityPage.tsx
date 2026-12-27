"use client"

import { useState } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { BadgePreview } from "@/components/ui/BadgeStyleSelector"
import { KNOWN_VIDEO_FORMATS } from "@/lib/av-specs"
import { standardAnchorsReachable } from "@/lib/badge-anchor"
import { QUALITY_STYLE_GROUPS } from "@/lib/badge-style-groups"
import { AGE_BADGE_STYLES, DEFAULT_QUALITY_BADGE_OFFSET_X, DEFAULT_QUALITY_BADGE_OFFSET_Y, QUALITY_BADGE_STYLES, isAgeBadgeStyle, notchMaterialOf, type QualityBadgeStyle } from "@/lib/badge-styles"
import {
  buildAgeArtworkSvg,
  buildAgeEmphasisSvg,
  buildAgeKnockoutSvg,
  buildEditorialMarkSvg,
  buildGradientMarkSvg,
  buildQualityBadgeSvg,
  buildQualityKnockoutSvg,
  buildQualityNakedSvg,
  buildQualityNotchGroupSvg,
  buildStripBadgeSvg,
  type AgeEmphasisStyle,
} from "@/lib/badge-svg-shared"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import { QUALITY_MARK_OPTIONS, type QualityMarkId } from "@/lib/quality-badge-pack"
import { GRADIENT_TIER_INK, PREMIUM_PLATE_BG, PREMIUM_PLATE_STROKE, premiumAccentHex, qualityBadgeIconPath } from "@/lib/quality-badge-styles"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { REGIONS } from "@/lib/regions"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { Choices, Group, Row, RowSelect } from "@/components/settings/SettingsRows"
import { SingleBadges } from "@/components/settings/SingleBadges"
import { FixedStyleNote, STRIP, StyleGallery, previewAttrs, styleSummary, type StyleDrawing } from "@/components/settings/StyleGallery"
import type { PreviewTarget } from "@/components/settings/useNetworkFollow"
import { usePaintedPlacement, type PaintedPart } from "@/components/settings/usePaintedPlacement"
import { useShapeBadgeDefaults, useShapeBadgeGeometryDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"

/** Size of the badge text on the strip, as on the poster. */
const FS = Math.round((17 * STRIP) / 380)
/** These badges are small: the tile shows them from closer. */
const ZOOM = 2.2

/** Finished picture the poster embeds as it is. */
const picture = (href: string, w: number, h: number): StyleDrawing => ({
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><image href="${href}" width="${w}" height="${h}"/></svg>`,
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
      `<g clip-path="url(#in)"><image href="${qualityBadgeIconPath("color", "4K")}" width="512" height="414.888" filter="url(#gold)"/></g></svg>`,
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

function useQualityValues(shape: BadgeShapeTarget) {
  const ed = usePosterEditor()
  const { isLandscape, scoped, restore } = useShapeBadgeDefaults(shape)
  const [quality, setQuality] = scoped("badgeQuality", ed.defaultBadgeQuality, ed.setDefaultBadgeQuality)
  const [age, setAge] = scoped("ageBadge", ed.defaultAgeBadge, ed.setDefaultAgeBadge)
  const [style, setStyle] = scoped("qualityBadgeStyle", ed.defaultQualityBadgeStyle, ed.setDefaultQualityBadgeStyle)
  const [ageStyle, setAgeStyle] = scoped("ageBadgeStyle", ed.defaultAgeBadgeStyle, ed.setDefaultAgeBadgeStyle)
  const [badgesOn] = scoped("globalBadges", ed.defaultGlobalBadges, ed.setDefaultGlobalBadges)
  return { ed, isLandscape, scoped, restore, quality, setQuality, age, setAge, style, setStyle, ageStyle, setAgeStyle, badgesOn }
}

/** Value shown under the name of the part. */
export function useQualitySummary(shape: BadgeShapeTarget): string {
  const { t } = useT()
  const { quality, age, style, ageStyle, badgesOn } = useQualityValues(shape)
  if (quality) return styleSummary(style, QUALITY_STYLE_GROUPS, t)
  return age && badgesOn !== false ? styleSummary(ageStyle, QUALITY_STYLE_GROUPS, t) : t("ui.settingsOff")
}

export function QualityPage({ shape, demoMedia, previewFamily, onPreviewFamilyChange, onOpenLayout, painted }: {
  shape: BadgeShapeTarget
  demoMedia?: PreviewTarget["demoMedia"]
  previewFamily?: DefaultsPreviewFamily | null
  onPreviewFamilyChange?: (family: DefaultsPreviewFamily) => void
  onOpenLayout: () => void
  painted?: PaintedPart
}) {
  const { t } = useT()
  const { ed, isLandscape, scoped, restore, quality, setQuality, age, setAge, style, setStyle, ageStyle, setAgeStyle, badgesOn } = useQualityValues(shape)
  const geometry = useShapeBadgeGeometryDefaults(isLandscape ? "landscape" : "poster")
  const placed = usePaintedPlacement("quality", shape, painted)
  const [formats, setFormats] = scoped("videoFormats", ed.defaultVideoFormats, ed.setDefaultVideoFormats)
  const [country, setCountry] = scoped("ageCountry", ed.defaultAgeCountry, ed.setDefaultAgeCountry)
  const [layout] = scoped("posterLayout", ed.defaultPosterLayout, ed.setDefaultPosterLayout)
  const [layoutOthers] = scoped("posterLayoutOthers", ed.defaultPosterLayoutOthers, ed.setDefaultPosterLayoutOthers)
  const [freshScope] = scoped("posterFreshScope", ed.defaultPosterFreshScope, ed.setDefaultPosterFreshScope)
  const [anchor, setAnchor] = scoped("qualityAnchor", ed.defaultQualityAnchor ?? "auto", ed.setDefaultQualityAnchor)
  const [scale, setScale] = scoped("qualityBadgeScale", ed.defaultQualityBadgeScale, ed.setDefaultQualityBadgeScale)
  const [x, setX] = scoped("qualityBadgeOffsetX", ed.defaultQualityBadgeOffsetX, ed.setDefaultQualityBadgeOffsetX)
  const [y, setY] = scoped("qualityBadgeOffsetY", ed.defaultQualityBadgeOffsetY, ed.setDefaultQualityBadgeOffsetY)
  // Own style of the age badge: asked for here, or already different when the page opens.
  const [asked, setAsked] = useState(false)
  const ageShown = age && badgesOn !== false
  const same = ageStyle === style
  const ownAgeStyle = !quality || asked || !same
  // Styles that only exist for the quality: the age badge cannot follow them.
  const canFollow = isAgeBadgeStyle(style)
  const selected = (formats ?? KNOWN_VIDEO_FORMATS) as readonly QualityMarkId[]

  const styled = !isOnlySceneLayouts(layout, layoutOthers)

  const pickStyle = (next: string) => {
    if (!ownAgeStyle && isAgeBadgeStyle(next)) setAgeStyle(next)
    setStyle(next as QualityBadgeStyle)
  }
  return (
    <div data-testid="quality-page">
      <Group>
        <div {...previewAttrs("quality", onPreviewFamilyChange)}>
          <Row label={t("ui.badgeQuality")} hint={t("ui.settingsQualityHint")}>
            <Toggle value={quality} onChange={setQuality} label={t("ui.badgeQuality")} />
          </Row>
          {quality && (
            <Row label={t("ui.defaultVideoFormats")}>
              <Choices
                label={t("ui.defaultVideoFormats")}
                options={QUALITY_MARK_OPTIONS.map((o) => {
                  const on = selected.includes(o.id)
                  return { id: o.id, name: o.label, active: on, onPick: () => setFormats((on ? selected.filter((f) => f !== o.id) : [...selected, o.id]) as typeof formats) }
                })}
              />
            </Row>
          )}
        </div>
        <div {...previewAttrs("quality", onPreviewFamilyChange)}>
          <Row label={t("ui.ageBadge")} hint={t("ui.ageBadgeHint")}>
            {age && (
              <RowSelect label={t("ui.ageBadgeCountry")} value={country} onChange={setCountry}>
                {REGIONS.map((r) => <option key={r.code} value={r.code}>{r.flag} {r.label} ({r.code})</option>)}
              </RowSelect>
            )}
            <Toggle value={age} onChange={setAge} label={t("ui.ageBadge")} />
          </Row>
        </div>
      </Group>

      {(quality || ageShown) && !styled && <FixedStyleNote onOpenLayout={onOpenLayout} />}
      {quality && styled && (
        <div {...previewAttrs("quality", onPreviewFamilyChange)}>
          <StyleGallery
            title={t("ui.preStyle")}
            value={style}
            options={QUALITY_BADGE_STYLES}
            groups={QUALITY_STYLE_GROUPS}
            icon={(s) => <span className="inline-flex"><span className="scale-150"><BadgePreview style={s} /></span></span>}
            draw={drawQualityStyle}
            dock={dockOf}
            onChange={pickStyle}
          />
        </div>
      )}
      {ageShown && styled && (
        <div className="mt-4" {...previewAttrs("quality", onPreviewFamilyChange)}>
          {quality && (
            <Row label={t("ui.settingsAgeOwnStyle")} hint={t(ownAgeStyle ? "ui.settingsAgeOwn" : "ui.settingsAgeFollows")}>
              <Toggle
                value={ownAgeStyle}
                disabled={ownAgeStyle && !canFollow}
                label={t("ui.settingsAgeOwnStyle")}
                onChange={(own) => {
                  setAsked(own)
                  if (!own && isAgeBadgeStyle(style)) setAgeStyle(style)
                }}
              />
            </Row>
          )}
          {ownAgeStyle && (
            <StyleGallery
              title={t("ui.ageBadgeStyle")}
              value={ageStyle}
              options={AGE_BADGE_STYLES}
              groups={QUALITY_STYLE_GROUPS}
              icon={(s) => <span className="inline-flex"><span className="scale-150"><BadgePreview style={s} family="age" /></span></span>}
              draw={drawAgeStyle}
              dock={dockOf}
              onChange={(s) => { if (isAgeBadgeStyle(s)) setAgeStyle(s) }}
            />
          )}
        </div>
      )}

      {(quality || ageShown) && styled && (
        <div className="mt-7" {...previewAttrs("quality", onPreviewFamilyChange)}>
          <PlacementGroup
            anchorLabel={t("ui.qualityAnchor")}
            anchor={badgesOn !== false && standardAnchorsReachable(layout, freshScope, layoutOthers) ? anchor : undefined}
            onAnchor={setAnchor}
            sized
            scale={scale}
            onScale={setScale}
            x={x}
            y={y}
            onX={setX}
            onY={setY}
            shape={isLandscape ? "landscape" : "portrait"}
            onResetOne={(k) => {
              if (k === "scale") restore("qualityBadgeScale", ed.setDefaultQualityBadgeScale, 100)
              else if (k === "x") restore("qualityBadgeOffsetX", ed.setDefaultQualityBadgeOffsetX, DEFAULT_QUALITY_BADGE_OFFSET_X)
              else restore("qualityBadgeOffsetY", ed.setDefaultQualityBadgeOffsetY, DEFAULT_QUALITY_BADGE_OFFSET_Y)
            }}
            onReset={() => geometry.resetFamily("quality")}
            {...placed.props}
          >
            <SingleBadges family="quality" target={{ previewShape: shape, demoMedia, previewFamily }} />
          </PlacementGroup>
        </div>
      )}
    </div>
  )
}
