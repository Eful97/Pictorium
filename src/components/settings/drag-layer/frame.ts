import type { BadgeFrame, BadgeFrameFamily, FrameCorner } from "@/lib/badge-frame"
import type { BadgeDragBox, BadgeSnapGuide } from "@/lib/badge-drag-geometry"
/** Cornici: oggi solo la famiglia qualità (`qfr`). */
type FrameFamily = BadgeFrameFamily
/** Gesto di una cornice: sposta il corpo o ridimensiona da un angolo. */
interface FrameGesture {
  readonly family: FrameFamily
  readonly mode: "move" | "resize"
  readonly corner: FrameCorner | null
  readonly pointerId: number
  readonly startX: number
  readonly startY: number
  /** Cornice persistita all'inizio del gesto (permille). */
  readonly base: BadgeFrame
  /** Cornice proposta, disegnata live e scritta al rilascio. */
  readonly live: BadgeFrame
  /** Guide di snap mostrate durante il gesto (canvas px). */
  readonly guides: readonly BadgeSnapGuide[]
}

function sameBadgeFrame(a: BadgeFrame, b: BadgeFrame): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
}
/** Passo tastiera della cornice in permille (Shift = passo grande). */
const FRAME_NUDGE = 5
const FRAME_NUDGE_LARGE = 50
const FRAME_KEY_VECTORS: Readonly<Record<string, { readonly x: number; readonly y: number }>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

/** Cornice in canvas px (float, per il magnete). */
function frameBoxPx(f: BadgeFrame, canvasW: number, canvasH: number): BadgeDragBox {
  return { left: (f.x * canvasW) / 1000, top: (f.y * canvasH) / 1000, w: (f.w * canvasW) / 1000, h: (f.h * canvasH) / 1000 }
}

/** Bordi che si muovono nel resize d'angolo. */
function frameCornerEdges(corner: FrameCorner): { readonly x: "left" | "right"; readonly y: "top" | "bottom" } {
  return {
    x: corner === "nw" || corner === "sw" ? "left" : "right",
    y: corner === "nw" || corner === "ne" ? "top" : "bottom",
  }
}
export type { FrameFamily, FrameGesture }
export { FRAME_KEY_VECTORS, FRAME_NUDGE, FRAME_NUDGE_LARGE, frameBoxPx, frameCornerEdges, sameBadgeFrame }
