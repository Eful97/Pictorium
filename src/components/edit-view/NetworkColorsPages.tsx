"use client"

import { useAccentControls } from "@/components/useAccentControls"
import { useBadgeFrames } from "@/components/useBadgeFrames"
import { usePerTitleLayout } from "@/components/usePerTitleLayout"
import { useTitleNetworkFollow } from "@/components/useTitleNetworkFollow"
import { NetworkStyleChoices } from "@/components/settings/BadgeGalleries"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { LINK_BUTTON, Notice, Row } from "@/components/settings/SettingsRows"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"
import { BadgePlacement } from "./BadgePlacementFrame"

export function NetworkPart() {
  const { t } = useT()
  const ed = usePosterEditor()
  const network = useTitleNetworkFollow({ measure: false })
  const frames = useBadgeFrames()
  const { stylable } = usePerTitleLayout()
  if (!ed.networkLogo) return <Notice role="note">{t("ui.settingsTurnOn")}</Notice>
  const isLand = ed.posterShape === "landscape"
  const land = isLand ? ed.landscape : undefined
  const locked = network.framed ? t("ui.badgeFrameLockedCaption") : undefined
  const reset = {
    scale: () => ed.setNetworkLogoScale(land?.networkLogoScale ?? ed.defaultNetworkLogoScale),
    x: () => ed.setNetworkLogoOffsetX(land?.networkLogoOffsetX ?? ed.defaultNetworkLogoOffsetX),
    y: () => ed.setNetworkLogoOffsetY(land?.networkLogoOffsetY ?? ed.defaultNetworkLogoOffsetY),
  }
  return (
    <>
      <Row label={t("ui.settingsLook")} below={<NetworkStyleChoices value={ed.networkLogoStyle} onChange={ed.setNetworkLogoStyle} />} />
      {/* A frame of the layout cannot be removed from here: only the Standard one. */}
      <BadgePlacement framed={network.framed} actions={frames.network && "network"}>
        <PlacementGroup
          anchorLabel={t("ui.networkLogoPosition")}
          anchor={ed.globalBadges !== false && !frames.network ? ed.networkLogoPosition ?? "auto" : undefined}
          onAnchor={(a) => {
            // Spot fixed by hand in the old editor: choosing a position ties the logo to the title again.
            if (!ed.networkLogoFollowTitle && !network.toggleDisabled) network.change(true)
            ed.setNetworkLogoPosition(a as Parameters<typeof ed.setNetworkLogoPosition>[0])
          }}
          noDrag={network.framed || !stylable || !ed.networkLogoFollowTitle}
          sized
          scale={ed.networkLogoScale}
          onScale={ed.setNetworkLogoScale}
          x={ed.networkLogoOffsetX}
          y={ed.networkLogoOffsetY}
          onX={ed.setNetworkLogoOffsetX}
          onY={ed.setNetworkLogoOffsetY}
          lockedX={locked}
          lockedY={locked}
          shape={isLand ? "landscape" : "portrait"}
          onResetOne={(k) => reset[k]()}
          onReset={network.reset}
        />
      </BadgePlacement>
    </>
  )
}

const HEX = /^#[0-9a-fA-F]{6}$/

export function ColorsPart() {
  const { t } = useT()
  const c = useAccentControls()
  const topHex = c.manualTop ?? c.effective.meta?.rankHex ?? ""
  // "From the image" is said only of a colour that was detected, never of a picked one.
  const topDetected = !c.manualTop && !!c.effective.meta?.rankHex && c.effective.meta.provRank !== "manual"
  const bottomDetected = !c.isCustomColor && !!c.display.pickerHex && !c.bottomManual
  const status = (manual: boolean, detected: boolean) => (manual ? t("ui.colorChosen") : detected ? t("ui.colorFromImage") : null)
  return (
    <>
      <p className="ed-note">{t("ui.colorsIntro")}</p>
      <div className="ed-colors">
        <div>
          <input
            type="color"
            value={c.manualTop ?? c.effective.meta?.rankHex ?? "#555555"}
            onChange={(e) => c.pickTop(e.target.value)}
            aria-label={t("ui.accentTop")}
            title={t("ui.chooseManualColor")}
          />
          <span>
            <b>{t("ui.accentTop")}</b>
            <small>
              <input
                type="text"
                dir="ltr"
                value={topHex}
                onChange={(e) => { if (HEX.test(e.target.value)) c.pickTop(e.target.value) }}
                aria-label={t("ui.accentTop")}
                placeholder="Auto"
              />
              {status(!!c.manualTop, topDetected)}
            </small>
          </span>
          {c.manualTop && (
            <button type="button" className={LINK_BUTTON} onClick={c.resetTop} aria-label={`${t("ui.accentTop")}: ${t("ui.auto")}`} title={t("ui.resetAutoColor")}>{t("ui.auto")}</button>
          )}
        </div>
        <div>
          <input
            type="color"
            value={c.nativeValue.startsWith("#") && c.nativeValue.length === 7 ? c.nativeValue : "#555555"}
            onChange={(e) => c.pickBottom(e.target.value)}
            disabled={!c.nativeEnabled}
            aria-label={t("ui.accentBottom")}
            title={c.isCustomColor ? t("ui.resetAutoColor") : t("ui.chooseManualColor")}
          />
          <span>
            <b>{t("ui.accentBottom")}</b>
            <small>
              <input
                type="text"
                dir="ltr"
                value={c.hexFieldValue}
                onChange={(e) => { if (HEX.test(e.target.value)) c.pickBottom(e.target.value) }}
                onBlur={(e) => { if (!HEX.test(e.target.value)) e.target.value = c.hexFieldFallback }}
                aria-label={t("ui.accentBottom")}
                placeholder="#555555"
              />
              {status(c.isCustomColor, bottomDetected)}
            </small>
          </span>
          {c.isCustomColor ? (
            <button type="button" className={LINK_BUTTON} onClick={c.resetBottom} aria-label={`${t("ui.accentBottom")}: ${t("ui.auto")}`} title={t("ui.resetAutoColor")}>{t("ui.auto")}</button>
          ) : !c.autoReady ? (
            <button type="button" className={LINK_BUTTON} onClick={c.chooseManual}>{t("ui.chooseManualColor")}</button>
          ) : null}
        </div>
      </div>
      {c.readouts.map((r) => <p key={r.id} className="ed-note mt-3">{r.text}</p>)}
    </>
  )
}
