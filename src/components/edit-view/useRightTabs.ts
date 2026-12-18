"use client"

import { useState, useEffect, useMemo } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"

export type RightTab = "logo" | "badge" | "transform" | "position" | "stagioni"

export function useRightTabs() {
  const selected = usePSelector((v) => v.selected)
  // Origine della navigazione: la zona "Miniature" apre l'editor sullo studio
  // delle miniature, non sul pannello di personalizzazione del poster.
  const sourceView = usePSelector((v) => v.sourceView)
  const { t } = useT()
  const [activeRightTab, setActiveRightTab] = useState<RightTab>(
    sourceView === "thumbnails" || sourceView === "orderings" ? "stagioni" : "logo",
  )
  // One-shot intent: entering from the Miniature zone must open the episode
  // thumbnail studio directly. The flag is consumed by EpisodePreview once the
  // studio has opened, so later tab switches never re-open it.
  const [autoOpenThumbnailStudio, setAutoOpenThumbnailStudio] = useState(sourceView === "thumbnails")

  // Memoizzato: l'array entra nel deps array dell'effect sotto e non deve
  // cambiare identità a ogni render (react-hooks/exhaustive-deps).
  const rightTabs = useMemo(() => [
    { key: "logo", label: t("ui.logoSection") },
    { key: "badge", label: t("ui.badgeSection") },
    // Sempre visibile: ospita anche badge superiore e sfocatura, che valgono
    // pure senza logo film (la sezione logo resta condizionata dentro).
    { key: "transform", label: t("ui.transform") },
    { key: "position", label: t("ui.position") },
    ...(selected?.media_type === "tv" ? [{ key: "stagioni", label: t("ui.seasons") || "Stagioni" }] : []),
  ], [t, selected?.media_type])

  // Miniature zone and selected may hydrate on consecutive renders: land on the
  // seasons tab (the studio host) as soon as the TV title is open, without
  // overriding a later manual tab choice.
  useEffect(() => {
    if ((sourceView !== "thumbnails" && sourceView !== "orderings") || selected?.media_type !== "tv") return
    setActiveRightTab("stagioni")
  }, [sourceView, selected?.id, selected?.media_type])

  useEffect(() => {
    if (!rightTabs.some((tab) => tab.key === activeRightTab)) {
      setActiveRightTab("logo")
    }
    // `rightTabs` è derivato da selectedLogo/selected?.media_type: dipendere
    // dall'array (ricreato a ogni render) è equivalente e idempotente — il
    // body non fa setState quando la tab attiva è ancora valida.
  }, [rightTabs, activeRightTab])

  return { rightTabs, activeRightTab, setActiveRightTab, autoOpenThumbnailStudio, setAutoOpenThumbnailStudio }
}
