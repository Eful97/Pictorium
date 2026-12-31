"use client"

import { useState, useEffect, useRef, useCallback } from "react"
import { toast } from "sonner"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { ApiError, http } from "@/lib/http"
import { requestOnboardingReplay } from "@/lib/onboarding-progress"
import { adminAuthHeaders, hasAdminToken } from "@/lib/admin-token"
import type { BackupExportOptions, BackupImportOptions } from "@/lib/useMappingsStore"
import {
  ALL_BACKUP_SECTIONS,
  describeBackupFile,
  hasOrderingData,
  hasPlotData,
  hasThumbnailData,
  type BackupSection,
  type BackupSections,
  type BackupFileSummary,
} from "@/lib/backup-sections"
import { fetchHealth } from "@/lib/health-request"
import { Toggle } from "@/components/Toggle"
import { DANGER_LINK, Group, LINK_BUTTON, PRIMARY_BUTTON, Row, SOFT_BUTTON } from "@/components/settings/SettingsRows"
import { isPosterMapping } from "@/lib/types"
import {
  AlignLeft as AlignLeftIcon,
  ArrowDownUp as ArrowDownUpIcon,
  Check,
  Download,
  Folder as FolderIcon,
  Image as ImageIcon,
  Settings as SettingsIcon,
  Tv as TvIcon,
  Upload,
  type LucideIcon,
} from "lucide-react"

const CARD = "rounded-xl border border-border p-4"

/** A section to include: a tile that is a checkbox. */
function SectionTile({ icon: Icon, title, hint, checked, onChange }: {
  icon: LucideIcon
  title: string
  hint: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3 transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-orange ${
      checked ? "border-accent-orange bg-surface2" : "border-border"
    }`}>
      <input type="checkbox" className="sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="flex items-center justify-between" aria-hidden="true">
        <Icon className="h-[18px] w-[18px]" />
        <Check className={`h-4 w-4 text-accent-orange ${checked ? "" : "invisible"}`} />
      </span>
      <span className="text-sm font-medium text-foreground">{title}</span>
      <span className="text-xs leading-snug text-muted">{hint}</span>
    </label>
  )
}

type Picked = { file: File; summary: BackupFileSummary | null }

type ServiceCheck = { ok: boolean; time: number }

/** Asks the server how its sources answer, only when the user presses the button. */
function ServicesGroup({ showDetails }: { showDetails: boolean }) {
  const { t } = useT()
  const [checking, setChecking] = useState(false)
  const [failed, setFailed] = useState(false)
  const [services, setServices] = useState<{ name: string; check: ServiceCheck | null }[] | null>(null)
  const check = async () => {
    setChecking(true)
    setFailed(false)
    try {
      const res = await fetchHealth()
      // 503 = at least one source is down: the body still says which one.
      if (!res.ok && res.status !== 503) throw new Error(String(res.status))
      const data = (await res.json()) as {
        tmdb: { apiKey: boolean; search: ServiceCheck }
        streaming: { justwatch: ServiceCheck; flixpatrol: ServiceCheck }
      }
      // Without a TMDB key none of the three is really asked.
      const of = (c: ServiceCheck) => (data.tmdb.apiKey ? c : null)
      setServices([
        { name: "TMDB", check: of(data.tmdb.search) },
        { name: "JustWatch", check: of(data.streaming.justwatch) },
        { name: "FlixPatrol", check: of(data.streaming.flixpatrol) },
      ])
    } catch {
      setServices(null)
      setFailed(true)
    } finally {
      setChecking(false)
    }
  }
  return (
    <Group
      title={t("ui.statusTitle")}
      action={
        <button type="button" className={LINK_BUTTON} disabled={checking} onClick={() => void check()}>
          {t(checking ? "ui.loading" : "ui.settingsCheckNow")}
        </button>
      }
    >
      {failed && <p role="alert" className="py-3 text-[13px] text-danger">{t("ui.settingsNoAnswer")}</p>}
      {services?.map(({ name, check: c }) => (
        <Row
          key={name}
          label={name}
          hint={!c ? t("ui.statusTmdbKeyMissing") : // A near-zero time is a stored answer, not a measure.
            c.ok && c.time >= 10 ? t("ui.settingsAnswersIn", { ms: c.time }) : undefined}
        >
          {c && (c.ok
            ? <Check className="h-[18px] w-[18px] text-emerald-600" aria-hidden="true" />
            : <span className="text-[13px] font-semibold text-danger">{t("ui.settingsNoAnswer")}</span>)}
        </Row>
      ))}
      {showDetails && (
        <Row label={t("ui.settingsAllDetails")}>
          <a href="/status" target="_blank" rel="noopener noreferrer" className={SOFT_BUTTON}>{t("ui.settingsOpen")}</a>
        </Row>
      )}
    </Group>
  )
}

/** Scheda Dati & Cache (backup, chiavi API, diagnostica). Estratta da SettingsPanel con il suo stato locale. */
export function DataPanel({ active, exportData, importData, setSettingsOpen, requestAction, part }: {
  active: boolean
  /** Open page, when it is one of these. */
  part?: "backup" | "status"
  exportData: (opts?: BackupExportOptions) => void
  importData: (opts?: BackupImportOptions) => void
  setSettingsOpen: (v: boolean) => void
  /**
   * Guarded close+action (settings): export/import/repeat-setup
   * run through the session dirty-guard and execute only on confirmed
   * close — never an implicit bypass. Absent = legacy direct behavior.
   */
  requestAction?: (run: () => void) => void
}) {
  // Explicit library/store actions stay explicit: they close the panel and
  // run, but through the dirty-guard when the owner provides one.
  const guarded = (run: () => void) => {
    if (requestAction) requestAction(run)
    else run()
  }
  const setShowLangPicker = usePSelector((v) => v.setShowLangPicker)
  const currentUserId = usePSelector((v) => v.currentUserId)
  const { t } = useT()
  const [clearStatus, setClearStatus] = useState<"idle" | "clearing" | "cleared">("idle")
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Personal-keys backup opt-ins: all OFF by default (fail-closed).
  const [includeKeysExport, setIncludeKeysExport] = useState(false)
  const [importKeys, setImportKeys] = useState(false)
  const [overwriteKeys, setOverwriteKeys] = useState(false)
  // Sezioni del backup: tutte incluse di default, l'utente toglie ciò che non serve.
  const [sections, setSections] = useState<BackupSections>({ ...ALL_BACKUP_SECTIONS })
  const toggleSection = (key: BackupSection) => (v: boolean) => setSections((prev) => ({ ...prev, [key]: v }))
  const anySection = Object.values(sections).some(Boolean)
  const allMappings = usePSelector((v) => v.allMappings)
  const counts = {
    posters: (allMappings ?? []).filter(isPosterMapping).length,
    thumbnails: (allMappings ?? []).filter(hasThumbnailData).length,
    orderings: (allMappings ?? []).filter(hasOrderingData).length,
    plots: (allMappings ?? []).filter(hasPlotData).length,
  }
  const [cacheCount, setCacheCount] = useState<number | null>(null)
  // Disclosure "Diagnostica & manutenzione": chiusa di default, contenuto
  // SMONTATO (niente DOM né fetch finché l'utente non la apre).
  // Snapshot compatto delle risorse server: visibile SOLO con admin token in
  // sessione. Doppio fail-closed: niente token → niente fetch e niente render;
  // con token ma 401/errore (l'endpoint richiede requireAdminToken anche su
  // istanze pubbliche) → sysStats resta null e la riga non si mostra.
  const [sysStats, setSysStats] = useState<{
    rssMb: number
    heapUsedMb: number
    heapTotalMb: number
    uptimeSeconds: number
  } | null>(null)
  const [adminUnlocked, setAdminUnlocked] = useState<boolean>(() => hasAdminToken())
  // Il token admin si sblocca nella tab Sicurezza: rilegge la sessione quando questa tab torna attiva.
  useEffect(() => {
    if (active) setAdminUnlocked(hasAdminToken())
  }, [active])
  const loadSysStats = useCallback(() => {
    if (!hasAdminToken()) return
    fetch("/api/cache/status", { headers: adminAuthHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.totalEntries === "number") setCacheCount(data.totalEntries)
        const mem = data?.system?.memory
        const uptime = data?.system?.uptimeSeconds
        if (mem && typeof mem.rssMb === "number" && typeof uptime === "number") {
          setSysStats({
            rssMb: mem.rssMb,
            heapUsedMb: mem.heapUsedMb ?? 0,
            heapTotalMb: mem.heapTotalMb ?? 0,
            uptimeSeconds: uptime,
          })
        }
      })
      .catch(() => null)
  }, [])
  // Diagnostica on-demand: il fetch parte solo a pagina aperta, mai al mount.
  useEffect(() => {
    if (adminUnlocked && active && part === "status") loadSysStats()
  }, [loadSysStats, adminUnlocked, active, part])

  const clearCache = async () => {
    setClearStatus("clearing")
    try {
      await http<{ ok: boolean }>("/api/cache/clear", { method: "POST", retries: 0 })
      setClearStatus("cleared")
      toast.success(t("ui.cleared"))
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current)
      clearTimerRef.current = setTimeout(() => setClearStatus("idle"), 1500)
    } catch (error) {
      setClearStatus("idle")
      const message =
        error instanceof ApiError && error.status === 401
          ? t("ui.clearCacheUnauthorized")
          : t("ui.clearCacheError")
      toast.error(message)
    }
  }

  useEffect(() => {
    return () => {
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current)
    }
  }, [])

  const warmup = async () => {
    try {
      toast.info(t("ui.warmupStarted"))
      await http<{ ok: boolean }>("/api/warmup", { method: "POST", retries: 0 })
      toast.success(t("ui.warmupDone"))
    } catch {
      toast.error(t("ui.warmupError"))
    }
  }

  const replaySetup = () => {
    guarded(() => {
      // Explicit replay intent for the current namespace only: the
      // wizard runs first (LangPicker), then AppShell opens the new
      // action checklist once. Keys, posters and settings are
      // untouched; other namespaces never see this intent.
      requestOnboardingReplay(currentUserId ?? null)
      setSettingsOpen(false)
      setShowLangPicker(true)
    })
  }

  const runExport = () => {
    guarded(() => {
      exportData({ includePersonalKeys: includeKeysExport, sections })
      setSettingsOpen(false)
    })
  }

  const runImport = (file: File) => {
    guarded(() => {
      importData({ file, importPersonalKeys: importKeys, overwritePersonalKeys: importKeys && overwriteKeys })
      setPicked(null)
      setSettingsOpen(false)
    })
  }

  // Chosen file, read here to show what it holds before anything is applied.
  const [picked, setPicked] = useState<Picked | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const pickFile = async (file: File | undefined) => {
    if (!file) return
    setImportKeys(false)
    setOverwriteKeys(false)
    let summary: BackupFileSummary | null = null
    try {
      summary = describeBackupFile(JSON.parse(await file.text()))
    } catch { /* not a JSON file: shown as unreadable */ }
    setPicked({ file, summary })
  }

  const toggleImportKeys = (v: boolean) => {
    setImportKeys(v)
    if (!v) setOverwriteKeys(false)
  }

  const allSections = Object.values(sections).every(Boolean)
  const tiles: ReadonlyArray<{ key: BackupSection; icon: LucideIcon; title: string; desc: string; count?: number }> = [
    { key: "settings", icon: SettingsIcon, title: t("ui.settingsGlobal"), desc: t("ui.backupSecSettingsDesc") },
    { key: "catalogs", icon: FolderIcon, title: t("ui.catalogs"), desc: t("ui.backupSecCatalogsDesc") },
    { key: "posters", icon: ImageIcon, title: t("ui.myPosters"), desc: t("ui.backupSecPostersDesc"), count: counts.posters },
    { key: "thumbnails", icon: TvIcon, title: t("ui.thumbnailsNav"), desc: t("ui.backupSecThumbnailsDesc"), count: counts.thumbnails },
    { key: "orderings", icon: ArrowDownUpIcon, title: t("ui.orderingsNav"), desc: t("ui.backupSecOrderingsDesc"), count: counts.orderings },
    { key: "plots", icon: AlignLeftIcon, title: t("ui.plotsMode"), desc: t("ui.backupSecPlotsDesc"), count: counts.plots },
  ]
  const found = picked?.summary
    ? tiles
        .filter((tile) => picked.summary?.sections[tile.key])
        .map((tile) => {
          const n = tile.key in picked.summary!.counts ? picked.summary!.counts[tile.key as keyof BackupFileSummary["counts"]] : 0
          return n > 0 ? `${tile.title} (${n})` : tile.title
        })
    : []
  return (
    <div hidden={!active}>
      <div hidden={part !== "backup"} className="space-y-4">
        <div className={CARD}>
          <Group
            title={t("ui.backupSectionsTitle")}
            action={!allSections && (
              <button type="button" className={LINK_BUTTON} onClick={() => setSections({ ...ALL_BACKUP_SECTIONS })}>{t("ui.selectAll")}</button>
            )}
          >
            <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-3">
              {tiles.map((tile) => (
                <SectionTile
                  key={tile.key}
                  icon={tile.icon}
                  title={tile.count === undefined ? tile.title : `${tile.title} (${tile.count})`}
                  hint={tile.desc}
                  checked={sections[tile.key]}
                  onChange={toggleSection(tile.key)}
                />
              ))}
            </div>
          </Group>
          <label className="mt-4 flex cursor-pointer items-start gap-3 border-t border-border pt-4">
            <input
              type="checkbox"
              checked={includeKeysExport}
              onChange={(e) => setIncludeKeysExport(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-accent-orange-strong"
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">{t("ui.backupIncludePersonalKeys")}</span>
              <span data-testid="data-panel-scope" className="mt-0.5 block text-[13px] leading-snug text-muted">{t("ui.backupKeysPlaintextWarn")}</span>
            </span>
          </label>
          <button type="button" className={`${PRIMARY_BUTTON} mt-4 w-full`} disabled={!anySection} onClick={runExport}>
            <Download className="h-4 w-4" aria-hidden="true" />
            {t("ui.exportJson")}
          </button>
          {!anySection && <p className="mt-2 text-[13px] text-muted">{t("ui.backupNothingSelected")}</p>}
        </div>

        <div
          className={CARD}
          data-testid="backup-restore"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); void pickFile(e.dataTransfer.files?.[0]) }}
        >
          <Group title={t("ui.importJson")}>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              data-testid="backup-file"
              // Cleared so that the same file can be chosen again.
              onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = "" }}
            />
            {!picked ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-5 text-center">
                <Upload className="h-5 w-5 text-muted" aria-hidden="true" />
                <p className="text-[13px] text-muted">{t("ui.backupDropHint")}</p>
                <button type="button" className={SOFT_BUTTON} onClick={() => fileRef.current?.click()}>{t("ui.settingsChooseFile")}</button>
              </div>
            ) : (
              <div className="rounded-xl bg-surface2 px-4 py-3">
                <p className="break-all text-sm font-medium text-foreground">{picked.file.name}</p>
                {picked.summary ? (
                  <>
                    {found.length > 0 && <p className="mt-1 text-[13px] text-foreground">{t("ui.backupContains", { list: found.join(", ") })}</p>}
                    <p className="mt-1 text-[13px] text-muted">{t("ui.backupImportHint")}</p>
                    {picked.summary.personalKeys && (
                      <div className="mt-2 divide-y divide-border">
                        <Row label={t("ui.backupImportPersonalKeys")}>
                          <Toggle value={importKeys} onChange={toggleImportKeys} label={t("ui.backupImportPersonalKeys")} />
                        </Row>
                        <Row label={t("ui.backupOverwritePersonalKeys")}>
                          <Toggle value={overwriteKeys} onChange={setOverwriteKeys} disabled={!importKeys} label={t("ui.backupOverwritePersonalKeys")} />
                        </Row>
                      </div>
                    )}
                  </>
                ) : (
                  <p role="alert" className="mt-1 text-[13px] text-danger">{t("ui.importError")}</p>
                )}
                <div className="mt-3 flex justify-end gap-2">
                  <button type="button" className={SOFT_BUTTON} onClick={() => setPicked(null)}>{t("ui.cancel")}</button>
                  {picked.summary && (
                    <button type="button" className={PRIMARY_BUTTON} onClick={() => runImport(picked.file)}>{t("ui.backupImport")}</button>
                  )}
                </div>
              </div>
            )}
          </Group>
        </div>
      </div>
      <div hidden={part !== "status"}>
        <ServicesGroup showDetails={adminUnlocked} />
        <Group title={t("ui.cacheDiagnostics")}>
          <Row label={t("ui.warmup")} hint={t("ui.settingsWarmupHint")}>
            <button type="button" className={SOFT_BUTTON} aria-label={`${t("ui.settingsStart")}: ${t("ui.warmup")}`} onClick={() => void warmup()}>
              {t("ui.settingsStart")}
            </button>
          </Row>
          <Row
            label={t("ui.clearCache")}
            hint={`${t("ui.settingsClearHint")}${cacheCount === null ? "" : ` (${cacheCount} ${t(cacheCount === 1 ? "ui.cacheEntryOne" : "ui.cacheEntryMany")})`}`}
          >
            <button type="button" className={DANGER_LINK} aria-label={`${t("ui.settingsEmpty")}: ${t("ui.clearCache")}`} disabled={clearStatus === "clearing"} onClick={() => void clearCache()}>
              {t(clearStatus === "cleared" ? "ui.cleared" : "ui.settingsEmpty")}
            </button>
          </Row>
          {adminUnlocked && sysStats && (
            <>
              <Row label={t("ui.statusMemoryRss")} hint={`${t("ui.statusMemoryHeap")}: ${sysStats.heapUsedMb}/${sysStats.heapTotalMb} MB`}>
                <span className="text-[13px] font-semibold tabular-nums">{sysStats.rssMb} MB</span>
              </Row>
              <Row label={t("ui.statusMemoryUptime")}>
                <span className="text-[13px] font-semibold tabular-nums">
                  {t("ui.statusUptimeValue", { min: Math.floor(sysStats.uptimeSeconds / 60), sec: sysStats.uptimeSeconds })}
                </span>
              </Row>
            </>
          )}
          <Row label={t("ui.repeatSetup")} hint={t("ui.repeatSetupHint")}>
            <button
              type="button"
              data-testid="repeat-setup"
              className={SOFT_BUTTON}
              aria-label={`${t("ui.settingsStart")}: ${t("ui.repeatSetup")}`}
              onClick={replaySetup}
            >
              {t("ui.settingsStart")}
            </button>
          </Row>
        </Group>
      </div>
    </div>
  )
}
