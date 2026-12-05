"use client"

import { useCallback, useRef } from "react"
import type { ShapeDraft } from "@/lib/types"
import { cloneShapeDraft, type ShapeDraftShape } from "@/lib/shape-draft"

/** Per-title other-shape draft stash used by the save boundary (refs only). */
export function useShapeDraftStash() {
  // Shared per-title other-shape draft stash (boundary documented in
  // `src/lib/shape-draft.ts`): single owner + per-shape staged drafts, refs
  // only (no re-render on stash — readers pull synchronously at save time).
  const shapeDraftOwnerRef = useRef<string | null>(null)
  const shapeDraftsRef = useRef(new Map<ShapeDraftShape, ShapeDraft>())
  const stashShapeDraft = useCallback(
    (titleKey: string, shape: ShapeDraftShape, draft: ShapeDraft) => {
      if (shapeDraftOwnerRef.current !== titleKey) {
        shapeDraftsRef.current.clear()
        shapeDraftOwnerRef.current = titleKey
      }
      shapeDraftsRef.current.set(shape, cloneShapeDraft(draft))
    }, [])
  const readShapeDraft = useCallback(
    (titleKey: string, shape: ShapeDraftShape): ShapeDraft | null => {
      if (shapeDraftOwnerRef.current !== titleKey) return null
      const found = shapeDraftsRef.current.get(shape)
      return found ? cloneShapeDraft(found) : null
    }, [])
  const resetShapeDraftsForTitle = useCallback((titleKey: string) => {
    if (shapeDraftOwnerRef.current !== titleKey) {
      shapeDraftsRef.current.clear()
      shapeDraftOwnerRef.current = titleKey
    }
  }, [])
  return { stashShapeDraft, readShapeDraft, resetShapeDraftsForTitle }
}
