"use client"

import { SEPARATE_BOTTOM_COLORS, type SeparateBottomColor } from "@/lib/badge-styles"

const LABEL: Readonly<Record<SeparateBottomColor, string>> = {
  auto: "ui.sepColorAuto",
  white: "ui.sepColorWhite",
  black: "ui.sepColorBlack",
}

const CHIP_ON = "bg-white/20 text-white shadow-sm"
const CHIP_OFF = "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"

/** Automatic / White / Black material for the bottom bar and pills (global setting). */
export function SeparateColorChips({
  value,
  onChange,
  t,
}: {
  value: SeparateBottomColor
  onChange: (v: SeparateBottomColor) => void
  t: (k: string) => string
}) {
  return (
    <div className="space-y-1" data-testid="sep-color-chips">
      <span className="text-[10px] text-muted font-medium block">{t("ui.sepColor")}</span>
      <div className="flex gap-1" role="radiogroup" aria-label={t("ui.sepColor")}>
        {SEPARATE_BOTTOM_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={value === c}
            onClick={() => onChange(c)}
            className={`flex-1 py-1 px-1 rounded-lg text-[11px] font-semibold transition duration-150 cursor-pointer ${value === c ? CHIP_ON : CHIP_OFF}`}
          >
            {t(LABEL[c])}
          </button>
        ))}
      </div>
    </div>
  )
}
