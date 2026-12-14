"use client"

import { useState, useRef, useEffect, useCallback } from "react"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import type { ShapeDraft } from "@/lib/types"
import { perTitleDraftKey } from "@/lib/shape-draft"

export type SaveState = "idle" | "saving" | "error"

/** Salva / Salva solo copertina (guardia in volo condivisa) e scorciatoia Ctrl+S. */
export function usePosterSaveActions(getShapeStash: (otherShape: "poster" | "landscape", saveKey: string) => ShapeDraft | null) {
  const saveConfig = usePSelector((v) => v.saveConfig)
  const saveCoverOnly = usePSelector((v) => v.saveCoverOnly)
  const selected = usePSelector((v) => v.selected)
  const currentUserId = usePSelector((v) => v.currentUserId)
  const ed = usePosterEditor()
  const saveFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [saveFlash, setSaveFlash] = useState(false)
  const [saveState, setSaveState] = useState<"idle" | "saving" | "error">("idle")
  const saveStateRef = useRef(saveState)
  saveStateRef.current = saveState
  // Returns whether the staged draft reached the server (false while another
  // save is in flight or on failure), so callers can keep the draft intact.
  const handleSave = useCallback(async (): Promise<boolean> => {
    if (saveStateRef.current === "saving") return false
    // Synchronous guard: the ref assignment above only runs on render, so a
    // second call before rerender would slip through — mark in-flight now.
    saveStateRef.current = "saving"
    setSaveState("saving")
    try {
      // Both-shape edits before save: the staged other-shape style values
      // (shape stash, newer than the saved mapping) travel with the save so
      // the non-editing shape's look is preserved verbatim — never the edited
      // live value, never dropped. Absent when the other shape was never
      // visited (boundary from the saved mapping). Identity-gated: the stash
      // belongs to exactly one title (shapeStashKey) — after opening
      // title B, title A's stash must never be forwarded into B's save.
      const otherShape = ed.posterShape === "landscape" ? "poster" : "landscape"
      const saveKey = selected ? perTitleDraftKey(currentUserId, selected.media_type, selected.id) : "new"
      const stashed = getShapeStash(otherShape, saveKey)
      const ok = await saveConfig(stashed ? { otherShapeStash: stashed } : undefined)
      if (ok !== false) {
        saveStateRef.current = "idle"
        setSaveState("idle")
        setSaveFlash(true)
        if (saveFlashTimerRef.current) clearTimeout(saveFlashTimerRef.current)
        saveFlashTimerRef.current = setTimeout(() => setSaveFlash(false), 600)
        return true
      }
      saveStateRef.current = "error"
      setSaveState("error")
      return false
    } catch {
      saveStateRef.current = "error"
      setSaveState("error")
      return false
    }
  }, [saveConfig, ed.posterShape, selected, currentUserId, getShapeStash])

  // Second action: cover-only save shares the progress state (simultaneous
  // actions disabled while saving); on success the context resets the
  // editor visuals to the global defaults, on failure all edits are kept.
  // Shared in-flight guard (anche per Ctrl+S): nessuna delle due azioni parte
  // mentre l'altra è in volo.
  const handleSaveCoverOnly = useCallback(async () => {
    if (saveStateRef.current === "saving") return
    saveStateRef.current = "saving"
    setSaveState("saving")
    try {
      const ok = await saveCoverOnly()
      if (ok) {
        saveStateRef.current = "idle"
        setSaveState("idle")
        setSaveFlash(true)
        if (saveFlashTimerRef.current) clearTimeout(saveFlashTimerRef.current)
        saveFlashTimerRef.current = setTimeout(() => setSaveFlash(false), 600)
      } else {
        saveStateRef.current = "error"
        setSaveState("error")
      }
    } catch {
      saveStateRef.current = "error"
      setSaveState("error")
    }
  }, [saveCoverOnly])

  useEffect(() => {
    return () => {
      if (saveFlashTimerRef.current) clearTimeout(saveFlashTimerRef.current)
    }
  }, [])

  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "s" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        handleSave()
      }
    }
    window.addEventListener("keydown", fn)
    return () => window.removeEventListener("keydown", fn)
  }, [handleSave])

  return { saveState, saveFlash, handleSave, handleSaveCoverOnly }
}
