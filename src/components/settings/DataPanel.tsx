"use client"

import { useState, useEffect, useRef, useCallback, type ReactNode } from "react"
import { toast } from "sonner"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { ApiError, http } from "@/lib/http"
import { requestOnboardingReplay } from "@/lib/onboarding-progress"
import { MenuItem } from "@/components/ui"
import { adminAuthHeaders, hasAdminToken } from "@/lib/admin-token"
import type { BackupExportOptions, BackupImportOptions } from "@/lib/useMappingsStore"
import { AdminUnlockCard } from "@/components/AdminUnlockCard"
import { Activity, ChevronDown, Database, Download, ExternalLink, Flame, KeyRound, Lock, Trash2, Upload, Wand2 } from "lucide-react"

/** Scheda Dati & Cache (backup, diagnostica, token admin, PIN). Estratta da SettingsPanel con il suo stato locale. */
export function DataPanel({ active, exportData, importData, setSettingsOpen, multiUserOn, requestAction, afterBackup }: {
  active: boolean
  exportData: (opts?: BackupExportOptions) => void
  importData: (opts?: BackupImportOptions) => void
  setSettingsOpen: (v: boolean) => void
  multiUserOn: boolean | null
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
  const [cacheCount, setCacheCount] = useState<number | null>(null)
  // Disclosure "Diagnostica & manutenzione": chiusa di default, contenuto
  // SMONTATO (niente DOM né fetch finché l'utente non la apre).
  const [diagOpen, setDiagOpen] = useState(false)
  // Disclosure "Sicurezza & Accesso PIN": stesso pattern, chiusa di default.
  const [pinOpen, setPinOpen] = useState(false)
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
  const [pinConfig, setPinConfig] = useState<{ hasPin: boolean } | null>(null)
  const [pinModalMode, setPinModalMode] = useState<"set" | "remove" | null>(null)
  const [curPinInput, setCurPinInput] = useState("")
  const [newPinInput, setNewPinInput] = useState("")
  const [pinBusy, setPinBusy] = useState(false)
  // Presenza di ADMIN_TOKEN sul server (da GET /api/auth/pin): la card Token
  // admin (AdminUnlockCard condivisa con /status) si mostra solo quando serve
  // davvero. null = ancora ignoto: si mostra come oggi (fail-open display,
  // mai togliere UI su rete lenta).
  const [adminTokenConfigured, setAdminTokenConfigured] = useState<boolean | null>(null)

  const refreshPin = () => {
    fetch("/api/auth/pin")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.hasPin === "boolean") setPinConfig(data)
        if (data && typeof data.hasAdminToken === "boolean") setAdminTokenConfigured(data.hasAdminToken)
      })
      .catch(() => null)
  }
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
    refreshPin()
  }, [])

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
        <p data-testid="data-panel-scope" className="text-[11px] text-muted leading-relaxed">
          {t("ui.backupKeysPlaintextWarn")}
        </p>
        {/* Personal API keys (device only, never server keys): consent first,
            separate opt-ins, all OFF by default. Overwrite is only meaningful
            with import enabled and resets when import is unchecked. */}
        <div className="space-y-1 pt-1">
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
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <MenuItem
            icon={<Download className="w-4 h-4 text-accent-orange" />}
            label={t("ui.exportJson")}
            onClick={() => {
              guarded(() => {
                exportData({ includePersonalKeys: includeKeysExport })
                setSettingsOpen(false)
              })
            }}
          />
          <MenuItem
            icon={<Upload className="w-4 h-4 text-blue-400" />}
            label={t("ui.importJson")}
            onClick={() => {
              guarded(() => {
                importData({ importPersonalKeys: importKeys, overwritePersonalKeys: importKeys && overwriteKeys })
                setSettingsOpen(false)
              })
            }}
          />
        </div>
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

      {/* (spazio utente, UUID e chiavi: nel tab Spazio dedicato sotto) */}

      {/* Token admin — solo quando il server ha PICTORIUM_ADMIN_TOKEN: senza
          sblocco, warmup/clear/save rispondono 401. Solo sessione (muore col
          tab, mai su disco). Su istanze pubbliche non serve: la card sparisce. */}
      {adminTokenConfigured !== false && (
        <AdminUnlockCard
          t={t}
          onUnlocked={() => {
            setAdminUnlocked(true)
            loadSysStats()
          }}
          onLock={() => {
            setAdminUnlocked(false)
            setSysStats(null)
          }}
        />
      )}

      {/* Sicurezza & Accesso PIN — nascosta con multi-user ON (lì il cancello
          è la password dello spazio e l'admin è ADMIN_TOKEN): niente doppio
          lucchetto. Si mostra finché lo stato è ignoto (fail-open display). */}
      {multiUserOn !== true && (
      <div className="bg-surface/50 border border-surface2/60 rounded-xl p-4 space-y-3.5 shadow-sm">
        <button
          type="button"
          onClick={() => setPinOpen((prev) => !prev)}
          aria-expanded={pinOpen}
          className="w-full min-h-[44px] py-1 flex items-center justify-between text-xs sm:text-sm font-medium text-muted px-0.5 cursor-pointer group touch-manipulation"
        >
          <span className="flex items-center gap-2 text-zinc-100 font-semibold text-sm">
            <Lock className="w-4 h-4 text-amber-400" />
            <span>{t("ui.pinSecurityTitle")}</span>
          </span>
          <span className="flex items-center gap-2">
            <span
              className={`text-xs font-semibold px-2.5 py-1 rounded-lg border ${
                pinConfig?.hasPin
                  ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                  : "bg-white/5 text-zinc-400 border-white/5"
              }`}
            >
              {pinConfig?.hasPin ? t("ui.pinActive") : t("ui.pinNotConfigured")}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-zinc-400 transition-transform duration-200 ${
                pinOpen ? "rotate-180" : ""
              }`}
            />
          </span>
        </button>
        {pinOpen && (
        <div className="space-y-3 animate-fade-in pt-1 border-t border-white/[0.04]">
        <p className="text-xs text-zinc-400 leading-relaxed">
          {t("ui.pinSecurityDesc")}
        </p>

        {pinModalMode === null ? (
          <div className="flex gap-2.5 pt-1">
            {!pinConfig?.hasPin ? (
              <button
                type="button"
                onClick={() => {
                  setCurPinInput("")
                  setNewPinInput("")
                  setPinModalMode("set")
                }}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 active:scale-[0.98] transition border border-amber-500/20 cursor-pointer touch-manipulation"
              >
                <Lock className="w-4 h-4" />
                <span>{t("ui.pinConfigure")}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setCurPinInput("")
                    setNewPinInput("")
                    setPinModalMode("set")
                  }}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1] active:scale-[0.98] transition border border-white/10 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  <span>{t("ui.pinChange")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCurPinInput("")
                    setPinModalMode("remove")
                  }}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 active:scale-[0.98] transition border border-rose-500/20 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{t("ui.pinRemove")}</span>
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-2 pt-1 border-t border-white/5">
            {pinModalMode === "set" ? (
              <>
                {pinConfig?.hasPin && (
                  <div>
                    <label className="text-[11px] text-muted block mb-1">{t("ui.pinCurrentLabel")}</label>
                    <input
                      type="password"
                      // Tastiera libera: l'adattivo partirebbe numerico e su
                      // mobile bloccherebbe le password.
                      inputMode="text"
                      maxLength={128}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={curPinInput}
                      onChange={(e) => setCurPinInput(e.target.value)}
                      placeholder="••••"
                      // PIN o password: LTR under RTL document.
                      dir="ltr"
                      className="w-full text-center text-sm font-mono tracking-widest min-h-[42px] py-2 px-3 rounded-xl bg-black/40 border border-white/10 text-white placeholder-zinc-600 focus:outline-none focus:border-amber-500/50"
                    />
                  </div>
                )}
                <div>
                  <label className="text-[11px] text-muted block mb-1">{t("ui.pinNewLabel")}</label>
                  <input
                    type="password"
                    // Tastiera libera: l'adattivo partirebbe numerico e su
                    // mobile bloccherebbe le password.
                    inputMode="text"
                    maxLength={128}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={newPinInput}
                    onChange={(e) => setNewPinInput(e.target.value)}
                    placeholder="••••"
                    // PIN o password: LTR under RTL document.
                    dir="ltr"
                    className="w-full text-center text-sm font-mono tracking-widest min-h-[42px] py-2 px-3 rounded-xl bg-black/40 border border-white/10 text-white placeholder-zinc-600 focus:outline-none focus:border-amber-500/50"
                  />
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPinModalMode(null)}
                    disabled={pinBusy}
                    className="flex-1 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-medium bg-white/5 text-zinc-300 hover:text-white border border-white/10 cursor-pointer touch-manipulation transition"
                  >
                    {t("ui.cancel")}
                  </button>
                  <button
                    type="button"
                    disabled={newPinInput.trim().length < 6 || (pinConfig?.hasPin && !curPinInput.trim()) || pinBusy}
                    onClick={async () => {
                      // Mirror di pin-auth.ts (server autorità): cifre → min 6,
                      // password → min 8, max 128 (cap dell'input).
                      const value = newPinInput.trim()
                      const minLength = /^[0-9]+$/.test(value) ? 6 : 8
                      if (value.length < minLength) {
                        toast.error(t("ui.setupPinMinDigits"))
                        return
                      }
                      setPinBusy(true)
                      try {
                        const res = await fetch("/api/auth/pin", {
                          method: "PUT",
                          headers: { "Content-Type": "application/json", ...adminAuthHeaders() },
                          body: JSON.stringify({ currentPin: curPinInput, newPin: value }),
                        })
                        if (res.ok) {
                          if (typeof window !== "undefined") {
                            window.dispatchEvent(new CustomEvent("pictorium:pin-change", { detail: { unlocked: true } }))
                          }
                          toast.success(t("ui.pinSavedSuccess"))
                          setPinModalMode(null)
                          refreshPin()
                        } else {
                          const err = await res.json().catch(() => ({}))
                          const localized =
                            err.code === "pin_locked"
                              ? t("ui.pinLockLocked", { n: Math.max(1, Math.ceil((Number(err.retryAfter) || 60) / 60)) })
                              : err.code === "pin_current_wrong"
                              ? t("ui.pinLockWrong")
                              : err.code === "pin_too_short"
                                ? t("ui.setupPinMinDigits")
                                : null
                          toast.error(localized ?? err.error ?? t("ui.pinSaveError"))
                        }
                      } catch {
                        toast.error(t("ui.pinConnError"))
                      } finally {
                        setPinBusy(false)
                      }
                    }}
                    className="flex-1 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold bg-amber-500 text-black hover:bg-amber-400 disabled:opacity-30 disabled:pointer-events-none cursor-pointer touch-manipulation transition"
                  >
                    {pinBusy ? t("ui.saving") : t("ui.save")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="text-[11px] text-muted block mb-1">{t("ui.pinRemoveConfirmLabel")}</label>
                  <input
                    type="password"
                    // Tastiera libera: l'adattivo partirebbe numerico e su
                    // mobile bloccherebbe le password.
                    inputMode="text"
                    maxLength={128}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={curPinInput}
                    onChange={(e) => setCurPinInput(e.target.value)}
                    placeholder="••••"
                    // PIN o password: LTR under RTL document.
                    dir="ltr"
                    className="w-full text-center text-sm font-mono tracking-widest min-h-[42px] py-2 px-3 rounded-xl bg-black/40 border border-white/10 text-white placeholder-zinc-600 focus:outline-none focus:border-rose-500/50"
                  />
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPinModalMode(null)}
                    disabled={pinBusy}
                    className="flex-1 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-medium bg-white/5 text-zinc-300 hover:text-white border border-white/10 cursor-pointer touch-manipulation transition"
                  >
                    {t("ui.cancel")}
                  </button>
                  <button
                    type="button"
                    disabled={!curPinInput.trim() || pinBusy}
                    onClick={async () => {
                      setPinBusy(true)
                      try {
                        const res = await fetch("/api/auth/pin", {
                          method: "DELETE",
                          headers: { "Content-Type": "application/json", ...adminAuthHeaders() },
                          body: JSON.stringify({ currentPin: curPinInput }),
                        })
                        if (res.ok) {
                          if (typeof window !== "undefined") {
                            window.dispatchEvent(new CustomEvent("pictorium:pin-change", { detail: { unlocked: false } }))
                          }
                          toast.success(t("ui.pinRemovedSuccess"))
                          setPinModalMode(null)
                          refreshPin()
                        } else {
                          const err = await res.json().catch(() => ({}))
                          const localized = err.code === "pin_locked"
                            ? t("ui.pinLockLocked", { n: Math.max(1, Math.ceil((Number(err.retryAfter) || 60) / 60)) })
                            : err.code === "pin_current_wrong" ? t("ui.pinLockWrong") : null
                          toast.error(localized ?? err.error ?? t("ui.pinLockWrong"))
                        }
                      } catch {
                        toast.error(t("ui.pinConnError"))
                      } finally {
                        setPinBusy(false)
                      }
                    }}
                    className="flex-1 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold bg-rose-500 text-white hover:bg-rose-600 disabled:opacity-30 disabled:pointer-events-none cursor-pointer touch-manipulation transition"
                  >
                    {pinBusy ? t("ui.loading") : t("ui.pinConfirmRemove")}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        </div>
        )}
      </div>
      )}
    </div>
  )
}
