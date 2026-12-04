"use client"

import { useCallback } from "react"
import { slotsReferencingCustom } from "../ranking-source"
import type { useCustomCatalogs } from "../useCustomCatalogs"
import type { useRankingSources } from "../useRankingSources"

type Catalogs = ReturnType<typeof useCustomCatalogs>
type Ranking = ReturnType<typeof useRankingSources>

/** Catalog actions that also reset the Top 20 ranking slots they affect. */
export function useCatalogResets({
  removeCustomCatalogBase, resetDefaultCatalogs, rankingSourceMovie, rankingSourceSeries, setRankingSource,
}: {
  removeCustomCatalogBase: Catalogs["removeCustomCatalog"]
  resetDefaultCatalogs: Catalogs["resetDefaultCatalogs"]
  rankingSourceMovie: Ranking["rankingSourceMovie"]
  rankingSourceSeries: Ranking["rankingSourceSeries"]
  setRankingSource: Ranking["setRankingSource"]
}) {
  // Deleting a custom can never drive Top 20 again: clear the raw reference
  // in slots pointing at it, so a same-id reimport can not resurrect a stale
  // selection. Disabling alone keeps the raw value (re-enable restores it).
  const removeCustomCatalog = useCallback(async (id: string) => {
    removeCustomCatalogBase(id)
    const jobs = slotsReferencingCustom(rankingSourceMovie, rankingSourceSeries, id).map((slot) =>
      setRankingSource(slot, ""),
    )
    await Promise.all(jobs)
  }, [removeCustomCatalogBase, rankingSourceMovie, rankingSourceSeries, setRankingSource])

  // "Ripristina liste predefinite": factory restore of the two general
  // JustWatch Top 20 lists only. Catalog slice (disabled/home/order/
  // renames) resets synchronously via the hook; both ranking slots return
  // to factory charts (`""`) through the existing ranking PUT chain while
  // the imported custom lists stay available. Never auto-fires: the manager
  // reset button calls this only after an explicit two-step confirmation.
  const resetDefaultLists = useCallback(async () => {
    resetDefaultCatalogs()
    await Promise.all([
      setRankingSource("movie", ""),
      setRankingSource("series", ""),
    ])
  }, [resetDefaultCatalogs, setRankingSource])

  return { removeCustomCatalog, resetDefaultLists }
}
