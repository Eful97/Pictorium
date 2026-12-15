import type { DragTarget } from "@/components/settings/drag-layer/targets"
import { FAMILY_LABEL_KEY } from "@/components/settings/drag-layer/constants"
import { BADGE_ITEM_QUALITY_COMBO, badgeItemLabelKind, qualityHomeBaseLabel, ratingSlotLabel } from "@/lib/badge-item-transforms"
import { VIDEO_FORMAT_OPTIONS } from "@/lib/av-specs"

/** Translation label of one target (group family or single item identity). */
export function badgeTargetLabel(target: DragTarget, t: (key: string, params?: Record<string, string | number>) => string): string {
  if (target.kind === "family") return t(FAMILY_LABEL_KEY[target.family])
  const kind = badgeItemLabelKind(target.id)
  if (!kind) return target.id
  // A SLOT (painted or ghost) is a position, not a provider: the code
  // literal `Slot Rating <n>` is deliberate (no i18n key exists for it).
  if (kind.kind === "slot") return ratingSlotLabel(kind.slot)
  if (kind.kind === "rating") {
    const key = `ui.source_${kind.id}`
    const translated = t(key)
    return translated && translated !== key ? translated : kind.id.toUpperCase()
  }
  if (kind.kind === "tier") return t("ui.badgeQuality")
  if (kind.kind === "age") return t("ui.ageBadge")
  if (kind.kind === "combo") {
    return target.id === BADGE_ITEM_QUALITY_COMBO ? "Dolby Vision + Atmos" : t("ui.badgeQuality")
  }
  // A HOME is a content group of the quality stack, never a badge: its
  // label reuses the EXISTING sources of the group (quality/age label, the
  // Dolby lockup literal, the A/V full names) behind the historical
  // "Slot N" code literal — no new i18n key, no per-locale label.
  if (kind.kind === "home") return `Slot ${qualityHomeBaseLabel(kind.home, t)}`
  const format = kind.kind === "format" ? kind.format : undefined
  const option = format ? VIDEO_FORMAT_OPTIONS.find((o) => o.id === format) : undefined
  return option?.fullName ?? (format ? format.toUpperCase() : t("ui.badgeQuality"))
}
