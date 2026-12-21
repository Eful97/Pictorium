"use client"

import { useState, useEffect, useMemo, useRef } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { clearPlotTab, peekPlotTab } from "@/lib/plot-intent"

export type RightTab = "logo" | "badge" | "transform" | "position" | "trama" | "stagioni"

export function useRightTabs() {
  const selected = usePSelector((v) => v.selected)
  const allMappings = usePSelector((v) => v.allMappings)
  // Origine della navigazione: la zona "Miniature" apre l'editor sullo studio
  // delle miniature, non sul pannello di personalizzazione del poster.
  const sourceView = usePSelector((v) => v.sourceView)
  const { t } = useT()
  // La lista "Trame" (zona Ordinamenti) apre direttamente il tab Trama: vince
  // sull'atterraggio su "stagioni" della zona di provenienza.
  const plotIntent = useRef(peekPlotTab())
  const [activeRightTab, setActiveRightTab] = useState<RightTab>(
    plotIntent.current
      ? "trama"
      : sourceView === "thumbnails" || sourceView === "orderings" ? "stagioni" : "logo",
  )
  useEffect(() => {
    clearPlotTab()
  }, [])
  // One-shot intent: entering from the Miniature zone must open the episode
  // thumbnail studio directly. The flag is consumed by EpisodePreview once the
  // studio has opened, so later tab switches never re-open it.
  const [autoOpenThumbnailStudio, setAutoOpenThumbnailStudio] = useState(sourceView === "thumbnails")

  // Puntino sul tab quando il titolo ha una trama scritta a mano.
  const selectedKey = selected ? `${selected.media_type}:${selected.id}` : null
  const hasCustomPlot = selectedKey
    ? allMappings.some((m) => `${m.mediaType}:${m.tmdbId}` === selectedKey && !!m.customPlot)
    : false

  // Memoizzato: l'array entra nel deps array dell'effect sotto e non deve
  // cambiare identità a ogni render (react-hooks/exhaustive-deps).
  const rightTabs = useMemo(() => [
    { key: "logo", label: t("ui.logoSection") },
    { key: "badge", label: t("ui.badgeSection") },
    // Sempre visibile: ospita anche badge superiore e sfocatura, che valgono
    // pure senza logo film (la sezione logo resta condizionata dentro).
    { key: "transform", label: t("ui.transform") },
    { key: "position", label: t("ui.position") },
    // Film e serie: la trama del titolo non dipende dagli episodi.
    { key: "trama", label: hasCustomPlot ? `${t("ui.plotTab")} •` : t("ui.plotTab") },
    ...(selected?.media_type === "tv" ? [{ key: "stagioni", label: t("ui.seasons") || "Stagioni" }] : []),
  ], [t, selected?.media_type, hasCustomPlot])

  // Miniature zone and selected may hydrate on consecutive renders: land on the
  // seasons tab (the studio host) as soon as the TV title is open, without
  // overriding a later manual tab choice.
  useEffect(() => {
    if (plotIntent.current) return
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
