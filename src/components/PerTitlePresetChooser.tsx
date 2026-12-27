"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { ChevronDown, Sparkles } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { usePSelector } from "@/lib/context"
import { requestSettingsPage } from "@/lib/settings-request"
import { http } from "@/lib/http"
import { READY_PRESET_ENTRIES, type ReadyPresetLayout } from "@/lib/ready-visual-presets"
import { captureVisualPreset, type VisualPreset, type VisualPresetShape, type VisualPresetValues } from "@/lib/visual-presets"
import { projectPreset, withTargetExtraCleanup, type ProjectionEditor } from "@/lib/preset-apply-projection"
import { SOFT_BUTTON } from "@/components/settings/SettingsRows"
import { buildDefaultsPreviewUrlFromEditor } from "@/components/settings/DefaultsPosterPreview"
import { useAuthenticatedPreviewUrl } from "@/lib/useAuthenticatedPreview"
import type { PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"

const endpoint = "/api/defaults/presets"

/** Una miniatura del carosello: il poster del titolo con il look del preset. */
function PresetThumb({ label, hint, url, shape, tile, onApply }: {
  label: string
  hint?: string
  url: string | null
  shape: VisualPresetShape
  /** Fills a grid column instead of a fixed place in the carousel. */
  tile?: boolean
  onApply: () => void
}) {
  const frameRef = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(false)
  // Render lazy: il server compone la miniatura solo quando entra in vista.
  useEffect(() => {
    if (seen || !url) return
    const el = frameRef.current
    if (!el || typeof IntersectionObserver === "undefined") return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setSeen(true)
        io.disconnect()
      }
    }, { rootMargin: "160px" })
    io.observe(el)
    return () => io.disconnect()
  }, [seen, url])
  const src = useAuthenticatedPreviewUrl(seen ? url : null)
  const landscape = shape === "landscape"
  return (
    <button
      type="button"
      title={hint}
      onClick={onApply}
      className={tile ? "ed-tile" : `group shrink-0 snap-start flex flex-col items-center gap-1.5 rounded-xl border border-transparent p-1 cursor-pointer touch-manipulation transition hover:border-white/10 hover:bg-white/[0.06] ${landscape ? "w-[132px]" : "w-[78px]"}`}
    >
      <span
        ref={frameRef}
        aria-hidden="true"
        className={`relative block w-full overflow-hidden rounded-lg ${tile ? "" : "border border-white/10 group-hover:border-accent-orange/50"} bg-white/[0.04] ${landscape ? "aspect-video" : "aspect-[2/3]"}`}
      >
        {src ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={src}
            alt=""
            loading="lazy"
            onError={(e) => e.currentTarget.classList.add("opacity-0")}
            className="h-full w-full object-contain"
          />
        ) : (
          <span className="absolute inset-0 animate-pulse bg-white/[0.03]" />
        )}
      </span>
      <span className={tile ? "" : "w-full truncate text-center text-[10.5px] font-medium text-zinc-300 group-hover:text-white"}>{label}</span>
    </button>
  )
}

type CarouselStatus = "loading" | "error" | "empty" | "ready"

/**
 * Carosello a riga unica: pronti + personali. Le miniature riusano la stessa
 * proiezione e lo stesso builder URL della galleria globale (mai un render
 * finto), ma sul titolo in editing. Monta solo da aperto: da chiuso non
 * costruisce URL né lancia render.
 */
function PresetCarousel({ shape, saved, status, page, onRetry, onApply }: {
  shape: VisualPresetShape
  saved: VisualPreset[]
  status: CarouselStatus
  page?: boolean
  onRetry: () => void
  onApply: (values: VisualPresetValues) => void
}) {
  const { t, lang } = useT()
  const ed = usePosterEditor()
  const selected = usePSelector((v) => v.selected)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const userId = usePSelector((v) => v.currentUserId)
  const localConfigToken = usePSelector((v) => v.localConfigToken)

  const buildUrl = useCallback((desired: VisualPresetValues, ageOff = false, readyPin = false, layout?: ReadyPresetLayout): string | null => {
    try {
      const live = { ...captureVisualPreset(ed), landscape: ed.landscape }
      const snapshot = withTargetExtraCleanup(
        projectPreset(ed as unknown as ProjectionEditor, live, desired, shape, ageOff, readyPin, layout),
        shape,
      )
      return buildDefaultsPreviewUrlFromEditor(
        { ...ed, ...snapshot } as unknown as PosterEditorCtx,
        {
          tmdbKey,
          userId,
          configToken: localConfigToken,
          lang,
          demoMedia: selected && !page
            ? { mediaType: selected.media_type === "tv" ? "tv" : "movie", id: selected.id, title: selected.title || selected.name || null }
            : null,
          previewShape: shape,
          previewFamily: null,
          // The page shows the same sample picture (and URLs) as the settings.
          neutralSample: page ? true : "title",
          presetOwned: !readyPin,
        },
      ).url
    } catch {
      return null
    }
  }, [ed, shape, tmdbKey, userId, localConfigToken, lang, selected, page])

  const ready = READY_PRESET_ENTRIES.map((preset) => {
    const desired = preset.desired(shape === "portrait")
    return (
      <PresetThumb
        key={preset.id}
        label={t(preset.labelKey)}
        hint={t(preset.descKey)}
        url={buildUrl(desired, true, true, preset.layout)}
        shape={shape}
        tile={page}
        onApply={() => onApply(desired)}
      />
    )
  })
  const mine = status === "loading" ? (
    <p role="status" className="shrink-0 self-center px-2 text-[11px] text-muted">{t("ui.loading")}</p>
  ) : status === "error" ? (
    <div className="shrink-0 self-center flex items-center gap-2 px-2 text-[11px]">
      <p role="alert" className="text-muted">{t("ui.visualPresetsError")}</p>
      <button type="button" onClick={onRetry} className="text-accent-orange cursor-pointer">{t("ui.retry")}</button>
    </div>
  ) : status === "empty" ? (
    <p className={page ? "text-sm text-muted" : "shrink-0 self-center max-w-[170px] px-2 text-[11px] text-muted"}>{t("ui.perTitlePresetsEmpty")}</p>
  ) : (
    saved.map((preset) => (
      <PresetThumb
        key={preset.id}
        label={preset.name}
        hint={preset.name}
        url={buildUrl(preset.values)}
        shape={shape}
        tile={page}
        onApply={() => onApply(preset.values)}
      />
    ))
  )

  if (page) {
    const grid = `ed-tiles ${shape === "landscape" ? "is-landscape" : ""}`
    return (
      <div data-testid="per-title-preset-carousel">
        <h3>{t("ui.configPresetTitle")}</h3>
        <div className={grid}>{ready}</div>
        <h3>{t("ui.visualPresetsTitle")}</h3>
        {status === "ready" ? <div className={grid}>{mine}</div> : mine}
      </div>
    )
  }
  return (
    <div
      data-testid="per-title-preset-carousel"
      className="-mx-1 flex snap-x items-start gap-1.5 overflow-x-auto px-1 pb-2 [scrollbar-width:thin]"
    >
      {ready}
      <span aria-hidden="true" className="shrink-0 self-stretch w-px bg-white/10 mx-1" />
      {mine}
    </div>
  )
}

/**
 * PerTitlePresetChooser — compact quick-preset disclosure for single-poster
 * customization (EditView, above the tab-specific controls).
 *
 * Closed by default and keyboard openable; expanding shows the seven
 * canonical ready looks (same source as the global Preset-tab gallery:
 * Apple/BetterPoster/RPDB + Essential/Ratings/Full + Fresh) plus the saved
 * personal presets for the current orientation. Every apply goes through
 * `ed.applyPerTitleVisualPreset(values, selectedLogo)`: current title only,
 * no global defaults change, no autosave — the normal Save persists the
 * change. The projection owns the title's full visual recipe (badge visuals
 * + layout/scope + standalone extra style, canonically normalized for legacy
 * snapshots); the age/classification badge is excluded by design (edited via
 * the dedicated per-title control — presets here never change it, said
 * explicitly below). Deliberately NO active-preset highlight (no full live-value
 * comparison here) and no preset management (save/import/export live in the
 * global Defaults panels).
 *
 * `page`: always open and laid out as a grid, for the Preset page of the new
 * title editor, which has its own heading.
 *
 * Saved list loads lazily on open via GET /api/defaults/presets?shape=
 * (scoped auth via http). Stale-response guards cover orientation AND user
 * switches, including the paint before effects: entries render (and are
 * clickable) only when they belong to the live shape+user. Built-ins stay
 * usable when the saved list fails to load.
 */
export function PerTitlePresetChooser({ shape = "portrait", page }: { shape?: VisualPresetShape; page?: boolean }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const setSettingsOpen = usePSelector((v) => v.setSettingsOpen)
  const userId = usePSelector((v) => v.currentUserId)
  const [presets, setPresets] = useState<VisualPreset[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  // Collapsible disclosure, closed by default. Body unmounts while closed;
  // the saved list still loads lazily on first open only, with all
  // orientation/user guards intact.
  const [isOpen, setIsOpen] = useState(!!page)
  const bodyId = useId()
  // Live targets for async guards: closures capture shape+user at call time,
  // the refs tell whether they are still current at resolve time.
  const shapeRef = useRef(shape)
  shapeRef.current = shape
  const userRef = useRef(userId)
  userRef.current = userId
  // Monotonic request generation: every load (initial open AND manual retry)
  // takes the next id; only the latest id may write state. This covers what
  // shape/user/signal guards cannot: two overlapping loads for the SAME
  // shape+user (stale retry A vs fresh reopen B, or a shape/user roundtrip
  // back to the start). The id is invalidated on close, on supersede and on
  // unmount, so late responses are ignored instead of overwriting fresh data.
  const requestIdRef = useRef(0)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      requestIdRef.current += 1
    }
  }, [])
  // Manual-retry fetches carry their own controller so closing (or a newer
  // load) actually aborts them; the generation guard above still ignores a
  // late response when the fetch itself is not cancellable (mocked http).
  const retryControllerRef = useRef<AbortController | null>(null)
  // Which shape+user the shown entries belong to (null = none yet/stale).
  // Reset on target switch so stale entries are never rendered nor clickable
  // — not even for the paint before the reload effect flushes (render-phase
  // reset, derived-state pattern).
  const listKey = `${shape}:${userId ?? ""}`
  const [listedKey, setListedKey] = useState<string | null>(null)
  if (listedKey !== null && listedKey !== listKey) setListedKey(null)
  const fresh = listedKey === listKey
  const visiblePresets = fresh ? presets : []

  const load = useCallback(async (signal?: AbortSignal) => {
    const target = shape
    const targetUser = userId
    const targetKey = `${target}:${targetUser ?? ""}`
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    const isCurrent = () =>
      mountedRef.current
      && requestIdRef.current === requestId
      && !signal?.aborted
      && shapeRef.current === target
      && userRef.current === targetUser
    setLoading(true)
    setError(false)
    try {
      const result = await http<{ presets: VisualPreset[] }>(`${endpoint}?shape=${target}`, { signal, retries: 0 })
      if (!isCurrent()) return
      setPresets(result.presets)
      setListedKey(targetKey)
    } catch {
      if (!isCurrent()) return
      setError(true)
      setListedKey(targetKey)
    } finally {
      if (isCurrent()) setLoading(false)
    }
  }, [shape, userId])

  // Lazy load on open only (a closed chooser never fetches); reloads when the
  // orientation or the user changes while open. Built-ins need no fetch.
  // Cleanup aborts the open load AND invalidates the generation, so a pending
  // manual retry (same shape+user, possibly without a signal) can never
  // overwrite the next open after collapse/unmount.
  useEffect(() => {
    if (!isOpen) return
    const controller = new AbortController()
    setPresets([])
    void load(controller.signal)
    return () => {
      controller.abort()
      retryControllerRef.current?.abort()
      retryControllerRef.current = null
      requestIdRef.current += 1
    }
  }, [load, isOpen])

  // Manual retry with its own AbortSignal: superseded (aborted + generation
  // invalidated) by close, user/shape change or a newer load; ignored after
  // unmount via the generation guard.
  const retry = useCallback(() => {
    retryControllerRef.current?.abort()
    const controller = new AbortController()
    retryControllerRef.current = controller
    void load(controller.signal)
  }, [load])

  const openGlobalPresets = () => { requestSettingsPage("preset"); setSettingsOpen(true) }
  const applyPreset = (values: VisualPresetValues) => {
    // Per-title only (current poster, current orientation) — never the
    // global-defaults applyVisualPreset. selectedLogo resolves the preset's
    // null (auto-fit) scale; null logo falls back inside the action.
    ed.applyPerTitleVisualPreset(values, selectedLogo)
  }

  return (
    <section aria-label={t("ui.perTitlePresetsTitle")} data-testid="per-title-preset-chooser" className="mb-4 space-y-3 text-xs">
      {!page && <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-controls={bodyId}
        data-testid="per-title-preset-toggle"
        className="w-full flex items-center justify-between gap-2 px-1 py-1 min-h-[44px] cursor-pointer touch-manipulation"
      >
        <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-100">
          <Sparkles className="w-3.5 h-3.5 text-accent-orange" aria-hidden="true" />{t("ui.perTitlePresetsTitle")} · {t(shape === "landscape" ? "ui.posterShapeLandscape" : "ui.posterShapePortrait")}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`w-4 h-4 text-zinc-400 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
        />
      </button>}
      {isOpen && (
      <div id={bodyId} className="space-y-3">
        {page ? <p className="ed-note">{t("ui.perTitlePresetsHint")} {t("ui.perTitleAgeGlobalNote")}</p> : <>
        <p className="text-[11px] text-muted">{t("ui.perTitlePresetsHint")}</p>
        {/* Honest scope: this title only, nothing global; save to persist. */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p data-testid="per-title-scope-note" className="text-[11px] text-muted italic">{t("ui.perTitleScopeNote")}</p>
          <button
            type="button"
            data-testid="per-title-go-global"
            onClick={openGlobalPresets}
            className="text-[11px] font-semibold text-accent-orange hover:underline cursor-pointer"
          >
            {t("ui.perTitleGoGlobal")}
          </button>
        </div>
        <div className="space-y-1">
          <p className="text-[11px] font-semibold text-zinc-300">{t("ui.configPresetTitle")}</p>
          <p data-testid="per-title-age-note" className="text-[11px] text-muted italic">{t("ui.perTitleAgeGlobalNote")}</p>
        </div>
        </>}
        <PresetCarousel
          shape={shape}
          saved={visiblePresets}
          status={loading || !fresh ? "loading" : error ? "error" : visiblePresets.length === 0 ? "empty" : "ready"}
          page={page}
          onRetry={retry}
          onApply={applyPreset}
        />
        {page && (
          <button type="button" data-testid="per-title-go-global" className={SOFT_BUTTON} onClick={openGlobalPresets}>{t("ui.perTitleGoGlobal")}</button>
        )}
      </div>
      )}
    </section>
  )
}
