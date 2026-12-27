"use client"

import { useState, useEffect } from "react"
import { FileText, Save, RotateCcw } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { http } from "@/lib/http"
import { CUSTOM_PLOT_MAX } from "@/lib/custom-plot"
import { PRIMARY_BUTTON, SOFT_BUTTON } from "@/components/settings/SettingsRows"

/**
 * Tab "Trama": trama scritta a mano per il titolo (film e serie). Salvata nel
 * `Mapping` (`customPlot`) e servita da `/meta` al posto di ogni fonte.
 * Scrittura via PATCH (non tocca poster né `updatedAt`); senza record si crea
 * un record "solo impostazioni" (`posterPath: ""`), come per l'ordinamento.
 */
export function PlotControls({ page }: {
  /** New title editor: same field and requests, the look of its pages. */
  page?: boolean
} = {}) {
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

  if (page) return (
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

  return (
    <div className="space-y-3.5 text-xs">
      <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-2.5 shadow-sm">
        <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-accent-orange" />
          <span>{t("ui.plotTab")}</span>
        </span>
        <p className="text-[11px] text-zinc-400">{t("ui.customPlotHint")}</p>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={CUSTOM_PLOT_MAX}
          rows={7}
          placeholder={t("ui.customPlotPlaceholder")}
          aria-label={t("ui.plotTab")}
          className="w-full rounded-lg bg-black/20 border border-white/10 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/30 resize-y"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono text-zinc-500">{text.length}/{CUSTOM_PLOT_MAX}</span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || !stored}
              onClick={() => void write(null)}
              className="px-3 py-1.5 min-h-[36px] rounded-lg bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t("ui.customPlotReset")}</span>
            </button>
            <button
              type="button"
              disabled={busy || !dirty}
              onClick={() => void write(text.trim() || null)}
              className="px-3 py-1.5 min-h-[36px] rounded-lg bg-white/20 text-white font-semibold hover:bg-white/30 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{t("ui.save")}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
