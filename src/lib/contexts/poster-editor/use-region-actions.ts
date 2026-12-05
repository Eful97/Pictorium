"use client"

import { useMemo, useCallback, useRef } from "react"

/** Stable region applier for the narrow region-actions context (H3). */
export function useRegionActions({ setRegion, setDefaultRegion }: { setRegion: (v: string) => void; setDefaultRegion: (v: string) => void }) {
  // H3: stable region applier for AppShell (LangPicker). Reads the latest
  // setters via ref so its identity never changes — the shell subscribes to
  // this narrow context only and skips every editor-tick re-render. Same
  // order as the previous inline handler (default first, then live).
  const regionActionsRef = useRef({ setRegion, setDefaultRegion })
  regionActionsRef.current = { setRegion, setDefaultRegion }
  const applyRegion = useCallback((regionCode: string) => {
    regionActionsRef.current.setDefaultRegion(regionCode)
    regionActionsRef.current.setRegion(regionCode)
  }, [])
  const regionActionsValue = useMemo(() => ({ applyRegion }), [applyRegion])
  return { regionActionsValue }
}
