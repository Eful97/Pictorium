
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
