"use client"

import React, { Fragment, useState, useMemo, useEffect } from "react"
import {
  X,
  Home,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  ChevronsDown,
  ChevronDown,
  Edit2,
  Check,
  Trash2,
  Menu,
  RectangleHorizontal,
  RectangleVertical,
  CheckSquare,
  Square,
} from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { PICTORIUM_CATALOGS, regionJwName, partitionAnimeCatalogsLast } from "@/lib/catalog-definitions"
import { sanitizeGenericStreamingSelections, streamingCatalogName, genericStreamingCatalogName, genericVariantLabel } from "@/lib/streaming-catalogs"
import { customDerivedIds } from "@/lib/useCustomCatalogs"
import { derivedIdsForGenericSelection } from "@/lib/streaming-catalog-client"
import type { GenericStreamingSection, StreamingSourceMode } from "@/lib/streaming-catalogs"
import { isStreamingOptIn as isOptInMode } from "@/lib/streaming-catalog-client"
import { rankingSourceCatalogName, resolveCatalogDisplayName } from "@/lib/ranking-source"
import { areDefaultListsDirty, isDefaultTop20CatalogId } from "@/lib/default-lists-reset"
import { getRegionDef } from "@/lib/regions"
import { EmojiPicker } from "@/components/ui"
import { Modal } from "@/components/ui/Modal"
import { SeasonalKeywordsSection } from "@/components/SeasonalKeywordsSection"
import { Toggle } from "@/components/Toggle"
import { PRIMARY_BUTTON } from "@/components/settings/SettingsRows"

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-orange"
const ICON_BUTTON = `inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface2 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-25 ${FOCUS}`
const RESET_LINK = `min-h-9 cursor-pointer rounded font-medium text-accent-orange hover:underline disabled:opacity-60 ${FOCUS}`

interface CatalogManagerModalProps {
  isOpen: boolean
  onClose: () => void
}

interface CatalogEntryItem {
  id: string
  name: string
  originalName: string
  type: "movie" | "series" | "all"
  isCustom: boolean
  customBaseId?: string
  /** Opt-in streaming row (per derived list id): reorder/rename/home/shape reuse the existing machinery. */
  isStreaming?: boolean
  streamingService?: string
  streamingCountry?: string
  streamingSection?: GenericStreamingSection
  streamingSource?: StreamingSourceMode
  streamingVariant?: string | null
  enabled: boolean
  showInHome: boolean
}

export function CatalogManagerModal({ isOpen, onClose }: CatalogManagerModalProps) {
  const { t } = useT()
  // Regione attiva: i nomi dei cataloghi JW seguono la classifica (bandiera
  // dinamica via regionJwName, stessa del manifest Stremio). Senza, il modal
  // restava inchiodato al nome statico "Top 20 Italia" al cambio regione.
  const { defaultRegion, defaultPosterShape } = usePosterEditor()
  const activeRegion = getRegionDef(defaultRegion)
  // Live global format for the per-row "follow global" hint: an explicit
  // per-catalog choice always wins for that catalog, otherwise the card
  // follows this global shape (same rule as the server resolution).
  const customCatalogs = usePSelector((v) => v.customCatalogs)
  const toggleCustomCatalog = usePSelector((v) => v.toggleCustomCatalog)
  const removeCustomCatalog = usePSelector((v) => v.removeCustomCatalog)
  const disabledCatalogIds = usePSelector((v) => v.disabledCatalogIds)
  const toggleBuiltinCatalog = usePSelector((v) => v.toggleBuiltinCatalog)
  const homeDisabledCatalogIds = usePSelector((v) => v.homeDisabledCatalogIds)
  const toggleCatalogHome = usePSelector((v) => v.toggleCatalogHome)
  const catalogOrder = usePSelector((v) => v.catalogOrder)
  const setCatalogOrder = usePSelector((v) => v.setCatalogOrder)
  const moveCatalog = usePSelector((v) => v.moveCatalog)
  const catalogRenames = usePSelector((v) => v.catalogRenames)
  const catalogShowEmojis = usePSelector((v) => v.catalogShowEmojis)
  const setCatalogShowEmojis = usePSelector((v) => v.setCatalogShowEmojis)
  // Opt-in streaming selections: rows are per derived section id (same split
  // as custom mixed lists) so reorder/rename/home/shape reuse the machinery.
  const streamingSelectionsState = usePSelector((v) => v.streamingSelections)
  const toggleStreamingSection = usePSelector((v) => v.toggleStreamingSection)
  const toggleStreamingSelection = usePSelector((v) => v.toggleStreamingSelection)
  const removeStreamingSelection = usePSelector((v) => v.removeStreamingSelection)
  const isStreamingOptIn = isOptInMode(streamingSelectionsState)
  const rankingSourceMovie = usePSelector((v) => v.rankingSourceMovie)
  const rankingSourceSeries = usePSelector((v) => v.rankingSourceSeries)
  const renameCatalog = usePSelector((v) => v.renameCatalog)
  const resetCatalogNames = usePSelector((v) => v.resetCatalogNames)
  const resetCatalogOrder = usePSelector((v) => v.resetCatalogOrder)
  const resetDefaultLists = usePSelector((v) => v.resetDefaultLists)
  const catalogShapes = usePSelector((v) => v.catalogShapes)
  const setCatalogShape = usePSelector((v) => v.setCatalogShape)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState("")
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)
  // Two-step factory reset confirmation (destructive to the default slots
  // only): first click arms, second click executes. Disarms on close.
  const [resetArmed, setResetArmed] = useState(false)
  const [resetSaving, setResetSaving] = useState(false)
  // Bulk delete confirmation (destructive batch): the arm freezes against
  // the EXACT deletable target signature. Switching the selection (or an
  // inventory change) lapses a stale arm — the next click only re-arms,
  // never executes against a different target set. Signature comparison
  // (not render identity) keeps a stable confirm clickable.
  const [bulkArmedFor, setBulkArmedFor] = useState<string | null>(null)
  // Seasonal keywords disclosure: closed by default (huge always-open area
  // otherwise); reset on every open. Fields stay mounted while hidden (no
  // remount, drafts preserved) and hide accessibly via `hidden`.
  const [seasonalOpen, setSeasonalOpen] = useState(false)
  const removeStreamingSelections = usePSelector((v) => v.removeStreamingSelections)
  const removeCustomCatalogs = usePSelector((v) => v.removeCustomCatalogs)
  useEffect(() => {
    if (isOpen) {
      setSeasonalOpen(false)
      setBulkArmedFor(null)
    }
  }, [isOpen])

  // Escape is handled here (the shared Modal has closeOnEscape={false}):
  // while renaming it cancels the rename, with a selection it clears the
  // selection, otherwise it closes. Backdrop click-outside stays owned by the
  // shared Modal (no duplicated listener, no close race).
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      if (editingId) {
        e.stopPropagation()
        setEditingId(null)
      } else if (selectedIds.size > 0) {
        e.stopPropagation()
        setSelectedIds(new Set())
      } else {
        setResetArmed(false)
        onClose()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => {
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [isOpen, onClose, editingId, selectedIds])

  const allCatalogs = useMemo(() => {
    const list: CatalogEntryItem[] = []

    // Built-in catalogs (i nomi JW seguono la regione attiva; i Top 20
    // seguono anche la fonte ranking selezionata, come nel manifest Stremio:
    // rinomine utente > nome fonte ranking > nome regionale Top 20).
    // La visibilità emoji è solo display (mai storage): i nomi salvati
    // restano intatti e le sorgenti dinamiche continuano ad aggiornarsi.
    // Ghost inventory rule (same as the manifest in build-manifest.ts): in
  // opt-in mode the legacy platform built-ins are NOT served, so they are
  // not listed either (their stored toggles persist untouched). The two
  // general JW rows and the anime rows always stay (anime is not
  // service-based); disabled factory JW rows stay manageable via Power.
  const hideLegacyPlatforms = isStreamingOptIn
  for (const c of PICTORIUM_CATALOGS) {
    if (hideLegacyPlatforms && !isDefaultTop20CatalogId(c.id) && !c.id.startsWith("pictorium-anime")) continue
      const defaultName =
        rankingSourceCatalogName(
          c.id,
          c.type,
          { customCatalogs, streamingSelections: streamingSelectionsState, rankingSourceMovie, rankingSourceSeries },
          activeRegion,
        ) ?? regionJwName(c.id, c.type, activeRegion) ?? c.name
      const storedName = catalogRenames[c.id] || defaultName
      list.push({
        id: c.id,
        name: resolveCatalogDisplayName(storedName, catalogShowEmojis),
        originalName: defaultName,
        type: c.type,
        isCustom: false,
        enabled: !disabledCatalogIds.includes(c.id),
        showInHome: !homeDisabledCatalogIds.includes(c.id),
      })
    }

    // Opt-in streaming selections (per derived list id, like the custom
    // mixed splits): shown with independent Hide (entry `enabled` flag, the
    // config stays) vs Remove (JUST that list id, siblings untouched).
    // Rows persist from state even when hidden or narrowed — they are
    // managed here, not in the manifest.
    const sanitizedStreaming = sanitizeGenericStreamingSelections(streamingSelectionsState ?? undefined) ?? []
    for (const sel of sanitizedStreaming) {
      for (const section of sel.sections) {
        const derivedIds = derivedIdsForGenericSelection(sel)
        const derivedId = derivedIds[sel.sections.indexOf(section)]
        const defaultName = sel.legacy
          ? streamingCatalogName(sel.service as import("@/lib/streaming-catalogs").StreamingService, sel.country, section as "movies" | "series")
          : genericStreamingCatalogName(sel.service, sel.chartSlug, section, sel.variant)
        const storedName = catalogRenames[derivedId] || defaultName
        list.push({
          id: derivedId,
          name: resolveCatalogDisplayName(storedName, catalogShowEmojis),
          originalName: defaultName,
          type: section === "movies" ? "movie" : section === "series" ? "series" : "all",
          isCustom: false,
          isStreaming: true,
          streamingService: sel.service,
          streamingCountry: sel.chartSlug,
          streamingSection: section,
          streamingSource: sel.source,
          streamingVariant: sel.variant,
          enabled: sel.enabled !== false && !disabledCatalogIds.includes(derivedId),
          showInHome: !homeDisabledCatalogIds.includes(derivedId),
        })
      }
    }

    // Custom catalogs
    for (const cc of customCatalogs) {
      const isCustomHomeDisabled = homeDisabledCatalogIds.includes(cc.id)
      if (cc.type === "mixed") {
        const mId = `pictorium-custom-movie-${cc.id}`
        const sId = `pictorium-custom-series-${cc.id}`
        const mStored = catalogRenames[mId] || `${cc.name} — ${t("ui.movie")}`
        const sStored = catalogRenames[sId] || `${cc.name} — ${t("ui.tvSeries")}`
        list.push({
          id: mId,
          name: resolveCatalogDisplayName(mStored, catalogShowEmojis),
          originalName: `${cc.name} — ${t("ui.movie")}`,
          type: "movie",
          isCustom: true,
          customBaseId: cc.id,
          enabled: cc.enabled !== false,
          showInHome: !isCustomHomeDisabled && !homeDisabledCatalogIds.includes(mId),
        })
        list.push({
          id: sId,
          name: resolveCatalogDisplayName(sStored, catalogShowEmojis),
          originalName: `${cc.name} — ${t("ui.tvSeries")}`,
          type: "series",
          isCustom: true,
          customBaseId: cc.id,
          enabled: cc.enabled !== false,
          showInHome: !isCustomHomeDisabled && !homeDisabledCatalogIds.includes(sId),
        })
      } else {
        const cId = `pictorium-custom-${cc.type}-${cc.id}`
        const cStored = catalogRenames[cId] || cc.name
        list.push({
          id: cId,
          name: resolveCatalogDisplayName(cStored, catalogShowEmojis),
          originalName: cc.name,
          type: cc.type,
          isCustom: true,
          customBaseId: cc.id,
          enabled: cc.enabled !== false,
          showInHome: !isCustomHomeDisabled && !homeDisabledCatalogIds.includes(cId),
        })
      }
    }

    // Sort according to catalogOrder
    if (catalogOrder && catalogOrder.length > 0) {
      const orderMap = new Map<string, number>()
      catalogOrder.forEach((id, idx) => orderMap.set(id, idx))
      list.sort((a, b) => {
        const orderA = orderMap.has(a.id) ? orderMap.get(a.id)! : 9999
        const orderB = orderMap.has(b.id) ? orderMap.get(b.id)! : 9999
        return orderA - orderB
      })
    }

    // Anime always last ("gli anime mettiamoli sempre alla fine"): stable
    // partition AFTER the user order, same rule as the Stremio manifest.
    // Drag/bulk moves cannot make a built-in anime precede non-anime —
    // the display re-projects (stored order untouched, no moves lost).
    return partitionAnimeCatalogsLast(list)
  }, [customCatalogs, rankingSourceMovie, rankingSourceSeries, disabledCatalogIds, homeDisabledCatalogIds, catalogOrder, catalogRenames, catalogShowEmojis, activeRegion, streamingSelectionsState, isStreamingOptIn, t])

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allSelected = allCatalogs.length > 0 && selectedIds.size === allCatalogs.length
  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds(new Set())
    else setSelectedIds(new Set(allCatalogs.map((c) => c.id)))
  }

  const startRename = (item: CatalogEntryItem) => {
    setEditingId(item.id)
    // Il campo parte dal nome memorizzato (rinomina esplicita o default
    // completo), mai dal testo con emoji nascoste: salvare non deve
    // congelare la versione spogliata.
    setEditName(catalogRenames[item.id] || item.originalName)
  }

  const saveRename = (id: string) => {
    const trimmed = editName.trim()
    // Mai pinnare il default dinamico: salvare il nome uguale al default
    // bloccherebbe la bandiera al cambio regione (la chiave rename vince
    // sempre). In quel caso si cancella l'override ed emerge il dinamico.
    const item = allCatalogs.find((c) => c.id === id)
    if (trimmed && item && trimmed === item.originalName) {
      renameCatalog(id, "")
    } else if (trimmed) {
      renameCatalog(id, trimmed)
    }
    setEditingId(null)
  }

  const cancelRename = () => {
    setEditingId(null)
  }

  const handleToggle = (item: CatalogEntryItem) => {
    if (item.isCustom && item.customBaseId) {
      toggleCustomCatalog(item.customBaseId)
    } else if (item.isStreaming && item.streamingService && item.streamingCountry && item.streamingSection) {
      // Streaming rows (per list): a disabled entry re-enables first; a
      // row disabled via the shared disabled list is un-disabled (same as
      // built-ins); otherwise the entry narrows (Hide when the last section
      // goes, config kept). Same provider in another country/source/variant
      // is a distinct identity and never toggled.
      const sel = sanitizeGenericStreamingSelections(streamingSelectionsState ?? undefined)?.find(
        (s) => s.service === item.streamingService && s.chartSlug === item.streamingCountry && s.source === (item.streamingSource ?? "auto") && (s.variant ?? null) === (item.streamingVariant ?? null),
      )
      if (!sel) return
      if (sel.enabled === false) {
        toggleStreamingSelection(item.streamingService, item.streamingCountry, item.streamingSource, item.streamingVariant)
      } else if (disabledCatalogIds.includes(item.id)) {
        toggleBuiltinCatalog(item.id)
      } else {
        toggleStreamingSection(item.streamingService, item.streamingCountry, item.streamingSection, item.streamingSource, item.streamingVariant)
      }
    } else {
      toggleBuiltinCatalog(item.id)
    }
  }

  const handleRemoveStreaming = (item: CatalogEntryItem) => {
    // Remove deletes JUST this derived list (sibling Film/Serie lists and
    // every other provider/country/source/variant entry stay); the entry
    // narrows, or disappears with its last section. Derived ids are cleaned
    // from the shared records, nothing else is touched.
    if (item.streamingService && item.streamingCountry && item.streamingSection) {
      removeStreamingSelection(item.streamingService, item.streamingCountry, item.streamingSource, item.streamingVariant, item.streamingSection)
    }
  }

  // Factory Top 20 lists are toggle-only (never deletable: rankings can
  // be disabled but not removed, by explicit user decision). Power hides
  // via the shared disabled list (nondestructive, re-enableable here); the
  // factory reset below restores defaults. No per-list Remove exists.

  // Factory restore entry point: visible whenever any default-list
  // configuration differs from factory (removed, renamed, home-hidden, or
  // a Top 20 slot on a non-charts source). Lives in the toolbar, so it
  // stays reachable even when both default rows are removed.
  const defaultsDirty = areDefaultListsDirty({
    disabledCatalogIds,
    homeDisabledCatalogIds,
    catalogRenames,
    rankingSourceMovie,
    rankingSourceSeries,
  })

  // Bulk delete target computation (per selected inventory row):
  // - factory JW ids are NEVER deletable (toggle-only, excluded even when
  //   selected for a bulk move);
  // - streaming rows delete by exact per-section identity (service + chart
  //   country + source + variant + section), siblings untouched;
  // - custom/addon rows delete whole providers ONLY when ALL their emitted
  //   rows are selected (a partial mixed selection can never delete one
  //   section of a pair — the data model owns one config per provider);
  // - every other built-in (legacy platforms, anime) has no delete API and
  //   is skipped (Power only).
  // Stale selected ids (inventory changed underneath) are pruned, never executed.
  const bulkDeletable = useMemo(() => {
    const valid = new Set(allCatalogs.map((c) => c.id))
    const selected = allCatalogs.filter((c) => selectedIds.has(c.id) && valid.has(c.id))
    const streaming: Array<{
      service: string
      country: string
      source?: StreamingSourceMode | null
      variant?: string | null
      section: GenericStreamingSection
    }> = []
    const customByBase = new Map<string, string[]>()
    for (const item of selected) {
      if (isDefaultTop20CatalogId(item.id)) continue
      if (
        item.isStreaming &&
        item.streamingService &&
        item.streamingCountry &&
        item.streamingSection
      ) {
        streaming.push({
          service: item.streamingService,
          country: item.streamingCountry,
          source: item.streamingSource,
          variant: item.streamingVariant,
          section: item.streamingSection,
        })
        continue
      }
      if (item.isCustom && item.customBaseId) {
        const arr = customByBase.get(item.customBaseId) ?? []
        arr.push(item.id)
        customByBase.set(item.customBaseId, arr)
      }
    }
    const custom: Array<{ baseId: string; derivedIds: string[] }> = []
    for (const baseId of customByBase.keys()) {
      const cfg = customCatalogs.find((c) => c.id === baseId)
      if (!cfg) continue
      const allIds = customDerivedIds(cfg)
      if (allIds.every((id) => selectedIds.has(id))) custom.push({ baseId, derivedIds: allIds })
    }
    return { streaming, custom }
  }, [allCatalogs, selectedIds, customCatalogs])
  const bulkCount =
    bulkDeletable.streaming.length +
    bulkDeletable.custom.reduce((n, c) => n + c.derivedIds.length, 0)
  // Exact deletable target signature (stable string, never render identity):
  // the armed confirm only fires against THIS set. Factory JW toggles (or
  // any other irrelevant change) leave the signature untouched, so a valid
  // arm is never dropped spuriously — but ANY effective target-set change
  // (selection switch, inventory narrowing/removal) lapses it.
  const bulkSignature = useMemo(() => {
    const stream = bulkDeletable.streaming.map(
      (i) => `${i.service}|${i.country}|${i.source ?? "auto"}|${i.variant ?? "-"}|${i.section}`,
    )
    const custom = bulkDeletable.custom.flatMap((c) => c.derivedIds)
    return [...stream, ...custom].sort().join("\n")
  }, [bulkDeletable])
  const bulkArmed = bulkArmedFor !== null && bulkArmedFor === bulkSignature

  const handleBulkDelete = () => {
    if (!bulkArmed) {
      setBulkArmedFor(bulkSignature)
      return
    }
    if (bulkDeletable.streaming.length > 0) removeStreamingSelections(bulkDeletable.streaming)
    const baseIds = bulkDeletable.custom.map((c) => c.baseId)
    const derivedIds = bulkDeletable.custom.flatMap((c) => c.derivedIds)
    if (baseIds.length > 0) removeCustomCatalogs(baseIds, derivedIds)
    setBulkArmedFor(null)
    setSelectedIds(new Set())
  }

  // Prune selected ids that no longer exist in the effective inventory
  // (a delete narrowed an entry). Never resurrects, never touches the rest.
  useEffect(() => {
    const valid = new Set(allCatalogs.map((c) => c.id))
    setSelectedIds((prev) => {
      if ([...prev].every((id) => valid.has(id))) return prev
      return new Set([...prev].filter((id) => valid.has(id)))
    })
  }, [allCatalogs])
  // A stale arm lapses as soon as the effective target set changes
  // (selection switch, inventory narrowing/removal, empty selection).
  useEffect(() => {
    if (bulkArmedFor !== null && bulkArmedFor !== bulkSignature) setBulkArmedFor(null)
  }, [bulkArmedFor, bulkSignature])
  useEffect(() => {
    if (selectedIds.size === 0) setBulkArmedFor(null)
  }, [selectedIds])

  const handleResetDefaults = async () => {
    if (!resetArmed) {
      setResetArmed(true)
      return
    }
    setResetSaving(true)
    try {
      await resetDefaultLists()
    } finally {
      setResetSaving(false)
      setResetArmed(false)
    }
  }

  const handleClose = () => {
    setResetArmed(false)
    setBulkArmedFor(null)
    onClose()
  }

  // Batch move operations
  const moveSelectedToTop = () => {
    if (selectedIds.size === 0) return
    const selectedList = allCatalogs.filter((c) => selectedIds.has(c.id)).map((c) => c.id)
    const remainingList = allCatalogs.filter((c) => !selectedIds.has(c.id)).map((c) => c.id)
    setCatalogOrder([...selectedList, ...remainingList])
  }

  const moveSelectedToBottom = () => {
    if (selectedIds.size === 0) return
    const selectedList = allCatalogs.filter((c) => selectedIds.has(c.id)).map((c) => c.id)
    const remainingList = allCatalogs.filter((c) => !selectedIds.has(c.id)).map((c) => c.id)
    setCatalogOrder([...remainingList, ...selectedList])
  }

  const moveSelectedUp = () => {
    if (selectedIds.size === 0) return
    const order = allCatalogs.map((c) => c.id)
    const next = [...order]
    for (let i = 1; i < next.length; i++) {
      if (selectedIds.has(next[i]) && !selectedIds.has(next[i - 1])) {
        const temp = next[i]
        next[i] = next[i - 1]
        next[i - 1] = temp
      }
    }
    setCatalogOrder(next)
  }

  const moveSelectedDown = () => {
    if (selectedIds.size === 0) return
    const order = allCatalogs.map((c) => c.id)
    const next = [...order]
    for (let i = next.length - 2; i >= 0; i--) {
      if (selectedIds.has(next[i]) && !selectedIds.has(next[i + 1])) {
        const temp = next[i]
        next[i] = next[i + 1]
        next[i + 1] = temp
      }
    }
    setCatalogOrder(next)
  }

  // Drag and drop handlers (support single & multi drag)
  const handleDragStart = (e: React.DragEvent, index: number) => {
    const item = allCatalogs[index]
    setDraggedIndex(index)
    e.dataTransfer.effectAllowed = "move"
    e.dataTransfer.setData("text/plain", `${index}`)

    if (!selectedIds.has(item.id)) {
      // Se trascina un elemento non selezionato, mantieni solo quello
    }
  }

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = "move"
    if (dragOverIndex !== index) {
      setDragOverIndex(index)
    }
  }

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault()
    if (draggedIndex === null || draggedIndex === targetIndex) {
      setDraggedIndex(null)
      setDragOverIndex(null)
      return
    }

    const draggedItem = allCatalogs[draggedIndex]

    if (selectedIds.has(draggedItem.id) && selectedIds.size > 1) {
      // Sposta tutti gli elementi selezionati insieme nel punto target
      const targetItem = allCatalogs[targetIndex]
      const selectedList = allCatalogs.filter((c) => selectedIds.has(c.id)).map((c) => c.id)
      const remainingList = allCatalogs.filter((c) => !selectedIds.has(c.id)).map((c) => c.id)

      const targetInRemaining = remainingList.indexOf(targetItem.id)
      const insertPos =
        targetInRemaining >= 0
          ? targetIndex > draggedIndex
            ? targetInRemaining + 1
            : targetInRemaining
          : remainingList.length

      remainingList.splice(insertPos, 0, ...selectedList)
      setCatalogOrder(remainingList)
    } else {
      const orderIds = allCatalogs.map((c) => c.id)
      const [movedItem] = orderIds.splice(draggedIndex, 1)
      orderIds.splice(targetIndex, 0, movedItem)
      setCatalogOrder(orderIds)
    }

    setDraggedIndex(null)
    setDragOverIndex(null)
  }

  const handleDragEnd = () => {
    setDraggedIndex(null)
    setDragOverIndex(null)
  }

  const dropsAfter = draggedIndex !== null && dragOverIndex !== null && dragOverIndex > draggedIndex
  const bulkLabel = bulkArmed ? t("ui.bulkDeleteConfirm", { count: bulkCount }) : t("ui.bulkDelete", { count: bulkCount })

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      closeOnEscape={false}
      labelledBy="catalog-manager-title"
      testId="catalog-manager-modal"
      className="catalog-manager !max-w-5xl max-h-[94dvh] flex flex-col overflow-hidden !p-0 !space-y-0"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3 sm:px-7 sm:pt-6 shrink-0">
        <div className="min-w-0">
          <h3 id="catalog-manager-title" className="text-xl font-semibold tracking-tight text-foreground">{t("ui.catMgrTitle")}</h3>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">{t("ui.catMgrSubtitle")}</p>
        </div>
        <button
          type="button"
          onClick={handleClose}
          aria-label={t("ui.close")}
          className={`${ICON_BUTTON} rounded-full bg-surface2 text-foreground`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* One bar: list options, replaced by the group actions while selecting */}
      <div className={`mx-3 flex min-h-12 flex-wrap items-center rounded-xl px-2 text-[13px] sm:gap-x-1 sm:mx-5 shrink-0 ${selectedIds.size > 0 ? "bg-surface2" : ""}`}>
        <button
          type="button"
          onClick={toggleSelectAll}
          className={`flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg pr-2 font-medium text-foreground ${FOCUS}`}
        >
          {allSelected ? <CheckSquare className="w-4 h-4 text-accent-orange" /> : <Square className="w-4 h-4 text-muted" />}
          <span>{selectedIds.size > 0 ? t("ui.selectedCount", { count: selectedIds.size }) : t("ui.selectAll")}</span>
        </button>

        {selectedIds.size > 0 ? (
          <>
            {/* Phones: count and deselect on the first line, actions below */}
            <div className="order-1 flex basis-full items-center gap-x-1 sm:order-none sm:basis-auto">
              {([
                ["ui.moveTop", moveSelectedToTop, ChevronsUp],
                ["ui.moveUp1", moveSelectedUp, ArrowUp],
                ["ui.moveDown1", moveSelectedDown, ArrowDown],
                ["ui.moveBottom", moveSelectedToBottom, ChevronsDown],
              ] as const).map(([key, move, Icon]) => (
                <button key={key} type="button" onClick={move} title={t(key)} aria-label={t(key)} className={`${ICON_BUTTON} text-foreground`}>
                  <Icon className="w-4 h-4" />
                </button>
              ))}
              {/* Bulk delete (destructive batch, two-step confirm): removes
                  ONLY the deletable selection — per-section streaming lists
                  and whole custom providers — atomically. Factory JW and
                  other built-ins are never deletable (toggle-only). */}
              <button
                type="button"
                onClick={handleBulkDelete}
                disabled={bulkCount === 0}
                title={bulkLabel}
                aria-label={bulkLabel}
                className={`flex min-h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg px-1.5 font-medium text-danger sm:px-2.5 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS} ${bulkArmed ? "bg-danger/15" : ""}`}
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>{bulkLabel}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className={`ml-auto min-h-10 cursor-pointer rounded-lg px-2 font-medium text-muted hover:text-foreground ${FOCUS}`}
            >
              {t("ui.deselect")}
            </button>
            {bulkCount === 0 && (
              <p role="status" className="order-2 basis-full pb-2.5 text-xs text-muted sm:order-none">{t("ui.bulkDeleteProtected")}</p>
            )}
          </>
        ) : (
          /* Visibilità emoji nei nomi (solo display, mai storage): nasconde
             tutte le emoji dai nomi mostrati, i salvataggi restano intatti. */
          <button
            type="button"
            onClick={() => setCatalogShowEmojis(!catalogShowEmojis)}
            aria-pressed={catalogShowEmojis}
            className={`ml-auto flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-2 font-medium text-muted hover:text-foreground ${FOCUS}`}
          >
            {catalogShowEmojis ? <CheckSquare className="w-4 h-4 text-accent-orange" /> : <Square className="w-4 h-4" />}
            <span>{t("ui.catalogEmojis")}</span>
          </button>
        )}
      </div>

      {/* Catalog list */}
      <div className="overflow-y-auto flex-1 min-h-0 scrollbar-thin px-3 pb-3 sm:px-5">
        <div aria-hidden="true" className="sticky top-0 z-10 hidden items-center justify-end gap-2 border-b border-border bg-surface px-2 py-2 text-[11px] font-medium text-muted sm:flex">
          <span className="w-28 truncate px-2">{t("ui.posterShape")}</span>
          <span className="w-10 text-center">Home</span>
          <span className="w-12 text-center">Stremio</span>
        </div>
        <div className="divide-y divide-border">
          {allCatalogs.map((item, index) => {
            const isEditing = editingId === item.id
            const isSelected = selectedIds.has(item.id)
            const isCustomRenamed = Boolean(catalogRenames[item.id] && catalogRenames[item.id] !== item.originalName)
            const isDragTarget = dragOverIndex === index && draggedIndex !== null && draggedIndex !== index
            const ownShape = catalogShapes?.[item.id]
            const isLandscape = (ownShape ?? defaultPosterShape) === "landscape"
            const ShapeIcon = isLandscape ? RectangleHorizontal : RectangleVertical
            const shapeLabel = isLandscape ? t("ui.posterShapeLandscape") : t("ui.posterShapePortrait")
            const homeLabel = item.showInHome ? t("ui.homeVisible") : t("ui.homeHidden")
            const meta = [
              item.type === "movie" ? t("ui.movie") : item.type === "all" ? t("ui.streamSectionMixed") : t("ui.tvSeries"),
              item.isCustom && "Custom",
              item.isStreaming && "Top 10",
              item.isStreaming && item.streamingVariant && genericVariantLabel(item.streamingVariant),
            ].filter(Boolean)

            return (
              <div
                key={item.id}
                draggable={!isEditing}
                onDragStart={(e) => handleDragStart(e, index)}
                onDragOver={(e) => handleDragOver(e, index)}
                onDrop={(e) => handleDrop(e, index)}
                onDragEnd={handleDragEnd}
                className={`group relative flex flex-wrap items-center gap-x-2 px-2 py-2 transition-colors sm:flex-nowrap ${
                  isSelected ? "bg-accent-orange/10" : "hover:bg-surface2/50"
                } ${draggedIndex === index ? "opacity-30" : ""}`}
              >
                {/* Where the dragged row will land */}
                {isDragTarget && (
                  <span aria-hidden="true" className={`pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-accent-orange ${dropsAfter ? "-bottom-px" : "-top-px"}`} />
                )}

                <button
                  type="button"
                  onClick={() => toggleSelect(item.id)}
                  aria-pressed={isSelected}
                  aria-label={`${t("ui.select")}: ${item.name}`}
                  className={`${ICON_BUTTON} -ml-2`}
                >
                  {isSelected ? <CheckSquare className="w-4 h-4 text-accent-orange" /> : <Square className="w-4 h-4 opacity-60" />}
                </button>
                {/* Solo mouse: su touch il drag HTML5 non esiste, restano le frecce */}
                <span
                  className="pointer-coarse:hidden cursor-grab py-2 text-muted active:cursor-grabbing"
                  title={isSelected && selectedIds.size > 1 ? t("ui.dragMany", { count: selectedIds.size }) : t("ui.dragOne")}
                >
                  <Menu className="w-4 h-4" />
                </span>
                <span className="w-8 shrink-0 text-center text-[13px] tabular-nums text-muted">#{index + 1}</span>

                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <div className="space-y-2 py-1">
                      <EmojiPicker
                        currentName={editName}
                        onSelectEmoji={(em) => {
                          const cleaned = editName.replace(/^(\p{Emoji_Presentation}|\p{Extended_Pictographic}|\p{Emoji})\s*/u, "")
                          setEditName(`${em} ${cleaned}`)
                        }}
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          onKeyDown={(e) => {
                            // Enter commits the rename. preventDefault is
                            // REQUIRED: saveRename unmounts this input synchronously
                            // and focus lands on the modal header; without it the
                            // browser's Enter default action clicks the focused
                            // element (the X close button) and the manager closes
                            // right after saving.
                            if (e.key === "Enter") { e.preventDefault(); saveRename(item.id) }
                            if (e.key === "Escape") cancelRename()
                          }}
                          aria-label={t("ui.renameCatalog")}
                          className={`min-h-10 min-w-0 flex-1 rounded-xl bg-surface2 px-3.5 text-sm text-foreground ${FOCUS}`}
                          autoFocus
                        />
                        <button type="button" onClick={() => saveRename(item.id)} title={t("ui.saveName")} aria-label={t("ui.saveName")} className={`${ICON_BUTTON} bg-accent-orange-strong !text-white`}>
                          <Check className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={cancelRename} title={t("ui.cancel")} aria-label={t("ui.cancel")} className={ICON_BUTTON}>
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => startRename(item)}
                        title={t("ui.renameCatalog")}
                        className={`flex max-w-full cursor-pointer items-center gap-2 rounded text-left ${FOCUS}`}
                      >
                        <span className={`truncate text-sm font-medium ${item.enabled ? "text-foreground" : "text-muted"}`}>{item.name}</span>
                        <Edit2 className="w-3 h-3 shrink-0 text-muted" aria-hidden="true" />
                      </button>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                        {meta.map((label, i) => (
                          <Fragment key={i}>
                            {i > 0 && <span aria-hidden="true">·</span>}
                            <span>{label}</span>
                          </Fragment>
                        ))}
                        {isCustomRenamed && (
                          <button
                            type="button"
                            onClick={() => renameCatalog(item.id, "")}
                            title={t("ui.origName", { name: item.originalName })}
                            className={`cursor-pointer rounded text-accent-orange hover:underline ${FOCUS}`}
                          >
                            {t("ui.restoreName")}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {!isEditing && (
                  <>
                    {/* On phones this group wraps under the name; the switch stays beside it */}
                    <div className="order-1 flex basis-full items-center gap-2 pl-8 sm:order-none sm:basis-auto sm:pl-0">
                      <div className="flex transition-opacity pointer-fine:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => (isSelected ? moveSelectedUp() : moveCatalog(item.id, "up"))}
                          title={t("ui.moveUp")}
                          aria-label={`${t("ui.moveUp")}: ${item.name}`}
                          className={`${ICON_BUTTON} pointer-fine:w-7`}
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={index === allCatalogs.length - 1}
                          onClick={() => (isSelected ? moveSelectedDown() : moveCatalog(item.id, "down"))}
                          title={t("ui.moveDown")}
                          aria-label={`${t("ui.moveDown")}: ${item.name}`}
                          className={`${ICON_BUTTON} pointer-fine:w-7`}
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                      </div>
                      {/* Custom rows delete their provider; streaming rows delete
                          JUST this derived list (siblings stay). Factory and other
                          built-in rows are toggle-only: no trash. */}
                      {(item.isStreaming || (item.isCustom && item.customBaseId)) && (
                        <button
                          type="button"
                          onClick={() => (item.isStreaming ? handleRemoveStreaming(item) : removeCustomCatalog(item.customBaseId!))}
                          title={t("ui.deleteCatalog")}
                          aria-label={`${t("ui.deleteCatalog")}: ${item.name}`}
                          className={`${ICON_BUTTON} order-last ml-auto hover:!text-danger sm:order-none sm:ml-0`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                      {/* Per-catalog card format: explicit portrait/landscape wins
                          for this catalog only, "follow global" deletes the
                          override. The native select sits invisible over a short
                          label (muted = follows global). */}
                      <div
                        className={`relative flex h-9 w-28 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] hover:bg-surface2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-orange ${ownShape ? "font-medium text-foreground" : "text-muted"}`}
                        title={ownShape ? shapeLabel : `${t("ui.catalogShapeFollowGlobal")} (${shapeLabel})`}
                      >
                        <ShapeIcon className={`w-4 h-4 shrink-0 ${ownShape ? "text-accent-orange" : ""}`} aria-hidden="true" />
                        <span aria-hidden="true" className="min-w-0 flex-1 truncate">{shapeLabel}</span>
                        <ChevronDown className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <select
                          value={ownShape ?? "global"}
                          onChange={(e) => {
                            const v = e.target.value
                            setCatalogShape(item.id, v === "global" ? null : (v as "poster" | "landscape"))
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          aria-label={`${item.name} — ${t("ui.posterShape")}`}
                          className="absolute inset-0 w-full cursor-pointer bg-surface text-foreground opacity-0"
                        >
                          <option value="global">
                            {t("ui.catalogShapeFollowGlobal")} ({defaultPosterShape === "landscape" ? t("ui.posterShapeLandscape") : t("ui.posterShapePortrait")})
                          </option>
                          <option value="poster">{t("ui.posterShapePortrait")}</option>
                          <option value="landscape">{t("ui.posterShapeLandscape")}</option>
                        </select>
                      </div>
                      <div className="flex w-10 shrink-0 justify-center">
                        <button
                          type="button"
                          onClick={() => toggleCatalogHome(item.id)}
                          aria-pressed={item.showInHome}
                          title={homeLabel}
                          aria-label={`${homeLabel}: ${item.name}`}
                          className={`${ICON_BUTTON} ${item.showInHome ? "!text-foreground" : "opacity-60"}`}
                        >
                          <span className="relative">
                            <Home className="w-4 h-4" />
                            {!item.showInHome && <span aria-hidden="true" className="absolute left-1/2 top-1/2 h-px w-5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-current" />}
                          </span>
                        </button>
                      </div>
                    </div>
                    <Toggle
                      value={item.enabled}
                      onChange={() => handleToggle(item)}
                      label={`${item.name} — Stremio`}
                      title={item.enabled ? t("ui.disableStremio") : t("ui.enableStremio")}
                    />
                  </>
                )}
              </div>
            )
          })}
        </div>
        {/* Curated mode: the historical platform rows are not listed while
            opt-in (they are not served to Stremio; stored toggles persist
            untouched and reappear if the space ever leaves curated mode). */}
        {isStreamingOptIn && (
          <p role="status" className="px-2 pt-3 text-xs text-muted">{t("ui.streamOptInNote")}</p>
        )}
      </div>

      {/* Seasonal keywords: collapsed by default. Native disclosure button;
          the fields stay mounted under `hidden` (no remount, drafts
          preserved) and hide accessibly. */}
      <div className="border-t border-border shrink-0">
        <button
          type="button"
          onClick={() => setSeasonalOpen((o) => !o)}
          aria-expanded={seasonalOpen}
          aria-controls="seasonal-keywords-panel"
          className={`flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 px-5 text-left text-sm font-medium text-foreground sm:px-7 focus-visible:-outline-offset-2 ${FOCUS}`}
        >
          <span>{t("ui.seasonalKeywordsTitle")}</span>
          <ChevronDown className={`w-4 h-4 shrink-0 text-muted transition-transform ${seasonalOpen ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        <div id="seasonal-keywords-panel" hidden={!seasonalOpen} className="max-h-[35dvh] overflow-y-auto sm:px-3">
          <SeasonalKeywordsSection />
        </div>
      </div>

      {/* Footer: count and restores on the left, Done on the right */}
      <div className="flex items-center justify-between gap-4 border-t border-border px-5 py-3 sm:px-7 shrink-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 text-[13px] text-muted">
          <span>{t("ui.enabledCount", { count: allCatalogs.filter((c) => c.enabled).length })}</span>
          {catalogOrder.length > 0 && (
            <button type="button" onClick={resetCatalogOrder} className={RESET_LINK}>{t("ui.resetOrder")}</button>
          )}
          {Object.keys(catalogRenames).length > 0 && (
            <button type="button" onClick={resetCatalogNames} className={RESET_LINK}>{t("ui.resetNames")}</button>
          )}
          {/* Factory restore of the two general Top 20 lists only (never
              the added streaming/custom rows): two-step confirmation,
              always reachable even when both default rows are removed. */}
          {defaultsDirty && (
            <button
              type="button"
              onClick={handleResetDefaults}
              disabled={resetSaving}
              className={`${RESET_LINK} ${resetArmed ? "underline" : ""}`}
            >
              {resetArmed ? t("ui.confirmRestoreDefaults") : t("ui.restoreDefaults")}
            </button>
          )}
        </div>
        <button type="button" onClick={handleClose} className={PRIMARY_BUTTON}>{t("ui.done")}</button>
      </div>
    </Modal>
  )
}
