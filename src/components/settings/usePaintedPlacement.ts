"use client"

import type { BadgeDragFamily } from "@/lib/badge-drag-geometry"
import type { FrameLayout } from "@/lib/badge-frame"
import { getQualityBadgeOffsetDefault, getSeparateBadgeDefaultScale, separateBadgeScaleToUI, uiToSeparateBadgeScale } from "@/lib/badge-styles"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import {
  parseFallbackGeometry,
  serializeFallbackGeometry,
  withFallbackGeometryEntry,
  type FallbackGeometryEntry,
  type FallbackGeometryFamily,
  type GeometryLayout,
} from "@/lib/fallback-geometry"
import { useShapeBadgeGeometryDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"

/** What the poster on the stage shows for the part of the open page. */
export interface PaintedPart {
  /** "fallback" = a title outside the rankings. */
  readonly layout: GeometryLayout | null
  /** The part is held by a saved frame, stored for this layout. */
  readonly frame: FrameLayout | null
}

/**
 * Place and size of one part as the stage shows them. A part dragged on a title
 * outside the rankings has a place of its own there: while such a title is on
 * the stage the sliders and the resets act on that one. `props` overrides the
 * common props of `PlacementGroup`.
 */
export function usePaintedPlacement(family: BadgeDragFamily, shape: BadgeShapeTarget, painted?: PaintedPart) {
  const ed = usePosterEditor()
  const isLandscape = shape === "landscape"
  const canvas = isLandscape ? "landscape" : "poster"
  const geometry = useShapeBadgeGeometryDefaults(canvas, "fallback")
  const frame = painted?.frame
  const framed = frame ? { onFrameReset: () => ed.setDefaultFrame(family, null, canvas, frame) } : {}
  if (painted?.layout !== "fallback" || family === "rank" || family === "extra") return { entry: null, props: framed }

  const own = family as FallbackGeometryFamily
  const all = parseFallbackGeometry(isLandscape ? ed.landscape.fallbackGeometry : ed.defaultFallbackGeometry)
  const entry = all[own]
  if (!entry) return { entry: null, props: framed }

  const set = (patch: Partial<FallbackGeometryEntry>) => {
    const next = serializeFallbackGeometry(withFallbackGeometryEntry(all, own, { ...entry, ...patch }))
    if (isLandscape) ed.setLandscape({ fallbackGeometry: next })
    else ed.setDefaultFallbackGeometry(next)
  }
  const separate = own === "separate"
  const scale = own === "logo" ? null : separate ? getSeparateBadgeDefaultScale(ed.defaultSeparateRatingsStyle) : 100
  return {
    entry,
    props: {
      ...framed,
      ...(entry.scale === null ? null : { scale: separate ? separateBadgeScaleToUI(entry.scale) : entry.scale }),
      x: entry.offsetX,
      y: entry.offsetY,
      onScale: (v: number) => set({ scale: separate ? uiToSeparateBadgeScale(v) : v }),
      onX: (v: number) => set({ offsetX: v }),
      onY: (v: number) => set({ offsetY: v }),
      onResetOne: (k: "scale" | "x" | "y") =>
        set(k === "scale"
          ? { scale }
          : k === "x"
            ? { offsetX: own === "quality" ? getQualityBadgeOffsetDefault(canvas, "x") : 0 }
            : { offsetY: own === "quality" ? getQualityBadgeOffsetDefault(canvas, "y") : 0 }),
      onReset: () => geometry.resetFamily(own),
    },
  }
}
