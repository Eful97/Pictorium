"use client"

import { Grid3x3 } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { dragGridLinePcts } from "@/lib/drag-snap"

/** Lines that read as the strong guides: poster centre and the thirds (they coincide with divisions). */
function isMajorLine(pct: number): boolean {
  return Math.abs(pct - 50) < 1e-6 || Math.abs(pct - 100 / 3) < 1e-6 || Math.abs(pct - 200 / 3) < 1e-6
}

/**
 * Alignment grid drawn over the poster: evenly spaced divisions whose count is
 * chosen so centre and thirds land ON grid lines (uniform gaps everywhere).
 * Percent viewBox, so it scales with the preview. Neutral mid-grey with two
 * alpha levels reads on both light and dark themes. `shapeRendering=crispEdges`
 * snaps the axis-aligned lines to the pixel grid, so they stay straight and
 * readable instead of blurring across sub-pixel positions. Never reaches the
 * render.
 */
export function DragGridOverlay() {
  return (
    <svg
      data-testid="badge-drag-grid-overlay"
      aria-hidden="true"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className="absolute inset-0 w-full h-full pointer-events-none"
    >
      {dragGridLinePcts().map((pct) => {
        const major = isMajorLine(pct)
        const stroke = major ? "rgba(96,96,96,0.85)" : "rgba(120,120,120,0.45)"
        return (
          <g key={pct}>
            <line x1={pct} y1={0} x2={pct} y2={100} stroke={stroke} strokeWidth={major ? 1.5 : 1} vectorEffect="non-scaling-stroke" />
            <line x1={0} y1={pct} x2={100} y2={pct} stroke={stroke} strokeWidth={major ? 1.5 : 1} vectorEffect="non-scaling-stroke" />
          </g>
        )
      })}
    </svg>
  )
}

/** Grid toggle: a real button with aria-pressed, keyboard focusable. */
export function DragGridToggle({
  enabled,
  onToggle,
  compact = false,
}: {
  enabled: boolean
  onToggle: () => void
  compact?: boolean
}) {
  const { t } = useT()
  return (
    <button
      type="button"
      data-testid="drag-grid-toggle"
      aria-pressed={enabled}
      aria-label={t("ui.dragGrid")}
      onClick={onToggle}
      className={`flex items-center gap-1 ${compact ? "min-h-[36px]" : "min-h-[44px]"} px-3 rounded-lg border text-xs font-semibold transition cursor-pointer active:scale-95 ${
        enabled
          ? "bg-accent-orange/20 text-accent-orange border-accent-orange/50"
          : "bg-white/10 text-zinc-100 border-white/20 hover:bg-white/20"
      }`}
    >
      <Grid3x3 className="w-3.5 h-3.5" aria-hidden="true" />
      <span>{t("ui.dragGrid")}</span>
    </button>
  )
}
