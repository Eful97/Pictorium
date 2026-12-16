"use client"

import { Frame } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"

/** Semplice (handle sposta/scala) ↔ avanzata (cornici adatta-al-box). */
export function FrameModeToggle({ advanced, onToggle }: { advanced: boolean; onToggle: () => void }) {
  const { t } = useT()
  return (
    <button
      type="button"
      data-testid="frame-mode-toggle"
      aria-pressed={advanced}
      onClick={onToggle}
      className={`flex items-center gap-1 min-h-[36px] px-3 rounded-lg border text-xs font-semibold transition cursor-pointer active:scale-95 ${
        advanced
          ? "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/50"
          : "bg-white/10 text-zinc-100 border-white/20 hover:bg-white/20"
      }`}
    >
      <Frame className="w-3.5 h-3.5" aria-hidden="true" />
      <span>{t("ui.frameModeAdvanced")}</span>
    </button>
  )
}
