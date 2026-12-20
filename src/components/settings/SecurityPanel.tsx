"use client"

import { useState, useEffect } from "react"
import { toast } from "sonner"
import { useT } from "@/lib/contexts/TranslationContext"
import { adminAuthHeaders } from "@/lib/admin-token"
import { AdminUnlockCard } from "@/components/AdminUnlockCard"
import { ChevronDown, KeyRound, Lock, Trash2 } from "lucide-react"

/** Scheda Sicurezza (token admin di sessione + PIN). Estratta da DataPanel: stato e fetch propri. */
export function SecurityPanel({ active, multiUserOn }: { active: boolean; multiUserOn: boolean | null }) {
  const { t } = useT()
  const [pinOpen, setPinOpen] = useState(false)
  const [pinBusy, setPinBusy] = useState(false)
  const [pinConfig, setPinConfig] = useState<{ hasPin: boolean } | null>(null)
  const [pinModalMode, setPinModalMode] = useState<"set" | "remove" | null>(null)
  const [curPinInput, setCurPinInput] = useState("")
  const [newPinInput, setNewPinInput] = useState("")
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
  useEffect(() => {
    refreshPin()
  }, [])

  return (
    <div
      role="tabpanel"
      aria-label={t("ui.settingsTabSecurity")}
      className={`space-y-4 text-xs ${active ? "block animate-tab-fade-in" : "hidden"}`}
    >
      {/* Token admin — solo quando il server ha PICTORIUM_ADMIN_TOKEN: senza
          sblocco, warmup/clear/save rispondono 401. Solo sessione (muore col
          tab, mai su disco). Su istanze pubbliche non serve: la card sparisce. */}
      {adminTokenConfigured !== false && (
        <AdminUnlockCard t={t} />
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
