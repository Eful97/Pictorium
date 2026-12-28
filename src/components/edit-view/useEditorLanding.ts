"use client"

import { useEffect, useState } from "react"
import { usePSelector } from "@/lib/context"
import type { EditorTool } from "@/lib/editor-pages"
import { clearPlotTab, peekPlotTab } from "@/lib/plot-intent"

/** Page the editor opens on, from the area the title was picked in. */
export function useEditorLanding() {
  const sourceView = usePSelector((v) => v.sourceView)
  // The "Trame" list belongs to the orderings area: it wins over the seasons.
  const [plots] = useState(peekPlotTab)
  useEffect(clearPlotTab, [])
  // One-shot: coming from the thumbnails opens their studio. EpisodePreview
  // consumes it once open, so moving between pages never opens it again.
  const [autoOpenThumbnailStudio, setAutoOpenThumbnailStudio] = useState(sourceView === "thumbnails")

  const fromOrderings = sourceView === "orderings"
  const landing: EditorTool = plots && fromOrderings ? "plot" : fromOrderings || sourceView === "thumbnails" ? "seasons" : "layout"
  return { landing, autoOpenThumbnailStudio, setAutoOpenThumbnailStudio }
}
