"use client"

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import type { FloatingPreviewCorner, FloatingPreviewSize } from "@/lib/floating-preview-pref"

const CORNER_CLASS: Record<FloatingPreviewCorner, string> = {
  tl: "left-2 top-2",
  tr: "right-2 top-2",
  bl: "bottom-2 left-2",
  br: "bottom-2 right-2",
}

// Pointer must travel this far before a press becomes a drag: plain taps
// (resize, search, zoom, minimize) never drag.
const DRAG_THRESHOLD_PX = 10

// Card widths per size. Large is also bound by the body height (minus the
// 44px toolbar and the margins), so short phones never push it off the body.
const WIDTH_CLASS: Record<"portrait" | "landscape", Record<FloatingPreviewSize, string>> = {
  portrait: {
    mini: "w-[44px]",
    small: "w-[104px]",
    large: "w-[clamp(104px,calc((var(--float-body-h,999px)-72px)*2/3),180px)]",
  },
  landscape: {
    mini: "w-[80px]",
    small: "w-[148px]",
    large: "w-[clamp(148px,calc((var(--float-body-h,999px)-72px)*16/9),260px)]",
  },
}

interface FloatingPreviewProps {
  corner: FloatingPreviewCorner
  onCornerChange: (c: FloatingPreviewCorner) => void
  size: FloatingPreviewSize
  /** 16/9 card instead of the portrait 2/3 one. */
  landscape: boolean
  /**
   * Floating overlay (mobile) vs static column (desktop). The SAME mounted
   * instance flips between the two on resize (prop change only: no unmount,
   * no refetch); `false` also covers the first paint before measurement.
   */
  dragEnabled: boolean
  children: ReactNode
}

/**
 * Corner-snapped floating overlay for the mobile settings preview.
 *
 * The overlay is absolutely positioned INSIDE the settings body container
 * (below header/nav/format, above the footer), so it never consumes
 * controls height and can never cover Save/Back. It rests snapped in one
 * of four safe corners — never at arbitrary free coordinates.
 *
 * Interaction: press-and-move beyond a small threshold drags (clamped to
 * the container, snapped to the nearest corner on release); a press without
 * movement is a plain tap and reaches the wrapped controls untouched (a
 * post-drag click is swallowed). Keyboard users move it with the arrow keys
 * while the card (`data-float-handle`) has focus.
 *
 * The space it covers is published on the container as `--float-pad-top` /
 * `--float-pad-bottom`: the controls scroller adds it as extra scroll room,
 * so the first and last controls can always be scrolled clear of the card.
 */
export function FloatingPreview({
  corner,
  onCornerChange,
  size,
  landscape,
  dragEnabled,
  children,
}: FloatingPreviewProps) {
  const { t } = useT()
  const wrapRef = useRef<HTMLDivElement>(null)
  const dragStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null)
  const draggingRef = useRef(false)
  const justDraggedRef = useRef(false)
  const suppressTimerRef = useRef<number | null>(null)
  const [dragDelta, setDragDelta] = useState<{ x: number; y: number } | null>(null)
  // Latest corner sink for gesture-end listeners registered on window.
  const cornerChangeRef = useRef(onCornerChange)
  cornerChangeRef.current = onCornerChange
  const cleanupWindowDragRef = useRef<(() => void) | null>(null)

  // Window listeners never outlive the overlay (unmount mid-gesture).
  useEffect(
    () => () => {
      cleanupWindowDragRef.current?.()
      cleanupWindowDragRef.current = null
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current)
        suppressTimerRef.current = null
      }
    },
    [],
  )

  // Publish the body height and the covered space (see the component doc).
  // Top room pushes the controls down, so the scroller is moved by the same
  // amount: resizing the card never makes the control in use jump.
  useEffect(() => {
    const wrap = wrapRef.current
    const container = wrap?.parentElement
    if (!dragEnabled || !wrap || !container) return
    const scroller = container.querySelector<HTMLElement>('[data-scroll="settings-controls"]')
    const isTop = corner[0] === "t"
    const sync = () => {
      container.style.setProperty("--float-body-h", `${container.clientHeight}px`)
      const pad = wrap.offsetHeight + 8
      const previousTop = parseFloat(container.style.getPropertyValue("--float-pad-top"))
      const top = isTop ? pad : 0
      container.style.setProperty("--float-pad-bottom", `${isTop ? 0 : pad}px`)
      container.style.setProperty("--float-pad-top", `${top}px`)
      if (scroller && Number.isFinite(previousTop) && previousTop !== top) scroller.scrollTop += top - previousTop
    }
    sync()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(sync)
    observer.observe(wrap)
    observer.observe(container)
    return () => observer.disconnect()
  }, [corner, dragEnabled])

  // Desktop column: no overlay, no extra scroll room.
  useEffect(() => {
    const container = wrapRef.current?.parentElement
    if (!dragEnabled || !container) return
    return () => {
      for (const name of ["--float-body-h", "--float-pad-top", "--float-pad-bottom"]) container.style.removeProperty(name)
    }
  }, [dragEnabled])

  // Clamp the transient drag offset so the card never leaves the body
  // container (even mid-gesture on 320px widths or large fonts).
  const clampDelta = (dx: number, dy: number) => {
    const wrap = wrapRef.current
    const container = wrap?.parentElement
    if (!wrap || !container) return { x: dx, y: dy }
    const w = wrap.getBoundingClientRect()
    const c = container.getBoundingClientRect()
    return {
      x: Math.min(Math.max(dx, c.left - w.left), c.right - w.right),
      y: Math.min(Math.max(dy, c.top - w.top), c.bottom - w.bottom),
    }
  }

  // Drag tracking lives on WINDOW, not on the overlay: once the pointer
  // leaves the small card it travels over sibling content (the controls),
  // which would never bubble moves back up to the overlay. A press without
  // movement stays a plain tap (no capture is taken, so the card and
  // toolbar buttons keep working untouched).
  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragEnabled) return
    if (e.pointerType === "mouse" && e.button !== 0) return
    // Portalled dialogs (zoom, title search) bubble here through React.
    if (!wrapRef.current?.contains(e.target as Node)) return
    const start = { x: e.clientX, y: e.clientY, pointerId: e.pointerId }
    dragStartRef.current = start
    draggingRef.current = false
    const onMove = (ev: PointerEvent) => {
      if (dragStartRef.current?.pointerId !== ev.pointerId) return
      const dx = ev.clientX - start.x
      const dy = ev.clientY - start.y
      if (!draggingRef.current) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return
        draggingRef.current = true
      }
      setDragDelta(clampDelta(dx, dy))
    }
    const detach = () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onCancel)
      if (cleanupWindowDragRef.current === detach) cleanupWindowDragRef.current = null
    }
    const onUp = (ev: PointerEvent) => {
      if (dragStartRef.current?.pointerId !== ev.pointerId) return
      detach()
      dragStartRef.current = null
      if (!draggingRef.current) return
      draggingRef.current = false
      setDragDelta(null)
      // Swallow ONLY the compat click that may follow this gesture (same
      // task sequence on touch): time-bounded, so later keyboard/pointer
      // activations are never eaten.
      justDraggedRef.current = true
      if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current)
      suppressTimerRef.current = window.setTimeout(() => {
        justDraggedRef.current = false
        suppressTimerRef.current = null
      }, 350)
      const container = wrapRef.current?.parentElement
      if (!container) return
      const c = container.getBoundingClientRect()
      const vertical = ev.clientY - c.top < c.height / 2 ? "t" : "b"
      const horizontal = ev.clientX - c.left < c.width / 2 ? "l" : "r"
      cornerChangeRef.current(`${vertical}${horizontal}` as FloatingPreviewCorner)
    }
    // Cancelled gestures (scroll takeover) re-dock without moving.
    const onCancel = (ev: PointerEvent) => {
      if (dragStartRef.current?.pointerId !== ev.pointerId) return
      detach()
      dragStartRef.current = null
      draggingRef.current = false
      setDragDelta(null)
    }
    cleanupWindowDragRef.current?.()
    cleanupWindowDragRef.current = detach
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onCancel)
  }

  // A drag must never activate what was pressed (resize, search,
  // zoom, minimize): swallow the compat click that immediately follows a drag
  // gesture (the flag self-clears after 350ms).
  const handleClickCapture = (e: ReactMouseEvent) => {
    if (justDraggedRef.current) {
      justDraggedRef.current = false
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current)
        suppressTimerRef.current = null
      }
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const handleKeyDown = (e: ReactKeyboardEvent) => {
    if (!dragEnabled || !(e.target as HTMLElement).hasAttribute("data-float-handle")) return
    const [vertical, horizontal] = corner
    const next = {
      ArrowUp: `t${horizontal}`,
      ArrowDown: `b${horizontal}`,
      ArrowLeft: `${vertical}l`,
      ArrowRight: `${vertical}r`,
    }[e.key]
    if (!next) return
    e.preventDefault()
    e.stopPropagation()
    if (next !== corner) onCornerChange(next as FloatingPreviewCorner)
  }

  // Static desktop column keeps the panel's existing testids/geometry
  // (preview-column width assertions); the floating overlay reuses them so
  // a resize flips presentation without remounting the preview owner.
  // Desktop-only (`md:`): the column scrolls internally when taller than the
  // dialog body (short heights/zoom) while the controls column keeps its own
  // independent scroll — the mobile overlay branch below is untouched.
  // `md:p-2` compacts the desktop column padding (vs `sm:p-4`) so the full
  // poster + search + caution fit ordinary desktop heights (720p) without
  // column scroll; short heights still scroll.
  const floating = dragEnabled
  return (
    <div
      ref={wrapRef}
      id="settings-mobile-preview"
      data-scroll="settings-preview"
      data-testid="settings-preview"
      data-floating={floating ? "true" : "false"}
      data-corner={corner}
      data-size={size}
      role="region"
      aria-label={t("ui.defaultsPreviewTitle")}
      onPointerDown={handlePointerDown}
      onClickCapture={handleClickCapture}
      onKeyDown={handleKeyDown}
      className={
        floating
          ? `absolute z-10 ${CORNER_CLASS[corner]} ${WIDTH_CLASS[landscape ? "landscape" : "portrait"][size]}`
          : "min-h-0 w-full p-2 pl-2 sm:p-4 sm:pl-0 md:col-start-2 md:row-start-1 md:min-h-0 md:overflow-y-auto md:p-2 md:pl-0"
      }
      style={floating && dragDelta ? { transform: `translate(${dragDelta.x}px, ${dragDelta.y}px)` } : undefined}
    >
      {children}
    </div>
  )
}
