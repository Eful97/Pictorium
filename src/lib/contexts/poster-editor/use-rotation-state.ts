"use client"

import { useState, useCallback } from "react"

/**
 * Per-title rotation pools and exclusions (posters and backdrops), with the
 * explicit/inherit provenance of the clean-poster rotation override.
 */
export function useEditorRotationState({ defaultAutoRotateClean }: { defaultAutoRotateClean: boolean }) {
  // ---- Rotation / esclusioni ----
  const [rotationPosters, setRotationPosters] = useState<string[]>([])
  // Opt-in rotazione portrait (Solo clean = false, default). Stato live
  // per-titolo: l'apertura lo riallinea al mapping salvato, il save deriva la
  // metadata dal pool effettivo (vedi usePosterSave).
  const [rotationIncludeNonClean, setRotationIncludeNonClean] = useState(false)
  const [rotationIncludeOriginal, setRotationIncludeOriginal] = useState(false)
  const [autoRotateClean, setAutoRotateClean] = useState(false)
  // Per-title override provenance: null/absent on the wire = inherit the
  // space default (`defaultAutoRotateClean`). Explicit ON/OFF is persisted by
  // the save; an untouched title keeps inheriting (no migration of saves).
  const [autoRotateCleanExplicit, setAutoRotateCleanExplicit] = useState(false)
  const [excludedPosters, setExcludedPosters] = useState<string[]>([])
  const [rotationBackdrops, setRotationBackdrops] = useState<string[]>([])
  const [autoRotateBackdrop, setAutoRotateBackdrop] = useState(false)
  // Provenienza del flag landscape: esplicito = il titolo ha scelto, altrimenti
  // eredita il default di spazio (non va congelato come esplicito al save).
  const [autoRotateBackdropExplicit, setAutoRotateBackdropExplicit] = useState(false)
  const [excludedBackdrops, setExcludedBackdrops] = useState<string[]>([])
  // Per-title rotation override (see interface contract): explicit values are
  // saved, the reset returns to inherit so the space default keeps governing.
  const setAutoRotateCleanOverride = useCallback((v: boolean) => {
    setAutoRotateClean(v)
    setAutoRotateCleanExplicit(true)
  }, [])
  const resetAutoRotateCleanOverride = useCallback(() => {
    setAutoRotateClean(defaultAutoRotateClean)
    setAutoRotateCleanExplicit(false)
  }, [defaultAutoRotateClean])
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
    setAutoRotateCleanOverride, resetAutoRotateCleanOverride, setAutoRotateCleanState,
    setAutoRotateBackdropState, setAutoRotateBackdropOverride,
  }
}
