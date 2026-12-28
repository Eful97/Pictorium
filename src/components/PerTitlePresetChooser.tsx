"use client"

import { useCallback, useEffect, useRef, useState } from "react"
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
function PresetThumb({ label, hint, url, shape, onApply }: {
  label: string
  hint?: string
  url: string | null
  shape: VisualPresetShape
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
      className="ed-tile"
    >
      <span
        ref={frameRef}
        aria-hidden="true"
        className={`relative block w-full overflow-hidden rounded-lg bg-white/[0.04] ${landscape ? "aspect-video" : "aspect-[2/3]"}`}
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
      <span>{label}</span>
    </button>
  )
}

type GridStatus = "loading" | "error" | "empty" | "ready"

/**
 * Griglia dei preset: pronti + personali. Le miniature usano la foto campione,
 * la stessa proiezione e lo stesso builder URL delle impostazioni.
 */
function PresetGrid({ shape, saved, status, onRetry, onApply }: {
  shape: VisualPresetShape
  saved: VisualPreset[]
  status: GridStatus
  onRetry: () => void
  onApply: (values: VisualPresetValues) => void
}) {
  const { t, lang } = useT()
  const ed = usePosterEditor()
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
          demoMedia: null,
          previewShape: shape,
          previewFamily: null,
          // The page shows the same sample picture (and URLs) as the settings.
          neutralSample: true,
          presetOwned: !readyPin,
        },
      ).url
    } catch {
      return null
    }
  }, [ed, shape, tmdbKey, userId, localConfigToken, lang])

  const ready = READY_PRESET_ENTRIES.map((preset) => {
    const desired = preset.desired(shape === "portrait")
    return (
      <PresetThumb
        key={preset.id}
        label={t(preset.labelKey)}
        hint={t(preset.descKey)}
        url={buildUrl(desired, true, true, preset.layout)}
        shape={shape}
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
    <p className="text-sm text-muted">{t("ui.perTitlePresetsEmpty")}</p>
  ) : (
    saved.map((preset) => (
      <PresetThumb
        key={preset.id}
        label={preset.name}
        hint={preset.name}
        url={buildUrl(preset.values)}
        shape={shape}
        onApply={() => onApply(preset.values)}
      />
    ))
  )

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

/**
 * Preset page of the title editor: the ready looks (same source as the global
 * Preset gallery) plus the saved personal presets for the current orientation.
 * Every apply goes through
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
 * Saved list loads via GET /api/defaults/presets?shape=
 * (scoped auth via http). Stale-response guards cover orientation AND user
 * switches, including the paint before effects: entries render (and are
 * clickable) only when they belong to the live shape+user. Built-ins stay
 * usable when the saved list fails to load.
 */
export function PerTitlePresetChooser({ shape = "portrait" }: { shape?: VisualPresetShape }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const setSettingsOpen = usePSelector((v) => v.setSettingsOpen)
  const userId = usePSelector((v) => v.currentUserId)
  const [presets, setPresets] = useState<VisualPreset[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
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

  // Loads on mount and again when the orientation or the user changes.
  // Cleanup aborts the open load AND invalidates the generation, so a pending
  // manual retry (same shape+user, possibly without a signal) can never
  // overwrite the next load after unmount.
  useEffect(() => {
    const controller = new AbortController()
    setPresets([])
    void load(controller.signal)
    return () => {
      controller.abort()
      retryControllerRef.current?.abort()
      retryControllerRef.current = null
      requestIdRef.current += 1
    }
  }, [load])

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
      <p className="ed-note">{t("ui.perTitlePresetsHint")} {t("ui.perTitleAgeGlobalNote")}</p>
      <PresetGrid
        shape={shape}
        saved={visiblePresets}
        status={loading || !fresh ? "loading" : error ? "error" : visiblePresets.length === 0 ? "empty" : "ready"}
        onRetry={retry}
        onApply={applyPreset}
      />
      <button type="button" data-testid="per-title-go-global" className={SOFT_BUTTON} onClick={openGlobalPresets}>{t("ui.perTitleGoGlobal")}</button>
    </section>
  )
}
