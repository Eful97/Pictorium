"use client"

import { useEffect, type ReactNode, type RefObject } from "react"

/**
 * Closes a popover on Escape or on a pointer press outside `rootRef` (the
 * selector root, so presses on its own tiles keep their own click handlers).
 */
export function useDismissOnOutside(rootRef: RefObject<HTMLElement | null>, active: boolean, onClose: () => void) {
  useEffect(() => {
    if (!active) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("touchstart", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("touchstart", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [rootRef, active, onClose])
}

/** Small chevron on the right of a family tile: tells the user the family opens a variants dropdown. */
export function FamilyChevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 opacity-70 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
    >
      <path d="M5 8l5 5 5-5" />
    </svg>
  )
}

/**
 * Dropdown panel with the variants of the clicked style family. Anchored under
 * the family grid (parent must be `relative`); the variants stay an accessible
 * radiogroup so keyboard/AT behaviour matches the previous inline row.
 */
export function StyleVariantsPopover({ label, children, testId = "badge-style-variants" }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div
      data-testid={testId}
      className="absolute left-0 right-0 top-full z-30 mt-1 rounded-xl border border-white/10 bg-zinc-900 p-1.5 shadow-xl animate-fade-in"
    >
      <span className="mb-1 block px-0.5 text-[10px] font-medium text-muted">{label}</span>
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={label}>
        {children}
      </div>
    </div>
  )
}
