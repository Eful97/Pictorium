"use client"

import { useState, useCallback } from "react"

/**
 * Per-title episode state: episode group, per-episode still overrides and
 * the daily still rotation override (null = inherit the space default).
 */
export function useEditorEpisodeState() {
  // ---- Episode Group state ----
  const [episodeGroupId, setEpisodeGroupId] = useState<string | null>(null)
  const [episodeThumbnailStills, setEpisodeThumbnailStills] = useState<Record<string, string>>({})
  // Per-title thumbnail rotation override (null = inherit the space default).
  const [thumbnailRotationOverride, setThumbnailRotationOverrideState] = useState<boolean | null>(null)
  const setThumbnailRotationOverride = useCallback(
    (v: boolean | null | ((prev: boolean | null) => boolean | null)) => {
      setThumbnailRotationOverrideState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return typeof next === "boolean" ? next : null
      })
    }, [])
  return {
    episodeGroupId, setEpisodeGroupId, episodeThumbnailStills, setEpisodeThumbnailStills,
    thumbnailRotationOverride, setThumbnailRotationOverride,
  }
}
