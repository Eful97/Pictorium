"use client"

import { useState } from "react"
import { ChevronDown, RotateCcw } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import {
  BADGE_ITEM_QUALITY_HOMES,
  BADGE_ITEM_RATING_SLOTS,
  badgeItemTransform,
  isNeutralBadgeItemTransform,
} from "@/lib/badge-item-transforms"
import { BadgeItemTransformControls } from "@/components/settings/BadgeItemTransformControls"
import { IconButton, LINK_BUTTON, Row } from "@/components/settings/SettingsRows"
import { useDefaultsPreviewBuilder, type PreviewTarget } from "@/components/settings/useNetworkFollow"
import { useShapeBadgeGeometryDefaults } from "@/components/settings/useShapeDefaults"

/** Moves and resizes one badge of a group, which otherwise move together. */
export function SingleBadges({ family, target }: { family: "quality" | "separate"; target: PreviewTarget }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const shape = target.previewShape === "landscape" ? "landscape" : "poster"
  const defaults = useShapeBadgeGeometryDefaults(shape)
  const build = useDefaultsPreviewBuilder(target)
  const ids: readonly string[] = family === "quality" ? BADGE_ITEM_QUALITY_HOMES : BADGE_ITEM_RATING_SLOTS
  const moved = ids.filter((id) => !isNeutralBadgeItemTransform(badgeItemTransform(defaults.itemTransforms, id))).length
  return (
    <Row
      label={t("ui.settingsSingleBadges")}
      hint={t("ui.settingsSingleBadgesHint")}
      below={open && (
        <div className="space-y-3">
          <BadgeItemTransformControls previewUrl={build().url} family={family} shape={shape} />
          <div className="flex flex-wrap items-center gap-x-4">
            <button type="button" className={LINK_BUTTON} data-testid={`badge-group-rejoin-${family}`} onClick={() => defaults.rejoin({ families: [family] })}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              {t("ui.badgeGroupRejoin")}
            </button>
            <p className="min-w-0 flex-1 basis-52 text-[13px] leading-snug text-muted">{t("ui.badgeRejoinHint")}</p>
          </div>
        </div>
      )}
    >
      <span className="text-[13px] text-muted">{moved === 0 ? t("ui.settingsSingleNone") : t("ui.settingsSingleMoved", { n: moved })}</span>
      <IconButton label={t("ui.settingsSingleBadges")} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <ChevronDown className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </IconButton>
    </Row>
  )
}
