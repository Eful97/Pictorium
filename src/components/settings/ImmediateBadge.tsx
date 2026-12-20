"use client"

import { useT } from "@/lib/contexts/TranslationContext"

/** Marca i controlli che si applicano subito, senza passare dal Save del footer. */
export function ImmediateBadge() {
  const { t } = useT()
  return (
    <span className="ml-2 inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 align-middle">
      {t("ui.appliedImmediately")}
    </span>
  )
}
