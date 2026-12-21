"use client"

import { useState, useEffect, useRef, useCallback, type ReactNode } from "react"
import { toast } from "sonner"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { ApiError, http } from "@/lib/http"
import { requestOnboardingReplay } from "@/lib/onboarding-progress"
import { adminAuthHeaders, hasAdminToken } from "@/lib/admin-token"
import type { BackupExportOptions, BackupImportOptions } from "@/lib/useMappingsStore"
import {
  ALL_BACKUP_SECTIONS,
  hasOrderingData,
  hasPlotData,
  hasThumbnailData,
  type BackupSection,
  type BackupSections,
} from "@/lib/backup-sections"
import { isPosterMapping } from "@/lib/types"
import {
  Activity, ArrowUpDown, Check, ChevronDown, Database, Download, ExternalLink, FileText, Flame, Images, KeyRound,
  LayoutGrid, Library, SlidersHorizontal, Trash2, Upload, Wand2,
} from "lucide-react"

/** Tessera di una sezione del backup: checkbox reale (accessibile) con aspetto a scheda. */
function SectionTile({ icon, title, desc, count, checked, onChange }: {
  icon: ReactNode
  title: string
  desc: string
  count?: number
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label
      className={`relative flex items-start gap-3 p-3 rounded-xl border cursor-pointer touch-manipulation transition duration-150 active:scale-[0.99] focus-within:ring-2 focus-within:ring-accent-orange/60 ${
        checked
          ? "border-accent-orange/60 bg-accent-orange/[0.08] shadow-[0_0_0_1px_rgba(255,255,255,0.02)]"
          : "border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.06]"
      }`}
    >
      <input
        type="checkbox"
        aria-label={title}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
      />
      <span
        className={`w-9 h-9 shrink-0 rounded-lg flex items-center justify-center transition ${
          checked ? "bg-accent-orange/20 text-accent-orange" : "bg-white/[0.06] text-zinc-400"
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 pr-6">
        <span className="flex items-center gap-2">
          <span className="text-[13px] font-semibold text-zinc-100 leading-tight">{title}</span>
          {count !== undefined && (
            <span className="text-[10px] font-mono tabular-nums text-zinc-400 bg-white/[0.06] px-1.5 py-0.5 rounded-md">
              {count}
            </span>
          )}
        </span>
        <span className="block text-[11px] text-zinc-400 leading-snug mt-0.5">{desc}</span>
      </span>
      <span
        aria-hidden="true"
        className={`absolute top-2.5 right-2.5 w-5 h-5 rounded-full flex items-center justify-center border transition ${
          checked ? "bg-accent-orange border-accent-orange text-black" : "border-white/20 text-transparent"
        }`}
      >
        <Check className="w-3 h-3" strokeWidth={3} />
      </span>
    </label>
  )
}

/** Scheda Dati & Cache (backup, chiavi API, diagnostica). Estratta da SettingsPanel con il suo stato locale. */
export function DataPanel({ active, exportData, importData, setSettingsOpen, requestAction, afterBackup }: {
  active: boolean
  exportData: (opts?: BackupExportOptions) => void
  importData: (opts?: BackupImportOptions) => void
  setSettingsOpen: (v: boolean) => void
  /** Slot rendered between the Backup card and Diagnostics (API keys section). */
  afterBackup?: ReactNode
  /**
   * Guarded close+action (five-tab settings): export/import/repeat-setup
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
  const [diagOpen, setDiagOpen] = useState(false)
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
  // Diagnostica on-demand: il fetch parte solo a disclosure aperta (e tab
  // visibile), mai al mount — prima partiva sempre con token in sessione.
  useEffect(() => {
    if (adminUnlocked && active && diagOpen) loadSysStats()
  }, [loadSysStats, adminUnlocked, active, diagOpen])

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

  return (
    <div
      role="tabpanel"
      aria-label={t("ui.settingsTabData")}
      className={`space-y-4 text-xs ${active ? "block animate-tab-fade-in" : "hidden"}`}
    >
      {/* Backup & Configurazione — backup/diagnostics scope, separate from the
          API keys panel above (keys have their own Save). */}
      <div className="bg-surface/50 border border-surface2/60 rounded-xl p-4 space-y-3.5 shadow-sm">
        <span className="font-semibold text-zinc-100 text-sm flex items-center gap-2">
          <Database className="w-4 h-4 text-accent-orange" />
          <span>{t("ui.statusDataFile")}</span>
        </span>
        <p className="text-[11px] text-zinc-400 leading-relaxed -mt-1.5">{t("ui.dataFileHint")}</p>
        {/* Sezioni incluse nell'esportazione. L'import applica invece tutto ciò
            che trova nel file, fondendo i record per campo. */}
        <div className="space-y-2 pt-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{t("ui.backupSectionsTitle")}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <SectionTile
              icon={<SlidersHorizontal className="w-4 h-4" />}
              title={t("ui.settingsGlobal")}
              desc={t("ui.backupSecSettingsDesc")}
              checked={sections.settings}
              onChange={toggleSection("settings")}
            />
            <SectionTile
              icon={<Library className="w-4 h-4" />}
              title={t("ui.catalogs")}
              desc={t("ui.backupSecCatalogsDesc")}
              checked={sections.catalogs}
              onChange={toggleSection("catalogs")}
            />
            <SectionTile
              icon={<LayoutGrid className="w-4 h-4" />}
              title={t("ui.myPosters")}
              desc={t("ui.backupSecPostersDesc")}
              count={counts.posters}
              checked={sections.posters}
              onChange={toggleSection("posters")}
            />
            <SectionTile
              icon={<Images className="w-4 h-4" />}
              title={t("ui.thumbnailsNav")}
              desc={t("ui.backupSecThumbnailsDesc")}
              count={counts.thumbnails}
              checked={sections.thumbnails}
              onChange={toggleSection("thumbnails")}
            />
            <SectionTile
              icon={<ArrowUpDown className="w-4 h-4" />}
              title={t("ui.orderingsNav")}
              desc={t("ui.backupSecOrderingsDesc")}
              count={counts.orderings}
              checked={sections.orderings}
              onChange={toggleSection("orderings")}
            />
            <SectionTile
              icon={<FileText className="w-4 h-4" />}
              title={t("ui.plotsMode")}
              desc={t("ui.backupSecPlotsDesc")}
              count={counts.plots}
              checked={sections.plots}
              onChange={toggleSection("plots")}
            />
          </div>
        </div>
        {/* Personal API keys (device only, never server keys): consent first,
            separate opt-ins, all OFF by default. Overwrite is only meaningful
            with import enabled and resets when import is unchecked. */}
        <div className="rounded-xl border border-white/[0.08] bg-black/20 p-3 space-y-1">
          <p className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
            <KeyRound className="w-3.5 h-3.5 text-amber-400" />
            <span>{t("ui.backupPersonalKeysTitle")}</span>
          </p>
          <p data-testid="data-panel-scope" className="text-[11px] text-muted leading-relaxed">
            {t("ui.backupKeysPlaintextWarn")}
          </p>
          <label className="flex items-start gap-2 py-1 cursor-pointer touch-manipulation">
            <input
              type="checkbox"
              checked={includeKeysExport}
              onChange={(e) => setIncludeKeysExport(e.target.checked)}
              className="mt-0.5 shrink-0"
            />
            <span className="text-xs text-zinc-300 leading-relaxed">{t("ui.backupIncludePersonalKeys")}</span>
          </label>
          <label className="flex items-start gap-2 py-1 cursor-pointer touch-manipulation">
            <input
              type="checkbox"
              checked={importKeys}
              onChange={(e) => {
                const v = e.target.checked
                setImportKeys(v)
                if (!v) setOverwriteKeys(false)
              }}
              className="mt-0.5 shrink-0"
            />
            <span className="text-xs text-zinc-300 leading-relaxed">{t("ui.backupImportPersonalKeys")}</span>
          </label>
          <label className={`flex items-start gap-2 py-1 touch-manipulation ${importKeys ? "cursor-pointer" : "opacity-50"}`}>
            <input
              type="checkbox"
              checked={overwriteKeys}
              disabled={!importKeys}
              onChange={(e) => setOverwriteKeys(e.target.checked)}
              className="mt-0.5 shrink-0"
            />
            <span className="text-xs text-zinc-300 leading-relaxed">{t("ui.backupOverwritePersonalKeys")}</span>
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={!anySection}
            onClick={() => {
              guarded(() => {
                exportData({ includePersonalKeys: includeKeysExport, sections })
                setSettingsOpen(false)
              })
            }}
            className="flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold bg-accent-orange text-black hover:brightness-110 active:scale-[0.98] transition shadow-sm cursor-pointer touch-manipulation disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:brightness-100"
          >
            <Download className="w-4 h-4" />
            <span>{t("ui.exportJson")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              guarded(() => {
                importData({ importPersonalKeys: importKeys, overwritePersonalKeys: importKeys && overwriteKeys })
                setSettingsOpen(false)
              })
            }}
            className="flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold bg-white/[0.06] text-zinc-100 hover:bg-white/[0.1] active:scale-[0.98] transition border border-white/[0.1] cursor-pointer touch-manipulation"
          >
            <Upload className="w-4 h-4 text-blue-400" />
            <span>{t("ui.importJson")}</span>
          </button>
        </div>
        <p className="text-[11px] text-zinc-400 leading-relaxed -mt-1">
          {anySection ? t("ui.backupImportHint") : t("ui.backupNothingSelected")}
        </p>
        <button
          type="button"
          data-testid="repeat-setup"
          onClick={() => {
            guarded(() => {
              // Explicit replay intent for the current namespace only: the
              // wizard runs first (LangPicker), then AppShell opens the new
              // action checklist once. Keys, posters and settings are
              // untouched; other namespaces never see this intent.
              requestOnboardingReplay(currentUserId ?? null)
              setSettingsOpen(false)
              setShowLangPicker(true)
            })
          }}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-medium bg-white/[0.04] text-zinc-200 hover:text-white hover:bg-white/[0.08] active:scale-[0.98] transition border border-white/[0.08] cursor-pointer touch-manipulation"
        >
          <Wand2 className="w-4 h-4 text-accent-orange" />
          <span>{t("ui.repeatSetup")}</span>
        </button>
        <p className="text-[11px] text-zinc-400 leading-relaxed -mt-1.5">{t("ui.repeatSetupHint")}</p>
      </div>

      {afterBackup}

      {/* Diagnostica & manutenzione (disclosure: chiusa di default, contenuto
          smontato — niente DOM né fetch finché non la si apre) */}
      <div className="bg-surface/50 border border-surface2/60 rounded-xl p-4 space-y-3.5 shadow-sm">
        <button
          type="button"
          onClick={() => setDiagOpen((prev) => !prev)}
          aria-expanded={diagOpen}
          className="w-full min-h-[44px] py-1 flex items-center justify-between text-xs sm:text-sm font-medium text-muted px-0.5 cursor-pointer group touch-manipulation"
        >
          <span className="flex items-center gap-2 text-zinc-100 font-semibold text-sm">
            <Database className="w-4 h-4 text-amber-400" />
            <span>{t("ui.cacheDiagnostics")}</span>
          </span>
          <span className="flex items-center gap-2">
            <span className="text-zinc-400 text-xs font-mono tabular-nums bg-white/5 px-2.5 py-1 rounded-lg border border-white/5">
              {cacheCount !== null
                ? `${cacheCount} ${cacheCount === 1 ? t("ui.cacheEntryOne") : t("ui.cacheEntryMany")}`
                : t("ui.oneClick")}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-zinc-400 transition-transform duration-200 ${
                diagOpen ? "rotate-180" : ""
              }`}
            />
          </span>
        </button>
        {diagOpen && (
        <div className="space-y-3 animate-fade-in pt-1 border-t border-white/[0.04]">
        {adminUnlocked && sysStats && (
          <p className="text-xs text-zinc-400 font-mono tabular-nums px-0.5">
            {t("ui.statusMemoryRss")}: {sysStats.rssMb} MB · {t("ui.statusMemoryHeap")}:{" "}
            {sysStats.heapUsedMb}/{sysStats.heapTotalMb} MB · {t("ui.statusMemoryUptime")}:{" "}
            {t("ui.statusUptimeValue", {
              min: Math.floor(sysStats.uptimeSeconds / 60),
              sec: sysStats.uptimeSeconds,
            })}
          </p>
        )}
        {adminUnlocked && (
          <a
            href="/status"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-medium bg-white/[0.04] text-zinc-200 hover:text-white hover:bg-white/[0.08] active:scale-[0.98] transition border border-white/[0.08]"
          >
            <Activity className="w-4 h-4 text-emerald-400" />
            <span>{t("ui.statusTitle")}</span>
            <ExternalLink className="w-3.5 h-3.5 text-zinc-500" />
          </a>
        )}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={async () => {
              try {
                toast.info(t("ui.warmupStarted"))
                await http<{ ok: boolean }>("/api/warmup", { method: "POST", retries: 0 })
                toast.success(t("ui.warmupDone"))
              } catch {
                toast.error(t("ui.warmupError"))
              }
            }}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 active:scale-[0.98] transition border border-amber-500/20 cursor-pointer touch-manipulation"
          >
            <Flame className="w-4 h-4" />
            <span>{t("ui.warmup")}</span>
          </button>
          <button
            type="button"
            onClick={clearCache}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 active:scale-[0.98] transition border border-rose-500/20 cursor-pointer touch-manipulation"
          >
            <Trash2 className="w-4 h-4" />
            <span>{clearStatus === "cleared" ? t("ui.cleared") : t("ui.clearCache")}</span>
          </button>
        </div>
        <p className="text-[11px] text-zinc-400 leading-relaxed">{t("ui.maintenanceHint")}</p>
        </div>
        )}
      </div>

    </div>
  )
}
