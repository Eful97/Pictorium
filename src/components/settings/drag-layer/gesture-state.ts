import type { BadgeDragBox, BadgeScaleAnchor } from "@/lib/badge-drag-geometry"
import type { DragTarget } from "@/components/settings/drag-layer/targets"
interface DragState {
  /** Handle that received the press (double-click identity). */
  readonly target: DragTarget
  /** Normalised selection that this gesture moves (may be several targets). */
  readonly targets: readonly DragTarget[]
  readonly pointerId: number
  readonly startX: number
  readonly startY: number
  /** Displayed poster width at gesture start (screen px), for the snap radius. */
  readonly displayWidth: number
  /** Second press of a double-click: never commit the competing drag. */
  readonly maybeDouble: boolean
  /** Ctrl/Cmd was held: this press only toggles the selection. */
  readonly additive: boolean
  dx: number
  dy: number
  /** Alt held: snapping (magnet + grid) is off for this move. */
  alt: boolean
}

/** Marquee (rubber band) over the empty poster background, screen px. */
interface MarqueeState {
  readonly pointerId: number
  readonly additive: boolean
  /** Selection before the marquee started (additive marquee extends it). */
  readonly base: readonly DragTarget[]
  readonly x0: number
  readonly y0: number
  x1: number
  y1: number
}

interface ResizeState {
  readonly target: DragTarget
  readonly pointerId: number
  /** Pointer start vector from the box centre (canvas px): the ratio baseline. */
  readonly start: { readonly x: number; readonly y: number }
  /** Box centre at gesture start (screen px): the overlay scales about it. */
  readonly center: { readonly x: number; readonly y: number }
  /** Displayed box size at gesture start, to project screen px -> canvas px. */
  readonly screenW: number
  readonly screenH: number
  readonly canvasW: number
  readonly canvasH: number
  /** Box the renderer reported for the displayed poster (canvas px). */
  readonly box: BadgeDragBox
  /** Scale the renderer is using for that box (effective value / derived). */
  readonly startScale: number
  /** Point the renderer scales that element around (active layout/shape). */
  readonly anchor: BadgeScaleAnchor
  /** Title-logo UI cap of the active layout (badge families ignore it). */
  readonly titleMax: number | null
  /** Clamped proposal, drawn live and written on release. */
  scale: number
}

interface PendingState {
  /** `targetKey` of every target the committed gesture moved. */
  readonly keys: readonly string[]
  /** Committed delta in CANVAS px. */
  readonly dx: number
  readonly dy: number
  /** Committed resize ratio (1 for a pure move). */
  readonly ratio: number
  /** Displayed poster width when committed, to re-project into screen px. */
  readonly displayWidth: number
  readonly baseUrl: string
  readonly expiresAt: number
}
export type { DragState, MarqueeState, PendingState, ResizeState }
