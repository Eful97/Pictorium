"use client"

import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { getRegionDef } from "@/lib/regions"
import { toSearchResult, type CustomCatalogConfig } from "@/lib/types"
import { PICTORIUM_CATALOGS, normalizeCatalogId, regionJwName } from "@/lib/catalog-definitions"
import { rankingSourceCatalogName } from "@/lib/ranking-source"
import { resolveEffectiveCatalogDisplayName } from "@/lib/seasonal-theme"
import { useState, useEffect, useMemo, useRef, useCallback } from "react"
import { Modal } from "@/components/ui/Modal"
import type { SimklCardItem } from "@/components/SimklCard"
import { CustomCatalogModal } from "@/components/CustomCatalogModal"
import { AddonCatalogModal } from "@/components/AddonCatalogModal"
import { toast } from "sonner"
import { Toggle } from "@/components/Toggle"
import { useRowCommands } from "@/components/catalogs/useRowCommands"
import { RankingSourceSection } from "@/components/RankingSourceSection"
import { keepAnimeMarker } from "@/lib/catalog-reorder"
import { RowMenu } from "@/components/catalogs/RowMenu"
import { onCatalogReorderRequest } from "@/components/catalogs/reorder-request"
import { PageMenu } from "@/components/catalogs/PageMenu"
import { ReorderList } from "@/components/catalogs/ReorderList"
import { posterUrl } from "@/lib/utils"
import { X, Check, Plus, ChevronRight, ArrowUpDown, GripVertical } from "lucide-react"
import { StreamingCatalogDialog } from "@/components/StreamingCatalogDialog"
import { JwDynamicCatalogDialog } from "@/components/JwDynamicCatalogDialog"
import { AddCatalogStudio } from "@/components/AddCatalogStudio"
import { sanitizeGenericStreamingSelections } from "@/lib/streaming-catalogs"
import { isStreamingOptIn as isOptInMode } from "@/lib/streaming-catalog-client"
import { isCatalogDeletable, buildCatalogInventory, groupCatalogInventory, type CatalogEntryItem } from "@/lib/catalog-inventory"
import { CatalogListRow } from "@/components/catalogs/CatalogListRow"
import type { CatalogRowSlot } from "@/components/catalogs/CatalogRow"
import { CUSTOM_PAGE_SIZE, customItemsUrl, customPageCache, fetchCustomItems } from "@/components/catalogs/catalog-data"

interface GridViewItem {
  tmdbId: number | null
  mediaType: "movie" | "tv"
  title: string
  posterPath: string | null
  /** Ephemeral list rank (0..100, 0 = explicit unranked). Invalid = absent. */
  rank?: number | null
  /** Selection chart country for region-scoped preview (streaming grids). */
  region?: string | null
}

/** Converte item custom/unificati nel formato griglia (condiviso). */
function toGridItems(list: SimklCardItem[], region?: string | null): GridViewItem[] {
  return list.map((it) => ({
    tmdbId: resolvedTmdbId(it),
    mediaType: (it.media_type || it.mediaType || "movie") as "movie" | "tv",
    title: it.title ?? it.name ?? "",
    posterPath: it.poster_path ?? it.posterPath ?? null,
    rank: typeof it.rank === "number" && Number.isInteger(it.rank) && it.rank >= 0 && it.rank <= 100 ? it.rank : null,
    region: typeof region === "string" && region.length > 0 ? region : null,
  }))
}

function resolvedTmdbId(item: SimklCardItem): number | null {
  const id = item.tmdbId ?? item.id
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null
}

/**
 * Full manifest catalog id for a custom list section (mirrors
 * `build-manifest.ts` + `catalog-handler.ts`): addon → single
 * `pictorium-custom-<type>-<id>`; `mixed` → per-section
 * `pictorium-custom-<movie|series>-<id>`; else per-type.
 * (Client sections are `movie`|`tv`, the manifest/server slot is
 * `movie`|`series`: `tv` normalizes to `series` so section renames hit.)
 */
function customFullId(cat: CustomCatalogConfig, section: "movie" | "tv"): string {
  if (cat.addon) return `pictorium-custom-${cat.type}-${cat.id}`
  const slot = section === "tv" ? "series" : "movie"
  if (cat.type === "mixed") return `pictorium-custom-${slot}-${cat.id}`
  return `pictorium-custom-${cat.type}-${cat.id}`
}

/**
 * Effective visible name of a custom list section: user rename (full
 * manifest id) wins, else the stored list name. The theme is detected from
 * THIS string at click time (never from movie titles) and travels
 * ephemerally to the editor preview.
 */
function effectiveCustomListName(
  cat: CustomCatalogConfig,
  section: "movie" | "tv",
  renames: Record<string, string>,
): string {
  const r = renames[normalizeCatalogId(customFullId(cat, section))]?.trim()
  return r || cat.name
}

interface CustomGridSource {
  kind: "custom"
  cat: import("@/lib/types").CustomCatalogConfig
  section: "movie" | "tv"
}

interface BuiltinGridSource {
  kind: "builtin"
  id: string
}

type GridSource = CustomGridSource | BuiltinGridSource

function isCustomGridSource(source: GridSource): source is CustomGridSource {
  return source.kind === "custom"
}

export function CataloghiView() {
  const mappings = usePSelector((v) => v.mappings)
  const navigateToPoster = usePSelector((v) => v.navigateToPoster)
  const router = usePSelector((v) => v.router)
  const refreshLists = usePSelector((v) => v.refreshLists)
  const customCatalogs = usePSelector((v) => v.customCatalogs)
  const catalogRenames = usePSelector((v) => v.catalogRenames)
  const catalogOrder = usePSelector((v) => v.catalogOrder)
  const disabledCatalogIds = usePSelector((v) => v.disabledCatalogIds)
  const rankingSourceMovie = usePSelector((v) => v.rankingSourceMovie)
  const rankingSourceSeries = usePSelector((v) => v.rankingSourceSeries)
  // Opt-in streaming selections (service + chart country + source + variant).
  // Absent (undefined) = legacy: historical platform charts keep serving;
  // explicit = curated mode with ONLY the chosen lists loaded (plus JW + anime).
  const streamingSelectionsState = usePSelector((v) => v.streamingSelections)
  const addStreamingSelections = usePSelector((v) => v.addStreamingSelections)
  const homeDisabledCatalogIds = usePSelector((v) => v.homeDisabledCatalogIds)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const mdblistApiKey = usePSelector((v) => v.mdblistApiKey)
  const catalogShowEmojis = usePSelector((v) => v.catalogShowEmojis)
  // Custom seasonal keywords (user-scoped): estendono il match sui nomi
  // lista con le stesse regole dei built-in (vedi seasonal-theme.ts) sia
  // nella navigazione client che nel resolver server.
  const seasonalHalloweenKeywords = usePSelector((v) => v.seasonalHalloweenKeywords)
  const seasonalChristmasKeywords = usePSelector((v) => v.seasonalChristmasKeywords)
  const seasonalKeywords = useMemo(
    () => ({ halloween: seasonalHalloweenKeywords, christmas: seasonalChristmasKeywords }),
    [seasonalHalloweenKeywords, seasonalChristmasKeywords],
  )
  const { t } = useT()
  // Sanitized explicit selections (invalid stored entries are dropped, never
  // served); absent stays absent (legacy mode). Generic universe: the same
  // provider in multiple countries/sources/variants stays distinct.
  const streamingSelections = useMemo(
    () => sanitizeGenericStreamingSelections(streamingSelectionsState ?? undefined) ?? [],
    [streamingSelectionsState],
  )
  const isStreamingOptIn = isOptInMode(streamingSelectionsState)
  const ed = usePosterEditor()
  const activeRegion = getRegionDef(ed.defaultRegion)
  // Nome effettivo di un catalogo built-in (stessa precedenza del manifest e
  // del catalog-handler: rename > ranking override > nome regionale JW > base
  // — vedi resolveEffectiveCatalogDisplayName). Guida il contesto effimero
  // della preview quando il titolo è aperto da queste sezioni.
  const builtinListName = useCallback((catalogId: string, slot: "movie" | "series"): string => {
    const region = getRegionDef(ed.defaultRegion)
    const base = PICTORIUM_CATALOGS.find((c) => c.id === catalogId)?.name ?? ""
    return resolveEffectiveCatalogDisplayName({
      baseName: base,
      customName: catalogRenames[normalizeCatalogId(catalogId)],
      rankingName: rankingSourceCatalogName(catalogId, slot, { customCatalogs, streamingSelections: streamingSelectionsState, rankingSourceMovie, rankingSourceSeries }),
      jwName: regionJwName(catalogId, slot, region),
    })
  }, [catalogRenames, customCatalogs, streamingSelectionsState, rankingSourceMovie, rankingSourceSeries, ed.defaultRegion])
  const movieLabel = t("ui.movie")
  const seriesLabel = t("ui.tvSeries")
  // Stesse voci e stesso ordine del manifest; Film e Serie uniti solo a video.
  const inventory = useMemo(
    () =>
      buildCatalogInventory({
        customCatalogs,
        streamingSelections: streamingSelectionsState,
        rankingSourceMovie,
        rankingSourceSeries,
        disabledCatalogIds,
        homeDisabledCatalogIds,
        catalogOrder,
        catalogRenames,
        catalogShowEmojis,
        region: activeRegion,
        movieLabel,
        seriesLabel,
      }),
    [customCatalogs, streamingSelectionsState, rankingSourceMovie, rankingSourceSeries, disabledCatalogIds, homeDisabledCatalogIds, catalogOrder, catalogRenames, catalogShowEmojis, activeRegion, movieLabel, seriesLabel],
  )
  const labels = [movieLabel, seriesLabel]
  const commands = useRowCommands(inventory, labels, t("ui.trendingAnime"))
  // Righe separate a mano: solo per questa visita, nulla di salvato.
  const [split, setSplit] = useState<ReadonlySet<string>>(new Set())
  const rows = groupCatalogInventory(inventory.filter((c) => c.enabled), labels, t("ui.trendingAnime")).flatMap((group) =>
    split.has(group.key)
      ? group.items.map((item) => ({ key: item.id, name: item.name, defaultName: item.originalName, items: [item] }))
      : [group],
  )
  const splitRow = (key: string) => {
    setSplit((prev) => new Set(prev).add(key))
    toast(t("ui.catalogSplitToast"), {
      action: { label: t("ui.undo"), onClick: () => setSplit((prev) => new Set([...prev].filter((k) => k !== key))) },
    })
  }
  const mergeAction = (item: CatalogEntryItem) => {
    const order = commands.mergeOrder(item)
    if (!order) return undefined
    return () => {
      setSplit((prev) => new Set([...prev].filter((k) => !k.split("+").includes(item.id))))
      const current = inventory.map((c) => c.id)
      if (order.join() !== current.join()) commands.setCatalogOrder(keepAnimeMarker(catalogOrder, order))
    }
  }
  const inactive = inventory.filter((c) => !c.enabled)
  // Riordina: `drag` è la riga già in mano quando si parte dalla sua maniglia.
  const [reorder, setReorder] = useState<{ drag: string | null } | null>(null)
  const [showInactive, setShowInactive] = useState(false)
  useEffect(() => onCatalogReorderRequest(() => setReorder({ drag: null })), [])
  const [gridItems, setGridItems] = useState<GridViewItem[] | null>(null)
  const [gridNotice, setGridNotice] = useState<string | undefined>()
  const [gridTitle, setGridTitle] = useState("")
  const [gridSource, setGridSource] = useState<GridSource | null>(null)
  const [gridTotal, setGridTotal] = useState<number | null>(null)
  const [gridNextOffset, setGridNextOffset] = useState<number | null>(null)
  const [gridLoading, setGridLoading] = useState(false)
  const [gridError, setGridError] = useState<string | null>(null)
  const gridControllerRef = useRef<AbortController | null>(null)
  const gridPendingRef = useRef(false)
  const [isStudioOpen, setIsStudioOpen] = useState(false)
  const closeStudio = useCallback(() => setIsStudioOpen(false), [])
  const addCustomCatalog = usePSelector((v) => v.addCustomCatalog)
  const [refreshing, setRefreshing] = useState(false)

  const savedKeys = useMemo(
    () => new Set(mappings.map((m) => `${m.mediaType}:${m.tmdbId}`)),
    [mappings],
  )

  const openGrid = (items: GridViewItem[], title: string, notice?: string, source?: GridSource) => {
    gridControllerRef.current?.abort()
    setGridSource(source ?? null)
    setGridTotal(null)
    setGridNextOffset(null)
    setGridError(null)
    // Only custom grids paginate via fetch (builtin grids arrive complete).
    setGridLoading(!!source && isCustomGridSource(source))
    setGridNotice(notice)
    setGridItems(items)
    setGridTitle(title)
  }

  const loadGridPage = useCallback(async (source: CustomGridSource, skip: number) => {
    if (gridPendingRef.current) return
    const ctrl = new AbortController()
    gridControllerRef.current = ctrl
    gridPendingRef.current = true
    setGridLoading(true)
    setGridError(null)
    try {
      const page = await fetchCustomItems(customItemsUrl(source.cat.url, tmdbKey, mdblistApiKey, CUSTOM_PAGE_SIZE, source.cat.datasetId, skip, source.section, source.cat.addon), AbortSignal.any([ctrl.signal, AbortSignal.timeout(30000)]))
      if (ctrl.signal.aborted) return
      const items = toGridItems(page.items)
      setGridItems(prev => skip === 0 ? items : [...(prev ?? []), ...items])
      setGridTotal(page.total)
      setGridNextOffset(page.nextOffset)
      setGridNotice(page.total !== null && page.total >= 500 ? "ui.customGridLimit" : undefined)
    } catch (error) {
      if (!ctrl.signal.aborted) setGridError(error instanceof Error && error.message.startsWith("ui.") ? error.message : "ui.catalogsError")
    } finally {
      if (gridControllerRef.current === ctrl) {
        gridPendingRef.current = false
        if (!ctrl.signal.aborted) setGridLoading(false)
      }
    }
  }, [tmdbKey, mdblistApiKey])

  useEffect(() => {
    if (!gridSource || !isCustomGridSource(gridSource)) return
    gridPendingRef.current = false
    void loadGridPage(gridSource, 0)
    return () => { gridControllerRef.current?.abort(); gridPendingRef.current = false }
  }, [gridSource, loadGridPage])

  useEffect(() => {
    if (gridSource && isCustomGridSource(gridSource) && !customCatalogs.some(cat => cat.id === gridSource.cat.id && cat.url === gridSource.cat.url)) {
      gridControllerRef.current?.abort()
      setGridSource(null)
      setGridItems(null)
    }
  }, [customCatalogs, gridSource])

  const navigateToItem = (item: SimklCardItem, listName?: string) => {
    const id = resolvedTmdbId(item)
    if (!id) return
    const mediaType = (item.media_type || item.mediaType) as "movie" | "tv" || "movie"
    const title = item.title ?? item.name ?? ""
    // No automatic list-rank override (Top-20-only contract): catalogs and
    // cards never emit `rk=` — preview and Stremio both resolve the badge
    // live (general JW / Anime Top 20, or the selected custom Top 20).
    // Region: streaming grids carry it per-item, built-ins follow the
    // global default (null).
    const rg = (item as SimklCardItem & { region?: unknown }).region
    navigateToPoster(toSearchResult({
      id,
      media_type: mediaType,
      title,
      name: title,
      poster_path: item.poster_path ?? item.posterPath,
      listRank: null,
      listRegion: typeof rg === "string" && rg.length > 0 ? rg : null,
    }), "cataloghi", listName, seasonalKeywords)
  }
  const slotOf = (mediaType: string | undefined) => (mediaType === "movie" ? ("movie" as const) : ("series" as const))
  // Nome effettivo della lista d'origine: contesto effimero della preview.
  const handleRowItemClick = (item: SimklCardItem, entry: CatalogEntryItem) => {
    const mediaType = item.media_type || item.mediaType
    if (entry.isStreaming) {
      // Liste scelte: il poster lo risolve l'editor.
      navigateToItem({ ...item, poster_path: null }, entry.storedName)
      return
    }
    const cat = entry.isCustom ? customCatalogs.find((c) => c.id === entry.customBaseId) : undefined
    navigateToItem(item, cat
      ? effectiveCustomListName(cat, mediaType === "movie" ? "movie" : "tv", catalogRenames)
      : builtinListName(entry.id, slotOf(mediaType)))
  }
  const openRowGrid = (entry: CatalogEntryItem, slot: CatalogRowSlot) => {
    const cat = entry.isCustom ? customCatalogs.find((c) => c.id === entry.customBaseId) : undefined
    if (cat) {
      openGrid([], entry.name, undefined, { kind: "custom", cat, section: entry.type === "movie" ? "movie" : "tv" })
    } else if (entry.isStreaming) {
      openGrid(toGridItems(slot.items, (slot.items[0] as { region?: string | null } | undefined)?.region), entry.storedName)
    } else {
      openGrid(toGridItems(slot.items), entry.name, undefined, { kind: "builtin", id: entry.id })
    }
  }

  const customRefreshers = useRef(new Map<string, () => Promise<boolean>>())
  const registerRefresh = useCallback((id: string, refresh: (() => Promise<boolean>) | null) => {
    if (refresh) customRefreshers.current.set(id, refresh)
    else customRefreshers.current.delete(id)
  }, [])
  const refreshCatalogs = async () => {
    setRefreshing(true)
    try {
      await refreshLists(async () => {
        customPageCache.clear()
        const results = await Promise.allSettled(Array.from(customRefreshers.current.values(), (refresh) => refresh()))
        return results.filter((result) => result.status === "rejected" || !result.value).length
      })
    } finally { setRefreshing(false) }
  }
  const refreshRow = (items: CatalogEntryItem[]) => {
    const own = items.map((i) => customRefreshers.current.get(i.id))
    if (own.every((refresh) => refresh)) {
      customPageCache.clear()
      for (const refresh of own) void refresh!()
    } else void refreshCatalogs()
  }
  const closeGrid = useCallback(() => {
    gridControllerRef.current?.abort()
    setGridSource(null)
    setGridItems(null)
  }, [])

  const SCROLL_KEY = "cataloghi:scroll"

  useEffect(() => {
    // sessionStorage può lanciare (private mode, iframe sandbox): non deve rompere il render
    let saved: string | null = null
    try { saved = sessionStorage.getItem(SCROLL_KEY) } catch { /* storage non disponibile */ }
    if (saved) {
      requestAnimationFrame(() => window.scrollTo(0, Number(saved)))
    }
    return () => {
      try { sessionStorage.setItem(SCROLL_KEY, String(window.scrollY)) } catch { /* storage non disponibile */ }
    }
  }, [])

  return (
    <div className="cataloghi-page max-w-6xl mx-auto animate-fade-scale-in">
      <>
        <div className="flex items-start md:items-center justify-between gap-3 md:gap-4 mb-6">
          <div>
            <button type="button"
              onClick={() => router.push("edit")}
              className="text-xs text-muted hover:text-white transition-colors mb-3 inline-flex items-center gap-1"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
              {t("ui.homeBtn")}
            </button>
            <h1 className="text-2xl font-bold text-zinc-50">{t("ui.catalogsTitle")}</h1>
            <p className="text-sm text-muted mt-1">{t("ui.catalogsSubtitle")}</p>
          </div>
          {reorder ? (
            <button type="button" onClick={() => setReorder(null)} className="h-9 self-start rounded-xl bg-accent-orange px-4 text-xs font-bold text-white active:scale-95 transition sm:self-center">
              {t("ui.done")}
            </button>
          ) : (
          <div className="relative z-40 flex items-center gap-2 self-start md:self-center">
            <button
              type="button"
              onClick={() => setReorder({ drag: null })}
              disabled={rows.length === 0}
              className="hidden md:flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-surface2 border border-white/10 hover:border-white/20 text-xs font-semibold text-zinc-200 hover:text-white active:scale-95 transition shadow-sm disabled:opacity-60"
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-accent-orange" />
              <span>{t("ui.reorder")}</span>
            </button>
            <PageMenu
              refreshing={refreshing}
              onRefresh={() => { void refreshCatalogs() }}
              onReorder={rows.length > 0 ? () => setReorder({ drag: null }) : undefined}
            />
            <button
              type="button"
              onClick={() => setIsStudioOpen(true)}
              aria-label={t("ui.addCatalog")}
              className="flex h-11 w-11 items-center justify-center gap-2 md:h-auto md:w-auto md:px-4 md:py-2 rounded-xl bg-accent-orange-strong text-white text-xs font-semibold hover:bg-accent-orange-strong/90 active:scale-95 transition shadow-md"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden md:inline">{t("ui.addCatalog")}</span>
            </button>
            {isStudioOpen && (
              <AddCatalogStudio
                onClose={closeStudio}
                renderPanel={(tab) =>
                  tab === "top10" ? (
                    <StreamingCatalogDialog
                      isOpen
                      onClose={closeStudio}
                      existing={streamingSelections}
                      isLegacy={!isStreamingOptIn}
                      defaultCountry={activeRegion.code}
                      onAddBatch={addStreamingSelections}
                    />
                  ) : tab === "custom" ? (
                    <CustomCatalogModal isOpen onClose={closeStudio} />
                  ) : tab === "jw" ? (
                    <JwDynamicCatalogDialog
                      isOpen
                      onClose={closeStudio}
                      defaultCountry={activeRegion.code}
                      existingUrls={customCatalogs.map((c) => c.url)}
                      onAdd={addCustomCatalog}
                    />
                  ) : (
                    <AddonCatalogModal isOpen onClose={closeStudio} />
                  )
                }
              />
            )}
          </div>
          )}
        </div>
      </>

      {reorder ? (
        <ReorderList
          rows={rows}
          inventory={inventory}
          initialDrag={reorder.drag}
          onOrder={commands.setCatalogOrder}
          onRemove={commands.remove}
          onToggle={(row) => commands.toggle(row.name, row.items)}
        />
      ) : (
      <>
      <RankingSourceSection />

      <div className="-mx-4 grid gap-6 md:mx-0 md:gap-4">
        {rows.map((group) => (
          <CatalogListRow
            key={group.key}
            group={group}
            handle={(
              <button
                type="button"
                aria-label={`${t("ui.reorder")}: ${group.name}`}
                title={t("ui.dragOne")}
                className="hidden md:flex h-11 w-7 shrink-0 cursor-grab touch-none! items-center justify-center rounded-lg text-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange"
                onPointerDown={(e) => {
                  if (e.button !== 0) return
                  e.preventDefault()
                  setReorder({ drag: group.key })
                }}
                onClick={(e) => { if (e.detail === 0) setReorder({ drag: null }) }}
              >
                <GripVertical className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            savedKeys={savedKeys}
            commands={commands}
            onRefresh={refreshRow}
            onSplit={group.items.length > 1 ? () => splitRow(group.key) : undefined}
            onMerge={group.items.length === 1 ? mergeAction(group.items[0]) : undefined}
            registerRefresh={registerRefresh}
            refreshAll={() => { void refreshCatalogs() }}
            onOpenGrid={openRowGrid}
            onItemClick={handleRowItemClick}
          />
        ))}
      </div>

      {rows.length === 0 && <p className="py-10 text-center text-sm text-muted">{t("ui.customNoTitles")}</p>}

      {/* Curated mode without selections yet: honest empty state with entry point. */}
      {isStreamingOptIn && !streamingSelections.some((s) => s.enabled !== false) && (
        <div className="mt-6 text-center py-10 rounded-2xl border border-white/5 bg-surface/60">
          <p className="text-sm text-muted mb-4">{t("ui.streamDialogSub")}</p>
          <button
            type="button"
            onClick={() => setIsStudioOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-accent-orange text-white text-xs font-semibold hover:bg-accent-orange/90 active:scale-95 transition shadow-md"
          >
            <Plus className="w-4 h-4" />
            <span>{t("ui.streamAddTop10")}</span>
          </button>
        </div>
      )}

      </>
      )}

      {/* Spenti (anche in Riordina, per riaccenderli): solo nomi, nessun poster. */}
      {/* Le piattaforme storiche non servite non sono in elenco: lo si dice. */}
      {isStreamingOptIn && <p role="status" className="mt-4 text-xs text-muted">{t("ui.streamOptInNote")}</p>}

      {inactive.length > 0 && (
        <section className="mt-8">
          <button
            type="button"
            aria-expanded={showInactive}
            onClick={() => setShowInactive((v) => !v)}
            className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-muted hover:text-foreground"
          >
            <ChevronRight className={`h-4 w-4 transition-transform ${showInactive ? "rotate-90" : ""}`} aria-hidden="true" />
            {t("ui.catalogsInactive")} ({inactive.length})
          </button>
          {showInactive && (
            <ul className="divide-y divide-border">
              {inactive.map((c) => (
                <li key={c.id} className="flex min-h-11 items-center justify-between gap-3 text-sm text-muted">
                  <span className="min-w-0 truncate">{c.name}</span>
                  <span className="ml-auto shrink-0 text-xs">{c.type === "movie" ? movieLabel : c.type === "series" ? seriesLabel : t("ui.streamSectionMixed")}</span>
                  <Toggle value={false} onChange={() => commands.toggle(c.name, [c])} label={`${c.name} — Stremio`} title={t("ui.enableStremio")} />
                  {isCatalogDeletable(c) && (
                    <RowMenu
                      label={c.name}
                      sections={[{ items: [{ label: t("ui.deleteCatalog"), danger: true, confirm: t(c.isCustom && inventory.filter((i) => i.customBaseId === c.customBaseId).length > 1 ? "ui.deleteBothHalves" : "ui.confirmDeleteCatalog"), onSelect: () => commands.remove([c]) }] }]}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <Modal isOpen={gridItems !== null} onClose={closeGrid} labelledBy="catalog-grid-title" className="!max-w-7xl max-h-[90vh] overflow-y-auto !p-4">
            <div className="flex items-center justify-between mb-6">
              <h2 id="catalog-grid-title" className="text-xl font-bold text-zinc-50">{gridTitle}</h2>
              <button type="button"
                onClick={closeGrid}
                className="w-9 h-9 flex items-center justify-center rounded-xl bg-surface2 hover:bg-zinc-700 text-muted hover:text-zinc-200 transition"
                aria-label={t("ui.close")}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {gridSource && gridTotal !== null && <p role="status" className="text-xs text-muted">{t("ui.catalogPageCount").replace("{shown}", String(gridItems?.length ?? 0)).replace("{total}", String(gridTotal))}</p>}
            {gridNotice && <p role="status" className="text-xs text-muted">{t(gridNotice)}</p>}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 md:gap-4">
              {(gridItems ?? []).map((item, idx) => {
                const src = item.posterPath ? posterUrl(item.posterPath, "w342") : ""
                const itemKey = `${item.mediaType}:${item.tmdbId}`
                const isSaved = item.tmdbId ? savedKeys.has(itemKey) : false

                return (
                  <button type="button"
                    key={`${item.mediaType}:${item.tmdbId ?? "item"}-${idx}`}
                    disabled={item.tmdbId === null}
                    onClick={() => {
                      if (item.tmdbId) {
                        // Contesto effimero: griglie custom dal nome effettivo
                        // della lista (rename vince), griglie built-in dal nome
                        // effettivo del catalogo d'origine (stessa risoluzione
                        // del click compatto: rename > ranking > JW > base,
                        // risolta al click così rinomine/ranking tardivi
                        // seguono). Mai dal titolo griglia né dal titolo film.
                        // No automatic `rk=` from any grid (Top-20-only
                        // contract): preview and Stremio resolve live.
                        const gridListName = !gridSource
                          ? gridTitle
                          : isCustomGridSource(gridSource)
                            ? effectiveCustomListName(gridSource.cat, gridSource.section, catalogRenames)
                            : builtinListName(gridSource.id, slotOf(item.mediaType))
                        navigateToPoster(toSearchResult({
                          id: item.tmdbId,
                          media_type: item.mediaType,
                          title: item.title,
                          name: item.title,
                          poster_path: item.posterPath,
                          listRank: null,
                          listRegion: typeof item.region === "string" && item.region.length > 0 ? item.region : null,
                        }), "cataloghi", gridListName, seasonalKeywords)
                      }
                    }}
                    className={`group relative aspect-[2/3] rounded-xl overflow-hidden bg-surface2 transition focus:outline-none focus:ring-2 focus:ring-accent ${
                      isSaved
                        ? "ring-2 ring-emerald-500/80 border-emerald-500/80"
                        : "hover:ring-2 hover:ring-accent/50"
                    }`}
                  >
                    {src ? (
                      // eslint-disable-next-line @next/next/no-img-element -- remote TMDB poster tiles (lazy, optimized by CDN)
                      <img
                        src={src}
                        alt={item.title}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-zinc-500 text-xs p-2 text-center leading-relaxed">
                        {item.title}
                      </div>
                    )}
                    {isSaved && (
                      <div className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-emerald-500/90 text-white text-[10px] font-semibold flex items-center gap-1 shadow-lg backdrop-blur-sm z-10">
                        <Check className="w-3 h-3 stroke-[3]" />
                        <span>{t("ui.savedShort")}</span>
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
            {gridError && <div role="alert" className="flex items-center gap-3 text-xs text-danger">
              <span>{t(gridError)}</span>
              <button type="button" disabled={gridLoading} onClick={() => { if (gridSource && isCustomGridSource(gridSource)) void loadGridPage(gridSource, gridNextOffset ?? 0) }} className="btn-ghost px-3 py-2">{t("ui.retry")}</button>
            </div>}
            {gridLoading && <p role="status" className="text-sm text-muted">{t("ui.loading")}</p>}
            {!gridLoading && !gridError && gridSource && gridItems?.length === 0 && <p className="text-sm text-muted">{t("ui.customNoTitles")}</p>}
            {gridSource && isCustomGridSource(gridSource) && gridNextOffset !== null && !gridError && <button type="button" disabled={gridLoading} onClick={() => { void loadGridPage(gridSource, gridNextOffset) }} className="btn-ghost px-4 py-2 text-sm">{t("ui.showMore")}</button>}
      </Modal>
    </div>
  )
}
