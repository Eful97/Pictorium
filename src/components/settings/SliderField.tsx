"use client"

import { useState } from "react"
import { RotateCcw } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { IconButton } from "@/components/settings/SettingsRows"

/**
 * One number with its slider. The value can also be typed by hand; double click
 * on the slider, or the button, puts it back to its default.
 */
export function SliderField({ label, ariaLabel = label, value, min, max, boundsMin, boundsMax, unit, disabled, onChange, onReset }: {
  label: string
  /** Full name, where several sliders share the same label. */
  ariaLabel?: string
  value: number
  /** Travel of the slider. */
  min: number
  max: number
  /** Limits of the typed value: wider than the slider. */
  boundsMin: number
  boundsMax: number
  unit: string
  disabled?: boolean
  onChange: (v: number) => void
  onReset: () => void
}) {
  const { t } = useT()
  const [draft, setDraft] = useState<string | null>(null)
  const clamp = (n: number) => Math.min(boundsMax, Math.max(boundsMin, Math.round(n)))
  const commit = () => {
    if (draft === null) return
    const n = Number(draft.trim().replace(",", "."))
    setDraft(null)
    if (draft.trim() === "" || !Number.isFinite(n)) return
    if (clamp(n) !== value) onChange(clamp(n))
  }
  return (
    <div className={`slider-field flex min-h-12 items-center gap-3 ${disabled ? "opacity-40" : ""}`}>
      <span className="w-20 shrink-0 break-words text-[13px] font-medium leading-tight text-foreground sm:w-24">{label}</span>
      <input
        type="range"
        aria-label={ariaLabel}
        aria-valuetext={`${value}${unit}`}
        dir="ltr"
        disabled={disabled}
        min={min}
        max={max}
        value={Math.min(max, Math.max(min, value))}
        onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={onReset}
        className="min-w-0 flex-1 cursor-pointer touch-manipulation accent-accent-orange-strong disabled:cursor-not-allowed"
      />
      <label dir="ltr" className="flex min-h-10 shrink-0 cursor-text items-center gap-1 rounded-xl bg-surface2 px-2.5 text-[13px] text-muted focus-within:outline-2 focus-within:outline-accent-orange">
        <input
          inputMode="numeric"
          aria-label={ariaLabel}
          disabled={disabled}
          value={draft ?? String(value)}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit()
            else if (e.key === "Escape" && draft !== null) {
              // Drops the typed text only: the panel stays open.
              e.stopPropagation()
              setDraft(null)
            }
            else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault()
              setDraft(null)
              onChange(clamp(value + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)))
            }
          }}
          className="settings-bare-field w-10 bg-transparent text-end font-semibold tabular-nums text-foreground outline-none"
        />
        <span aria-hidden="true" className="w-4">{unit}</span>
      </label>
      <IconButton label={`${t("ui.reset")}: ${ariaLabel}`} disabled={disabled} onClick={onReset}><RotateCcw /></IconButton>
    </div>
  )
}
