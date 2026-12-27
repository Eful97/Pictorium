"use client"

import React, { useEffect, useState, useCallback } from "react"
import Link from "next/link"
import { Check, ChevronLeft, KeyRound, RefreshCw, TriangleAlert } from "lucide-react"
import { t, getLang, setLang, isDictionaryLoaded } from "@/lib/i18n"
import { loadLanguage } from "@/lib/i18n-loader"
import { uiLangFromBrowser } from "@/lib/regions"
import { APP_COMMIT, APP_VERSION } from "@/generated/app-version"
import { currentPathUuid } from "@/lib/user-token"
import { fetchHealth } from "@/lib/health-request"
import { adminAuthHeaders } from "@/lib/admin-token"
import { writePersonalDeviceKey } from "@/lib/device-keys"
import { AdminUnlockCard } from "@/components/AdminUnlockCard"
import { Toggle } from "@/components/Toggle"
import { LINK_BUTTON, PRIMARY_BUTTON, SOFT_BUTTON, SecretField, SettingsRowsContext } from "@/components/settings/SettingsRows"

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

const num = (n: number) => n.toLocaleString(getLang())

/** Localized date; a date without a time is read as UTC, so it never slips to the day before. */
function fmtDate(value: string | null | undefined, withTime = false): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleString(getLang(), {
    dateStyle: "medium",
    ...(withTime ? { timeStyle: "short" } : {}),
    ...(value.length === 10 ? { timeZone: "UTC" } : {}),
  })
}

/** One panel: related groups side by side, stacked on small screens. */
function Panel({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid gap-x-14 gap-y-9 rounded-3xl bg-surface p-5 sm:p-8 lg:grid-cols-2">{children}</div>
  )
}

function StatusGroup({ title, aside, note, testId, children }: {
  title: string
  aside?: React.ReactNode
  note?: React.ReactNode
  testId?: string
  children: React.ReactNode
}) {
  return (
    <section className="min-w-0" data-testid={testId}>
      <div className="flex items-baseline justify-between gap-4 pb-2">
        <h2 className="text-[15px] font-semibold text-foreground">{title}</h2>
        {aside && <span className="shrink-0 text-[13px] tabular-nums text-muted">{aside}</span>}
      </div>
      <div className="divide-y divide-border-subtle border-t border-border-subtle">{children}</div>
      {note && <p className="pt-2 text-[13px] leading-relaxed text-muted">{note}</p>}
    </section>
  )
}

/** A mark appears only where there is something to judge (`ok` true or false): plain numbers have none. */
function StatusRow({ label, ok, extra }: { label: string; ok?: boolean | null; extra?: React.ReactNode }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-0.5 py-2.5 text-sm">
      <span className="text-muted">{label}</span>
      <span className="ms-auto flex min-w-0 items-center gap-2 text-end font-medium tabular-nums text-foreground">
        {extra != null && <span className="min-w-0 break-words">{extra}</span>}
        {ok === true && <Check className="h-4 w-4 shrink-0 text-emerald-600" role="img" aria-label={t("ui.statusHealthy")} />}
        {ok === false && <TriangleAlert className="h-4 w-4 shrink-0 text-danger" role="img" aria-label={t("ui.statusDegraded")} />}
      </span>
    </div>
  )
}

/** One checked source. A near-zero time is a stored answer, not a measure: it is left out. */
function CheckRow({ label, check }: { label: string; check: CheckResult }) {
  return (
    <StatusRow
      label={label}
      ok={check.ok}
      extra={check.ok
        ? check.time >= 10 ? `${num(check.time)} ms` : undefined
        : <span className="text-danger">{check.status ? `HTTP ${check.status}` : t("ui.settingsNoAnswer")}</span>}
    />
  )
}

function EpisodeRatingsGroup({ info }: { info: NonNullable<HealthData["episodeRatings"]> }) {
  return (
    <StatusGroup title={t("ui.statusEpisodeRatings")} testId="status-episode-ratings-card">
      <StatusRow label={t("ui.statusEpisodeProvider")} extra={info.provider} />
      {info.trakt.configured && (
        <>
          <StatusRow label={t("ui.statusTraktPaused")} ok={!info.trakt.paused} extra={info.trakt.paused ? t("ui.statusTheatricalActiveYes") : t("ui.statusSimdInactive")} />
          <StatusRow label={t("ui.statusTraktRateLimited")} extra={num(info.trakt.rateLimited)} />
        </>
      )}
      <StatusRow label={t("ui.statusVoteFallbacks")} extra={num(info.fallbacks)} />
      <StatusRow label={t("ui.statusImdbIndexDate")} extra={fmtDate(info.imdbIndexBuiltAt) ?? t("ui.statusFillerUnavailable")} />
    </StatusGroup>
  )
}

/** The four databases. Fail-open by design: a missing field still shows its group, with an honest unavailable row. */
function DatabasesPanel({ data }: { data: HealthData | null }) {
  const count = (n?: number | null) => (n == null ? t("ui.statusFillerUnavailable") : num(n))
  const { quality, theatrical } = data ?? {}
  return (
    <Panel>
      <DbGroup db={theatrical} title={t("ui.statusTheatricalTitle")} testId="status-theatrical-card">
        {theatrical && (
          <>
            <StatusRow label={t("ui.statusTheatricalActive")} ok={theatrical.active || null} extra={theatrical.active ? t("ui.statusTheatricalActiveYes") : t("ui.statusTheatricalActiveNo")} />
            <StatusRow label={t("ui.statusTheatricalInTheaters")} extra={count(theatrical.inTheatersCount)} />
            <StatusRow label={t("ui.statusTheatricalUpcoming")} extra={count(theatrical.upcomingCount)} />
            {!!theatrical.incompleteRegions?.length && (
              <StatusRow label={t("ui.statusTheatricalIncomplete")} extra={theatrical.incompleteRegions.join(", ")} />
            )}
          </>
        )}
      </DbGroup>
      <DbGroup db={quality} title={t("ui.statusQualityTitle")} testId="status-quality-card">
        {quality && (
          <>
            <StatusRow label={t("ui.statusQualityMovies")} extra={count(quality.movieCount)} />
            <StatusRow label={t("ui.statusQualitySeries")} extra={count(quality.seriesCount)} />
          </>
        )}
      </DbGroup>
      {/* An old awards or filler snapshot only means that nothing changed. */}
      <DbGroup db={data?.awards} title={t("ui.statusAwardsTitle")} testId="status-awards-card" />
      <DbGroup db={data?.filler} title={t("ui.statusFillerTitle")} testId="status-filler-card" />
    </Panel>
  )
}

function DbGroup({ db, title, testId, children }: {
  children?: React.ReactNode
  db?: { source: "remote" | "bundled"; refreshedAt: string | null; snapshotDate?: string | null; recordCount: number }
  title: string
  testId: string
}) {
  const refreshed = fmtDate(db?.refreshedAt, true)
  // Data older than 72 h gets a warning (same window the theatrical snapshot uses).
  const [now] = useState(() => Date.now())
  const isOld = (date?: string | null) => !!date && now - new Date(date).getTime() > 72 * 60 * 60 * 1000
  // An upstream snapshot date may be legitimately old (anime filler): only theatrical expires on it.
  const staleSnapshot = testId === "status-theatrical-card" && isOld(db?.snapshotDate)
  return (
    <StatusGroup title={title} testId={testId}>
      <StatusRow
        label={t("ui.statusFillerUpdated")}
        ok={refreshed ? !isOld(db?.refreshedAt) : null}
        extra={refreshed ? <time dateTime={db?.refreshedAt ?? undefined}>{refreshed}</time> : t("ui.statusFillerUnavailable")}
      />
      {db && (
        <>
          <StatusRow
            label={t("ui.statusFillerSource")}
            extra={db.source === "remote"
              ? t("ui.statusFillerSourceRemote")
              : db.recordCount ? t("ui.statusFillerSourceBundled") : t("ui.statusFillerUnavailable")}
          />
          {db.snapshotDate && (
            <StatusRow label={t("ui.statusFillerSnapshotDate")} ok={staleSnapshot ? false : null} extra={fmtDate(db.snapshotDate) ?? db.snapshotDate} />
          )}
          <StatusRow label={t("ui.statusFillerRecords")} extra={num(db.recordCount)} />
          {children}
        </>
      )}
    </StatusGroup>
  )
}

function StorageGroup({ storage }: { storage: HealthData["storage"] }) {
  // Installazione fresca: il file nasce al primo save. "not found" con 0 poster
  // è lo stato iniziale sano, non un errore (nessun segno invece dell'avviso).
  const fresh = !storage.dataFileExists && storage.mappingsCount === 0
  const fileOk = fresh ? null : !!storage.dataFileExists
  return (
    <StatusGroup title={t("ui.statusStorage")}>
      {storage.mode === "kv" ? (
        <StatusRow label={t("ui.statusStorageMode")} ok extra={t("ui.statusStorageKv")} />
      ) : (
        <>
          <StatusRow label={t("ui.statusStorageMode")} extra={t("ui.statusStorageFile")} />
          <StatusRow label={t("ui.statusDataFile")} ok={fileOk} extra={storage.dataFileExists ? t("ui.statusDataFileName") : t("ui.statusNotFound")} />
        </>
      )}
      <StatusRow label={t("ui.statusSavedPosters")} extra={t("ui.statusPosterCount", { count: storage.mappingsCount })} />
    </StatusGroup>
  )
}

type PosterStats = NonNullable<CacheStatusData["poster"]>

function PosterGroups({ poster }: { poster: PosterStats }) {
  const { formats, latency } = poster
  const total = formats.webp + formats.avif + formats.jpeg
  const shares = [
    { name: "WebP", n: formats.webp, color: "bg-accent-orange" },
    { name: "AVIF", n: formats.avif, color: "bg-emerald-600" },
    { name: "JPEG", n: formats.jpeg, color: "bg-muted" },
  ].map((f) => ({ ...f, pct: total > 0 ? Math.round((f.n / total) * 100) : 0 }))
  const minutes = latency ? Math.max(1, Math.round(latency.windowMs / 60000)) : 15
  const sample = (s?: { count: number; p50Ms: number | null; p95Ms: number | null }) =>
    s && s.count > 0 && s.p50Ms !== null && s.p95Ms !== null
      ? t("ui.statusPosterLatencyValue", { count: s.count, p50: s.p50Ms, p95: s.p95Ms })
      : t("ui.statusPosterLatencyNoData")
  return (
    <>
      <StatusGroup title={t("ui.statusPosterHitRateTitle")} aside={t("ui.statusHitRate", { rate: poster.hitRate })}>
        <StatusRow label={t("ui.statusPosterRequests")} extra={num(poster.requests)} />
        <StatusRow label={t("ui.statusPosterServedCache")} extra={num(poster.hits)} />
        <StatusRow label={t("ui.statusPosterRendersZero")} extra={num(poster.renders)} />
        <StatusRow label={t("ui.statusPosterActiveSlots")} extra={<>{poster.activeRenders} / {poster.maxConcurrent} {t("ui.statusPosterQueued", { count: poster.queuedRenders })}</>} />
        <div className="py-3">
          <span className="block text-sm text-muted">{t("ui.statusPosterFormatDist")}</span>
          <div className="my-2.5 flex h-2 overflow-hidden rounded-full bg-surface2" aria-hidden="true">
            {shares.map((f) => <div key={f.name} className={f.color} style={{ width: `${f.pct}%` }} />)}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] tabular-nums text-muted">
            {shares.map((f) => (
              <span key={f.name} className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${f.color}`} aria-hidden="true" />
                {f.name} <span className="font-medium text-foreground">{num(f.n)} ({f.pct}%)</span>
              </span>
            ))}
          </div>
        </div>
      </StatusGroup>
      {/* Poster response latency, cached vs render (per-process diagnostics, rolling window) */}
      <StatusGroup
        title={t("ui.statusPosterLatencyTitle")}
        note={t("ui.statusPosterLatencyNote", { minutes })}
        testId="status-latency"
      >
        <StatusRow label={t("ui.statusPosterLatencyCached")} extra={sample(latency?.cached)} />
        <StatusRow label={t("ui.statusPosterLatencyFresh")} extra={sample(latency?.render)} />
      </StatusGroup>
    </>
  )
}

function TmdbUsageGroup({ tmdb }: { tmdb: NonNullable<CacheStatusData["tmdb"]> }) {
  return (
    <StatusGroup title={t("ui.statusTmdbTelemetry")} aside={t("ui.statusHitRate", { rate: tmdb.cacheHitRate })}>
      <StatusRow label={t("ui.statusTmdbTotalCalls")} extra={num(tmdb.totalCalls)} />
      <StatusRow label={t("ui.statusTmdbCacheHits")} extra={num(tmdb.cacheHits)} />
      <StatusRow label={t("ui.statusTmdbNetworkCalls")} extra={num(tmdb.networkCalls)} />
      {tmdb.lastCallTime && (
        <StatusRow label={t("ui.statusTmdbLastCall")} extra={new Date(tmdb.lastCallTime).toLocaleTimeString(getLang())} />
      )}
    </StatusGroup>
  )
}

/** MDBList daily-quota parked keys (per-process operator diagnostics). */
function MdblistGroup({ quota }: { quota: NonNullable<CacheStatusData["mdblistQuota"]> }) {
  return (
    <StatusGroup title={t("ui.statusMdblistQuotaTitle")} note={t("ui.statusMdblistScopeNote")} testId="status-mdblist">
      <StatusRow label={t("ui.statusMdblistParkedKeys")} extra={num(quota.parkedKeys)} />
      <StatusRow label={t("ui.statusMdblistNextReset")} extra={fmtDate(quota.nextResetAt, true) ?? t("ui.statusMdblistNoReset")} />
    </StatusGroup>
  )
}

function MemoryGroup({ system }: { system: NonNullable<CacheStatusData["system"]> }) {
  const { memory, sharp, uptimeSeconds } = system
  const mb = (bytes: number, digits: number) => `${(bytes / 1024 / 1024).toFixed(digits)} MB`
  return (
    <StatusGroup title={t("ui.statusMemoryTitle")}>
      <StatusRow label={t("ui.statusMemoryRss")} extra={`${memory.rssMb} MB`} />
      <StatusRow label={t("ui.statusMemoryHeap")} extra={`${memory.heapUsedMb} / ${memory.heapTotalMb} MB`} />
      <StatusRow label={t("ui.statusMemoryBuffer")} extra={`${mb(sharp.memory.current, 1)} (${t("ui.statusMemoryBufferMax", { max: mb(sharp.memory.max, 0) })})`} />
      <StatusRow label={t("ui.statusMemorySharpSimd")} extra={t("ui.statusSharpSimdThreads", { concurrency: sharp.concurrency, simd: sharp.simd ? t("ui.statusSimdActive") : t("ui.statusSimdInactive") })} />
      <StatusRow label={t("ui.statusMemoryUptime")} extra={t("ui.statusUptimeValue", { min: Math.floor(uptimeSeconds / 60), sec: uptimeSeconds })} />
    </StatusGroup>
  )
}

function CacheGroup({ cache }: { cache: CacheStatusData }) {
  return (
    <StatusGroup title={t("ui.statusCache")}>
      <StatusRow label={t("ui.statusCacheTotal")} extra={num(cache.totalEntries)} />
      <StatusRow label={t("ui.statusCacheUntagged")} extra={num(cache.untaggedEntries)} />
      {cache.taggedEntries.length > 0 ? (
        <div className="flex flex-wrap gap-2 py-3">
          {cache.taggedEntries.map((entry) => (
            <span key={entry.tag} className="rounded-lg bg-surface2 px-2.5 py-1 text-[13px] tabular-nums text-muted">
              {entry.tag} <span className="font-medium text-foreground">{num(entry.count)}</span>
            </span>
          ))}
        </div>
      ) : (
        <p className="py-3 text-[13px] text-muted">{t("ui.statusCacheEmpty")}</p>
      )}
    </StatusGroup>
  )
}

/** The answer to "is everything working?", before any detail. */
function Verdict({ data }: { data: HealthData }) {
  const healthy = data.status === "healthy"
  const Icon = !data.tmdb.apiKey ? KeyRound : healthy ? Check : TriangleAlert
  const tone = !data.tmdb.apiKey ? "bg-surface2 text-muted" : healthy ? "bg-emerald-600/15 text-emerald-600" : "bg-surface2 text-warning"
  return (
    <div className="flex items-center gap-4">
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${tone}`} aria-hidden="true">
        <Icon className="h-6 w-6" />
      </span>
      <p className={`font-semibold tracking-tight text-foreground ${data.tmdb.apiKey ? "text-3xl sm:text-4xl" : "text-lg"}`}>
        {!data.tmdb.apiKey ? t("ui.statusTmdbKeyMissing") : healthy ? t("ui.statusHealthy") : t("ui.statusDegraded")}
      </p>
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
    setLoading(true)
    setError("")
    try {
      const r = await fetchHealth()
      if (!r.ok && r.status !== 503) throw new Error(`HTTP ${r.status}`)
      const d = await r.json()
      setData(d)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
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
    <SettingsRowsContext value={true}>
      <div className="min-h-screen bg-background text-foreground relative isolate">
        <div className="app-shell-bg is-inner" aria-hidden="true" />
        <main className="mx-auto max-w-5xl px-4 py-8 sm:py-10">
          <Link href={backHref} className={`${LINK_BUTTON} mb-4`}>
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            {t("ui.statusBack")}
          </Link>

          <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-5">
            <div className="min-w-0">
              <h1 className="text-[15px] font-semibold text-muted">{t("ui.statusTitle")}</h1>
              <div className="mt-3" role="status">
                {data ? <Verdict data={data} /> : loading && <p className="text-lg text-muted">{t("ui.statusLoading")}</p>}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {/* It only re-reads the cache numbers: no numbers, no switch. */}
              {cacheStatus && (
                <span className="flex items-center gap-1 text-[13px] text-foreground">
                  <span aria-hidden="true">{t("ui.statusAutoRefresh")}</span>
                  <Toggle value={autoRefresh} onChange={setAutoRefresh} label={t("ui.statusAutoRefresh")} />
                </span>
              )}
              <button type="button" onClick={() => void handleRefresh()} disabled={refreshing} className={SOFT_BUTTON}>
                <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
                {t("ui.statusRefresh")}
              </button>
            </div>
          </header>

          <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[13px] tabular-nums text-muted">
            {lastRefresh && <span>{t("ui.statusUpdated", { time: lastRefresh.toLocaleTimeString(getLang()) })}</span>}
            <span data-testid="status-build" dir="ltr">v{APP_VERSION} · {APP_COMMIT}</span>
            {uuid && <span>{t("ui.userSpaceTitle")}: <span dir="ltr">{uuid.slice(0, 8)}…</span></span>}
          </p>

          {error && <p role="alert" className="mt-4 text-sm text-danger">{t("ui.statusError", { msg: error })}</p>}

          {data && !data.tmdb.apiKey && (
            <form
              className="mt-6 rounded-3xl bg-surface p-5 sm:p-8"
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
              <label htmlFor="status-tmdb-key" className="block text-[15px] font-semibold">{t("ui.tmdbKey")}</label>
              <p className="mt-0.5 text-[13px] text-muted">{t("ui.statusKeyShared")}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <SecretField
                  id="status-tmdb-key"
                  type="password"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder={t("ui.tmdbKeyPlaceholder")}
                  className="flex-1 basis-52"
                />
                <button type="submit" disabled={!keyInput.trim()} className={PRIMARY_BUTTON}>{t("ui.save")}</button>
              </div>
            </form>
          )}

          <div className="mt-6 space-y-4">
            {data?.tmdb.apiKey && (
              <Panel>
                <StatusGroup title={t("ui.statusTmdb")}>
                  <CheckRow label={t("ui.statusTrending")} check={data.tmdb.trending} />
                  <CheckRow label={t("ui.statusSearch")} check={data.tmdb.search} />
                  <CheckRow label={t("ui.statusPopular")} check={data.tmdb.popular} />
                  <CheckRow label={t("ui.statusExternalIds")} check={data.tmdb.externalIds} />
                </StatusGroup>
                <StatusGroup title={t("ui.statusStreaming")}>
                  <CheckRow label={t("ui.statusJustwatch")} check={data.streaming.justwatch} />
                  <CheckRow label={t("ui.statusFlixpatrol")} check={data.streaming.flixpatrol} />
                </StatusGroup>
              </Panel>
            )}

            {/* Databases stay visible on a failed health fetch (honest unavailable rows). */}
            {(data || !loading) && <DatabasesPanel data={data} />}

            {data && (
              <Panel>
                {data.episodeRatings && <EpisodeRatingsGroup info={data.episodeRatings} />}
                <StorageGroup storage={data.storage} />
              </Panel>
            )}

            {data && (cacheStatus ? (
              <Panel>
                {cacheStatus.poster && <PosterGroups poster={cacheStatus.poster} />}
                {cacheStatus.tmdb && <TmdbUsageGroup tmdb={cacheStatus.tmdb} />}
                {cacheStatus.mdblistQuota && <MdblistGroup quota={cacheStatus.mdblistQuota} />}
                {cacheStatus.system && <MemoryGroup system={cacheStatus.system} />}
                <CacheGroup cache={cacheStatus} />
              </Panel>
            ) : (
              <section className="rounded-3xl bg-surface p-5 sm:p-8">
                <h2 className="text-[15px] font-semibold">{t("ui.statusCache")}</h2>
                <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
                  {!cacheLocked
                    ? t("ui.statusCacheUnavailable")
                    : adminTokenConfigured === false ? t("ui.statusCacheNoAuth") : t("ui.statusTelemetryLocked")}
                </p>
                {cacheLocked && adminTokenConfigured !== false && (
                  <AdminUnlockCard
                    t={t}
                    onUnlocked={() => void loadCacheStatus()}
                    onLock={() => { setCacheLocked(true); setCacheStatus(null) }}
                  />
                )}
              </section>
            ))}
          </div>
        </main>
      </div>
    </SettingsRowsContext>
  )
}
