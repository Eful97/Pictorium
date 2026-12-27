"use client"

import { useState, useEffect } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { http } from "@/lib/http"
import { CUSTOM_PLOT_MAX } from "@/lib/custom-plot"
import { PRIMARY_BUTTON, SOFT_BUTTON } from "@/components/settings/SettingsRows"

/**
 * Pagina "Trama": trama scritta a mano per il titolo (film e serie). Salvata nel
 * `Mapping` (`customPlot`) e servita da `/meta` al posto di ogni fonte.
 * Scrittura via PATCH (non tocca poster né `updatedAt`); senza record si crea
 * un record "solo impostazioni" (`posterPath: ""`), come per l'ordinamento.
 */
export function PlotControls() {
  const { t } = useT()
  const selected = usePSelector((v) => v.selected)
  const allMappings = usePSelector((v) => v.allMappings)
  const loadMappings = usePSelector((v) => v.loadMappings)

  const key = selected ? `${selected.media_type}:${selected.id}` : null
  const existing = key ? allMappings.find((m) => `${m.mediaType}:${m.tmdbId}` === key) : undefined
  const stored = existing?.customPlot ?? ""
  const [text, setText] = useState(stored)
  const [busy, setBusy] = useState(false)

  // Cambio titolo o valore salvato (altra scheda, ripristino): riallinea il campo.
  useEffect(() => {
    setText(stored)
  }, [key, stored])

  if (!selected || !key) return null

  const dirty = text.trim() !== stored
  const write = async (value: string | null) => {
    setBusy(true)
    try {
      if (existing) {
        await http(`/api/mappings/${key}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ customPlot: value }),
        })
      } else if (value) {
        await http("/api/mappings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tmdbId: selected.id,
            mediaType: selected.media_type,
            title: selected.name || selected.title || String(selected.id),
            posterPath: "",
            customPlot: value,
          }),
        })
      }
      await loadMappings()
      const { toast } = await import("sonner")
      toast.success(t("ui.customPlotSaved"))
    } catch {
      const { toast } = await import("sonner")
      toast.error(t("ui.saveError"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p className="ed-note">{t("ui.customPlotHint")}</p>
      <textarea
        value={text}
        dir={text ? "auto" : undefined}
        onChange={(e) => setText(e.target.value)}
        maxLength={CUSTOM_PLOT_MAX}
        rows={10}
        placeholder={t("ui.customPlotPlaceholder")}
        aria-label={t("ui.plotTab")}
        className="ed-text"
      />
      <p className="ed-count"><bdi dir="ltr">{text.length}/{CUSTOM_PLOT_MAX}</bdi></p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy || !dirty} onClick={() => void write(text.trim() || null)} className={PRIMARY_BUTTON}>{t("ui.save")}</button>
        <button type="button" disabled={busy || !stored} onClick={() => void write(null)} className={SOFT_BUTTON}>{t("ui.customPlotReset")}</button>
      </div>
    </>
  )
}
