"use client"

import { EyeOff } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"

/**
 * Space-wide opt-in: hide movies not yet released digitally (still in theaters
 * or upcoming) from Pictorium catalogs. Default OFF. Controlled: the Settings
 * panel stages the value and persists it only on the footer Save.
 */
export function HideUnreleasedToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const { t } = useT()
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
      <div className="flex items-start gap-3 min-w-0">
        <EyeOff className="w-4 h-4 mt-0.5 shrink-0 text-accent-orange" aria-hidden="true" />
        <div className="min-w-0">
          <div className="text-sm font-medium">{t("ui.hideUnreleasedMovies")}</div>
          <p className="text-xs opacity-70 mt-0.5">{t("ui.hideUnreleasedMoviesHint")}</p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-label={t("ui.hideUnreleasedMovies")}
        onClick={() => onChange(!value)}
        className={`relative shrink-0 h-6 w-11 rounded-full transition-colors ${value ? "bg-accent-orange" : "bg-white/15"}`}
      >
        <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${value ? "translate-x-5" : ""}`} />
      </button>
    </div>
  )
}
