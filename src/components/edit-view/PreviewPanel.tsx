"use client"

import type { Dispatch, SetStateAction } from "react"
import { Check, Image as ImageIcon, Trash2, RectangleVertical, RectangleHorizontal, MonitorPlay, Loader2, AlertCircle, Move } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import type { Mapping } from "@/lib/types"
import type { usePosterPreview } from "@/lib/usePosterPreview"
import { EditorPanel } from "@/components/EditorPanel"
import { PosterPreview } from "@/components/PosterPreview"
import { PosterDepthEdge, PosterDepthSheen } from "@/components/PosterDepthGlow"
import type { MobileSection } from "./useArtworkTiles"
import type { SaveState } from "./usePosterSaveActions"

export function PreviewPanel({
  preview, mobileSection, setMobileSection, selectedStashKey, badgeEditorFor, setBadgeEditorFor, handleShapeChange,
  saveState, saveFlash, handleSave, handleSaveCoverOnly, hasMapping, mappingDirty, setPendingRemove, setStremioModalOpen,
}: {
  preview: ReturnType<typeof usePosterPreview>
  mobileSection: MobileSection
  setMobileSection: Dispatch<SetStateAction<MobileSection>>
  selectedStashKey: string
  badgeEditorFor: string | null
  setBadgeEditorFor: (key: string) => void
  handleShapeChange: (next: "poster" | "landscape") => void
  saveState: SaveState
  saveFlash: boolean
  handleSave: () => Promise<boolean>
  handleSaveCoverOnly: () => Promise<void>
  hasMapping: boolean
  mappingDirty: boolean
  setPendingRemove: (mapping: Mapping) => void
  setStremioModalOpen: (open: boolean) => void
}) {
  const accentColor = usePSelector((v) => v.accentColor)
  const mappingsMap = usePSelector((v) => v.mappingsMap)
  const previewPoster = usePSelector((v) => v.previewPoster)
  const selected = usePSelector((v) => v.selected)
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const setStremioPreview = usePSelector((v) => v.setStremioPreview)
  const stremioPreview = usePSelector((v) => v.stremioPreview)
  const { t } = useT()
  const ed = usePosterEditor()
  const isLandscape = ed.posterShape === "landscape"
  const { imageError, setImageError, previewLoading, loadProgress, imgSrc, retry } = preview
  return (
    <div className={mobileSection === "preview" ? "block w-full" : "hidden lg:block h-full min-w-0"}>
      <EditorPanel className="animate-fade-scale-in h-full" title={<><span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 mr-1.5 align-middle shadow-[0_0_6px_rgba(52,211,153,0.7)]" aria-hidden="true" />{stremioPreview ? "Stremio" : t("ui.previewLive")}</>} headerRight={
        <div className="flex items-center gap-1">
          {/* Fullscreen direct editing of THIS title: the same overlay
              as the settings editor, on the per-title adapter, so
              every gesture is a draft until the Save button below. */}
          <button
            type="button"
            title={t("ui.badgeEditOpen")}
            aria-label={t("ui.badgeEditOpen")}
            aria-expanded={badgeEditorFor === selectedStashKey}
            data-testid="per-title-badge-editor-open"
            onClick={() => setBadgeEditorFor(selectedStashKey)}
            className="w-7 h-7 flex items-center justify-center rounded-lg bg-white/5 text-muted transition duration-150 cursor-pointer hover:bg-white/10 hover:text-zinc-200"
          >
            <Move className="w-4 h-4" />
          </button>
          <div className="flex gap-1" role="group" aria-label={t("ui.posterShape")}>
          <button
            type="button"
            title={t("ui.posterShapePortrait")}
            aria-label={t("ui.posterShapePortrait")}
            aria-pressed={ed.posterShape !== "landscape"}
            onClick={() => handleShapeChange("poster")}
            className={`w-7 h-7 flex items-center justify-center rounded-lg transition duration-150 cursor-pointer ${
              ed.posterShape !== "landscape"
                ? "bg-white/20 text-white shadow-sm"
                : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"
            }`}
          >
            <RectangleVertical className="w-4 h-4" />
          </button>
          <button
            type="button"
            title={t("ui.posterShapeLandscape")}
            aria-label={t("ui.posterShapeLandscape")}
            aria-pressed={ed.posterShape === "landscape"}
            onClick={() => handleShapeChange("landscape")}
            className={`w-7 h-7 flex items-center justify-center rounded-lg transition duration-150 cursor-pointer ${
              ed.posterShape === "landscape"
                ? "bg-white/20 text-white shadow-sm"
                : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"
            }`}
          >
            <RectangleHorizontal className="w-4 h-4" />
          </button>
          </div>
        </div>
      } footer={
        previewPoster && selected ? (
          <div className="w-full">
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 auto-rows-fr items-stretch gap-2">
            {(() => {
              if (!selected) return null
              const key = `${selected.media_type}:${selected.id}`
              const hasMapping = mappingsMap.get(key)
              if (!hasMapping) return null
              return (
                <button type="button" aria-label={t("ui.remove")} onClick={() => setPendingRemove(hasMapping)} className="flex w-full h-full min-h-[44px] items-center justify-center gap-2 rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-2 text-center text-xs font-semibold text-red-300 transition hover:border-red-500/40 hover:bg-red-500/15 active:scale-[0.97] cursor-pointer">
                  <Trash2 className="w-[18px] h-[18px] shrink-0" />
                  <span>{t("ui.remove")}</span>
                </button>
              )
            })()}
            <button type="button" aria-label={t("ui.testStremioUrl")} onClick={() => {
              setStremioPreview(true)
              setStremioModalOpen(true)
              setMobileSection("preview")
            }} className="btn-secondary w-full h-full min-h-[44px] gap-2 px-4 py-2 text-center rounded-xl text-xs">
              <MonitorPlay className="w-[18px] h-[18px] shrink-0" />
              <span>{t("ui.testStremioUrl")}</span>
            </button>
            <button
              type="button"
              aria-label={t("ui.savePoster")}
              onClick={handleSave}
              disabled={saveState === "saving"}
              className={`w-full h-full min-h-[44px] px-5 py-2 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 text-center cursor-pointer transition ${
                saveState === "saving"
                  ? "bg-zinc-800 text-zinc-400 border border-white/10 opacity-70 cursor-wait"
                  : saveState === "error"
                  ? "btn-danger"
                  : hasMapping && !mappingDirty
                  ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25"
                  : "btn-primary text-white shadow-md shadow-accent-orange/20"
              }`}
            >
              {saveState === "saving" ? (
                <>
                  <Loader2 className="w-[18px] h-[18px] shrink-0 animate-spin" />
                  <span>{t("ui.saving")}</span>
                </>
              ) : saveState === "error" ? (
                <>
                  <AlertCircle className="w-[18px] h-[18px] shrink-0" />
                  <span>{t("ui.saveError")}</span>
                </>
              ) : hasMapping && !mappingDirty ? (
                <>
                  <Check className="w-[18px] h-[18px] shrink-0 text-emerald-400" />
                  <span>{t("ui.savedShort")}</span>
                </>
              ) : (
                <>
                  <Check className="w-[18px] h-[18px] shrink-0" />
                  <span>{t("ui.savePoster")}</span>
                </>
              )}
            </button>
            <button
              type="button"
              aria-label={t("ui.saveCoverOnly")}
              title={t("ui.saveCoverOnlyHint")}
              onClick={handleSaveCoverOnly}
              disabled={saveState === "saving"}
              className={`w-full h-full min-h-[44px] px-5 py-2 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 text-center cursor-pointer transition ${
                saveState === "saving"
                  ? "bg-zinc-800 text-zinc-400 border border-white/10 opacity-70 cursor-wait"
                  : "btn-secondary"
              }`}
            >
              {saveState === "saving" ? (
                <>
                  <Loader2 className="w-[18px] h-[18px] shrink-0 animate-spin" />
                  <span>{t("ui.saving")}</span>
                </>
              ) : (
                <>
                  <ImageIcon className="w-[18px] h-[18px] shrink-0" />
                  <span>{t("ui.saveCoverOnly")}</span>
                </>
              )}
            </button>
          </div>
          </div>
      ) : undefined}>
      <div className="flex flex-col items-center h-full min-h-0">
        <div className="flex-1 min-h-0 w-full flex items-center justify-center">
          <div className={`editor-preview-fit relative ${isLandscape ? "editor-preview-fit-landscape" : ""}`}>
            <div className={`editor-stage editor-stage-fill isolate ${previewPoster?.file_path ? "editor-stage-glow" : ""} ${saveFlash ? "editor-stage-save-flash" : ""}`}>
              {/* NuvioDesktop-style depth edge */}
              <PosterDepthEdge edgeStrength={40} edgeCoverage={10} />
              {/* Accent Glow (firma Pictorium: si ritinta col colore dominante) */}
              <div
                className="absolute -inset-8 rounded-3xl opacity-45 blur-3xl pointer-events-none transition duration-700 ease-out z-0"
                style={{
                  background: accentColor
                    ? `radial-gradient(circle at 50% 50%, ${accentColor}, transparent 70%)`
                    : "radial-gradient(circle at 50% 50%, rgba(232, 93, 42, 0.40), transparent 70%)",
                }}
              />
              <div className="absolute inset-0 z-[1]">
                <PosterPreview
                  previewLoading={previewLoading}
                  loadProgress={loadProgress}
                  imageError={imageError}
                  setImageError={setImageError}
                  imgSrc={imgSrc}
                  onRetry={retry}
                  landscape={ed.posterShape === "landscape"}
                />
              </div>
              <PosterDepthSheen sheenStrength={20} />
            </div>
          </div>
        </div>

        <p className="text-[11px] text-zinc-400 text-center mt-3 shrink-0">{selectedLogo ? t("ui.logoSelected") : previewPoster?.iso_639_1 === null ? `${t("ui.clean")} ${t("ui.selected").toLowerCase()}` : previewPoster ? t("ui.logoHint") : t("ui.noPosterSelected")}</p>
      </div>
    </EditorPanel>
    </div>
  )
}
