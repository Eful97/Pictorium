"use client"

import type { ReactNode } from "react"
import { SceneLayoutNote } from "@/components/SceneLayoutNote"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"
import type { BadgeFrameFamily } from "@/lib/badge-frame"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import { FrameActions } from "./FrameActions"

/**
 * Place and size of a badge that a frame holds only in part: what still moves
 * stays on screen, with the way out of the frame under it.
 */
export function BadgePlacement({ framed, actions, children }: {
  framed: boolean
  /** Family whose frame this title can remove. */
  actions?: BadgeFrameFamily | false
  children: ReactNode
}) {
  const { t } = useT()
  const ed = usePosterEditor()
  const note = <SceneLayoutNote layout={ed.posterLayout} others={ed.posterLayoutOthers} />
  // Scene layouts are fixed compositions: nothing here would move anything.
  if (isOnlySceneLayouts(ed.posterLayout, ed.posterLayoutOthers)) return note
  return (
    <div data-testid="editor-badge-placement" className="ed-placement">
      {note}
      {children}
      {framed && (
        <>
          <p className="ed-note mt-2">{t("ui.badgeFrameLockedCaption")}</p>
          {actions && <FrameActions family={actions} />}
        </>
      )}
    </div>
  )
}
