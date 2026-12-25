"use client"

import { useState, useEffect, useRef, useCallback, useMemo } from "react"
import { toast } from "sonner"
import { useT } from "@/lib/contexts/TranslationContext"
import { PosterEditorValueOverride, usePosterEditor, type EditTargetShape } from "@/lib/contexts/PosterEditorContext"
import { useSettingsSession } from "@/components/settings/useSettingsSession"
import { useNavPill } from "@/components/NavPill"
import { readModalOrigin, consumeModalOrigin } from "@/lib/modal-origin"
import { UserKeysSection } from "@/components/UserKeysSection"
import { UserSpaceSection } from "@/components/UserSpaceSection"
import { TraktAccountSection } from "@/components/TraktAccountSection"
import { BadgeDefaultsSection } from "@/components/settings/BadgeDefaultsSection"
import { TagsNetworksSection } from "@/components/settings/TagsNetworksSection"
import { TransformPanel } from "@/components/settings/TransformPanel"
import { PositionPanel } from "@/components/settings/PositionPanel"
import { DataPanel } from "@/components/settings/DataPanel"
import { SecurityPanel } from "@/components/settings/SecurityPanel"
import { ApiKeysSection } from "@/components/settings/ApiKeysSection"
import { SettingsSearch } from "@/components/settings/SettingsSearch"
import { PosterBaseDefaults, PosterLogoDefaults, PosterTextDefaults } from "@/components/settings/PosterDefaultsSection"
import { PrefsPanel } from "@/components/settings/PrefsPanel"
import { PresetsPanel } from "@/components/settings/PresetsPanel"
import { ThumbnailSettingsSection } from "@/components/settings/ThumbnailSettingsSection"
import {
  SeasonalKeywordsSection,
  type SeasonalKeywordsDraft,
} from "@/components/SeasonalKeywordsSection"
import { HideUnreleasedToggle } from "@/components/HideUnreleasedToggle"
import { PresetStagingContext, enqueuePresetOp, flushPresetOps, type PresetOp, type PresetStaging } from "@/lib/preset-staging"
import { isMultiUserServer } from "@/lib/guest-guard"
import { currentPathUuid } from "@/lib/user-token"
import { consumeSettingsTab } from "@/lib/settings-tab"
import { revealSetting } from "@/lib/reveal-setting"
import {
  SlidersHorizontal,
  Move,
  LayoutGrid,
  Database,
  X,
  KeyRound,
  Palette,
  Info,
  Sparkles,
  Tags,
  Ellipsis,
  ChevronLeft,
  RectangleVertical,
  RectangleHorizontal,
  Clapperboard,
  Library,
  Lock,
  Frame,
} from "lucide-react"
import { DefaultsPosterPreview } from "@/components/settings/DefaultsPosterPreview"
import { FloatingPreview } from "@/components/settings/FloatingPreview"
import { readFloatingPreviewPref, writeFloatingPreviewPref, type FloatingPreviewPref } from "@/lib/floating-preview-pref"
import { Modal } from "@/components/ui/Modal"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { usePSelector } from "@/lib/context"
import { usePreviewDemoMedia } from "@/lib/defaults-preview-media"
import type { BackupExportOptions, BackupImportOptions } from "@/lib/useMappingsStore"

type PrimaryTabId = "preset" | "poster" | "information" | "badge" | "tags" | "transform" | "position"
type SecondaryTabId = "prefs" | "data" | "catalogs" | "spazio" | "security"
type TabId = PrimaryTabId | SecondaryTabId

/** Ordered keyword-list equality (draft vs live) for staged dirtiness. */
function sameKeywordList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

const PRIMARY_TABS: ReadonlyArray<{ id: PrimaryTabId; labelKey: string; icon: typeof Sparkles }> = [
  { id: "preset", labelKey: "ui.settingsTabPreset", icon: Sparkles },
  { id: "poster", labelKey: "ui.poster", icon: Frame },
  // The former Classifiche tab was folded into the two tabs that own its
  // controls: the on/off masters live in Informazioni and the ranking style /
  // priority order live in Badge. Deep links alias it (normalizeTab below).
  { id: "information", labelKey: "ui.settingsTabInformation", icon: Info },
  { id: "badge", labelKey: "ui.settingsTabBadge", icon: Palette },
  { id: "tags", labelKey: "ui.settingsTabTagsNetworks", icon: Tags },
  { id: "transform", labelKey: "ui.settingsTabTransform", icon: Move },
  { id: "position", labelKey: "ui.position", icon: LayoutGrid },
]

const SECONDARY_TABS: ReadonlyArray<{ id: SecondaryTabId; labelKey: string; icon: typeof SlidersHorizontal }> = [
  { id: "prefs", labelKey: "ui.settingsTabPrefs", icon: SlidersHorizontal },
  { id: "catalogs", labelKey: "ui.catalogsTitle", icon: Library },
  { id: "spazio", labelKey: "ui.settingsTabSpace", icon: KeyRound },
  { id: "security", labelKey: "ui.settingsTabSecurity", icon: Lock },
  { id: "data", labelKey: "ui.settingsTabData", icon: Database },
]

/**
 * Search-result destination: unlike `normalizeTab`, legacy deep-link remaps do
 * NOT apply. The search index names the tab that actually hosts the control,
 * so `badge` must land on Badge — folding it to Preset would silently send the
 * user to the wrong tab. Returns null for ids the panel does not render.
 */
function resolveSearchTab(tab: string): TabId | null {
  const ids = [...PRIMARY_TABS, ...SECONDARY_TABS].map((t) => t.id) as string[]
  if (ids.includes(tab)) return tab as TabId
  return normalizeTab(tab)
}

function normalizeTab(tab: string | null): TabId | null {
  if (tab === "badge") return "preset"
  // Legacy Classifiche tab (removed): its two on/off masters now live in
  // Informazioni and its style selector + priority order in Badge. Old deep
  // links keep landing on the tab that owns the ranking look.
  if (tab === "rankings") return "badge"
  if (
    tab === "preset" ||
    tab === "poster" ||
    tab === "information" ||
    tab === "tags" ||
    tab === "trasforma" ||
    tab === "position" ||
    tab === "prefs" ||
    tab === "data" ||
    tab === "catalogs" ||
    tab === "security" ||
    tab === "spazio"
  ) {
    return (tab === "trasforma" ? "transform" : tab) as TabId
  }
  return null
}

// Shared header-card chrome for the settings tab header slot: the format
// selector and the secondary tab titles share the same floor (64px mobile,
// 96px desktop) so the slot height never jumps between tabs. Mobile uses
// tighter padding (px-2.5/py-1.5) to leave body space at 568px heights;
// desktop keeps the roomier chrome.
const TAB_HEADER_CARD_CLASS =
  "bg-surface/50 border border-surface2/60 rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 shadow-sm min-h-[48px]"

interface Props {
  setSettingsOpen: (v: boolean) => void
  exportData: (opts?: BackupExportOptions) => void
  importData: (opts?: BackupImportOptions) => void
  mobile?: boolean
}

export function SettingsPanel({ setSettingsOpen, exportData, importData, mobile }: Props) {
  const { t } = useT()
  // Single shared draft session: the ONLY owner of staged settings state.
  // One instance per panel mount — AppShell mounts a single responsive panel,
  // so the session survives tab/format changes and responsive resize.
  // `mobile` is a legacy prop (kept for compat); layout is responsive.
  void mobile
  const session = useSettingsSession()
  // Settings edit target (Verticale/Orizzontale/Miniature): preview-only,
  // owned by the editor context so it survives tab switches/panel remounts
  // and never touches the persisted delivery format.
  const { editTargetShape, setEditTargetShape } = usePosterEditor()
  const [mobileViewport, setMobileViewport] = useState<boolean | null>(null)

  // Staged seasonal keywords (Catalogs tab): the draft lives here so the
  // canonical persistence (useCustomCatalogs setters → the same /api/defaults
  // PUT the footer Save uses) fires only on the single footer Save. Closing
  // without saving drops the draft: local state only, no storage write, no
  // second writer and no new storage key.
  const seasonalHalloween = usePSelector((v) => v.seasonalHalloweenKeywords)
  const seasonalChristmas = usePSelector((v) => v.seasonalChristmasKeywords)
  const setSeasonalHalloweenKeywords = usePSelector((v) => v.setSeasonalHalloweenKeywords)
  const setSeasonalChristmasKeywords = usePSelector((v) => v.setSeasonalChristmasKeywords)
  const [seasonalDraft, setSeasonalDraft] = useState<SeasonalKeywordsDraft | null>(null)
  // Remount token: a discard must also reset the section's own input buffers
  // (it owns local text state that cannot be reverted from the outside).
  const [seasonalResetNonce, setSeasonalResetNonce] = useState(0)
  const [seasonalSaved, setSeasonalSaved] = useState(false)
  const seasonalDirty =
    seasonalDraft !== null &&
    !(
      sameKeywordList(seasonalDraft.halloween, seasonalHalloween) &&
      sameKeywordList(seasonalDraft.christmas, seasonalChristmas)
    )

  // Staged "hide unreleased movies" toggle (Catalogs tab): same rule as the
  // seasonal draft — nothing persists before the footer Save, closing without
  // saving drops it.
  const hideUnreleasedSaved = usePSelector((v) => v.hideUnreleasedMovies)
  const setHideUnreleasedMovies = usePSelector((v) => v.setHideUnreleasedMovies)
  const [hideUnreleasedDraft, setHideUnreleasedDraft] = useState<boolean | null>(null)
  const hideUnreleasedDirty = hideUnreleasedDraft !== null && hideUnreleasedDraft !== hideUnreleasedSaved
  // Staged preset-library operations (Preset tab): queued here, flushed on Save.
  const [presetOps, setPresetOps] = useState<PresetOp[]>([])
  const [presetRefreshKey, setPresetRefreshKey] = useState(0)
  const presetStaging = useMemo<PresetStaging>(() => ({
    ops: presetOps,
    refreshKey: presetRefreshKey,
    enqueue: (op) => setPresetOps((prev) => enqueuePresetOp(prev, op)),
  }), [presetOps, presetRefreshKey])
  // Catalog drafts land locally first: when the server refuses them the panel
  // stays dirty until a later PUT is acknowledged (nonce moves on), also when
  // the retry comes from the catalog warning toast.
  const catalogsSyncNonce = usePSelector((v) => v.catalogsSyncNonce)
  const catalogsSyncNonceRef = useRef(catalogsSyncNonce)
  catalogsSyncNonceRef.current = catalogsSyncNonce
  const waitForCatalogSync = usePSelector((v) => v.waitForCatalogSync)
  const [catalogSyncFailedAt, setCatalogSyncFailedAt] = useState<number | null>(null)
  const catalogSyncFailed = catalogSyncFailedAt !== null && catalogSyncFailedAt === catalogsSyncNonce
  const [savingExtras, setSavingExtras] = useState(false)
  const saving = session.saving || savingExtras
  const stagedCatalogDirty = seasonalDirty || hideUnreleasedDirty || catalogSyncFailed || presetOps.length > 0
  // Returns false (and keeps the unsent operations) when a request fails.
  const flushStagedPresets = useCallback(async (): Promise<boolean> => {
    if (presetOps.length === 0) return true
    const result = await flushPresetOps(presetOps)
    setPresetOps(result.remaining)
    setPresetRefreshKey((n) => n + 1)
    if (result.ok) setSeasonalSaved(true)
    return result.ok
  }, [presetOps])
  const applyHideUnreleasedDraft = useCallback(() => {
    if (hideUnreleasedDraft !== null && hideUnreleasedDraft !== hideUnreleasedSaved) setHideUnreleasedMovies(hideUnreleasedDraft)
    setHideUnreleasedDraft(null)
  }, [hideUnreleasedDraft, hideUnreleasedSaved, setHideUnreleasedMovies])

  const handleSeasonalStagedChange = useCallback((draft: SeasonalKeywordsDraft) => {
    setSeasonalDraft(draft)
    setSeasonalSaved(false)
  }, [])

  // Persist the staged draft through the canonical seasonal-keywords owner
  // (useCustomCatalogs' setters): it writes localStorage and syncs the same
  // /api/defaults endpoint as the footer Save. Never called before Save.
  const applySeasonalDraft = useCallback(
    (draft: SeasonalKeywordsDraft) => {
      setSeasonalHalloweenKeywords([...draft.halloween])
      setSeasonalChristmasKeywords([...draft.christmas])
    },
    [setSeasonalHalloweenKeywords, setSeasonalChristmasKeywords],
  )

  const resetSeasonalDraft = useCallback(() => {
    setPresetOps([])
    setHideUnreleasedDraft(null)
    setSeasonalDraft(null)
    setCatalogSyncFailedAt(null)
    setSeasonalSaved(false)
    setSeasonalResetNonce((nonce) => nonce + 1)
  }, [])

  useEffect(() => {
    const update = () => setMobileViewport(window.innerWidth < 768)
    update()
    window.addEventListener("resize", update)
    return () => window.removeEventListener("resize", update)
  }, [])

  // Fresh open (no deep-link request) lands on Preset; an explicit
  // requested tab still wins at mount and through the effect below.
  const [requestedTab] = useState(() => normalizeTab(consumeSettingsTab()))
  const [activeTab, setActiveTab] = useState<TabId>(requestedTab ?? "preset")
  useEffect(() => {
    const requested = normalizeTab(consumeSettingsTab()) ?? requestedTab
    if (!requested) return
    setActiveTab(requested)
    // A link to a poster tab needs a poster format: Miniature has no such tab.
    if (editTargetShape === "thumbnail" && PRIMARY_TABS.some((tab) => tab.id === requested)) setEditTargetShape("portrait")
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount only
  }, [])
  // Mobile: barra tab in basso con pillola; le tab secondarie stanno nel menu "Altro".
  const [originStyle] = useState(readModalOrigin)
  useEffect(() => { consumeModalOrigin() }, [])
  const [moreOpen, setMoreOpen] = useState(false)
  const isPrimaryTabId = PRIMARY_TABS.some((tab) => tab.id === activeTab)
  // Miniature has one panel, so the nav shows one entry instead of seven tabs
  // with the same content. It carries the last poster tab's id: leaving
  // Miniature returns there.
  const lastPrimaryTabRef = useRef<PrimaryTabId>("preset")
  if (isPrimaryTabId) lastPrimaryTabRef.current = activeTab as PrimaryTabId
  const primaryTabs: typeof PRIMARY_TABS = editTargetShape === "thumbnail"
    ? [{ id: lastPrimaryTabRef.current, labelKey: "ui.episodeThumbnails", icon: Clapperboard }]
    : PRIMARY_TABS
  const mobileTabPill = useNavPill(isPrimaryTabId ? activeTab : "more", "rounded-full nav-pill-glass")
  const moreRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!moreOpen) return
    const onDown = (e: PointerEvent) => { if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false) }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      // Chiude solo il menu: l'Escape non deve arrivare al dialog sotto.
      e.preventDefault()
      e.stopPropagation()
      setMoreOpen(false)
    }
    document.addEventListener("pointerdown", onDown)
    window.addEventListener("keydown", onKey, true)
    return () => { document.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey, true) }
  }, [moreOpen])
  // Preview-only editing family + demo title: never persisted.
  const [previewFamily, setPreviewFamily] = useState<DefaultsPreviewFamily>("auto")
  const currentUserId = usePSelector((v) => v.currentUserId)
  // Agreed Settings -> Catalogs entry: same seasonal keywords section plus a
  // guarded link to the catalog manager (single owner stays CataloghiView).
  const router = usePSelector((v) => v.router)
  const [previewDemoMedia, setPreviewDemoMedia] = usePreviewDemoMedia(currentUserId)
  // Floating preview (mobile overlay only): corner + size, remembered on
  // this device and kept across tab switches and resize.
  const [floatingPref, setFloatingPref] = useState(readFloatingPreviewPref)
  const updateFloatingPref = (patch: Partial<FloatingPreviewPref>) => {
    const next = { ...floatingPref, ...patch }
    setFloatingPref(next)
    writeFloatingPreviewPref(next)
  }

  // Free navigation: tab/shape moves never prompt and never discard.
  // The shared staged session preserves edits across tabs/formats.
  // Only close paths (X/backdrop/Escape/external) and guarded
  // actions (install/export/import/repeat-setup) go through the dialog.
  const [pendingNav, setPendingNav] = useState<
    | { kind: "close" }
    | { kind: "action"; run: () => void }
    | null
  >(null)

  const doClose = () => setSettingsOpen(false)

  const requestTabChange = (tab: TabId) => {
    if (tab === activeTab) return
    setActiveTab(tab)
  }
  // Search result: open the tab in a format that has the control, then bring
  // the control into view (the effect runs after that tab has rendered).
  const [revealLabel, setRevealLabel] = useState<string | null>(null)
  useEffect(() => {
    if (revealLabel === null) return
    const body = settingsRef.current?.querySelector<HTMLElement>('[data-testid="settings-body"]')
    if (body) revealSetting(body, revealLabel)
    setRevealLabel(null)
  }, [revealLabel])
  const requestSearchPick = (tab: string, label: string) => {
    const target = resolveSearchTab(tab)
    if (!target) return
    if (editTargetShape === "thumbnail" && PRIMARY_TABS.some((x) => x.id === target)) setEditTargetShape("portrait")
    requestTabChange(target)
    setRevealLabel(label)
  }
  const requestShapeChange = (shape: EditTargetShape) => {
    if (shape === editTargetShape) return
    setEditTargetShape(shape)
  }
  const requestClose = () => {
    if (saving) return
    if (session.dirty || stagedCatalogDirty) {
      setPendingNav({ kind: "close" })
      return
    }
    doClose()
  }
  const requestAction = (run: () => void) => {
    if (saving) return
    if (session.dirty || stagedCatalogDirty) {
      setPendingNav({ kind: "action", run })
      return
    }
    run()
  }
  const requestCloseRef = useRef(requestClose)
  requestCloseRef.current = requestClose
  const requestActionRef = useRef(requestAction)
  requestActionRef.current = requestAction

  const resolvePendingNav = (mode: "discard" | "keep") => {
    if (saving) return
    if (mode === "keep" || !pendingNav) {
      setPendingNav(null)
      return
    }
    const nav = pendingNav
    setPendingNav(null)
    session.discard()
    resetSeasonalDraft()
    if (nav.kind === "action") {
      nav.run()
    } else doClose()
  }

  // Safe default for the exit-confirm modal: never discards, only returns to
  // editing. Stable identity so the shared Modal effect runs once per open.
  const dismissPendingNav = useCallback(() => {
    setPendingNav(null)
  }, [])

  // The only save path (footer Save + exit modal): one staged PUT through the
  // shared session, then the catalog drafts, then the queued preset ops.
  // Resolves true only when the server acknowledged every part; a failure
  // keeps the page dirty so the same button retries. Conflict disables save:
  // the draft is never secretly overwritten — discard/rebase recovers.
  const saveAll = async (): Promise<boolean> => {
    if (session.dirty && !(await session.save()).ok) {
      toast.error(t("ui.saveError"))
      return false
    }
    if (seasonalDirty || hideUnreleasedDirty || catalogSyncFailed) {
      if (seasonalDirty && seasonalDraft) applySeasonalDraft(seasonalDraft)
      setSeasonalDraft(null)
      applyHideUnreleasedDraft()
      setSavingExtras(true)
      const ok = await waitForCatalogSync()
      setSavingExtras(false)
      setCatalogSyncFailedAt(ok ? null : catalogsSyncNonceRef.current)
      // The catalog owner already shows its own warning, with a Retry action.
      if (!ok) return false
      setSeasonalSaved(true)
    }
    setSavingExtras(true)
    const presetsOk = await flushStagedPresets()
    setSavingExtras(false)
    if (!presetsOk) {
      toast.error(t("ui.saveError"))
      return false
    }
    toast.success(t("ui.saved"))
    return true
  }

  // Save-then-exit (or save-then-action): close/action runs ONLY on save ACK;
  // a failed save keeps the modal open so the user can retry.
  const handlePendingSave = async () => {
    if (saving || session.conflict || !pendingNav) return
    if (!(await saveAll())) return
    const nav = pendingNav
    setPendingNav(null)
    if (nav.kind === "action") {
      nav.run()
    } else doClose()
  }

  // External close requests (toolbar toggle): every close path goes through
  // the session guard — the shell never unmounts the panel directly.
  useEffect(() => {
    // `detail.then` runs only once the panel really closes (after the unsaved-changes guard).
    const onRequest = (e: Event) => {
      const then = (e as CustomEvent<{ then?: () => void } | null>).detail?.then
      if (then) requestActionRef.current(() => { setSettingsOpen(false); then() })
      else requestCloseRef.current()
    }
    window.addEventListener("pictorium:settings-close-request", onRequest)
    return () => window.removeEventListener("pictorium:settings-close-request", onRequest)
  }, [setSettingsOpen])

  const settingsRef = useRef<HTMLDivElement>(null)
  const continueRef = useRef<HTMLButtonElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const prevActiveRef = useRef<HTMLElement | null>(null)

  // Dirty-dialog focus: the safe default (Continue editing) owns initial
  // focus; Escape is consumed here so the outer close handler never fires
  // underneath (no double-close, no propagation). Enter never confirms
  // (explicit press only). While saving, Escape is ignored (no resolve).
  // The shared Modal owns its own Tab trap; this effect keeps the same
  // first/last wrap as a second guard on the same button set.
  useEffect(() => {
    if (!pendingNav) return
    restoreFocusRef.current = document.activeElement as HTMLElement | null
    continueRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        e.stopPropagation()
        if (!saving) setPendingNav(null)
        return
      }
      if (e.key === "Enter") {
        const dialog = document.querySelector('[data-testid="settings-dirty-dialog"]')
        if (dialog && dialog.contains(document.activeElement)) {
          e.stopPropagation()
        }
        return
      }
      if (e.key !== "Tab") return
      const dialog = document.querySelector('[data-testid="settings-dirty-dialog"]')
      if (!dialog) return
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>("button:not([disabled])"),
      )
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => {
      window.removeEventListener("keydown", onKey, true)
      if (restoreFocusRef.current && typeof restoreFocusRef.current.focus === "function") {
        restoreFocusRef.current.focus()
      }
    }
  }, [pendingNav, saving])

  // Single focus owner for both viewports: capture the opener once (never
  // re-capture after first mount), initial focus on open, Tab trap inside
  // the panel, restore on unmount. Hidden ancestors (`hidden` attr,
  // CSS `display:none`/`visibility:hidden`, aria-hidden) are filtered so
  // jsdom + zoom-hidden controls never become tab stops.
  const focusCapturedRef = useRef(false)
  useEffect(() => {
    if (mobileViewport === null) return
    if (!focusCapturedRef.current) {
      prevActiveRef.current = document.activeElement as HTMLElement | null
      focusCapturedRef.current = true
    }
    const panel = settingsRef.current
    if (!panel) return
    // While the exit-confirm modal owns focus, never steal it back to the
    // shell underneath (its safe-continue default keeps initial focus).
    const closeBtn = panel.querySelector<HTMLElement>('button[aria-label]')
    if (!pendingNav && closeBtn && !panel.contains(document.activeElement)) closeBtn.focus()
    const isVisible = (el: HTMLElement): boolean => {
      if (el.getAttribute("aria-hidden") === "true") return false
      if (el.hasAttribute("hidden") || el.closest("[hidden]")) return false
      if (el.style.display === "none" || el.style.visibility === "hidden") return false
      try {
        const cs = window.getComputedStyle(el)
        if (cs.display === "none" || cs.visibility === "hidden") return false
      } catch {}
      let p = el.parentElement
      while (p && p !== panel) {
        try {
          const cs = window.getComputedStyle(p)
          if (cs.display === "none" || cs.visibility === "hidden") return false
        } catch {}
        if (p.hasAttribute("hidden")) return false
        p = p.parentElement
      }
      return true
    }
    const handleTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return
      if (pendingNav) return
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => {
        if (!isVisible(el)) return false
        if (el.closest('[data-testid="settings-dirty-dialog"]')) return false
        return true
      })
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener("keydown", handleTab)
    return () => {
      window.removeEventListener("keydown", handleTab)
    }
  }, [mobileViewport, pendingNav])
  useEffect(() => () => {
    if (prevActiveRef.current && typeof prevActiveRef.current.focus === "function") {
      prevActiveRef.current.focus()
    }
  }, [])

  // Escape closes through the guard (desktop + mobile single owner).
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pendingNav) {
        e.preventDefault()
        requestCloseRef.current()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [pendingNav, setSettingsOpen])

  // Body scroll lock while open (single responsive owner).
  useEffect(() => {
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = ""
    }
  }, [])

  // The exit-confirm Modal clears the body scroll lock on unmount while the
  // panel underneath is still open: re-assert it when the modal resolves.
  useEffect(() => {
    if (!pendingNav) document.body.style.overflow = "hidden"
  }, [pendingNav])

  // Multi-user / space-tab visibility (unchanged semantics).
  const [multiUserOn, setMultiUserOn] = useState<boolean | null>(null)
  const [spacePathUuid, setSpacePathUuid] = useState<string | null>(null)
  const showSpaceTab = multiUserOn === true || spacePathUuid !== null
  // Single-user: the Space tab is not rendered, so deep links to it (onboarding,
  // Trakt connect, UUID shortcut) fall through to Data instead of an empty panel.
  useEffect(() => {
    if (multiUserOn !== null && !showSpaceTab && activeTab === "spazio") setActiveTab("data")
  }, [multiUserOn, showSpaceTab, activeTab])

  const requestTabChangeRef = useRef(requestTabChange)
  requestTabChangeRef.current = requestTabChange

  useEffect(() => {
    isMultiUserServer().then(
      (v) => setMultiUserOn(v),
      () => setMultiUserOn(false),
    )
    setSpacePathUuid(currentPathUuid())
    const onSpaceTab = () => requestTabChangeRef.current("spazio")
    window.addEventListener("pictorium:settings-space-tab", onSpaceTab)
    return () => window.removeEventListener("pictorium:settings-space-tab", onSpaceTab)
  }, [])

  // Single global Save: stays on the page, short toasts.
  const handleSave = async () => {
    if (!saving) await saveAll()
  }
  const statusDirty = session.dirty || stagedCatalogDirty
  const saveDisabled = !statusDirty || saving || session.conflict
  const syncStatusText = saving
    ? t("ui.syncing")
    : session.conflict
      ? t("ui.settingsConflict")
      : catalogSyncFailed || (session.result !== null && !session.result.ok)
        ? t("ui.saveError")
        : statusDirty
          ? t("ui.unsavedChanges")
          : session.result?.ok || seasonalSaved
            ? t("ui.synced")
            : t("ui.settingsNotSavedYet")

  const isPrimary = isPrimaryTabId
  const showPreview = isPrimary
  // Miniature uses the 16:9 thumbnail canvas for the preview column/card.
  const previewIsLandscape = editTargetShape !== "portrait"
  // Existing panels stay mounted against a poster shape even in Miniature
  // mode (hidden, never unmounted) so switching back is lossless and
  // byte-identical; the dedicated thumbnail section owns the visual tabs.
  const controlShape: "portrait" | "landscape" = editTargetShape === "landscape" ? "landscape" : "portrait"
  // Miniature mode: poster-only panels stay mounted but inactive, and the
  // compact thumbnail section owns the visual tabs (never dead toggles).
  const thumbnailTarget = editTargetShape === "thumbnail"
  const thumbnailControlsActive = thumbnailTarget && isPrimary

  // Mobile: formato (verticale/orizzontale/miniature) come pillola a sole icone nell'header.
  const formatPill = useNavPill(editTargetShape, "rounded-full nav-pill-glass")
  const FORMAT_ICON = { portrait: RectangleVertical, landscape: RectangleHorizontal, thumbnail: Clapperboard } as const
  const formatLabel = (shape: EditTargetShape) =>
    shape === "portrait" ? t("ui.posterShapePortrait") : shape === "landscape" ? t("ui.posterShapeLandscape") : t("ui.episodeThumbnails")
  const secondaryTabs = SECONDARY_TABS.filter((tab) => tab.id !== "spazio" || showSpaceTab)
  const activeSecondary = secondaryTabs.find((tab) => tab.id === activeTab)
  const MoreIcon = activeSecondary?.icon ?? Ellipsis
  const tabBtn = "relative z-10 flex items-center justify-center gap-1.5 h-11 rounded-full text-[11px] font-semibold transition duration-150 active:scale-95 cursor-pointer touch-manipulation disabled:opacity-40"
  const mobileTabBar = (
    <div className="shrink-0 px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]" data-testid="settings-mobile-tabbar">
      <div className="relative">
        {moreOpen && (
          <div
            ref={moreRef}
            role="menu"
            aria-label={t("ui.settingsGroupSecondary")}
            className="absolute bottom-full right-0 mb-2 min-w-48 rounded-2xl border border-white/10 bg-zinc-950/90 backdrop-blur-2xl p-1.5 shadow-2xl shadow-black/60 animate-fade-scale-in z-30"
          >
            {secondaryTabs.map((tab) => {
              const Icon = tab.icon
              const isActive = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="menuitem"
                  data-testid={`settings-mobile-secondary-${tab.id}`}
                  onClick={() => { setMoreOpen(false); requestTabChange(tab.id) }}
                  className={`w-full flex items-center gap-2.5 min-h-11 px-3 rounded-xl text-xs font-semibold cursor-pointer touch-manipulation ${
                    isActive ? "bg-accent-orange/15 text-white" : "text-zinc-300 hover:bg-white/[0.08]"
                  }`}
                >
                  <Icon className="w-4 h-4 text-accent-orange" aria-hidden="true" />
                  <span>{t(tab.labelKey)}</span>
                </button>
              )
            })}
          </div>
        )}
        <div
          ref={mobileTabPill.ref}
          role="group"
          aria-label={t("ui.settingsTitle")}
          className="relative flex items-center gap-0.5 p-1 rounded-full border border-white/10 bg-zinc-950/70 backdrop-blur-2xl shadow-[0_8px_30px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.08)]"
        >
          {mobileTabPill.pill}
          {primaryTabs.map((tab) => {
            const Icon = tab.icon
            const isActive = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                data-nav-key={tab.id}
                aria-pressed={isActive}
                aria-label={t(tab.labelKey)}
                title={t(tab.labelKey)}
                onClick={() => { setMoreOpen(false); requestTabChange(tab.id) }}
                className={`${tabBtn} ${isActive ? "flex-none px-3 text-white" : "flex-1 min-w-0 text-zinc-400"}`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? "text-accent-orange" : ""}`} aria-hidden="true" />
                {isActive && <span className="truncate max-w-[6.5rem]">{t(tab.labelKey)}</span>}
              </button>
            )
          })}
          <button
            type="button"
            data-nav-key="more"
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            aria-label={t("ui.settingsGroupSecondary")}
            title={t("ui.settingsGroupSecondary")}
            onClick={() => setMoreOpen((v) => !v)}
            className={`${tabBtn} ${activeSecondary ? "flex-none px-3 text-white" : "flex-1 min-w-0 text-zinc-400"}`}
          >
            <MoreIcon className={`w-4 h-4 shrink-0 ${activeSecondary ? "text-accent-orange" : ""}`} aria-hidden="true" />
            {activeSecondary && <span className="truncate max-w-[6.5rem]">{t(activeSecondary.labelKey)}</span>}
          </button>
        </div>
      </div>
    </div>
  )

  const tabsNav = (
    <div className="shrink-0 lg:flex lg:flex-col lg:w-52 lg:border-r lg:border-white/10 lg:overflow-y-auto">
      {/* Selettore nativo: non è più la UI mobile (la barra in basso, vedi
          mobileTabBar) ma resta nascosto agli utenti come hook stabile per i
          test e2e (#mobile-settings-category) — mai raggiungibile da tastiera/AT. */}
      <select
        id="mobile-settings-category"
        aria-hidden="true"
        tabIndex={-1}
        value={activeTab}
        onChange={(e) => requestTabChange(e.target.value as TabId)}
        className="sr-only sm:hidden"
      >
        <optgroup label={t("ui.settingsGroupPrimary")}>
          {primaryTabs.map((tab) => (
            <option key={tab.id} value={tab.id}>{t(tab.labelKey)}</option>
          ))}
        </optgroup>
        <optgroup label={t("ui.settingsGroupSecondary")}>
          {SECONDARY_TABS.filter((tab) => tab.id !== "spazio" || showSpaceTab).map((tab) => (
            <option key={tab.id} value={tab.id}>{t(tab.labelKey)}</option>
          ))}
        </optgroup>
      </select>

      {/* Desktop primary tablist (five equal tabs) */}
      <div
        role="tablist"
        aria-label={t("ui.settingsTitle")}
        className="hidden sm:flex border-b border-white/10 px-3 sm:px-6 bg-white/[0.02] gap-1 overflow-x-auto scrollbar-none lg:flex-col lg:border-b-0 lg:px-2 lg:py-2 lg:bg-transparent lg:overflow-visible"
      >
        {primaryTabs.map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => requestTabChange(tab.id)}
              className={`flex items-center gap-2 py-3 md:[@media(max-height:819px)]:py-2 px-3.5 text-xs sm:text-sm font-semibold border-b-2 transition cursor-pointer shrink-0 whitespace-nowrap lg:w-full lg:py-2 lg:px-3 lg:border-b-0 lg:border-l-2 lg:rounded-r-lg lg:hover:bg-white/5 ${
                isActive
                  ? "border-accent-orange text-accent-orange"
                  : "border-transparent text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t(tab.labelKey)}</span>
            </button>
          )
        })}
      </div>
      {/* Desktop secondary nav (Prefs/Catalogs/Space/Data): compact links, never equal tabs */}
      <div
        aria-label={t("ui.settingsGroupSecondary")}
        className="hidden sm:flex items-center gap-1 px-3 sm:px-6 py-1.5 bg-white/[0.01] border-b border-white/5 lg:flex-col lg:items-stretch lg:px-2 lg:py-2 lg:border-b-0 lg:border-t"
      >
        <span className="text-[10px] uppercase tracking-wide text-zinc-400 font-semibold mr-1">
          {t("ui.settingsGroupSecondary")}
        </span>
        {SECONDARY_TABS.filter((tab) => tab.id !== "spazio" || showSpaceTab).map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`settings-secondary-${tab.id}`}
              aria-pressed={isActive}
              onClick={() => requestTabChange(tab.id)}
              className={`flex items-center gap-1.5 py-1.5 px-2.5 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                isActive
                  ? "bg-white/10 text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-300 hover:bg-white/5"
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{t(tab.labelKey)}</span>
            </button>
          )
        })}
      </div>
      <SettingsSearch
        onPick={requestSearchPick}
        isTabAvailable={(tab) => tab !== "spazio" || showSpaceTab}
        tabLabel={(tab) => {
          const id = resolveSearchTab(tab)
          const def = [...PRIMARY_TABS, ...SECONDARY_TABS].find((x) => x.id === id)
          return def ? t(def.labelKey) : ""
        }}
      />
    </div>
  )

  // Compact format selector: edit target only, plus the existing
  // `ui.formatTargetHint` explanation (display-only, never persisted).
  // 44px touch targets are mobile-only (md:min-h-0 restores the natural
  // desktop height); desktop geometry is otherwise unchanged.
  const formatTargetSelector = (
    <div data-testid="format-target-selector" className="shrink-0 px-2.5 sm:px-6 pt-1 sm:pt-3">
      <div className={TAB_HEADER_CARD_CLASS}>
        {/* flex-wrap: se il gruppo non entra accanto all'etichetta (pannello
            stretto, "Miniature episodi" lungo) va a capo invece di sbordare. */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-1.5 sm:gap-3">
          <span className="font-semibold text-zinc-200 text-xs">{t("ui.formatTarget")}</span>
          <div
            className="flex w-full sm:w-auto sm:max-w-full gap-1 p-1 rounded-xl bg-black/40 border border-white/10"
            role="group"
            aria-label={t("ui.formatTarget")}
          >
            {(["portrait", "landscape", "thumbnail"] as const).map((shape) => (
              <button
                key={shape}
                type="button"
                data-testid={`format-target-${shape}`}
                aria-pressed={editTargetShape === shape}
                onClick={() => requestShapeChange(shape)}
                className={`flex-1 sm:flex-auto min-w-0 min-h-[44px] md:min-h-0 py-1.5 px-1.5 sm:px-3 rounded-lg text-[11px] leading-tight font-semibold transition cursor-pointer touch-manipulation ${
                  editTargetShape === shape
                    ? "bg-white/15 text-foreground shadow-sm"
                    : "text-muted hover:bg-white/5 hover:text-zinc-200"
                }`}
              >
                {shape === "portrait"
                  ? t("ui.posterShapePortrait")
                  : shape === "landscape"
                    ? t("ui.posterShapeLandscape")
                    : t("ui.episodeThumbnails")}
              </button>
            ))}
          </div>
        </div>
        {/* Editing-target explanation (existing key, display-only): it was
            previously withheld to keep the compact header; the hint now
            documents that delivery format and shared data sources never
            change with this selector. Hidden on short desktop heights
            (<820px, same breakpoint as the preview poster budget in
            DefaultsPosterPreview): there the ~2 extra lines would push the
            preview column into scroll at 720p/768p. */}
        <p
          data-testid="format-target-hint"
          className="mt-1 text-[10px] text-muted leading-snug [@media(max-height:699px)]:hidden md:[@media(max-height:819px)]:hidden"
        >
          {t("ui.formatTargetHint")}
        </p>
      </div>
    </div>
  )

  const activeSecondaryDef = SECONDARY_TABS.find((tab) => tab.id === activeTab)
  const ActiveSecondaryIcon = activeSecondaryDef?.icon ?? SlidersHorizontal
  const tabHeaderSlot = (
    <div data-testid="settings-tab-header-slot" className={mobileViewport === true ? "hidden" : "shrink-0"}>
      {mobileViewport === true ? null : isPrimary ? (
        formatTargetSelector
      ) : (
        <div className="px-2.5 sm:px-6 pt-1 sm:pt-3">
          <div data-testid="settings-tab-title" className={`${TAB_HEADER_CARD_CLASS} flex flex-col justify-center gap-1`}>
            <span className="font-semibold text-zinc-200 text-xs flex items-center gap-1.5">
              <ActiveSecondaryIcon className="w-3.5 h-3.5 text-accent-orange shrink-0" />
              {activeSecondaryDef ? t(activeSecondaryDef.labelKey) : ""}
            </span>
            {/* API keys live on this tab: state it at tab level (existing
                keys, no new i18n) so the instance keys are discoverable
                without opening the panel. The keys keep their own Save, as
                the section's scope block explains. */}
            {activeTab === "data" && (
              <span data-testid="settings-data-keys-hint" className="text-[10px] text-muted leading-snug">
                {t("ui.configureKeys")}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )

  // Centered exit-confirm modal: a full-viewport overlay above the whole app
  // (settings shell is z-70/z-80, this overlay is z-100), strongly darkened
  // and pointer-blocking, with the card centered on mobile and desktop.
  // Rendered through the shared Modal (body portal: a sibling of the
  // settings dialog, never a nested dialog). Backdrop clicks never resolve
  // (no silent discard); Escape resolves to continue-editing via the effect
  // above and is ignored while saving. Guarded actions (install/export/
  // import/repeat-setup) share this modal: save runs the action only on ACK
  // (label "Save and continue"), discard closes then runs the action,
  // continue drops the pending action and keeps the edits.
  const pendingIsAction = pendingNav?.kind === "action"
  const pendingSaveFailed = catalogSyncFailed || (session.result !== null && !session.result.ok)
  const pendingDialog = (
    <Modal
      isOpen={pendingNav !== null}
      onClose={dismissPendingNav}
      closeOnEscape={false}
      closeOnBackdrop={false}
      labelledBy="settings-dirty-title"
      describedBy="settings-dirty-desc"
      testId="settings-dirty-dialog"
      overlayClassName="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 bg-black/85 backdrop-blur-md animate-fade-in overflow-y-auto"
      className="max-w-sm w-full p-5 sm:p-6 space-y-3 max-h-[calc(100dvh-2rem)] overflow-y-auto"
    >
      <div>
        <h3 id="settings-dirty-title" className="text-sm sm:text-base font-bold text-zinc-100">
          {t("ui.settingsUnsavedTitle")}
        </h3>
        <p id="settings-dirty-desc" className="text-xs text-zinc-400 leading-relaxed mt-1">
          {t("ui.settingsUnsavedHint")}
        </p>
      </div>
      {saving && (
        <p role="status" className="text-xs text-zinc-300">{t("ui.saving")}</p>
      )}
      {pendingSaveFailed && !saving && (
        <p role="alert" data-testid="settings-dirty-error" className="text-xs text-red-300 font-semibold">
          {t("ui.saveError")}
        </p>
      )}
      {session.conflict && (
        <p role="alert" className="text-[11px] text-red-200/80">{t("ui.settingsConflictHint")}</p>
      )}
      <div className="flex flex-col gap-2 pt-1">
        <button
          type="button"
          data-testid="settings-dirty-save"
          disabled={saving || session.conflict}
          onClick={handlePendingSave}
          className="w-full min-h-[44px] rounded-xl bg-accent-orange hover:bg-accent-orange/90 disabled:opacity-40 text-xs sm:text-sm font-semibold text-white cursor-pointer disabled:cursor-not-allowed touch-manipulation"
        >
          {saving
            ? t("ui.saving")
            : pendingIsAction
              ? t("ui.settingsSaveAndContinue")
              : t("ui.settingsSaveAndClose")}
        </button>
        <button
          ref={continueRef}
          type="button"
          data-testid="settings-dirty-continue"
          disabled={saving}
          onClick={() => resolvePendingNav("keep")}
          className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-xs sm:text-sm font-semibold text-zinc-100 cursor-pointer disabled:cursor-not-allowed touch-manipulation"
        >
          {t("ui.settingsContinueEditing")}
        </button>
        <button
          type="button"
          data-testid="settings-dirty-discard"
          disabled={saving}
          onClick={() => resolvePendingNav("discard")}
          className="w-full min-h-[44px] rounded-xl bg-transparent hover:bg-white/10 disabled:opacity-40 text-xs sm:text-sm font-semibold text-zinc-400 hover:text-zinc-100 border border-white/10 cursor-pointer disabled:cursor-not-allowed touch-manipulation"
        >
          {t("ui.settingsExitWithoutSaving")}
        </button>
      </div>
    </Modal>
  )

  const conflictBanner = session.conflict ? (
    <div role="alert" data-testid="settings-conflict" className="mx-3 sm:mx-6 mt-2 rounded-xl border border-red-400/30 bg-red-950/30 p-3 space-y-2">
      <p className="text-xs text-red-200 font-semibold">{t("ui.settingsConflict")}</p>
      <p className="text-[11px] text-red-200/80">{t("ui.settingsConflictHint")}</p>
      <button
        type="button"
        data-testid="settings-conflict-discard"
        disabled={saving}
        onClick={() => {
          session.discard()
          resetSeasonalDraft()
        }}
        className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-xs font-semibold text-zinc-100 cursor-pointer disabled:cursor-not-allowed"
      >
        {t("ui.settingsDiscardAndReload")}
      </button>
    </div>
  ) : null

  const footer = (
    <div className="settings-dialog-footer border-t border-white/10 bg-[#0d0d10]/95 backdrop-blur-md px-4 sm:px-6 py-2 sm:py-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] md:[@media(max-height:819px)]:py-2 md:[@media(max-height:819px)]:pb-2 flex items-center justify-between gap-3 shrink-0">
      <div className="flex flex-col min-w-0 text-left">
        <p role="status" data-testid="settings-save-status" className="text-xs text-zinc-400 select-none truncate">
          {syncStatusText}
        </p>
        <div className="self-start sm:mt-1 flex items-center gap-2 min-w-0">
          <button
            type="button"
            data-testid="settings-reset-all"
            disabled={saving}
            onClick={() => {
              session.resetToFactory()
              toast.info(t("ui.settingsResetAllStaged"))
            }}
            title={t("ui.settingsResetAllHint")}
            className="shrink-0 min-h-[36px] sm:min-h-0 px-2.5 py-1 sm:py-0 rounded-lg border border-white/15 text-[11px] font-semibold text-zinc-300 hover:text-zinc-100 hover:bg-white/[0.06] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed touch-manipulation"
          >
            {t("ui.settingsResetAll")}
          </button>
          <p data-testid="settings-reset-all-hint" className="hidden sm:block min-w-0 text-[10px] text-zinc-400 leading-snug">
            {t("ui.settingsResetAllHint")}
          </p>
        </div>
      </div>
      <div className="flex items-center justify-end gap-2.5 shrink-0">
        <button
          type="button"
          data-testid="settings-save"
          disabled={saveDisabled}
          onClick={handleSave}
          className="flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] h-11 rounded-xl text-xs sm:text-sm font-semibold bg-accent-orange hover:bg-accent-orange/90 disabled:bg-white/[0.08] disabled:hover:bg-white/[0.08] disabled:text-zinc-500 disabled:shadow-none text-white shadow-lg shadow-accent-orange/25 active:scale-95 transition cursor-pointer disabled:cursor-not-allowed touch-manipulation"
        >
          <span>{saving ? t("ui.saving") : t("ui.settingsSaveChanges")}</span>
        </button>
      </div>
    </div>
  )

  // Staged controls + preview: every defaults-backed edit below writes the
  // local session only — no PUT, no localStorage, no live outer mutation
  // until the single global Save.
  // Mobile (user-authorized floating design): NO reserved preview section —
  // the controls own the full body height (the only scroller) and the real
  // global preview floats as a corner-snapped mini overlay (draggable,
  // minimizable, tap-to-zoom) bounded inside this relative container, i.e.
  // below header/nav/format and above the footer. Desktop keeps the static
  // preview column. One mounted DefaultsPosterPreview owner in both modes
  // (floating/static flips by prop on resize: no unmount, no refetch).
  // On desktop the grid row is bounded (`minmax(0,1fr)`) so both columns
  // scroll independently inside the dialog body (preview: poster-first
  // compact layout with the search directly below; controls: existing scroller).
  // DOM order is preview-then-controls with matching desktop grid placement
  // (preview col 2, controls col 1), so keyboard/AT order always matches
  // the visual order — no flex-order swaps.
  const stagedPrimary = (
    <PresetStagingContext.Provider value={presetStaging}>
    <PosterEditorValueOverride value={session.value}>
      <div data-testid="settings-body" className={`relative flex-1 min-h-0 ${showPreview && mobileViewport !== true ? (previewIsLandscape ? "flex flex-col md:grid md:grid-cols-[minmax(0,1fr)_minmax(300px,40%)] md:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(360px,44%)]" : "flex flex-col md:grid md:grid-cols-[minmax(0,1fr)_minmax(220px,32%)] md:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(280px,38%)]") : "flex flex-col"}`}>
        {showPreview && (
          <FloatingPreview
            corner={floatingPref.corner}
            onCornerChange={(corner) => updateFloatingPref({ corner })}
            size={floatingPref.size}
            landscape={previewIsLandscape}
            dragEnabled={mobileViewport === true}
          >
            <DefaultsPosterPreview
              floating={mobileViewport === true}
              floatingSize={floatingPref.size}
              onFloatingSizeChange={(size) => updateFloatingPref({ size })}
              suspended={pendingNav !== null}
              previewShape={editTargetShape}
              demoMedia={previewDemoMedia}
              onDemoMediaChange={setPreviewDemoMedia}
              previewFamily={previewFamily}
              onPreviewFamilyChange={setPreviewFamily}
            />
          </FloatingPreview>
        )}
        <div className="min-w-0 min-h-0 flex-1 overflow-y-auto p-3 sm:p-6 space-y-3 sm:space-y-4 md:col-start-1 md:row-start-1 max-md:[overflow-anchor:none] before:block before:h-[var(--float-pad-top,0px)] after:block after:h-[var(--float-pad-bottom,0px)]" data-testid="settings-controls" data-scroll="settings-controls">
          <PresetsPanel shape={controlShape} demoMedia={previewDemoMedia} active={activeTab === "preset" && !thumbnailTarget} />
          <PosterBaseDefaults active={activeTab === "poster" && !thumbnailTarget} />
          <PosterTextDefaults active={activeTab === "poster" && !thumbnailTarget} />
          <PosterLogoDefaults active={activeTab === "poster" && !thumbnailTarget} />
          <BadgeDefaultsSection
            active={activeTab === "information" && !thumbnailTarget}
            shape={controlShape}
            mode="information"
            testStaged
            testDirty={session.dirty}
            onPreviewFamilyChange={setPreviewFamily}
            presetsEnabled={false}
          />
          <BadgeDefaultsSection
            active={activeTab === "badge" && !thumbnailTarget}
            shape={controlShape}
            mode="appearance"
            testStaged
            testDirty={session.dirty}
            previewFamily={previewFamily}
            onPreviewFamilyChange={setPreviewFamily}
            presetsEnabled={false}
          />
          <TagsNetworksSection active={activeTab === "tags" && !thumbnailTarget} />
          <TransformPanel
            active={activeTab === "transform" && !thumbnailTarget}
            previewShape={controlShape}
            onPreviewShapeChange={requestShapeChange}
            onPreviewFamilyChange={setPreviewFamily}
            demoMedia={previewDemoMedia}
            previewFamily={previewFamily}
            geometryOnly
          />
          <PositionPanel
            active={activeTab === "position" && !thumbnailTarget}
            previewShape={controlShape}
            onPreviewShapeChange={requestShapeChange}
            onPreviewFamilyChange={setPreviewFamily}
            demoMedia={previewDemoMedia}
            previewFamily={previewFamily}
            element={null}
            geometryOnly
          />
          <ThumbnailSettingsSection active={thumbnailControlsActive} />
          <PrefsPanel active={activeTab === "prefs"} />
          <div
            role="tabpanel"
            aria-label={t("ui.catalogsTitle")}
            className={`space-y-3.5 text-xs ${activeTab === "catalogs" ? "block animate-tab-fade-in" : "hidden"}`}
          >
            <HideUnreleasedToggle
              value={hideUnreleasedDraft ?? hideUnreleasedSaved}
              onChange={(v) => { setHideUnreleasedDraft(v); setSeasonalSaved(false) }}
            />
            <SeasonalKeywordsSection
              key={seasonalResetNonce}
              staged
              onStagedChange={handleSeasonalStagedChange}
            />
            <div className="px-4 py-3">
              {/* Opens the catalog manager (single owner: CataloghiView); the
                  visible label stays `ui.priorityNames`, the accessible name
                  states the destination with existing keys (no new i18n). */}
              <button
                type="button"
                data-testid="settings-open-catalog-manager"
                aria-label={`${t("ui.priorityNames")} — ${t("ui.catalogsTitle")}`}
                title={t("ui.catalogsTitle")}
                onClick={() => requestAction(() => {
                  doClose()
                  router.push("cataloghi")
                })}
                className="flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 text-xs sm:text-sm font-semibold text-zinc-100 transition active:scale-95 cursor-pointer touch-manipulation"
              >
                {t("ui.priorityNames")} — {t("ui.catalogsTitle")}
              </button>
              <p className="text-[11px] text-zinc-400 leading-relaxed mt-1.5">{t("ui.priorityNamesHint")}</p>
            </div>
          </div>
          {showSpaceTab && (
            <div
              role="tabpanel"
              aria-label={t("ui.settingsTabSpace")}
              className={`space-y-3.5 text-xs ${activeTab === "spazio" ? "block animate-tab-fade-in" : "hidden"}`}
            >
              <UserSpaceSection />
              <UserKeysSection />
              <TraktAccountSection active={activeTab === "spazio"} onRequestExternalAction={requestAction} />
            </div>
          )}
          <SecurityPanel active={activeTab === "security"} multiUserOn={multiUserOn} />
          <DataPanel
            active={activeTab === "data"}
            exportData={exportData}
            importData={importData}
            setSettingsOpen={setSettingsOpen}
            requestAction={requestAction}
            afterBackup={
              /* API keys sit between Backup and Diagnostics inside DataPanel;
                 the tabpanel role stays owned solely by DataPanel (one
                 tabpanel per tab). ApiKeysSection renders its own labelled
                 <section>. Testid and spacing classes are preserved. */
              <div data-testid="settings-data-keys" className="space-y-3.5 text-xs">
                <ApiKeysSection multiUser={multiUserOn} />
              </div>
            }
          />
        </div>
      </div>
    </PosterEditorValueOverride>
    </PresetStagingContext.Provider>
  )

  const isMobileLayout = mobileViewport === true
  const mobileHeader = (
    <div className="sticky top-0 z-20 bg-surface/95 backdrop-blur-2xl flex items-center gap-2 px-2 py-1 border-b border-white/10 shadow-lg shadow-black/20 shrink-0">
      <button
        type="button"
        aria-label={t("ui.back")}
        title={t("ui.back")}
        disabled={saving}
        onClick={requestClose}
        className="shrink-0 rounded-full bg-white/[0.08] border border-white/10 text-zinc-200 hover:text-white active:scale-90 transition duration-150 min-h-[44px] min-w-[44px] inline-flex items-center justify-center touch-manipulation cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <ChevronLeft className="w-5 h-5" aria-hidden="true" />
      </button>
      <h2 id="settings-dialog-title" className="min-w-0 flex-1 text-sm font-bold text-zinc-100 flex items-center gap-2">
        <SlidersHorizontal className="w-4 h-4 shrink-0 text-accent-orange" aria-hidden="true" />
        <span className="truncate">{t("ui.settingsGlobalTitle") || t("ui.settingsTitle")}</span>
      </h2>
      {isPrimary && (
        <div
          data-testid="format-target-selector"
          ref={formatPill.ref}
          role="group"
          aria-label={t("ui.formatTarget")}
          className="relative shrink-0 flex items-center gap-0.5 p-1 rounded-full border border-white/10 bg-zinc-950/70"
        >
          {formatPill.pill}
          {(["portrait", "landscape", "thumbnail"] as const).map((shape) => {
            const Icon = FORMAT_ICON[shape]
            const active = editTargetShape === shape
            return (
              <button
                key={shape}
                type="button"
                data-testid={`format-target-${shape}`}
                data-nav-key={shape}
                aria-pressed={active}
                aria-label={formatLabel(shape)}
                title={formatLabel(shape)}
                onClick={() => requestShapeChange(shape)}
                className={`relative z-10 min-h-[40px] min-w-[40px] rounded-full inline-flex items-center justify-center transition duration-150 active:scale-90 cursor-pointer touch-manipulation ${active ? "text-white" : "text-zinc-400"}`}
              >
                <Icon className={`w-4 h-4 ${active ? "text-accent-orange" : ""}`} aria-hidden="true" />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )

  // Single responsive owner: one mount for mobile + desktop (no CSS-hidden
  // twins), so the session, tab and format state survive resize.
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-dialog-title"
      // While the exit-confirm modal is open the settings shell underneath
      // is inert and hidden from assistive tech: the portalled modal is a
      // DOM sibling (never a nested dialog) and the sole active dialog.
      aria-hidden={pendingNav !== null ? true : undefined}
      inert={pendingNav !== null}
      className={isMobileLayout
        ? "fixed inset-0 z-[70] bg-background flex flex-col animate-fade-scale-in"
        : "fixed inset-0 z-[80] flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-md animate-fade-in"}
      onClick={isMobileLayout ? undefined : requestClose}
    >
      <div
        ref={settingsRef}
        tabIndex={-1}
        style={isMobileLayout ? undefined : originStyle}
        className={isMobileLayout
          ? "settings-panel flex flex-col h-full min-h-0 w-full max-w-lg mx-auto overflow-hidden"
          : "settings-panel settings-dialog-panel relative outline-none w-full max-w-5xl lg:max-w-7xl 2xl:max-w-[88rem] h-[88dvh] max-h-[88dvh] flex flex-col rounded-2xl border border-white/10 bg-[#121216] shadow-2xl shadow-black/90 select-text animate-modal-panel-in overflow-hidden my-auto"}
        onClick={isMobileLayout ? undefined : (e) => e.stopPropagation()}
      >
        {isMobileLayout ? (
          <>
            {mobileHeader}
            {/* Compact mobile scope line: global scope + active edit format in
                one row under the header (icon-only format pill carries no
                visible label). Primary tabs only, where the format applies. */}
            {isPrimary && (
              <div
                data-testid="settings-mobile-scope"
                className="shrink-0 px-3 pt-1.5 pb-1 border-b border-white/[0.06]"
              >
                <p className="text-[11px] text-zinc-400 leading-snug">
                  <span className="[@media(max-height:699px)]:hidden">{t("ui.settingsGlobalDesc")}{" "}</span>
                  <span className="font-semibold text-zinc-200">
                    {t("ui.formatTarget")}: {formatLabel(editTargetShape)}
                  </span>
                </p>
              </div>
            )}
          </>
        ) : (
          <div className="settings-dialog-header flex items-center justify-between px-4 sm:px-6 py-4 border-b border-white/10 bg-[#141418] shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-accent-orange/15 text-accent-orange border border-accent-orange/25">
                <SlidersHorizontal className="w-4 h-4" />
              </div>
              <div>
                <h3 id="settings-dialog-title" className="text-sm sm:text-base font-bold text-zinc-100 flex items-center gap-1.5">
                  <span>{t("ui.settingsGlobalTitle") || t("ui.settingsTitle")}</span>
                </h3>
                <p
                  data-testid="settings-global-desc"
                  className="mt-0.5 text-[11px] text-zinc-400 leading-snug [@media(max-height:699px)]:hidden md:[@media(max-height:819px)]:hidden"
                >
                  {t("ui.settingsGlobalDesc")}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label={t("ui.close")}
              disabled={saving}
              onClick={requestClose}
              className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition active:scale-90 cursor-pointer min-w-[36px] min-h-[36px] flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Da lg la navigazione è una colonna laterale; sotto resta in alto. */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {tabsNav}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col">
            {tabHeaderSlot}
            {conflictBanner}
            {stagedPrimary}
          </div>
        </div>
        {isMobileLayout && mobileTabBar}
        {pendingDialog}
        {footer}
      </div>
    </div>
  )
}
