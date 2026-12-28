"use client"

import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { DEFAULT_SASH_ORDER, type SashBucket } from "@/lib/badge-priority"
import type { RankingBadgeStyle } from "@/lib/badge-styles"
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
import {
  EXTRA_SASH_STASH_KEY,
  EXTRA_SASH_STASH_KEY_LANDSCAPE,
  popStashedSashOrder,
  RANK_SASH_STASH_KEY,
  RANK_SASH_STASH_KEY_LANDSCAPE,
  stashSashOrder,
} from "@/components/settings/badge-defaults/sash-stash"
import { useShapeBadgeDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"

/**
 * The badges at the top of the poster (ranking and labels) of one format: who
 * is on, in which order, and how the ranking number looks. `stagedStash` =
 * inside the panel with a single Save, where nothing is written before it.
 */
export function useTopBadges(shape: BadgeShapeTarget | undefined, stagedStash: boolean) {
  const ed = usePosterEditor()
  const { isLandscape, scoped } = useShapeBadgeDefaults(shape)
  const [rankingBadges, setRankingBadges] = scoped("rankingBadges", ed.defaultRankingBadges, ed.setDefaultRankingBadges)
  const [sashOrder, setSashOrder] = scoped("sashOrder", ed.defaultSashOrder, ed.setDefaultSashOrder)
  const [ribbonEnabled, setRibbonEnabled] = scoped("ribbonEnabled", ed.defaultRibbonEnabled, ed.setDefaultRibbonEnabled)
  const [rankingBadgeStyle, setRankingBadgeStyle] = scoped("rankingBadgeStyle", ed.defaultRankingBadgeStyle, ed.setDefaultRankingBadgeStyle)
  const [extraBadgeStyle, setExtraBadgeStyle] = scoped("extraBadgeStyle", ed.defaultExtraBadgeStyle, ed.setDefaultExtraBadgeStyle)

  // Rank bucket toggle: surgical rank on/off inside sashOrder (extra and the
  // rest untouched). OFF stashes the exact order under the rank-only target
  // key; ON restores rank at its stashed position without reshuffling the
  // other categories (canonical slot only when no stash exists).
  const rankOn = sashOrder.includes("rank")
  const rankSashStashKey = isLandscape ? RANK_SASH_STASH_KEY_LANDSCAPE : RANK_SASH_STASH_KEY
  // Staged session: stash in memory so page/format switches keep
  // the prior order with zero localStorage/config writes before Save.
  function toggleBucket(bucket: SashBucket, on: boolean) {
    // The rank bucket always goes through the stashed path so the advanced
    // priority list and the Classifica switch behave identically.
    if (bucket === "rank") {
      setRankBucket(on)
      return
    }
    const cur = sashOrder
    if (on) {
      if (cur.includes(bucket)) return
      const home = DEFAULT_SASH_ORDER.indexOf(bucket)
      setSashOrder([
        ...cur.filter((x) => DEFAULT_SASH_ORDER.indexOf(x) < home),
        bucket,
        ...cur.filter((x) => DEFAULT_SASH_ORDER.indexOf(x) > home),
      ])
    } else {
      setSashOrder(cur.filter((x) => x !== bucket))
    }
  }
  // Top-slot selectors. Two independent controls:
  // - "Badge extra" (ui.badgeExtraToggle) = every NON-rank top badge (award:
  //   Oscar/Emmy wins, nominations, IMDb Top 250; extra: custom badge,
  //   sub-genre, true story, …; upcoming/next-episode/new-season "new"). OFF
  //   removes exactly those buckets from the sash while the rank bucket is
  //   left untouched, so the classification keeps following its own switch.
  //   Coming Soon/preRelease is NOT part of this master: it has its own
  //   dedicated selector and stays exactly as configured there.
  //   Enabling it only re-adds the buckets (and re-opens the shared plate gate
  //   if a preset had closed it); it never writes the rank.
  // - "Classifiche" (ui.rankingsToggle) = the RANK bucket only. Never awards.
  // Turning the extras master back ON therefore restores the previous rank
  // state verbatim (the rank bucket is never clobbered).
  const extraMasterBuckets: SashBucket[] = ["upcoming", "new", "award", "extra"]
  const extraMasterOn = extraMasterBuckets.some((b) => sashOrder.includes(b))
  const extraMasterVisible = rankingBadges && extraMasterOn
  const rankMasterVisible = rankingBadges && rankOn
  const extraSashStashKey = isLandscape ? EXTRA_SASH_STASH_KEY_LANDSCAPE : EXTRA_SASH_STASH_KEY
  function setExtraMaster(on: boolean) {
    if (!on) {
      // Remember exactly which non-rank categories were on, then drop them.
      // The rank bucket and the shared plate gate are never touched.
      stashSashOrder(extraSashStashKey, sashOrder.filter((x) => extraMasterBuckets.includes(x)), stagedStash)
      setSashOrder(sashOrder.filter((x) => x === ("rank" as SashBucket)))
      return
    }
    if (!rankingBadges) setRankingBadges(true)
    // Restore the stashed subset when present; a master that was already off
    // (no stash, e.g. preset-cleared buckets) opens the canonical categories.
    const restored = popStashedSashOrder(extraSashStashKey, stagedStash) ?? [...extraMasterBuckets]
    let next = sashOrder
    for (const b of restored) {
      if (next.includes(b)) continue
      const home = DEFAULT_SASH_ORDER.indexOf(b)
      next = [
        ...next.filter((x) => DEFAULT_SASH_ORDER.indexOf(x) < home),
        b,
        ...next.filter((x) => DEFAULT_SASH_ORDER.indexOf(x) > home),
      ]
    }
    setSashOrder(next)
  }
  function setRankMaster(on: boolean) {
    if (on && !rankingBadges) setRankingBadges(true)
    setRankBucket(on)
  }

  function setRankBucket(on: boolean) {
    if (on) {
      if (sashOrder.includes("rank" as SashBucket)) return
      const stashed = popStashedSashOrder(rankSashStashKey, stagedStash)
      const home = stashed ? stashed.indexOf("rank" as SashBucket) : -1
      const without = sashOrder.filter((x) => x !== "rank")
      if (stashed && home >= 0) {
        const at = Math.min(home, without.length)
        setSashOrder([...without.slice(0, at), "rank" as SashBucket, ...without.slice(at)])
        return
      }
      const slot = DEFAULT_SASH_ORDER.indexOf("rank" as SashBucket)
      setSashOrder([
        ...without.filter((x) => DEFAULT_SASH_ORDER.indexOf(x) < slot),
        "rank" as SashBucket,
        ...without.filter((x) => DEFAULT_SASH_ORDER.indexOf(x) > slot),
      ])
    } else {
      if (!sashOrder.includes("rank" as SashBucket)) return
      stashSashOrder(rankSashStashKey, sashOrder, stagedStash)
      setSashOrder(sashOrder.filter((x) => x !== "rank"))
    }
  }

  // Single rank appearance (effective rendering): legacy default+ribbon reads
  // Nastro, legacy default without ribbon reads Badge (standard variant).
  const appearance = resolveRankingAppearance({ rankingBadgeStyle: rankingBadgeStyle, ribbonEnabled: ribbonEnabled })
  const variant: RankBadgeVariant = resolveRankVariant(rankingBadgeStyle)
  const ribbonVariant: RankRibbonVariant = resolveRibbonVariant(rankingBadgeStyle)
  // Freeze the legacy extra look before a rank style change moves it
  // (explicit user choice, never on mount): the extra badge keeps its pixels.
  function writeRankingStyle(rs: RankingBadgeStyle) {
    if (extraBadgeStyle == null) setExtraBadgeStyle(legacyExtraStyleForRank(rankingBadgeStyle))
    setRankingBadgeStyle(rs)
  }
  function handleAppearance(a: RankingAppearance) {
    const v = rankingAppearanceValue(a)
    if (v.rankingBadgeStyle === rankingBadgeStyle && v.ribbonEnabled === ribbonEnabled) return
    writeRankingStyle(v.rankingBadgeStyle)
    setRibbonEnabled(v.ribbonEnabled)
  }
  function handleVariant(v: RankBadgeVariant) {
    const next = rankVariantValue(v)
    if (next.rankingBadgeStyle === rankingBadgeStyle && next.ribbonEnabled === ribbonEnabled) return
    writeRankingStyle(next.rankingBadgeStyle)
    setRibbonEnabled(next.ribbonEnabled)
  }
  function handleRibbonVariant(v: RankRibbonVariant) {
    const next = ribbonVariantValue(v)
    if (next.rankingBadgeStyle === rankingBadgeStyle && next.ribbonEnabled === ribbonEnabled) return
    writeRankingStyle(next.rankingBadgeStyle)
    setRibbonEnabled(next.ribbonEnabled)
  }

  return {
    rankingBadges, sashOrder, setSashOrder, rankingBadgeStyle, extraBadgeStyle, setExtraBadgeStyle,
    rankMasterVisible, extraMasterVisible, setRankMaster, setExtraMaster, toggleBucket, rankOn, setRankBucket,
    appearance, variant, ribbonVariant, handleAppearance, handleVariant, handleRibbonVariant,
  }
}
