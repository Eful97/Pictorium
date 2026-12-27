import type { LayoutPair } from "@/components/PosterLayoutPicker"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { resolveLogoDisplayedRank } from "@/lib/logo-selection"
import { effectivePosterLayout } from "@/lib/poster-layout-resolve"

/** Layout of the open title: how to change it, and whether the badges can be styled under it. */
export function usePerTitleLayout() {
  const ed = usePosterEditor()
  const selected = usePSelector((v) => v.selected)
  const trendRank = usePSelector((v) => v.trendRank)
  const mdblistAnimeList = usePSelector((v) => v.mdblistAnimeList)

  function setLayouts(next: LayoutPair) {
    // Actual entry only: re-picking Fresh keeps the slider edits made on it.
    // Per-title offsets are plain numbers (0 = neutral), unlike the defaults.
    if (next.layout === "fresh" && ed.posterLayout !== "fresh") {
      ed.setGenreBadgeOffsetX(0)
      ed.setGenreBadgeOffsetY(0)
      ed.setLogoOffsetX(0)
      ed.setLogoOffsetY(0)
    }
    if (next.layout !== ed.posterLayout) {
      ed.setPosterLayout(next.layout)
      if (ed.posterFreshScope !== "ranked") ed.setPosterFreshScope("ranked")
    }
    if (next.others !== ed.posterLayoutOthers) ed.setPosterLayoutOthers(next.others)
  }

  // Only Standard can be styled: under any other layout the style pickers go
  // away. Follows the layout this title really gets, with or without a rank.
  const customExtra = typeof ed.customBadge === "string" && ed.customBadge.trim().length > 0
  const displayedRank = resolveLogoDisplayedRank({
    trendRank,
    animeRank: selected ? (mdblistAnimeList?.find((a) => a.id === selected.id)?.rank ?? null) : null,
    rankingEnabled: ed.rankingBadges,
    hasCustomExtra: customExtra,
    showComingSoon: ed.preRelease && !customExtra,
  })
  const stylable = effectivePosterLayout(ed.posterLayout, ed.posterFreshScope, ed.posterLayoutOthers, displayedRank) === "standard"

  return { setLayouts, stylable }
}
