"use client"

import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import type { TopBadgeAnchor } from "@/lib/badge-anchor"
import { getBadgeOffsetRange } from "@/lib/badge-offset-ranges"
import { resolveNumberBadgeBaseOffsetX } from "@/lib/badge-styles"
import { isSceneLayout } from "@/lib/types"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { useTopBadges } from "@/components/settings/badge-defaults/useTopBadges"
import { rankLook, RankLookGallery, rankLookSummary } from "@/components/settings/BadgeGalleries"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { Choices, Notice, Row } from "@/components/settings/SettingsRows"
import { FixedStyleNote, previewAttrs } from "@/components/settings/StyleGallery"
import { usePaintedPlacement, type PaintedPart } from "@/components/settings/usePaintedPlacement"
import {
  useShapeBadgeDefaults,
  useShapeBadgeGeometryDefaults,
  type BadgeShapeTarget,
} from "@/components/settings/useShapeDefaults"

function useRankLook(shape: BadgeShapeTarget) {
  const top = useTopBadges(shape, true)
  return { top, ...rankLook(top) }
}

/** Value shown under the name of the part. */
export function useRankingSummary(shape: BadgeShapeTarget): string {
  const { t } = useT()
  const ed = usePosterEditor()
  const { scoped } = useShapeBadgeDefaults(shape)
  const { top, look } = useRankLook(shape)
  const [layout] = scoped("posterLayout", ed.defaultPosterLayout, ed.setDefaultPosterLayout)
  if (!top.rankMasterVisible) return t("ui.settingsOff")
  return layout === "standard" ? rankLookSummary(look, t) : t("ui.settingsFromLayout")
}

/** Switch of the whole part, next to the title of the page. */
export function RankingSwitch({ shape }: { shape: BadgeShapeTarget }) {
  const { t } = useT()
  const { rankMasterVisible, setRankMaster } = useTopBadges(shape, true)
  return <Toggle value={rankMasterVisible} onChange={setRankMaster} label={t("ui.rankingsToggle")} />
}

export function RankingPage({ shape, onPreviewFamilyChange, onOpenLayout, painted }: {
  shape: BadgeShapeTarget
  onPreviewFamilyChange?: (family: DefaultsPreviewFamily) => void
  onOpenLayout: () => void
  painted?: PaintedPart
}) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { isLandscape, scoped, restore } = useShapeBadgeDefaults(shape)
  const geometry = useShapeBadgeGeometryDefaults(isLandscape ? "landscape" : "poster")
  const placed = usePaintedPlacement("rank", shape, painted)
  const { top, look, setLook } = useRankLook(shape)
  const [globalBadges] = scoped("globalBadges", ed.defaultGlobalBadges, ed.setDefaultGlobalBadges)
  // Only the titles in a ranking have the number: their layout decides.
  const [layout] = scoped("posterLayout", ed.defaultPosterLayout, ed.setDefaultPosterLayout)
  const [font] = scoped("badgeFont", ed.defaultBadgeFont, ed.setDefaultBadgeFont)
  const [side, setSide] = scoped("ribbonSide", ed.defaultRibbonSide, ed.setDefaultRibbonSide)
  const [anchor, setAnchor] = scoped<TopBadgeAnchor>("topBadgeAnchor", ed.defaultTopBadgeAnchor ?? "auto", ed.setDefaultTopBadgeAnchor)
  const [scale, setScale] = scoped("topBadgeScale", ed.defaultTopBadgeScale, ed.setDefaultTopBadgeScale)
  const [x, setX] = scoped("topBadgeOffsetX", ed.defaultTopBadgeOffsetX, ed.setDefaultTopBadgeOffsetX)
  const [y, setY] = scoped("topBadgeOffsetY", ed.defaultTopBadgeOffsetY, ed.setDefaultTopBadgeOffsetY)
  const trend = (isLandscape ? ed.defaultRankTrendLandscape : ed.defaultRankTrend) === true
  const setTrend = isLandscape ? ed.setDefaultRankTrendLandscape : ed.setDefaultRankTrend

  if (!top.rankMasterVisible) return <Notice role="note">{t("ui.settingsTurnOn")}</Notice>

  const standard = layout === "standard"
  // The plain number starts 20px further out: the field shows where it really is.
  const baseX = resolveNumberBadgeBaseOffsetX("rank", look, side)
  const maxX = getBadgeOffsetRange(isLandscape ? "landscape" : "poster", "x").boundsMax
  return (
    <div data-testid="ranking-page" {...previewAttrs("rank", onPreviewFamilyChange)}>
      <p className="max-w-[660px] pb-1 text-[13px] leading-relaxed text-muted">{t("ui.rankingsToggleHint")}</p>
      <Row label={t("ui.rankTrendLabel")} hint={t("ui.rankTrendHint")}>
        <Toggle value={trend} onChange={setTrend} label={t("ui.rankTrendLabel")} />
      </Row>
      {standard ? (
        <>
          <RankLookGallery value={look} onChange={setLook} font={font} side={side} />
          {top.appearance !== "badge" && (
            <div className="mt-3 max-w-[660px]">
              <Row label={t("ui.settingsSide")}>
                <Choices
                  label={t("ui.settingsSide")}
                  options={(["left", "right"] as const).map((s) => ({
                    id: s,
                    name: t(s === "left" ? "ui.sideLeft" : "ui.sideRight"),
                    active: side === s,
                    onPick: () => setSide(s),
                  }))}
                />
              </Row>
            </div>
          )}
        </>
      ) : <FixedStyleNote onOpenLayout={onOpenLayout} />}
      {!isSceneLayout(layout) && (
        <PlacementGroup
          anchorLabel={t("ui.topBadgeAnchor")}
          anchor={standard && globalBadges !== false ? anchor : undefined}
          onAnchor={(a) => {
            setAnchor(a)
            setX(0)
            setY(0)
          }}
          sized
          scale={scale}
          onScale={setScale}
          x={x + baseX}
          y={y}
          onX={(v) => setX(Math.min(v - baseX, maxX))}
          onY={setY}
          shape={isLandscape ? "landscape" : "portrait"}
          onResetOne={(k) => {
            if (k === "scale") restore("topBadgeScale", ed.setDefaultTopBadgeScale, 100)
            else if (k === "x") restore("topBadgeOffsetX", ed.setDefaultTopBadgeOffsetX, 0)
            else restore("topBadgeOffsetY", ed.setDefaultTopBadgeOffsetY, 0)
          }}
          onReset={() => geometry.resetFamily("rank")}
          {...placed.props}
        />
      )}
    </div>
  )
}
