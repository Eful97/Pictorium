"use client"

import type { NetworkLogoStyle } from "@/lib/types"

/** Scelta "Logo" / "Icona" per la resa del logo network (`netStyle`). */
export function NetworkLogoStyleSelector({ value, onChange, t }: {
  value: NetworkLogoStyle
  onChange: (v: NetworkLogoStyle) => void
  t: (k: string) => string
}) {
  return (
    <div role="group" aria-label={t("ui.networkLogo")} data-testid="network-logo-style" className="grid grid-cols-2 gap-1.5 w-full">
      {([
        { id: "logo", label: t("ui.awardModeLogo") },
        { id: "icon", label: t("ui.networkStyleIcon") },
      ] as const).map((opt) => (
        <button
          key={opt.id}
          type="button"
          aria-pressed={value === opt.id}
          onClick={() => onChange(opt.id)}
          className={`flex flex-col items-center justify-center gap-1 w-full py-1.5 px-1 rounded-lg border text-[11px] font-medium transition duration-150 ${
            value === opt.id
              ? "bg-accent-orange/15 text-accent-orange border-accent-orange/25"
              : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200 border-transparent"
          }`}
        >
          <span aria-hidden="true" className={`inline-flex items-center justify-center h-6 text-white font-black leading-none ${opt.id === "icon" ? "w-6 rounded-md bg-blue-700 border border-white/20 text-[9px]" : "text-sm"}`}>
            TV
          </span>
          {opt.label}
        </button>
      ))}
    </div>
  )
}
