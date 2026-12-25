"use client"

import { useCallback } from "react"
import { useDefaultsSetter } from "@/lib/useDefaults"
import type { EditorDefaults } from "./editor-defaults"

/**
 * Episode thumbnail (Miniature) choices: persisted flat defaults exposed
 * under the historical `thumbnail*` names, with their setters.
 */
export function useThumbnailSettings(defaults: EditorDefaults) {
  const {
    defaultThumbnailBadgeStyle, defaultThumbnailAnchor, defaultThumbnailOffsetX, defaultThumbnailOffsetY,
    defaultThumbnailBadgeScale, defaultThumbnailBlur, defaultThumbnailVoteSource, update,
  } = defaults
  // Miniature visual choices: persisted defaults (flat, meta-only). Consumers
  // keep the historical `thumbnail*` names (settings panel + drag adapter), so
  // nothing else changes; every write goes through the same defaults update
  // path, which is what makes the /meta compositor URL match the WYSIWYG
  // preview (acceptance: a saved choice reaches Stremio).
  const thumbnailBadgeStyle = defaultThumbnailBadgeStyle
  const thumbnailBadgeAnchor = defaultThumbnailAnchor
  const thumbnailBadgeOffsetX = defaultThumbnailOffsetX
  const thumbnailBadgeOffsetY = defaultThumbnailOffsetY
  const thumbnailBadgeScale = defaultThumbnailBadgeScale
  const thumbnailBlurEnabled = defaultThumbnailBlur
  const thumbnailVoteSource = defaultThumbnailVoteSource
  const setThumbnailBadgeStyle = useDefaultsSetter(update, "defaultThumbnailBadgeStyle")
  const setThumbnailBadgeAnchor = useDefaultsSetter(update, "defaultThumbnailAnchor")
  const setThumbnailBadgeOffsetX = useDefaultsSetter(update, "defaultThumbnailOffsetX")
  const setThumbnailBadgeOffsetY = useDefaultsSetter(update, "defaultThumbnailOffsetY")
  const setThumbnailBadgeScale = useCallback(
    (v: number | ((prev: number) => number)) => {
      const next = typeof v === "function" ? v(defaultThumbnailBadgeScale) : v
      // Same 10..200 contract as the renderer/query parser.
      update({ defaultThumbnailBadgeScale: Math.max(10, Math.min(200, Math.round(next))) })
    }, [defaultThumbnailBadgeScale, update])
  const setThumbnailBlurEnabled = useDefaultsSetter(update, "defaultThumbnailBlur")
  const setThumbnailVoteSource = useDefaultsSetter(update, "defaultThumbnailVoteSource")
  const setDefaultThumbnailRotation = useDefaultsSetter(update, "defaultThumbnailRotation")
  const setDefaultThumbnailFillerBadge = useDefaultsSetter(update, "defaultThumbnailFillerBadge")
  const setDefaultThumbnailFillerStyle = useDefaultsSetter(update, "defaultThumbnailFillerStyle")
  const setDefaultThumbnailLayout = useDefaultsSetter(update, "defaultThumbnailLayout")
  const setDefaultThumbnailStackFrame = useDefaultsSetter(update, "defaultThumbnailStackFrame")
  const setDefaultThumbnailFillerFrame = useDefaultsSetter(update, "defaultThumbnailFillerFrame")
  return {
    thumbnailBadgeStyle, thumbnailBadgeAnchor, thumbnailBadgeOffsetX, thumbnailBadgeOffsetY,
    thumbnailBadgeScale, thumbnailBlurEnabled, thumbnailVoteSource, setThumbnailBadgeStyle,
    setThumbnailBadgeAnchor, setThumbnailBadgeOffsetX, setThumbnailBadgeOffsetY, setThumbnailBadgeScale,
    setThumbnailBlurEnabled, setThumbnailVoteSource, setDefaultThumbnailRotation,
    setDefaultThumbnailFillerBadge, setDefaultThumbnailFillerStyle, setDefaultThumbnailLayout,
    setDefaultThumbnailStackFrame, setDefaultThumbnailFillerFrame,
  }
}
