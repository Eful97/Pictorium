"use client"

import { requestCatalogReorder } from "@/components/catalogs/reorder-request"
import { useState, useEffect, useRef, useCallback, useMemo, type ReactNode } from "react"
import { toast } from "sonner"
import { useT } from "@/lib/contexts/TranslationContext"
import { PosterEditorValueOverride, usePosterEditor, type EditTargetShape } from "@/lib/contexts/PosterEditorContext"
import { useSettingsSession } from "@/components/settings/useSettingsSession"
import { consumeModalOrigin } from "@/lib/modal-origin"
import { UserKeysSection } from "@/components/UserKeysSection"
import { UserSpaceSection } from "@/components/UserSpaceSection"
import { TraktAccountSection } from "@/components/TraktAccountSection"
import { DataPanel } from "@/components/settings/DataPanel"
import { SecurityPanel } from "@/components/settings/SecurityPanel"
import { ApiKeysSection } from "@/components/settings/ApiKeysSection"
import { SettingsSearch } from "@/components/settings/SettingsSearch"
import { PresetsPanel } from "@/components/settings/PresetsPanel"
import { ThumbnailPages } from "@/components/settings/ThumbnailPages"
import {
  SeasonalKeywordsSection,
  type SeasonalKeywordsDraft,
} from "@/components/SeasonalKeywordsSection"
import { PresetStagingContext, enqueuePresetOp, flushPresetOps, type PresetOp, type PresetStaging } from "@/lib/preset-staging"
import { isMultiUserServer } from "@/lib/guest-guard"
import { currentPathUuid } from "@/lib/user-token"
import { consumeSettingsPage } from "@/lib/settings-request"
import { revealSetting } from "@/lib/reveal-setting"
import { Toggle } from "@/components/Toggle"
import { GenrePage, GenreSwitch } from "@/components/settings/GenrePage"
import { LabelsPage, LabelsSwitch } from "@/components/settings/LabelsPage"
import { NetworkPage, NetworkSwitch } from "@/components/settings/NetworkPage"
import { QualityPage } from "@/components/settings/QualityPage"
import { ImagePage } from "@/components/settings/ImagePage"
import { LayoutPage } from "@/components/settings/LayoutPage"
import { TitlePage } from "@/components/settings/TitlePage"
import { RankingPage, RankingSwitch } from "@/components/settings/RankingPage"
import { RatingsPage } from "@/components/settings/RatingsPage"
import type { PaintedPart } from "@/components/settings/usePaintedPlacement"
import { SettingsShell } from "@/components/settings/SettingsShell"
import { AppearancePage, EpisodesPage, LanguagePage, RotationPage } from "@/components/settings/GeneralPrefs"
import { Group, Row, SOFT_BUTTON } from "@/components/settings/SettingsRows"
import { isGeneralPage, isThumbnailPage, pageFamily, pageOfPart, type SettingsPage } from "@/lib/settings-pages"
import { DefaultsPosterPreview } from "@/components/settings/DefaultsPosterPreview"
import { Modal } from "@/components/ui/Modal"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { usePreviewSample } from "@/components/settings/usePreviewSample"
import { usePSelector } from "@/lib/context"
import { usePreviewDemoMedia } from "@/lib/defaults-preview-media"
import type { BackupExportOptions, BackupImportOptions } from "@/lib/useMappingsStore"

const DATA_PAGES = ["keys", "backup", "status"] as const

/** Ordered keyword-list equality (draft vs live) for staged dirtiness. */
function sameKeywordList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

interface Props {
  setSettingsOpen: (v: boolean) => void
  exportData: (opts?: BackupExportOptions) => void
  importData: (opts?: BackupImportOptions) => void
}

/** Parts of the poster that can be turned off as a whole. */
const PART_SWITCHES: Partial<Record<SettingsPage, (props: { shape: "portrait" | "landscape" }) => ReactNode>> = {
  ranking: RankingSwitch,
  labels: LabelsSwitch,
  genre: GenreSwitch,
  network: NetworkSwitch,
}

/** Part of the poster each page is about: the stage shows a title that has it. */
const PAGE_SAMPLE: Partial<Record<SettingsPage, DefaultsPreviewFamily>> = {
  image: "gradient",
  title: "logo",
  ranking: "rank",
  labels: "extra",
  genre: "genre",
  ratings: "ratings",
  quality: "quality",
  network: "logo",
}

export function SettingsPanel({ setSettingsOpen, exportData, importData }: Props) {
  const { t } = useT()
  // Single shared draft session: the ONLY owner of staged settings state.
  // One instance per panel mount — AppShell mounts a single responsive panel,
  // so the session survives tab/format changes and responsive resize.
  const session = useSettingsSession()
  // Settings edit target (Verticale/Orizzontale/Miniature): preview-only,
  // owned by the editor context so it survives tab switches/panel remounts
  // and never touches the persisted delivery format.
  const { editTargetShape, setEditTargetShape } = usePosterEditor()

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
  // Staged preset-library operations (preset page): queued here, flushed on Save.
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

  // Fresh open lands on Preset (or on the thumbnails, when that is the format
  // being edited); a requested page wins at mount and through the effect below.
  const [requestedPage] = useState(consumeSettingsPage)
  const [page, setPage] = useState<SettingsPage>(requestedPage ?? (editTargetShape === "thumbnail" ? "thumbnails" : "preset"))
  const [pageListOpen, setPageListOpen] = useState(false)
  // Shown under the page names of the general section; null = not known (yet).
  const [savedKeys, setSavedKeys] = useState<number | null>(null)
  const [hasPin, setHasPin] = useState<boolean | null>(null)
  useEffect(() => {
    const requested = consumeSettingsPage() ?? requestedPage
    if (!requested) return
    setPage(requested)
    // A link to a part of the poster needs a poster format: the thumbnails have their own pages.
    if (editTargetShape === "thumbnail" && !isGeneralPage(requested)) setEditTargetShape("portrait")
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount only
  }, [])
  // The opening button is not the origin of the dialogs opened from here.
  useEffect(() => { consumeModalOrigin() }, [])
  // Preview-only editing family + demo title: never persisted.
  const controlShape: "portrait" | "landscape" = editTargetShape === "landscape" ? "landscape" : "portrait"
  const [previewFamily, setPreviewFamily] = usePreviewSample(controlShape)
  const [painted, setPainted] = useState<PaintedPart>({ layout: null, frame: null })
  const currentUserId = usePSelector((v) => v.currentUserId)
  // Agreed Settings -> Catalogs entry: same seasonal keywords section plus a
  // guarded link to the catalog manager (single owner stays CataloghiView).
  const router = usePSelector((v) => v.router)
  const [previewDemoMedia, setPreviewDemoMedia] = usePreviewDemoMedia(currentUserId)
  // Free navigation: page/shape moves never prompt and never discard.
  // The shared staged session preserves edits across pages/formats.
  // Only close paths (X/backdrop/Escape/external) and guarded
  // actions (install/export/import/repeat-setup) go through the dialog.
  const [pendingNav, setPendingNav] = useState<
    | { kind: "close" }
    | { kind: "action"; run: () => void }
    | null
  >(null)

  const doClose = () => setSettingsOpen(false)

  // Search result: the control to bring into view once its page has rendered.
  const [revealLabel, setRevealLabel] = useState<string | null>(null)
  // Every page starts from the top (a search result then moves to its control).
  useEffect(() => {
    settingsRef.current?.querySelector('[data-testid="settings-body"]')?.scrollTo?.(0, 0)
  }, [page])
  useEffect(() => {
    if (revealLabel === null) return
    const body = settingsRef.current?.querySelector<HTMLElement>('[data-testid="settings-body"]')
    if (body) revealSetting(body, revealLabel)
    setRevealLabel(null)
  }, [revealLabel])
  // The page shown when coming back to each section.
  const lastPosterPageRef = useRef<SettingsPage>("preset")
  const lastGeneralPageRef = useRef<SettingsPage>("language")
  if (isGeneralPage(page)) lastGeneralPageRef.current = page
  else if (!isThumbnailPage(page)) lastPosterPageRef.current = page
  const openPage = (next: SettingsPage) => {
    setPage(next)
    setPageListOpen(false)
    // Each part opens on the kind of title it is about.
    const part = next === "layout" ? (previewFamily === "extra" ? "extra" : "rank") : PAGE_SAMPLE[next]
    if (part) setPreviewFamily(part)
    if (isThumbnailPage(next)) setEditTargetShape("thumbnail")
    else if (!isGeneralPage(next) && editTargetShape === "thumbnail") setEditTargetShape("portrait")
  }
  const openSection = (section: "poster" | "general") => {
    if (section === "general") {
      setPage(lastGeneralPageRef.current)
      setPageListOpen(true)
    } else openPage(editTargetShape === "thumbnail" ? "thumbnails" : lastPosterPageRef.current)
  }
  const openShape = (shape: EditTargetShape) => {
    setEditTargetShape(shape)
    if (shape === "thumbnail") setPage("thumbnails")
    else if (isThumbnailPage(page)) setPage(lastPosterPageRef.current)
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
    if (!focusCapturedRef.current) {
      prevActiveRef.current = document.activeElement as HTMLElement | null
      focusCapturedRef.current = true
    }
    const panel = settingsRef.current
    if (!panel) return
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
    // While the exit-confirm modal owns focus, never steal it back to the
    // shell underneath (its safe-continue default keeps initial focus).
    // The close button is drawn once per screen size: only one can be focused.
    if (!pendingNav && !panel.contains(document.activeElement)) {
      Array.from(panel.querySelectorAll<HTMLElement>("[data-settings-close]")).find(isVisible)?.focus()
    }
    const handleTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return
      // An open sheet is modal: the browser keeps the focus inside it.
      if (pendingNav || panel.querySelector("dialog[open]")) return
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => {
        if (!isVisible(el) || el.closest("dialog:not([open])")) return false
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
  }, [pendingNav])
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
  // Single-user: the Space page is not rendered, so deep links to it (onboarding,
  // Trakt connect, UUID shortcut) fall through to the API keys instead of an empty page.
  useEffect(() => {
    if (multiUserOn === null || showSpaceTab) return
    if (page === "space") setPage("keys")
  }, [multiUserOn, showSpaceTab, page])
  // Multi-user: the keys belong to each space, so the instance keys page is gone.
  const showKeysPage = multiUserOn !== true
  useEffect(() => {
    if (!showKeysPage && page === "keys") setPage("space")
  }, [showKeysPage, page])

  useEffect(() => {
    isMultiUserServer().then(
      (v) => setMultiUserOn(v),
      () => setMultiUserOn(false),
    )
    setSpacePathUuid(currentPathUuid())
    const onSpaceTab = () => {
      setPage("space")
      setPageListOpen(false)
    }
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

  // Nothing to report: the Save button already says it. On a phone the section button takes this room.
  const statusQuiet = !saving && !session.conflict && !catalogSyncFailed && session.result?.ok !== false
    && (statusDirty || !(session.result?.ok || seasonalSaved))

  // The poster pages need a poster shape even while the thumbnails are being edited.
  const thumbnailTarget = editTargetShape === "thumbnail"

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
      className="w-full p-5 sm:p-6 space-y-3 max-h-[calc(100dvh-2rem)] overflow-y-auto max-w-[400px] !rounded-[22px] !border-0 !bg-surface"
    >
      <div>
        <h3 id="settings-dirty-title" className="text-lg font-semibold text-foreground">
          {t("ui.settingsUnsavedTitle")}
        </h3>
        <p id="settings-dirty-desc" className="mt-1 text-sm leading-relaxed text-muted">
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
      <div className="grid grid-cols-2 gap-2 pt-3">
        <button
          type="button"
          data-testid="settings-dirty-save"
          disabled={saving || session.conflict}
          onClick={handlePendingSave}
          className="col-span-2 min-h-12 !rounded-xl px-4 text-sm font-semibold cursor-pointer transition disabled:cursor-not-allowed disabled:opacity-40 bg-accent-orange-strong text-white"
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
          className="min-h-11 !rounded-xl px-2 py-2 text-[13px] font-medium leading-tight cursor-pointer transition disabled:cursor-not-allowed disabled:opacity-40 bg-surface2 text-foreground hover:bg-foreground/15"
        >
          {t("ui.settingsContinueEditing")}
        </button>
        <button
          type="button"
          data-testid="settings-dirty-discard"
          disabled={saving}
          onClick={() => resolvePendingNav("discard")}
          className="min-h-11 !rounded-xl px-2 py-2 text-[13px] font-medium leading-tight cursor-pointer transition disabled:cursor-not-allowed disabled:opacity-40 bg-surface2 text-foreground hover:bg-foreground/15"
        >
          {t("ui.settingsExitWithoutSaving")}
        </button>
      </div>
    </Modal>
  )

  // Preset, catalogs, space, security and data stay mounted while hidden: they
  // hold drafts and requests that must survive a page change.
  const dataPage = DATA_PAGES.find((p) => p === page)
  const openCatalogManager = () => requestAction(() => {
    doClose()
    requestCatalogReorder()
    router.push("cataloghi")
  })
  const stageHideUnreleased = (v: boolean) => {
    setHideUnreleasedDraft(v)
    setSeasonalSaved(false)
  }
  // Pages that measure the poster on screen need its sample title too.
  const measuredProps = { shape: controlShape, onPreviewFamilyChange: setPreviewFamily, demoMedia: previewDemoMedia, previewFamily, painted }
  const partProps = { shape: controlShape, onPreviewFamilyChange: setPreviewFamily, onOpenLayout: () => openPage("layout"), painted }
  const sections = (
    <>
      <PresetsPanel shape={controlShape} demoMedia={previewDemoMedia} active={page === "preset" && !thumbnailTarget} />
      {isThumbnailPage(page) && <ThumbnailPages page={page} onOpenLayout={() => openPage("thumbnails")} />}
      {page === "layout" && !thumbnailTarget && <LayoutPage shape={controlShape} previewFamily={previewFamily} onPreviewFamilyChange={setPreviewFamily} />}
      {page === "image" && !thumbnailTarget && <ImagePage {...partProps} />}
      {page === "title" && !thumbnailTarget && <TitlePage {...partProps} />}
      {page === "ranking" && !thumbnailTarget && <RankingPage {...partProps} />}
      {page === "labels" && !thumbnailTarget && <LabelsPage {...partProps} />}
      {page === "genre" && !thumbnailTarget && <GenrePage {...partProps} />}
      {page === "ratings" && !thumbnailTarget && <RatingsPage {...measuredProps} {...partProps} dirty={session.dirty} />}
      {page === "quality" && !thumbnailTarget && <QualityPage {...measuredProps} {...partProps} />}
      {page === "network" && !thumbnailTarget && <NetworkPage {...measuredProps} />}
      {page === "language" && <div><LanguagePage /></div>}
      {page === "episodes" && <div><EpisodesPage /></div>}
      {page === "rotation" && <RotationPage />}
      {page === "appearance" && <AppearancePage />}
      <div
        className={`space-y-3.5 text-xs ${page === "catalogs" ? "block animate-tab-fade-in" : "hidden"}`}
      >
          <Group>
            <Row label={t("ui.reorder")} hint={t("ui.reorderHint")}>
              <button
                type="button"
                data-testid="settings-open-catalog-order"
                aria-label={`${t("ui.settingsOpen")}: ${t("ui.reorder")}`}
                onClick={openCatalogManager}
                className={SOFT_BUTTON}
              >
                {t("ui.settingsOpen")}
              </button>
            </Row>
            <Row label={t("ui.hideUnreleasedMovies")} hint={t("ui.hideUnreleasedMoviesHint")}>
              <Toggle value={hideUnreleasedDraft ?? hideUnreleasedSaved} onChange={stageHideUnreleased} label={t("ui.hideUnreleasedMovies")} />
            </Row>
          </Group>
        <SeasonalKeywordsSection
          key={seasonalResetNonce}
          staged
          onStagedChange={handleSeasonalStagedChange}
        />
      </div>
      {showSpaceTab && (
        <div
          className={`space-y-3.5 text-xs ${page === "space" ? "block animate-tab-fade-in" : "hidden"}`}
        >
          <UserSpaceSection />
          <UserKeysSection />
          <TraktAccountSection active={page === "space"} onRequestExternalAction={requestAction} />
        </div>
      )}
      <SecurityPanel active={page === "security"} multiUserOn={multiUserOn} onPinStatus={setHasPin} />
      <DataPanel
        active={dataPage !== undefined}
        part={dataPage}
        exportData={exportData}
        importData={importData}
        setSettingsOpen={setSettingsOpen}
        requestAction={requestAction}
        afterBackup={
          <div data-testid="settings-data-keys" className="space-y-3.5 text-xs">
            <ApiKeysSection multiUser={multiUserOn} onSavedCount={setSavedKeys} />
          </div>
        }
      />
    </>
  )

  const PartSwitch = PART_SWITCHES[page]
  const discardDraft = () => {
    session.discard()
    resetSeasonalDraft()
  }
  const unsaved = statusDirty || saving || pendingSaveFailed
  return (
    <PresetStagingContext.Provider value={presetStaging}>
    <PosterEditorValueOverride value={session.value}>
      <SettingsShell
        panelRef={settingsRef}
        covered={pendingNav !== null}
        page={page}
        listOpen={pageListOpen}
        onPage={openPage}
        onSection={openSection}
        onBackToList={() => setPageListOpen(true)}
        shape={editTargetShape}
        onShape={openShape}
        showSpace={showSpaceTab}
        showKeys={showKeysPage}
        summary={{
          catalogs: t("ui.settingsSumCatalogs"),
          space: `${t("ui.userUnlockPasswordLabel")}, Trakt`,
          keys: savedKeys === null ? undefined : t("ui.settingsSumKeys", { n: savedKeys }),
          backup: t("ui.settingsSumBackup"),
          security: hasPin === null ? undefined : t(hasPin ? "ui.pinActive" : "ui.pinNotConfigured"),
          status: t("ui.settingsSumStatus"),
        }}
        titleAction={PartSwitch && <PartSwitch shape={controlShape} />}
        saving={saving}
        onClose={requestClose}
        onReset={() => {
          session.resetToFactory()
          toast.info(t("ui.settingsResetAllStaged"))
        }}
        search={
          <SettingsSearch
            onPick={(target, label) => {
              openPage(target)
              setRevealLabel(label)
            }}
            isPageAvailable={(target) => (target !== "space" || showSpaceTab) && (target !== "keys" || showKeysPage)}
          />
        }
        stage={
          <DefaultsPosterPreview
            stagePart={{
              family: pageFamily(page),
              onPick: (part) => openPage(pageOfPart(part, editTargetShape === "thumbnail")),
              onPainted: setPainted,
            }}
            suspended={pendingNav !== null}
            previewShape={editTargetShape}
            demoMedia={previewDemoMedia}
            onDemoMediaChange={setPreviewDemoMedia}
            previewFamily={previewFamily}
            onPreviewFamilyChange={setPreviewFamily}
          />
        }
        banner={session.conflict ? (
          <div role="alert" data-testid="settings-conflict" className="mx-[18px] mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-surface2 px-4 py-3 lg:mx-7">
            <p className="min-w-0 flex-1 basis-56 text-[13px] leading-snug text-muted">
              <b className="block font-semibold text-foreground">{t("ui.settingsConflict")}</b>
              {t("ui.settingsConflictHint")}
            </p>
            <button
              type="button"
              data-testid="settings-conflict-discard"
              disabled={saving}
              onClick={discardDraft}
              className="min-h-10 cursor-pointer rounded-[10px] bg-surface px-3.5 text-[13px] font-semibold text-foreground disabled:opacity-40"
            >
              {t("ui.settingsDiscardAndReload")}
            </button>
          </div>
        ) : null}
        footer={(sectionPicker) => (
          <div data-testid="settings-save-bar" className="settings-save-bar flex shrink-0 items-center justify-between gap-3 border-t border-border px-[18px] py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] lg:px-7">
            {sectionPicker}
            <p role="status" data-testid="settings-save-status" data-quiet={statusQuiet || undefined} className={`settings-save-status min-w-0 truncate text-[13px] ${pendingSaveFailed && !saving ? "font-semibold text-danger" : "text-muted"}`}>
              {syncStatusText}
            </p>
            <div className="ms-auto flex shrink-0 items-center gap-1">
              {unsaved && <button
                type="button"
                data-testid="settings-discard"
                disabled={saving}
                onClick={discardDraft}
                className="min-h-9 cursor-pointer rounded-lg px-3 text-[13px] font-medium text-foreground hover:bg-surface2 disabled:opacity-40 max-md:min-h-11"
              >
                {t("ui.cancel")}
              </button>}
              <button
                type="button"
                data-testid="settings-save"
                disabled={saveDisabled}
                onClick={handleSave}
                className="min-h-9 cursor-pointer rounded-lg bg-accent-orange-strong px-4 text-[13px] font-semibold text-white transition active:scale-95 disabled:cursor-not-allowed disabled:bg-surface2 disabled:text-muted max-md:min-h-11"
              >
                {t(saving ? "ui.saving" : "ui.save")}
              </button>
            </div>
          </div>
        )}
        dialog={pendingDialog}
      >
        <div data-testid="settings-controls" className="space-y-3.5">{sections}</div>
      </SettingsShell>
    </PosterEditorValueOverride>
    </PresetStagingContext.Provider>
  )
}
