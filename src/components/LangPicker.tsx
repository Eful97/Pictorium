"use client"

import { useState, useRef, useEffect, type ReactNode } from "react"
import dynamic from "next/dynamic"
import { UI_LANGUAGES } from "@/lib/utils"
import { CHART_REGIONS, regionName } from "@/lib/regions"
import { useT } from "@/lib/contexts/TranslationContext"
import { ChevronLeft, Lock, ArrowRight, ShieldCheck } from "lucide-react"
import { isMultiUserServer } from "@/lib/guest-guard"
import { currentPathUuid } from "@/lib/user-token"
import { OnboardingChecklistBody, type OnboardingChecklistBodyProps } from "@/components/OnboardingChecklistBody"

// The wizard pulls in the whole poster preview: load it only at its own step,
// or every visit pays for it in the first bundle.
const PresetWizardBody = dynamic(() => import("@/components/PresetWizard").then((m) => m.PresetWizardBody), { ssr: false })

/** Griglia scorrevole con sfumatura in basso finché c'è altro da scorrere:
 *  senza, l'ultima riga tagliata non dice che la lista continua. */
function ScrollFadeGrid({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      el.dataset.more = el.scrollHeight - el.scrollTop - el.clientHeight > 4 ? "true" : "false"
    }
    update()
    el.addEventListener("scroll", update, { passive: true })
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null
    ro?.observe(el)
    return () => {
      el.removeEventListener("scroll", update)
      ro?.disconnect()
    }
  }, [])
  return (
    <div ref={ref} className="scroll-fade-bottom grid grid-cols-2 gap-2 max-h-[52vh] overflow-y-auto pr-0.5 animate-step-enter">
      {children}
    </div>
  )
}

interface SetupWizardProps {
  /** Applica la lingua (codice 2 lettere) senza chiudere il wizard. */
  onPickLang: (code: string) => void
  /** Applica la nazionalità delle liste (codice regione, es. "IT"). */
  onPickRegion: (regionCode: string) => void
  /** Chiude il wizard. */
  onDone: () => void
  /** Opzionale: salta il passaggio del PIN (es. in modalità multi-user). */
  skipPin?: boolean
  /**
   * Opzionale: ultimo passo con la guida "Inizia con Pictorium" (percorsi +
   * checklist). Se presente il wizard NON chiama `onDone` al termine di
   * regione/PIN ma mostra questo passo, e ogni suo pulsante chiude il wizard
   * per conto proprio (il chiamante invoca la chiusura + l'azione). Senza,
   * il wizard finisce come prima e la guida si apre a parte.
   */
  checklist?: OnboardingChecklistBodyProps
  /**
   * Opzionale: dopo regione/PIN propone il configuratore del preset (saltabile,
   * chiede la chiave TMDB se manca). Chiamato se il preset è stato creato: il
   * chiamante chiude il wizard e apre la rifinitura. Senza, il passo non esiste.
   */
  onPresetCreated?: () => void
}

/**
 * Configurazione guidata iniziale:
 * 1. lingua dell'interfaccia (UI_LANGUAGES, include lingue senza regione chart come `vi`),
 * 2. ambito delle liste/classifiche (globale o paese supportato),
 * 3. protezione con PIN (solo in single-user: in multi-user ogni utente ha la sua password),
 * 4. (opzionale) guida di primo avvio con percorsi e checklist.
 */
export function LangPicker({ onPickLang, onPickRegion, onDone, skipPin, checklist, onPresetCreated }: SetupWizardProps) {
  const { t, lang } = useT()
  const [step, setStep] = useState<"lang" | "region" | "pin" | "preset" | "start">("lang")
  const [pin, setPin] = useState("")
  const [pinError, setPinError] = useState<string | null>(null)
  const [pinLoading, setPinLoading] = useState(false)
  const pinInputRef = useRef<HTMLInputElement>(null)
  const [multiUser, setMultiUser] = useState(false)

  useEffect(() => {
    if (skipPin !== undefined) return
    if (typeof window !== "undefined" && currentPathUuid()) {
      setMultiUser(true)
      return
    }
    let active = true
    isMultiUserServer()
      .then((v) => { if (active) setMultiUser(v) })
      .catch(() => {})
    return () => { active = false }
  }, [skipPin])

  // ADMIN_TOKEN configurato e nessun PIN: il primo set richiede l'header
  // x-admin-token, che il wizard non invia (401). Il token già protegge il
  // pannello: salta lo step; il PIN si imposta poi da Impostazioni → Sicurezza.
  const [adminTokenNoPin, setAdminTokenNoPin] = useState(false)
  useEffect(() => {
    let active = true
    fetch("/api/auth/pin")
      .then((r) => r.json())
      .then((d) => { if (active && d?.hasAdminToken && !d?.hasPin) setAdminTokenNoPin(true) })
      .catch(() => {})
    return () => { active = false }
  }, [])

  const shouldSkipPin = (skipPin ?? multiUser) || adminTokenNoPin

  useEffect(() => {
    if (step === "pin") {
      pinInputRef.current?.focus()
    }
  }, [step])

  // Fine di regione/PIN: il passo guida se previsto, altrimenti chiude.
  const finishSetup = () => {
    if (onPresetCreated) setStep("preset")
    else if (checklist) setStep("start")
    else onDone()
  }

  const pickLang = (code: string) => {
    onPickLang(code)
    setStep("region")
  }

  const pickRegion = (regionCode: string) => {
    onPickRegion(regionCode)
    if (shouldSkipPin) {
      finishSetup()
    } else {
      setStep("pin")
    }
  }

  const handleSavePin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    // Regola (mirror di pin-auth.ts, il server resta l'autorità): solo cifre →
    // minimo 6; qualsiasi altro carattere (password) → minimo 8; max 128.
    const value = pin.trim()
    const minLength = /^[0-9]+$/.test(value) ? 6 : 8
    if (value.length < minLength) {
      setPinError(t("ui.setupPinMinDigits"))
      return
    }
    setPinLoading(true)
    setPinError(null)

    try {
      const res = await fetch("/api/auth/pin", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPin: value }),
      })

      if (res.ok) {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("pictorium:pin-change", { detail: { unlocked: true } }))
        }
        finishSetup()
      } else {
        const err = await res.json().catch(() => ({}))
        const localized = err.code === "pin_too_short" ? t("ui.setupPinMinDigits") : null
        setPinError(localized ?? err.error ?? t("ui.pinSaveError"))
      }
    } catch {
      setPinError(t("ui.pinConnError"))
    } finally {
      setPinLoading(false)
    }
  }

  const handleSkipPin = () => {
    finishSetup()
  }

  const getTitle = () => {
    if (step === "start") return t("ui.onboardingActionTitle")
    if (step === "preset") return t("ui.presetWizardTitle")
    if (step === "pin") return t("ui.setupPinTitle")
    if (step === "region") return t("ui.setupRegionTitle")
    return t("ui.welcome")
  }

  const getSubtitle = () => {
    if (step === "start") return t("ui.onboardingActionDesc")
    if (step === "preset") return t("ui.presetWizardIntro")
    if (step === "pin") return t("ui.setupPinSubtitle")
    if (step === "region") return t("ui.setupRegionSubtitle")
    return t("ui.welcomeSubtitle")
  }

  // The preset step needs the height: smaller logo there.
  const logoWidth = step === "preset" ? "w-40 sm:w-52" : "w-[min(92vw,430px)]"

  return (
    // The overlay scrolls: on short screens a centred, fixed box would cut both ends.
    <div role="dialog" aria-modal="true" aria-labelledby="setup-wizard-title" className="fixed inset-0 z-[100] bg-background/95 backdrop-blur-md overflow-y-auto overscroll-contain animate-fade-in">
      <div className="min-h-full flex items-center justify-center px-4 py-6">
      <div className={`w-full ${step === "preset" ? "max-w-2xl" : "max-w-lg"}`}>
        <div className={`text-center ${step === "preset" ? "mb-4" : "mb-8"}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
          <img src="/pictorium.svg" alt="Pictorium" loading="eager" decoding="async" className={`header-logo-dark h-auto ${logoWidth} mx-auto mb-4 hover:brightness-110 transition duration-150`} />
          {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
          <img src="/pictorium-light.svg" alt="Pictorium" loading="eager" decoding="async" className={`header-logo-light h-auto ${logoWidth} mx-auto mb-4 hover:brightness-110 transition duration-150`} />
          <h2 id="setup-wizard-title" className="text-2xl font-bold text-zinc-100">{getTitle()}</h2>
          <p className="text-sm text-muted mt-1.5">{getSubtitle()}</p>

          {/* Step dots */}
          <div className="flex items-center justify-center gap-1.5 mt-4" aria-hidden="true">
            <span className={`h-1.5 rounded-full transition-[width,background-color] duration-300 ${step === "lang" ? "w-6 bg-accent-orange" : "w-1.5 bg-zinc-600"}`} />
            <span className={`h-1.5 rounded-full transition-[width,background-color] duration-300 ${step === "region" ? "w-6 bg-accent-orange" : "w-1.5 bg-zinc-600"}`} />
            {!shouldSkipPin && (
              <span className={`h-1.5 rounded-full transition-[width,background-color] duration-300 ${step === "pin" ? "w-6 bg-accent-orange" : "w-1.5 bg-zinc-600"}`} />
            )}
            {onPresetCreated && (
              <span className={`h-1.5 rounded-full transition-[width,background-color] duration-300 ${step === "preset" ? "w-6 bg-accent-orange" : "w-1.5 bg-zinc-600"}`} />
            )}
            {checklist && (
              <span className={`h-1.5 rounded-full transition-[width,background-color] duration-300 ${step === "start" ? "w-6 bg-accent-orange" : "w-1.5 bg-zinc-600"}`} />
            )}
          </div>
        </div>

        {step === "lang" && (
          <ScrollFadeGrid key="lang">
            {UI_LANGUAGES.map((l) => (
              <button type="button" key={l.code} onClick={() => pickLang(l.code)} className="surface-card flex items-center gap-2 px-4 py-3.5 rounded-2xl hover:-translate-y-0.5 active:scale-[0.97] transition duration-200 text-left group cursor-pointer">
                <span className="text-2xl shrink-0">{l.flag}</span>
                <div>
                  <p className="text-sm font-medium text-zinc-200 group-hover:text-accent transition-colors">{l.name}</p>
                  <p className="text-xs text-muted uppercase tracking-wider">{l.sub}</p>
                </div>
              </button>
            ))}
          </ScrollFadeGrid>
        )}

        {step === "region" && (
          <ScrollFadeGrid key="region">
            {CHART_REGIONS.map((r) => (
              <button type="button" key={r.code} onClick={() => pickRegion(r.code)} className="surface-card flex items-center gap-2 px-4 py-3.5 rounded-2xl hover:-translate-y-0.5 active:scale-[0.97] transition duration-200 text-left group cursor-pointer">
                <span className="text-2xl shrink-0">{r.flag}</span>
                <div>
                  <p className="text-sm font-medium text-zinc-200 group-hover:text-accent transition-colors">{regionName(r, lang, t("ui.regionGlobal"))}</p>
                  <p className="text-xs text-muted uppercase tracking-wider">{r.code}</p>
                </div>
              </button>
            ))}
          </ScrollFadeGrid>
        )}

        {step === "pin" && (
          <div key="pin" className="surface-card p-6 sm:p-8 rounded-3xl animate-step-enter max-w-sm mx-auto flex flex-col items-center">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 mb-4">
              <Lock className="w-6 h-6" />
            </div>

            <form onSubmit={handleSavePin} className="w-full space-y-4">
              <div>
                <input
                  ref={pinInputRef}
                  type="password"
                  // Tastiera libera: un inputMode adattivo partirebbe numerico
                  // e su mobile renderebbe impossibile digitare una password.
                  inputMode="text"
                  maxLength={128}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value)
                    setPinError(null)
                  }}
                  placeholder="••••"
                  // Credenziale LTR sotto documento RTL.
                  dir="ltr"
                  className="w-full text-center text-2xl font-mono tracking-[0.3em] py-3 px-4 rounded-2xl bg-black/40 border border-white/10 text-white placeholder-zinc-600 focus:outline-none focus:border-amber-500/50 transition-colors"
                />
                {pinError && (
                  <p className="text-xs text-rose-400 text-center mt-2 font-medium">{pinError}</p>
                )}
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 justify-center">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>{t("ui.setupPinStremioNotice")}</span>
              </div>

              <button
                type="submit"
                disabled={pin.trim().length < 6 || pinLoading}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-black font-semibold text-xs tracking-wide uppercase hover:opacity-90 active:scale-98 disabled:opacity-30 disabled:pointer-events-none transition shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{pinLoading ? t("ui.setupPinSaving") : t("ui.setupPinSave")}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleSkipPin}
                className="w-full py-2 text-center text-xs text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
              >
                {t("ui.setupPinSkip")}
              </button>
            </form>
          </div>
        )}

        {step === "preset" && onPresetCreated && (
          <div key="preset" className="surface-card p-4 sm:p-6 rounded-3xl animate-step-enter">
            <PresetWizardBody
              mode="setup"
              onFinished={(created) => {
                if (created) onPresetCreated()
                else if (checklist) setStep("start")
                else onDone()
              }}
            />
          </div>
        )}

        {step === "start" && checklist && (
          <div key="start" className="surface-card grid gap-3 p-5 sm:p-6 rounded-3xl animate-step-enter max-w-md mx-auto">
            <OnboardingChecklistBody {...checklist} hideDescription />
          </div>
        )}

        {step !== "lang" && step !== "start" && step !== "preset" && (
          <button
            type="button"
            onClick={() => setStep(step === "pin" ? "region" : "lang")}
            className="mx-auto mt-5 flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-zinc-400 hover:text-white hover:bg-white/5 transition active:scale-95 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            {t("ui.back")}
          </button>
        )}
      </div>
      </div>
    </div>
  )
}
