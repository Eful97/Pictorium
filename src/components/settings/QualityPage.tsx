"use client"

import { useState } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { KNOWN_VIDEO_FORMATS } from "@/lib/av-specs"
import { standardAnchorsReachable } from "@/lib/badge-anchor"
import { QUALITY_STYLE_GROUPS } from "@/lib/badge-style-groups"
import { DEFAULT_QUALITY_BADGE_OFFSET_X, DEFAULT_QUALITY_BADGE_OFFSET_Y, isAgeBadgeStyle, type QualityBadgeStyle } from "@/lib/badge-styles"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import type { QualityMarkId } from "@/lib/quality-badge-pack"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { AgeCountrySelect, AgeStyleGallery, QualityDirectionRow, QualityMarkChoices, QualityStyleGallery } from "@/components/settings/BadgeGalleries"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { Group, Row } from "@/components/settings/SettingsRows"
import { SingleBadges } from "@/components/settings/SingleBadges"
import { FixedStyleNote, previewAttrs, styleSummary } from "@/components/settings/StyleGallery"
import type { PreviewTarget } from "@/components/settings/useNetworkFollow"
import { usePaintedPlacement, type PaintedPart } from "@/components/settings/usePaintedPlacement"
import { useShapeBadgeDefaults, useShapeBadgeGeometryDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"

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
  const [direction, setDirection] = scoped("qualityGroupLayout", ed.defaultQualityGroupLayout, ed.setDefaultQualityGroupLayout)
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
              <QualityMarkChoices label={t("ui.defaultVideoFormats")} selected={selected} onChange={(next) => setFormats(next as typeof formats)} />
            </Row>
          )}
        </div>
        <div {...previewAttrs("quality", onPreviewFamilyChange)}>
          <Row label={t("ui.ageBadge")} hint={t("ui.ageBadgeHint")}>
            {age && (
              <AgeCountrySelect value={country} onChange={setCountry} />
            )}
            <Toggle value={age} onChange={setAge} label={t("ui.ageBadge")} />
          </Row>
        </div>
      </Group>

      {(quality || ageShown) && !styled && <FixedStyleNote onOpenLayout={onOpenLayout} />}
      {quality && styled && (
        <div {...previewAttrs("quality", onPreviewFamilyChange)}>
          <QualityStyleGallery value={style} onChange={pickStyle} />
          <QualityDirectionRow value={direction} onChange={setDirection} />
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
            <AgeStyleGallery value={ageStyle} onChange={setAgeStyle} />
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
