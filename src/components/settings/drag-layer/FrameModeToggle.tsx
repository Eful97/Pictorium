"use client"

import { Frame } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { tbToggle } from "@/components/settings/toolbar-styles"

/** Semplice (handle sposta/scala) ↔ avanzata (cornici adatta-al-box). */
export function FrameModeToggle({ advanced, onToggle }: { advanced: boolean; onToggle: () => void }) {
  const { t } = useT()
  return (
    <button
      type="button"
      data-testid="frame-mode-toggle"
      aria-pressed={advanced}
      onClick={onToggle}
      className={tbToggle(advanced, "md")}
    >
      <Frame className="w-3.5 h-3.5" aria-hidden="true" />
      <span>{t("ui.frameModeAdvanced")}</span>
    </button>
  )
}
