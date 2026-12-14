"use client"

import { Check, Save, Image as ImageIcon, ChevronLeft, Loader2, AlertCircle } from "lucide-react"
import type { Dispatch, SetStateAction } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import type { MobileSection } from "./useArtworkTiles"
import type { SaveState } from "./usePosterSaveActions"

export function MobileHeader({ exitEditor, saveState, handleSave, handleSaveCoverOnly, hasMapping, mappingDirty, mobileSection, setMobileSection }: {
  exitEditor: () => void
  saveState: SaveState
  handleSave: () => Promise<boolean>
  handleSaveCoverOnly: () => Promise<void>
  hasMapping: boolean
  mappingDirty: boolean
  mobileSection: MobileSection
  setMobileSection: Dispatch<SetStateAction<MobileSection>>
}) {
  const selected = usePSelector((v) => v.selected)
  const titleOf = usePSelector((v) => v.titleOf)
  const yearOf = usePSelector((v) => v.yearOf)
  const previewPoster = usePSelector((v) => v.previewPoster)
  const posters = usePSelector((v) => v.posters)
  const { t } = useT()
  const ed = usePosterEditor()
  const isLandscape = ed.posterShape === "landscape"
  if (!selected) return null
  return (
    <div className="sticky top-0 z-30 flex flex-col items-center w-full bg-background/95 backdrop-blur-xl pt-1 pb-3 px-2 lg:hidden shadow-md shadow-black/20">
      {/* Mobile Top Bar: Back / Title / Quick Save */}
      <div className="flex items-center justify-between w-full mb-2.5 gap-2 max-w-md mx-auto">
        <button
          type="button"
          onClick={exitEditor}
          className="flex items-center gap-1 px-3 py-2 rounded-xl bg-surface border border-white/10 text-xs font-semibold text-zinc-300 hover:text-white active:scale-95 transition shrink-0 cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>{t("ui.back")}</span>
        </button>
        <div className="flex-1 min-w-0 text-center px-1">
          <p className="text-xs font-bold text-zinc-100 truncate">{titleOf(selected)}</p>
          <p className="text-[10px] text-zinc-400 font-mono">{yearOf(selected)} · {selected.media_type === "movie" ? t("ui.movie") : t("ui.tvSeries")}</p>
        </div>
        {previewPoster && (
          <button
            type="button"
            aria-label={t("ui.savePoster")}
            onClick={handleSave}
            disabled={saveState === "saving"}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-semibold text-xs shrink-0 cursor-pointer transition ${
              saveState === "saving"
                ? "bg-zinc-800 text-zinc-400 border border-white/10 opacity-70 cursor-wait"
                : saveState === "error"
                ? "bg-red-500/20 text-red-300 border border-red-500/40 hover:bg-red-500/30"
                : hasMapping && !mappingDirty
                ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25"
                : "btn-primary text-white shadow-md shadow-accent-orange/20"
            }`}
          >
            {saveState === "saving" ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{t("ui.saving")}</span>
              </>
            ) : saveState === "error" ? (
              <>
                <AlertCircle className="w-3.5 h-3.5" />
                <span>{t("ui.saveError")}</span>
              </>
            ) : hasMapping && !mappingDirty ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>{t("ui.savedShort")}</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>{t("ui.save")}</span>
              </>
            )}
          </button>
        )}
        {previewPoster && (
          <button
            type="button"
            aria-label={t("ui.saveCoverOnly")}
            title={t("ui.saveCoverOnlyHint")}
            onClick={handleSaveCoverOnly}
            disabled={saveState === "saving"}
            className={`flex items-center px-3 py-2 rounded-xl border border-white/10 bg-surface font-semibold text-xs shrink-0 cursor-pointer transition active:scale-95 ${
              saveState === "saving"
                ? "text-zinc-500 opacity-70 cursor-wait"
                : "text-zinc-300 hover:text-white"
            }`}
          >
            {saveState === "saving" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ImageIcon className="w-3.5 h-3.5" />
            )}
          </button>
        )}
      </div>

      {/* Mobile Segmented Switcher (Scegli Poster o Sfondi / Anteprima / Modifica) */}
      <div className="relative flex items-center justify-center p-1 bg-surface/90 backdrop-blur-md rounded-2xl border border-white/[0.08] w-full max-w-md mx-auto shadow-lg shadow-black/20 overflow-hidden">
        {/* Sliding Pill Indicator (GPU-accelerated) */}
        <div
          className="absolute top-1 bottom-1 rounded-xl bg-accent-orange shadow-md shadow-accent-orange/25 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] pointer-events-none"
          style={{
            width: "calc((100% - 8px) / 3)",
            left: "4px",
            transform:
              mobileSection === "poster"
                ? "translateX(0%)"
                : mobileSection === "preview"
                  ? "translateX(100%)"
                  : "translateX(200%)",
          }}
        />
        <button
          type="button"
          onClick={() => setMobileSection("poster")}
          className={`relative z-10 flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-semibold transition-colors duration-200 cursor-pointer ${
            mobileSection === "poster"
              ? "text-white"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <span>{isLandscape ? (t("ui.backdrops") || "Sfondi") : t("ui.poster")}</span>
          <span className="text-[10px] opacity-75 font-mono">({isLandscape ? ed.backdrops.length : posters.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileSection("preview")}
          className={`relative z-10 flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-semibold transition-colors duration-200 cursor-pointer ${
            mobileSection === "preview"
              ? "text-white"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <span>{t("ui.preview")}</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileSection("customize")}
          className={`relative z-10 flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-semibold transition-colors duration-200 cursor-pointer ${
            mobileSection === "customize"
              ? "text-white"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <span>{t("ui.customize")}</span>
        </button>
      </div>
    </div>
  )
}
