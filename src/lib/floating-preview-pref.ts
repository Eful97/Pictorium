"use client"

/**
 * Corner and size of the mobile floating settings preview: a per-device UI
 * preference stored in localStorage. Never a render parameter. Every storage
 * access is guarded, so a blocked storage only loses the memory.
 */

export type FloatingPreviewCorner = "tl" | "tr" | "bl" | "br"
export type FloatingPreviewSize = "mini" | "small" | "large"
export interface FloatingPreviewPref {
  corner: FloatingPreviewCorner
  size: FloatingPreviewSize
}

export const FLOATING_PREVIEW_STORAGE_KEY = "pictorium.floatingPreview"

const DEFAULT_PREF: FloatingPreviewPref = { corner: "br", size: "small" }

export function readFloatingPreviewPref(): FloatingPreviewPref {
  try {
    const m = /^(tl|tr|bl|br):(mini|small|large)$/.exec(window.localStorage.getItem(FLOATING_PREVIEW_STORAGE_KEY) ?? "")
    return m ? { corner: m[1] as FloatingPreviewCorner, size: m[2] as FloatingPreviewSize } : DEFAULT_PREF
  } catch {
    return DEFAULT_PREF
  }
}

export function writeFloatingPreviewPref({ corner, size }: FloatingPreviewPref): void {
  try {
    window.localStorage.setItem(FLOATING_PREVIEW_STORAGE_KEY, `${corner}:${size}`)
  } catch {
    // Storage unavailable: the choice still holds until the panel closes.
  }
}
