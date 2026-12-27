"use client"

import { useState, type ReactNode } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import type { AnchorChoiceRel, AnchorPosition } from "@/lib/badge-anchor"
import { getBadgeOffsetRange } from "@/lib/badge-offset-ranges"
import { Choices, Group, LINK_BUTTON, Row } from "@/components/settings/SettingsRows"
import { SliderField } from "@/components/settings/SliderField"

const CELLS: ReadonlyArray<{ id: AnchorPosition; labelKey: string }> = [
  { id: "tl", labelKey: "ui.anchorTL" },
  { id: "tc", labelKey: "ui.anchorTC" },
  { id: "tr", labelKey: "ui.anchorTR" },
  { id: "ml", labelKey: "ui.anchorML" },
  { id: "mc", labelKey: "ui.anchorMC" },
  { id: "mr", labelKey: "ui.anchorMR" },
  { id: "bl", labelKey: "ui.anchorBL" },
  { id: "bc", labelKey: "ui.anchorBC" },
  { id: "br", labelKey: "ui.anchorBR" },
]
const RELATIVE = [
  { id: "auto", labelKey: "ui.auto" },
  { id: "above", labelKey: "ui.anchorAboveLogo" },
  { id: "below", labelKey: "ui.anchorBelowLogo" },
] as const

/** Where a badge sits and how big it is; the fine moves open on request. */
export function PlacementGroup({ anchorLabel, anchor, onAnchor, autoOnly, corners, sized, scale, scaleRange = [10, 200], scaleTrack = [50, 150], scaleNote, onScale, x, y, onX, onY, lockedX, shape, onResetOne, onReset, onFrameReset, children }: {
  anchorLabel: string
  /** Absent = the layout decides the position. */
  anchor?: string
  onAnchor: (v: AnchorChoiceRel) => void
  /** The badge has nothing to do with the title logo: no "above / below the logo". */
  autoOnly?: boolean
  /** Only the four corners, with no automatic position (episode thumbnails). */
  corners?: boolean
  /** False = only the position matters: the badge itself is not on the poster. */
  sized: boolean
  scale: number
  /** Limits of the exact value, and of the slider alone. */
  scaleRange?: readonly [number, number]
  scaleTrack?: readonly [number, number]
  scaleNote?: string
  onScale: (v: number) => void
  x: number
  y: number
  onX: (v: number) => void
  onY: (v: number) => void
  /** Why it cannot move sideways. */
  lockedX?: string
  shape: "portrait" | "landscape"
  /** Back to the default for one value only. */
  onResetOne: (value: "scale" | "x" | "y") => void
  onReset: () => void
  /** Present = a saved frame holds the badge: nothing else here would move it. */
  onFrameReset?: () => void
  /** Rows below the common ones. */
  children?: ReactNode
}) {
  const { t } = useT()
  const [exact, setExact] = useState(false)
  const rangeX = getBadgeOffsetRange(shape, "x")
  const rangeY = getBadgeOffsetRange(shape, "y")
  if (onFrameReset) {
    return (
      <Group title={t("ui.settingsPlacement")}>
        <Row label={t("ui.badgeFrameLockedCaption")}>
          <button type="button" data-testid="placement-frame-reset" className={LINK_BUTTON} onClick={onFrameReset}>{t("ui.badgeFrameReset")}</button>
        </Row>
        {children}
      </Group>
    )
  }
  return (
    <Group
      title={t("ui.settingsPlacement")}
      action={sized && (
        <button type="button" className={LINK_BUTTON} aria-expanded={exact} onClick={() => setExact((v) => !v)}>
          {t(exact ? "ui.settingsPreciseClose" : "ui.settingsPrecise")}
        </button>
      )}
    >
      {anchor !== undefined && (
        <Row label={t("ui.position")}>
          <div className="flex flex-wrap items-center gap-2">
            {!corners && <Choices
              label={anchorLabel}
              options={RELATIVE.filter((o) => !autoOnly || o.id === "auto").map((o) => ({ id: o.id, name: t(o.labelKey), active: anchor === o.id, onPick: () => onAnchor(o.id) }))}
            />}
            <div role="group" aria-label={t("ui.position")} dir="ltr" className={`grid ${corners ? "grid-cols-2" : "grid-cols-3"} gap-1 rounded-xl bg-surface2 p-1.5`}>
              {CELLS.filter((c) => !corners || /^[tb][lr]$/.test(c.id)).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-label={t(c.labelKey)}
                  title={t(c.labelKey)}
                  aria-pressed={anchor === c.id}
                  onClick={() => onAnchor(c.id)}
                  className={`h-7 w-10 cursor-pointer rounded-md transition focus-visible:outline-2 focus-visible:outline-accent-orange md:h-4 md:w-5 md:rounded ${
                    anchor === c.id ? "bg-accent-orange-strong" : "bg-foreground/12 hover:bg-foreground/25"
                  }`}
                />
              ))}
            </div>
          </div>
        </Row>
      )}
      {sized && (
        <div>
          <SliderField label={t("ui.scale")} value={scale} min={scaleTrack[0]} max={scaleTrack[1]} boundsMin={scaleRange[0]} boundsMax={scaleRange[1]} unit="%" onChange={onScale} onReset={() => onResetOne("scale")} />
          {scaleNote && <p className="pb-2 text-[13px] leading-snug text-muted">{scaleNote}</p>}
        </div>
      )}
      {sized && exact && (
        <div className="py-1">
          <SliderField label={t("ui.settingsMoveX")} value={x} {...rangeX} unit="px" disabled={!!lockedX} onChange={onX} onReset={() => onResetOne("x")} />
          {lockedX && <p className="pb-2 text-[13px] leading-snug text-muted">{lockedX}</p>}
          <SliderField label={t("ui.settingsMoveY")} value={y} {...rangeY} unit="px" onChange={onY} onReset={() => onResetOne("y")} />
          <p className="hidden pb-2 text-[13px] leading-snug text-muted pointer-fine:block">{t("ui.settingsDragHint")}</p>
          <button type="button" className={LINK_BUTTON} onClick={onReset}>{t("ui.settingsResetPlacement")}</button>
        </div>
      )}
      {children}
    </Group>
  )
}
