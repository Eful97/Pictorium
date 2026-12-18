"use client"

import { useT } from "@/lib/contexts/TranslationContext"

/** Marca i controlli staged che salvano solo con il Save del footer. */
export function RequiresSaveBadge() {
  const { t } = useT()
  return (
    <span className="ml-2 inline-flex items-center rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold text-zinc-300 align-middle">
      {t("ui.requiresSaveChanges")}
    </span>
  )
}
