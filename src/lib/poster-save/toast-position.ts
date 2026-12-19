import type { CSSProperties } from "react"

/**
 * Per-title save success toast position: bottom-right on desktop (>= lg),
 * global top-center below lg. Evaluated at toast time (SSR-safe); the global
 * Toaster stays top-center for errors and settings.
 */
export function saveSuccessToastPosition(): "bottom-right" | undefined {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined
  try {
    return window.matchMedia("(max-width: 1023.5px)").matches ? undefined : "bottom-right"
  } catch {
    return undefined
  }
}

/**
 * Duration + CSS var that drives the toast timer bar (globals.css,
 * `--toast-duration`): keep bar and sonner's real timer in sync for toasts
 * with a custom duration.
 */
export function toastTimer(ms: number): { duration: number; style: CSSProperties } {
  return { duration: ms, style: { "--toast-duration": `${ms}ms` } as CSSProperties }
}
