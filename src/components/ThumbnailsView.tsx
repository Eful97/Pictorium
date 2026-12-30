"use client"

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, ImageIcon, MoreHorizontal, Pencil, Search, Trash2 } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { http, userFetch } from "@/lib/http"
import { posterUrl } from "@/lib/utils"
import { RENDER_VERSION } from "@/lib/render-version"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import {
  clampThumbnailBadgeOffset,
  clampThumbnailBadgeScale,
  sanitizeThumbnailBadgeAnchor,
  sanitizeThumbnailBadgeStyle,
  sanitizeThumbnailVoteSource,
} from "@/components/settings/thumbnail-preview"
import { toSearchResult } from "@/lib/types"
import type { Mapping } from "@/lib/types"
import { ThumbnailRotationSelector } from "@/components/settings/ThumbnailRotationSelector"
import { ConfirmDialog } from "@/components/ConfirmDialog"
import { ListSearch, SelectModeButton, SelectionBar } from "@/components/ListToolbar"
import { fadeOnLoad, exitRef } from "@/lib/motion"

/**
 * Top-level Miniature zone ("Miniature episodi").
 *
 * Lists ONLY TV titles that own a thumbnail customization
 * (`episodeThumbnailStills` or a per-title `thumbnailRotation` override) as an
 * accordion: the first series starts open, the others as closed rows; one
 * at a time can be opened (composed preview of the selected episode, rotation
 * tri-state, chosen episodes by season). Only the open series asks for a
 * composed preview.
 * There is deliberately NO poster editing here: every write is the
 * thumbnail-only PATCH, which never touches poster fields, `mv` or poster
 * caches. Deleting strips the two thumbnail keys only (the mapping is removed
 * only when it never had any poster data — see the PATCH route).
 */

interface StillEntry {
  readonly season: number
  readonly episode: number
  readonly still: string
}

function stillEntries(stills: Record<string, string> | null | undefined): StillEntry[] {
  if (!stills) return []
  const out: StillEntry[] = []
  for (const [key, still] of Object.entries(stills)) {
    const match = /^(\d+):(\d+)$/.exec(key)
    if (!match) continue
    out.push({ season: Number(match[1]), episode: Number(match[2]), still })
  }
  return out.sort((a, b) => a.season - b.season || a.episode - b.episode)
}

function hasThumbnailCustomization(mapping: Mapping): boolean {
  const stills = mapping.episodeThumbnailStills
  const hasStills = !!stills && Object.keys(stills).length > 0
  return hasStills || typeof mapping.thumbnailRotation === "boolean"
}

const keyOf = (mapping: Mapping) => `${mapping.mediaType}:${mapping.tmdbId}`

// Episode titles: one request per series and order for the whole session.
const namesCache = new Map<string, Promise<Record<string, string>>>()

function loadEpisodeNames(mapping: Mapping, lang: string | null | undefined, tmdbKey: string | null | undefined): Promise<Record<string, string>> {
  const params = new URLSearchParams({ tmdbId: String(mapping.tmdbId), lang: lang || "it-IT" })
  if (mapping.episodeGroupId) params.set("episodeGroupId", mapping.episodeGroupId)
  const cacheKey = params.toString()
  const hit = namesCache.get(cacheKey)
  if (hit) return hit
  const request = userFetch(`/api/preview/episodes?${cacheKey}`, { headers: tmdbKey ? { "x-api-key": tmdbKey } : undefined })
    .then((res) => res.json())
    .then((data): Record<string, string> => {
      const names: Record<string, string> = {}
      for (const video of Array.isArray(data?.videos) ? data.videos : []) names[`${video.season}:${video.episode}`] = video.name
      return names
    })
    .catch(() => {
      namesCache.delete(cacheKey)
      return {}
    })
  namesCache.set(cacheKey, request)
  return request
}

interface CardProps {
  mapping: Mapping
  idx: number
  currentUserId: string | null | undefined
  tmdbKey: string | null | undefined
  lang: string | null | undefined
  /** Editor Miniature choices (bstyle/anchor/ox/oy/bscale/source/blur) as a query string. */
  visualQuery: string
  open: boolean
  selectMode: boolean
  isSelected: boolean
  onToggleOpen: (key: string) => void
  onToggleSelect: (key: string) => void
  onOpen: (mapping: Mapping) => void
  onDelete: (mapping: Mapping) => void
  onRotation: (mapping: Mapping, value: boolean | null) => void
  onReset: (mapping: Mapping, stillKey: string) => void
}

/** The open series: preview of the selected episode and the chosen episodes. */
function SeriesPanel({ mapping, currentUserId, tmdbKey, lang, visualQuery, onToggleOpen, onOpen, onDelete, onRotation, onReset }: CardProps) {
  const { t } = useT()
  const [menuOpen, setMenuOpen] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const down = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false) }
    document.addEventListener("mousedown", down)
    document.addEventListener("keydown", esc)
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", esc) }
  }, [menuOpen])

  useEffect(() => {
    let active = true
    void loadEpisodeNames(mapping, lang, tmdbKey).then((value) => { if (active) setNames(value) })
    return () => { active = false }
  }, [mapping, lang, tmdbKey])

  const entries = stillEntries(mapping.episodeThumbnailStills)
  const current = entries.find((entry) => `${entry.season}:${entry.episode}` === picked) ?? entries[0]
  const currentKey = current ? `${current.season}:${current.episode}` : null
  const params = new URLSearchParams({ rv: RENDER_VERSION, w: "480", badges: "vote" })
  if (current) params.set("still", current.still)
  if (currentUserId) params.set("u", currentUserId)
  // Explicit visual params (WYSIWYG with the editor/settings preview): absent
  // ones would fall back to the server-saved space defaults, which can lag the
  // editor's local choice (e.g. `vetro` selected but rendered as `pill`).
  const previewUrl = `/api/thumbnail/tv/${mapping.tmdbId}/season/${current?.season ?? 1}/episode/${current?.episode ?? 1}?${params.toString()}&${visualQuery}`
  const rotation = typeof mapping.thumbnailRotation === "boolean" ? mapping.thumbnailRotation : null
  const seasons = [...new Set(entries.map((entry) => entry.season))]
  const itemCls = "w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs text-left text-zinc-200 hover:bg-white/[0.07] transition-colors cursor-pointer"

  return (
    <div className="flex flex-col gap-4 p-3.5 sm:p-6 lg:flex-row lg:gap-7" data-testid="thumbnail-zone-details">
      <div className="contents lg:flex lg:w-[52%] lg:shrink-0 lg:flex-col lg:gap-4">
        <div className="order-2 lg:order-none">
          <div className="aspect-video overflow-hidden rounded-xl bg-black/40">
            {/* eslint-disable-next-line @next/next/no-img-element -- composed dynamic PNG endpoint, not a static optimizable asset */}
            <img key={previewUrl} src={previewUrl} alt="" decoding="async" draggable={false}
              onError={(e) => { (e.target as HTMLImageElement).style.visibility = "hidden" }}
              className="h-full w-full object-cover" />
          </div>
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              {current && (
                <>
                  <p className="truncate text-base font-bold text-foreground">{names[currentKey!] || t("ui.thumbListEpisode", { season: current.season, episode: current.episode })}</p>
                  {names[currentKey!] && <p className="text-[13px] text-muted">{t("ui.thumbListEpisode", { season: current.season, episode: current.episode })}</p>}
                </>
              )}
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
              {currentKey && (
                <button type="button" onClick={() => onReset(mapping, currentKey)} data-testid="thumbnail-zone-reset"
                  className="h-10 flex-1 sm:flex-none whitespace-nowrap rounded-xl border border-white/15 px-2 sm:px-3.5 text-xs sm:text-[13px] font-semibold text-foreground hover:bg-white/[0.07] cursor-pointer">
                  {t("ui.thumbListReset")}
                </button>
              )}
              <button type="button" onClick={() => onOpen(mapping)} data-testid="thumbnail-zone-change"
                className="h-10 flex-1 sm:flex-none whitespace-nowrap rounded-xl bg-accent-orange-strong px-2 sm:px-3.5 text-xs sm:text-[13px] font-semibold text-white hover:bg-accent-orange-strong/90 cursor-pointer">
                {t("ui.thumbListChange")}
              </button>
            </div>
          </div>
        </div>
        <div className="order-4 lg:order-none">
          <ThumbnailRotationSelector value={rotation} onChange={(value) => onRotation(mapping, value)} />
        </div>
      </div>

      <div className="contents lg:flex lg:min-w-0 lg:flex-1 lg:flex-col lg:gap-4">
        <div className="order-1 flex items-start justify-between gap-3 lg:order-none">
          <div className="min-w-0">
            <h2 className="truncate text-xl sm:text-2xl font-bold tracking-tight text-foreground">{mapping.title}</h2>
            <p className="text-sm text-muted">{t("ui.thumbListCount", { count: entries.length })}</p>
          </div>
          <div className="flex shrink-0 gap-2">
          <button type="button" onClick={() => onToggleOpen(keyOf(mapping))} aria-expanded aria-label={`${t("ui.details")}: ${mapping.title}`}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 text-foreground hover:bg-white/[0.07] cursor-pointer">
            <ChevronDown className="w-4 h-4 rotate-180" aria-hidden="true" />
          </button>
          <div ref={menuRef} className="relative">
            <button type="button" aria-label={`${t("ui.moreActions")}: ${mapping.title}`} aria-haspopup="menu" aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 text-foreground hover:bg-white/[0.07] cursor-pointer">
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {menuOpen && (
              <div ref={exitRef} role="menu" className="absolute right-0 top-full z-30 mt-1.5 w-48 rounded-xl p-1 bg-zinc-900/95 backdrop-blur-xl border border-white/10 shadow-xl shadow-black/60 animate-fade-scale-in origin-top-right">
                <button type="button" role="menuitem" className={itemCls} data-testid="thumbnail-zone-edit" onClick={() => { setMenuOpen(false); onOpen(mapping) }}>
                  <Pencil className="w-3.5 h-3.5 text-zinc-400" />{t("ui.thumbnailsZoneEdit")}
                </button>
                <div className="h-px bg-white/[0.07] my-1" />
                <button type="button" role="menuitem" className={`${itemCls} !text-red-300 hover:!bg-red-500/15`} data-testid="thumbnail-zone-delete-row"
                  onClick={() => { setMenuOpen(false); onDelete(mapping) }}>
                  <Trash2 className="w-3.5 h-3.5" />{t("ui.delete")}
                </button>
              </div>
            )}
          </div>
          </div>
        </div>

        {entries.length > 0 && (
          <div className="order-3 flex flex-col gap-3.5 lg:order-none" data-testid="thumbnail-zone-episodes">
            {seasons.map((season) => {
              const chosen = entries.filter((entry) => entry.season === season)
              return (
                <div key={season}>
                  <div className="mb-2 flex justify-between gap-3 text-[13px]">
                    <p className="font-bold text-foreground">{t("ui.thumbListSeason", { season })}</p>
                    <p className="text-muted">{t("ui.episodesCount", { count: chosen.length })}</p>
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                    {chosen.map((entry) => {
                      const id = `${entry.season}:${entry.episode}`
                      return (
                        <button key={id} type="button" aria-pressed={id === currentKey} onClick={() => setPicked(id)}
                          aria-label={t("ui.thumbListEpisode", { season: entry.season, episode: entry.episode })}
                          className={`relative aspect-video overflow-hidden rounded-lg bg-black/40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange ${id === currentKey ? "ring-2 ring-accent-orange" : ""}`}>
                          {/* eslint-disable-next-line @next/next/no-img-element -- TMDB dynamic URL */}
                          <img {...fadeOnLoad} src={posterUrl(entry.still, "w300")} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                          <span className="absolute bottom-1 left-1.5 text-[11px] font-bold text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.9)]">{entry.episode}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

const ThumbnailCard = React.memo(function ThumbnailCard(props: CardProps) {
  const { mapping, idx, open, selectMode, isSelected, onToggleOpen, onToggleSelect } = props
  const { t } = useT()
  const key = keyOf(mapping)
  const entries = stillEntries(mapping.episodeThumbnailStills)
  const rotation = typeof mapping.thumbnailRotation === "boolean" ? mapping.thumbnailRotation : null
  const summary = [
    t("ui.thumbListCount", { count: entries.length }),
    ...(rotation === null ? [] : [t(rotation ? "ui.thumbListRotationOn" : "ui.thumbListRotationOff")]),
  ].join(" · ")

  return (
    <li
      data-testid="thumbnail-zone-row"
      className={`surface-card min-w-0 rounded-2xl border ${selectMode && isSelected ? "border-accent-orange/70 ring-2 ring-accent-orange/60" : "border-white/10"} ${idx < 12 ? "animate-stagger-in" : ""}`}
      style={idx < 12 ? { animationDelay: `${Math.min(idx * 30, 300)}ms` } : undefined}
    >
      {open && !selectMode ? (
        <SeriesPanel {...props} />
      ) : (
        <button
          type="button"
          onClick={() => (selectMode ? onToggleSelect(key) : onToggleOpen(key))}
          aria-label={selectMode ? `${t("ui.selectAll")}: ${mapping.title}` : `${t("ui.details")}: ${mapping.title}`}
          aria-pressed={selectMode ? isSelected : undefined}
          aria-expanded={selectMode ? undefined : false}
          className="flex w-full items-center gap-3 rounded-2xl p-3.5 sm:px-5 text-left cursor-pointer hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"
        >
          {selectMode && (
            <span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${isSelected ? "border-accent-orange bg-accent-orange" : "border-white/40"}`}>
              {isSelected && <Check className="w-3.5 h-3.5 text-white" />}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 sm:line-clamp-1 text-base font-bold leading-snug text-foreground">{mapping.title}</span>
            <span className="block text-[13px] text-muted">{summary}</span>
          </span>
          <span className="flex shrink-0 gap-1.5" aria-hidden="true">
            {entries.slice(0, 6).map((entry, index) => (
              // eslint-disable-next-line @next/next/no-img-element -- TMDB dynamic URL
              <img key={`${entry.season}:${entry.episode}`} {...fadeOnLoad} src={posterUrl(entry.still, "w185")} alt="" loading="lazy" decoding="async"
                className={`h-[45px] w-20 sm:h-[54px] sm:w-24 rounded-md bg-black/40 object-cover ${index === 0 ? "" : index < 3 ? "hidden md:block" : "hidden xl:block"}`} />
            ))}
          </span>
          {!selectMode && <ChevronDown className="w-4 h-4 shrink-0 text-muted" aria-hidden="true" />}
        </button>
      )}
    </li>
  )
})

export function ThumbnailsView() {
  const mappings = usePSelector((v) => v.allMappings)
  const currentUserId = usePSelector((v) => v.currentUserId)
  const loadMappings = usePSelector((v) => v.loadMappings)
  const navigateToPoster = usePSelector((v) => v.navigateToPoster)
  const lang = usePSelector((v) => v.lang)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const router = usePSelector((v) => v.router)
  const ed = usePosterEditor()
  const visualQuery = useMemo(() => {
    const q = new URLSearchParams({
      bstyle: sanitizeThumbnailBadgeStyle(ed.thumbnailBadgeStyle),
      anchor: sanitizeThumbnailBadgeAnchor(ed.thumbnailBadgeAnchor),
      ox: String(clampThumbnailBadgeOffset(ed.thumbnailBadgeOffsetX)),
      oy: String(clampThumbnailBadgeOffset(ed.thumbnailBadgeOffsetY)),
      bscale: String(clampThumbnailBadgeScale(ed.thumbnailBadgeScale)),
      source: sanitizeThumbnailVoteSource(ed.thumbnailVoteSource),
    })
    if (ed.thumbnailBlurEnabled === true) q.set("blur", "1")
    if (ed.defaultThumbnailStackFrame) q.set("vfr", ed.defaultThumbnailStackFrame)
    q.set("tlayout", ed.defaultThumbnailLayout)
    return q.toString()
  }, [ed.defaultThumbnailLayout, ed.defaultThumbnailStackFrame, ed.thumbnailBadgeStyle, ed.thumbnailBadgeAnchor, ed.thumbnailBadgeOffsetX, ed.thumbnailBadgeOffsetY, ed.thumbnailBadgeScale, ed.thumbnailVoteSource, ed.thumbnailBlurEnabled])
  const { t } = useT()
  const [filter, setFilter] = useState("")
  const [selectMode, setSelectMode] = useState(false)
  // Selection is by mapping key and SURVIVES filtering: the user can search,
  // select across several searches, then delete once. The toolbar count is
  // always the real selection size (never "visible selected").
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<Mapping | null>(null)
  // At most one series is open. `undefined` = untouched: the first one is open.
  const [openKey, setOpenKey] = useState<string | null | undefined>(undefined)
  const [deleting, setDeleting] = useState(false)

  const rows = useMemo(
    () =>
      mappings
        .filter((mapping) => mapping.mediaType === "tv" && hasThumbnailCustomization(mapping))
        .slice()
        .sort((a, b) => a.title.localeCompare(b.title, lang || undefined)),
    [mappings, lang],
  )

  const query = filter.trim().toLocaleLowerCase(lang || undefined)
  const visible = useMemo(
    () => (query ? rows.filter((mapping) => mapping.title.toLocaleLowerCase(lang || undefined).includes(query)) : rows),
    [rows, query, lang],
  )

  const visibleKeys = visible.map(keyOf)
  const shownKey = openKey === undefined ? visibleKeys[0] ?? null : openKey
  const selectedVisible = visibleKeys.filter((key) => selected.has(key))
  const allVisibleSelected = visibleKeys.length > 0 && selectedVisible.length === visibleKeys.length
  const someVisibleSelected = selectedVisible.length > 0 && !allVisibleSelected

  const toggleSelected = useCallback((key: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const toggleOpen = useCallback((key: string) => setOpenKey(shownKey === key ? null : key), [shownKey])

  const toggleSelectAllVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      const remove = visibleKeys.every((key) => next.has(key))
      for (const key of visibleKeys) {
        if (remove) next.delete(key)
        else next.add(key)
      }
      return next
    })
  }

  const setRotation = useCallback(
    async (mapping: Mapping, value: boolean | null) => {
      try {
        await http(`/api/mappings/${mapping.mediaType}:${mapping.tmdbId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ thumbnailRotation: value }),
        })
        await loadMappings()
      } catch {
        import("sonner").then(({ toast }) => toast.error(t("ui.saveError")))
      }
    },
    [loadMappings, t],
  )

  const openStudio = useCallback(
    (mapping: Mapping) => {
      navigateToPoster(
        toSearchResult({
          id: mapping.tmdbId,
          media_type: mapping.mediaType,
          title: mapping.title,
          name: mapping.title,
          poster_path: mapping.posterPath,
        }),
        "thumbnails",
      )
    },
    [navigateToPoster],
  )

  const stripThumbnails = useCallback(
    async (targets: Mapping[]): Promise<number> => {
      const results = await Promise.allSettled(
        targets.map((mapping) =>
          http(`/api/mappings/${mapping.mediaType}:${mapping.tmdbId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ episodeThumbnailStills: null, thumbnailRotation: null }),
          }),
        ),
      )
      const succeeded = targets.filter((_, index) => results[index].status === "fulfilled").map(keyOf)
      if (succeeded.length > 0) {
        setSelected((prev) => {
          const next = new Set(prev)
          for (const key of succeeded) next.delete(key)
          return next
        })
        await loadMappings()
      }
      return results.filter((result) => result.status === "rejected").length
    },
    [loadMappings],
  )

  const runDelete = useCallback(
    async (targets: Mapping[]) => {
      if (targets.length === 0) return
      setDeleting(true)
      try {
        const failed = await stripThumbnails(targets)
        if (failed > 0) import("sonner").then(({ toast }) => toast.error(t("ui.deleteFailed", { count: failed })))
      } finally {
        setDeleting(false)
      }
    },
    [stripThumbnails, t],
  )

  const onRotation = useCallback((mapping: Mapping, value: boolean | null) => { void setRotation(mapping, value) }, [setRotation])

  // "Back to default" = drop that one episode from the saved map.
  const resetStill = useCallback(
    async (mapping: Mapping, stillKey: string) => {
      const next = { ...(mapping.episodeThumbnailStills ?? {}) }
      delete next[stillKey]
      try {
        await http(`/api/mappings/${keyOf(mapping)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ episodeThumbnailStills: Object.keys(next).length > 0 ? next : null }),
        })
        await loadMappings()
      } catch {
        import("sonner").then(({ toast }) => toast.error(t("ui.saveError")))
      }
    },
    [loadMappings, t],
  )

  const chosenCount = rows.reduce((sum, mapping) => sum + stillEntries(mapping.episodeThumbnailStills).length, 0)

  return (
    <div className="pt-4 animate-fade-scale-in">
      <section className="max-w-6xl mx-auto px-5 mb-6" aria-labelledby="thumbnails-title">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 id="thumbnails-title" className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">{t("ui.episodeThumbnails")}</h1>
            <p className="text-sm text-muted mt-2">
              {rows.length > 0 ? t("ui.thumbListSummary", { images: chosenCount, series: rows.length }) : t("ui.thumbnailsZoneSubtitle")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 md:flex-none">
              <ListSearch value={filter} onChange={setFilter} />
            </div>
            <div className="shrink-0">
              <SelectModeButton
              active={selectMode}
              onToggle={() => { setSelectMode((v) => !v); setSelected(new Set()) }}
              disabled={rows.length === 0}
              testId="thumbnails-select-mode"
            />
            </div>
          </div>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-5 pb-28 md:pb-10">
        {selectMode && rows.length > 0 && (
          <SelectionBar
            count={selected.size}
            allSelected={allVisibleSelected}
            someSelected={someVisibleSelected}
            onToggleAll={toggleSelectAllVisible}
            selectAllDisabled={visible.length === 0}
            countTestId="thumbnails-selected-count"
          >
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={selected.size === 0 || deleting}
              className="h-9 inline-flex items-center gap-1.5 rounded-xl border border-red-400/30 bg-red-500/10 px-3 text-xs font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-40 disabled:cursor-not-allowed"
              data-testid="thumbnails-bulk-delete"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              {t("ui.deleteSelected", { count: selected.size })}
            </button>
          </SelectionBar>
        )}

        {rows.length === 0 ? (
          <div className="text-center py-8 sm:py-14" data-testid="thumbnail-zone-empty">
            <div className="relative h-20 w-[8.5rem] mx-auto mb-7" aria-hidden="true">
              <div className="absolute inset-0 rounded-xl border border-white/10 bg-white/[0.04] rotate-[-8deg]" />
              <div className="absolute inset-0 rounded-xl border border-white/10 bg-white/[0.04] rotate-[8deg]" />
              <div className="absolute inset-0 rounded-xl border border-accent-orange/45 bg-gradient-to-b from-accent-orange/[0.18] to-transparent flex items-center justify-center shadow-[0_0_34px_rgb(var(--accent-rgb)/0.25)]">
                <ImageIcon className="w-7 h-7 text-accent-orange" />
              </div>
            </div>
            <p className="text-sm text-muted max-w-md mx-auto">{t("ui.thumbnailsZoneEmpty")}</p>
            <button
              type="button"
              onClick={() => router.push("edit")}
              className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-accent-orange-strong hover:bg-accent-orange-strong/90 text-white text-sm font-semibold shadow-md active:scale-95 transition cursor-pointer"
            >
              <Search className="w-4 h-4" />
              {t("ui.searchCta")}
            </button>
          </div>
        ) : visible.length === 0 ? (
          <p className="text-sm text-muted text-center py-16" data-testid="thumbnail-zone-no-results">
            {t("ui.noResultsForQuery")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {visible.map((mapping, idx) => {
              const key = keyOf(mapping)
              return (
                <ThumbnailCard
                  key={key}
                  mapping={mapping}
                  idx={idx}
                  currentUserId={currentUserId}
                  tmdbKey={tmdbKey}
                  lang={lang}
                  visualQuery={visualQuery}
                  open={shownKey === key}
                  selectMode={selectMode}
                  isSelected={selected.has(key)}
                  onToggleOpen={toggleOpen}
                  onToggleSelect={toggleSelected}
                  onOpen={openStudio}
                  onDelete={setPendingDelete}
                  onRotation={onRotation}
                  onReset={resetStill}
                />
              )
            })}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={confirmOpen}
        title={t("ui.thumbnailsZoneDeleteTitle")}
        message={t("ui.thumbnailsZoneDeleteMsg")}
        confirmLabel={t("ui.delete")}
        onConfirm={() => {
          setConfirmOpen(false)
          void runDelete(mappings.filter((mapping) => selected.has(keyOf(mapping))))
        }}
        onCancel={() => setConfirmOpen(false)}
      />
      <ConfirmDialog
        open={pendingDelete !== null}
        title={t("ui.thumbnailsZoneDeleteTitle")}
        message={pendingDelete?.title ?? ""}
        confirmLabel={t("ui.delete")}
        onConfirm={() => {
          const target = pendingDelete
          setPendingDelete(null)
          if (target) void runDelete([target])
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  )
}
