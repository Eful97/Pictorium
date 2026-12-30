"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { createPortal } from "react-dom"
import {
  AlertCircle, AlignLeft, Check, ChevronDown, ChevronLeft, Eye, Image as ImageIcon, LayoutTemplate, Layers, Loader2,
  MonitorPlay, Move, RectangleHorizontal, RectangleVertical, RotateCcw, Star, Trash2, Type, type LucideIcon,
} from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { EDITOR_BADGE_PARTS, EDITOR_TOOLS, type EditorBadgePart, type EditorTool } from "@/lib/editor-pages"
import { pageOfPart } from "@/lib/settings-pages"
import type { PosterStage } from "@/components/settings/PosterBadgeDragLayer"
import { IMG_BASE, posterUrl } from "@/lib/utils"
import type { Mapping } from "@/lib/types"
import type { usePosterPreview } from "@/lib/usePosterPreview"
import { EpisodeGroupControls } from "@/components/EpisodeGroupControls"
import { LayoutTool } from "./LayoutTool"
import { PerTitlePresetChooser } from "@/components/PerTitlePresetChooser"
import { PlotControls } from "@/components/PlotControls"
import { PreviewSizeButton, usePreviewCompact } from "@/components/PreviewSizeButton"
import { ConfirmDialog } from "@/components/ConfirmDialog"
import { PosterPreview } from "@/components/PosterPreview"
import { BadgeList, badgePartLabelKey, BadgePartPage, BadgePartSwitch } from "./BadgesTool"
import { ImageTool } from "./ImageTool"
import { ArrangeBar, PosterTouch, startArranging, type Arranging } from "./PosterTouch"
import { TitleTool } from "./TitleTool"
import { TitleDetails } from "./TitleDetails"
import type { useArtworkTiles } from "./useArtworkTiles"
import type { SaveState } from "./usePosterSaveActions"
import type { useEditorLanding } from "./useEditorLanding"
import type { useTvdbId } from "./useTvdbId"

const ICONS: Record<EditorTool, LucideIcon> = {
  layout: LayoutTemplate, image: ImageIcon, title: Type, badges: Star, plot: AlignLeft, seasons: Layers,
}

/** Closes a popover on Escape or on a press outside `ref`. */
function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close() }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      close()
      ref.current?.querySelector<HTMLElement>("[aria-expanded]")?.focus()
    }
    document.addEventListener("pointerdown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("pointerdown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [ref, open, close])
}

/** Small copy of an artwork: it is only ever shown blurred. */
const glowSrc = (path: string) => (path.startsWith("/") ? `${IMG_BASE}/w92${path}` : path)

export function EditorShell({
  preview, artwork, landing, tvdbId, cleanPoster, selectedMappingKey, selectedMapping, mappingDirty, activePosterTab, setActivePosterTab,
  exitEditor, handleShapeChange, saveState, saveFlash, handleSave, handleSaveCoverOnly, setPendingRemove, startOver, openStremioTest,
}: {
  preview: ReturnType<typeof usePosterPreview>
  artwork: ReturnType<typeof useArtworkTiles>
  landing: ReturnType<typeof useEditorLanding>
  tvdbId: ReturnType<typeof useTvdbId>
  cleanPoster: boolean
  selectedMappingKey: string | null
  selectedMapping: Mapping | undefined
  mappingDirty: boolean
  activePosterTab: string
  setActivePosterTab: (tab: string) => void
  exitEditor: () => void
  handleShapeChange: (next: "poster" | "landscape") => void
  saveState: SaveState
  saveFlash: boolean
  handleSave: () => Promise<boolean>
  handleSaveCoverOnly: () => Promise<void>
  setPendingRemove: (mapping: Mapping) => void
  startOver: () => void
  openStremioTest: () => void
}) {
  const selected = usePSelector((v) => v.selected)
  const goHome = usePSelector((v) => v.goHome)
  const titleOf = usePSelector((v) => v.titleOf)
  const yearOf = usePSelector((v) => v.yearOf)
  const previewPoster = usePSelector((v) => v.previewPoster)
  const portraitBaseBackdropPath = usePSelector((v) => v.portraitBaseBackdropPath)
  const previewUrl = usePSelector((v) => v.previewUrl)
  const { t } = useT()
  const ed = usePosterEditor()
  const isLandscape = ed.posterShape === "landscape"
  const isTv = selected?.media_type === "tv"
  const { imageError, setImageError, previewLoading, loadProgress, imgSrc, retry } = preview

  // Until a tool is picked, the panel follows the page the title was opened for
  // (plots, seasons, thumbnails), which can settle one render after the title.
  const [picked, setPicked] = useState<EditorTool | null>(null)
  const wanted = picked ?? landing.landing
  const tool: EditorTool = wanted === "seasons" && !isTv ? "layout" : wanted
  // Page opened inside the tool: the presets or one part of the badges.
  const [sub, setSub] = useState<"preset" | EditorBadgePart | null>(null)
  const [cameFrom, setCameFrom] = useState<string | null>(null)
  // Opened by pointing at the poster: the way back must not take the focus.
  const [fromPointer, setFromPointer] = useState(false)
  const [arranging, setArranging] = useState<Arranging | null>(null)
  const setLocked = useCallback((locked: boolean) => setArranging((v) => (v && v.locked !== locked ? { ...v, locked } : v)), [])
  const arrangeRef = useRef<HTMLButtonElement>(null)
  const openTool = (id: EditorTool) => { setArranging(null); setPicked(id); setSub(null); setCameFrom(null); setFromPointer(false) }
  const openSub = (id: "preset" | EditorBadgePart) => { setSub(id); setFromPointer(false) }

  /** Part of the poster the open page is about. */
  const family = tool === "title" ? "logo" : tool === "badges" ? EDITOR_BADGE_PARTS.find((p) => p.id === sub)?.family ?? null : null
  const pickRef = useRef<(part: Parameters<PosterStage["onPick"]>[0], byKeyboard: boolean) => void>(() => {})
  pickRef.current = (part, byKeyboard) => {
    const page = pageOfPart(part, false)
    const badge = EDITOR_BADGE_PARTS.find((p) => p.id === page)
    const nextTool = badge ? "badges" : page as EditorTool
    const nextSub = badge?.id ?? null
    if (nextTool === tool && nextSub === sub) return
    openTool(nextTool)
    setSub(nextSub)
    setFromPointer(!byKeyboard)
  }
  const pickPart = useCallback((part: Parameters<PosterStage["onPick"]>[0], byKeyboard: boolean) => pickRef.current(part, byKeyboard), [])

  const panelRef = useRef<HTMLElement>(null)
  const toolContentRef = useRef<HTMLDivElement>(null)
  const panelPage = `${tool}:${sub ?? ""}`
  const previousPanelPage = useRef(panelPage)
  useEffect(() => {
    panelRef.current?.scrollTo?.(0, 0)
    if (previousPanelPage.current === panelPage) return
    previousPanelPage.current = panelPage
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return

    const animation = toolContentRef.current?.animate?.(
      [{ opacity: 0.6, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }],
      { duration: 150, easing: "ease-out" },
    )
    return () => animation?.cancel()
  }, [panelPage])

  const [compact, toggleCompact] = usePreviewCompact()

  // The image alone, until the next change to the poster.
  const [originalFor, setOriginalFor] = useState<string | null>(null)
  const [confirmStartOver, setConfirmStartOver] = useState(false)
  const [startedOver, setStartedOver] = useState(0)

  const [detailsOpen, setDetailsOpen] = useState(false)
  const detailsRef = useRef<HTMLDivElement>(null)
  useDismiss(detailsRef, detailsOpen, () => setDetailsOpen(false))

  if (!selected) return null

  const glowPath = (isLandscape && ed.selectedBackdrop?.file_path) || previewPoster?.file_path || selected.poster_path
  const saving = saveState === "saving"
  const saved = !!selectedMapping && !mappingDirty
  const canSave = !!previewPoster
  const save = saving
    ? { icon: <Loader2 className="animate-spin" />, label: t("ui.saving"), tone: "" }
    : saveState === "error"
      ? { icon: <AlertCircle />, label: t("ui.retry"), tone: "is-error" }
      : saved
        ? { icon: <Check className="tick-draw" />, label: t("ui.savedShort"), tone: "is-saved" }
        : { icon: null, label: t("ui.save"), tone: "" }
  const originalPath = isLandscape ? ed.selectedBackdrop?.file_path : portraitBaseBackdropPath ?? previewPoster?.file_path
  const showOriginal = !!originalPath && !!previewUrl && originalFor === previewUrl
  const touchable = !imageError && !!imgSrc && !showOriginal
  const toolLabel = t(EDITOR_TOOLS.find((x) => x.id === tool)!.labelKey)
  const subLabel = sub && t(sub === "preset" ? "ui.settingsTabPreset" : badgePartLabelKey(sub)!)

  const shapeButton = (shape: "poster" | "landscape", Icon: LucideIcon, label: string) => (
    <button type="button" aria-label={label} title={label} aria-pressed={isLandscape === (shape === "landscape")} onClick={() => handleShapeChange(shape)}>
      <Icon aria-hidden="true" />
    </button>
  )

  let page: ReactNode
  if (tool === "layout") {
    page = sub === "preset"
      ? <PerTitlePresetChooser key={selectedMappingKey} shape={isLandscape ? "landscape" : "portrait"} />
      : <LayoutTool focusPresets={cameFrom === "preset"} onPresets={() => openSub("preset")} />
  } else if (tool === "image") page = null
  else if (tool === "title") page = <TitleTool artwork={artwork} />
  else if (tool === "badges") {
    page = sub && sub !== "preset"
      ? <BadgePartPage part={sub} onLayout={() => openTool("layout")} />
      : <BadgeList onOpen={openSub} focus={cameFrom} />
  } else if (tool === "plot") page = <PlotControls key={startedOver} />
  else page = <EpisodeGroupControls autoOpenThumbnailStudio={landing.autoOpenThumbnailStudio} onAutoOpenThumbnailStudio={() => landing.setAutoOpenThumbnailStudio(false)} />

  return createPortal(
    <div className={`ed-shell ${arranging ? "is-arranging" : ""} ${compact ? "is-compact" : ""}`} data-testid="editor-shell">
      <header className="ed-top">
        <button type="button" className="ed-ghost ed-back" aria-label={t("ui.back")} title={t("ui.back")} onClick={exitEditor}>
          <ChevronLeft className="rtl:rotate-180" />
        </button>
        <div ref={detailsRef} className="ed-title">
          <button type="button" className="ed-ghost" aria-expanded={detailsOpen} title={t("ui.details")} onClick={() => setDetailsOpen((v) => !v)}>
            <span className="min-w-0 text-start">
              <span className="ed-name">{titleOf(selected)}</span>
              <span className="ed-sub"><span className={yearOf(selected) ? "ed-kind" : undefined}>{isTv ? t("ui.tvSeries") : t("ui.movie")}{yearOf(selected) && ", "}</span>{yearOf(selected)}</span>
            </span>
            <ChevronDown aria-hidden="true" className="opacity-70" />
          </button>
          {detailsOpen && (
            <div className="ed-pop ed-details" role="group" aria-label={t("ui.details")}>
              <TitleDetails tvdbId={tvdbId} cleanPoster={cleanPoster} mappingDirty={mappingDirty} />
            </div>
          )}
        </div>
        <button type="button" className="ed-logo" aria-label={t("ui.homeBtn")} title={t("ui.homeBtn")} onClick={goHome}>
          {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
          <img src="/pictorium.svg" alt="" className="header-logo-dark" />
          {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
          <img src="/pictorium-light.svg" alt="" className="header-logo-light" />
        </button>
        <button type="button" className="ed-ghost ed-cover" title={t("ui.saveCoverOnlyHint")} disabled={!canSave || saving} onClick={() => { void handleSaveCoverOnly() }}>{t("ui.saveCoverOnly")}</button>
        <div className={`ed-save ${save.tone}`}>
          <button type="button" data-testid="editor-save" disabled={!canSave || saving} onClick={() => { void handleSave() }}>{save.icon}<span role="status">{save.label}</span></button>
        </div>
      </header>

      <nav className="ed-rail" aria-label={t("ui.customize")}>
        {EDITOR_TOOLS.filter((x) => isTv || x.id !== "seasons").map(({ id, labelKey }) => {
          const Icon = ICONS[id]
          return (
            <button key={id} type="button" data-testid={`editor-tool-${id}`} aria-current={tool === id ? "page" : undefined} onClick={() => openTool(id)}>
              <Icon aria-hidden="true" />
              <span className={id === "seasons" ? "ed-long" : undefined}>{t(labelKey)}</span>
              {id === "seasons" && <span aria-hidden="true" className="ed-short">{t("ui.orderingsNavShort")}</span>}
              {id === "plot" && !!selectedMapping?.customPlot && <i aria-hidden="true" className="ed-dot" />}
            </button>
          )
        })}
      </nav>

      <section ref={panelRef} className="ed-panel" aria-label={toolLabel}>
        {sub && (
          <button key={sub} type="button" className="ed-crumb" autoFocus={!fromPointer} onClick={() => { setCameFrom(sub); setSub(null) }}>
            <ChevronLeft aria-hidden="true" className="rtl:rotate-180" />{toolLabel}
          </button>
        )}
        <div className="ed-head">
          <h2>{subLabel ?? toolLabel}</h2>
          {sub && <BadgePartSwitch part={sub} />}
        </div>
        <div ref={toolContentRef}>
          {/* Always mounted: it also picks the best image and the rotation of a title never saved. */}
          <div hidden={tool !== "image"}><ImageTool artwork={artwork} activePosterTab={activePosterTab} setActivePosterTab={setActivePosterTab} /></div>
          {page && <div className="space-y-3">{page}</div>}
        </div>
      </section>

      <main className="ed-stage">
        <div className="ed-glow" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element -- decorative, tiny */}
          {glowPath && <img key={glowPath} src={glowSrc(glowPath)} alt="" />}
        </div>
        {arranging && <ArrangeBar value={arranging} onChange={setArranging} onClose={() => { setArranging(null); arrangeRef.current?.focus() }} />}
        {!arranging && <PreviewSizeButton compact={compact} onToggle={toggleCompact} className="ed-size" />}
        <div className="ed-hold">
          <div className={`ed-poster ${isLandscape ? "is-landscape" : ""} ${saveFlash ? "editor-stage-save-flash" : ""}`}>
            <PosterPreview previewLoading={previewLoading} loadProgress={loadProgress} imageError={imageError} setImageError={setImageError} imgSrc={imgSrc} onRetry={retry} landscape={isLandscape} />
            {showOriginal && (
              // eslint-disable-next-line @next/next/no-img-element -- TMDB or custom URL
              <img key={originalPath} className="ed-original" src={posterUrl(originalPath, isLandscape || portraitBaseBackdropPath ? "w1280" : "w780")} alt={t("ui.originalImage")} />
            )}
            {/* Keyed: the boxes of one title or shape never show on another. */}
            {touchable && <PosterTouch key={`${selected.media_type}:${selected.id}:${ed.posterShape}`} family={family} onPick={pickPart} arranging={arranging} onLocked={setLocked} />}
          </div>
        </div>
        {(touchable || showOriginal) && !arranging && <p className="ed-hint">{t(showOriginal ? "ui.originalImage" : "ui.settingsTouchPoster")}</p>}
        <div className="ed-bar">
          <div role="group" aria-label={t("ui.posterShape")}>
            {shapeButton("poster", RectangleVertical, t("ui.posterShapePortrait"))}
            {shapeButton("landscape", RectangleHorizontal, t("ui.posterShapeLandscape"))}
          </div>
          <div>
            <button type="button" data-testid="editor-arrange" aria-label={t("ui.badgeEditOpen")} title={t("ui.badgeEditOpen")} ref={arrangeRef} aria-pressed={!!arranging} disabled={!touchable && !showOriginal} onClick={() => { setOriginalFor(null); setArranging(arranging ? null : startArranging()) }}>
              <Move aria-hidden="true" />
            </button>
            <button type="button" data-testid="editor-original" aria-label={t("ui.originalImage")} title={t("ui.originalImage")} aria-pressed={showOriginal} disabled={!originalPath || !previewUrl} onClick={() => { setArranging(null); setOriginalFor(showOriginal ? null : previewUrl) }}>
              <Eye aria-hidden="true" />
            </button>
          </div>
          <div className="ed-bar-end">
            <button type="button" aria-label={t("ui.testStremioUrl")} title={t("ui.testStremioUrl")} disabled={!canSave} onClick={openStremioTest}><MonitorPlay aria-hidden="true" /></button>
          </div>
          <div>
            <button type="button" data-testid="editor-start-over" aria-label={t("ui.startOver")} title={t("ui.startOver")} aria-haspopup="dialog" disabled={saving} onClick={() => setConfirmStartOver(true)}>
              <RotateCcw aria-hidden="true" />
            </button>
            {selectedMapping && (
              <button type="button" className="ed-remove" aria-label={t("ui.remove")} title={t("ui.remove")} onClick={() => setPendingRemove(selectedMapping)}>
                <Trash2 aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </main>
      <ConfirmDialog
        open={confirmStartOver}
        title={t("ui.startOver")}
        message={t("ui.startOverMsg")}
        confirmLabel={t("ui.startOver")}
        onCancel={() => setConfirmStartOver(false)}
        onConfirm={() => { setConfirmStartOver(false); setStartedOver((n) => n + 1); startOver() }}
      />
    </div>,
    document.querySelector(".app-shell") ?? document.body,
  )
}
