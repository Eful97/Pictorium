"use client"

import { useT } from "@/lib/contexts/TranslationContext"

/**
 * Tri-state daily-rotation selector for episode thumbnails (per-title studio):
 * `null` = inherit the space default, `true`/`false` = explicit override.
 *
 * Controlled and presentation-only: the caller owns the draft (and persists it
 * with the same save as the still overrides), so the same widget can never
 * disagree with the editor state. The visible caption is the one of the
 * settings page (`ui.settingsPageRotation`).
 */
const CARD_CLASS = "flex flex-wrap items-center gap-x-3 gap-y-1.5"
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"

export interface ThumbnailRotationSelectorProps {
  /** Draft value: `null` = inherit, `true`/`false` = explicit override. */
  value: boolean | null
  onChange: (value: boolean | null) => void
}

export function ThumbnailRotationSelector({ value, onChange }: ThumbnailRotationSelectorProps) {
  const { t } = useT()
  const options = [
    { id: "inherit", value: null as boolean | null, labelKey: "ui.thumbnailRotationInherit" },
    { id: "on", value: true as boolean | null, labelKey: "ui.thumbnailRotationOn" },
    { id: "off", value: false as boolean | null, labelKey: "ui.thumbnailRotationOff" },
  ]
  return (
    <div role="group" aria-label={t("ui.thumbnailRotation")} className={CARD_CLASS}>
      <span className="text-[13px] text-zinc-300">{t("ui.settingsPageRotation")}</span>
      <span className="inline-flex gap-0.5 rounded-xl bg-[var(--border-subtle)] p-[3px]">
      {options.map((option) => {
        const selected = value === option.value
        return (
          <button
            key={option.id}
            type="button"
            data-testid={`episode-rotation-${option.id}`}
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={`min-h-[32px] px-3 rounded-lg text-[13px] font-semibold transition cursor-pointer active:scale-95 ${FOCUS_RING} ${
              selected
                ? "bg-[var(--panel-strong)] text-zinc-50 shadow-md"
                : "text-zinc-300 hover:text-zinc-100"
            }`}
          >
            {t(option.labelKey)}
          </button>
        )
      })}
      </span>
    </div>
  )
}
