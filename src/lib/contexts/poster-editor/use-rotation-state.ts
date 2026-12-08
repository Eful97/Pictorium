"use client"

import { useState, useCallback } from "react"

/**
 * Per-title rotation pools and exclusions (posters and backdrops), with the
 * explicit/untouched provenance of the per-title rotation flags.
 */
export function useEditorRotationState() {
  // ---- Rotation / esclusioni ----
  const [rotationPosters, setRotationPosters] = useState<string[]>([])
  // Opt-in rotazione portrait (Solo clean = false, default). Stato live
  // per-titolo: l'apertura lo riallinea al mapping salvato, il save deriva la
  // metadata dal pool effettivo (vedi usePosterSave).
  const [rotationIncludeNonClean, setRotationIncludeNonClean] = useState(false)
  const [rotationIncludeOriginal, setRotationIncludeOriginal] = useState(false)
  const [autoRotateClean, setAutoRotateClean] = useState(false)
  // Per-title override provenance: only an explicit ON/OFF is persisted by
  // the save; absent on the wire = a saved title that does not rotate.
  const [autoRotateCleanExplicit, setAutoRotateCleanExplicit] = useState(false)
  const [excludedPosters, setExcludedPosters] = useState<string[]>([])
  const [rotationBackdrops, setRotationBackdrops] = useState<string[]>([])
  const [autoRotateBackdrop, setAutoRotateBackdrop] = useState(false)
  // Provenienza del flag landscape: si salva solo una scelta del titolo.
  const [autoRotateBackdropExplicit, setAutoRotateBackdropExplicit] = useState(false)
  const [excludedBackdrops, setExcludedBackdrops] = useState<string[]>([])
  const setAutoRotateCleanOverride = useCallback((v: boolean) => {
    setAutoRotateClean(v)
    setAutoRotateCleanExplicit(true)
  }, [])
  const setAutoRotateCleanState = useCallback((value: boolean, explicit: boolean) => {
    setAutoRotateClean(value)
    setAutoRotateCleanExplicit(explicit)
  }, [])
  const setAutoRotateBackdropState = useCallback((value: boolean, explicit: boolean) => {
    setAutoRotateBackdrop(value)
    setAutoRotateBackdropExplicit(explicit)
  }, [])
  const setAutoRotateBackdropOverride = useCallback((v: boolean) => {
    setAutoRotateBackdrop(v)
    setAutoRotateBackdropExplicit(true)
  }, [])

  return {
    rotationPosters, setRotationPosters, rotationIncludeNonClean, setRotationIncludeNonClean,
    rotationIncludeOriginal, setRotationIncludeOriginal, autoRotateClean, setAutoRotateClean,
    autoRotateCleanExplicit, excludedPosters, setExcludedPosters, rotationBackdrops, setRotationBackdrops,
    autoRotateBackdrop, setAutoRotateBackdrop, autoRotateBackdropExplicit, excludedBackdrops, setExcludedBackdrops,
    setAutoRotateCleanOverride, setAutoRotateCleanState,
    setAutoRotateBackdropState, setAutoRotateBackdropOverride,
  }
}
