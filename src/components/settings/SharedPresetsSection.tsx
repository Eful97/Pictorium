"use client"

import { useCallback, useEffect, useState } from "react"
import { Heart, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { useT } from "@/lib/contexts/TranslationContext"
import { ApiError, http } from "@/lib/http"
import { PresetTile, presetGrid } from "@/components/settings/PresetTile"
import { Group, LINK_BUTTON, Row } from "@/components/settings/SettingsRows"
import { usePresetStaging } from "@/lib/preset-staging"
import type { VisualPresetShape, VisualPresetValues } from "@/lib/visual-presets"

export const sharedPresetsEndpoint = "/api/defaults/presets/shared"

/** Mirrors the server cap (shared-preset-store.ts); duplicated to keep server code out of the client bundle. */
export const MAX_AUTHOR_NAME = 24

export interface SharedPreset {
  id: string
  name: string
  /** Credit chosen by the author; null = anonymous. */
  authorName: string | null
  shape: VisualPresetShape
  /** null for built-in ready looks (`builtin` = ready-look id). */
  values: VisualPresetValues | null
  builtin?: string
  mine: boolean
  canRemove: boolean
  likeCount: number
  likedByMe: boolean
}

/**
 * Instance gallery (MULTI_USER only): presets published by this instance's
 * users. Click applies (same path as a personal preset); the author (or an
 * admin, moderation) can unpublish. Hidden when the server refuses the caller.
 */
export function SharedPresetsSection({ shape, refreshKey, limit, onSeeAll, thumbnailFor, onApply }: {
  /** Title toggles the list, closed by default (preset page). */
  shape: VisualPresetShape
  /** Bumped by the parent after a publish so the list reloads. */
  refreshKey: number
  /** Show only the top N of the ranking (server order: most liked first). */
  limit?: number
  /** "See all" link to the community page. */
  onSeeAll?: () => void
  thumbnailFor: (values: VisualPresetValues) => string | null
  onApply: (preset: SharedPreset) => void
}) {
  const { t } = useT()
  const [presets, setPresets] = useState<SharedPreset[] | null>(null)
  const [hidden, setHidden] = useState(false)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(false)
    try {
      const result = await http<{ presets: SharedPreset[] }>(`${sharedPresetsEndpoint}?shape=${shape}`, { signal, retries: 0 })
      // Built-in ready looks already have their own grid on this page.
      if (!signal?.aborted) setPresets(result.presets.filter((preset) => !preset.builtin))
    } catch (err) {
      if (signal?.aborted) return
      if (err instanceof ApiError && [400, 401, 403, 404].includes(err.status)) setHidden(true)
      else setError(true)
    }
  }, [shape])

  useEffect(() => {
    const controller = new AbortController()
    setPresets(null)
    void load(controller.signal)
    return () => controller.abort()
  }, [load, refreshKey])

  // Settings panel: unpublish is queued (applied on Save) and hidden meanwhile.
  const staging = usePresetStaging()
  const unpublishedIds = new Set((staging?.ops ?? []).flatMap((op) => (op.kind === "unpublish" ? [op.id] : [])))

  const unpublish = async (preset: SharedPreset) => {
    if (staging) {
      staging.enqueue({ kind: "unpublish", id: preset.id })
      return
    }
    setBusy(true)
    try {
      const result = await http<{ presets: SharedPreset[] }>(sharedPresetsEndpoint, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: preset.id }), retries: 0,
      })
      setPresets(result.presets.filter((entry) => !entry.builtin))
    } catch {
      toast.error(t("ui.sharedPresetsError"))
    } finally { setBusy(false) }
  }

  if (hidden) return null
  const shown = presets === null ? null : presets.filter((preset) => !unpublishedIds.has(preset.id))

  return (
    <Group
      data-testid="shared-presets-section"
      title={t("ui.sharedPresetsTitle")}
      note={t("ui.sharedPresetsHint")}
      action={onSeeAll && <button type="button" className={LINK_BUTTON} onClick={onSeeAll} data-testid="shared-presets-see-all">{t("ui.communitySeeAll")}</button>}
    >
      {error ? (
        <Row label={t("ui.sharedPresetsError")}>
          <button type="button" className={LINK_BUTTON} onClick={() => void load()}>{t("ui.retry")}</button>
        </Row>
      ) : shown === null ? <p role="status" className="py-3 text-[13px] text-muted">{t("ui.loading")}</p> : shown.length === 0 ? (
        <p className="py-3 text-[13px] text-muted">{t("ui.sharedPresetsEmpty")}</p>
      ) : (
        <div className={presetGrid(shape)} data-testid="shared-presets-gallery">
          {(limit ? shown.slice(0, limit) : shown).map((preset) => (
            <div key={preset.id} className="relative min-w-0">
              <PresetTile
                testId={`shared-preset-${preset.id}`}
                name={preset.name}
                url={preset.values ? thumbnailFor(preset.values) : null}
                shape={shape}
                disabled={busy}
                onPick={() => onApply(preset)}
                sub={
                  <span className="flex items-center justify-between gap-2 text-muted">
                    <span className="truncate">{preset.mine ? t("ui.sharedPresetMine") : preset.authorName && t("ui.sharedPresetBy", { name: preset.authorName })}</span>
                    <span className="flex shrink-0 items-center gap-1" aria-label={`${preset.likeCount} ${t("ui.communityLikes")}`}><Heart className="h-3 w-3" aria-hidden="true" />{preset.likeCount}</span>
                  </span>
                }
              />
              {preset.canRemove && (
                <button
                  type="button"
                  disabled={busy}
                  data-testid={`shared-preset-unpublish-${preset.id}`}
                  aria-label={`${t("ui.sharedPresetUnpublish")} ${preset.name}`}
                  title={`${t("ui.sharedPresetUnpublish")} ${preset.name}`}
                  onClick={() => void unpublish(preset)}
                  className="absolute end-1 top-1 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white hover:bg-danger focus-visible:outline-2 focus-visible:outline-accent-orange disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Group>
  )
}
