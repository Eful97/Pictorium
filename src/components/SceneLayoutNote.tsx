"use client"

import { useT } from "@/lib/contexts/TranslationContext"
import { isAnySceneLayout, isOnlySceneLayouts } from "@/lib/poster-layout-resolve"

/** Says why styles, sizes and positions do nothing under a scene layout. */
export function SceneLayoutNote({ layout, others }: { layout: unknown; others: unknown }) {
  const { t } = useT()
  if (!isAnySceneLayout(layout, others)) return null
  return (
    <p className="px-1 text-[11px] text-zinc-400 leading-snug" data-testid="layout-fixed-hint">
      {t(isOnlySceneLayouts(layout, others) ? "ui.layoutFixedAll" : "ui.layoutFixedSome")}
    </p>
  )
}
