"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { MoreHorizontal } from "lucide-react"
import { toast } from "sonner"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { usePSelector } from "@/lib/context"
import { http } from "@/lib/http"
import { usePresetTransfer } from "@/lib/usePresetTransfer"
import { effectivePresets, newPresetTempId, usePresetStaging } from "@/lib/preset-staging"
import { PresetThumbnail } from "@/components/settings/PresetTile"
import { DANGER_LINK, Group, IconButton, LINK_BUTTON, Row, SOFT_BUTTON } from "@/components/settings/SettingsRows"
import { MAX_AUTHOR_NAME } from "@/components/settings/SharedPresetsSection"
import {
  applyPersonalLandscapeIsolated,
  applyPersonalPortraitIsolated,
  captureVisualPreset,
  resolveEffectiveLandscape,
  presetLook,
  presetProjectionMatches,
  MAX_VISUAL_PRESETS,
  type VisualPreset,
  type VisualPresetShape,
  type VisualPresetValues,
} from "@/lib/visual-presets"

const endpoint = "/api/defaults/presets"

/**
 * Personal visual presets for one orientation. The parent passes the current
 * format target (existing selector); each list is fully independent
 * (server-scoped names/quota, target-only apply). Not necessarily simultaneous.
 */
export function VisualPresetsSection({ shape = "portrait", enabled = true, thumbnailFor, onApplyPreset, onPublishPreset, authorName, onAuthorNameChange }: {
  shape?: VisualPresetShape
  enabled?: boolean
  /** Real thumbnail URL per preset (same demo title + actual
   *  DefaultsPosterPreview URL builder, never a fake render). */
  thumbnailFor?: (preset: VisualPreset) => string | null
  /** Custom apply (e.g. target-specific session apply preserving the other
   *  shape). Absent = legacy target-only apply. */
  onApplyPreset?: (preset: VisualPreset) => void
  /** Publish a copy to the instance gallery (MULTI_USER only). Absent = no publish control. */
  onPublishPreset?: (preset: VisualPreset) => void
  /** Optional public credit used when publishing (empty = anonymous); shown with the publish control. */
  authorName?: string
  onAuthorNameChange?: (value: string) => void
}) {
  const { t } = useT()
  const ed = usePosterEditor()
  const userId = usePSelector((v) => v.currentUserId)
  // Settings panel: library changes are queued and applied by the footer Save.
  const staging = usePresetStaging()
  const [serverPresets, setPresets] = useState<VisualPreset[]>([])
  const presets = staging ? effectivePresets(serverPresets, staging.ops, shape) : serverPresets
  const [name, setName] = useState("")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  // Preset-file transfer is shape-aware (format v1 entries default to
  // portrait): refresh only the matching view, never clobber the other one —
  // including imports that resolve after a target switch (ref, not closure).
  const transfer = usePresetTransfer({
    onVisualsChanged: (s, next) => {
      if (shapeRef.current !== s) return
      setPresets(next)
      setListedShape(s)
    },
    staging,
  })
  const transferBusy = transfer.busy
  const fileRef = useRef<HTMLInputElement | null>(null)
  // Live target for async guards: closures capture the shape at call time,
  // the ref tells whether it is still current at resolve time.
  const shapeRef = useRef(shape)
  shapeRef.current = shape
  // Which shape the shown entries belong to (null = none yet/stale). Set on
  // every successful load/mutation; reset on target switch so stale entries
  // are never rendered nor clickable — not even for the paint before the
  // reload effect flushes (render-phase reset, derived-state pattern).
  const [listedShape, setListedShape] = useState<VisualPresetShape | null>(shape)
  if (listedShape !== null && listedShape !== shape) setListedShape(null)
  const fresh = listedShape === shape
  const visiblePresets = fresh ? presets : []

  const load = useCallback(async (signal?: AbortSignal) => {
    const target = shape
    setLoading(true)
    setError(false)
    try {
      const result = await http<{ presets: VisualPreset[] }>(`${endpoint}?shape=${target}`, { signal, retries: 0 })
      if (signal?.aborted || shapeRef.current !== target) return
      setPresets(result.presets)
      setListedShape(target)
    } catch {
      if (signal?.aborted || shapeRef.current !== target) return
      setError(true)
      setListedShape(target)
    } finally {
      if (!signal?.aborted && shapeRef.current === target) setLoading(false)
    }
  }, [shape])

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    setPresets([])
    void load(controller.signal)
    return () => controller.abort()
  }, [load, userId, enabled, staging?.refreshKey])

  const mutate = async (
    method: "POST" | "DELETE",
    body: unknown,
    opts?: { resetName?: boolean },
  ): Promise<boolean> => {
    const target = shape
    if (staging) {
      const b = body as { id?: string; name?: string; mode?: string; values?: VisualPresetValues }
      if (method === "DELETE") staging.enqueue({ kind: "delete", id: b.id ?? "", shape: target })
      else if (b.mode === "update") staging.enqueue({ kind: "update", id: b.id ?? "", name: b.name ?? "", shape: target, values: b.values as VisualPresetValues })
      else staging.enqueue({ kind: "create", tempId: newPresetTempId(), name: b.name ?? "", shape: target, values: b.values as VisualPresetValues })
      if (method === "POST" && opts?.resetName !== false) setName("")
      return true
    }
    setBusy(true)
    try {
      const result = await http<{ presets: VisualPreset[] }>(endpoint, {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), retries: 0,
      })
      // A Resolve-after-switch must not overwrite the new list (nor clear
      // the new view's input); toasts still fire for the user's own action.
      if (shapeRef.current !== target) return false
      setPresets(result.presets)
      setListedShape(target)
      if (method === "POST") {
        if (opts?.resetName !== false) setName("")
        toast.success(t("ui.saved"))
      }
      return true
    } catch {
      toast.error(t("ui.visualPresetsError"))
      return false
    } finally { setBusy(false) }
  }

  // Shape-aware snapshot: portrait compares the isolated personal flat
  // projection (owned layout/scope/extra-style/age included — what personal
  // portrait apply actually writes), landscape the effective profile.
  // Normalization first: legacy snapshots without the owned keys resolve to
  // the canonical factory values (never the live previous look), so a legacy
  // preset highlights exactly when the edited shape effectively matches.
  // `live` merges the RAW profile (extras outside the preset contract, e.g.
  // server-supported minQuality, must survive apply commits — update()
  // replaces the profile object); `clean` stays schema-only for storage.
  const clean = captureVisualPreset(ed)
  const live = { ...clean, landscape: ed.landscape }
  const presetProjection = (values: VisualPresetValues) => presetLook(values, shape)
  const currentProjection = presetProjection(clean)
  // Highlight: every key the STORED preset owns must match the live edited
  // look. Keys it leaves out (schema optionals without a canonical default,
  // e.g. quality group layout) are preserved untouched by apply, so they can
  // never be compared against the live value.
  const isPresetActive = (preset: VisualPreset) => presetProjectionMatches(currentProjection, presetProjection(preset.values))
  // Create always adds a new preset: the quota is the only gate. A duplicate
  // name is reported explicitly (never silently overwrites the existing one).
  const canSave = fresh && Boolean(name.trim()) && presets.length < MAX_VISUAL_PRESETS
  const appliedPersonal = ed.activePresetBaselines?.[shape]?.kind === "personal"
    ? ed.activePresetBaselines[shape] ?? null
    : null
  // Update is offered only for a still-stored preset; a deleted reference
  // keeps its immutable reset snapshot but cannot be updated/resurrected.
  const activePersonal = appliedPersonal && presets.some((preset) => preset.id === appliedPersonal.id)
    ? appliedPersonal
    : null
  const nameIsTaken = (candidate: string, excludeId?: string) =>
    presets.some((preset) => preset.name === candidate && preset.id !== excludeId)

  const createPreset = async () => {
    const candidate = name.trim()
    if (!candidate) return
    if (nameIsTaken(candidate)) {
      toast.error(t("ui.visualPresetNameExists"))
      return
    }
    await mutate("POST", { mode: "create", name: candidate, shape, values: captureForShape() }, { resetName: true })
  }

  // Target-only personal apply, single atomic update: portrait owns its full
  // visual recipe (owned layout/scope/extra-style/age included) while the
  // other format's effective output is frozen first (see
  // applyPersonalPortraitIsolated); landscape writes the profile only.
  // Raw extras ride along untouched.
  const applyPreset = (preset: VisualPreset) => {
    ed.applyVisualPreset(
      shape === "landscape" ? applyPersonalLandscapeIsolated(live, preset.values) : applyPersonalPortraitIsolated(live, preset.values),
      shape,
      { id: preset.id, name: preset.name, kind: "personal" },
    )
    setName(preset.name)
    setUpdateArmed(false)
  }

  // Landscape presets store the current effective resolution (self-contained);
  // portrait presets keep the raw capture (stored landscape ignored on apply).
  const captureForShape = () => {
    return shape === "landscape"
      ? { ...clean, defaultTypeIcon: ed.defaultTypeIconLandscape === true, defaultRankTrend: ed.defaultRankTrendLandscape === true, landscape: resolveEffectiveLandscape(clean) }
      : clean
  }

  const [updateArmed, setUpdateArmed] = useState(false)
  /** Preset whose actions are open. */
  const [openActions, setOpenActions] = useState<string | null>(null)
  const applyPresetOrCustom = (preset: VisualPreset) => {
    setUpdateArmed(false)
    if (onApplyPreset) {
      onApplyPreset(preset)
      setName(preset.name)
      return
    }
    applyPreset(preset)
  }

  const updatePreset = async () => {
    const target = activePersonal
    if (!target) return
    if (!updateArmed) {
      setUpdateArmed(true)
      return
    }
    const candidate = name.trim()
    if (!candidate) return
    if (nameIsTaken(candidate, target.id)) {
      toast.error(t("ui.visualPresetNameExists"))
      setUpdateArmed(false)
      return
    }
    const ok = await mutate(
      "POST",
      { mode: "update", id: target.id, name: candidate, shape, values: captureForShape() },
      { resetName: false },
    )
    if (ok) {
      ed.refreshActivePresetBaseline?.(shape, { id: target.id, name: candidate, kind: "personal" })
    }
    setUpdateArmed(false)
  }
  // Viewport/tab guard (owner-controlled): the hidden twin instance in
  // AppShell stays unmounted so only the visible form factor fetches.
  if (!enabled) return null

  const locked = busy || transferBusy
  return (
    <Group
      data-testid="visual-presets-section"
      title={t("ui.visualPresetsTitle")}
      note={t("ui.visualPresetsHint")}
      action={
        <span className="flex flex-wrap justify-end gap-x-5">
          <button type="button" className={LINK_BUTTON} disabled={locked} onClick={() => fileRef.current?.click()}>{t("ui.presetFileImport")}</button>
          <button type="button" className={LINK_BUTTON} disabled={locked} onClick={() => void transfer.exportAll()}>{t("ui.presetFileExportAll")}</button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ""
              if (file && !transferBusy) void transfer.importFile(file)
            }}
          />
        </span>
      }
    >
      {loading || !fresh ? <p role="status" className="py-3 text-[13px] text-muted">{t("ui.loading")}</p> : error ? (
        <Row label={t("ui.visualPresetsError")}>
          <button type="button" className={LINK_BUTTON} onClick={() => void load()}>{t("ui.retry")}</button>
        </Row>
      ) : visiblePresets.length === 0 ? (
        <p className="py-3 text-[13px] text-muted">{t("ui.perTitlePresetsEmpty")}</p>
      ) : visiblePresets.map((preset) => {
        const thumb = thumbnailFor?.(preset) ?? null
        const open = openActions === preset.id
        return (
          <Row
            key={preset.id}
            label={preset.name}
            media={
              <span aria-hidden="true" className={`block h-[54px] shrink-0 overflow-hidden rounded-md bg-surface2 ${shape === "landscape" ? "aspect-video" : "aspect-[2/3]"}`}>
                {thumb && <PresetThumbnail url={thumb} />}
              </span>
            }
            below={open && (
              <div className="flex flex-wrap gap-x-5">
                {onPublishPreset && <button type="button" className={LINK_BUTTON} disabled={busy} data-testid={`visual-preset-publish-${preset.id}`} onClick={() => onPublishPreset(preset)}>{t("ui.sharedPresetPublish")}</button>}
                <button type="button" className={LINK_BUTTON} disabled={busy} onClick={() => transfer.exportVisual(preset)}>{t("ui.presetFileExportOne")}</button>
                <button type="button" className={DANGER_LINK} disabled={locked} onClick={() => void mutate("DELETE", { id: preset.id, shape })}>{t("ui.delete")}</button>
              </div>
            )}
          >
            {isPresetActive(preset)
              ? <span className="text-[13px] text-muted">{t("ui.settingsInUse")}</span>
              : <button type="button" className={LINK_BUTTON} disabled={busy} data-testid={`visual-preset-${preset.id}`} aria-label={`${t("ui.communityApply")}: ${preset.name}`} onClick={() => applyPresetOrCustom(preset)}>{t("ui.communityApply")}</button>}
            <IconButton label={t("ui.settingsActionsFor", { name: preset.name })} aria-expanded={open} onClick={() => setOpenActions(open ? null : preset.id)}><MoreHorizontal /></IconButton>
          </Row>
        )
      })}
      <Row
        label={t("ui.settingsSaveLook")}
        hint={presets.length >= MAX_VISUAL_PRESETS ? `${presets.length}/${MAX_VISUAL_PRESETS}` : undefined}
        below={
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (!locked && canSave) void createPreset()
            }}
          >
            <input
              value={name}
              maxLength={40}
              disabled={locked}
              aria-label={t("ui.visualPresetName")}
              placeholder={t("ui.visualPresetName")}
              onChange={(event) => { setName(event.target.value); setUpdateArmed(false) }}
              className="min-h-10 min-w-0 flex-1 basis-48 rounded-xl bg-surface2 px-3.5 text-sm text-foreground"
            />
            <button type="submit" data-testid="visual-preset-create" disabled={locked || !canSave} className={SOFT_BUTTON}>{t("ui.visualPresetSave")}</button>
            {activePersonal && (
              <button type="button" data-testid="visual-preset-update" disabled={locked || !name.trim()} onClick={() => void updatePreset()} className={SOFT_BUTTON}>
                {t(updateArmed ? "ui.visualPresetUpdateConfirm" : "ui.visualPresetUpdate")}
              </button>
            )}
          </form>
        }
      />
      {onPublishPreset && onAuthorNameChange && (
        <Row label={t("ui.sharedPresetAuthorLabel")} hint={t("ui.sharedPresetAuthorHint")}>
          <input
            value={authorName ?? ""}
            maxLength={MAX_AUTHOR_NAME}
            autoComplete="off"
            aria-label={t("ui.sharedPresetAuthorLabel")}
            data-testid="shared-preset-author-input"
            onChange={(event) => onAuthorNameChange(event.target.value)}
            className="min-h-10 w-52 max-w-full rounded-xl bg-surface2 px-3.5 text-sm text-foreground"
          />
        </Row>
      )}
    </Group>
  )
}
