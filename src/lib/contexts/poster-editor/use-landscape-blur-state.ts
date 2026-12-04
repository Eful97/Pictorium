"use client"

import { useState, useCallback } from "react"
import type { LandscapeBlurState } from "../poster-editor-types"
import { LANDSCAPE_BLUR_DEFAULTS } from "../poster-editor-types"

/** Per-title landscape gradient profile with its dirty flag (drives the save). */
export function useLandscapeBlurState() {
  // Profilo sfumatura landscape (Trasforma · Orizzontale): stato per-titolo
  // indipendente dai flat (profilo portrait). Ogni patch utente alza il flag
  // dirty (guida il save); resetLandscapeBlur lo reinizializza (apertura titolo).
  // Valori e flag dirty si aggiornano sempre insieme: un solo stato.
  const [landscapeBlurState, setLandscapeBlurState] = useState<{ values: LandscapeBlurState; dirty: boolean }>(
    { values: LANDSCAPE_BLUR_DEFAULTS, dirty: false })
  const landscapeBlur = landscapeBlurState.values
  const landscapeBlurDirty = landscapeBlurState.dirty
  const setLandscapeBlur = useCallback(
    (patch: Partial<LandscapeBlurState>) => {
      setLandscapeBlurState((prev) => ({ values: { ...prev.values, ...patch }, dirty: true }))
    }, [])
  const resetLandscapeBlur = useCallback(
    (values: LandscapeBlurState) => {
      setLandscapeBlurState({ values, dirty: false })
    }, [])
  return { landscapeBlur, landscapeBlurDirty, setLandscapeBlur, resetLandscapeBlur }
}
