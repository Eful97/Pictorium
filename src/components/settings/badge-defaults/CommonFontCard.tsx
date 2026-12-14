import { Type } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useShapeBadgeDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"
import { BadgeFontSelector } from "@/components/ui"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { isBadgeFontActive, type EffectiveBadgeFlags } from "@/components/settings/SettingsElementAvailability"
import { CardTitle } from "@/components/settings/BadgeStyleSection"

/** Common badge font (single existing selector, moved outside the genre
 *  gate): the same BadgeFontSelector + target scoping as GenreStyleSection,
 *  rendered once outside the genre AvailabilityGate so a disabled genre
 *  fieldset never traps it. Gated by the canonical isBadgeFontActive over the
 *  effective flags (common text style): with no supported font consumer
 *  active the whole group unmounts — never an orphan disclosure/hint. */
export function CommonFontCard({ shape, onPreviewFamilyChange, flags }: { shape?: BadgeShapeTarget; onPreviewFamilyChange?: (f: DefaultsPreviewFamily) => void; flags: EffectiveBadgeFlags }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { scoped } = useShapeBadgeDefaults(shape)
  const [badgeFont, setBadgeFont] = scoped("badgeFont", ed.defaultBadgeFont, ed.setDefaultBadgeFont)
  const famAttrs = (family: DefaultsPreviewFamily) => ({
    "data-preview-family": family,
    onFocusCapture: () => onPreviewFamilyChange?.(family),
    onPointerDownCapture: () => onPreviewFamilyChange?.(family),
  })
  const fontActive = isBadgeFontActive(flags)
  if (!fontActive) return null
  return (
    <div {...famAttrs("genre")} data-testid="badge-common-font" className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-1.5 shadow-sm">
      <CardTitle icon={Type} color="text-accent-orange">{t("ui.badgeFont")}</CardTitle>
      <BadgeFontSelector value={badgeFont} onChange={(v) => setBadgeFont(v)} />
    </div>
  )
}
