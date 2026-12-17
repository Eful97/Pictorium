"use client"

import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { getRegionDef } from "@/lib/regions"
import { toSearchResult, type CustomCatalogConfig } from "@/lib/types"
import { PICTORIUM_CATALOGS, normalizeCatalogId, regionJwName } from "@/lib/catalog-definitions"
import { rankingSourceCatalogName } from "@/lib/ranking-source"
import { resolveEffectiveCatalogDisplayName } from "@/lib/seasonal-theme"
import { useState, useEffect, useMemo, useRef, useCallback, type ReactNode } from "react"
import { Modal } from "@/components/ui/Modal"
import { catalogStatusErrorKey } from "@/lib/catalog-provider-detect"
import { SimklCard, type SimklCardItem } from "@/components/SimklCard"
import { CustomCatalogModal } from "@/components/CustomCatalogModal"
import { AddonCatalogModal } from "@/components/AddonCatalogModal"
import { RankingSourceSection } from "@/components/RankingSourceSection"
import { CatalogManagerModal } from "@/components/CatalogManagerModal"
import { rankingSourceBrowsingName, resolveCatalogDisplayName } from "@/lib/ranking-source"
import { posterUrl } from "@/lib/utils"
import { userFetch } from "@/lib/http"
import { currentPathUuid } from "@/lib/user-token"
import { ChevronDown, X, Check, ListPlus, Plus, Trash2, Film, Tv, Shuffle, Power, SlidersHorizontal, Home, RefreshCw } from "lucide-react"
import { StreamingCatalogDialog } from "@/components/StreamingCatalogDialog"
import { JwDynamicCatalogDialog } from "@/components/JwDynamicCatalogDialog"
import { MenuItem } from "@/components/ui/MenuItem"
import { StreamingCatalogCard } from "@/components/StreamingCatalogCard"
import { CatalogSourceBadge } from "@/components/CatalogSourceBadge"
import { PublicationLine } from "@/components/PublicationLine"
import { sanitizeGenericStreamingSelections, streamingCatalogName, genericStreamingCatalogName, genericVariantLabel } from "@/lib/streaming-catalogs"
import { isStreamingOptIn as isOptInMode, orderGenericStreamingEntries, derivedIdsForGenericSelection, countryToChartSlug } from "@/lib/streaming-catalog-client"
import { pairCuratedLists } from "@/lib/streaming-pairing"
import { resolveDefaultTop20Visibility } from "@/lib/default-lists-reset"
import { resolveRankingSource } from "@/lib/ranking-source"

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

/** Coppia di contenitori Film | Serie affiancati sulla stessa riga (2 colonne su desktop). */
function CatalogPair({
  movies,
  tv,
  totalMovies,
  totalTv,
  movieTitle,
  tvTitle,
  movieGridTitle,
  tvGridTitle,
  openGrid,
  onItemClick,
  savedKeys,
  showEmpty,
  movieFooter,
  tvFooter,
  movieRemove,
  tvRemove,
  moviePublication,
  tvPublication,
}: {
  movies: SimklCardItem[]
  tv: SimklCardItem[]
  totalMovies: number
  totalTv: number
  movieTitle: string
  tvTitle: string
  movieGridTitle: string
  tvGridTitle: string
  openGrid: (items: GridViewItem[], title: string, section: "movie" | "tv") => void
  onItemClick: (item: SimklCardItem) => void
  savedKeys: Set<string>
  /** Se true, rende anche le sezioni vuote (cataloghi mixed con preview
   * sbilanciata: la sezione assente in preview resta cliccabile e carica il
   * full filtrato alla prima apertura). */
  showEmpty?: boolean
  /** Optional per-section footer adornment (source icon beside the counter).
   * Each slot carries its OWN effective source: a custom-sourced slot never
   * wears a JustWatch mark because the sibling slot is still JustWatch. */
  movieFooter?: ReactNode
  tvFooter?: ReactNode
  /** Optional per-section single remove (footer trash, that list only). */
  movieRemove?: { onRemove: () => void; label: string }
  tvRemove?: { onRemove: () => void; label: string }
  /**
   * Per-slot Pictorium publication stamp (ms epoch) of the served list, or
   * null when unknown (no genuine pin / legacy live lists). Rendered as a
   * discreet localized line under each card; null shows the honest
   * "update time unavailable" line instead of an invented date.
   */
  moviePublication?: number | null
  tvPublication?: number | null
}) {
  const hasMovies = movies.length > 0
  const hasTv = tv.length > 0
  const showMovies = hasMovies || !!showEmpty
  const showTv = hasTv || !!showEmpty
  if (!showMovies && !showTv) return null

  const toGrid = (list: SimklCardItem[]): GridViewItem[] => toGridItems(list)

  return (
    <div className={`grid gap-3 ${showMovies && showTv ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"}`}>
      {showMovies && (
        <SimklCard
          className="simkl-list-card--fill"
          items={movies}
          title={movieTitle}
          totalCount={totalMovies}
          onClick={() => openGrid(toGrid(movies), movieGridTitle, "movie")}
          onItemClick={onItemClick}
          savedKeys={savedKeys}
          footerAdornment={movieFooter}
          onRemove={movieRemove?.onRemove}
          removeLabel={movieRemove?.label}
          publication={<PublicationLine value={moviePublication ?? null} />}
        />
      )}
      {showTv && (
        <SimklCard
          className="simkl-list-card--fill"
          items={tv}
          title={tvTitle}
          totalCount={totalTv}
          onClick={() => openGrid(toGrid(tv), tvGridTitle, "tv")}
          onItemClick={onItemClick}
          savedKeys={savedKeys}
          footerAdornment={tvFooter}
          onRemove={tvRemove?.onRemove}
          removeLabel={tvRemove?.label}
          publication={<PublicationLine value={tvPublication ?? null} />}
        />
      )}
    </div>
  )
}

/**
 * MDBList snoak credit for the built-in anime slots: the mdblist.svg icon
 * links the exact upstream list (movies vs series), new tab, icon-only.
 * The card root is a div role=button: click/keyboard propagation is stopped
 * so the credit link never opens the list grid (same pattern as the card
 * trash button). The link itself carries the accessible name.
 */
const ANIME_MOVIE_LIST_URL = "https://mdblist.com/lists/snoak/trending-anime-movies"
const ANIME_SERIES_LIST_URL = "https://mdblist.com/lists/snoak/trending-anime-shows"

function AnimeCreditLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") e.stopPropagation()
      }}
      className="inline-flex items-center shrink-0"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- static local SVG badge (no optimization benefit from next/image); the link carries the accessible name */}
      <img src="/rating/mdblist.svg" alt="" aria-hidden="true" className="w-5 h-5 shrink-0" loading="lazy" decoding="async" />
    </a>
  )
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

/** Server catalog-id prefix per client platform slug (vedi PLATFORM_SLUGS). */
const PLATFORM_CATALOG_PREFIX: Record<string, string> = {
  netflix: "netflix",
  "amazon-prime": "prime",
  disney: "disney",
  now: "now",
  "apple-tv": "apple",
  "hbo-max": "hbo",
  "paramount-plus": "paramount",
  crunchyroll: "crunchyroll",
}

interface CatalogPage {
  items: SimklCardItem[]
  total: number | null
  nextOffset: number | null
}

interface CustomGridSource {
  kind: "custom"
  cat: import("@/lib/types").CustomCatalogConfig
  section: "movie" | "tv"
}

interface BuiltinGridSource {
  kind: "builtin"
  movieId: string
  seriesId: string
  section: "movie" | "tv"
}

type GridSource = CustomGridSource | BuiltinGridSource

function isCustomGridSource(source: GridSource): source is CustomGridSource {
  return source.kind === "custom"
}

const CUSTOM_PAGE_SIZE = 30
const CUSTOM_CACHE_TTL = 5 * 60 * 1000
const customPageCache = new Map<string, { page: CatalogPage; expires: number }>()

function customItemsUrl(url: string, tmdbKey: string, mdblistApiKey: string, limit: number, datasetId?: string, skip?: number, section?: "movie" | "tv", addon?: { manifestUrl: string; catalogId: string; catalogType: string }): string {
  if (addon) {
    const params = new URLSearchParams({
      url: addon.manifestUrl,
      catalogId: addon.catalogId,
      type: addon.catalogType,
      limit: String(limit),
    })
    if (tmdbKey) params.set("api_key", tmdbKey)
    if (skip !== undefined) params.set("skip", String(skip))
    return `/api/stremio-addon/items?${params.toString()}`
  }
  const params = new URLSearchParams({
    url,
    api_key: tmdbKey || "",
    mdblist_key: mdblistApiKey || "",
    limit: String(limit),
  })
  if (skip !== undefined) params.set("skip", String(skip))
  if (section) params.set("media_type", section)
  if (datasetId) params.set("dataset", datasetId)
  return `/api/mdblist/custom?${params.toString()}`
}

async function fetchCustomItems(url: string, signal?: AbortSignal): Promise<CatalogPage> {
  // userFetch (mai fetch grezzo): sui path /u/<uuid> aggiunge ?u= + token così
  // il server risolve le chiavi salvate nel profilo (con fetch grezzo le
  // copertine restavano vuote in multi-user pur funzionando in locale).
  const cacheKey = (currentPathUuid() || "") + "|" + url
  const cached = customPageCache.get(cacheKey)
  if (cached && cached.expires > Date.now()) return cached.page
  const res = await userFetch(url, { signal })
  const data = await res.json().catch(() => null)
  if (!res.ok || !Array.isArray(data?.items)) throw new Error("ui.catalogsError")
  if (data.status && data.status !== "ok" && data.status !== "empty") {
    throw new Error(catalogStatusErrorKey(data.status, data.provider))
  }
  signal?.throwIfAborted()
  const page: CatalogPage = { items: data.items, total: typeof data.total === "number" ? data.total : null, nextOffset: typeof data.nextOffset === "number" ? data.nextOffset : null }
  if (customPageCache.size >= 20) customPageCache.delete(customPageCache.keys().next().value!)
  customPageCache.set(cacheKey, { page, expires: Date.now() + CUSTOM_CACHE_TTL })
  return page
}

function CustomCatalogEntry({
  cat,
  openGrid,
  onItemClick,
  savedKeys,
  toggleCustomCatalog,
  removeCustomCatalog,
  homeDisabledCatalogIds,
  toggleCatalogHome,
  tmdbKey,
  mdblistApiKey,
  registerRefresh,
}: {
  cat: import("@/lib/types").CustomCatalogConfig
  openGrid: (items: GridViewItem[], title: string, notice?: string, source?: GridSource) => void
  onItemClick: (item: SimklCardItem, listName?: string) => void
  savedKeys: Set<string>
  toggleCustomCatalog: (id: string) => void
  removeCustomCatalog: (id: string) => void
  homeDisabledCatalogIds: string[]
  toggleCatalogHome: (id: string) => void
  tmdbKey: string
  mdblistApiKey: string
  registerRefresh: (id: string, refresh: (() => Promise<boolean>) | null) => void
}) {
  const { t } = useT()
  const catalogRenames = usePSelector((v) => v.catalogRenames)
  const [items, setItems] = useState<SimklCardItem[]>([])
  // Visibilità emoji solo display: il nome salvato (cat.name) resta intatto.
  const showEmojis = usePSelector((v) => v.catalogShowEmojis)
  const displayName = resolveCatalogDisplayName(cat.name, showEmojis)
  const [total, setTotal] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const previewControllerRef = useRef<AbortController | null>(null)
  const isEnabled = cat.enabled !== false
  // Click su tile: il nome effettivo della sezione (rename vince) viaggia
  // come contesto effimero verso la preview editor (mai dal titolo film).
  const handleItemClick = (item: SimklCardItem) => {
    const section = (item.media_type || item.mediaType) === "movie" ? ("movie" as const) : ("tv" as const)
    onItemClick(item, effectiveCustomListName(cat, section, catalogRenames))
  }
  const isHomeVisible = !homeDisabledCatalogIds.includes(cat.id)
  const isMixed = cat.type === "mixed"
  const isMovie = cat.type === "movie"

  const namespaceUuid = currentPathUuid()

  const loadPreview = useCallback(async (): Promise<boolean> => {
    previewControllerRef.current?.abort()
    const ctrl = new AbortController()
    previewControllerRef.current = ctrl
    setLoading(true)
    setLoadError(null)
    try {
      const data = await fetchCustomItems(customItemsUrl(cat.url, tmdbKey, mdblistApiKey, CUSTOM_PAGE_SIZE, cat.datasetId, undefined, undefined, cat.addon), AbortSignal.any([ctrl.signal, AbortSignal.timeout(30000)]))
      if (ctrl.signal.aborted) return false
      setItems(data.items)
      setTotal(data.total)
      return true
    } catch (error) {
      if (!ctrl.signal.aborted) setLoadError(error instanceof Error && error.message.startsWith("ui.") ? error.message : "ui.catalogsError")
      return false
    } finally {
      if (!ctrl.signal.aborted) setLoading(false)
    }
  }, [cat.url, cat.datasetId, cat.addon, tmdbKey, mdblistApiKey])

  useEffect(() => {
    registerRefresh(cat.id, loadPreview)
    void loadPreview()
    return () => {
      registerRefresh(cat.id, null)
      previewControllerRef.current?.abort()
    }
  }, [cat.id, namespaceUuid, loadPreview, registerRefresh])

  const expandAndOpen = (_preview: GridViewItem[], title: string, section: "movie" | "tv") => {
    openGrid([], title, undefined, { kind: "custom", cat, section })
  }

  const movies = items.filter((it) => (it.media_type || it.mediaType) === "movie")
  const tv = items.filter((it) => (it.media_type || it.mediaType) !== "movie")

  return (
    <div className={`relative p-4 rounded-2xl border transition duration-200 ${
      isEnabled ? "bg-surface border-white/10 shadow-sm" : "bg-surface/40 border-white/5 opacity-60"
    }`}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wider ${
            isMixed
              ? "bg-amber-500/15 text-amber-400 border border-amber-500/20"
              : isMovie
              ? "bg-blue-500/15 text-blue-400 border border-blue-500/20"
              : "bg-purple-500/15 text-purple-400 border border-purple-500/20"
          }`}>
            {isMixed ? <Shuffle className="w-3 h-3" /> : isMovie ? <Film className="w-3 h-3" /> : <Tv className="w-3 h-3" />}
            {isMixed ? t("ui.mixedType") : isMovie ? t("ui.movie") : t("ui.tvSeries")}
          </span>
          <h3 className="text-base font-bold text-foreground line-clamp-1">{displayName}</h3>
          {cat.addon && (
            <span className="shrink-0 text-[10px] text-muted truncate max-w-48" title={cat.addon.manifestUrl}>
              {(() => { try { return new URL(cat.addon.manifestUrl).hostname } catch { return cat.addon.manifestUrl } })()} · {cat.addon.catalogId}
            </span>
          )}
          {total !== null && total > items.length && (
            <span className="shrink-0 text-[10px] text-muted">
              {total} {total === 1 ? t("ui.itemOne") : t("ui.itemMany")}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleCatalogHome(cat.id)}
            title={
              isHomeVisible
                ? t("ui.homeVisible")
                : t("ui.homeHidden")
            }
            className={`p-1.5 rounded-lg border transition-colors ${
              isHomeVisible
                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/25"
                : "bg-white/5 border-white/5 text-muted hover:text-white"
            }`}
          >
            <Home className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => toggleCustomCatalog(cat.id)}
            title={isEnabled ? t("ui.disableStremio") : t("ui.enableStremio")}
            className={`p-1.5 rounded-lg border transition-colors ${
              isEnabled
                ? "bg-accent-orange/15 border-accent-orange/30 text-accent-orange hover:bg-accent-orange/25"
                : "bg-white/5 border-white/5 text-muted hover:text-white"
            }`}
          >
            <Power className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => removeCustomCatalog(cat.id)}
            title={t("ui.deleteCatalog")}
            className="p-1.5 rounded-lg border border-white/5 text-muted hover:text-red-400 hover:bg-red-500/10 hover:border-red-500/20 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="h-28 flex items-center justify-center rounded-xl bg-black/20 border border-white/5 text-xs text-muted">
          <div className="w-4 h-4 border-2 border-accent-orange/30 border-t-accent-orange rounded-full animate-spin mr-2" />
          {t("ui.customLoadingTitles")}
        </div>
      ) : loadError ? (
        <div className="p-3 rounded-xl bg-black/20 border border-white/5 text-xs text-muted flex items-center justify-between gap-2">
          <span>{t(loadError)}</span>
          <button
            type="button"
            onClick={() => { void loadPreview() }}
            className="shrink-0 px-2.5 py-1 rounded-lg bg-surface2/60 text-zinc-200 hover:bg-surface2 border border-white/10 transition-colors"
          >
            {t("ui.retry")}
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="p-3 rounded-xl bg-black/20 border border-white/5 text-xs text-muted">
          {t("ui.customNoTitles")}
        </div>
      ) : isMixed ? (
        <CatalogPair
          movies={movies}
          tv={tv}
          totalMovies={movies.length}
          totalTv={tv.length}
          movieTitle={`${displayName} — ${t("ui.movie")}`}
          tvTitle={`${displayName} — ${t("ui.tvSeries")}`}
          movieGridTitle={`${displayName} — ${t("ui.movie")}`}
          tvGridTitle={`${displayName} — ${t("ui.tvSeries")}`}
          openGrid={(gridItems, title, section) => {
            void expandAndOpen(gridItems, title, section)
          }}
          onItemClick={handleItemClick}
          savedKeys={savedKeys}
          showEmpty
          moviePublication={null}
          tvPublication={null}
        />
      ) : isMovie ? (
        <CatalogPair
          movies={movies.length > 0 ? movies : items}
          tv={[]}
          totalMovies={movies.length > 0 ? movies.length : items.length}
          totalTv={0}
          movieTitle={displayName}
          tvTitle=""
          moviePublication={null}
          tvPublication={null}
          movieGridTitle={displayName}
          tvGridTitle=""
          openGrid={(gridItems, title, section) => {
            void expandAndOpen(gridItems, title, section)
          }}
          onItemClick={handleItemClick}
          savedKeys={savedKeys}
        />
      ) : (
        <CatalogPair
          movies={[]}
          tv={tv.length > 0 ? tv : items}
          totalMovies={0}
          totalTv={tv.length > 0 ? tv.length : items.length}
          movieTitle=""
          tvTitle={displayName}
          moviePublication={null}
          tvPublication={null}
          movieGridTitle=""
          tvGridTitle={displayName}
          openGrid={(gridItems, title, section) => {
            void expandAndOpen(gridItems, title, section)
          }}
          onItemClick={handleItemClick}
          savedKeys={savedKeys}
        />
      )}
    </div>
  )
}

function PlatformSection({ slug, selected, loadPlatform, children }: {
  slug: string
  selected: boolean
  loadPlatform: (slug: string) => Promise<boolean>
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (selected) {
      void loadPlatform(slug)
      return
    }
    if (typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { void loadPlatform(slug); observer.disconnect() }
    }, { rootMargin: "100px" })
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [slug, selected, loadPlatform])
  return <div ref={ref} className="mb-6 last:mb-0 min-h-48">{children}</div>
}

export function CataloghiView() {
  const trending = usePSelector((v) => v.trending)
  const trendingStatus = usePSelector((v) => v.trendingStatus)
  const trendingUpdatedAt = usePSelector((v) => v.trendingUpdatedAt)
  const animeUpdatedAt = usePSelector((v) => v.animeUpdatedAt)
  const animeStatus = usePSelector((v) => v.animeStatus)
  const animeSource = usePSelector((v) => v.animeSource)
  const platformErrors = usePSelector((v) => v.platformErrors)
  const loadPlatform = usePSelector((v) => v.loadPlatform)
  const mappings = usePSelector((v) => v.mappings)
  const navigateToPoster = usePSelector((v) => v.navigateToPoster)
  const STREAMING_PLATFORMS = usePSelector((v) => v.STREAMING_PLATFORMS)
  const mdblistAnimeList = usePSelector((v) => v.mdblistAnimeList)
  const router = usePSelector((v) => v.router)
  const streamingCharts = usePSelector((v) => v.streamingCharts)
  const refreshLists = usePSelector((v) => v.refreshLists)
  const customCatalogs = usePSelector((v) => v.customCatalogs)
  const removeCustomCatalog = usePSelector((v) => v.removeCustomCatalog)
  const toggleCustomCatalog = usePSelector((v) => v.toggleCustomCatalog)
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
  const removeStreamingSelection = usePSelector((v) => v.removeStreamingSelection)
  const currentUserId = usePSelector((v) => v.currentUserId)
  const homeDisabledCatalogIds = usePSelector((v) => v.homeDisabledCatalogIds)
  const toggleCatalogHome = usePSelector((v) => v.toggleCatalogHome)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const serverHasTmdbKey = usePSelector((v) => v.serverHasTmdbKey)
  const hasKey = !!tmdbKey || serverHasTmdbKey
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
  const rankingSelection = {
    customCatalogs,
    streamingSelections: streamingSelectionsState,
    rankingSourceMovie,
    rankingSourceSeries,
  }
  // Sanitized explicit selections (invalid stored entries are dropped, never
  // served); absent stays absent (legacy mode). Generic universe: the same
  // provider in multiple countries/sources/variants stays distinct.
  const streamingSelections = useMemo(
    () => sanitizeGenericStreamingSelections(streamingSelectionsState ?? undefined) ?? [],
    [streamingSelectionsState],
  )
  const isStreamingOptIn = isOptInMode(streamingSelectionsState)
  const enabledStreamingSelections = useMemo(
    () => streamingSelections.filter((s) => s.enabled !== false),
    [streamingSelections],
  )
  const orderedStreamingSelections = useMemo(
    () => orderGenericStreamingEntries(enabledStreamingSelections, catalogOrder),
    [enabledStreamingSelections, catalogOrder],
  )
  /**
   * One rendered box per actual derived list (never a group render that a
   * single trash would wipe): legacy entries keep byte-identical ids/names,
   * new ids carry source/variant. Titles follow renames, like the manifest.
   * `chartSlug` is the fetch identity (legacy codes normalize to it) and the
   * ONLY pairing key below: lists pair only on the full matching descriptor
   * (service + chart slug + source policy + variant) — never across sources,
   * countries or variants, even when the winning FP/JW source differs per
   * section (each box keeps its own actual-source footer).
   */
  const curatedLists = useMemo(
    () =>
      orderedStreamingSelections.flatMap((sel) =>
        derivedIdsForGenericSelection(sel).map((catalogId, idx) => {
          const section = sel.sections[idx]
          const baseName = sel.legacy
            ? streamingCatalogName(sel.service as import("@/lib/streaming-catalogs").StreamingService, sel.country, section as "movies" | "series")
            : genericStreamingCatalogName(sel.service, sel.chartSlug, section, sel.variant)
          return {
            key: catalogId,
            catalogId,
            title: catalogRenames[catalogId]?.trim() || baseName,
            service: sel.service,
            country: sel.country,
            chartSlug: sel.legacy ? countryToChartSlug(sel.country) : sel.chartSlug,
            source: sel.source,
            variant: sel.variant,
            section,
          }
        }),
      ),
    [orderedStreamingSelections, catalogRenames],
  )
  /**
   * Visual pairing mirroring the general JW Top 20. Pure helper
   * `pairCuratedLists` (own unit tests) implements the two-phase contract;
   * Stremio mapping/persistence are untouched.
   */
  const curatedGroups = useMemo(() => pairCuratedLists(curatedLists), [curatedLists])
  // The general JW boxes carry the JustWatch logo ONLY while their own slot
  // really resolves to JustWatch (any custom ranking override hides it — a
  // custom-sourced row must never wear the JW mark). Per-slot, never a global
  // both-slots flag: a custom movies slot must not brand custom as JW while
  // the actual JW series slot still gets its icon.
  const jwMovieIsRealJw = resolveRankingSource(rankingSelection, "movie").kind === "justwatch"
  const jwSeriesIsRealJw = resolveRankingSource(rankingSelection, "series").kind === "justwatch"
  // Per-default removal: each factory list renders independently — removing
  // the movies row never hides the series row (and vice versa). A removed
  // row recovers via the manager factory reset; its data keeps loading.
  const { showMovies: showJwMovies, showSeries: showJwSeries } =
    resolveDefaultTop20Visibility(disabledCatalogIds)
  // Anime rows follow the manifest: a disabled anime catalog id hides its
  // section (genuine-new spaces disable both via disabledCatalogIds).
  const showAnimeMovies = !disabledCatalogIds.includes("pictorium-anime-movies")
  const showAnimeSeries = !disabledCatalogIds.includes("pictorium-anime")
  const platformFilters = useMemo(() => {
    const base = [
      { id: "all", label: t("ui.all") },
      { id: "custom", label: t("ui.customCatalogs") },
      { id: "justwatch", label: "JustWatch" },
    ]
    // Curated mode replaces the historical platform charts with the chosen
    // lists: their filters (and sections) are hidden, never loaded.
    if (!isStreamingOptIn) {
      base.push(
        { id: "netflix", label: "Netflix" },
        { id: "amazon-prime", label: "Prime Video" },
        { id: "disney", label: "Disney+" },
        { id: "now", label: "NOW / Sky" },
        { id: "apple-tv", label: "Apple TV+" },
        { id: "hbo-max", label: "HBO Max" },
        { id: "paramount-plus", label: "Paramount+" },
        { id: "crunchyroll", label: "Crunchyroll" },
      )
    }
    if (showAnimeMovies || showAnimeSeries) base.push({ id: "anime", label: "Anime" })
    return base
  }, [t, isStreamingOptIn, showAnimeMovies, showAnimeSeries])
  const ed = usePosterEditor()
  const activeRegion = getRegionDef(ed.defaultRegion)
  const regionFlag = activeRegion.flag
  // Nomi riga/griglia del blocco JustWatch: stessa precedenza del manifest
  // Stremio e del CatalogManagerModal (rinomine utente > nome fonte ranking >
  // default). La navigazione usa la variante browsing (popular/trending senza
  // bandiera anche con emoji ON: browsing display vs nomi canonici/export con
  // bandiera in manager/manifest); per charts resta il legacy generico così
  // il flusso default è byte-identico. Mai mapping stringhe duplicato qui.
  const jwMovieRename = catalogRenames?.["pictorium-jw-movies"]?.trim() || null
  const jwSeriesRename = catalogRenames?.["pictorium-jw-series"]?.trim() || null
  const jwMovieRankingName = rankingSourceBrowsingName("pictorium-jw-movies", "movie", rankingSelection, activeRegion)
  const jwSeriesRankingName = rankingSourceBrowsingName("pictorium-jw-series", "series", rankingSelection, activeRegion)
  // Visibilità emoji solo display: rinomine salvate e nomi fonte dinamici
  // restano intatti e continuano ad aggiornarsi anche mentre nascosti.
  const jwMovieTitle = resolveCatalogDisplayName(jwMovieRename ?? jwMovieRankingName ?? `${t("ui.movie")} — Top 20`, catalogShowEmojis)
  const jwSeriesTitle = resolveCatalogDisplayName(jwSeriesRename ?? jwSeriesRankingName ?? `${t("ui.tvSeries")} — Top 20`, catalogShowEmojis)
  const jwMovieGridTitle = resolveCatalogDisplayName(jwMovieRename ?? jwMovieRankingName ?? `JustWatch — ${t("ui.movie")}`, catalogShowEmojis)
  const jwSeriesGridTitle = resolveCatalogDisplayName(jwSeriesRename ?? jwSeriesRankingName ?? `JustWatch — ${t("ui.tvSeries")}`, catalogShowEmojis)
  // Sezione mista (popular/trending/custom/rename su uno slot): l'intestazione
  // "JustWatch Top 20" sarebbe falsa, si usa il titolo neutro della fonte.
  const isJwSourceCustomized = Boolean(jwMovieRename ?? jwMovieRankingName ?? jwSeriesRename ?? jwSeriesRankingName)
  const jwSectionBase = isJwSourceCustomized ? t("ui.rankingSourceTitle") : t("ui.justwatchTop20")
  const jwSectionHeading = catalogShowEmojis !== false ? `${jwSectionBase} ${regionFlag}` : jwSectionBase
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
  const movieTrending = trending.filter((r) => r.media_type === "movie").slice(0, 20)
  const tvTrending = trending.filter((r) => r.media_type === "tv").slice(0, 20)
  const animeMovies = mdblistAnimeList.filter((r) => r.media_type === "movie")
  const animeTv = mdblistAnimeList.filter((r) => r.media_type !== "movie")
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
  const [platformFilter, setPlatformFilter] = useState<string>("all")
  const [isAddCustomOpen, setIsAddCustomOpen] = useState(false)
  const [isAddAddonOpen, setIsAddAddonOpen] = useState(false)
  const [isManagerOpen, setIsManagerOpen] = useState(false)
  const [isStreamDialogOpen, setIsStreamDialogOpen] = useState(false)
  const [isJwDynOpen, setIsJwDynOpen] = useState(false)
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false)
  const addMenuRef = useRef<HTMLDivElement>(null)
  // Listener sul documento, non un backdrop `fixed`: la vista ha un transform
  // (animazione d'entrata) che lo confinerebbe al riquadro centrale.
  useEffect(() => {
    if (!isAddMenuOpen) return
    const close = (e: PointerEvent) => {
      if (!addMenuRef.current?.contains(e.target as Node)) setIsAddMenuOpen(false)
    }
    document.addEventListener("pointerdown", close)
    return () => document.removeEventListener("pointerdown", close)
  }, [isAddMenuOpen])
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
  // Click da sezioni built-in (Film/Serie affiancate): il nome effettivo del
  // catalogo del media-type cliccato viaggia come contesto effimero.
  // (Il client chiama la TV `tv`, gli helper server `series`: si mappa qui.)
  const navigateToBuiltinItem = (movieId: string, seriesId: string) => (item: SimklCardItem) => {
    const slot = (item.media_type || item.mediaType) === "movie" ? ("movie" as const) : ("series" as const)
    navigateToItem(item, builtinListName(slot === "movie" ? movieId : seriesId, slot))
  }
  // Click da sezione piattaforma (slug client → prefisso id server).
  const navigateToPlatformItem = (slug: string) => {
    const prefix = PLATFORM_CATALOG_PREFIX[slug] ?? slug
    return navigateToBuiltinItem(`pictorium-${prefix}-movies`, `pictorium-${prefix}-series`)
  }

  const customRefreshers = useRef(new Map<string, () => Promise<boolean>>())
  const registerRefresh = useCallback((id: string, refresh: (() => Promise<boolean>) | null) => {
    if (refresh) customRefreshers.current.set(id, refresh)
    else customRefreshers.current.delete(id)
  }, [])
  // Curated Top 10 cards register here with the same contract (key = entry),
  // so the header refresh also reloads the chosen lists — and only those.
  const streamRefreshers = useRef(new Map<string, () => Promise<boolean>>())
  const registerStreamRefresh = useCallback((id: string, refresh: (() => Promise<boolean>) | null) => {
    if (refresh) streamRefreshers.current.set(id, refresh)
    else streamRefreshers.current.delete(id)
  }, [])
  const refreshCatalogs = async () => {
    setRefreshing(true)
    try {
      await refreshLists(async () => {
        customPageCache.clear()
        const results = await Promise.allSettled([
          ...Array.from(customRefreshers.current.values(), (refresh) => refresh()),
          ...Array.from(streamRefreshers.current.values(), (refresh) => refresh()),
        ])
        return results.filter((result) => result.status === "rejected" || !result.value).length
      })
    } finally { setRefreshing(false) }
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

  // Entering curated mode (or disabling all anime) invalidates platform/anime
  // filters: coerce back to "all" instead of showing an empty view.
  useEffect(() => {
    const animeOk = platformFilter !== "anime" || showAnimeMovies || showAnimeSeries
    const legacyOk =
      !isStreamingOptIn ||
      platformFilter === "all" ||
      platformFilter === "custom" ||
      platformFilter === "justwatch" ||
      platformFilter === "anime"
    if (!animeOk || !legacyOk) setPlatformFilter("all")
  }, [isStreamingOptIn, platformFilter, showAnimeMovies, showAnimeSeries])

  const filteredPlatforms = isStreamingOptIn
    ? []
    : STREAMING_PLATFORMS.filter((sp) => {
        if (platformFilter === "all") return true
        if (platformFilter === "justwatch" || platformFilter === "anime" || platformFilter === "custom") return false
        return sp.slug === platformFilter
      })

  const showJustWatch = (platformFilter === "all" || platformFilter === "justwatch") && trending.length > 0 && (showJwMovies || showJwSeries)
  // Anime sections follow the manifest (disabled ids hide them): genuine-new
  // spaces start with both disabled, i.e. no anime rows at all.
  const animeMoviesVisible = showAnimeMovies ? animeMovies : []
  const animeTvVisible = showAnimeSeries ? animeTv : []
  const showAnime =
    (platformFilter === "all" || platformFilter === "anime") &&
    (animeMoviesVisible.length > 0 || animeTvVisible.length > 0)
  const showCustom = (platformFilter === "all" || platformFilter === "custom")
  const showCurated = isStreamingOptIn && orderedStreamingSelections.length > 0
  const showCuratedEmpty = isStreamingOptIn && orderedStreamingSelections.length === 0 && (platformFilter === "all" || platformFilter === "custom")

  return (
    <div className="max-w-6xl mx-auto animate-fade-scale-in">
      <>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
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
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
            <button
              type="button"
              aria-label={t("ui.refreshLists")}
              title={t("ui.refreshLists")}
              onClick={refreshCatalogs}
              disabled={refreshing}
              className="flex items-center justify-center w-9 h-9 rounded-xl bg-surface2 border border-white/10 hover:border-white/20 text-zinc-200 hover:text-white active:scale-95 transition shadow-sm disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-accent-orange ${refreshing ? "animate-spin" : ""}`} />
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setIsManagerOpen((prev) => !prev)
                }}
                title={t("ui.priorityNamesHint")}
                className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-surface2 border border-white/10 hover:border-white/20 text-zinc-200 text-xs font-semibold hover:text-white active:scale-95 transition shadow-sm"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-accent-orange" />
                <span>{t("ui.priorityNames")}</span>
              </button>
              <CatalogManagerModal isOpen={isManagerOpen} onClose={() => setIsManagerOpen(false)} />
            </div>
            {/* Un solo "Aggiungi": le quattro strade stanno nel menu, i dialog
                restano ancorati a questo stesso contenitore. */}
            <div ref={addMenuRef} className="relative" onKeyDown={(e) => { if (e.key === "Escape") setIsAddMenuOpen(false) }}>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={isAddMenuOpen}
                onClick={(e) => {
                  e.stopPropagation()
                  setIsAddCustomOpen(false)
                  setIsAddAddonOpen(false)
                  setIsAddMenuOpen((prev) => !prev)
                }}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-accent-orange-strong text-white text-xs font-semibold hover:bg-accent-orange-strong/90 active:scale-95 transition shadow-md"
              >
                <Plus className="w-4 h-4" />
                <span>{t("ui.addCatalog")}</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isAddMenuOpen ? "rotate-180" : ""}`} />
              </button>
              {isAddMenuOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 sm:left-auto sm:right-0 top-full mt-2 z-50 w-72 max-w-[calc(100vw-24px)] flex flex-col gap-1 p-2 rounded-2xl bg-surface border border-border shadow-2xl shadow-black/50 animate-fade-scale-in"
                  >
                    {[
                      { label: t("ui.customCatalogs"), icon: <ListPlus className="w-4 h-4" />, open: setIsAddCustomOpen },
                      { label: t("ui.addonMode"), icon: <ListPlus className="w-4 h-4" />, open: setIsAddAddonOpen },
                      { label: t("ui.streamAddTop10"), icon: <Plus className="w-4 h-4" />, open: setIsStreamDialogOpen },
                      { label: t("ui.jwDynAdd"), icon: <Plus className="w-4 h-4" />, open: setIsJwDynOpen },
                    ].map((entry) => (
                      <MenuItem
                        key={entry.label}
                        icon={entry.icon}
                        label={entry.label}
                        onClick={() => {
                          setIsAddMenuOpen(false)
                          setIsAddCustomOpen(false)
                          setIsAddAddonOpen(false)
                          entry.open(true)
                        }}
                      />
                    ))}
                  </div>
              )}
              <AddonCatalogModal isOpen={isAddAddonOpen} onClose={() => setIsAddAddonOpen(false)} />
              <StreamingCatalogDialog
                isOpen={isStreamDialogOpen}
                onClose={() => setIsStreamDialogOpen(false)}
                existing={streamingSelections}
                isLegacy={!isStreamingOptIn}
                onAddBatch={addStreamingSelections}
              />
              <JwDynamicCatalogDialog
                isOpen={isJwDynOpen}
                onClose={() => setIsJwDynOpen(false)}
                defaultCountry={activeRegion.code}
                existingUrls={customCatalogs.map((c) => c.url)}
                onAdd={addCustomCatalog}
              />
              <CustomCatalogModal isOpen={isAddCustomOpen} onClose={() => setIsAddCustomOpen(false)} />
            </div>
          </div>
        </div>
      </>

      {/* Platform Filter Chips */}
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:overflow-x-auto scrollbar-none pb-2 mb-8">
        {platformFilters.map((f) => (
          <button type="button"
            key={f.id}
            onClick={() => setPlatformFilter(f.id)}
            aria-pressed={platformFilter === f.id}
            className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-medium transition duration-150 active:scale-95 ${
              platformFilter === f.id
                ? "bg-accent-orange/15 text-foreground border border-accent-orange/30 shadow-sm font-semibold"
                : "bg-surface/80 text-muted hover:text-zinc-200 border border-white/5 hover:border-white/10"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Global Top 20 source pickers — pinned above the imported catalogs,
          driving the Top 20 rows below. Shown on the unfiltered view and the
          JustWatch filter (the content it configures), never inside platform
          filters. */}
      {(platformFilter === "all" || platformFilter === "justwatch") && (
        <RankingSourceSection />
      )}

      {/* Custom Catalogs Section */}
      {showCustom && customCatalogs.length > 0 && (
        <>
          <div className="mb-12 space-y-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="section-heading text-xl font-bold">{t("ui.customCatalogs")}</h2>
              <span className="text-xs text-muted">
                {t("ui.activeOnStremio", { count: customCatalogs.filter((c) => c.enabled !== false).length })}
              </span>
            </div>
            <div className="space-y-6">
              {customCatalogs.map((cat) => (
                <CustomCatalogEntry
                  key={cat.id}
                  cat={cat}
                  openGrid={openGrid}
                  onItemClick={navigateToItem}
                  savedKeys={savedKeys}
                  toggleCustomCatalog={toggleCustomCatalog}
                  removeCustomCatalog={removeCustomCatalog}
                  homeDisabledCatalogIds={homeDisabledCatalogIds}
                  toggleCatalogHome={toggleCatalogHome}
                  tmdbKey={tmdbKey}
                  mdblistApiKey={mdblistApiKey}
                  registerRefresh={registerRefresh}
                />
              ))}
            </div>
          </div>
        </>
      )}

      {showCustom && customCatalogs.length > 0 && <div className="section-divider" />}

      {/* JustWatch Top 20 — due contenitori separati (Film | Serie) sulla stessa riga.
          I titoli seguono la fonte ranking selezionata, come nel manifest.
          Il logo JustWatch (icona sola, footer a sinistra accanto al conteggio)
          compare per singolo slot solo mentre QUELLO slot risolve davvero a
          JustWatch: una fonte custom non indossa mai il marchio. Le due righe
          factory si disattivano soltanto (Power nel manager, mai trash: le
          classifiche si possono disabilitare ma non eliminare). */}
      {showJustWatch && (
        <>
          <div className="mb-12">
            <h2 className="section-heading text-xl font-bold mb-6 flex items-center gap-2">
              <span>{jwSectionHeading}</span>
            </h2>
            <CatalogPair
              movies={showJwMovies ? movieTrending : []}
              tv={showJwSeries ? tvTrending : []}
              totalMovies={showJwMovies ? movieTrending.length : 0}
              totalTv={showJwSeries ? tvTrending.length : 0}
              movieTitle={jwMovieTitle}
              tvTitle={jwSeriesTitle}
              movieGridTitle={jwMovieGridTitle}
              tvGridTitle={jwSeriesGridTitle}
              openGrid={(items, title, section) => openGrid(items, title, undefined, { kind: "builtin", movieId: "pictorium-jw-movies", seriesId: "pictorium-jw-series", section })}
              onItemClick={navigateToBuiltinItem("pictorium-jw-movies", "pictorium-jw-series")}
              savedKeys={savedKeys}
              movieFooter={jwMovieIsRealJw ? <CatalogSourceBadge actual="justwatch" iconOnly /> : undefined}
              tvFooter={jwSeriesIsRealJw ? <CatalogSourceBadge actual="justwatch" iconOnly /> : undefined}
              moviePublication={trendingUpdatedAt?.movie ?? null}
              tvPublication={trendingUpdatedAt?.series ?? null}
            />
          </div>
        </>
      )}

      {showJustWatch && <div className="section-divider" />}

      {/* Piattaforme streaming — filtrate se attivo un filtro */}
      {hasKey && filteredPlatforms.length > 0 && (
        <>
          <div className="mb-12">
            <h2 className="section-heading text-xl font-bold mb-6">{t("ui.streamingPlatforms")}</h2>
            {filteredPlatforms.map((sp) => {
              const chart = streamingCharts[sp.slug]
              return (
                <PlatformSection key={sp.slug} slug={sp.slug} selected={platformFilter === sp.slug} loadPlatform={loadPlatform}>
                  <h3 className="text-sm font-semibold text-zinc-300 mb-3 flex items-center gap-2">
                    {sp.icon && <span className="text-base">{sp.icon}</span>}
                    {sp.name}
                  </h3>
                  {chart ? <CatalogPair
                    movies={chart.movies}
                    tv={chart.tv}
                    totalMovies={chart.movies.length}
                    totalTv={chart.tv.length}
                    movieTitle={`${t("ui.movie")} — Top 10`}
                    tvTitle={`${t("ui.tvSeries")} — Top 10`}
                    movieGridTitle={`${sp.name} — ${t("ui.movie")}`}
                    tvGridTitle={`${sp.name} — ${t("ui.tvSeries")}`}
                    openGrid={(items, title, section) => {
                      const prefix = PLATFORM_CATALOG_PREFIX[sp.slug] ?? sp.slug
                      openGrid(items, title, undefined, { kind: "builtin", movieId: `pictorium-${prefix}-movies`, seriesId: `pictorium-${prefix}-series`, section })
                    }}
                    onItemClick={navigateToPlatformItem(sp.slug)}
                    savedKeys={savedKeys}
                    moviePublication={null}
                    tvPublication={null}
                  /> : <div className="rounded-xl border border-white/5 p-6 text-xs text-muted">
                    {platformErrors[sp.slug] ? <>
                      <span>{t("ui.catalogsError")}</span>
                      <button type="button" onClick={() => { void loadPlatform(sp.slug, true) }} className="btn-ghost ml-3 px-3 py-2">{t("ui.retry")}</button>
                    </> : t("ui.loadingCatalogs")}
                  </div>}
                  {chart && chart.movies.length === 0 && chart.tv.length === 0 && <p className="text-xs text-muted">{t("ui.customNoTitles")}</p>}
                </PlatformSection>
              )
            })}
          </div>
        </>
      )}

      {/* Curated opt-in Top 10: ONLY the enabled chosen LISTS are mounted
          and loaded — one SimklCard box per actual section/variant list
          (never a group render a single trash could wipe), each with the
          selection chart country (never the global JW region) and per-list
          actual source. In legacy mode this section does not exist and the
          historical platforms above keep serving byte-identical. */}
      {showCurated && (
        <>
          <div className="mb-12 space-y-6">
            <h2 className="section-heading text-xl font-bold mb-6">{t("ui.streamCuratedTitle")}</h2>
            {curatedGroups.map((block) => {
              const renderCard = (list: (typeof curatedLists)[number], fullWidth = false) => (
                <StreamingCatalogCard
                  key={list.key}
                  catalogId={list.catalogId}
                  title={list.title}
                  section={list.section}
                  apiKey={tmdbKey}
                  userId={currentUserId}
                  hasKey={hasKey}
                  savedKeys={savedKeys}
                  navigateToPoster={navigateToPoster}
                  seasonalKeywords={seasonalKeywords}
                  registerRefresh={registerStreamRefresh}
                  onRemove={() => removeStreamingSelection(list.service, list.country, list.source, list.variant, list.section)}
                  onOpenList={(items, title, region) => openGrid(toGridItems(items, region ?? null), title)}
                  variantLabel={list.variant ? genericVariantLabel(list.variant) : null}
                  fullWidth={fullWidth}
                />
              )
              // Pair block: Film LEFT + Serie RIGHT on desktop, stacked on
              // mobile. Singles and mixed `all` stay fullwidth on their own —
              // every list renders exactly once, nothing is ever dropped.
              if (block.kind === "pair") {
                return (
                  <div key={block.key} className="grid gap-3 grid-cols-1 lg:grid-cols-2">
                    {renderCard(block.lists[0])}
                    {renderCard(block.lists[1])}
                  </div>
                )
              }
              return (
                <div key={block.key} className="grid gap-3 grid-cols-1 min-w-0">
                  {renderCard(block.lists[0], true)}
                </div>
              )
            })}
          </div>
        </>
      )}

      {showCurated && <div className="section-divider" />}

      {/* Curated mode without selections yet: honest empty state with entry point. */}
      {showCuratedEmpty && (
        <div className="mb-12 text-center py-10 animate-fade-scale-in rounded-2xl border border-white/5 bg-surface/60">
          <p className="text-sm text-muted mb-4">{t("ui.streamDialogSub")}</p>
          <button
            type="button"
            onClick={() => setIsStreamDialogOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-accent-orange text-white text-xs font-semibold hover:bg-accent-orange/90 active:scale-95 transition shadow-md"
          >
            <Plus className="w-4 h-4" />
            <span>{t("ui.streamAddTop10")}</span>
          </button>
        </div>
      )}

      {showAnime && <div className="section-divider" />}

      {/* Anime trending — Film e Serie in due contenitori separati.
          Anche uno-quattro risultati validi si mostrano (niente soglia). */}
      {showAnime && (
        <>
          <div className="mb-12">
            <h2 className="section-heading text-xl font-bold mb-6">{t("ui.trendingAnime")}</h2>
            {animeSource === "tmdb" && <p className="text-xs text-muted mb-3">{t("ui.animeFallback")}</p>}
            <CatalogPair
              movies={animeMoviesVisible}
              tv={animeTvVisible}
              totalMovies={animeMoviesVisible.length}
              totalTv={animeTvVisible.length}
              movieTitle={`${t("ui.movie")} — Top 20`}
              tvTitle={`${t("ui.tvSeries")} — Top 20`}
              movieGridTitle={`Anime — ${t("ui.movie")}`}
              tvGridTitle={`Anime — ${t("ui.tvSeries")}`}
              openGrid={(items, title, section) => openGrid(items, title, undefined, { kind: "builtin", movieId: "pictorium-anime-movies", seriesId: "pictorium-anime", section })}
              onItemClick={navigateToBuiltinItem("pictorium-anime-movies", "pictorium-anime")}
              savedKeys={savedKeys}
              movieFooter={<AnimeCreditLink href={ANIME_MOVIE_LIST_URL} label="MDBList list trending-anime-movies by snoak (opens in new tab)" />}
              tvFooter={<AnimeCreditLink href={ANIME_SERIES_LIST_URL} label="MDBList list trending-anime-shows by snoak (opens in new tab)" />}
              moviePublication={animeUpdatedAt?.movie ?? null}
              tvPublication={animeUpdatedAt?.series ?? null}
            />
          </div>
        </>
      )}

      {/* Stati di fondo: espliciti per filtro e per stato di caricamento, mai
          dedotti dal solo trending.length. Un problema JustWatch non nasconde
          le liste custom funzionanti mostrate sopra. */}
      {!hasKey && platformFilter !== "custom" && trending.length === 0 && (
        <div className="flex flex-col items-center justify-center py-24 text-zinc-500 animate-fade-scale-in">
          <div className="empty-state-illustration mb-5">
            <svg className="w-10 h-10 text-zinc-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" opacity="0.3"/>
              <path d="M7 11V7a5 5 0 0 1 10 0v4" opacity="0.5"/>
            </svg>
          </div>
          <p className="text-sm text-muted mb-2">{t("ui.noKey")}</p>
          <p className="text-zinc-400 text-xs max-w-xs mx-auto leading-relaxed text-center">{t("ui.noKeySub")}</p>
        </div>
      )}

      {hasKey && trending.length === 0 && (platformFilter === "all" || platformFilter === "justwatch") && (trendingStatus === "loading" || trendingStatus === "idle") && (
        <div className="flex flex-col items-center justify-center py-24 text-zinc-500 animate-fade-scale-in">
          <div className="empty-state-illustration mb-5">
            <svg className="w-10 h-10 text-zinc-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" opacity="0.5"/>
            </svg>
          </div>
          <p className="text-sm text-muted mb-2">{t("ui.loadingCatalogs")}</p>
          <div className="w-8 h-8 rounded-full border-2 border-border border-t-accent-orange animate-spin" />
        </div>
      )}

      {hasKey && trending.length === 0 && (platformFilter === "all" || platformFilter === "justwatch") && trendingStatus === "error" && (
        <div className="flex flex-col items-center justify-center py-24 text-zinc-500 animate-fade-scale-in">
          <div className="empty-state-illustration mb-5">
            <svg className="w-10 h-10 text-danger/80" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>
          <p className="text-sm text-muted mb-4">{t("ui.catalogsError")}</p>
          <button type="button" onClick={() => { void refreshCatalogs() }} className="btn-ghost px-4 py-2 text-xs">{t("ui.retry")}</button>
        </div>
      )}

      {hasKey && trending.length === 0 && trendingStatus === "empty" && (platformFilter === "justwatch" || (platformFilter === "all" && (animeStatus === "empty" || animeStatus === "error") && mdblistAnimeList.length === 0 && customCatalogs.length === 0 && STREAMING_PLATFORMS.every(sp => streamingCharts[sp.slug] || platformErrors[sp.slug]) && !STREAMING_PLATFORMS.some((sp) => {
        const c = streamingCharts[sp.slug]
        return c && (c.movies.length > 0 || c.tv.length > 0)
      }))) && (
        <div className="text-center py-16 animate-fade-scale-in">
          <p className="text-muted text-sm">{t("ui.customNoTitles")}</p>
        </div>
      )}

      {hasKey && platformFilter === "anime" && mdblistAnimeList.length === 0 && (animeStatus === "loading" || animeStatus === "idle") && (
        <div className="flex flex-col items-center justify-center py-24 text-zinc-500 animate-fade-scale-in">
          <p className="text-sm text-muted mb-2">{t("ui.loadingCatalogs")}</p>
          <div className="w-8 h-8 rounded-full border-2 border-border border-t-accent-orange animate-spin" />
        </div>
      )}

      {hasKey && platformFilter === "anime" && mdblistAnimeList.length === 0 && animeStatus === "error" && (
        <div className="flex flex-col items-center justify-center py-24 text-zinc-500 animate-fade-scale-in">
          <p className="text-sm text-muted mb-4">{t("ui.catalogsError")}</p>
          <button type="button" onClick={() => { void refreshCatalogs() }} className="btn-ghost px-4 py-2 text-xs">{t("ui.retry")}</button>
        </div>
      )}

      {hasKey && platformFilter === "anime" && mdblistAnimeList.length === 0 && animeStatus === "empty" && (
        <div className="text-center py-16 animate-fade-scale-in">
          <p className="text-muted text-sm">{t("ui.customNoTitles")}</p>
        </div>
      )}

      {platformFilter === "custom" && customCatalogs.length === 0 && (
        <div className="text-center py-16 animate-fade-scale-in">
          <p className="text-muted text-sm">{t("ui.customNoTitles")}</p>
        </div>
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
                            : builtinListName(
                              item.mediaType === "movie" ? gridSource.movieId : gridSource.seriesId,
                              item.mediaType === "movie" ? "movie" : "series",
                            )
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
