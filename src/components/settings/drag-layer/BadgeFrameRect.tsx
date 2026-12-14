import type { Dispatch, SetStateAction } from "react"
import { RESIZE_CORNERS } from "@/components/settings/drag-layer/constants"
import type { FrameFamily, FrameGesture } from "@/components/settings/drag-layer/frame"
import { serializeBadgeFrame, type BadgeFrame, type FrameCorner } from "@/lib/badge-frame"

/** Props of one framed rect (cornice): the frame state of its family, plus the parent handlers. */
export interface BadgeFrameRectProps {
  readonly family: FrameFamily
  readonly live: BadgeFrame
  readonly gesturing: FrameGesture | null
  readonly label: string
  readonly explicit: BadgeFrame | null
  readonly notchTone: boolean
  readonly frameSel: FrameFamily | null
  readonly frameHover: FrameFamily | null
  readonly setFrameHover: Dispatch<SetStateAction<FrameFamily | null>>
  readonly t: (key: string, params?: Record<string, string | number>) => string
  readonly onFramePointerDown: (family: FrameFamily, mode: "move" | "resize", corner: FrameCorner | null) => (e: React.PointerEvent<HTMLDivElement>) => void
  readonly onFramePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void
  readonly onFramePointerUp: (e: React.PointerEvent<HTMLDivElement>) => void
  readonly onFrameCancel: (e: React.PointerEvent<HTMLDivElement>) => void
  readonly onFrameKeyDown: (family: FrameFamily) => (e: React.KeyboardEvent<HTMLDivElement>) => void
  readonly writeFrame: (family: FrameFamily, frame: BadgeFrame) => void
  readonly clearFrame: (family: FrameFamily) => void
}

export function BadgeFrameRect({
  family,
  live,
  gesturing,
  label,
  explicit,
  notchTone,
  frameSel,
  frameHover,
  setFrameHover,
  t,
  onFramePointerDown,
  onFramePointerMove,
  onFramePointerUp,
  onFrameCancel,
  onFrameKeyDown,
  writeFrame,
  clearFrame,
}: BadgeFrameRectProps) {
  const frameTone = (state: "rest" | "hover" | "selected", isExplicit: boolean): string => {
    if (state === "rest") return notchTone ? "border-white/40 bg-transparent" : "border-white/30 bg-transparent"
    if (notchTone) {
      if (isExplicit) return state === "selected" ? "border-accent-orange bg-accent-orange/15" : "border-accent-orange/80 bg-accent-orange/10"
      return state === "selected" ? "border-sky-300 bg-sky-300/15" : "border-sky-300/80 bg-sky-300/10"
    }
    return state === "selected" ? "border-fuchsia-400 bg-fuchsia-400/15" : "border-fuchsia-400/80 bg-fuchsia-400/10"
  }
  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={label}
      title={`${label} — ${t("ui.badgeFrameHint")}`}
      data-explicit={explicit ? "1" : "0"}
      data-testid={`badge-frame-${family}`}
      data-frame={serializeBadgeFrame(live)}
      data-gesture={gesturing?.mode}
      data-state={frameSel === family ? "selected" : frameHover === family ? "hover" : "rest"}
      data-frame-family={family}
      onPointerEnter={() => setFrameHover(family)}
      onPointerLeave={() => setFrameHover((prev) => (prev === family ? null : prev))}
      onPointerDown={onFramePointerDown(family, "move", null)}
      onPointerMove={onFramePointerMove}
      onPointerUp={onFramePointerUp}
      onPointerCancel={onFrameCancel}
      onKeyDown={onFrameKeyDown(family)}
      onDoubleClick={(e) => {
        // Doppio click = reset alla cornice automatica (come il reset degli item).
        e.preventDefault()
        e.stopPropagation()
        clearFrame(family)
      }}
      className={`absolute pointer-events-auto touch-none select-none rounded-sm border border-dashed focus-visible:outline-none focus-visible:ring-2 ${frameTone(frameSel === family ? "selected" : frameHover === family ? "hover" : "rest", explicit !== null)} ${gesturing ? "cursor-grabbing" : "cursor-pointer"}`}
      style={{
        left: `${live.x / 10}%`,
        top: `${live.y / 10}%`,
        width: `${live.w / 10}%`,
        height: `${live.h / 10}%`,
      }}
    >
      {explicit && frameSel === family && (
        <button
          type="button"
          data-testid={`badge-frame-${family}-reset`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            clearFrame(family)
          }}
          className="absolute right-0 -top-5 rounded bg-black/70 px-1.5 text-[10px] text-fuchsia-100 hover:bg-black/90"
        >
          {t("ui.badgeFrameReset")}
        </button>
      )}
      {family === "logo" && explicit && frameSel === family && (() => {
        // Allineamento verticale del logo nella cornice: 0 basso (a assente), 1 centro, 2 alto.
        const step = live.a === 0 ? 2 : live.a === 1 ? 1 : 0
        const setStep = (s: number) => {
          const box = { x: live.x, y: live.y, w: live.w, h: live.h }
          writeFrame("logo", s === 2 ? { ...box, a: 0 } : s === 1 ? { ...box, a: 1 } : box)
        }
        const btn = "h-5 w-5 rounded bg-black/70 text-[10px] leading-none text-fuchsia-100 hover:bg-black/90 disabled:opacity-40"
        return (
          <div
            data-testid="logo-frame-align-group"
            // Di fianco alla cornice: a destra, a sinistra se non c'è spazio.
            className={`absolute top-1/2 flex -translate-y-1/2 flex-col gap-1 ${live.x + live.w > 900 ? "right-full mr-1" : "left-full ml-1"}`}
          >
            {([["up", "▲", step + 1, step >= 2, "ui.logoFrameAlignUp"], ["down", "▼", step - 1, step <= 0, "ui.logoFrameAlignDown"]] as const).map(([dir, glyph, next, off, key]) => (
              <button
                key={dir}
                type="button"
                data-testid={`logo-frame-align-${dir}`}
                aria-label={t(key)}
                title={t(key)}
                disabled={off}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  setStep(next)
                }}
                className={btn}
              >
                {glyph}
              </button>
            ))}
          </div>
        )
      })()}
      {frameSel === family && RESIZE_CORNERS.map((corner) => (
        <div
          key={corner}
          aria-hidden="true"
          data-testid={`badge-frame-${family}-resize-${corner}`}
          onPointerDown={onFramePointerDown(family, "resize", corner)}
          onPointerMove={onFramePointerMove}
          onPointerUp={onFramePointerUp}
          onPointerCancel={onFrameCancel}
          className="absolute h-3 w-3 touch-none rounded-sm border border-fuchsia-100 bg-fuchsia-500"
          style={{
            left: corner.endsWith("w") ? 0 : "100%",
            top: corner.startsWith("n") ? 0 : "100%",
            transform: "translate(-50%, -50%)",
            cursor: corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize",
          }}
        />
      ))}
    </div>
  )
}
