"use client"

import { useState, useRef, useEffect } from "react"
import { createPortal } from "react-dom"
import { AlertTriangle, X } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { copyText } from "@/lib/clipboard"
import type { SaveState } from "./usePosterSaveActions"

/** Stato "Copiato": vive nel chiamante, così sopravvive a chiusura e riapertura del modale. */
export function useCopiedFlag() {
  const [copied, setCopied] = useState(false)
  // Fix L30: timer del "copied" ripulito su unmount (setState post-unmount).
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])
  const copy = async (text: string) => {
    // copyText non lancia mai: false se la clipboard non è disponibile.
    if (!(await copyText(text))) return
    setCopied(true)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setCopied(false), 2000)
  }
  return { copied, copy }
}

export function StremioTestModal({ stremioPreviewUrl, closeStremioModal, dirty, saveState, handleSave, handleSaveCoverOnly, copied, copy }: {
  stremioPreviewUrl: string
  closeStremioModal: () => void
  dirty: boolean
  saveState: SaveState
  handleSave: () => Promise<boolean>
  handleSaveCoverOnly: () => Promise<void>
  copied: boolean
  copy: (text: string) => Promise<void>
}) {
  const { t } = useT()
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm overflow-y-auto animate-fade-scale-in" onClick={closeStremioModal} role="dialog" aria-modal="true" aria-label="Stremio">
      <div className="max-w-md mx-auto px-4 py-8 min-h-full flex flex-col justify-center" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold text-zinc-50">Stremio</h3>
          <button type="button" onClick={closeStremioModal} aria-label={t("ui.close")} className="w-9 h-9 flex items-center justify-center rounded-xl bg-surface2 hover:bg-zinc-700 text-muted hover:text-zinc-200 transition"><X className="w-5 h-5" /></button>
        </div>
        <div className="rounded-2xl overflow-hidden border border-white/10 bg-surface shadow-2xl">
          {/* eslint-disable-next-line @next/next/no-img-element -- poster reale renderizzato dal server */}
          <img src={stremioPreviewUrl} alt="Stremio" className="w-full" />
        </div>
        {/* The modal shows saved state; warn for badge edits as well as artwork. */}
        {dirty && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="flex-1">{t("ui.unsavedChanges")}</span>
            <button type="button" aria-label={t("ui.savePoster")} onClick={() => { void handleSave() }} disabled={saveState === "saving"} className="shrink-0 rounded-lg border border-amber-400/40 px-3 py-1.5 font-semibold hover:bg-amber-400/20 transition-colors disabled:opacity-60 disabled:cursor-wait">
              {t("ui.savePoster")}
            </button>
            <button type="button" aria-label={t("ui.saveCoverOnly")} title={t("ui.saveCoverOnlyHint")} onClick={() => { void handleSaveCoverOnly() }} disabled={saveState === "saving"} className="shrink-0 rounded-lg border border-white/10 px-3 py-1.5 font-semibold text-zinc-300 hover:bg-white/10 transition-colors disabled:opacity-60">
              {t("ui.saveCoverOnly")}
            </button>
          </div>
        )}
        <div className="mt-4 flex items-center gap-2 bg-black/40 border border-white/10 rounded-xl px-3 py-2">
          <code className="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-mono text-muted select-text">{stremioPreviewUrl}</code>
        </div>
        <div className="mt-3">
          <button type="button" onClick={() => { void copy(stremioPreviewUrl) }} className="btn-secondary min-h-[44px] rounded-xl text-xs w-full">{copied ? t("ui.copied") : t("ui.copyUrl")}</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
