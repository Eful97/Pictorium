import { useState } from "react"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { effectivePosterLayout, effectiveShapeDefaultFreshScope, effectiveShapeDefaultLayout, effectiveShapeDefaultLayoutOthers } from "@/lib/poster-layout-resolve"
import { isDefaultsPreviewRankConfigured, type DefaultsPreviewFamily } from "@/lib/poster-url"
import { isSceneLayout } from "@/lib/types"

type Side = "rank" | "extra"

/** Parts painted on any title: the sample is chosen for them. The others bring their own. */
const EITHER: readonly DefaultsPreviewFamily[] = ["genre", "ratings", "quality", "logo", "gradient"]

/**
 * Title on the stage for the part being edited: one whose layout paints that
 * part as chosen. The one already on the stage stays whenever it does.
 */
export function usePreviewSample(shape: "portrait" | "landscape") {
  const ed = usePosterEditor()
  const [wish, setWish] = useState<DefaultsPreviewFamily>("auto")
  const [side, setSide] = useState<Side>("rank")

  const canvas = shape === "landscape" ? "landscape" : "poster"
  const paints = (s: Side, part: DefaultsPreviewFamily) => {
    const layout = effectivePosterLayout(
      effectiveShapeDefaultLayout(ed.defaultPosterLayout, ed.landscape, canvas),
      effectiveShapeDefaultFreshScope(ed.defaultPosterFreshScope, ed.landscape, canvas),
      effectiveShapeDefaultLayoutOthers(ed.defaultPosterLayoutOthers, ed.landscape, canvas),
      s === "rank" && isDefaultsPreviewRankConfigured({ ...ed, previewShape: shape }) ? 1 : null,
    )
    // The genre row has its own styles in Standard only; scenes draw every part themselves.
    return part === "genre" ? layout === "standard" : !isSceneLayout(layout)
  }
  const other: Side = side === "rank" ? "extra" : "rank"
  const pick = (part: DefaultsPreviewFamily): Side | null => (paints(side, part) ? side : paints(other, part) ? other : null)
  const family = EITHER.includes(wish) ? pick(wish) ?? pick("quality") ?? side : wish

  const show = (next: DefaultsPreviewFamily) => {
    // What is on the stage now is what the next part tries to keep.
    if (!EITHER.includes(next)) setSide(next === "rank" || next === "auto" ? "rank" : "extra")
    else if (family === "rank" || family === "extra") setSide(family)
    setWish(next)
  }
  return [family, show] as const
}
