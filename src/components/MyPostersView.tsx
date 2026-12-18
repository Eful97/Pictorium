"use client"

import React, { useState, useMemo, useEffect, useRef, useCallback, useDeferredValue } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { toSearchResult } from "@/lib/types"
import { buildCoverOnlyPayload } from "@/lib/cover-only-save"
import { posterUrl } from "@/lib/utils"
import { ConfirmDialog } from "@/components/ConfirmDialog"
import { Search, X, Square, CheckSquare, Trash2, Calendar, ArrowUpAZ, ChevronDown, Clapperboard, Tv, Sparkles, LayoutGrid, ListOrdered, RectangleHorizontal, RectangleVertical, Grid2x2, GalleryHorizontalEnd } from "lucide-react"
import { http } from "@/lib/http"
import { MoodBoardTile, type TileHandlers } from "@/components/MoodBoardTile"
import { PosterCoverflow } from "@/components/PosterCoverflow"
import { PosterLightbox } from "@/components/PosterLightbox"
import { withViewTransition, setTransitionName, QUICK_VIEW_VT } from "@/lib/motion"
import { CollectionBar } from "@/components/CollectionBar"
import { useCollections } from "@/lib/useCollections"
import { useCountUp } from "@/lib/useCountUp"
import type { Mapping } from "@/lib/types"

// Contatore animato isolato: useCountUp fa setState a ogni frame per 600ms —
// dentro MyPostersView ri-renderizzava l'intera griglia a ogni tick.
function PosterCountBadge({ count }: { count: number }) {
  const value = useCountUp(count)
  return <>{value}</>
}

export function MyPostersView() {
  const mappings = usePSelector((v) => v.mappings)
  const goHome = usePSelector((v) => v.goHome)
  const navigateToPoster = usePSelector((v) => v.navigateToPoster)
  const removeMapping = usePSelector((v) => v.removeMapping)
  const loadMappings = usePSelector((v) => v.loadMappings)
  const tvdbApiKey = usePSelector((v) => v.tvdbApiKey)
  const serverKeyStatus = usePSelector((v) => v.serverKeyStatus)
  const hasTvdbKey = !!tvdbApiKey || !!serverKeyStatus?.tvdb
  const lang = usePSelector((v) => v.lang)
  const { t } = useT()
  const [filter, setFilter] = useState("")
  // Ricerca reattiva: l'input resta immediato, filtro/sort/raggruppamento
  // della griglia rincorrono a priorità bassa (niente jank sul keystroke).
  const deferredFilter = useDeferredValue(filter)
  const filterRef = useRef<HTMLInputElement>(null)
  const [typeFilter, setTypeFilter] = useState<"all" | "movie" | "tv" | "anime">("all")
  const [formatFilter, setFormatFilter] = useState<"all" | "poster" | "landscape">("poster")
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [showDeleteAll, setShowDeleteAll] = useState(false)
  // Conferma cancellazione singola inline nella tile (nessuna tendina fixed:
  // una sola tile alla volta, Esc/sfondo annulla, zero glitch su scroll).
  const [confirmingKey, setConfirmingKey] = useState<string | null>(null)
  const [confirmDeleteCollection, setConfirmDeleteCollection] = useState<string | null>(null)
  const [showDeleteSelected, setShowDeleteSelected] = useState(false)
  const [sortBy, setSortBy] = useState<"updated" | "alpha">("updated")
  const [sortOpen, setSortOpen] = useState(false)
  const [sortClosing, setSortClosing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [bulkSaving, setBulkSaving] = useState(false)
  const [showCoverOnly, setShowCoverOnly] = useState(false)
  const [lightbox, setLightbox] = useState<{ mapping: Mapping } | null>(null)
  const lightboxTileRef = useRef<HTMLElement | null>(null)
  const [activeCollection, setActiveCollection] = useState<string | null>(null)
  // Vista (preferenza per-browser): coverflow per sfogliare, griglia per gestire.
  const [browseView, setBrowseView] = useState<"coverflow" | "grid">("coverflow")
  useEffect(() => {
    try { if (localStorage.getItem("pictorium:myposters-view") === "grid") setBrowseView("grid") } catch {}
  }, [])
  const changeBrowseView = (v: "coverflow" | "grid") => {
    setBrowseView(v)
    try { localStorage.setItem("pictorium:myposters-view", v) } catch {}
  }
  const {
    collections,
    createCollection,
    deleteCollection,
    renameCollection,
    addToCollection,
    removeFromCollection,
  } = useCollections()
  const sortRef = useRef<HTMLDivElement>(null)
  const sortCloseTimer = useRef<ReturnType<typeof setTimeout>>(null)

  // Dual-format: flip rapido del formato primario (PUT parziale con merge
  // server-side: tuning e backdrop preservati; updatedAt cambia → mv nuova →
  // niente staleness Stremio; il PUT invalida cache poster e cataloghi).
  const toggleMappingShape = useCallback(async (m: Mapping) => {
    const next = m.posterShape === "landscape" ? "poster" : "landscape"
    try {
      await http(`/api/mappings/${m.mediaType}:${m.tmdbId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ posterShape: next }),
      })
      await loadMappings()
    } catch (e) {
      console.error("[pictorium] Toggle shape failed:", e)
    }
  }, [loadMappings])

  // Cleanup dei timer di chiusura dropdown su unmount: evita setState su
  // componente smontato (warning React) e timer pendenti dopo la navigazione.
  useEffect(() => {
    return () => {
      if (sortCloseTimer.current) clearTimeout(sortCloseTimer.current)
    }
  }, [])

  const closeSortDropdown = useCallback(() => {
    if (sortOpen) {
      setSortClosing(true)
      sortCloseTimer.current = setTimeout(() => { setSortOpen(false); setSortClosing(false) }, 150)
    }
  }, [sortOpen])

  const toggleSelect = useCallback((key: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key); else next.add(key)
      return next
    })
  }, [])

  // Cancella N mapping e riporta il numero di fallimenti: con Promise.all una
  // singola HTTP non-2xx farebbe fallire tutto senza feedback e lascerebbe i
  // restanti non eliminati (alcuni già rimossi lato server, altri no).
  const removeMany = useCallback(async (items: Mapping[]) => {
    const results = await Promise.allSettled(items.map((m) => removeMapping(m)))
    return results.filter((r) => r.status === "rejected").length
  }, [removeMapping])

  const deleteSelected = async () => {
    const toDelete = mappings.filter((m) => selected.has(`${m.mediaType}:${m.tmdbId}`))
    if (toDelete.length === 0) return
    setDeleting(true)
    try {
      const failed = await removeMany(toDelete)
      if (failed > 0) {
        import("sonner").then(({ toast }) => toast.error(t("ui.deleteFailed", { count: failed })))
      } else {
        setSelected(new Set())
        setSelectMode(false)
      }
    } finally {
      setDeleting(false)
    }
  }

  const deleteAll = async () => {
    setDeleting(true)
    try {
      const failed = await removeMany(mappings)
      if (failed > 0) {
        import("sonner").then(({ toast }) => toast.error(t("ui.deleteFailed", { count: failed })))
      } else {
        setShowDeleteAll(false)
      }
    } finally {
      setDeleting(false)
    }
  }

  const bulkSetOrdering = async (groupId: string | null) => {
    const toUpdate = mappings.filter((m) => selected.has(`${m.mediaType}:${m.tmdbId}`) && m.mediaType === "tv")
    if (toUpdate.length === 0) {
      import("sonner").then(({ toast }) => toast.error(t("ui.bulkNeedTv")))
      return
    }
    if (groupId === "tvdb" && !hasTvdbKey) {
      import("sonner").then(({ toast }) => toast.error(t("ui.epKeyMissingToast")))
      return
    }
    setBulkSaving(true)
    try {
      const results = await Promise.allSettled(
        toUpdate.map((m) =>
          http(`/api/mappings/${m.mediaType}:${m.tmdbId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...m, episodeGroupId: groupId }),
          })
        )
      )
      const failed = results.filter((r) => r.status === "rejected").length
      if (failed > 0) {
        import("sonner").then(({ toast }) => toast.error(`Errore su ${failed} poster`))
      } else {
        import("sonner").then(({ toast }) => toast.success(`Ordinamento aggiornato per ${toUpdate.length} serie`))
        setSelected(new Set())
        setSelectMode(false)
        await loadMappings()
      }
    } finally {
      setBulkSaving(false)
    }
  }

  // "Salva solo poster" in blocco: ricostruisce il payload cover-only dal
  // mapping salvato (stesso builder del singolo) → stile personalizzato
  // azzerato, il titolo segue i default globali.
  const bulkSaveCoverOnly = async () => {
    const items = mappings.filter((m) => selected.has(`${m.mediaType}:${m.tmdbId}`))
    if (items.length === 0) return
    setBulkSaving(true)
    try {
      const results = await Promise.allSettled(
        items.map(async (m) => {
          const img = (file: string | null | undefined, iso: string | null = null) =>
            file ? { file_path: file, iso_639_1: iso, vote_average: 0, width: 0, height: 0 } : null
          const body = buildCoverOnlyPayload({
            selected: toSearchResult({ id: m.tmdbId, media_type: m.mediaType, title: m.title, poster_path: m.originalPosterPath ?? m.posterPath }),
            previewPoster: img(m.customPosterUrl || m.posterPath, m.language ?? null),
            selectedBackdrop: img(m.customBackdropUrl || m.backdropPath),
            selectedLogo: img(m.logoPath),
            logoDisabled: m.logoDisabled === true,
            logoText: m.logoText ?? undefined,
            logoFont: m.logoFont ?? null,
            prevMapping: m,
            metaInfo: {
              genres: m.genreName ? [{ id: 0, name: m.genreName }] : undefined,
              voteAverage: m.voteAverage ?? undefined,
              type: m.tvType,
              status: m.tvStatus,
              release_date: m.releaseDate,
              first_air_date: m.firstAirDate,
              imdb_id: m.imdbId,
              wikidata_id: m.wikidataId,
            },
            lang,
            episodeGroupId: m.episodeGroupId,
            posterShape: m.posterShape ?? "poster",
          })
          if (!body) throw new Error("no cover")
          await http("/api/mappings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          })
        })
      )
      const failed = results.filter((r) => r.status === "rejected").length
      const { toast } = await import("sonner")
      if (failed > 0) toast.error(t("ui.saveError"))
      else {
        toast.success(t("ui.saveSuccess"))
        setSelected(new Set())
        setSelectMode(false)
      }
      await loadMappings()
    } finally {
      setBulkSaving(false)
    }
  }

  const countByCollection = useMemo(() => {
    const acc: Record<string, number> = {}
    for (const col of collections) {
      acc[col.id] = col.posterIds.filter((k) => mappings.some((m) => `${m.mediaType}:${m.tmdbId}` === k)).length
    }
    return acc
  }, [collections, mappings])

  // Filtro base senza formato: le due sezioni (verticale/orizzontale)
  // ripartiscono questi stessi item, così ricerca/tipo/collezione/ordinamento
  // valgono identici in entrambe.
  const baseFiltered = useMemo(() => {
    return mappings
      .filter((m) => {
        // deferredFilter: la digitazione resta a 60fps (input immediato),
        // la griglia rincorre a priorità bassa senza bloccare il keystroke.
        if (!m.title.toLowerCase().includes(deferredFilter.toLowerCase())) return false
        if (typeFilter === "movie" && m.mediaType !== "movie") return false
        if (typeFilter === "tv" && !(m.mediaType === "tv" && !(m.genreName || "").toLowerCase().includes("anim"))) return false
        if (typeFilter === "anime" && !(m.mediaType === "tv" && (m.genreName || "").toLowerCase().includes("anim"))) return false
        return true
      })
      .filter((m) => {
        if (!activeCollection) return true
        const key = `${m.mediaType}:${m.tmdbId}`
        const col = collections.find((c) => c.id === activeCollection)
        return col?.posterIds.includes(key) ?? false
      })
      .sort((a, b) => sortBy === "updated" ? b.updatedAt.localeCompare(a.updatedAt) : a.title.localeCompare(b.title))
  }, [mappings, deferredFilter, sortBy, typeFilter, activeCollection, collections])

  // Sezioni separate per formato: mai verticali e orizzontali mischiati.
  // Un titolo salvato in entrambi i formati (dual: poster + backdrop) compare
  // in entrambe le sezioni, con la tile che mostra la base di quel formato.
  const portraitItems = useMemo(
    () => baseFiltered
      .filter((m) => m.posterShape !== "landscape" || !!m.posterPath)
      .map((m) => (m.posterShape === "landscape" ? { ...m, posterShape: "poster" as const } : m)),
    [baseFiltered],
  )
  const landscapeItems = useMemo(
    () => baseFiltered
      .filter((m) => m.posterShape === "landscape" || !!m.backdropPath || !!m.customBackdropUrl)
      .map((m) => (m.posterShape === "landscape" ? m : { ...m, posterShape: "landscape" as const })),
    [baseFiltered],
  )
  const filtered = useMemo(() => {
    if (formatFilter === "poster") return portraitItems
    if (formatFilter === "landscape") return landscapeItems
    return baseFiltered
  }, [baseFiltered, portraitItems, landscapeItems, formatFilter])

  // Handler tile stabili (un solo oggetto): con memo le tile si ri-renderizzano
  // solo se le loro props cambiano (isSelected/count/confirming), non a ogni
  // tick del parent.
  const tileHandlers: TileHandlers = useMemo(() => ({
    select: (key: string) => toggleSelect(key),
    open: (m: Mapping) => navigateToPoster(toSearchResult({ id: m.tmdbId, media_type: m.mediaType, title: m.title, name: m.title, poster_path: m.posterPath }), "myposters"),
    // Morph tile → lightbox: la tile porta il nome della View Transition nello
    // stato vecchio, il poster del lightbox in quello nuovo.
    quickView: (m: Mapping, tileEl: HTMLElement | null) => {
      lightboxTileRef.current = tileEl
      setTransitionName(tileEl, QUICK_VIEW_VT)
      withViewTransition(() => {
        setTransitionName(tileEl, "")
        setLightbox({ mapping: m })
      })
    },
    remove: (m: Mapping) => setConfirmingKey(`${m.mediaType}:${m.tmdbId}`),
    confirmRemove: (m: Mapping) => {
      setConfirmingKey(null)
      void removeMapping(m)
    },
    cancelRemove: () => setConfirmingKey(null),
    toggleShape: (m: Mapping) => { void toggleMappingShape(m) },
  }), [toggleSelect, navigateToPoster, removeMapping, toggleMappingShape])
  // Conteggi collezioni pre-calcolati una volta: prima un .filter per tile a ogni render.
  const tileCollectionCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const c of collections) {
      for (const pid of c.posterIds) map.set(pid, (map.get(pid) ?? 0) + 1)
    }
    return map
  }, [collections])

  const renderTiles = useCallback((items: Mapping[]) => (
    items.map((m, idx) => {
      const key = `${m.mediaType}:${m.tmdbId}`
      return (
        <MoodBoardTile
          key={`${key}:${m.posterShape === "landscape" ? "l" : "p"}`}
          mapping={m}
          idx={idx}
          selectMode={selectMode}
          isSelected={selected.has(key)}
          confirming={confirmingKey === key}
          handlers={tileHandlers}
          collectionCount={tileCollectionCounts.get(key) ?? 0}
          t={t}
        />
      )
    })
  ), [selectMode, selected, confirmingKey, tileHandlers, tileCollectionCounts, t])

  useEffect(() => {
    if (!sortOpen) return
    const handler = (e: MouseEvent) => {
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) closeSortDropdown()
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [sortOpen, closeSortDropdown])

  // Shortcut "/" per il filtro titolo (non quando si sta già digitando)
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return
      const el = document.activeElement
      const isTyping = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || (el as HTMLElement).isContentEditable)
      if (!isTyping) {
        e.preventDefault()
        filterRef.current?.focus()
      }
    }
    addEventListener("keydown", fn)
    return () => removeEventListener("keydown", fn)
  }, [])

  return (
    <div className="pt-4 animate-fade-scale-in">
      {/* Header libreria: kicker + titolo + conteggio */}
      <section className="max-w-7xl mx-auto px-4 mb-6">
        <div className="flex flex-col md:flex-row md:items-end gap-4">
          <div className="text-center md:text-left">
            <span className="hero-kicker mb-3">
              <span className="dot" aria-hidden="true" />
              {t("ui.myPostersKicker")}
            </span>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-zinc-50 flex items-center justify-center md:justify-start gap-3">
              {t("ui.myPostersTitle")}
              <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-muted tabular-nums" aria-label={t("ui.statusPosterCount", { count: mappings.length })}>
                <PosterCountBadge count={mappings.length} />
              </span>
            </h1>
            <p className="text-sm text-muted mt-1">{t("ui.myPostersSubtitle")}</p>
          </div>
        </div>
      </section>
      {/* Barra di ricerca e controlli filtri/azioni */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5 mb-4 px-4 max-w-7xl mx-auto">
        {/* Ricerca e Filtri Tipo */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1">
          <div role="search" className="search-shell flex items-center h-10 rounded-xl transition duration-300 group w-full sm:w-64">
            <span className="shrink-0 pl-3 text-zinc-500 group-focus-within:text-zinc-300 transition-colors">
              <Search size={14} />
            </span>
            <input
              ref={filterRef}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("ui.filterPlaceholder")}
              aria-label={t("ui.filterPlaceholder")}
              className="flex-1 bg-transparent text-xs outline-none placeholder:text-muted focus:placeholder:text-muted px-2 h-full transition-colors duration-200"
            />
            {filter.length === 0 && (
              <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 mr-1.5 text-[10px] font-mono font-medium text-zinc-500 bg-white/[0.06] border border-white/10 rounded-md pointer-events-none select-none">
                /
              </kbd>
            )}
            {filter.length > 0 && (
              <button
                type="button"
                aria-label={t("ui.filterPlaceholder")}
                onClick={() => setFilter("")}
                className="shrink-0 w-6 h-6 mr-1.5 flex items-center justify-center bg-zinc-700/60 text-zinc-300 rounded-full hover:bg-zinc-600 active:scale-90 transition duration-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Segmented Type Control Chips */}
          <div className="flex items-center p-1 bg-surface rounded-xl border border-surface2/60 gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => setTypeFilter("all")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition duration-150 flex items-center gap-1.5 shrink-0 ${
                typeFilter === "all"
                  ? "bg-accent-orange/8 text-accent-orange border border-accent-orange/30 font-semibold shadow-sm"
                  : "text-muted hover:text-zinc-200 hover:bg-white/5 border border-transparent"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{t("ui.all")}</span>
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter("movie")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition duration-150 flex items-center gap-1.5 shrink-0 ${
                typeFilter === "movie"
                  ? "bg-accent-orange/8 text-accent-orange border border-accent-orange/30 font-semibold shadow-sm"
                  : "text-muted hover:text-zinc-200 hover:bg-white/5 border border-transparent"
              }`}
            >
              <Clapperboard className="w-3.5 h-3.5" />
              <span>{t("ui.filterMovie")}</span>
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter("tv")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition duration-150 flex items-center gap-1.5 shrink-0 ${
                typeFilter === "tv"
                  ? "bg-accent-orange/8 text-accent-orange border border-accent-orange/30 font-semibold shadow-sm"
                  : "text-muted hover:text-zinc-200 hover:bg-white/5 border border-transparent"
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span>{t("ui.filterSeries")}</span>
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter("anime")}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition duration-150 flex items-center gap-1.5 shrink-0 ${
                typeFilter === "anime"
                  ? "bg-accent-orange/8 text-accent-orange border border-accent-orange/30 font-semibold shadow-sm"
                  : "text-muted hover:text-zinc-200 hover:bg-white/5 border border-transparent"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t("ui.filterAnime")}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
          {/* Segmented Formato Canvas (dual-format) */}
          <div className="flex items-center p-1 bg-surface rounded-xl border border-surface2/60 gap-1 overflow-x-auto" role="group" aria-label={t("ui.posterShape")}>
            <button
              type="button"
              onClick={() => setFormatFilter("poster")}
              title={t("ui.posterShapePortrait")}
              aria-pressed={formatFilter === "poster"}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition duration-150 flex items-center gap-1.5 shrink-0 ${
                formatFilter === "poster"
                  ? "bg-accent-orange/8 text-accent-orange border border-accent-orange/30 font-semibold shadow-sm"
                  : "text-muted hover:text-zinc-200 hover:bg-white/5 border border-transparent"
              }`}
            >
              <RectangleVertical className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFormatFilter("landscape")}
              title={t("ui.posterShapeLandscape")}
              aria-pressed={formatFilter === "landscape"}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition duration-150 flex items-center gap-1.5 shrink-0 ${
                formatFilter === "landscape"
                  ? "bg-accent-orange/8 text-accent-orange border border-accent-orange/30 font-semibold shadow-sm"
                  : "text-muted hover:text-zinc-200 hover:bg-white/5 border border-transparent"
              }`}
            >
              <RectangleHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Vista: coverflow (sfoglia) / griglia (gestisci) */}
          <div className="flex items-center p-1 bg-surface rounded-xl border border-surface2/60 gap-1 shrink-0" role="group">
            {([["coverflow", GalleryHorizontalEnd, "ui.viewCoverflow"], ["grid", Grid2x2, "ui.viewGrid"]] as const).map(([v, Icon, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => changeBrowseView(v)}
                title={t(label)}
                aria-label={t(label)}
                aria-pressed={browseView === v}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition duration-150 flex items-center gap-1.5 ${
                  browseView === v
                    ? "bg-accent-orange/8 text-accent-orange border border-accent-orange/30 font-semibold shadow-sm"
                    : "text-muted hover:text-zinc-200 hover:bg-white/5 border border-transparent"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>
          </div>
        </div>

        {/* Azioni: Ordinamento, Selezione Multipla, Elimina Tutto */}
        <div className="flex items-center gap-1.5 shrink-0 self-end md:self-auto">
          <div className="relative" ref={sortRef}>
            <button
              type="button"
              aria-label={sortBy === "updated" ? t("ui.sortRecent") : t("ui.sortAZ")}
              onClick={() => setSortOpen((o) => !o)}
              className="flex items-center gap-1.5 h-10 px-3 rounded-xl text-xs font-medium bg-surface border border-surface2/60 text-muted hover:text-zinc-200 hover:bg-surface2 transition duration-150 press-scale"
            >
              {sortBy === "updated" ? <Calendar className="w-3.5 h-3.5 text-amber-400" /> : <ArrowUpAZ className="w-3.5 h-3.5 text-sky-400" />}
              <span className="truncate">{sortBy === "updated" ? t("ui.recent") : t("ui.sortAZ")}</span>
              <ChevronDown className="w-3 h-3 text-zinc-400" />
            </button>
            {(sortOpen || sortClosing) && (
              <div className={`absolute right-0 top-full mt-1.5 surface-card border-border/80 rounded-xl p-1.5 z-50 min-w-40 shadow-xl shadow-black/80 ${sortClosing ? "animate-fade-scale-out" : "animate-fade-scale-in"}`}>
                <button
                  type="button"
                  onClick={() => { setSortBy("updated"); closeSortDropdown() }}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-left transition duration-150 ${
                    sortBy === "updated" ? "bg-accent-orange/8 text-accent-orange font-semibold" : "text-zinc-300 hover:bg-surface2"
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  {t("ui.sortRecent")}
                </button>
                <button
                  type="button"
                  onClick={() => { setSortBy("alpha"); closeSortDropdown() }}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-left transition duration-150 ${
                    sortBy === "alpha" ? "bg-accent-orange/8 text-accent-orange font-semibold" : "text-zinc-300 hover:bg-surface2"
                  }`}
                >
                  <ArrowUpAZ className="w-3.5 h-3.5" />
                  {t("ui.sortAlpha")}
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            aria-label={selectMode ? t("ui.cancel") : t("ui.select")}
            onClick={() => { setSelectMode((v) => !v); setSelected(new Set()); setConfirmingKey(null) }}
            className={`h-10 px-3 rounded-xl text-xs font-medium transition duration-150 active:scale-95 flex items-center justify-center gap-1.5 border ${
              selectMode
                ? "bg-blue-500/20 text-blue-400 border-blue-500/40 shadow-sm"
                : "bg-surface border-surface2/60 text-muted hover:bg-surface2 hover:text-zinc-200"
            }`}
          >
            {selectMode ? <CheckSquare className="w-3.5 h-3.5 text-blue-400" /> : <Square className="w-3.5 h-3.5" />}
            <span>{selectMode ? t("ui.cancel") : t("ui.select")}</span>
          </button>

          {mappings.length > 0 && (
            <div className="relative">
              <button
                type="button"
                aria-label={t("ui.deleteAll")}
                onClick={() => setShowDeleteAll((v) => !v)}
                className="h-10 px-3 rounded-xl text-xs font-medium transition duration-150 bg-rose-500/10 border border-rose-500/25 text-rose-300 hover:bg-rose-500/20 hover:text-rose-200 active:scale-95 flex items-center justify-center press-scale"
                title={t("ui.deleteAll")}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <ConfirmDialog
                open={showDeleteAll}
                title={t("ui.confirmDeleteAll")}
                message={t("ui.confirmDeleteAllMsg", { count: mappings.length })}
                confirmLabel={t("ui.deleteAll")}
                onConfirm={deleteAll}
                onCancel={() => setShowDeleteAll(false)}
                inline
              />
            </div>
          )}
        </div>
      </div>

      {mappings.length > 0 && (
        <div className="px-4 max-w-7xl mx-auto mb-3">
          <CollectionBar
            collections={collections}
            activeId={activeCollection}
            onSelect={setActiveCollection}
            onCreate={createCollection}
            onRename={renameCollection}
            onDelete={(id) => { setConfirmDeleteCollection(id) }}
            countByCollection={countByCollection}
            totalCount={mappings.length}
            t={t}
          />
        </div>
      )}

      {selected.size > 0 && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 mb-4 mx-auto max-w-7xl w-full px-4 animate-fade-scale-in bg-surface/80 border border-surface2/80 rounded-2xl p-2.5">
          <span className="text-xs font-semibold text-zinc-200 tabular-nums">
            {t("ui.selectedCount", { count: selected.size })}
          </span>
          <div className="flex flex-wrap items-center gap-2 justify-end">
            <div className="flex items-center gap-1.5 bg-black/20 rounded-xl p-1 border border-white/5">
              <span className="text-[11px] text-zinc-400 px-1.5 hidden sm:inline-flex items-center gap-1"><ListOrdered className="w-3 h-3" /> {t("ui.ordering")}</span>
              <button
                type="button"
                disabled={bulkSaving}
                onClick={() => bulkSetOrdering("standard")}
                className="text-xs px-2.5 py-1 rounded-lg bg-surface2/60 text-zinc-200 hover:bg-surface2 border border-white/10 disabled:opacity-50"
                title={t("ui.setStandard")}
              >
                Standard
              </button>
              <button
                type="button"
                disabled={bulkSaving || !hasTvdbKey}
                onClick={() => bulkSetOrdering("tvdb")}
                className={`text-xs px-2.5 py-1 rounded-lg border disabled:opacity-50 ${!hasTvdbKey ? "bg-surface2/20 text-zinc-500 border-white/5 cursor-not-allowed" : "bg-surface2/60 text-zinc-200 hover:bg-surface2 border-white/10"}`}
                title={hasTvdbKey ? t("ui.setTvdb") : t("ui.tvdbKeyNeeded")}
              >
                TVDB
              </button>
              <button
                type="button"
                disabled={bulkSaving}
                onClick={() => bulkSetOrdering("anizip")}
                className="text-xs px-2.5 py-1 rounded-lg bg-surface2/60 text-zinc-200 hover:bg-surface2 border border-white/10 disabled:opacity-50"
                title={t("ui.setAnizip")}
              >
                AniZip
              </button>
            </div>
            <div className="relative">
              <button
                type="button"
                disabled={bulkSaving}
                onClick={() => setShowCoverOnly(true)}
                title={t("ui.saveCoverOnlyHint")}
                className="text-xs px-3 py-1.5 rounded-xl bg-surface2/60 text-zinc-200 hover:bg-surface2 border border-white/10 active:scale-95 transition duration-150 disabled:opacity-50"
              >
                {t("ui.saveCoverOnly")}
              </button>
              <ConfirmDialog
                open={showCoverOnly}
                title={`${t("ui.saveCoverOnly")} (${selected.size})`}
                message={t("ui.saveCoverOnlyHint")}
                confirmLabel={t("ui.saveCoverOnly")}
                onConfirm={() => { setShowCoverOnly(false); void bulkSaveCoverOnly() }}
                onCancel={() => setShowCoverOnly(false)}
              />
            </div>
            <button
              type="button"
              aria-label={t("ui.cancel")}
              onClick={() => { setSelectMode(false); setSelected(new Set()) }}
              className="text-xs text-muted hover:text-zinc-200 px-3 py-1.5 rounded-lg hover:bg-surface2 active:scale-95 transition duration-150"
            >
              {t("ui.cancel")}
            </button>
            <div className="relative">
              <button
                type="button"
                aria-label={t("ui.delete")}
                disabled={deleting}
                onClick={() => setShowDeleteSelected(true)}
                className="flex items-center gap-1.5 text-xs font-semibold text-rose-300 bg-rose-500/15 border border-rose-500/30 px-3.5 py-1.5 rounded-xl hover:bg-rose-500/25 active:scale-95 transition duration-150 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-3.5 h-3.5" /> {deleting ? t("ui.deleting") : t("ui.delete")}
              </button>
              <ConfirmDialog
                open={showDeleteSelected}
                title={t("ui.confirmDeleteSelected", { count: selected.size })}
                message={t("ui.confirmDeleteSelectedMsg", { count: selected.size })}
                confirmLabel={t("ui.delete")}
                onConfirm={() => { setShowDeleteSelected(false); void deleteSelected() }}
                onCancel={() => setShowDeleteSelected(false)}
              />
            </div>
          </div>
        </div>
      )}
      {filtered.length === 0 && (
        <div className="text-center py-16 animate-fade-scale-in">
          {mappings.length === 0 ? (
            <>
              <div className="relative h-[7.5rem] w-20 mx-auto mb-7" aria-hidden="true">
                <div className="absolute -inset-9 -z-10" style={{ background: "radial-gradient(circle, rgb(var(--accent-rgb) / 0.16), transparent 70%)" }} />
                <div className="absolute inset-0 rounded-xl border border-white/10 bg-white/[0.04] rotate-[-9deg]" />
                <div className="absolute inset-0 rounded-xl border border-white/10 bg-white/[0.04] rotate-[9deg]" />
                <div className="absolute inset-0 rounded-xl border border-accent-orange/45 bg-gradient-to-b from-accent-orange/[0.18] via-accent-orange/[0.06] to-transparent flex items-center justify-center shadow-[0_0_34px_rgb(var(--accent-rgb)/0.25)]">
                  <svg className="w-7 h-7 text-accent-orange drop-shadow-[0_2px_10px_rgb(var(--accent-rgb)/0.45)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" opacity="0.4"/>
                    <polygon points="10 8 16 12 10 16 10 8" fill="currentColor" stroke="none"/>
                  </svg>
                </div>
              </div>
              <p className="text-zinc-300 text-sm font-medium mb-1.5">{t("ui.emptyPosters")}</p>
              <p className="text-zinc-400 text-xs mb-6 max-w-xs mx-auto leading-relaxed">{t("ui.emptyPostersSub")}</p>
              <button type="button" onClick={goHome} className="px-6 py-3 btn-primary font-medium press-scale">
                {t("ui.searchCta")}
              </button>
            </>
          ) : activeCollection ? (
            <>
              <div className="relative mx-auto w-fit" aria-hidden="true">
                <div className="absolute -inset-6 -z-10" style={{ background: "radial-gradient(circle, rgb(var(--accent-rgb) / 0.14), transparent 70%)" }} />
                <div className="empty-state-illustration mb-4">
                  <svg className="w-10 h-10 text-zinc-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="8" y1="6" x2="21" y2="6" opacity="0.3"/>
                    <line x1="8" y1="12" x2="21" y2="12" opacity="0.3"/>
                    <line x1="8" y1="18" x2="21" y2="18" opacity="0.3"/>
                    <line x1="3" y1="6" x2="3.01" y2="6"/>
                    <line x1="3" y1="12" x2="3.01" y2="12"/>
                    <line x1="3" y1="18" x2="3.01" y2="18"/>
                  </svg>
                </div>
              </div>
              <p className="text-zinc-300 text-sm font-medium mb-1">{t("ui.emptyCollectionTitle")}</p>
              <p className="text-zinc-400 text-xs mb-4">{t("ui.emptyCollectionSub")}</p>
              <button type="button" onClick={() => setActiveCollection(null)} className="px-4 py-2 text-xs rounded-xl bg-surface hover:bg-surface2 text-zinc-300 transition-colors press-scale">
                {t("ui.showAllPosters", { count: mappings.length })}
              </button>
            </>
          ) : (
            <>
              <div className="relative mx-auto w-fit" aria-hidden="true">
                <div className="absolute -inset-6 -z-10" style={{ background: "radial-gradient(circle, rgb(var(--accent-rgb) / 0.14), transparent 70%)" }} />
                <div className="empty-state-illustration mb-4">
                  <svg className="w-10 h-10 text-zinc-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="8" y1="6" x2="21" y2="6" opacity="0.3"/>
                    <line x1="8" y1="12" x2="21" y2="12" opacity="0.3"/>
                    <line x1="8" y1="18" x2="21" y2="18" opacity="0.3"/>
                    <line x1="3" y1="6" x2="3.01" y2="6"/>
                    <line x1="3" y1="12" x2="3.01" y2="12"/>
                    <line x1="3" y1="18" x2="3.01" y2="18"/>
                  </svg>
                </div>
              </div>
              <p className="text-muted text-sm mb-1">{t("ui.noFilteredResults")}</p>
              <p className="text-zinc-400 text-xs">{t("ui.noFilteredResultsSub")}</p>
            </>
          )}
        </div>
      )}
      {/* Sezioni separate per formato (mai mischiati): con un filtro formato
          attivo si mostra la sola sezione, altrimenti prima i verticali 2:3
          poi gli orizzontali 16:9 con colonne più larghe. */}
      {/* Coverflow: sfoglia. La selezione multipla passa sempre dalla griglia. */}
      {browseView === "coverflow" && !selectMode ? (
        <PosterCoverflow
          items={filtered}
          onOpen={tileHandlers.open}
          t={t}
        />
      ) : formatFilter !== "all" ? (
        <div className={`mx-auto grid gap-x-3 gap-y-6 md:gap-x-5 md:gap-y-8 max-w-7xl px-4 ${formatFilter === "landscape" ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" : "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"}`}>
          {renderTiles(filtered)}
        </div>
      ) : (
        <>
          {portraitItems.length > 0 && (
            <section aria-label={t("ui.posterShapePortrait")}>
              <div className="mx-auto max-w-7xl px-4 mb-2 flex items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-200">{t("ui.posterShapePortrait")}</h2>
                <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-muted tabular-nums">{portraitItems.length}</span>
              </div>
              <div className="mx-auto grid gap-x-3 gap-y-6 md:gap-x-5 md:gap-y-8 max-w-7xl px-4 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {renderTiles(portraitItems)}
              </div>
            </section>
          )}
          {landscapeItems.length > 0 && (
            <section aria-label={t("ui.posterShapeLandscape")} className="mt-6">
              <div className="mx-auto max-w-7xl px-4 mb-2 flex items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-200">{t("ui.posterShapeLandscape")}</h2>
                <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-muted tabular-nums">{landscapeItems.length}</span>
              </div>
              <div className="mx-auto grid gap-x-3 gap-y-6 md:gap-x-5 md:gap-y-8 max-w-7xl px-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                {renderTiles(landscapeItems)}
              </div>
            </section>
          )}
        </>
      )}
      <PosterLightbox
        lightbox={lightbox}
        onClose={() => {
          const tileEl = lightboxTileRef.current
          const vt = withViewTransition(() => {
            setLightbox(null)
            setTransitionName(tileEl, QUICK_VIEW_VT)
          })
          if (vt) void vt.finished.finally(() => setTransitionName(tileEl, ""))
          else setTransitionName(tileEl, "")
        }}
        posterUrlFn={posterUrl}
        t={t}
        collections={collections}
        onAddToCollection={addToCollection}
        onRemoveFromCollection={removeFromCollection}
        lang={lang}
        onOpenEditor={() => {
          if (!lightbox) return
          const m = lightbox.mapping
          navigateToPoster(toSearchResult({ id: m.tmdbId, media_type: m.mediaType, title: m.title, name: m.title, poster_path: m.posterPath }), "myposters")
        }}
      />
      <ConfirmDialog
        open={confirmDeleteCollection !== null}
        title={t("ui.confirmDeleteCollection")}
        message={confirmDeleteCollection ? t("ui.confirmDeleteCollectionMsg", { name: collections.find((c) => c.id === confirmDeleteCollection)?.name ?? "" }) : ""}
        confirmLabel={t("ui.delete")}
        onConfirm={() => {
          const id = confirmDeleteCollection
          setConfirmDeleteCollection(null)
          if (!id) return
          if (activeCollection === id) setActiveCollection(null)
          deleteCollection(id)
        }}
        onCancel={() => setConfirmDeleteCollection(null)}
      />
    </div>
  )
}
