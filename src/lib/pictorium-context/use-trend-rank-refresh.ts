"use client"

import { useCallback, useEffect, useRef } from "react"
import { http } from "../http"
import { getRegionDef } from "../regions"
import { shouldApplyRankRefresh } from "../ranking-source"
import type { useNavigation } from "../useNavigation"
import type { useLocalConfigToken } from "../useLocalConfigToken"
import type { useCustomCatalogs } from "../useCustomCatalogs"
import type { useRankingSources } from "../useRankingSources"

/**
 * Targeted trendRank refresh of the open title, re-run whenever the catalog
 * or ranking persistence acknowledges a save (same title, same user).
 */
export function useTrendRankRefresh({
  selected, tmdbKey, serverHasTmdbKey, defaultRegion, currentUserId, localConfigToken, localConfigTokenStatus,
  setTrendRank, catalogsSyncNonce, rankSourceNonce,
}: {
  selected: ReturnType<typeof useNavigation>["selected"]
  tmdbKey: string
  serverHasTmdbKey: boolean
  defaultRegion: string
  currentUserId: string | null
  localConfigToken: ReturnType<typeof useLocalConfigToken>["token"]
  localConfigTokenStatus: ReturnType<typeof useLocalConfigToken>["status"]
  setTrendRank: (rank: number | null) => void
  catalogsSyncNonce: ReturnType<typeof useCustomCatalogs>["catalogsSyncNonce"]
  rankSourceNonce: ReturnType<typeof useRankingSources>["rankSourceNonce"]
}) {
  // Targeted trendRank refresh for the current item (after a ranking save):
  // same endpoint and params as the item loader, without reloading
  // details/images. Superseded calls resolve stale via the generation guard;
  // a title/user switch mid-flight drops the write via the context guard.
  const rankRefreshRef = useRef(0)
  const rankCtxRef = useRef({ key: "", user: null as string | null })
  rankCtxRef.current = {
    key: selected ? `${selected.media_type}:${selected.id}` : "",
    user: currentUserId,
  }
  const refreshCurrentRank = useCallback(() => {
    const item = selected
    if (!item || (!tmdbKey && !serverHasTmdbKey)) return
    // Token suspend/error: never resolve through the empty namespace while a
    // device selection is pending or failed (silent JW). The persistence
    // effect refires on status transitions.
    if (localConfigTokenStatus === "pending") return
    if (localConfigTokenStatus === "error") {
      setTrendRank(null)
      return
    }
    const gen = ++rankRefreshRef.current
    const fired = { gen, key: `${item.media_type}:${item.id}`, user: currentUserId }
    const regionLang = getRegionDef(defaultRegion).lang
    const userParam = currentUserId ? `&u=${encodeURIComponent(currentUserId)}` : ""
    const configParam = localConfigToken ? `&config=${encodeURIComponent(localConfigToken)}` : ""
    http<{ rank: number | null }>(
      `/api/trending/rank?type=${item.media_type}&id=${item.id}&api_key=${encodeURIComponent(tmdbKey)}&region=${encodeURIComponent(defaultRegion)}&lang=${encodeURIComponent(regionLang)}${userParam}${configParam}`,
      { timeout: 15000, cache: "no-store" },
    ).then(
      (d) => {
        if (!shouldApplyRankRefresh(fired, { gen: rankRefreshRef.current, ...rankCtxRef.current })) return
        setTrendRank(d?.rank ?? null)
      },
      () => {
        if (!shouldApplyRankRefresh(fired, { gen: rankRefreshRef.current, ...rankCtxRef.current })) return
        setTrendRank(null)
      },
    )
  }, [selected, tmdbKey, serverHasTmdbKey, defaultRegion, currentUserId, localConfigToken, localConfigTokenStatus, setTrendRank])

  // Rank follows catalog persistence: any acknowledged ranking or custom
  // save refetches trendRank for the open title (same title, same user).
  // The callback identity is intentionally out of deps (ref-indirection):
  // it renews on every title/key/region switch while the loader already
  // fetches rank there — depending on it would double-fetch on navigation.
  const refreshRankRef = useRef(refreshCurrentRank)
  refreshRankRef.current = refreshCurrentRank
  useEffect(() => {
    refreshRankRef.current()
  }, [catalogsSyncNonce, rankSourceNonce, localConfigTokenStatus])

  return refreshCurrentRank
}
