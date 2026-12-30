"use client"

import { useState, useEffect, useCallback, useRef, type CSSProperties } from "react"
import dynamic from "next/dynamic"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { useEditorRegionActions } from "@/lib/contexts/PosterEditorContext"
import { LangPicker } from "@/components/LangPicker"
import { HomeStatusStrip } from "@/components/HomeStatusStrip"
import { currentPathUuid, isUserUnlocked, requestUserUnlock, USER_UNLOCK_EVENT } from "@/lib/user-token"
import { requestSettingsPage } from "@/lib/settings-request"
import { ONBOARDING_INSTALL_OPENED_EVENT } from "@/lib/onboarding-progress"
import { useOnboardingReplayIntent } from "@/lib/use-onboarding-replay"
import { isMultiUserServer } from "@/lib/guest-guard"
import { Sparkles, Settings, Plug, QrCode, Images, Library, KeyRound, Clapperboard, Users, ListOrdered } from "lucide-react"
import { DesktopCommunityLinks, MobileCommunityLinks } from "@/components/HeaderCommunityLinks"
import { ThemeToggle } from "@/components/ThemeToggle"
import { useNavPill } from "@/components/NavPill"
import { initModalOrigin } from "@/lib/modal-origin"
import { preferredScrollBehavior } from "@/lib/motion"
import type { Mapping } from "@/lib/types"

/** Titles with any per-title thumbnail customization (zone badge/count). */
function hasThumbnailCustomization(mapping: Mapping): boolean {
  const stills = mapping.episodeThumbnailStills
  return (!!stills && Object.keys(stills).length > 0) || typeof mapping.thumbnailRotation === "boolean"
}

// Code-splitting: viste/modali pesanti caricate on-demand per ridurre il JS iniziale.
const SettingsPanel = dynamic(() => import("@/components/SettingsPanel").then((m) => m.SettingsPanel), { ssr: false })
const SearchView = dynamic(() => import("@/components/SearchView").then((m) => m.SearchView), { ssr: false })
const MyPostersView = dynamic(() => import("@/components/MyPostersView").then((m) => m.MyPostersView), { ssr: false })
const ThumbnailsView = dynamic(() => import("@/components/ThumbnailsView").then((m) => m.ThumbnailsView), { ssr: false })
const OrderingsView = dynamic(() => import("@/components/OrderingsView").then((m) => m.OrderingsView), { ssr: false })
const CataloghiView = dynamic(() => import("@/components/CataloghiView").then((m) => m.CataloghiView), { ssr: false })
const CommunityView = dynamic(() => import("@/components/CommunityView").then((m) => m.CommunityView), { ssr: false })
const EditView = dynamic(() => import("@/components/EditView"), { ssr: false, loading: () => <div className="min-h-svh pt-24 flex items-start justify-center text-xs text-zinc-500 animate-pulse">…</div> })
const ProxyModal = dynamic(() => import("@/components/ProxyModal").then((m) => m.ProxyModal), { ssr: false })
const InstallModal = dynamic(() => import("@/components/InstallModal").then((m) => m.InstallModal), { ssr: false })
const PresetWizardModal = dynamic(() => import("@/components/PresetWizard").then((m) => m.PresetWizardModal), { ssr: false })
const OnboardingTour = dynamic(() => import("@/components/OnboardingTour").then((m) => m.OnboardingTour), { ssr: false })
const PinLockModal = dynamic(() => import("@/components/PinLockModal").then((m) => m.PinLockModal), { ssr: false })
const UserUnlockModal = dynamic(() => import("@/components/UserUnlockModal").then((m) => m.UserUnlockModal), { ssr: false })
const TraktCallbackNotice = dynamic(() => import("@/components/TraktCallbackNotice").then((m) => m.TraktCallbackNotice), { ssr: false })

export function AppShell() {
  const setSettingsOpen = usePSelector((v) => v.setSettingsOpen)
  const accentColor = usePSelector((v) => v.accentColor)
  const settingsOpen = usePSelector((v) => v.settingsOpen)
  const serviceErrors = usePSelector((v) => v.serviceErrors)

  const showLangPicker = usePSelector((v) => v.showLangPicker)
  const urlPattern = usePSelector((v) => v.urlPattern)
  const urlPatternImdb = usePSelector((v) => v.urlPatternImdb)
  const urlPatternAuto = usePSelector((v) => v.urlPatternAuto)
  const urlPatternNuvio = usePSelector((v) => v.urlPatternNuvio)
  const urlPatternNuvioImdb = usePSelector((v) => v.urlPatternNuvioImdb)
  const urlPatternNuvioAuto = usePSelector((v) => v.urlPatternNuvioAuto)
  const currentUserId = usePSelector((v) => v.currentUserId)
  const view = usePSelector((v) => v.view)
  const router = usePSelector((v) => v.router)
  const mappings = usePSelector((v) => v.mappings)
  const allMappings = usePSelector((v) => v.allMappings)
  const thumbnailCount = allMappings.filter((m) => m.mediaType === "tv" && hasThumbnailCustomization(m)).length
  const orderingCount = allMappings.filter((m) => (m.mediaType === "tv" && !!m.episodeGroupId) || !!m.customPlot).length
  const selected = usePSelector((v) => v.selected)
  const exportData = usePSelector((v) => v.exportData)
  const importData = usePSelector((v) => v.importData)
  const goHome = usePSelector((v) => v.goHome)
  const { t, pickLang } = useT()
  // H3: region actions only — the shell no longer subscribes to the
  // monolithic editor context, so slider/editor ticks don't re-render it.
  const regionActions = useEditorRegionActions()
  const setShowLangPicker = usePSelector((v) => v.setShowLangPicker)
  const [proxyOpen, setProxyOpen] = useState(false)
  // Pillola mobile/desktop: segue solo le viste (le voci che aprono modali no).
  const activeNavKey = view === "cataloghi" || view === "myposters" || view === "thumbnails" || view === "orderings" || view === "community" ? view : null
  const desktopPill = useNavPill(activeNavKey, "border-b-2 border-accent-orange")
  const mobilePill = useNavPill(activeNavKey, "rounded-2xl nav-pill-glass")
  useEffect(() => initModalOrigin(), [])
  // Tastiera aperta: la barra fluttuante si nasconde (su iOS resterebbe dietro).
  const [kbdOpen, setKbdOpen] = useState(false)
  useEffect(() => {
    const isField = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)
    const onIn = (e: FocusEvent) => { if (isField(e.target)) setKbdOpen(true) }
    const onOut = () => setKbdOpen(false)
    document.addEventListener("focusin", onIn)
    document.addEventListener("focusout", onOut)
    return () => { document.removeEventListener("focusin", onIn); document.removeEventListener("focusout", onOut) }
  }, [])

  /** Every settings close path runs through the panel session guard: the
   *  shell never unmounts the panel directly (no silent draft loss). */
  const requestSettingsClose = () => {
    window.dispatchEvent(new CustomEvent("pictorium:settings-close-request"))
  }

  const [hasPinConfigured, setHasPinConfigured] = useState<boolean | null>(null)
  const [isUnlocked, setIsUnlocked] = useState(false)
  // Su /u/<uuid> il cancello è la password dello spazio (UserUnlockModal):
  // il lucchetto PIN d'istanza non deve murare anche gli spazi (niente doppio
  // cancello in multi-user). Letto al mount: AppShell è per-pagina.
  const [isUserPath] = useState(() => currentPathUuid() !== null)

  useEffect(() => {
    const id = currentPathUuid()
    if (id && typeof window !== "undefined") {
      try { window.sessionStorage?.setItem("pictorium_active_space", id) } catch {}
    }
  }, [])

  const checkPinStatus = useCallback(() => {
    fetch("/api/auth/pin")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.hasPin === "boolean") {
          setHasPinConfigured(data.hasPin)
        }
      })
      .catch(() => null)
  }, [])

  useEffect(() => {
    checkPinStatus()
    const handlePinChange = (e: Event) => {
      const custom = e as CustomEvent<{ unlocked?: boolean }>
      if (custom.detail?.unlocked) {
        setIsUnlocked(true)
      }
      checkPinStatus()
    }
    window.addEventListener("pictorium:pin-change", handlePinChange)
    return () => window.removeEventListener("pictorium:pin-change", handlePinChange)
  }, [checkPinStatus])

  const handlePinUnlock = () => {
    setIsUnlocked(true)
    // Hooks that loaded while locked fetch again (custom lists, admin state).
    window.dispatchEvent(new CustomEvent("pictorium:pin-change", { detail: { unlocked: true } }))
  }

  // Walled PIN lock: same condition as the mount below. While it is
  // visible the app shell is inert (see div.app-shell) and onboarding stays
  // parked — a single active dialog, no split focus.
  const pinLocked = Boolean(hasPinConfigured && !isUnlocked && !showLangPicker && !isUserPath)


  const [installOpen, setInstallOpen] = useState(false)
  // Mounted at the first opening, then kept so its tab choice survives a close.
  const [installMounted, setInstallMounted] = useState(false)
  if (installOpen && !installMounted) setInstallMounted(true)
  const [presetWizardOpen, setPresetWizardOpen] = useState(false)
  useEffect(() => {
    const open = () => setPresetWizardOpen(true)
    window.addEventListener("pictorium:preset-wizard-open", open)
    return () => window.removeEventListener("pictorium:preset-wizard-open", open)
  }, [])
  // Preset created by the guided builder: review it on the preset page (staged, confirmed with Save).
  const openCreatedPreset = useCallback(() => {
    requestSettingsPage("preset")
    setSettingsOpen(true)
  }, [setSettingsOpen])

  // Explicit onboarding replay ("Repeat guided setup"): transient intent,
  // scoped to the requesting namespace and consumed once when the setup
  // wizard finishes. In-memory only — a reload never auto-replays. Keys,
  // posters and settings are untouched; the wizard (LangPicker) always runs
  // first and the tour opens after it closes (never stacked). State machine
  // lives in the hook (same wiring the integration tests exercise); the tour
  // retires the active intent on manual dismiss via onReplayClosed so a
  // dismissed session never replays on a later remount.
  const { activeReplay, promotePendingReplay, clearActiveReplay } =
    useOnboardingReplayIntent(currentUserId)

  // The wizard owns the focus while open (the tour stays parked via the
  // !showLangPicker gate below). Only a replay requested from the current
  // namespace activates; anything else is dropped, never replayed later.
  // The wizard's last step is the same checklist the tour shows. When it was
// reached (`shownChecklist`), the tour for this namespace opens stepped aside
// (reopen pill) instead of stacking a second modal right after the wizard.
const [wizardChecklistFor, setWizardChecklistFor] = useState<{ userId: string | null } | null>(null)
const handleWizardDone = useCallback((shownChecklist = false) => {
setShowLangPicker(false)
promotePendingReplay()
if (shownChecklist) setWizardChecklistFor({ userId: currentUserId })
}, [promotePendingReplay, setShowLangPicker, currentUserId])
const tourStartStepped = wizardChecklistFor !== null && wizardChecklistFor.userId === currentUserId

// First-use onboarding: the tour checklist advances when the install modal
  // actually opens (real action, not the click) — including toolbar opens.
  useEffect(() => {
    if (installOpen) window.dispatchEvent(new CustomEvent(ONBOARDING_INSTALL_OPENED_EVENT))
  }, [installOpen])

  // Lock toolbar pre-auth (multi-user): senza uuid o senza unlock di sessione
  // i bottoni top-right + bottom-nav restano disabilitati — l'auth passa solo
  // dal gate centrale (UserSpacesList) o dal modal di sblocco. Single-user
  // invariato (multiUserOn false → mai locked).
  const [multiUserOn, setMultiUserOn] = useState<boolean | null>(null)
  const [lockUuid, setLockUuid] = useState<string | null>(null)
  const [, setUnlockTick] = useState(0)
  useEffect(() => {
    const syncLock = () => {
      setLockUuid(currentPathUuid())
      setUnlockTick((n) => n + 1)
    }
    syncLock()
    let live = true
    isMultiUserServer().then(
      (v) => { if (live) setMultiUserOn(v) },
      () => { if (live) setMultiUserOn(false) },
    )
    window.addEventListener(USER_UNLOCK_EVENT, syncLock)
    window.addEventListener("popstate", syncLock)
    return () => {
      live = false
      window.removeEventListener(USER_UNLOCK_EVENT, syncLock)
      window.removeEventListener("popstate", syncLock)
    }
  }, [])
  const lockedOut = !lockUuid || !isUserUnlocked(lockUuid)
  const toolbarLocked = multiUserOn === true && lockedOut
  // Guscio invisibile (già nell'HTML del server) finché non si sa se serve
  // entrare nello spazio: senza, la home lampeggia prima del gate.
  const shellGated = multiUserOn !== false && lockedOut

  // Il tutorial non si apre prima di avere uno spazio (piano space-home,
  // tappa 4): con multi-user attivo e nessun unlock di sessione resta
  // parcheggiato — il replay non si perde, parte dopo lo sblocco.
  // Single-user invariato (multiUserOn false → mai parcheggiato).
  const tourParked = toolbarLocked

  const handleInstallCatalog = () => {
    if (toolbarLocked) return
    setInstallOpen(true)
  }

  // Scorciatoia UUID (icona chiave): su /u/<uuid> bloccato riapre il modal di
  // sblocco, altrimenti apre le impostazioni sul tab Spazio e ci scorre.
  // Niente navigazione: resta dove sei. L'icona si mostra solo quando ha
  // senso (multi-user ON o path /u/): il single-user resta pixel-identico.
  const [uuidShortcutVisible, setUuidShortcutVisible] = useState(false)
  useEffect(() => {
    if (currentPathUuid()) {
      setUuidShortcutVisible(true)
      return
    }
    isMultiUserServer().then(
      (v) => setUuidShortcutVisible(v),
      () => setUuidShortcutVisible(false),
    )
  }, [])
  // Timer del retry dello scroll: va annullato all'unmount (altrimenti scade
  // dopo il teardown e, nei test, solleva "window is not defined").
  const uuidScrollTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(uuidScrollTimer.current), [])
  const handleUuidShortcut = useCallback(() => {
    if (toolbarLocked) return
    const id = currentPathUuid()
    if (id && !isUserUnlocked(id)) {
      requestUserUnlock(id)
      return
    }
    // Tab richiesta impostata PRIMA di aprire (consumata al mount in modo deterministico).
    requestSettingsPage("space")
    setSettingsOpen(true)
    let tries = 0
    clearTimeout(uuidScrollTimer.current)
    const tick = () => {
      window.dispatchEvent(new CustomEvent("pictorium:settings-space-tab"))
      const el = document.getElementById("pictorium-uuid-section")
      if (el) {
        // Guardia: jsdom (test) e vecchi webview non implementano
        // scrollIntoView — senza, il timer scade dopo il teardown e l'eccezione
        // uncaught fa fallire l'intera run vitest (exit 1 a test tutti verdi).
        if (typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: preferredScrollBehavior(), block: "start" })
        return
      }
      if (++tries < 10) uuidScrollTimer.current = setTimeout(tick, 150)
    }
    uuidScrollTimer.current = setTimeout(tick, 50)
  }, [setSettingsOpen, toolbarLocked])

  return (
    <>
    <div
      className={`app-shell text-foreground relative overflow-x-hidden${shellGated ? " is-gated" : ""}`}
      style={{ "--bg-accent": accentColor ?? undefined } as CSSProperties}
      // While the PIN lock is visible the underlying app is inert and
      // hidden from assistive technology: the lock is the only active dialog
      // (same pattern as the settings panel under the exit confirm).
      inert={pinLocked || undefined}
      aria-hidden={pinLocked || undefined}
    >
      {/* Static ambient background: one fixed photo behind all content
          (dark photo in dark theme, light photo in light theme). */}
      <div className={view === "edit" ? "app-shell-bg" : "app-shell-bg is-inner"} aria-hidden="true" />
      {serviceErrors.tmdb && (
        <div className="mx-auto max-w-lg mt-2 mb-0 px-4 py-2 bg-red-900/40 border border-red-800/50 rounded-xl text-xs text-red-300 text-center">
          {t("ui.statusTmdbUnavailable")}
        </div>
      )}
      {showLangPicker && (
        <LangPicker
          onPickLang={pickLang}
          onPickRegion={(regionCode) => { regionActions.applyRegion(regionCode) }}
          onDone={() => handleWizardDone(true)}
          onPresetCreated={() => { openCreatedPreset(); handleWizardDone(true) }}
          skipPin={isUserPath || uuidShortcutVisible}
        />
      )}

      {/* Desktop Top-Left Community Island (GitHub & Ko-fi Goal) */}
      {!(view === "edit" && selected) && <DesktopCommunityLinks inner={view !== "edit"} />}

      {/* Desktop page navigation — centered island (labels from lg) */}
      <nav aria-label={t("ui.mainNav")} className="hidden md:flex w-max absolute top-4 left-1/2 -translate-x-1/2 z-20" data-testid="desktop-page-nav">
        <div ref={desktopPill.ref} className="relative flex items-center gap-0.5 xl:gap-2">
              {desktopPill.pill}
              {/* Cataloghi Button */}
              <button
                type="button"
                data-nav-key="cataloghi"
                onClick={() => { if (toolbarLocked) return; if (view === "cataloghi") { router.push("edit") } else { router.push("cataloghi") } }}
                disabled={toolbarLocked}
                aria-disabled={toolbarLocked || undefined}
                aria-label={t("ui.catalogs")}
                title={t("ui.catalogs")}
                className={`relative z-10 flex items-center gap-1.5 px-2.5 h-8 text-xs font-medium transition duration-150 active:scale-[0.95] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  view === "cataloghi"
                    ? "text-foreground font-semibold"
                    : "text-zinc-300 hover:text-foreground"
                }`}
              >
                <Library className="w-3.5 h-3.5 text-foreground" aria-hidden="true" />
                <span className="hidden xl:inline">{t("ui.catalogs") || "Cataloghi"}</span>
              </button>

              {/* I Miei Poster Badge */}
              <button
                type="button"
                aria-label={`${t("ui.myPostersBtn") || "I Miei Poster"} ${mappings.length}`}
                title={t("ui.myPostersBtn")}
                data-nav-key="myposters"
                onClick={() => { if (toolbarLocked) return; if (view === "myposters") { router.push("edit") } else { router.push("myposters") } }}
                disabled={toolbarLocked}
                aria-disabled={toolbarLocked || undefined}
                className={`relative z-10 flex items-center gap-1.5 px-2.5 h-8 text-xs font-medium transition duration-150 active:scale-[0.95] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  view === "myposters"
                    ? "text-foreground font-semibold"
                    : "text-zinc-300 hover:text-foreground"
                }`}
              >
                <Images className="w-3.5 h-3.5 text-foreground" aria-hidden="true" />
                <span className="hidden xl:inline">{t("ui.myPostersBtn") || "I Miei Poster"}</span>
                {" "}
                <span className="text-[9px] font-mono px-1 py-0.5 rounded-md bg-white/[0.08] text-zinc-300 border border-white/10">{mappings.length}</span>
              </button>

              {/* Miniature episodi (top-level zone) */}
              <button
                type="button"
                aria-label={`${t("ui.thumbnailsNav")} ${thumbnailCount}`}
                title={t("ui.thumbnailsNav")}
                data-nav-key="thumbnails"
                onClick={() => { if (toolbarLocked) return; if (view === "thumbnails") { router.push("edit") } else { router.push("thumbnails") } }}
                disabled={toolbarLocked}
                aria-disabled={toolbarLocked || undefined}
                className={`relative z-10 flex items-center gap-1.5 px-2.5 h-8 text-xs font-medium transition duration-150 active:scale-[0.95] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  view === "thumbnails"
                    ? "text-foreground font-semibold"
                    : "text-zinc-300 hover:text-foreground"
                }`}
                data-testid="thumbnails-nav-desktop"
              >
                <Clapperboard className="w-3.5 h-3.5 text-foreground" aria-hidden="true" />
                <span className="hidden xl:inline">{t("ui.thumbnailsNav")}</span>
                {" "}
                <span className="text-[9px] font-mono px-1 py-0.5 rounded-md bg-white/[0.08] text-zinc-300 border border-white/10">
                  {thumbnailCount}
                </span>
              </button>

              {/* Ordinamenti stagioni (top-level zone) */}
              <button
                type="button"
                aria-label={`${t("ui.orderingsNavFull")} ${orderingCount}`}
                title={t("ui.orderingsNavFull")}
                data-nav-key="orderings"
                onClick={() => { if (toolbarLocked) return; if (view === "orderings") { router.push("edit") } else { router.push("orderings") } }}
                disabled={toolbarLocked}
                aria-disabled={toolbarLocked || undefined}
                className={`relative z-10 flex items-center gap-1.5 px-2.5 h-8 text-xs font-medium transition duration-150 active:scale-[0.95] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  view === "orderings"
                    ? "text-foreground font-semibold"
                    : "text-zinc-300 hover:text-foreground"
                }`}
                data-testid="orderings-nav-desktop"
              >
                <ListOrdered className="w-3.5 h-3.5 text-foreground" aria-hidden="true" />
                <span className="hidden xl:inline">{t("ui.orderingsNavFull")}</span>
                {" "}
                <span className="text-[9px] font-mono px-1 py-0.5 rounded-md bg-white/[0.08] text-zinc-300 border border-white/10">
                  {orderingCount}
                </span>
              </button>

              {/* Community presets (multi-user instances only) */}
              {multiUserOn && (
                <button
                  type="button"
                  aria-label={t("ui.communityNav")}
                  title={t("ui.communityNav")}
                  data-nav-key="community"
                onClick={() => { if (toolbarLocked) return; if (view === "community") { router.push("edit") } else { router.push("community") } }}
                  disabled={toolbarLocked}
                  aria-disabled={toolbarLocked || undefined}
                  className={`relative z-10 flex items-center gap-1.5 px-2.5 h-8 text-xs font-medium transition duration-150 active:scale-[0.95] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    view === "community"
                      ? "text-foreground font-semibold"
                      : "text-zinc-300 hover:text-foreground"
                  }`}
                  data-testid="community-nav-desktop"
                >
                  <Users className="w-3.5 h-3.5 text-foreground" aria-hidden="true" />
                  <span className="hidden xl:inline">{t("ui.communityNav")}</span>
                </button>
              )}
        </div>
      </nav>

      {/* Desktop Toolbar — Floating Island */}
      <div className="hidden md:flex absolute top-4 right-4 z-20">
        <div className="flex items-center gap-0.5 p-1 rounded-2xl relative z-50">
          {/* Guided preset builder: icon-only, right of Install Hub */}
          <button
            type="button"
            data-modal-origin
            data-testid="preset-wizard-open"
            onClick={() => { if (!toolbarLocked) setPresetWizardOpen(true) }}
            disabled={toolbarLocked}
            aria-disabled={toolbarLocked || undefined}
            aria-label={t("ui.presetWizardOpen")}
            title={t("ui.presetWizardOpen")}
            className="flex items-center justify-center w-8 h-8 rounded-xl text-zinc-300 hover:bg-white/10 active:scale-[0.97] transition duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Sparkles className="w-3.5 h-3.5 text-accent-orange" />
          </button>

          <div className="h-4 w-px bg-white/10 mx-0.5" />

          {/* Proxy Modal */}
          <button
            type="button"
            data-modal-origin
            aria-label={t("ui.addonProxy")}
            title={t("ui.addonProxy")}
            onClick={() => { if (toolbarLocked) return; setProxyOpen(true) }}
            disabled={toolbarLocked}
            aria-disabled={toolbarLocked || undefined}
            className={`h-8 w-8 flex items-center justify-center rounded-xl hover:text-accent-orange hover:bg-white/[0.08] active:scale-90 transition duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${proxyOpen ? "text-accent-orange bg-accent-orange/15 ring-1 ring-accent-orange/30" : "text-zinc-400"}`}
          >
            <Plug className="w-4 h-4" />
          </button>

          {/* Spazio UUID (crea/entri/sblocca) */}
          {uuidShortcutVisible && (
            <button
              type="button"
              data-modal-origin
              aria-label={t("ui.userSpaceTitle")}
              title={t("ui.userSpaceTitle")}
              onClick={handleUuidShortcut}
              disabled={toolbarLocked}
              aria-disabled={toolbarLocked || undefined}
              className="h-8 w-8 flex items-center justify-center rounded-xl text-zinc-400 hover:text-accent-orange hover:bg-white/[0.08] active:scale-90 transition duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <KeyRound className="w-4 h-4" />
            </button>
          )}

          {/* Theme Selector */}
          <ThemeToggle />

          {/* Settings Button */}
          <button
            type="button"
            data-modal-origin
            aria-label={t("ui.settingsTitle") || t("ui.settingsGlobal")}
            title={t("ui.settingsGlobal")}
            onClick={(e) => { e.stopPropagation(); if (toolbarLocked) return; if (settingsOpen) requestSettingsClose(); else setSettingsOpen(true) }}
            disabled={toolbarLocked}
            aria-disabled={toolbarLocked || undefined}
            className={`h-8 w-8 flex items-center justify-center rounded-xl hover:text-foreground hover:bg-white/[0.08] active:scale-90 transition duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              settingsOpen ? "bg-white/10 text-foreground" : "text-zinc-400"
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>

          {/* Installa Pictorium Hub Pill Button */}
          <button
            type="button"
            data-modal-origin
            onClick={handleInstallCatalog}
            disabled={toolbarLocked}
            aria-disabled={toolbarLocked || undefined}
            aria-label={t("ui.installHub")}
            title={t("ui.installHub")}
            className={`${installOpen ? "bg-accent-orange/15" : "hover:bg-accent-orange/10"} ml-2 flex items-center gap-2 px-3.5 h-8 rounded-full border-[1.5px] border-accent-orange text-accent-orange font-semibold text-xs active:scale-[0.97] transition duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>{t("ui.installHub")}</span>
          </button>
        </div>
      </div>

      <div className={`md:hidden fixed top-3 left-3 z-50 rounded-full border border-white/10 bg-black/35 backdrop-blur-md ${view === "edit" && selected ? "hidden" : ""}`}>
        <ThemeToggle className="[&>div]:left-0 [&>div]:right-auto [&>button]:relative [&>button]:min-h-8 [&>button]:min-w-8 [&>button]:p-1.5 [&>button]:rounded-full [&>button]:after:absolute [&>button]:after:-inset-1.5 [&>button]:after:content-[''] [&>button_svg]:w-3.5 [&>button_svg]:h-3.5" />
      </div>
      <div className="relative z-10 max-w-[1680px] mx-auto px-3 sm:px-4 pt-3 sm:pt-5 md:pt-[68px] pb-28 md:pb-6">
        {/* Header globale (logo + tagline + toolbar mobile) */}
        {!(view === "edit" && selected) && (
        <div className="flex flex-col items-center pb-3 sm:pb-4 animate-fade-scale-in relative">
          {(uuidShortcutVisible || multiUserOn) && (
            <div className="md:hidden absolute top-0 right-1 flex items-center gap-1.5">
              {/* Proxy leaves the bottom bar when Community takes its slot (6 items max). */}
              {multiUserOn && (
                <button
                  type="button"
                  data-modal-origin
            aria-label={t("ui.addonProxy")}
                  title={t("ui.addonProxy")}
                  onClick={() => { if (toolbarLocked) return; setProxyOpen(true) }}
                  disabled={toolbarLocked}
                  aria-disabled={toolbarLocked || undefined}
                  data-testid="proxy-mobile-header"
                  className="p-2 rounded-xl bg-white/[0.06] border border-white/10 text-accent-orange hover:text-white transition active:scale-90 cursor-pointer min-w-[36px] min-h-[36px] flex items-center justify-center disabled:opacity-40"
                >
                  <Plug className="w-4 h-4" />
                </button>
              )}
              {uuidShortcutVisible && (
                <button
                  type="button"
                  data-modal-origin
              aria-label={t("ui.userSpaceTitle")}
                  title={t("ui.userSpaceTitle")}
                  onClick={handleUuidShortcut}
                  disabled={toolbarLocked}
                  aria-disabled={toolbarLocked || undefined}
                  className="p-2 rounded-xl bg-white/[0.06] border border-white/10 text-accent-orange hover:text-white transition active:scale-90 cursor-pointer min-w-[36px] min-h-[36px] flex items-center justify-center disabled:opacity-40"
                >
                  <KeyRound className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
          <div className={`brand-mark mb-1.5 md:mb-2 ${view === "edit" ? "" : "brand-compact"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
            <img
              onClick={goHome}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goHome() } }}
              role="button"
              tabIndex={0}
              aria-label={t("ui.homeBtn")}
              src="/pictorium.svg"
              alt="Pictorium"
              decoding="async"
              className="header-logo header-logo-dark h-10 sm:h-12 md:h-[72px] w-auto cursor-pointer hover:brightness-110 active:scale-95 transition duration-150"
            />
            {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
            <img
              onClick={goHome}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goHome() } }}
              role="button"
              tabIndex={0}
              aria-label={t("ui.homeBtn")}
              src="/pictorium-light.svg"
              alt="Pictorium"
              decoding="async"
              className="header-logo header-logo-light h-10 sm:h-12 md:h-[72px] w-auto cursor-pointer hover:brightness-110 active:scale-95 transition duration-150"
            />
          </div>
          <p className="header-tagline text-center text-[10px] sm:text-xs md:text-sm mb-3.5 sm:mb-4 md:mb-4 max-w-xs sm:max-w-none">{t("ui.homeTagline")}</p>
          <MobileCommunityLinks />
        </div>
        )}

        <ProxyModal isOpen={proxyOpen} onClose={() => setProxyOpen(false)} />
        {presetWizardOpen && <PresetWizardModal onClose={() => setPresetWizardOpen(false)} onCreated={() => { setPresetWizardOpen(false); openCreatedPreset() }} />}
        {installMounted && <InstallModal isOpen={installOpen} onClose={() => setInstallOpen(false)} posterUrlPattern={urlPattern} posterUrlPatternImdb={urlPatternImdb} posterUrlPatternAuto={urlPatternAuto} posterUrlPatternNuvio={urlPatternNuvio} posterUrlPatternNuvioImdb={urlPatternNuvioImdb} posterUrlPatternNuvioAuto={urlPatternNuvioAuto} />}
        <div key={view} className={view === "edit" ? "animate-view-enter" : "animate-view-enter inner-view"}>
          {view === "search" ? <SearchView /> : view === "myposters" ? <MyPostersView /> : view === "thumbnails" ? <ThumbnailsView /> : view === "orderings" ? <OrderingsView /> : view === "cataloghi" ? <CataloghiView /> : view === "community" ? <CommunityView /> : <EditView />}
        </div>
        {/* Strip di stato: presente nelle viste principali, nascosto in editor poster */}
        {!(view === "edit" && selected) && <HomeStatusStrip />}
      </div>

      {/* Mobile Bottom Navigation Bar (iOS / Android Style) */}
      <nav
        aria-label={t("ui.mainNav")}
        className={`md:hidden fixed left-3 right-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 rounded-[28px] bg-zinc-950/70 backdrop-blur-2xl border border-white/10 shadow-[0_12px_40px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)] p-1.5 transition duration-300 ${
          (view === "edit" && selected) || kbdOpen ? "translate-y-[220%] pointer-events-none opacity-0" : "translate-y-0 opacity-100"
        }`}
      >
        <div ref={mobilePill.ref} className="relative flex items-center justify-around max-w-md mx-auto">
          {mobilePill.pill}
          {/* Cataloghi */}
          <button
            type="button"
            data-nav-key="cataloghi"
            onClick={() => { if (toolbarLocked) return; router.replace(view === "cataloghi" ? "edit" : "cataloghi") }}
            aria-current={view === "cataloghi" ? "page" : undefined}
            disabled={toolbarLocked}
            aria-disabled={toolbarLocked || undefined}
            className={`relative z-10 flex flex-col items-center justify-center gap-1 py-1 px-1 rounded-2xl transition duration-150 active:scale-90 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              view === "cataloghi"
                ? "text-accent-orange font-semibold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <span className="h-8 flex items-center justify-center">
              <Library className="w-5 h-5" />
            </span>
            <span className="text-[10px] tracking-tight truncate">{t("ui.catalogs") || "Cataloghi"}</span>
          </button>

          {/* Proxy Addon (seconda voce): con la Community passa nell'header mobile */}
          {!multiUserOn && <button
            type="button"
            onClick={() => { if (toolbarLocked) return; setProxyOpen(true) }}
            disabled={toolbarLocked}
            aria-disabled={toolbarLocked || undefined}
            data-modal-origin
            aria-label={t("ui.addonProxy")}
            title={t("ui.addonProxy")}
            className={`relative z-10 flex flex-col items-center justify-center gap-1 py-1 px-1 rounded-2xl transition duration-150 active:scale-90 cursor-pointer hover:text-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed ${proxyOpen ? "text-accent-orange font-semibold" : "text-zinc-400"}`}
          >
            <span className="h-8 flex items-center justify-center">
              <Plug className="w-5 h-5 text-accent-orange" />
            </span>
            <span className="text-[10px] tracking-tight truncate">{t("ui.proxyShort") || "Proxy"}</span>
          </button>}

          {/* Installa Hub (Featured Central Pill) */}
          <button
            type="button"
            data-modal-origin
            onClick={handleInstallCatalog}
            disabled={toolbarLocked}
            aria-disabled={toolbarLocked || undefined}
            className="relative z-10 flex flex-col items-center justify-center gap-1 py-1 px-1 rounded-2xl transition duration-150 active:scale-90 cursor-pointer text-zinc-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <div className={`w-8 h-8 rounded-full bg-gradient-to-tr from-accent-orange to-amber-500 flex items-center justify-center text-white shadow-md shadow-accent-orange/30 transition ${installOpen ? "ring-2 ring-white/70 ring-offset-2 ring-offset-zinc-950" : ""}`}>
              <QrCode className="w-4 h-4" />
            </div>
            <span className="text-[10px] font-semibold text-white tracking-tight truncate">{t("ui.install")}</span>
          </button>

          {/* I Miei Poster */}
          <button
            type="button"
            data-nav-key="myposters"
            onClick={() => { if (toolbarLocked) return; router.replace(view === "myposters" ? "edit" : "myposters") }}
            aria-current={view === "myposters" ? "page" : undefined}
            disabled={toolbarLocked}
            aria-disabled={toolbarLocked || undefined}
            className={`relative z-10 flex flex-col items-center justify-center gap-1 py-1 px-1 rounded-2xl transition duration-150 active:scale-90 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              view === "myposters"
                ? "text-accent-orange font-semibold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <span className="h-8 flex items-center justify-center">
              <div className="relative">
                <Images className="w-5 h-5" />
                {mappings.length > 0 && (
                  <span className="absolute -top-1 -right-2 px-1 min-w-3.5 h-3.5 bg-accent-orange text-[10px] font-bold text-white rounded-full flex items-center justify-center leading-none">
                    {mappings.length}
                  </span>
                )}
              </div>
            </span>
            <span className="text-[10px] tracking-tight truncate">{t("ui.myPostersBtn") || "I Miei"}</span>
          </button>

          {/* Miniature episodi */}
          <button
            type="button"
            data-nav-key="thumbnails"
            onClick={() => { if (toolbarLocked) return; router.replace(view === "thumbnails" ? "edit" : "thumbnails") }}
            aria-current={view === "thumbnails" ? "page" : undefined}
            disabled={toolbarLocked}
            aria-disabled={toolbarLocked || undefined}
            className={`relative z-10 flex flex-col items-center justify-center gap-1 py-1 px-1 rounded-2xl transition duration-150 active:scale-90 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              view === "thumbnails"
                ? "text-accent-orange font-semibold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
            data-testid="thumbnails-nav-mobile"
          >
            <span className="h-8 flex items-center justify-center">
              <Clapperboard className="w-5 h-5" />
            </span>
            <span className="text-[10px] tracking-tight truncate">{t("ui.thumbnailsNav")}</span>
          </button>

          {/* Ordinamenti stagioni */}
          <button
            type="button"
            data-nav-key="orderings"
            onClick={() => { if (toolbarLocked) return; router.replace(view === "orderings" ? "edit" : "orderings") }}
            aria-current={view === "orderings" ? "page" : undefined}
            disabled={toolbarLocked}
            aria-disabled={toolbarLocked || undefined}
            className={`relative z-10 flex flex-col items-center justify-center gap-1 py-1 px-1 rounded-2xl transition duration-150 active:scale-90 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              view === "orderings"
                ? "text-accent-orange font-semibold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
            data-testid="orderings-nav-mobile"
          >
            <span className="h-8 flex items-center justify-center">
              <ListOrdered className="w-5 h-5" />
            </span>
            <span className="text-[10px] tracking-tight truncate">{t("ui.orderingsNavShort")}</span>
          </button>

          {/* Community presets (multi-user instances only) */}
          {multiUserOn && (
            <button
              type="button"
              data-nav-key="community"
            onClick={() => { if (toolbarLocked) return; router.replace(view === "community" ? "edit" : "community") }}
            aria-current={view === "community" ? "page" : undefined}
              disabled={toolbarLocked}
              aria-disabled={toolbarLocked || undefined}
              className={`relative z-10 flex flex-col items-center justify-center gap-1 py-1 px-1 rounded-2xl transition duration-150 active:scale-90 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                view === "community"
                  ? "text-accent-orange font-semibold"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
              data-testid="community-nav-mobile"
            >
              <span className="h-8 flex items-center justify-center">
                <Users className="w-5 h-5" />
              </span>
              <span className="text-[10px] tracking-tight truncate">{t("ui.communityNav")}</span>
            </button>
          )}

          {/* Impostazioni */}
          <button
            type="button"
            data-modal-origin
            onClick={() => { if (toolbarLocked) return; if (settingsOpen) requestSettingsClose(); else setSettingsOpen(true) }}
            disabled={toolbarLocked}
            aria-disabled={toolbarLocked || undefined}
            className={`relative z-10 flex flex-col items-center justify-center gap-1 py-1 px-1 rounded-2xl transition duration-150 active:scale-90 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              settingsOpen
                ? "text-accent-orange font-semibold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <span className="h-8 flex items-center justify-center">
              <Settings className="w-5 h-5" />
            </span>
            <span className="text-[10px] tracking-tight truncate">{t("ui.settingsTitle") || t("ui.settingsGlobalShort") || "Opzioni"}</span>
          </button>
        </div>
      </nav>

      {/* Single responsive settings owner (no CSS-hidden twins): the panel
          owns the shared draft session, so tab/format state survives resize.
          Install opens through the panel dirty-guard (pending action). */}
      {settingsOpen && (
        <SettingsPanel
          setSettingsOpen={setSettingsOpen}
          exportData={exportData}
          importData={importData}
        />
      )}
    </div>
    {!showLangPicker && !pinLocked && !tourParked && <OnboardingTour onOpenInstall={() => setInstallOpen(true)} replayRequest={activeReplay} onReplayClosed={clearActiveReplay} startStepped={tourStartStepped} />}
    {hasPinConfigured && !isUnlocked && !showLangPicker && !isUserPath && (
      <PinLockModal onSuccess={handlePinUnlock} />
    )}
    {/* Sblocco proprietario multi-user (solo path /u/<uuid>, vedi componente) */}
    <UserUnlockModal />
    {/* Esito OAuth Trakt (?trakt=connected|denied|failed): toast + pulizia query + tab Spazio */}
    <TraktCallbackNotice />
    </>
  )
}
