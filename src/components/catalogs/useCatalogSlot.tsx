"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CatalogSourceBadge } from "@/components/CatalogSourceBadge"
import { PublicationLine } from "@/components/PublicationLine"
import type { SimklCardItem } from "@/components/SimklCard"
import type { CatalogEntryItem } from "@/lib/catalog-inventory"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { compatibleRankingStreaming, resolveRankingSource } from "@/lib/ranking-source"
import { browseItemToSimkl, fetchStreamingBrowse, type StreamingActualSource } from "@/lib/streaming-catalog-client"
import { currentPathUuid } from "@/lib/user-token"
import type { CatalogRowSlot } from "./CatalogRow"
import { CUSTOM_PAGE_SIZE, customItemsUrl, fetchCustomPreview } from "./catalog-data"

/** Prefisso id server → slug client delle piattaforme storiche. */
const PLATFORM_SLUG_BY_PREFIX: Record<string, string> = {
  netflix: "netflix",
  prime: "amazon-prime",
  disney: "disney",
  now: "now",
  apple: "apple-tv",
  hbo: "hbo-max",
  paramount: "paramount-plus",
  crunchyroll: "crunchyroll",
}

const ANIME_MOVIE_LIST_URL = "https://mdblist.com/lists/snoak/trending-anime-movies"
const ANIME_SERIES_LIST_URL = "https://mdblist.com/lists/snoak/trending-anime-shows"

/** Oltre questa età la data di pubblicazione compare sulla riga. */
const STALE_MS = 48 * 60 * 60 * 1000

function AnimeCreditLink({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label} title={label} className="inline-flex shrink-0 items-center">
      {/* eslint-disable-next-line @next/next/no-img-element -- static local SVG badge; the link carries the accessible name */}
      <img src="/rating/mdblist.svg" alt="" aria-hidden="true" className="h-5 w-5 shrink-0" loading="lazy" decoding="async" />
    </a>
  )
}

function staleNotice(updatedAt: number | null) {
  return updatedAt === null || Date.now() - updatedAt > STALE_MS ? <PublicationLine value={updatedAt} /> : undefined
}

interface Fetched {
  items: SimklCardItem[]
  total: number | null
  error: string | null
  source: StreamingActualSource
  updatedAt: number | null
}

export interface CatalogSlot {
  slot: CatalogRowSlot
  retry: () => void
}

/**
 * Dati di una voce dell'elenco, dalla stessa fonte di sempre: classifiche e
 * anime dal contesto, piattaforme con `loadPlatform`, Top 10 scelte e cataloghi
 * personali con una richiesta propria. Carica solo quando `near` è vero.
 */
export function useCatalogSlot(
  item: CatalogEntryItem | null,
  near: boolean,
  registerRefresh: (key: string, refresh: (() => Promise<boolean>) | null) => void,
  refreshAll: () => void,
): CatalogSlot | null {
  const { t } = useT()
  const trending = usePSelector((v) => v.trending)
  const trendingStatus = usePSelector((v) => v.trendingStatus)
  const trendingUpdatedAt = usePSelector((v) => v.trendingUpdatedAt)
  const animeList = usePSelector((v) => v.mdblistAnimeList)
  const animeStatus = usePSelector((v) => v.animeStatus)
  const animeSource = usePSelector((v) => v.animeSource)
  const animeUpdatedAt = usePSelector((v) => v.animeUpdatedAt)
  const streamingCharts = usePSelector((v) => v.streamingCharts)
  const platformErrors = usePSelector((v) => v.platformErrors)
  const loadPlatform = usePSelector((v) => v.loadPlatform)
  const customCatalogs = usePSelector((v) => v.customCatalogs)
  const streamingSelections = usePSelector((v) => v.streamingSelections)
  const rankingSourceMovie = usePSelector((v) => v.rankingSourceMovie)
  const rankingSourceSeries = usePSelector((v) => v.rankingSourceSeries)
  const userId = usePSelector((v) => v.currentUserId)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const serverHasTmdbKey = usePSelector((v) => v.serverHasTmdbKey)
  const mdblistApiKey = usePSelector((v) => v.mdblistApiKey)
  const hasKey = !!tmdbKey || serverHasTmdbKey

  const id = item?.id ?? ""
  const isSeries = item?.type !== "movie"
  const custom = item?.isCustom ? customCatalogs.find((c) => c.id === item.customBaseId) : undefined
  const kind = !item ? "none"
    : item.isStreaming ? "streaming"
    : item.isCustom ? "custom"
    : id.startsWith("pictorium-jw-") ? "jw"
    : id.startsWith("pictorium-anime") ? "anime"
    : "platform"
  const platform = kind === "platform" ? PLATFORM_SLUG_BY_PREFIX[id.replace(/^pictorium-|-(movies|series)$/g, "")] : undefined

  const [fetched, setFetched] = useState<Fetched | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const namespace = currentPathUuid()

  const load = useCallback(async (): Promise<boolean> => {
    controllerRef.current?.abort()
    const ctrl = new AbortController()
    controllerRef.current = ctrl
    const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(30000)])
    const empty: Fetched = { items: [], total: null, error: null, source: "unknown", updatedAt: null }
    setFetched(null)
    try {
      if (kind === "streaming") {
        const result = await fetchStreamingBrowse(id, { apiKey: tmdbKey || undefined, userId, signal })
        if (ctrl.signal.aborted) return false
        const region = result.region || null
        setFetched({ ...empty, items: result.items.map((row) => ({ ...browseItemToSimkl(row), region })), source: result.source, updatedAt: result.updatedAt })
      } else if (custom) {
        const page = await fetchCustomPreview(customItemsUrl(custom.url, tmdbKey, mdblistApiKey, CUSTOM_PAGE_SIZE, custom.datasetId, undefined, undefined, custom.addon))
        if (ctrl.signal.aborted) return false
        setFetched({ ...empty, items: page.items, total: page.total })
      }
      return true
    } catch (error) {
      if (ctrl.signal.aborted) return false
      const known = error instanceof Error && error.message.startsWith("ui.")
      setFetched({ ...empty, error: known ? error.message : "ui.catalogsError" })
      return false
    }
    // `custom` per campi: l'oggetto cambia identità anche quando la lista no.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, id, tmdbKey, mdblistApiKey, userId, custom?.url, custom?.datasetId, custom?.addon])

  const fetches = kind === "streaming" || kind === "custom"
  useEffect(() => {
    if (!near || !fetches) return
    registerRefresh(id, load)
    void load()
    return () => {
      registerRefresh(id, null)
      controllerRef.current?.abort()
    }
  }, [near, fetches, id, namespace, load, registerRefresh])

  useEffect(() => {
    if (near && platform) void loadPlatform(platform)
  }, [near, platform, loadPlatform])

  const retry = useCallback(() => {
    if (fetches) void load()
    else if (platform) void loadPlatform(platform, true)
    else refreshAll()
  }, [fetches, load, platform, loadPlatform, refreshAll])

  return useMemo(() => {
    if (!item) return null
    const key: CatalogRowSlot["key"] = item.type
    const make = (data: Omit<CatalogRowSlot, "key">) => ({ slot: { key, ...data }, retry })
    const ofType = (list: readonly SimklCardItem[]) => list.filter((r) => ((r.media_type || r.mediaType) === "movie") !== isSeries)

    if (kind === "jw" || kind === "anime") {
      const items = kind === "jw" ? ofType(trending).slice(0, 20) : ofType(animeList)
      const state = kind === "jw" ? trendingStatus : animeStatus
      const status = items.length > 0 ? "ready" : !hasKey ? "noKey" : state === "error" ? "error" : state === "loading" || state === "idle" ? "loading" : "ready"
      const slotName = isSeries ? "series" : "movie"
      const updatedAt = (kind === "jw" ? trendingUpdatedAt : animeUpdatedAt)?.[slotName] ?? null
      const ranking = { customCatalogs, streamingSelections, rankingSourceMovie, rankingSourceSeries }
      const feed = resolveRankingSource(ranking, slotName)
      // Top 20 alimentata da un altro catalogo: la colonna dice quale.
      const feedName = feed.kind === "streaming"
        ? compatibleRankingStreaming(streamingSelections, slotName).find((o) => o.id === feed.catalogId)?.name
        : feed.kind === "justwatch" ? undefined : customCatalogs.find((c) => c.id === feed.customId)?.name
      const source = kind === "anime" ? (
        <AnimeCreditLink
          href={isSeries ? ANIME_SERIES_LIST_URL : ANIME_MOVIE_LIST_URL}
          label={`MDBList list trending-anime-${isSeries ? "shows" : "movies"} by snoak (opens in new tab)`}
        />
      ) : feed.kind === "justwatch" ? <CatalogSourceBadge actual="justwatch" iconOnly /> : feedName && <span className="truncate">{feedName}</span>
      return make({
        items,
        status,
        error: t("ui.catalogsError"),
        source,
        updatedAt,
        notice: items.length === 0 ? undefined : (
          <>
            {kind === "anime" && animeSource === "tmdb" && <span>{t("ui.animeFallback")}</span>}
            {staleNotice(updatedAt)}
          </>
        ),
      })
    }

    if (kind === "platform") {
      const chart = platform ? streamingCharts[platform] : undefined
      if (chart) return make({ items: isSeries ? chart.tv : chart.movies, status: "ready", notice: staleNotice(null) })
      const status = !hasKey ? "noKey" : platform && platformErrors[platform] ? "error" : "loading"
      return make({ items: [], status, error: t("ui.catalogsError") })
    }

    if (kind === "streaming") {
      if (!hasKey) return make({ items: [], status: "noKey" })
      if (!fetched) return make({ items: [], status: "loading" })
      if (fetched.error) return make({ items: [], status: "error", error: t(fetched.error) })
      return make({
        items: fetched.items,
        status: "ready",
        source: <CatalogSourceBadge actual={fetched.source} iconOnly />,
        notice: staleNotice(fetched.updatedAt),
        updatedAt: fetched.updatedAt,
      })
    }

    if (!fetched) return make({ items: [], status: "loading" })
    if (fetched.error) return make({ items: [], status: "error", error: t(fetched.error) })
    // Misto: ogni voce la sua metà. Tipo singolo senza `media_type`: tutto.
    const own = ofType(fetched.items)
    const mixed = custom?.type === "mixed"
    const items = mixed || own.length > 0 ? own : fetched.items
    let host: string | undefined
    if (custom?.addon) {
      try { host = new URL(custom.addon.manifestUrl).hostname } catch { host = custom.addon.manifestUrl }
    }
    return make({
      items,
      status: "ready",
      total: mixed ? items.length : fetched.total ?? items.length,
      notice: items.length > 0 ? staleNotice(null) : undefined,
      source: host && <span className="truncate" title={custom?.addon?.manifestUrl}>{host} · {custom?.addon?.catalogId}</span>,
    })
  }, [item, kind, isSeries, retry, trending, trendingStatus, trendingUpdatedAt, animeList, animeStatus, animeSource, animeUpdatedAt, hasKey, platform, streamingCharts, platformErrors, fetched, custom, customCatalogs, streamingSelections, rankingSourceMovie, rankingSourceSeries, t])
}
