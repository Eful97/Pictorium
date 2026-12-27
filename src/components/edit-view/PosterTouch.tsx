"use client"

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react"
import { Grid3x3, X } from "lucide-react"
import { PosterBadgeDragLayer, type PosterStage } from "@/components/settings/PosterBadgeDragLayer"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"
import { FAMILY_GEOMETRY_FIELDS, parseFallbackGeometry, type FallbackGeometryFamily } from "@/lib/fallback-geometry"
import type { BadgeDragGeometryAdapter } from "@/lib/badge-drag-adapter"
import { readDragGrid, writeDragGrid } from "@/lib/drag-grid-pref"
import { usePerTitleBadgeGeometry } from "@/lib/usePerTitleBadgeGeometry"

type Part = Parameters<PosterStage["onPick"]>[0]
type Layout = Parameters<NonNullable<PosterStage["onPainted"]>>[0]["layout"]

/**
 * The per-title writer, aware of the global fallback profile (`fbg`): a title
 * outside the rankings can be painted with it while its flat values are the
 * ranked ones, so those families read the profile and a write keeps all of it.
 */
function useTouchGeometry(identity: string, previewUrl: string, layout: Layout): BadgeDragGeometryAdapter {
  const base = usePerTitleBadgeGeometry(identity)
  if (layout !== "fallback") return base
  // Already without the families the title owns.
  const fbg = parseFallbackGeometry(new URLSearchParams(previewUrl.split("?")[1] ?? "").get("fbg"))
  const values: Record<string, number | null> = {}
  for (const [family, entry] of Object.entries(fbg)) {
    const field = FAMILY_GEOMETRY_FIELDS[family as FallbackGeometryFamily]
    // A missing scale means automatic for the title, the ranked one elsewhere.
    if (entry.scale !== null || family === "logo") values[field.scale] = entry.scale
    values[field.x] = entry.offsetX
    values[field.y] = entry.offsetY
  }
  return {
    ...base,
    ...values,
    applyFamilyMoves: (moves) => {
      base.applyFamilyMoves(moves)
      for (const { family } of moves) {
        if (family === "rank" || family === "extra") continue
        const scale = fbg[family]?.scale
        if (scale != null) base.setFamilyScale(family, scale)
      }
    },
    setFamilyScale: (family, scale) => {
      base.setFamilyScale(family, scale)
      if (family === "rank" || family === "extra") return
      const entry = fbg[family]
      if (entry) base.applyFamilyMoves([{ family, offsetX: entry.offsetX, offsetY: entry.offsetY, scale: null }])
    },
  }
}

/** Arranging the poster: what the bar over it has chosen. */
export interface Arranging {
  level: "group" | "item"
  grid: boolean
  /** The layout holds every part still. */
  locked: boolean
  /** Where the layer puts its frames button. */
  slot: HTMLElement | null
}
export const startArranging = (): Arranging => ({ level: "group", grid: readDragGrid(), locked: false, slot: null })

/** Groups or single badges, frames and grid, over the poster. */
export function ArrangeBar({ value, onChange, onClose }: {
  value: Arranging
  onChange: Dispatch<SetStateAction<Arranging | null>>
  onClose: () => void
}) {
  const { t } = useT()
  const set = useCallback((patch: Partial<Arranging>) => onChange((v) => v && { ...v, ...patch }), [onChange])
  const setSlot = useCallback((slot: HTMLElement | null) => { if (slot) set({ slot }) }, [set])
  return (
    <div className="ed-tools" role="toolbar" aria-label={t("ui.badgeEditOpen")} data-testid="editor-arrange-bar">
      {value.locked ? <p>{t("ui.layoutLocked")}</p> : (
        <div role="group" aria-label={t("ui.badgeTargetLevel")}>
          {(["group", "item"] as const).map((level) => (
            <button
              key={level}
              type="button"
              data-testid={`editor-arrange-${level}`}
              aria-pressed={value.level === level}
              title={t(level === "group" ? "ui.badgeTargetGroupsHint" : "ui.badgeTargetItemsHint")}
              onClick={() => set({ level })}
            >
              {t(level === "group" ? "ui.badgeTargetGroups" : "ui.badgeTargetItems")}
            </button>
          ))}
        </div>
      )}
      <div ref={setSlot} className="empty:hidden" />
      {!value.locked && (
        <button type="button" data-testid="editor-arrange-grid" aria-pressed={value.grid} onClick={() => { writeDragGrid(!value.grid); set({ grid: !value.grid }) }}>
          <Grid3x3 aria-hidden="true" />{t("ui.dragGrid")}
        </button>
      )}
      <button type="button" data-testid="editor-arrange-close" aria-label={t("ui.close")} title={t("ui.close")} onClick={onClose}><X aria-hidden="true" /></button>
    </div>
  )
}

/** The poster of the title editor: touching a part opens its page, dragging it moves it. */
export function PosterTouch({ family, onPick, arranging, onLocked }: {
  /** Part of the open page. */
  family: PosterStage["family"]
  onPick: (part: Part, byKeyboard: boolean) => void
  /** While arranging, a touch selects a part instead of opening its page. */
  arranging: Arranging | null
  onLocked: (locked: boolean) => void
}) {
  const { t } = useT()
  const ed = usePosterEditor()
  const selected = usePSelector((v) => v.selected)
  const previewUrl = usePSelector((v) => v.previewUrl)
  const [hover, setHover] = useState(false)
  const [focused, setFocused] = useState(false)
  // Every geometry request is an extra render: ask only while somebody is on the
  // poster, and keep the answer for as long as the poster stays the same.
  const wanted = hover || focused || family !== null || arranging !== null
  const [latched, setLatched] = useState<string | null>(null)
  if (wanted && latched !== previewUrl) setLatched(previewUrl)
  const enabled = wanted || latched === previewUrl

  const [layout, setLayout] = useState<Layout>(null)
  const adapter = useTouchGeometry(`${selected?.media_type}:${selected?.id}`, previewUrl, layout)

  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const pressRef = useRef(false)
  const keyboardRef = useRef(false)
  /** A tap that came before the parts were known. */
  const tapRef = useRef<{ x: number; y: number } | null>(null)
  const readyRef = useRef(false)

  const replay = useCallback(() => {
    const tap = tapRef.current
    if (!tap) return
    tapRef.current = null
    const hit = document.elementFromPoint?.(tap.x, tap.y) as HTMLElement | null | undefined
    if (hit && hit !== buttonRef.current && rootRef.current?.contains(hit)) hit.click()
  }, [])
  const onReady = useCallback(() => { readyRef.current = true; replay() }, [replay])
  // Boxes already known (the poster changed since): they are there as soon as the layer is back.
  useEffect(() => { if (enabled && readyRef.current) replay() }, [enabled, replay])
  useEffect(() => { tapRef.current = null }, [previewUrl])
  const onPainted = useCallback((painted: { layout: Layout }) => setLayout(painted.layout), [])
  const pick = useCallback((part: Part) => {
    tapRef.current = null
    onPick(part, keyboardRef.current)
  }, [onPick])

  if (arranging) {
    return (
      <div className="absolute inset-px" data-testid="editor-touch">
        <PosterBadgeDragLayer
          key="arrange"
          previewUrl={previewUrl}
          shape={ed.posterShape}
          enabled
          gridOn={arranging.grid && !arranging.locked}
          targetLevel={arranging.level}
          modeSlot={arranging.slot}
          onLocked={onLocked}
          onPainted={onPainted}
          adapter={adapter}
          data-testid="editor-parts"
        />
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      className="absolute inset-px"
      data-testid="editor-touch"
      onPointerEnter={(e) => { if (e.pointerType !== "touch") setHover(true) }}
      onPointerLeave={() => setHover(false)}
      onPointerDownCapture={() => { pressRef.current = true; keyboardRef.current = false }}
      onPointerCancel={() => { pressRef.current = false }}
      onKeyDownCapture={() => { pressRef.current = false; keyboardRef.current = true }}
      onClickCapture={() => { pressRef.current = false }}
      // Focus given by a press is not somebody walking the poster with the keyboard.
      onFocus={() => { if (!pressRef.current) setFocused(true) }}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return
        pressRef.current = false
        setFocused(false)
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={t("ui.settingsTouchPoster")}
        title={t("ui.settingsTouchPoster")}
        className="absolute inset-0 rounded-[1.2rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-orange"
        onClick={(e) => {
          setLatched(previewUrl)
          if (e.detail !== 0) tapRef.current = { x: e.clientX, y: e.clientY }
        }}
      />
      <PosterBadgeDragLayer
        previewUrl={previewUrl}
        shape={ed.posterShape}
        enabled={enabled}
        modeSlot={null}
        stage={{ family, onPick: pick, onPainted, onReady, framesFixed: true }}
        adapter={adapter}
        data-testid="editor-parts"
      />
    </div>
  )
}
