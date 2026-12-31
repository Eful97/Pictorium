"use client"

import { useMemo } from "react"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import type { BadgeDragGeometryAdapter } from "@/lib/badge-drag-adapter"
import { clampThumbnailBadgeOffset, clampThumbnailBadgeScale, THUMBNAIL_PREVIEW_OFFSET_RATIO } from "@/components/settings/thumbnail-preview"

/**
 * Drag adapter for the Miniature preview.
 *
 * The overlay (`PosterBadgeDragLayer`) is the SAME implementation used by the
 * poster/landscape editors; only the WRITER differs. This adapter maps the
 * single reported family ("genre" = the thumbnail badge stack) onto the
 * thumbnail offsets and scale, so a drag/resize writes the same state the
 * settings controls and the preview/`/meta` URLs use. No item/ghost surface
 * exists for thumbnails.
 */
export function useThumbnailBadgeGeometry(): BadgeDragGeometryAdapter {
  const ed = usePosterEditor()
  const {
    thumbnailBadgeOffsetX,
    thumbnailBadgeOffsetY,
    thumbnailBadgeScale,
    setThumbnailBadgeOffsetX,
    setThumbnailBadgeOffsetY,
    setThumbnailBadgeScale,
    defaultThumbnailStackFrame,
    defaultThumbnailFillerFrame,
    setDefaultThumbnailStackFrame,
    setDefaultThumbnailFillerFrame,
  } = ed

  return useMemo<BadgeDragGeometryAdapter>(() => ({
    isLandscape: true,
    itemTransforms: {},
    topBadgeScale: 100,
    topBadgeOffsetX: 0,
    topBadgeOffsetY: 0,
    extraBadgeScale: 100,
    extraBadgeOffsetX: 0,
    extraBadgeOffsetY: 0,
    extraBadgeScaleExplicit: null,
    extraBadgeOffsetXExplicit: null,
    extraBadgeOffsetYExplicit: null,
    genreBadgeScale: thumbnailBadgeScale,
    // The drag layer works in preview-canvas px; the state stays on the 320 canvas.
    genreBadgeOffsetX: thumbnailBadgeOffsetX * THUMBNAIL_PREVIEW_OFFSET_RATIO,
    genreBadgeOffsetY: thumbnailBadgeOffsetY * THUMBNAIL_PREVIEW_OFFSET_RATIO,
    qualityBadgeScale: 100,
    qualityBadgeOffsetX: 0,
    qualityBadgeOffsetY: 0,
    separateBadgeScale: 100,
    separateBadgeOffsetX: 0,
    separateBadgeOffsetY: 0,
    networkLogoScale: 100,
    networkLogoOffsetX: 0,
    networkLogoOffsetY: 0,
    logoScale: null,
    logoOffsetX: 0,
    logoOffsetY: 0,
    posterLayout: "standard",
    thumbnailSurface: true,
    titleFrames: {
      network: null, quality: null, separate: null, logo: null, rank: null,
      extra: defaultThumbnailFillerFrame,
      genre: defaultThumbnailStackFrame,
    },
    setTitleFrame: (family, value) => {
      if (family === "genre") setDefaultThumbnailStackFrame(value)
      else if (family === "extra") setDefaultThumbnailFillerFrame(value)
    },
    applyFamilyMoves: (moves) => {
      for (const move of moves) {
        if (move.family !== "genre") continue
        setThumbnailBadgeOffsetX(clampThumbnailBadgeOffset(move.offsetX / THUMBNAIL_PREVIEW_OFFSET_RATIO))
        setThumbnailBadgeOffsetY(clampThumbnailBadgeOffset(move.offsetY / THUMBNAIL_PREVIEW_OFFSET_RATIO))
      }
    },
    applyItemMoves: () => {},
    setFamilyScale: (family, scale) => {
      if (family !== "genre") return
      setThumbnailBadgeScale(clampThumbnailBadgeScale(scale))
    },
    resetFamilies: (families) => {
      if (!families.includes("genre")) return
      setThumbnailBadgeOffsetX(0)
      setThumbnailBadgeOffsetY(0)
      setThumbnailBadgeScale(100)
    },
    resetItems: () => {},
    rejoin: () => {},
  }), [
    thumbnailBadgeOffsetX,
    thumbnailBadgeOffsetY,
    thumbnailBadgeScale,
    setThumbnailBadgeOffsetX,
    setThumbnailBadgeOffsetY,
    setThumbnailBadgeScale,
    defaultThumbnailStackFrame,
    defaultThumbnailFillerFrame,
    setDefaultThumbnailStackFrame,
    setDefaultThumbnailFillerFrame,
  ])
}
