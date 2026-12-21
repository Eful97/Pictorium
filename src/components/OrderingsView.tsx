"use client"

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CheckSquare, Database, ListOrdered, Pencil, RotateCcw, Search, Square, Tv } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { http, userFetch } from "@/lib/http"
import { posterUrl } from "@/lib/utils"
import { toSearchResult } from "@/lib/types"
import type { Mapping } from "@/lib/types"
import { ConfirmDialog } from "@/components/ConfirmDialog"
import { ListSearch, SelectModeButton, SelectionBar } from "@/components/ListToolbar"
import { PlotRow } from "@/components/PlotRow"
import { loadFallbackPoster } from "@/lib/fallback-poster"
import { requestPlotTab } from "@/lib/plot-intent"

/**
 * Top-level "Ordinamenti" zone: every TV title with a saved season order
 * (`episodeGroupId`: explicit standard, a TMDB episode group or a TheTVDB
 * order). Automatic ordering (no value) is the default and is not listed.
 *
 * Read-only overview + two actions: open the editor on the seasons tab, or
 * restore the automatic order. The restore is the order-only PATCH, so poster
 * fields, `updatedAt` and poster caches are never touched.
 */

interface GroupItem {
  id: string
  name: string
  group_count: number
  episode_count: number
}

// One request per series for the whole session: rows mount lazily and may
// remount (filter, tab switch) without refetching.
const groupsCache = new Map<number, Promise<GroupItem[]>>()

function loadGroups(tmdbId: number, tmdbKey: string | null | undefined): Promise<GroupItem[]> {
  const hit = groupsCache.get(tmdbId)
  if (hit) return hit
  const request = userFetch(`/api/tmdb/${tmdbId}/episode_groups`, {
    headers: tmdbKey ? { "x-api-key": tmdbKey } : undefined,
  })
    .then((res) => res.json())
    .then((data): GroupItem[] => (Array.isArray(data?.results) ? data.results : []))
    .catch(() => {
      groupsCache.delete(tmdbId)
      return []
    })
  groupsCache.set(tmdbId, request)
  return request
}

interface OrderCounts {
  seasons: number
  episodes: number
}

// Same endpoint and ordering logic as the editor's season preview, so the
// numbers always match what the order really produces (standard, TMDB group or
// TVDB alike). Regular seasons only: specials (season 0) are not counted.
const countsCache = new Map<string, Promise<OrderCounts | null>>()

function loadCounts(
  tmdbId: number,
  groupId: string,
  lang: string | null | undefined,
  tmdbKey: string | null | undefined,
  tvdbKey: string | null | undefined,
): Promise<OrderCounts | null> {
  const cacheKey = `${tmdbId}:${groupId}`
  const hit = countsCache.get(cacheKey)
  if (hit) return hit
  const params = new URLSearchParams({ tmdbId: String(tmdbId), episodeGroupId: groupId, lang: lang || "it-IT" })
  if (tvdbKey) params.set("tvdb_key", tvdbKey)
  const request = userFetch(`/api/preview/episodes?${params.toString()}`, {
    headers: tmdbKey ? { "x-api-key": tmdbKey } : undefined,
  })
    .then((res) => res.json())
    .then((data): OrderCounts | null => {
      const regular: { episodes?: unknown[] }[] = Array.isArray(data?.seasons)
        ? data.seasons.filter((s: { season?: number }) => (s.season ?? 0) > 0)
        : []
      const episodes = regular.reduce((sum, s) => sum + (Array.isArray(s.episodes) ? s.episodes.length : 0), 0)
      if (regular.length === 0 || episodes === 0) { countsCache.delete(cacheKey); return null }
      return { seasons: regular.length, episodes }
    })
    .catch(() => {
      countsCache.delete(cacheKey)
      return null
    })
  countsCache.set(cacheKey, request)
  return request
}

type OrderKind = "standard" | "tvdb" | "tmdb"

function orderKind(groupId: string): OrderKind {
  if (groupId === "standard") return "standard"
  if (groupId === "tvdb" || groupId.startsWith("tvdb:")) return "tvdb"
  return "tmdb"
}

type ZoneMode = "orderings" | "plots"
// Survives unmounting: coming Back from the editor returns to the same list.
let lastMode: ZoneMode = "orderings"
const rememberMode = (next: ZoneMode) => { lastMode = next }

const keyOf = (mapping: Mapping) => `${mapping.mediaType}:${mapping.tmdbId}`
const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

interface RowProps {
  mapping: Mapping
  idx: number
  tmdbKey: string | null | undefined
  tvdbKey: string | null | undefined
  lang: string | null | undefined
  busy: boolean
  selectMode: boolean
  selected: boolean
  onOpen: (mapping: Mapping) => void
  onReset: (mapping: Mapping) => void
  onToggle: (key: string) => void
}

const OrderingRow = React.memo(function OrderingRow({ mapping, idx, tmdbKey, tvdbKey, lang, busy, selectMode, selected, onOpen, onReset, onToggle }: RowProps) {
  const { t } = useT()
  const groupId = mapping.episodeGroupId ?? ""
  const kind = orderKind(groupId)
  const rowRef = useRef<HTMLLIElement>(null)
  const [visible, setVisible] = useState(false)
  const [group, setGroup] = useState<GroupItem | null | undefined>(undefined)
  const [fallbackPoster, setFallbackPoster] = useState<string | null>(null)
  const [counts, setCounts] = useState<OrderCounts | null | undefined>(undefined)
  const needsPoster = !mapping.posterPath

  // Group names, season/episode counts and missing posters are resolved only
  // once the row scrolls into view.
  useEffect(() => {
    if (visible) return
    const el = rowRef.current
    if (!el || typeof IntersectionObserver === "undefined") { setVisible(true); return }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setVisible(true); observer.disconnect() }
    }, { rootMargin: "200px" })
    observer.observe(el)
    return () => observer.disconnect()
  }, [visible])

  useEffect(() => {
    if (!visible) return
    let active = true
    setCounts(undefined)
    void loadCounts(mapping.tmdbId, groupId, lang, tmdbKey, tvdbKey).then((value) => { if (active) setCounts(value) })
    return () => { active = false }
  }, [visible, mapping.tmdbId, groupId, lang, tmdbKey, tvdbKey])

  useEffect(() => {
    if (!needsPoster || !visible) return
    let active = true
    void loadFallbackPoster(mapping.tmdbId, "tv", lang, tmdbKey).then((path) => { if (active) setFallbackPoster(path) })
    return () => { active = false }
  }, [needsPoster, visible, mapping.tmdbId, lang, tmdbKey])

  useEffect(() => {
    if (kind !== "tmdb" || !visible) return
    let active = true
    void loadGroups(mapping.tmdbId, tmdbKey).then((groups) => {
      if (active) setGroup(groups.find((g) => g.id === groupId) ?? null)
    })
    return () => { active = false }
  }, [kind, visible, mapping.tmdbId, groupId, tmdbKey])

  let label: string
  if (kind === "standard") {
    label = t("ui.orderingStandard")
  } else if (kind === "tvdb") {
    const type = groupId.split(":")[1]
    label = type ? capitalize(type) : t("ui.orderingTvdbDefault")
  } else if (group === undefined) {
    label = ""
  } else if (group) {
    label = group.name
  } else {
    label = t("ui.orderingUnknownGroup")
  }

  const SourceIcon = kind === "tvdb" ? Database : Tv
  const source = kind === "tvdb" ? "TVDB" : "TMDB"
  const actionCls = "h-9 inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition duration-150 active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"

  return (
    <li
      ref={rowRef}
      data-testid="ordering-row"
      className={`group min-w-0 ${idx < 12 ? "animate-stagger-in" : ""}`}
      style={idx < 12 ? { animationDelay: `${Math.min(idx * 30, 300)}ms` } : undefined}
    >
      <div
        onClick={selectMode ? () => onToggle(keyOf(mapping)) : undefined}
        onKeyDown={selectMode ? (event) => {
          if (event.key === " " || event.key === "Enter") { event.preventDefault(); onToggle(keyOf(mapping)) }
        } : undefined}
        role={selectMode ? "checkbox" : undefined}
        aria-checked={selectMode ? selected : undefined}
        aria-label={selectMode ? mapping.title : undefined}
        tabIndex={selectMode ? 0 : undefined}
        className={`surface-card flex items-center gap-3 rounded-2xl border p-2.5 ${selectMode ? "cursor-pointer" : ""} ${selected ? "border-blue-400/60 bg-blue-500/[0.08]" : "border-white/10"} shadow-lg transition duration-300 ease-out hover:border-white/20 hover:shadow-[0_18px_40px_rgba(0,0,0,0.45),0_0_22px_rgb(var(--accent-rgb)/0.12)]`}
      >
        {selectMode && (
          <span className="shrink-0 text-blue-400" aria-hidden="true">
            {selected ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5 text-zinc-500" />}
          </span>
        )}
        <button
          type="button"
          onClick={selectMode ? undefined : () => onOpen(mapping)}
          tabIndex={selectMode ? -1 : undefined}
          aria-label={`${t("ui.orderingEdit")}: ${mapping.title}`}
          className="shrink-0 w-14 aspect-[2/3] rounded-lg overflow-hidden bg-black/40 border border-white/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"
        >
          {mapping.posterPath || fallbackPoster ? (
            // eslint-disable-next-line @next/next/no-img-element -- TMDB dynamic URL
            <img
              src={posterUrl(mapping.posterPath || fallbackPoster || "", "w185")}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.06]"
            />
          ) : (
            <span className="w-full h-full flex items-center justify-center text-zinc-600" aria-hidden="true">
              <ListOrdered className="w-5 h-5" />
            </span>
          )}
        </button>

        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-semibold text-foreground truncate">{mapping.title}</p>
          <div className="mt-1 flex items-center gap-1.5 min-w-0" data-testid="ordering-label">
            <span className="shrink-0 inline-flex items-center gap-1 rounded-full border border-accent-orange/30 bg-accent-orange/10 px-1.5 py-0.5 text-[10px] font-mono text-zinc-200">
              <SourceIcon className="w-2.5 h-2.5 text-accent-orange" aria-hidden="true" />
              {source}
            </span>
            {label ? (
              <span className="text-xs text-zinc-300 truncate">{label}</span>
            ) : (
              <span className="h-3 w-28 rounded bg-white/[0.08] animate-pulse" aria-hidden="true" />
            )}
          </div>
          {counts === undefined ? (
            <span className="mt-1 block h-2.5 w-36 rounded bg-white/[0.06] animate-pulse" aria-hidden="true" />
          ) : counts ? (
            <p className="mt-0.5 text-[11px] text-muted tabular-nums truncate" data-testid="ordering-counts">
              {t("ui.orderingCounts", { seasons: counts.seasons, episodes: counts.episodes })}
            </p>
          ) : null}
        </div>

        {!selectMode && (
        <div className="shrink-0 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpen(mapping)}
            aria-label={`${t("ui.orderingEdit")}: ${mapping.title}`}
            data-testid="ordering-edit"
            className={`${actionCls} border-white/10 bg-white/[0.06] text-zinc-100 hover:bg-white/[0.12] w-9 sm:w-auto`}
          >
            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t("ui.orderingEdit")}</span>
          </button>
          <button
            type="button"
            onClick={() => onReset(mapping)}
            disabled={busy}
            aria-label={`${t("ui.orderingReset")}: ${mapping.title}`}
            title={t("ui.orderingReset")}
            data-testid="ordering-reset"
            className={`${actionCls} w-9 border-white/10 bg-transparent text-zinc-400 hover:text-red-300 hover:bg-red-500/10 hover:border-red-400/30`}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
        )}
      </div>
    </li>
  )
})

export function OrderingsView() {
  const mappings = usePSelector((v) => v.allMappings)
  const loadMappings = usePSelector((v) => v.loadMappings)
  const navigateToPoster = usePSelector((v) => v.navigateToPoster)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const tvdbKey = usePSelector((v) => v.tvdbApiKey)
  const lang = usePSelector((v) => v.lang)
  const router = usePSelector((v) => v.router)
  const { t } = useT()
  const [filter, setFilter] = useState("")
  const [pendingReset, setPendingReset] = useState<Mapping | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [pendingBulk, setPendingBulk] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [mode, setModeState] = useState<ZoneMode>(lastMode)
  const plots = mode === "plots"

  const switchMode = (next: ZoneMode) => {
    if (next === mode) return
    rememberMode(next)
    setModeState(next)
    setFilter("")
    setSelectMode(false)
    setSelected(new Set())
  }

  const orderingRows = useMemo(
    () =>
      mappings
        .filter((mapping) => mapping.mediaType === "tv" && !!mapping.episodeGroupId)
        .slice()
        .sort((a, b) => a.title.localeCompare(b.title, lang || undefined)),
    [mappings, lang],
  )
  const plotRows = useMemo(
    () =>
      mappings
        .filter((mapping) => !!mapping.customPlot)
        .slice()
        .sort((a, b) => a.title.localeCompare(b.title, lang || undefined)),
    [mappings, lang],
  )
  const rows = plots ? plotRows : orderingRows
  // One PATCH body per list: the restore only ever clears its own field.
  const resetBody = plots ? { customPlot: null } : { episodeGroupId: null }
  const restoredMsg = plots ? "ui.plotRestored" : "ui.orderingRestored"

  const query = filter.trim().toLocaleLowerCase(lang || undefined)
  const visible = useMemo(
    () => (query ? rows.filter((mapping) => mapping.title.toLocaleLowerCase(lang || undefined).includes(query)) : rows),
    [rows, query, lang],
  )

  const openEditor = useCallback(
    (mapping: Mapping) => {
      if (plots) requestPlotTab()
      navigateToPoster(
        toSearchResult({
          id: mapping.tmdbId,
          media_type: mapping.mediaType,
          title: mapping.title,
          name: mapping.title,
          poster_path: mapping.posterPath,
        }),
        "orderings",
      )
    },
    [navigateToPoster, plots],
  )

  const toggleSelect = useCallback((key: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key); else next.add(key)
      return next
    })
  }, [])

  const toggleSelectMode = () => {
    setSelectMode((on) => !on)
    setSelected(new Set())
  }

  // "Select all" acts on what the filter currently shows, so a filtered batch
  // never drags in hidden rows.
  const selectedVisibleCount = visible.filter((mapping) => selected.has(keyOf(mapping))).length
  const allVisibleSelected = visible.length > 0 && selectedVisibleCount === visible.length
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected
  const toggleSelectAll = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const mapping of visible) {
        if (allVisibleSelected) next.delete(keyOf(mapping)); else next.add(keyOf(mapping))
      }
      return next
    })
  }

  // One failed PATCH must not hide the others: allSettled, failures stay
  // selected so they can be retried.
  const runBulkReset = async () => {
    const targets = rows.filter((mapping) => selected.has(keyOf(mapping)))
    if (targets.length === 0) return
    setBulkBusy(true)
    try {
      const results = await Promise.allSettled(
        targets.map((mapping) =>
          http(`/api/mappings/${keyOf(mapping)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(resetBody),
          }),
        ),
      )
      const failedKeys = new Set(targets.filter((_, i) => results[i].status === "rejected").map(keyOf))
      await loadMappings()
      if (failedKeys.size > 0) {
        setSelected(failedKeys)
        import("sonner").then(({ toast }) => toast.error(t("ui.saveError")))
      } else {
        setSelected(new Set())
        setSelectMode(false)
        import("sonner").then(({ toast }) => toast.success(t(restoredMsg)))
      }
    } finally {
      setBulkBusy(false)
    }
  }

  const requestReset = useCallback((mapping: Mapping) => setPendingReset(mapping), [])

  const runReset = async (mapping: Mapping) => {
    setBusyKey(keyOf(mapping))
    try {
      await http(`/api/mappings/${keyOf(mapping)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(resetBody),
      })
      await loadMappings()
      import("sonner").then(({ toast }) => toast.success(t(restoredMsg)))
    } catch {
      import("sonner").then(({ toast }) => toast.error(t("ui.saveError")))
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div className="pt-4 animate-fade-scale-in">
      <section className="max-w-7xl mx-auto px-4 mb-6" aria-labelledby="orderings-title">
        <div className="text-center md:text-left">
          <span className="hero-kicker mb-3">
            <span className="dot" aria-hidden="true" />
            {t("ui.orderingsNavFull")}
          </span>
          <h1
            id="orderings-title"
            className="text-2xl md:text-3xl font-bold tracking-tight text-zinc-50 flex items-center justify-center md:justify-start gap-3"
          >
            {plots ? t("ui.plotsTitle") : t("ui.orderingsTitle")}
            <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-muted tabular-nums">
              {rows.length}
            </span>
          </h1>
          <p className="text-sm text-muted mt-1">{plots ? t("ui.plotsSubtitle") : t("ui.orderingsSubtitle")}</p>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4">
        <div role="tablist" aria-label={t("ui.orderingsNavFull")} className="flex gap-2 mb-4" data-testid="orderings-mode">
          {([["orderings", t("ui.orderingsNav"), orderingRows.length], ["plots", t("ui.plotsMode"), plotRows.length]] as const).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={mode === key}
              data-testid={`orderings-mode-${key}`}
              onClick={() => switchMode(key)}
              className={`px-4 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition duration-150 cursor-pointer touch-manipulation inline-flex items-center gap-2 ${
                mode === key ? "bg-white/20 text-white shadow-sm" : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"
              }`}
            >
              {label}
              <span className="text-[10px] font-mono tabular-nums opacity-70">{count}</span>
            </button>
          ))}
        </div>
        {rows.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-4">
            <ListSearch value={filter} onChange={setFilter} />
            <div className="sm:ml-auto">
              <SelectModeButton active={selectMode} onToggle={toggleSelectMode} testId="orderings-select-toggle" />
            </div>
          </div>
        )}

        {selectMode && rows.length > 0 && (
          <SelectionBar
            testId="orderings-bulk-bar"
            count={selected.size}
            allSelected={allVisibleSelected}
            someSelected={someVisibleSelected}
            onToggleAll={toggleSelectAll}
            selectAllDisabled={visible.length === 0}
          >
            <button
              type="button"
              onClick={() => setPendingBulk(true)}
              disabled={selected.size === 0 || bulkBusy}
              data-testid="orderings-bulk-reset"
              className="h-9 px-3 rounded-xl text-xs font-medium border border-red-400/30 bg-red-500/10 text-red-300 hover:bg-red-500/20 transition duration-150 active:scale-95 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              {t("ui.orderingReset")}
            </button>
          </SelectionBar>
        )}

        {rows.length === 0 ? (
          <div className="text-center py-8 sm:py-14" data-testid="orderings-empty">
            <div className="relative h-20 w-[8.5rem] mx-auto mb-7" aria-hidden="true">
              <div className="absolute inset-0 rounded-xl border border-white/10 bg-white/[0.04] rotate-[-8deg]" />
              <div className="absolute inset-0 rounded-xl border border-white/10 bg-white/[0.04] rotate-[8deg]" />
              <div className="absolute inset-0 rounded-xl border border-accent-orange/45 bg-gradient-to-b from-accent-orange/[0.18] to-transparent flex items-center justify-center shadow-[0_0_34px_rgb(var(--accent-rgb)/0.25)]">
                <ListOrdered className="w-7 h-7 text-accent-orange" />
              </div>
            </div>
            <p className="text-sm text-muted max-w-md mx-auto">{plots ? t("ui.plotsEmpty") : t("ui.orderingsEmpty")}</p>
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
          <p className="text-sm text-muted text-center py-16" data-testid="orderings-no-results">
            {t("ui.noResultsForQuery")}
          </p>
        ) : (
          <ul className="grid gap-3 grid-cols-1 lg:grid-cols-2 xl:grid-cols-3">
            {visible.map((mapping, idx) => plots ? (
              <PlotRow
                key={keyOf(mapping)}
                mapping={mapping}
                idx={idx}
                tmdbKey={tmdbKey}
                lang={lang}
                busy={busyKey === keyOf(mapping)}
                selectMode={selectMode}
                selected={selected.has(keyOf(mapping))}
                onOpen={openEditor}
                onReset={requestReset}
                onToggle={toggleSelect}
              />
            ) : (
              <OrderingRow
                key={keyOf(mapping)}
                mapping={mapping}
                idx={idx}
                tmdbKey={tmdbKey}
                tvdbKey={tvdbKey}
                lang={lang}
                busy={busyKey === keyOf(mapping)}
                selectMode={selectMode}
                selected={selected.has(keyOf(mapping))}
                onOpen={openEditor}
                onReset={requestReset}
                onToggle={toggleSelect}
              />
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={pendingReset !== null}
        title={plots ? t("ui.plotResetTitle") : t("ui.orderingResetTitle")}
        message={plots ? t("ui.plotResetMsg", { title: pendingReset?.title ?? "" }) : t("ui.orderingResetMsg", { title: pendingReset?.title ?? "" })}
        confirmLabel={t("ui.orderingReset")}
        onConfirm={() => {
          const target = pendingReset
          setPendingReset(null)
          if (target) void runReset(target)
        }}
        onCancel={() => setPendingReset(null)}
      />
      <ConfirmDialog
        open={pendingBulk}
        title={plots ? t("ui.plotResetTitle") : t("ui.orderingResetTitle")}
        message={t("ui.selectedCount", { count: selected.size })}
        confirmLabel={t("ui.orderingReset")}
        onConfirm={() => {
          setPendingBulk(false)
          void runBulkReset()
        }}
        onCancel={() => setPendingBulk(false)}
      />
    </div>
  )
}
