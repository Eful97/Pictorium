import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import {
  legacyExtraStyleForRank,
  rankingAppearanceValue,
  rankVariantValue,
  resolveRankingAppearance,
  resolveRankVariant,
  resolveRibbonVariant,
  ribbonVariantValue,
  type RankBadgeVariant,
  type RankingAppearance,
  type RankRibbonVariant,
} from "@/components/RankingAppearanceSelector"
import type { RankingBadgeStyle } from "@/lib/badge-styles"

/** Look of the ranking badge of the open title, shared by both editors. */
export function useTitleRankStyle() {
  const ed = usePosterEditor()
  // Single rank appearance (effective rendering, same contract as the
  // defaults panel): legacy default+ribbon reads Nastro, legacy default
  // without ribbon reads Badge (standard variant). Pure read — never writes.
  const appearance = resolveRankingAppearance({ rankingBadgeStyle: ed.rankingBadgeStyle, ribbonEnabled: ed.ribbonEnabled })
  const variant: RankBadgeVariant = resolveRankVariant(ed.rankingBadgeStyle)
  const ribbonVariant: RankRibbonVariant = resolveRibbonVariant(ed.rankingBadgeStyle)
  // Freeze the legacy extra look before a rank style change moves it
  // (explicit user choice only, never on mount): the extra badge keeps pixels.
  function writeRankingStyle(rs: RankingBadgeStyle) {
    if (ed.extraBadgeStyle == null) ed.setExtraBadgeStyle(legacyExtraStyleForRank(ed.rankingBadgeStyle))
    ed.setRankingBadgeStyle(rs)
  }
  function handleAppearance(a: RankingAppearance) {
    const v = rankingAppearanceValue(a)
    if (v.rankingBadgeStyle === ed.rankingBadgeStyle && v.ribbonEnabled === ed.ribbonEnabled) return
    writeRankingStyle(v.rankingBadgeStyle)
    ed.setRibbonEnabled(v.ribbonEnabled)
  }
  function handleVariant(v: RankBadgeVariant) {
    const next = rankVariantValue(v)
    if (next.rankingBadgeStyle === ed.rankingBadgeStyle && next.ribbonEnabled === ed.ribbonEnabled) return
    writeRankingStyle(next.rankingBadgeStyle)
    ed.setRibbonEnabled(next.ribbonEnabled)
  }
  function handleRibbonVariant(v: RankRibbonVariant) {
    const next = ribbonVariantValue(v)
    if (next.rankingBadgeStyle === ed.rankingBadgeStyle && next.ribbonEnabled === ed.ribbonEnabled) return
    writeRankingStyle(next.rankingBadgeStyle)
    ed.setRibbonEnabled(next.ribbonEnabled)
  }

  return { appearance, variant, ribbonVariant, handleAppearance, handleVariant, handleRibbonVariant }
}
