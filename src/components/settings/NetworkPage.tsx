"use client"

import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { REGIONS } from "@/lib/regions"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { Choices, Group, Notice, Row, RowSelect } from "@/components/settings/SettingsRows"
import { previewAttrs } from "@/components/settings/StyleGallery"
import { TagsNetworksSection } from "@/components/settings/TagsNetworksSection"
import { useNetworkFollow, type PreviewTarget } from "@/components/settings/useNetworkFollow"
import { usePaintedPlacement, type PaintedPart } from "@/components/settings/usePaintedPlacement"
import { useShapeBadgeDefaults, useShapeBadgeGeometryDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"

const WATCH_MAX = ["1", "2", "3", "4", "5", "6"]

function useNetworkValues(shape: BadgeShapeTarget) {
  const ed = usePosterEditor()
  const { isLandscape, scoped, restore } = useShapeBadgeDefaults(shape)
  const [logo, setLogo] = scoped("networkLogo", ed.defaultNetworkLogo, ed.setDefaultNetworkLogo)
  const [style, setStyle] = scoped("networkLogoStyle", ed.defaultNetworkLogoStyle, ed.setDefaultNetworkLogoStyle)
  const watch = (isLandscape ? ed.defaultWatchProvidersLandscape : ed.defaultWatchProviders) === true
  const setWatch = isLandscape ? ed.setDefaultWatchProvidersLandscape : ed.setDefaultWatchProviders
  return { ed, isLandscape, scoped, restore, logo, setLogo, style, setStyle, watch, setWatch }
}

/** Value shown under the name of the part. */
export function useNetworkSummary(shape: BadgeShapeTarget): string {
  const { t } = useT()
  const { logo, style, watch } = useNetworkValues(shape)
  if (watch) return t("ui.settingsNetworkWatch")
  if (!logo) return t("ui.settingsOff")
  return t(style === "icon" ? "ui.networkStyleIcon" : "ui.awardModeLogo")
}

/** Switch of the whole part, next to the title of the page. */
export function NetworkSwitch({ shape }: { shape: BadgeShapeTarget }) {
  const { t } = useT()
  const { logo, setLogo, watch, setWatch } = useNetworkValues(shape)
  return (
    <Toggle
      value={logo || watch}
      label={t("ui.settingsPartNetwork")}
      onChange={(on) => {
        setLogo(on)
        if (!on && watch) setWatch(false)
      }}
    />
  )
}

export function NetworkPage({ shape, demoMedia, previewFamily, onPreviewFamilyChange, painted }: {
  shape: BadgeShapeTarget
  demoMedia?: PreviewTarget["demoMedia"]
  previewFamily?: DefaultsPreviewFamily | null
  onPreviewFamilyChange?: (family: DefaultsPreviewFamily) => void
  painted?: PaintedPart
}) {
  const { t } = useT()
  const { ed, isLandscape, scoped, restore, logo, setLogo, style, setStyle, watch, setWatch } = useNetworkValues(shape)
  const geometry = useShapeBadgeGeometryDefaults(isLandscape ? "landscape" : "poster")
  const onStage = usePaintedPlacement("network", shape, painted)
  const [layout] = scoped("posterLayout", ed.defaultPosterLayout, ed.setDefaultPosterLayout)
  const [layoutOthers] = scoped("posterLayoutOthers", ed.defaultPosterLayoutOthers, ed.setDefaultPosterLayoutOthers)
  const [badgesOn] = scoped("globalBadges", ed.defaultGlobalBadges, ed.setDefaultGlobalBadges)
  const [anchor, setAnchor] = scoped("networkLogoPosition", ed.defaultNetworkLogoPosition ?? "auto", ed.setDefaultNetworkLogoPosition)
  const [scale, setScale] = scoped("networkLogoScale", ed.defaultNetworkLogoScale, ed.setDefaultNetworkLogoScale)
  const [flatX, setX] = scoped("networkLogoOffsetX", ed.defaultNetworkLogoOffsetX, ed.setDefaultNetworkLogoOffsetX)
  const [flatY, setY] = scoped("networkLogoOffsetY", ed.defaultNetworkLogoOffsetY, ed.setDefaultNetworkLogoOffsetY)
  const placed = !isOnlySceneLayouts(layout, layoutOthers)
  const follow = useNetworkFollow({ shape, enabled: false, target: { previewShape: shape, demoMedia, previewFamily } })
  // Horizontal posters read their own coordinates: the vertical ones never apply there.
  const view = follow.landView
  const x = !isLandscape ? flatX : view.follow ? view.relativeX : view.fixedX ?? flatX
  const y = !isLandscape ? flatY : view.follow ? view.relativeY : view.fixedY ?? flatY
  const watchMax = (isLandscape ? ed.landscape.watchProvidersMax : undefined) ?? ed.defaultWatchProvidersMax
  const watchRegion = (isLandscape && typeof ed.landscape.watchRegion === "string" ? ed.landscape.watchRegion : ed.defaultWatchRegion) ?? ""

  if (!logo && !watch) return <Notice role="note">{t("ui.settingsTurnOn")}</Notice>
  return (
    <div data-testid="network-page" {...previewAttrs("logo", onPreviewFamilyChange)}>
      <Group>
        <Row label={t("ui.settingsShow")} hint={t(watch ? "ui.watchProvidersHint" : "ui.networkLogoHint")}>
          <Choices
            label={t("ui.settingsShow")}
            options={[
              { id: "logo", name: t("ui.settingsNetworkMaker"), active: !watch, onPick: () => { setLogo(true); setWatch(false) } },
              { id: "watch", name: t("ui.settingsNetworkWatch"), active: watch, onPick: () => setWatch(true) },
            ]}
          />
        </Row>
        {watch && (
          <>
            <Row label={t("ui.watchRegionLabel")}>
              <RowSelect
                label={t("ui.watchRegionLabel")}
                value={watchRegion}
                onChange={(v) => (isLandscape ? ed.setLandscape({ watchRegion: v }) : ed.setDefaultWatchRegion(v || null))}
              >
                <option value="">{t("ui.watchRegionSame")}</option>
                {REGIONS.map((r) => <option key={r.code} value={r.code}>{`${r.flag} ${r.label}`}</option>)}
              </RowSelect>
            </Row>
            <Row label={t("ui.watchMaxLabel")}>
              <Choices
                label={t("ui.watchMaxLabel")}
                options={WATCH_MAX.map((n) => ({
                  id: n,
                  name: n,
                  active: String(watchMax) === n,
                  onPick: () => (isLandscape ? ed.setLandscape({ watchProvidersMax: Number(n) }) : ed.setDefaultWatchProvidersMax(Number(n))),
                }))}
              />
            </Row>
            <Row label={t("ui.settingsNetworkFallback")} hint={t("ui.settingsNetworkFallbackHint")}>
              <Toggle value={logo} onChange={setLogo} label={t("ui.settingsNetworkFallback")} />
            </Row>
          </>
        )}
        {logo && (
          <Row label={t("ui.settingsLook")}>
            <Choices
              label={t("ui.networkLogo")}
              options={[
                { id: "logo", name: t("ui.awardModeLogo"), active: style === "logo", onPick: () => setStyle("logo") },
                { id: "icon", name: t("ui.networkStyleIcon"), active: style === "icon", onPick: () => setStyle("icon") },
              ]}
            />
          </Row>
        )}
      </Group>

      {logo && <TagsNetworksSection part="networks" />}

      {placed && (
        <div className="mt-7">
          <PlacementGroup
            anchorLabel={t("ui.networkLogoPosition")}
            anchor={badgesOn !== false ? anchor : undefined}
            onAnchor={(v) => {
              // Spot fixed by hand in the old panel: choosing a position ties the logo to the title again.
              if (!follow.followOn) follow.setFollow(true)
              setAnchor(v)
            }}
            sized
            scale={scale}
            onScale={setScale}
            x={x}
            y={y}
            onX={setX}
            onY={setY}
            shape={isLandscape ? "landscape" : "portrait"}
            onResetOne={(k) => {
              if (k === "scale") restore("networkLogoScale", ed.setDefaultNetworkLogoScale, 100)
              else if (k === "x") restore("networkLogoOffsetX", ed.setDefaultNetworkLogoOffsetX, 0)
              else restore("networkLogoOffsetY", ed.setDefaultNetworkLogoOffsetY, 0)
            }}
            onReset={geometry.resetNetworkGroup}
            {...onStage.props}
          />
        </div>
      )}
    </div>
  )
}
