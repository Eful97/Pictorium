"use client"

import { Toggle } from "@/components/Toggle"
import { titleBadgeFlags } from "@/components/title-badge-flags"
import { useBadgeFrames } from "@/components/useBadgeFrames"
import { usePerTitleLayout } from "@/components/usePerTitleLayout"
import {
  AgeCountrySelect, AgeStyleGallery, QualityDirectionRow, QualityMarkChoices, QualityStyleGallery,
  RatingSourceActions, SeparateSideRow, SeparateStyleGallery,
} from "@/components/settings/BadgeGalleries"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { isSeparateColumnActive } from "@/components/settings/SettingsElementAvailability"
import { Group, LINK_BUTTON, Notice, Row } from "@/components/settings/SettingsRows"
import { FixedStyleNote } from "@/components/settings/StyleGallery"
import { standardAnchorsReachable } from "@/lib/badge-anchor"
import {
  getSeparateRatingsStyleForShape, resolveSeparateBadgeScaleFallback, separateBadgeScaleToUI, uiToSeparateBadgeScale,
  SEPARATE_BADGE_SCALE_UI_MAX, SEPARATE_BADGE_SCALE_UI_MIN, type QualityBadgeStyle,
} from "@/lib/badge-styles"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"
import { isPackMark, MAX_QUALITY_MARKS, PACK_MARK_IDS, QUALITY_MARK_IDS, QUALITY_MARK_OPTIONS, qualityMarkLabel } from "@/lib/quality-badge-pack"
import { RatingSourceList, RatingsShownRow, ResetOrderButton } from "@/components/settings/RatingSourceList"
import { BadgePlacement } from "./BadgePlacementFrame"

export function RatingsPart({ onLayout }: { onLayout: () => void }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { stylable } = usePerTitleLayout()
  const isLand = ed.posterShape === "landscape"
  const sources = ed.ratingSources ?? ["imdb", "tmdb"]
  const shownMax = ed.titleRatingsMax ?? ed.defaultSeparateRatingsMax
  // Always reachable, even with the vote off.
  const custom = (
    <Row label={t("ui.customRatings")} hint={t("ui.customRatingsHint")}>
      <Toggle value={ed.customRatings} onChange={(v) => ed.setCustomRatings(v)} label={t("ui.customRatings")} />
    </Row>
  )
  if (!ed.globalBadges || !ed.badgeRating) return <><Notice role="note">{t("ui.settingsTurnOn")}</Notice>{custom}</>
  const separate = ed.separateRatings
  // The horizontal poster has no full-width bar: it shows the pills.
  const style = getSeparateRatingsStyleForShape(ed.separateRatingsStyle, isLand ? "landscape" : "poster") as string
  return (
    <>
      <Group
        title={t("ui.ratingSources")}
        note={t(separate ? "ui.ratingPriorityHint" : "ui.ratingSourcesHint")}
        action={(
          <span className="flex flex-wrap justify-end gap-x-4">
            {separate && <ResetOrderButton sources={sources} onChange={ed.setRatingSources} />}
            <RatingSourceActions sources={sources} onChange={ed.setRatingSources} />
          </span>
        )}
      >
        <RatingSourceList sources={sources} onChange={ed.setRatingSources} ordered={separate} max={shownMax} />
      </Group>
      <Row label={t("ui.separateRatings")} hint={t("ui.settingsRatingSplitHint")}>
        <Toggle value={ed.separateRatings} onChange={(v) => ed.setSeparateRatings(v)} label={t("ui.separateRatings")} />
      </Row>
      {separate && <RatingsShownRow value={shownMax} onChange={(n) => ed.setTitleRatingsMax(n === ed.defaultSeparateRatingsMax ? null : n)} />}
      {separate && (stylable ? (
        <>
          <SeparateSideRow style={style} onChange={ed.setSeparateRatingsStyle} />
          <SeparateStyleGallery
            style={style}
            isLandscape={isLand}
            onChange={ed.setSeparateRatingsStyle}
            note={isLand ? t("ui.separateRatingsBarLandscapeHint") : undefined}
          />
        </>
      ) : <FixedStyleNote onOpenLayout={onLayout} />)}
      {custom}
      {separate && <SeparatePlacement />}
    </>
  )
}

function SeparatePlacement() {
  const { t } = useT()
  const ed = usePosterEditor()
  const { stylable } = usePerTitleLayout()
  const { separate: framed } = useBadgeFrames()
  const flags = titleBadgeFlags(ed)
  const isLand = ed.posterShape === "landscape"
  const land = isLand ? ed.landscape : undefined
  const anchored = standardAnchorsReachable(ed.posterLayout, ed.posterFreshScope, ed.posterLayoutOthers)
    && isSeparateColumnActive(flags) && !framed
  // The portrait full-width bar does not move sideways.
  const barXOff = !isLand && ["bottom-bar", "bottom-verdict"].includes(getSeparateRatingsStyleForShape(ed.separateRatingsStyle, "poster"))
  const reset = {
    scale: () => ed.setSeparateBadgeScale(resolveSeparateBadgeScaleFallback({ explicit: land?.separateBadgeScale, defaultScale: ed.defaultSeparateBadgeScale, defaultStyle: ed.defaultSeparateRatingsStyle, style: ed.separateRatingsStyle })),
    x: () => ed.setSeparateBadgeOffsetX(land?.separateBadgeOffsetX ?? ed.defaultSeparateBadgeOffsetX),
    y: () => ed.setSeparateBadgeOffsetY(land?.separateBadgeOffsetY ?? ed.defaultSeparateBadgeOffsetY),
  }
  return (
    <BadgePlacement framed={framed} actions="separate">
      <PlacementGroup
        anchorLabel={t("ui.separateAnchor")}
        anchor={anchored ? ed.separateAnchor ?? "auto" : undefined}
        onAnchor={(a) => ed.setSeparateAnchor(a as Parameters<typeof ed.setSeparateAnchor>[0])}
        autoOnly
        noDrag={framed || !stylable}
        sized
        scale={separateBadgeScaleToUI(ed.separateBadgeScale)}
        scaleRange={[SEPARATE_BADGE_SCALE_UI_MIN, SEPARATE_BADGE_SCALE_UI_MAX]}
        onScale={(v) => ed.setSeparateBadgeScale(uiToSeparateBadgeScale(v))}
        x={ed.separateBadgeOffsetX}
        y={ed.separateBadgeOffsetY}
        onX={ed.setSeparateBadgeOffsetX}
        onY={ed.setSeparateBadgeOffsetY}
        lockedX={barXOff ? t("ui.separateRatingsBarXDisabledHint") : framed ? t("ui.badgeFrameLockedCaption") : undefined}
        shape={isLand ? "landscape" : "portrait"}
        onResetOne={(k) => reset[k]()}
        onReset={() => { reset.scale(); reset.x(); reset.y() }}
      />
    </BadgePlacement>
  )
}

export function QualityPart({ onLayout }: { onLayout: () => void }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const metaInfo = usePSelector((v) => v.metaInfo)
  const { stylable } = usePerTitleLayout()
  // Per-title selection wins; null inherits the space defaults. Pack marks have
  // no per-title data, so they are painted only when explicitly selected.
  const marks = ed.videoFormats ?? ed.defaultVideoFormats ?? QUALITY_MARK_IDS
  const active = [
    ...(metaInfo?.avSpecs?.formats ?? []).filter((f) => marks.includes(f)),
    ...marks.filter((id) => isPackMark(id)),
  ]
  const detected = active.includes("dv") && active.includes("atmos")
    ? ["dv+atmos", ...active.filter((f) => f !== "dv" && f !== "atmos")]
    : active
  const capped = QUALITY_MARK_OPTIONS.length > MAX_QUALITY_MARKS
  return (
    <>
      <Row label={t("ui.badgeQuality")} hint={t("ui.settingsQualityHint")}>
        <Toggle value={ed.badgeQuality} onChange={(v) => ed.setBadgeQuality(v)} label={t("ui.badgeQuality")} />
      </Row>
      {ed.badgeQuality && (
        <>
          {stylable && <QualityStyleGallery value={ed.qualityBadgeStyle} onChange={(s) => ed.setQualityBadgeStyle(s as QualityBadgeStyle)} />}
          {stylable && <QualityDirectionRow value={ed.qualityGroupLayout} onChange={ed.setQualityGroupLayout} />}
          {detected.length > 0 && (
            <Row label={t("ui.videoFormats")} hint={t("ui.videoFormatsAutoHint")}>
              <span className="text-[13px] font-semibold text-foreground" dir="ltr">
                {detected.map((f) => (f === "dv+atmos" ? "DV · ATMOS" : qualityMarkLabel(f))).join(", ")}
              </span>
            </Row>
          )}
          {PACK_MARK_IDS.length > 0 && (
            <Group
              title={t("ui.videoFormats")}
              note={`${marks.length}/${QUALITY_MARK_OPTIONS.length} ${t("ui.activeCount")}. ${t("ui.videoFormatsPackHint")}`}
              action={(
                <span className="flex gap-4">
                  {ed.videoFormats !== null && <button type="button" className={LINK_BUTTON} title={t("ui.resetAuto")} onClick={() => ed.setVideoFormats(null)}>{t("ui.auto")}</button>}
                  <button type="button" className={LINK_BUTTON} onClick={() => ed.setVideoFormats(QUALITY_MARK_OPTIONS.slice(0, MAX_QUALITY_MARKS).map((o) => o.id))}>{t("ui.formatsAll")}{capped ? ` · ${MAX_QUALITY_MARKS}` : ""}</button>
                  <button type="button" className={LINK_BUTTON} onClick={() => ed.setVideoFormats([])}>{t("ui.formatsNone")}</button>
                </span>
              )}
            >
              <div className="py-3">
                <QualityMarkChoices label={t("ui.videoFormats")} selected={marks} onChange={(next) => ed.setVideoFormats(next as Parameters<typeof ed.setVideoFormats>[0])} />
              </div>
            </Group>
          )}
        </>
      )}
      <Row label={t("ui.ageBadge")} hint={t("ui.ageBadgeHint")} below={ed.ageBadge && <AgeCountrySelect value={ed.ageCountry} onChange={(c) => ed.setAgeCountry(c)} />}>
        <Toggle value={ed.ageBadge} onChange={(v) => ed.setAgeBadge(v)} label={t("ui.ageBadge")} />
      </Row>
      {ed.ageBadge && stylable && <AgeStyleGallery value={ed.ageBadgeStyle} onChange={(s) => ed.setAgeBadgeStyle(s)} />}
      {(ed.badgeQuality || ed.ageBadge) && !stylable && <FixedStyleNote onOpenLayout={onLayout} />}
      {ed.badgeQuality && <QualityPlacement />}
    </>
  )
}

function QualityPlacement() {
  const { t } = useT()
  const ed = usePosterEditor()
  const frames = useBadgeFrames()
  const { stylable } = usePerTitleLayout()
  const isLand = ed.posterShape === "landscape"
  const land = isLand ? ed.landscape : undefined
  const placeable = standardAnchorsReachable(ed.posterLayout, ed.posterFreshScope, ed.posterLayoutOthers) && ed.globalBadges !== false
  const framed = placeable && frames.quality
  const reset = {
    scale: () => ed.setQualityBadgeScale(land?.qualityBadgeScale ?? ed.defaultQualityBadgeScale),
    x: () => ed.setQualityBadgeOffsetX(land?.qualityBadgeOffsetX ?? ed.defaultQualityBadgeOffsetX),
    y: () => ed.setQualityBadgeOffsetY(land?.qualityBadgeOffsetY ?? ed.defaultQualityBadgeOffsetY),
  }
  return (
    <BadgePlacement framed={framed} actions="quality">
      <PlacementGroup
        anchorLabel={t("ui.qualityAnchor")}
        anchor={placeable && !framed ? ed.qualityAnchor ?? "auto" : undefined}
        onAnchor={(a) => ed.setQualityAnchor(a as Parameters<typeof ed.setQualityAnchor>[0])}
        noDrag={framed || !stylable}
        sized
        scale={ed.qualityBadgeScale}
        onScale={ed.setQualityBadgeScale}
        x={ed.qualityBadgeOffsetX}
        y={ed.qualityBadgeOffsetY}
        onX={ed.setQualityBadgeOffsetX}
        onY={ed.setQualityBadgeOffsetY}
        shape={isLand ? "landscape" : "portrait"}
        onResetOne={(k) => reset[k]()}
        onReset={() => { reset.scale(); reset.x(); reset.y() }}
      />
    </BadgePlacement>
  )
}
