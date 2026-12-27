"use client"

import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { standardAnchorsReachable, type AnchorChoice } from "@/lib/badge-anchor"
import { FRESH_TITLE_LOGO_MAX_SCALE, STANDARD_TITLE_LOGO_MAX_SCALE } from "@/lib/logo-selection"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { Group, LINK_BUTTON, Notice, Row } from "@/components/settings/SettingsRows"
import { previewAttrs } from "@/components/settings/StyleGallery"
import { usePaintedPlacement, type PaintedPart } from "@/components/settings/usePaintedPlacement"
import { useShapeBadgeDefaults, useShapeBadgeGeometryDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"

/** Value shown under the name of the part. */
export function useTitleSummary(): string {
  const { t } = useT()
  return t(usePosterEditor().defaultAutoWordmark ? "ui.settingsTitleAuto" : "ui.settingsTitleLogoOnly")
}

export function TitlePage({ shape, onPreviewFamilyChange, onOpenLayout, painted }: {
  shape: BadgeShapeTarget
  onPreviewFamilyChange?: (family: DefaultsPreviewFamily) => void
  onOpenLayout: () => void
  painted?: PaintedPart
}) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { isLandscape, scoped, restore } = useShapeBadgeDefaults(shape)
  const geometry = useShapeBadgeGeometryDefaults(isLandscape ? "landscape" : "poster")
  const placed = usePaintedPlacement("logo", shape, painted)
  const [layout] = scoped("posterLayout", ed.defaultPosterLayout, ed.setDefaultPosterLayout)
  const [others] = scoped("posterLayoutOthers", ed.defaultPosterLayoutOthers, ed.setDefaultPosterLayoutOthers)
  const [scope] = scoped("posterFreshScope", ed.defaultPosterFreshScope, ed.setDefaultPosterFreshScope)
  const [anchor, setAnchor] = scoped<AnchorChoice>("logoAnchor", ed.defaultLogoAnchor ?? "auto", ed.setDefaultLogoAnchor)
  const [scale, setScale] = scoped<number | null>("logoScale", ed.defaultLogoScale, ed.setDefaultLogoScale)
  const [x, setX] = scoped<number | null>("logoOffsetX", ed.defaultLogoOffsetX, ed.setDefaultLogoOffsetX)
  const [y, setY] = scoped<number | null>("logoOffsetY", ed.defaultLogoOffsetY, ed.setDefaultLogoOffsetY)
  const shownScale = placed.entry ? placed.entry.scale : scale
  const fresh = layout === "fresh"
  const range = [10, fresh ? FRESH_TITLE_LOGO_MAX_SCALE : STANDARD_TITLE_LOGO_MAX_SCALE] as const

  return (
    <div data-testid="title-page" {...previewAttrs("logo", onPreviewFamilyChange)}>
      <Group>
        <Row label={t("ui.autoWordmark")} hint={t("ui.autoWordmarkHint")}>
          <Toggle value={ed.defaultAutoWordmark} onChange={ed.setDefaultAutoWordmark} label={t("ui.autoWordmark")} />
        </Row>
        <Row label={t("ui.logoShadow")} hint={t("ui.logoShadowHint")}>
          <Toggle value={ed.defaultLogoShadow} onChange={ed.setDefaultLogoShadow} label={t("ui.logoShadow")} />
        </Row>
      </Group>
      <Group title={t("ui.settingsLogoFit")} note={t("ui.logoFitHint")}>
        <Row label={t("ui.posterShapePortrait")}>
          <Toggle value={ed.defaultPortraitFitEnabled} onChange={ed.setDefaultPortraitFitEnabled} label={t("ui.logoFitPortrait")} />
        </Row>
        <Row label={t("ui.posterShapeLandscape")}>
          <Toggle value={ed.defaultLandscapeFitEnabled} onChange={ed.setDefaultLandscapeFitEnabled} label={t("ui.logoFitLandscape")} />
        </Row>
      </Group>
      <div className="mt-7">
        {isOnlySceneLayouts(layout, others) ? (
          <>
            <Notice role="note">{t("ui.layoutFixedAll")}</Notice>
            <button type="button" className={LINK_BUTTON} onClick={onOpenLayout}>{t("ui.settingsChangeLayout")}</button>
          </>
        ) : (
          <PlacementGroup
            anchorLabel={t("ui.logoAnchor")}
            anchor={!isLandscape || standardAnchorsReachable(layout, scope, others) ? anchor : undefined}
            onAnchor={(a) => {
              setAnchor(a as AnchorChoice)
              setX(0)
              setY(0)
            }}
            autoOnly
            sized
            scale={shownScale ?? (fresh && scope === "all" ? 100 : 75)}
            scaleRange={range}
            scaleTrack={range}
            scaleNote={shownScale === null ? t("ui.settingsLogoAuto") : undefined}
            onScale={setScale}
            x={x ?? 0}
            y={y ?? 0}
            onX={setX}
            onY={setY}
            shape={shape}
            onResetOne={(k) => {
              if (k === "scale") restore("logoScale", ed.setDefaultLogoScale, null)
              else if (k === "x") restore("logoOffsetX", ed.setDefaultLogoOffsetX, null)
              else restore("logoOffsetY", ed.setDefaultLogoOffsetY, null)
            }}
            onReset={() => geometry.resetFamily("logo")}
            {...placed.props}
          />
        )}
      </div>
    </div>
  )
}
