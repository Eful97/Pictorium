"use client"

import { useState, useEffect, useCallback, useRef, type CSSProperties, type KeyboardEvent } from "react"
import dynamic from "next/dynamic"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { useEditorRegionActions } from "@/lib/contexts/PosterEditorContext"
import { LangPicker } from "@/components/LangPicker"
import { HomeStatusStrip } from "@/components/HomeStatusStrip"
import { currentPathUuid, isUserUnlocked, requestUserUnlock } from "@/lib/user-token"
import { requestSettingsPage } from "@/lib/settings-request"
import { ONBOARDING_INSTALL_OPENED_EVENT } from "@/lib/onboarding-progress"
import { useOnboardingReplayIntent } from "@/lib/use-onboarding-replay"
import { isMultiUserServer } from "@/lib/guest-guard"
import { Sparkles, Settings, Plug, ArrowDownToLine, Copy, createLucideIcon, Images, Library, KeyRound, Clapperboard, Users, ListOrdered, SlidersHorizontal, Ellipsis } from "lucide-react"
import { ElfHostedTicket } from "@/components/ElfHostedMenu"
import { ToolbarMenu, type ToolbarMenuItem } from "@/components/ToolbarMenu"
import { useToolbarLocked } from "@/lib/use-toolbar-locked"
import { useNavPill } from "@/components/NavPill"
import { initModalOrigin } from "@/lib/modal-origin"
import { preferredScrollBehavior } from "@/lib/motion"
import type { Mapping } from "@/lib/types"

const bottomItem = "relative z-10 flex min-w-0 flex-col items-center justify-center gap-1 py-1 rounded-2xl transition duration-150 active:scale-90 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"

// Lucide ha solo il play quadrato: questo è lo schermo largo.
const WidePlay = createLucideIcon("wide-play", [["rect", { x: "2", y: "5", width: "20", height: "14", rx: "2.5", key: "screen" }], ["path", { d: "m10 9 5 3-5 3z", key: "play" }]])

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
  // Pillola desktop: segue solo le viste (le voci che aprono modali no).
  const activeNavKey = view === "cataloghi" || view === "myposters" || view === "thumbnails" || view === "orderings" || view === "community" ? view : null
  const desktopPill = useNavPill(activeNavKey, "border-b-2 border-accent-orange")
  useEffect(() => initModalOrigin(), [])
  // Tastiera aperta: la barra in basso si nasconde (su iOS resterebbe dietro).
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
  const { multiUserOn, lockedOut, toolbarLocked } = useToolbarLocked()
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

  const editorOpen = view === "edit" && Boolean(selected)
  const isHome = view === "edit" && !selected

  type PageKey = "cataloghi" | "myposters" | "thumbnails" | "orderings" | "community"
  const pages: { key: PageKey; label: string; icon: typeof Library; count?: number }[] = [
    { key: "cataloghi", label: t("ui.catalogs"), icon: Library },
    { key: "myposters", label: t("ui.myPostersBtn"), icon: Images, count: mappings.length },
    { key: "thumbnails", label: t("ui.thumbnailsNav"), icon: Clapperboard, count: thumbnailCount },
    { key: "orderings", label: t("ui.orderingsNavFull"), icon: ListOrdered, count: orderingCount },
    // Community presets: multi-user instances only.
    ...(multiUserOn ? [{ key: "community" as const, label: t("ui.communityNav"), icon: Users }] : []),
  ]

  const menuItems: ToolbarMenuItem[] = [
    { key: "settings", label: t("ui.settingsTitle"), icon: <Settings />, modalOrigin: true, onSelect: () => { if (settingsOpen) requestSettingsClose(); else setSettingsOpen(true) } },
    { key: "preset", label: t("ui.presetWizardOpen"), icon: <Sparkles />, modalOrigin: true, testId: "preset-wizard-open", onSelect: () => setPresetWizardOpen(true) },
    { key: "proxy", label: t("ui.addonProxy"), icon: <Plug />, modalOrigin: true, onSelect: () => setProxyOpen(true) },
    ...(uuidShortcutVisible ? [{ key: "space", label: t("ui.userSpaceTitle"), icon: <KeyRound />, modalOrigin: true, onSelect: handleUuidShortcut }] : []),
  ]
  // Mobile: pages that don't fit the bottom bar live in its "More" menu.
  const mobileMorePages = pages.filter((p) => p.key === "orderings" || p.key === "community")
  const mobileMoreActive = mobileMorePages.some((p) => p.key === view)
  const mobileMenuItems: ToolbarMenuItem[] = [
    ...mobileMorePages.map((p) => ({ key: p.key, label: p.label, icon: <p.icon />, testId: `${p.key}-nav-mobile`, active: view === p.key, onSelect: () => router.replace(view === p.key ? "edit" : p.key) })),
    ...menuItems,
  ]

  const logoProps = {
    onClick: goHome,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goHome() } },
    role: "button",
    tabIndex: 0,
    "aria-label": t("ui.homeBtn"),
    alt: "Pictorium",
    decoding: "async" as const,
  }
  const logoClass = "header-logo w-auto cursor-pointer hover:brightness-110 active:scale-95 transition duration-150"

  const bottomPage = (key: PageKey) => {
    const page = pages.find((p) => p.key === key)!
    const active = view === key
    // Solo mobile: icone ed etichetta più compatte della nav desktop.
    const Icon = key === "myposters" ? Copy : key === "thumbnails" ? WidePlay : page.icon
    const label = key === "myposters" ? t("ui.postersNav") : page.label
    return (
      <button
        key={key}
        type="button"
        data-nav-key={key}
        data-testid={key === "thumbnails" ? "thumbnails-nav-mobile" : undefined}
        onClick={() => { if (toolbarLocked) return; router.replace(active ? "edit" : key) }}
        aria-current={active ? "page" : undefined}
        disabled={toolbarLocked}
        aria-disabled={toolbarLocked || undefined}
        className={`${bottomItem} ${active ? "text-accent-orange font-semibold" : "text-zinc-400 hover:text-zinc-200"}`}
      >
        <span className="h-8 flex items-center justify-center">
          <span className="relative">
            <Icon className={`w-5 h-5${key === "myposters" ? " -scale-y-100 scale-x-90" : ""}`} />
            {key === "myposters" && mappings.length > 0 && (
              <span className="absolute -top-1 -end-2 px-1 min-w-3.5 h-3.5 bg-accent-orange text-[10px] font-bold text-white rounded-full flex items-center justify-center leading-none">
                {mappings.length}
              </span>
            )}
          </span>
        </span>
        <span className="text-[11px] tracking-tight truncate max-w-full">{label}</span>
      </button>
    )
  }

  return (
    <>
    <div
      className={`app-shell text-foreground relative overflow-x-clip${shellGated ? " is-gated" : ""}`}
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

      {/* One top bar for every page; on mobile only the centred logo. */}
      <header className={`app-bar relative z-20${isHome ? " is-home" : ""}`}>
        <div className="app-bar-row">
          {!editorOpen && (
            <div className="brand-mark shrink-0 md:me-5">
              {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
              <img {...logoProps} src="/pictorium.svg" alt="Pictorium" className={`${logoClass} header-logo-dark`} />
              {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
              <img {...logoProps} src="/pictorium-light.svg" alt="Pictorium" className={`${logoClass} header-logo-light`} />
            </div>
          )}

          {/* Desktop page navigation: words from xl, icons below. */}
          <nav aria-label={t("ui.mainNav")} className="hidden md:block" data-testid="desktop-page-nav">
            <div ref={desktopPill.ref} className="relative flex items-center gap-1">
              {desktopPill.pill}
              {pages.map((page) => (
                <button
                  key={page.key}
                  type="button"
                  data-nav-key={page.key}
                  data-testid={page.key === "thumbnails" || page.key === "orderings" || page.key === "community" ? `${page.key}-nav-desktop` : undefined}
                  onClick={() => { if (toolbarLocked) return; router.push(view === page.key ? "edit" : page.key) }}
                  disabled={toolbarLocked}
                  aria-disabled={toolbarLocked || undefined}
                  aria-label={page.count ? `${page.label} ${page.count}` : page.label}
                  title={page.label}
                  className={`relative z-10 flex items-center gap-1.5 px-2.5 h-10 min-w-10 justify-center whitespace-nowrap text-sm font-medium transition duration-150 active:scale-[0.95] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    view === page.key ? "text-foreground font-semibold" : "text-zinc-300 hover:text-foreground"
                  }`}
                >
                  <page.icon className="w-4 h-4 xl:hidden" aria-hidden="true" />
                  <span className="hidden xl:inline">{page.label}</span>
                  {!!page.count && (
                    <span className="text-[10px] font-mono px-1 rounded-md bg-white/[0.08] text-zinc-300 border border-white/10">{page.count}</span>
                  )}
                </button>
              ))}
            </div>
          </nav>

          <div className="hidden md:flex items-center gap-2 ms-auto">
            <ToolbarMenu
              items={menuItems.filter((item) => item.key !== "settings")}
              disabled={toolbarLocked}
              testId="toolbar-more"
              triggerClassName="flex items-center justify-center w-10 h-10 rounded-xl text-zinc-400 hover:text-foreground hover:bg-white/[0.08] cursor-pointer transition duration-150"
            >
              <SlidersHorizontal className="w-[18px] h-[18px]" aria-hidden="true" />
            </ToolbarMenu>
            <button
              type="button"
              data-modal-origin
              data-testid="toolbar-settings"
              onClick={() => { if (settingsOpen) requestSettingsClose(); else setSettingsOpen(true) }}
              disabled={toolbarLocked}
              aria-disabled={toolbarLocked || undefined}
              aria-label={t("ui.settingsTitle")}
              title={t("ui.settingsTitle")}
              className="flex items-center justify-center w-10 h-10 rounded-xl text-zinc-400 hover:text-foreground hover:bg-white/[0.08] cursor-pointer transition duration-150 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Settings className="w-[18px] h-[18px]" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-modal-origin
              onClick={handleInstallCatalog}
              disabled={toolbarLocked}
              aria-disabled={toolbarLocked || undefined}
              className={`install-cta flex items-center h-10 px-4 rounded-xl text-sm font-semibold whitespace-nowrap active:scale-[0.97] transition duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed${installOpen ? " brightness-110" : ""}`}
            >
              {t("ui.install")}
            </button>
          </div>
        </div>
      </header>
      {isHome && (
        <>
          <ElfHostedTicket scope="desktop" />
          <ElfHostedTicket scope="mobile" />
        </>
      )}

      <div className="relative z-10 max-w-[1680px] mx-auto px-3 sm:px-4 pt-3 md:pt-2 pb-28 md:pb-6">
        <ProxyModal isOpen={proxyOpen} onClose={() => setProxyOpen(false)} />
        {presetWizardOpen && <PresetWizardModal onClose={() => setPresetWizardOpen(false)} onCreated={() => { setPresetWizardOpen(false); openCreatedPreset() }} />}
        {installMounted && <InstallModal isOpen={installOpen} onClose={() => setInstallOpen(false)} posterUrlPattern={urlPattern} posterUrlPatternImdb={urlPatternImdb} posterUrlPatternAuto={urlPatternAuto} posterUrlPatternNuvio={urlPatternNuvio} posterUrlPatternNuvioImdb={urlPatternNuvioImdb} posterUrlPatternNuvioAuto={urlPatternNuvioAuto} />}
        <div key={view} className="animate-view-enter">
          {view === "search" ? <SearchView /> : view === "myposters" ? <MyPostersView /> : view === "thumbnails" ? <ThumbnailsView /> : view === "orderings" ? <OrderingsView /> : view === "cataloghi" ? <CataloghiView /> : view === "community" ? <CommunityView /> : <EditView />}
        </div>
        {/* Strip di stato: presente nelle viste principali, nascosto in editor poster */}
        {!editorOpen && <HomeStatusStrip />}
      </div>

      {/* Mobile Bottom Navigation Bar (iOS / Android Style) */}
      <nav
        aria-label={t("ui.mainNav")}
        className={`md:hidden fixed inset-x-0 bottom-0 z-40 bg-[var(--tabbar)] border-t border-white/10 px-1 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] transition duration-300 ${
          editorOpen || kbdOpen ? "translate-y-full pointer-events-none opacity-0" : "translate-y-0 opacity-100"
        }`}
      >
        <div className="grid grid-cols-5 max-w-md mx-auto">
          {bottomPage("cataloghi")}
          {bottomPage("myposters")}

          {/* Install (featured central item) */}
          <button
            type="button"
            data-modal-origin
            onClick={handleInstallCatalog}
            disabled={toolbarLocked}
            aria-disabled={toolbarLocked || undefined}
            className={`${bottomItem} text-zinc-300 hover:text-white`}
          >
            <span className={`w-8 h-8 rounded-full bg-gradient-to-tr from-accent-orange to-amber-500 flex items-center justify-center text-white shadow-md shadow-accent-orange/30 transition ${installOpen ? "ring-2 ring-white/70 ring-offset-2 ring-offset-zinc-950" : ""}`}>
              <ArrowDownToLine className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="text-[11px] font-semibold text-white tracking-tight truncate max-w-full">{t("ui.install")}</span>
          </button>

          {bottomPage("thumbnails")}

          <div data-nav-key="more" className="relative z-10 flex min-w-0">
            <ToolbarMenu
              items={mobileMenuItems}
              disabled={toolbarLocked}
              openUp
              testId="toolbar-more-mobile"
              className="flex w-full"
              triggerClassName={`${bottomItem} w-full ${mobileMoreActive ? "text-accent-orange font-semibold" : "text-zinc-400 hover:text-zinc-200"}`}
            >
              <span className="h-8 flex items-center justify-center"><Ellipsis className="w-5 h-5" aria-hidden="true" /></span>
              <span className="text-[11px] tracking-tight truncate max-w-full">{t("ui.moreMenu")}</span>
            </ToolbarMenu>
          </div>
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
