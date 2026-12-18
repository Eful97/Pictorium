"use client"

import { useLayoutEffect, useRef, useState } from "react"

interface PillState {
  x: number
  y: number
  w: number
  h: number
  visible: boolean
  animate: boolean
}

const HIDDEN: PillState = { x: 0, y: 0, w: 0, h: 0, visible: false, animate: false }

/**
 * Pillola "liquid glass" che scivola sulla voce attiva di una nav.
 * Il contenitore (position: relative) riceve `ref`; le voci portano
 * `data-nav-key` e stanno sopra la pillola (relative z-10). `pill` va reso
 * come primo figlio del contenitore.
 * Senza voce attiva la pillola sfuma sul posto; quando ricompare (e al mount)
 * appare già al suo posto, senza scivolare da lontano.
 */
export function useNavPill(active: string | null, className = "") {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<PillState>(HIDDEN)

  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    const measure = () => {
      const el = active ? root.querySelector<HTMLElement>(`[data-nav-key="${active}"]`) : null
      setState((prev) => {
        if (!el) return prev.visible ? { ...prev, visible: false, animate: false } : prev
        const next = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }
        if (prev.visible && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h) return prev
        return { ...next, visible: true, animate: prev.visible }
      })
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    root.querySelectorAll("[data-nav-key]").forEach((n) => ro.observe(n))
    return () => ro.disconnect()
  }, [active])

  const pill = (
    <span
      aria-hidden="true"
      data-testid="nav-pill"
      className={`nav-pill ${state.animate ? "nav-pill-animate" : ""} pointer-events-none absolute left-0 top-0 ${className}`}
      style={{
        width: state.w,
        height: state.h,
        transform: `translate(${state.x}px, ${state.y}px)`,
        opacity: state.visible ? 1 : 0,
      }}
    />
  )

  return { ref, pill }
}
