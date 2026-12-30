"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { AlertTriangle, Check, Heart, Pencil, Trash2, Users, X } from "lucide-react"
import { toast } from "sonner"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { usePSelector } from "@/lib/context"
import { ApiError, http } from "@/lib/http"
import { usePreviewDemoMedia } from "@/lib/defaults-preview-media"
import { buildDefaultsPreviewUrlFromEditor } from "@/components/settings/DefaultsPosterPreview"
import { PresetThumbnail } from "@/components/settings/PresetTile"
import { sharedPresetsEndpoint, type SharedPreset } from "@/components/settings/SharedPresetsSection"
import { captureVisualPreset, type VisualPresetShape, type VisualPresetValues } from "@/lib/visual-presets"
import { projectPreset, withTargetExtraCleanup, type ProjectionEditor } from "@/lib/preset-apply-projection"
import { READY_PRESET_ENTRIES, type ReadyPresetLayout } from "@/lib/ready-visual-presets"
import { requestPresetApply } from "@/lib/community-preset-apply"
import { requestSettingsPage } from "@/lib/settings-request"

/** Empty / error / unavailable: centred icon, message and optional action. */
function Notice({ icon: Icon, text, action, onAction, testId, alert }: {
  icon: typeof Users; text: string; action?: string; onAction?: () => void; testId?: string; alert?: boolean
}) {
  return (
    <div className="flex flex-col items-center py-14 text-center" data-testid={testId}>
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-accent-orange/45 bg-gradient-to-b from-accent-orange/[0.18] to-transparent shadow-[0_0_34px_rgb(var(--accent-rgb)/0.25)]">
        <Icon className="h-7 w-7 text-accent-orange" aria-hidden="true" />
      </div>
      <p role={alert ? "alert" : undefined} className="mx-auto max-w-md text-sm text-muted">{text}</p>
      {action && (
        <button type="button" onClick={onAction} className="btn-primary mt-5 h-10 px-5 text-sm cursor-pointer">{action}</button>
      )}
    </div>
  )
}

/** Podium columns from md up: second, first (wider), third. */
const PODIUM_SLOT = ["col-span-2 md:col-span-1 md:order-2", "md:col-span-1 md:order-1", "md:col-span-1 md:order-3"]

/**
 * Community page (MULTI_USER instances): the instance's published presets
 * ranked by likes. Anyone may like others' styles; authors rename or remove
 * their own; "Apply" opens settings on the preset page with the style staged
 * as a reviewable draft (same personal apply path as the preset page).
 */
export function CommunityView() {
  const { t, lang } = useT()
  const ed = usePosterEditor()
  const setSettingsOpen = usePSelector((v) => v.setSettingsOpen)
  const userId = usePSelector((v) => v.currentUserId)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const localConfigToken = usePSelector((v) => v.localConfigToken)
  const [demoMedia] = usePreviewDemoMedia(userId)
  const [shape, setShape] = useState<VisualPresetShape>(ed.editTargetShape === "landscape" ? "landscape" : "portrait")
  const [presets, setPresets] = useState<SharedPreset[] | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(false)
    try {
      const result = await http<{ presets: SharedPreset[] }>(`${sharedPresetsEndpoint}?shape=${shape}`, { signal, retries: 0 })
      if (!signal?.aborted) setPresets(result.presets)
    } catch (err) {
      if (signal?.aborted) return
      if (err instanceof ApiError && [400, 401, 403, 404].includes(err.status)) setUnavailable(true)
      else setError(true)
    }
  }, [shape])

  useEffect(() => {
    const controller = new AbortController()
    setPresets(null)
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  // Built-in ready looks: name/values/flags from the canonical entries.
  const resolve = useCallback((preset: SharedPreset): { name: string; values: VisualPresetValues; ready?: { layout: ReadyPresetLayout } } | null => {
    if (!preset.builtin) return preset.values ? { name: preset.name, values: preset.values } : null
    const entry = READY_PRESET_ENTRIES.find((candidate) => candidate.id === preset.builtin)
    if (!entry) return null
    return { name: t(entry.labelKey), values: entry.desired(shape === "portrait"), ready: { layout: entry.layout } }
  }, [t, shape])

  // Thumbnails = the exact post-apply snapshot (shared projection).
  const live = useMemo(() => ({ ...captureVisualPreset(ed), landscape: ed.landscape }), [ed])
  const thumbUrl = useCallback((values: VisualPresetValues, ready?: { layout: ReadyPresetLayout }): string | null => {
    try {
      const projected = projectPreset(ed as unknown as ProjectionEditor, live, values, shape, !!ready, !!ready, ready?.layout)
      return buildDefaultsPreviewUrlFromEditor(
        { ...ed, ...withTargetExtraCleanup(projected, shape) } as unknown as PosterEditorCtx,
        { tmdbKey, userId, configToken: localConfigToken, lang, demoMedia: demoMedia ?? null, previewShape: shape, previewFamily: null, neutralSample: true, presetOwned: !ready },
      ).url
    } catch {
      return null
    }
  }, [ed, live, shape, tmdbKey, userId, localConfigToken, lang, demoMedia])

  const [likedPulseId, setLikedPulseId] = useState<string | null>(null)
  const mutate = async (id: string, method: "PATCH" | "DELETE", body: unknown, like = false): Promise<boolean> => {
    setBusyId(id)
    try {
      const result = await http<{ presets: SharedPreset[] }>(sharedPresetsEndpoint, {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), retries: 0,
      })
      setPresets(result.presets)
      if (like && result.presets.some((preset) => preset.id === id && preset.likedByMe)) setLikedPulseId(id)
      return true
    } catch {
      toast.error(t("ui.sharedPresetsError"))
      return false
    } finally { setBusyId(null) }
  }

  const saveRename = async () => {
    if (!renaming) return
    const name = renaming.name.trim()
    if (!name) return
    if (await mutate(renaming.id, "PATCH", { id: renaming.id, name })) setRenaming(null)
  }

  const apply = (preset: SharedPreset) => {
    const resolved = resolve(preset)
    if (!resolved) return
    ed.setEditTargetShape(preset.shape)
    requestPresetApply({
      id: preset.builtin ?? preset.id, name: resolved.name, shape: preset.shape, values: resolved.values,
      ...(resolved.ready ? { ready: resolved.ready } : null),
    })
    requestSettingsPage("preset")
    setSettingsOpen(true)
  }

  const openPresetPage = () => { requestSettingsPage("preset"); setSettingsOpen(true) }
  const landscape = shape === "landscape"
  const ranked = (presets ?? []).flatMap((preset) => {
    const resolved = resolve(preset)
    return resolved ? [{ preset, resolved }] : []
  })

  const card = ({ preset, resolved }: (typeof ranked)[number], index: number) => {
    const thumb = thumbUrl(resolved.values, resolved.ready)
    const busy = busyId === preset.id
    const isRenaming = renaming?.id === preset.id
    const podium = index < 3
    const first = index === 0
    return (
      <li key={preset.id} data-testid={`community-preset-${preset.id}`}
        className={`group flex min-w-0 flex-col ${podium ? (landscape && !first ? `${PODIUM_SLOT[index]} col-span-2` : PODIUM_SLOT[index]) : ""}`}>
        {/* One preview per style: the glow is a blurred copy of that same image. */}
        <span aria-hidden="true" className={`relative isolate block rounded-2xl bg-zinc-950/80 ${landscape ? "aspect-video w-full" : first ? "aspect-[2/3] w-3/5 self-center md:w-full" : "aspect-[2/3] w-full"}`}>
          {thumb ? (
            <PresetThumbnail url={thumb}
              glowClassName={`pointer-events-none absolute inset-0 -z-10 h-full w-full scale-105 object-cover blur-[44px] saturate-[1.8] transition-opacity duration-300 ${podium ? "opacity-50" : "opacity-0 group-hover:opacity-55 group-focus-within:opacity-55"}`}
              className="h-full w-full rounded-2xl object-cover shadow-2xl shadow-black/50 transition-transform duration-300 group-hover:-translate-y-1.5 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0" />
          ) : null}
        </span>

        {isRenaming ? (
          <form className="mt-4 flex min-h-11 items-center gap-1" onSubmit={(event) => { event.preventDefault(); void saveRename() }}>
            <input autoFocus value={renaming.name} maxLength={40} disabled={busy}
              aria-label={t("ui.visualPresetName")}
              data-testid={`community-rename-input-${preset.id}`}
              onChange={(event) => setRenaming({ id: preset.id, name: event.target.value })}
              onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); setRenaming(null) } }}
              className="min-w-0 flex-1 h-9 rounded-lg bg-surface2/60 border border-white/10 px-2 text-xs text-zinc-200 outline-none focus:border-accent-orange/50" />
            <button type="submit" disabled={busy || !renaming.name.trim()} aria-label={t("ui.communityRenameSave")} className="h-9 w-9 flex items-center justify-center rounded-lg text-accent-orange hover:bg-white/[0.06] cursor-pointer disabled:opacity-50">
              <Check className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => setRenaming(null)} aria-label={t("ui.cancel")} className="h-9 w-9 flex items-center justify-center rounded-lg text-zinc-400 hover:bg-white/[0.06] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <div className="mt-4 flex min-h-11 min-w-0 items-center gap-2.5">
            <span className={`shrink-0 font-extrabold leading-none tracking-tighter tabular-nums ${first ? "text-5xl text-accent-orange" : podium ? "text-3xl text-accent-orange" : "text-lg text-muted"}`}>
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={`truncate font-bold leading-tight tracking-tight text-foreground ${first ? "text-2xl" : "text-base"}`} title={resolved.name}>{resolved.name}</p>
              {(preset.mine || preset.builtin || preset.authorName) && (
                <p className="mt-0.5 flex items-center gap-1 text-xs">
                  {preset.mine && <span className="text-accent-orange">{t("ui.sharedPresetMine")}</span>}
                  {preset.authorName && <span className="truncate text-muted">{t("ui.sharedPresetBy", { name: preset.authorName })}</span>}
                  {preset.builtin && (
                    <span className="text-muted" data-testid={`community-builtin-${preset.id}`}>{t("ui.communityBuiltin")}</span>
                  )}
                </p>
              )}
            </div>
            {preset.mine && (
              <button type="button" disabled={busy} aria-label={`${t("ui.communityRename")} ${resolved.name}`} title={t("ui.communityRename")}
                data-testid={`community-rename-${preset.id}`}
                onClick={() => setRenaming({ id: preset.id, name: preset.name })}
                className="h-8 w-8 shrink-0 flex items-center justify-center rounded-lg text-zinc-500 hover:text-accent-orange hover:bg-white/[0.06] cursor-pointer disabled:opacity-50">
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            {preset.canRemove && (
              <button type="button" disabled={busy} aria-label={`${t("ui.sharedPresetUnpublish")} ${resolved.name}`} title={t("ui.sharedPresetUnpublish")}
                data-testid={`community-remove-${preset.id}`}
                onClick={() => void mutate(preset.id, "DELETE", { id: preset.id })}
                className="h-8 w-8 shrink-0 flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-300 hover:bg-red-950/60 cursor-pointer disabled:opacity-50">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        <div className="mt-3 flex items-stretch gap-2">
          <button type="button" disabled={busy || preset.mine}
            aria-pressed={preset.likedByMe}
            aria-label={`${t(preset.likedByMe ? "ui.communityUnlike" : "ui.communityLike")} ${resolved.name}`}
            title={preset.mine ? t("ui.communityOwnLike") : t(preset.likedByMe ? "ui.communityUnlike" : "ui.communityLike")}
            data-testid={`community-like-${preset.id}`}
            onClick={() => void mutate(preset.id, "PATCH", { id: preset.id, like: !preset.likedByMe }, !preset.likedByMe)}
            className={`shrink-0 flex h-11 items-center gap-1.5 rounded-full px-3 sm:px-3.5 text-sm font-semibold tabular-nums transition-colors cursor-pointer active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100 ${preset.likedByMe ? "bg-rose-500/20 text-rose-300" : "bg-white/[0.09] text-foreground hover:text-rose-300 disabled:hover:text-foreground"}`}>
            <Heart
              className={`w-4 h-4 ${preset.likedByMe ? "fill-current" : ""} ${preset.likedByMe && likedPulseId === preset.id ? "community-like-pop" : ""}`}
              onAnimationEnd={() => setLikedPulseId((id) => id === preset.id ? null : id)}
              aria-hidden="true"
            />{preset.likeCount}
          </button>
          <button type="button" disabled={busy} onClick={() => apply(preset)}
            data-testid={`community-apply-${preset.id}`}
            className={`h-11 min-w-0 flex-1 rounded-full px-3 text-sm font-bold transition-colors cursor-pointer disabled:opacity-50 focus-visible:bg-foreground focus-visible:text-background ${first ? "bg-foreground text-background" : "bg-white/[0.09] text-foreground group-hover:bg-foreground group-hover:text-background"}`}>
            <span className="block truncate">{t("ui.communityApply")}</span>
          </button>
        </div>
      </li>
    )
  }

  return (
    <div className="pt-4 animate-fade-scale-in">
      <section className="max-w-6xl mx-auto px-5 mb-8" aria-labelledby="community-title">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 id="community-title" className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">{t("ui.communityTitle")}</h1>
            <p className="text-sm text-muted mt-2">{t("ui.communitySubtitle")}</p>
          </div>
          <div role="group" aria-label={t("ui.communityFormat")} className="flex self-start md:self-auto rounded-full border border-white/10 p-1">
            {(["portrait", "landscape"] as const).map((option) => (
              <button key={option} type="button" aria-pressed={shape === option} onClick={() => setShape(option)}
                data-testid={`community-shape-${option}`}
                className={`min-h-[40px] px-4 rounded-full text-xs font-semibold cursor-pointer transition-colors ${shape === option ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}>
                {t(option === "landscape" ? "ui.posterShapeLandscape" : "ui.posterShapePortrait")}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-5 pb-28 md:pb-10" data-testid="community-view">
        {unavailable ? (
          <Notice icon={Users} text={t("ui.communityUnavailable")} testId="community-unavailable" />
        ) : error ? (
          <Notice icon={AlertTriangle} text={t("ui.sharedPresetsError")} action={t("ui.retry")} onAction={() => void load()} alert />
        ) : presets === null ? (
          <div role="status" aria-label={t("ui.loading")} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="animate-pulse">
                <div className={`rounded-2xl bg-white/[0.06] ${landscape ? "aspect-video" : "aspect-[2/3]"}`} />
                <div className="mt-4 h-11 rounded-lg bg-white/[0.04]" />
                <div className="mt-3 h-11 rounded-full bg-white/[0.04]" />
              </div>
            ))}
          </div>
        ) : presets.length === 0 ? (
          <Notice icon={Users} text={t("ui.communityEmpty")} action={t("ui.settingsTabPreset")} testId="community-empty" onAction={openPresetPage} />
        ) : (
          <div data-testid="community-ranking">
            <ol className={`mx-auto grid grid-cols-2 items-end gap-x-3.5 gap-y-8 md:grid-cols-[1fr_1.3fr_1fr] md:gap-x-5 ${landscape ? "max-w-5xl" : "max-w-3xl"}`}>
              {ranked.slice(0, 3).map(card)}
            </ol>
            <ol start={4} className={`mt-10 md:mt-14 grid gap-x-3.5 gap-y-7 md:gap-x-5 ${landscape ? "grid-cols-1 md:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]" : "grid-cols-2 md:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]"}`}>
              {ranked.slice(3).map((item, index) => card(item, index + 3))}
              <li className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/20 p-5 text-center">
                <h2 className="text-lg font-bold text-foreground">{t("ui.communityPublishTitle")}</h2>
                <p className="max-w-[24ch] text-sm text-muted">{t("ui.communityPublishText")}</p>
                <button type="button" onClick={openPresetPage} data-testid="community-publish"
                  className="min-h-11 rounded-full bg-white/[0.09] px-4 text-sm font-bold text-foreground cursor-pointer hover:bg-foreground hover:text-background">
                  {t("ui.communityPublishAction")}
                </button>
              </li>
            </ol>
          </div>
        )}
      </section>
    </div>
  )
}
