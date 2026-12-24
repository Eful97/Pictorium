"use client"

import React, { useEffect, useState, useCallback } from "react"
import Link from "next/link"
import { RefreshCw } from "lucide-react"
import { t, getLang, setLang, isDictionaryLoaded } from "@/lib/i18n"
import { loadLanguage } from "@/lib/i18n-loader"
import { uiLangFromBrowser } from "@/lib/regions"
import { APP_COMMIT, APP_VERSION } from "@/generated/app-version"
import { currentPathUuid, userAuthHeaders } from "@/lib/user-token"
import { adminAuthHeaders } from "@/lib/admin-token"
import { writePersonalDeviceKey } from "@/lib/device-keys"
import { AdminUnlockCard } from "@/components/AdminUnlockCard"

interface CheckResult {
  ok: boolean
  status: number
  time: number
  reason?: string
}

interface HealthData {
  status: string
  timestamp: string
  tmdb: {
    apiKey: boolean
    trending: CheckResult
    search: CheckResult
    popular: CheckResult
    externalIds: CheckResult
  }
  streaming: {
    justwatch: CheckResult
    flixpatrol: CheckResult
  }
  storage: {
    mode: "kv" | "file"
    mappingsCount: number
    dataFileExists: boolean | null
  }
  filler?: {
    enabled: boolean
    source: "remote" | "bundled"
    refreshedAt: string | null
    refreshHours: number
    revision: string | null
    snapshotDate: string | null
    recordCount: number
  }
  quality?: {
    enabled: boolean
    source: "remote" | "bundled"
    refreshedAt: string | null
    refreshHours: number
    recordCount: number
    movieCount?: number | null
    seriesCount?: number | null
  }
  episodeRatings?: {
    provider: string
    trakt: { configured: boolean; paused: boolean; rateLimited: number }
    fallbacks: number
    imdbIndexBuiltAt: string | null
  }
  theatrical?: {
    enabled: boolean
    source: "remote" | "bundled"
    refreshedAt: string | null
    refreshHours: number
    recordCount: number
    snapshotDate: string | null
    active: boolean
    inTheatersCount: number | null
    upcomingCount: number | null
    incompleteRegions?: string[]
  }
  awards?: {
    enabled: boolean
    source: "remote" | "bundled"
    refreshedAt: string | null
    refreshHours: number
    recordCount: number
    snapshotDate: string | null
  }
}

interface CacheTagEntry {
  tag: string
  count: number
}

interface CacheStatusData {
  totalEntries: number
  taggedEntries: CacheTagEntry[]
  untaggedEntries: number
  poster?: {
    requests: number
    hits: number
    renders: number
    errors: number
    hitRate: string
    hitRateNum: number
    formats: {
      jpeg: number
      webp: number
      avif: number
    }
    latency?: {
      windowMs: number
      capacity: number
      cached: { count: number; p50Ms: number | null; p95Ms: number | null }
      render: { count: number; p50Ms: number | null; p95Ms: number | null }
    }
    activeRenders: number
    queuedRenders: number
    maxConcurrent: number
  }
  tmdb?: {
    totalCalls: number
    cacheHits: number
    networkCalls: number
    cacheHitRate: string
    lastCallTime: string | null
  }
  mdblistQuota?: {
    parkedKeys: number
    nextResetAt: string | null
    scope: string
  }
  system?: {
    sharp: {
      memory: {
        current: number
        high: number
        max: number
      }
      counters: {
        queue: number
        process: number
      }
      concurrency: number
      simd: boolean
    }
    memory: {
      rssMb: number
      heapUsedMb: number
      heapTotalMb: number
      externalMb: number
    }
    uptimeSeconds: number
  }
}

function StatusBadge({ ok }: { ok: boolean | null }) {
  if (ok === null) {
    return <span className="inline-block w-2.5 h-2.5 rounded-full bg-zinc-500 shadow-[0_0_6px_rgba(113,113,122,0.5)] mr-2 shrink-0" />
  }
  return ok
    ? <span className="inline-block w-2.5 h-2.5 rounded-full bg-green-500 shadow-[0_0_6px_rgba(34,197,94,0.6)] mr-2 shrink-0" />
    : <span className="inline-block w-2.5 h-2.5 rounded-full bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.6)] mr-2 shrink-0" />
}

function StatusRow({ label, ok, extra }: { label: string; ok: boolean | null; extra?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-2 py-2 px-3 even:bg-white/[0.03] rounded-lg text-sm">
      <span className="flex items-center gap-2 text-zinc-300 min-w-0">
        <StatusBadge ok={ok} />
        <span className="truncate">{label}</span>
      </span>
      {extra && <span className="text-xs text-zinc-400 font-mono tabular-nums text-right">{extra}</span>}
    </div>
  )
}

/**
 * Anime filler own DB provenance: last successful remote load + snapshot
 * metadata. Fail-open by design — a payload from an older server (no `filler`
 * field) still renders the card with an honest unavailable row, and the other
 * status cards are never affected.
 */
function AnimeFillerCard({ filler }: { filler?: HealthData["filler"] }) {
  return <DbProvenanceCard db={filler} title={t("ui.statusFillerTitle")} testId="status-filler-card" />
}

/** Quality (AV specs) database provenance: same layout/fail-open as the filler card. */
function QualityDbCard({ quality }: { quality?: HealthData["quality"] }) {
  return (
    <DbProvenanceCard db={quality} title={t("ui.statusQualityTitle")} testId="status-quality-card">
      {quality && (
        <>
          <StatusRow label={t("ui.statusQualityMovies")} ok={quality.movieCount == null ? null : true} extra={quality.movieCount ?? t("ui.statusFillerUnavailable")} />
          <StatusRow label={t("ui.statusQualitySeries")} ok={quality.seriesCount == null ? null : true} extra={quality.seriesCount ?? t("ui.statusFillerUnavailable")} />
        </>
      )}
    </DbProvenanceCard>
  )
}

function EpisodeRatingsCard({ info }: { info: NonNullable<HealthData["episodeRatings"]> }) {
  return (
    <div className="surface-card border-white/10 rounded-2xl p-5 shadow-xl" data-testid="status-episode-ratings-card">
      <h2 className="text-base font-semibold mb-3">{t("ui.statusEpisodeRatings")}</h2>
      <div className="space-y-1">
        <StatusRow label={t("ui.statusEpisodeProvider")} ok={null} extra={info.provider} />
        {info.trakt.configured && (
          <>
            <StatusRow label={t("ui.statusTraktPaused")} ok={!info.trakt.paused} extra={info.trakt.paused ? t("ui.statusTheatricalActiveYes") : t("ui.statusTheatricalActiveNo")} />
            <StatusRow label={t("ui.statusTraktRateLimited")} ok={null} extra={info.trakt.rateLimited} />
          </>
        )}
        <StatusRow label={t("ui.statusVoteFallbacks")} ok={null} extra={info.fallbacks} />
        <StatusRow label={t("ui.statusImdbIndexDate")} ok={null} extra={info.imdbIndexBuiltAt?.slice(0, 10) ?? t("ui.statusFillerUnavailable")} />
      </div>
    </div>
  )
}

/** Theatrical (in theaters / upcoming) database provenance: same layout/fail-open as the quality card. */
function TheatricalDbCard({ theatrical }: { theatrical?: HealthData["theatrical"] }) {
  return (
    <DbProvenanceCard db={theatrical} title={t("ui.statusTheatricalTitle")} testId="status-theatrical-card">
      {theatrical && (
        <>
          <StatusRow label={t("ui.statusTheatricalActive")} ok={theatrical.active ? true : null} extra={theatrical.active ? t("ui.statusTheatricalActiveYes") : t("ui.statusTheatricalActiveNo")} />
          <StatusRow label={t("ui.statusTheatricalInTheaters")} ok={theatrical.inTheatersCount == null ? null : true} extra={theatrical.inTheatersCount ?? t("ui.statusFillerUnavailable")} />
          <StatusRow label={t("ui.statusTheatricalUpcoming")} ok={theatrical.upcomingCount == null ? null : true} extra={theatrical.upcomingCount ?? t("ui.statusFillerUnavailable")} />
          {!!theatrical.incompleteRegions?.length && (
            <StatusRow label={t("ui.statusTheatricalIncomplete")} ok={null} extra={theatrical.incompleteRegions.join(", ")} />
          )}
        </>
      )}
    </DbProvenanceCard>
  )
}

/** Awards and IMDb Top 250 database provenance: an old snapshot date only means that nothing changed. */
function AwardsDbCard({ awards }: { awards?: HealthData["awards"] }) {
  return <DbProvenanceCard db={awards} title={t("ui.statusAwardsTitle")} testId="status-awards-card" />
}

function DbProvenanceCard({ db: filler, title, testId, children }: {
  children?: React.ReactNode
  db?: { source: "remote" | "bundled"; refreshedAt: string | null; snapshotDate?: string | null; recordCount: number }
  title: string
  testId: string
}) {
  const refreshedAt = filler?.refreshedAt ?? null
  const validRefreshedAt = refreshedAt && !Number.isNaN(new Date(refreshedAt).getTime())
    ? refreshedAt
    : null
  // Data older than 72 h gets a red dot (same window the theatrical snapshot uses).
  const [now] = useState(() => Date.now())
  const isOld = (date?: string | null) => !!date && now - new Date(date).getTime() > 72 * 60 * 60 * 1000
  // An upstream snapshot date may be legitimately old (anime filler): only theatrical expires on it.
  const staleSnapshot = testId === "status-theatrical-card" && isOld(filler?.snapshotDate)
  return (
    <div className="surface-card border-white/10 rounded-2xl p-5 shadow-xl" data-testid={testId}>
      <h2 className="text-base font-semibold mb-3">{title}</h2>
      <div className="space-y-1">
        <StatusRow
          label={t("ui.statusFillerUpdated")}
          ok={validRefreshedAt ? !isOld(validRefreshedAt) : null}
          extra={validRefreshedAt
            ? <time dateTime={validRefreshedAt}>{new Date(validRefreshedAt).toLocaleString(getLang())}</time>
            : t("ui.statusFillerUnavailable")}
        />
        {filler && (
          <>
            <StatusRow
              label={t("ui.statusFillerSource")}
              ok={null}
              extra={filler.source === "remote"
                ? t("ui.statusFillerSourceRemote")
                : filler.recordCount ? t("ui.statusFillerSourceBundled") : t("ui.statusFillerUnavailable")}
            />
            {filler.snapshotDate && (
              <StatusRow label={t("ui.statusFillerSnapshotDate")} ok={staleSnapshot ? false : null} extra={filler.snapshotDate} />
            )}
            <StatusRow label={t("ui.statusFillerRecords")} ok={null} extra={filler.recordCount} />
            {children}
          </>
        )}
      </div>
    </div>
  )
}

export default function StatusPage() {
  const [data, setData] = useState<HealthData | null>(null)
  const [cacheStatus, setCacheStatus] = useState<CacheStatusData | null>(null)
  // 401/403 su /api/cache/status (senza token admin o sessione PIN valida:
  // l'endpoint è fail-closed anche su istanze pubbliche): le metriche sono
  // protette, non assenti — si mostra la card di sblocco invece del
  // generico "non disponibile" (errori di rete/500 restano non disponibile).
  const [cacheLocked, setCacheLocked] = useState(false)
  // Presenza di ADMIN_TOKEN sul server: la card di sblocco ha senso solo se
  // esiste un token da sbloccare. null = ancora ignoto: si mostra come oggi
  // (fail-open display, mai togliere UI su rete lenta).
  const [adminTokenConfigured, setAdminTokenConfigured] = useState<boolean | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  // Fuori dal provider di traduzione: sincronizza la lingua salvata al mount
  // così la pagina non resta mai in italiano dopo un cambio lingua + refresh.
  const [, setLangTick] = useState(0)
  useEffect(() => {
    let cancelled = false
    try {
      const saved = localStorage.getItem("preferred_lang") || uiLangFromBrowser(navigator.languages)
      if (saved !== getLang()) {
        // The dict loads before the commit: no fallback labels.
        if (isDictionaryLoaded(saved)) {
          setLang(saved)
          setLangTick((n) => n + 1)
        } else {
          void loadLanguage(saved).then(
            () => {
              if (cancelled) return
              setLang(saved)
              setLangTick((n) => n + 1)
            },
            () => {},
          )
        }
      }
    } catch {}
    return () => {
      cancelled = true
    }
  }, [])

  async function loadCacheStatus() {
    try {
      // Il token admin di sessione (sbloccato in Impostazioni o qui) viaggia
      // con la richiesta: senza, su istanza privata arriva 401 (fail-closed).
      const res = await fetch("/api/cache/status", { headers: adminAuthHeaders() })
      if (res.status === 401 || res.status === 403) { setCacheLocked(true); setCacheStatus(null); return }
      setCacheLocked(false)
      if (!res.ok) { setCacheStatus(null); return }
      const body = await res.json()
      setCacheStatus(body)
    } catch {
      setCacheStatus(null)
    }
  }

  const [uuid, setUuid] = useState<string | null>(null)
  useEffect(() => {
    const id = currentPathUuid() || (typeof window !== "undefined" ? window.sessionStorage?.getItem("pictorium_active_space") : null)
    if (id) setUuid(id)
  }, [])

  const loadHealth = useCallback(async () => {
    // Risolve la chiave TMDB: priorità a localStorage (single-user / override),
    // poi allo spazio personale attivo (?u= + x-user-token/password) risolto da /api/health.
    const id = currentPathUuid() || (typeof window !== "undefined" ? window.sessionStorage?.getItem("pictorium_active_space") : null)
    const key = typeof window !== "undefined" ? (localStorage.getItem("tmdb_key") || "") : ""
    const headers: Record<string, string> = {}
    if (key) headers["x-api-key"] = key
    if (id) Object.assign(headers, userAuthHeaders(id))
    const url = id ? `/api/health?u=${encodeURIComponent(id)}` : "/api/health"

    setLoading(true)
    setError("")
    try {
      const r = await fetch(url, { headers: Object.keys(headers).length > 0 ? headers : undefined })
      if (!r.ok && r.status !== 503) throw new Error("Errore " + r.status)
      const d = await r.json()
      setData(d)
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
      setLastRefresh(new Date())
    }
  }, [])

  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(false)
  const [keyInput, setKeyInput] = useState("")

  const handleRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await loadHealth()
      await loadCacheStatus()
    } finally {
      setRefreshing(false)
    }
  }, [loadHealth])

  useEffect(() => {
    void loadHealth()
    void loadCacheStatus()
    fetch("/api/auth/pin")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        // A PIN session also satisfies requireAdminToken: offer unlock for either.
        if (data && typeof data.hasAdminToken === "boolean") setAdminTokenConfigured(data.hasAdminToken || data.hasPin === true)
      })
      .catch(() => null)
  }, [loadHealth])

  // Auto-refresh SOLO metriche locali (/api/cache/status, zero upstream):
  // il full-check TMDB resta manuale (quota burn + 429). Default off.
  useEffect(() => {
    if (!autoRefresh) return
    const timer = setInterval(() => {
      void loadCacheStatus()
      setLastRefresh(new Date())
    }, 10000)
    return () => clearInterval(timer)
  }, [autoRefresh])

  const backHref = uuid ? `/u/${encodeURIComponent(uuid)}/configure` : "/"

  return (
    <div className="min-h-screen bg-background text-foreground relative isolate">
      <div className="app-shell-bg is-inner" aria-hidden="true" />
      <div className="max-w-2xl lg:max-w-5xl mx-auto px-4 py-8">
        <Link href={backHref} className="inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-accent transition-colors mb-6">{t("ui.statusBack")}</Link>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold mb-1">{t("ui.statusTitle")}</h1>
            <p className="text-xs text-zinc-500 font-mono" data-testid="status-build">
              v{APP_VERSION} · {APP_COMMIT}
            </p>
            {uuid && (
              <p className="text-[11px] text-zinc-400 mt-1 font-mono">
                <span className="text-zinc-500">Spazio:</span> {uuid.slice(0, 8)}…
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            aria-label={t("ui.statusRefresh")}
            title={t("ui.statusRefresh")}
            className="shrink-0 w-9 h-9 rounded-xl bg-surface/80 border border-white/10 text-zinc-300 hover:text-white hover:border-accent-orange/40 flex items-center justify-center active:scale-95 transition disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
          {lastRefresh && (
            <p className="text-[11px] text-zinc-500">
              {t("ui.statusUpdated", { time: lastRefresh.toLocaleTimeString(getLang()) })}
              <span className="ml-1.5 px-1.5 py-px rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-semibold">
                LIVE
              </span>
            </p>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={autoRefresh}
            onClick={() => setAutoRefresh((v) => !v)}
            className="flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
          >
            <span aria-hidden="true" className={`relative w-8 h-[18px] rounded-full transition-colors ${autoRefresh ? "bg-accent-orange" : "bg-zinc-700"}`}>
              <span className={`absolute top-[2px] left-[2px] h-[14px] w-[14px] rounded-full bg-white shadow transition-transform ${autoRefresh ? "translate-x-[14px]" : "translate-x-0"}`} />
            </span>
            {t("ui.statusAutoRefresh")}
          </button>
        </div>
        {data && !data.tmdb.apiKey && (
          <form
            className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              const v = keyInput.trim()
              if (!v) return
              // Explicit typing: personal provenance for a future export.
              try { writePersonalDeviceKey(localStorage, "tmdb", v) } catch {}
              setKeyInput("")
              void handleRefresh()
            }}
          >
            <label htmlFor="status-tmdb-key" className="block text-[11px] font-semibold text-zinc-300">
              {t("ui.tmdbKey")}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="status-tmdb-key"
                type="password"
                autoComplete="off"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder={t("ui.tmdbKeyPlaceholder")}
                // TMDB API key: Latin machine string, LTR under RTL document.
                dir="ltr"
                className="flex-1 min-w-0 bg-black/30 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-600 outline-none focus:border-accent-orange/50"
              />
              <button
                type="submit"
                disabled={!keyInput.trim()}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-accent-orange text-white text-xs font-semibold hover:bg-accent-orange/90 active:scale-95 transition disabled:opacity-50"
              >
                {t("ui.save")}
              </button>
            </div>
            <p className="text-[10px] text-zinc-500">{t("ui.statusKeyShared")}</p>
          </form>
        )}
        {loading && <p className="text-zinc-400 mt-4">{t("ui.statusLoading")}</p>}
        {error && <p className="text-red-400 mt-4">{t("ui.statusError", { msg: error })}</p>}
        {/* Filler card stays visible on a failed health fetch (honest unavailable row). */}
        {!loading && !data && <div className="mt-6 lg:columns-2 lg:gap-6 [&>*]:mb-6 [&>*]:break-inside-avoid"><AnimeFillerCard /><QualityDbCard /><TheatricalDbCard /><AwardsDbCard /></div>}
        {data && (
          <div className="mt-6 lg:columns-2 lg:gap-6 [&>*]:mb-6 [&>*]:break-inside-avoid">
            <div className="surface-card border-white/10 rounded-2xl p-5 shadow-xl">
              <div className="flex items-center gap-2 mb-3">
                <StatusBadge ok={data.tmdb.apiKey} />
                <h2 className="text-base font-semibold">{t("ui.statusTmdb")}</h2>
              </div>
              {data.tmdb.apiKey ? (
                <div className="space-y-1">
                  <StatusRow label={t("ui.statusTrending")} ok={data.tmdb.trending.ok} extra={<>{data.tmdb.trending.status} — {data.tmdb.trending.time}ms</>} />
                  <StatusRow label={t("ui.statusSearch")} ok={data.tmdb.search.ok} extra={<>{data.tmdb.search.status} — {data.tmdb.search.time}ms</>} />
                  <StatusRow label={t("ui.statusPopular")} ok={data.tmdb.popular.ok} extra={<>{data.tmdb.popular.status} — {data.tmdb.popular.time}ms</>} />
                  <StatusRow label={t("ui.statusExternalIds")} ok={data.tmdb.externalIds.ok} extra={<>{data.tmdb.externalIds.status} — {data.tmdb.externalIds.time}ms</>} />
                </div>
              ) : (
                <div className="space-y-1">
                  <StatusRow label={t("ui.statusTmdbKeyMissing")} ok={null} />
                </div>
              )}
            </div>

            <div className="surface-card border-white/10 rounded-2xl p-5 shadow-xl">
              <h2 className="text-base font-semibold mb-3">{t("ui.statusStreaming")}</h2>
              <div className="space-y-1">
                <StatusRow label={t("ui.statusJustwatch")} ok={data.tmdb.apiKey ? data.streaming.justwatch.ok : null} extra={data.tmdb.apiKey ? <>{data.streaming.justwatch.status} — {data.streaming.justwatch.time}ms</> : t("ui.statusTmdbKeyMissing")} />
                <StatusRow label={t("ui.statusFlixpatrol")} ok={data.tmdb.apiKey ? data.streaming.flixpatrol.ok : null} extra={data.tmdb.apiKey ? <>{data.streaming.flixpatrol.status} — {data.streaming.flixpatrol.time}ms</> : t("ui.statusTmdbKeyMissing")} />
              </div>
            </div>

            <AnimeFillerCard filler={data.filler} />

            <QualityDbCard quality={data.quality} />

            <TheatricalDbCard theatrical={data.theatrical} />
            <AwardsDbCard awards={data.awards} />

            {data.episodeRatings && <EpisodeRatingsCard info={data.episodeRatings} />}

            <div className="surface-card border-white/10 rounded-2xl p-5 shadow-xl">
              <h2 className="text-base font-semibold mb-3">{t("ui.statusStorage")}</h2>
              <div className="space-y-1">
                {data.storage.mode === "kv"
                  ? <StatusRow label={t("ui.statusStorageMode")} ok extra={t("ui.statusStorageKv")} />
                  : (() => {
                      // Installazione fresca: il file nasce al primo save —
// "not found" con 0 poster è lo stato iniziale sano, non un
// errore (pallino neutro invece che rosso).
                      const freshInstall = !data.storage.dataFileExists && data.storage.mappingsCount === 0
                      const fileOk = freshInstall ? null : !!data.storage.dataFileExists
                      return (<>
                        <StatusRow label={t("ui.statusStorageMode")} ok={fileOk} extra={t("ui.statusStorageFile")} />
                        <StatusRow label={t("ui.statusDataFile")} ok={fileOk} extra={data.storage.dataFileExists ? t("ui.statusDataFileName") : t("ui.statusNotFound")} />
                      </>)
                    })()
                }
                <StatusRow label={t("ui.statusSavedPosters")} ok={data.storage.mappingsCount > 0 || data.storage.mode === "kv" || !data.storage.dataFileExists} extra={<>{t("ui.statusPosterCount", { count: data.storage.mappingsCount })}</>} />
              </div>
            </div>

            <div className="surface-card border-white/10 rounded-2xl p-5 shadow-xl">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-semibold">{t("ui.statusSystem")}</h2>
                {data.tmdb.apiKey && (
                  <span className={`text-xs px-2 py-0.5 rounded-md border font-semibold ${
                    data.status === "healthy"
                      ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/25 shadow-[0_0_12px_rgba(52,211,153,0.25)]"
                      : "bg-amber-500/10 text-amber-400 border-amber-500/25 shadow-[0_0_12px_rgba(251,191,36,0.25)]"
                  }`}>
                    {data.status === "healthy" ? t("ui.statusHealthy") : t("ui.statusDegraded")}
                  </span>
                )}
              </div>
              <div className="space-y-1">
                <StatusRow label={t("ui.statusOverall")} ok={data.tmdb.apiKey ? data.status === "healthy" : null} extra={data.tmdb.apiKey ? (data.status === "healthy" ? t("ui.statusHealthy") : t("ui.statusDegraded")) : t("ui.statusTmdbKeyMissing")} />
              </div>
            </div>

            {/* TMDB Quota & Telemetria */}
            {cacheStatus?.tmdb && (
              <div className="surface-card border-white/10 rounded-2xl p-5 shadow-xl">
                <h2 className="text-base font-semibold mb-3 flex items-center justify-between">
                  <span>{t("ui.statusTmdbTelemetry")}</span>
                  <span className="text-xs px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                    {t("ui.statusHitRate", { rate: cacheStatus.tmdb.cacheHitRate })}
                  </span>
                </h2>
                <div className="space-y-1">
                  <StatusRow label={t("ui.statusTmdbTotalCalls")} ok extra={cacheStatus.tmdb.totalCalls} />
                  <StatusRow label={t("ui.statusTmdbCacheHits")} ok extra={<>{cacheStatus.tmdb.cacheHits} ({cacheStatus.tmdb.cacheHitRate})</>} />
                  <StatusRow label={t("ui.statusTmdbNetworkCalls")} ok extra={cacheStatus.tmdb.networkCalls} />
                  {cacheStatus.tmdb.lastCallTime && (
                    <StatusRow label={t("ui.statusTmdbLastCall")} ok extra={new Date(cacheStatus.tmdb.lastCallTime).toLocaleTimeString(getLang())} />
                  )}
                </div>
              </div>
            )}

            {/* MDBList daily-quota parked keys (per-process operator diagnostics) */}
            {cacheStatus?.mdblistQuota && (
              <div className="surface-card border-white/10 rounded-2xl p-5 shadow-xl">
                <h2 className="text-base font-semibold mb-3">{t("ui.statusMdblistQuotaTitle")}</h2>
                <div className="space-y-1">
                  <StatusRow label={t("ui.statusMdblistParkedKeys")} ok extra={cacheStatus.mdblistQuota.parkedKeys} />
                  <StatusRow
                    label={t("ui.statusMdblistNextReset")}
                    ok
                    extra={
                      cacheStatus.mdblistQuota.nextResetAt
                        ? new Date(cacheStatus.mdblistQuota.nextResetAt).toLocaleString(getLang())
                        : t("ui.statusMdblistNoReset")
                    }
                  />
                </div>
                <p className="text-[11px] text-zinc-500 mt-2">{t("ui.statusMdblistScopeNote")}</p>
              </div>
            )}

            {/* Poster Cache Hit Rate & Pipeline */}
            {cacheStatus?.poster && (
              <div className="surface-card border-white/10 rounded-2xl p-5 shadow-xl">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-base font-semibold">{t("ui.statusPosterHitRateTitle")}</h2>
                  <span className="text-xs px-2 py-0.5 rounded-md bg-accent-orange/15 text-accent-orange border border-accent-orange/30 font-semibold">
                    {t("ui.statusHitRate", { rate: cacheStatus.poster.hitRate })}
                  </span>
                </div>
                <div className="space-y-1">
                  <StatusRow label={t("ui.statusPosterRequests")} ok extra={cacheStatus.poster.requests} />
                  <StatusRow label={t("ui.statusPosterServedCache")} ok extra={<>{cacheStatus.poster.hits} ({cacheStatus.poster.hitRate})</>} />
                  <StatusRow label={t("ui.statusPosterRendersZero")} ok extra={cacheStatus.poster.renders} />
                  <StatusRow label={t("ui.statusPosterActiveSlots")} ok extra={<>{cacheStatus.poster.activeRenders} / {cacheStatus.poster.maxConcurrent} {t("ui.statusPosterQueued", { count: cacheStatus.poster.queuedRenders })}</>} />
                  
                  {/* Formati erogati: barra di distribuzione + conteggi */}
                  <div className="pt-2">
                    <span className="text-xs text-zinc-400 block mb-1.5">{t("ui.statusPosterFormatDist")}</span>
                    {(() => {
                      const f = cacheStatus.poster.formats
                      const total = f.webp + f.avif + f.jpeg
                      const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0)
                      return (
                        <>
                          <div className="flex h-2 rounded-full overflow-hidden bg-white/[0.06] mb-2" aria-hidden="true">
                            <div className="bg-accent-orange" style={{ width: `${pct(f.webp)}%` }} />
                            <div className="bg-emerald-500" style={{ width: `${pct(f.avif)}%` }} />
                            <div className="bg-zinc-500" style={{ width: `${pct(f.jpeg)}%` }} />
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-400 font-mono tabular-nums">
                            <span>WebP <span className="text-accent-orange font-semibold">{f.webp} ({pct(f.webp)}%)</span></span>
                            <span>AVIF <span className="text-emerald-400 font-semibold">{f.avif} ({pct(f.avif)}%)</span></span>
                            <span>JPEG <span className="text-zinc-300 font-semibold">{f.jpeg} ({pct(f.jpeg)}%)</span></span>
                          </div>
                        </>
                      )
                    })()}
                  </div>

                  {/* Poster response latency, cached vs render (per-process diagnostics, rolling window) */}
                  <div className="pt-2">
                    <span className="text-xs text-zinc-400 block mb-1.5">{t("ui.statusPosterLatencyTitle")}</span>
                    {(() => {
                      const lat = cacheStatus.poster.latency
                      const minutes = lat ? Math.max(1, Math.round(lat.windowMs / 60000)) : 15
                      const sample = (s?: { count: number; p50Ms: number | null; p95Ms: number | null }) =>
                        s && s.count > 0 && s.p50Ms !== null && s.p95Ms !== null
                          ? t("ui.statusPosterLatencyValue", { count: s.count, p50: s.p50Ms, p95: s.p95Ms })
                          : t("ui.statusPosterLatencyNoData")
                      return (
                        <>
                          <div className="space-y-1">
                            <StatusRow label={t("ui.statusPosterLatencyCached")} ok={null} extra={sample(lat?.cached)} />
                            <StatusRow label={t("ui.statusPosterLatencyFresh")} ok={null} extra={sample(lat?.render)} />
                          </div>
                          <p className="text-[11px] text-zinc-500 mt-1.5">{t("ui.statusPosterLatencyNote", { minutes })}</p>
                        </>
                      )
                    })()}
                  </div>
                </div>
              </div>
            )}

            {/* Memoria & Sharp Engine */}
            {cacheStatus?.system && (
              <div className="surface-card border-white/10 rounded-2xl p-5 shadow-xl">
                <h2 className="text-base font-semibold mb-3">{t("ui.statusMemoryTitle")}</h2>
                <div className="space-y-1">
                  <StatusRow label={t("ui.statusMemoryRss")} ok extra={`${cacheStatus.system.memory.rssMb} MB`} />
                  <StatusRow label={t("ui.statusMemoryHeap")} ok extra={`${cacheStatus.system.memory.heapUsedMb} / ${cacheStatus.system.memory.heapTotalMb} MB`} />
                  <StatusRow label={t("ui.statusMemoryBuffer")} ok extra={`${(cacheStatus.system.sharp.memory.current / 1024 / 1024).toFixed(1)} MB (${t("ui.statusMemoryBufferMax", { max: `${(cacheStatus.system.sharp.memory.max / 1024 / 1024).toFixed(0)} MB` })})`} />
                  <StatusRow label={t("ui.statusMemorySharpSimd")} ok extra={t("ui.statusSharpSimdThreads", { concurrency: cacheStatus.system.sharp.concurrency, simd: cacheStatus.system.sharp.simd ? t("ui.statusSimdActive") : t("ui.statusSimdInactive") })} />
                  <StatusRow label={t("ui.statusMemoryUptime")} ok extra={t("ui.statusUptimeValue", { min: Math.floor(cacheStatus.system.uptimeSeconds / 60), sec: cacheStatus.system.uptimeSeconds })} />
                </div>
              </div>
            )}

            <div className="surface-card border-white/10 rounded-2xl p-5 shadow-xl">
              <h2 className="text-base font-semibold mb-3">{t("ui.statusCache")}</h2>
              {cacheLocked && !cacheStatus ? (
                adminTokenConfigured !== false ? (
                  <AdminUnlockCard
                    t={t}
                    className="space-y-2.5"
                    description={t("ui.statusTelemetryLocked")}
                    onUnlocked={() => void loadCacheStatus()}
                    onLock={() => { setCacheLocked(true); setCacheStatus(null) }}
                  />
                ) : (
                  <p className="text-xs text-zinc-400">{t("ui.statusCacheNoAuth")}</p>
                )
              ) : cacheStatus ? (
                <div className="space-y-1">
                  <StatusRow label={t("ui.statusCacheTotal")} ok extra={cacheStatus.totalEntries} />
                  <StatusRow label={t("ui.statusCacheUntagged")} ok extra={cacheStatus.untaggedEntries} />
                  {cacheStatus.taggedEntries.length > 0 ? (
                    <div className="pt-2 flex flex-wrap gap-2">
                      {cacheStatus.taggedEntries.map((entry) => (
                        <span key={entry.tag} className="px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-300">
                          {entry.tag}: <span className="text-foreground font-semibold">{entry.count}</span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">{t("ui.statusCacheEmpty")}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-zinc-500">{t("ui.statusCacheUnavailable")}</p>
              )}
            </div>

            <p className="text-xs text-zinc-500 text-center">{t("ui.statusUpdated", { time: new Date(data.timestamp).toLocaleString(getLang()) })}</p>
          </div>
        )}
      </div>
    </div>
  )
}
