"use client"

import { LINK_BUTTON } from "@/components/settings/SettingsRows"
import { BADGE_FRAME_REGISTRY, type BadgeFrameFamily } from "@/lib/badge-frame"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"

/** Ways out of a frame, for this title only. */
export function FrameActions({ family }: { family: BadgeFrameFamily }) {
  const { t } = useT()
  const ed = usePosterEditor()
  return (
    <div className="flex flex-col items-start">
      <button type="button" className={LINK_BUTTON} onClick={() => ed.setFrame(family, "0")}>{t("ui.badgeFrameRemoveForTitle")}</button>
      {ed[BADGE_FRAME_REGISTRY[family].key] !== null && <button type="button" className={LINK_BUTTON} onClick={() => ed.setFrame(family, null)}>{t("ui.badgeFrameUseGlobal")}</button>}
    </div>
  )
}
