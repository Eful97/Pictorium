"use client"

import type { LayoutPair } from "@/components/PosterLayoutPicker"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useShapeBadgeDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"

/** Layout of the titles in a ranking and of all the others, for one format. */
export function useLayoutChoice(shape: BadgeShapeTarget | undefined) {
  const ed = usePosterEditor()
  const { scoped } = useShapeBadgeDefaults(shape)
  const [layout, setLayout] = scoped("posterLayout", ed.defaultPosterLayout, ed.setDefaultPosterLayout)
  const [others, setOthers] = scoped("posterLayoutOthers", ed.defaultPosterLayoutOthers, ed.setDefaultPosterLayoutOthers)
  const [, setGenreX] = scoped("genreBadgeOffsetX", ed.defaultGenreBadgeOffsetX, ed.setDefaultGenreBadgeOffsetX)
  const [, setGenreY] = scoped("genreBadgeOffsetY", ed.defaultGenreBadgeOffsetY, ed.setDefaultGenreBadgeOffsetY)
  const [, setLogoX] = scoped("logoOffsetX", ed.defaultLogoOffsetX, ed.setDefaultLogoOffsetX)
  const [, setLogoY] = scoped("logoOffsetY", ed.defaultLogoOffsetY, ed.setDefaultLogoOffsetY)
  const setLayouts = (next: LayoutPair) => {
    // Actual entry only: re-picking Fresh keeps the slider edits made on it.
    if (next.layout === "fresh" && layout !== "fresh") {
      setGenreX(0)
      setGenreY(0)
      setLogoX(null)
      setLogoY(null)
    }
    if (next.layout !== layout) setLayout(next.layout)
    if (next.others !== others) setOthers(next.others)
  }
  return { layout, others, setLayouts }
}
