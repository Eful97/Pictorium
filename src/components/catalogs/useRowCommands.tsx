"use client"

import { useCallback } from "react"
import { toast } from "sonner"
import {
  catalogDeletion,
  catalogToggle,
  groupCatalogInventory,
  rowRenames,
  type CatalogEntryItem,
  type CatalogRowGroup,
  type CatalogToggle,
} from "@/lib/catalog-inventory"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import type { PosterLayout } from "@/lib/types"
import { sanitizeGenericStreamingSelections } from "@/lib/streaming-catalogs"

export type CatalogShapeChoice = "poster" | "landscape" | null

/**
 * Comandi di una riga: le stesse azioni del gestore "Priorità & Nomi", una
 * volta per ogni voce della riga (Film e Serie).
 */
export function useRowCommands(inventory: CatalogEntryItem[], labels: readonly string[], animeName: string) {
  const { t } = useT()
  const customCatalogs = usePSelector((v) => v.customCatalogs)
  const streamingSelections = usePSelector((v) => v.streamingSelections)
  const disabledCatalogIds = usePSelector((v) => v.disabledCatalogIds)
  const catalogRenames = usePSelector((v) => v.catalogRenames)
  const catalogShapes = usePSelector((v) => v.catalogShapes)
  const toggleCustomCatalog = usePSelector((v) => v.toggleCustomCatalog)
  const toggleBuiltinCatalog = usePSelector((v) => v.toggleBuiltinCatalog)
  const toggleStreamingSelection = usePSelector((v) => v.toggleStreamingSelection)
  const toggleStreamingSection = usePSelector((v) => v.toggleStreamingSection)
  const toggleCatalogHome = usePSelector((v) => v.toggleCatalogHome)
  const setCatalogShape = usePSelector((v) => v.setCatalogShape)
  const catalogLayouts = usePSelector((v) => v.catalogLayouts)
  const setCatalogLayout = usePSelector((v) => v.setCatalogLayout)
  const setCatalogOrder = usePSelector((v) => v.setCatalogOrder)
  const renameCatalog = usePSelector((v) => v.renameCatalog)
  const removeCustomCatalog = usePSelector((v) => v.removeCustomCatalog)
  const removeStreamingSelections = usePSelector((v) => v.removeStreamingSelections)

  const run = useCallback((action: CatalogToggle) => {
    if (action.kind === "custom") toggleCustomCatalog(action.baseId)
    else if (action.kind === "builtin") toggleBuiltinCatalog(action.id)
    else if (action.kind === "streamingSelection") toggleStreamingSelection(action.service, action.country, action.source, action.variant)
    else toggleStreamingSection(action.service, action.country, action.section, action.source, action.variant)
  }, [toggleCustomCatalog, toggleBuiltinCatalog, toggleStreamingSelection, toggleStreamingSection])

  /** Accensione: un'azione per lista, non per voce (un misto si spegne intero). */
  const toggleActions = (items: CatalogEntryItem[]): CatalogToggle[] => {
    const actions = new Map<string, CatalogToggle>()
    for (const item of items) {
      let action = catalogToggle(item, streamingSelections, disabledCatalogIds)
      if (!action) continue
      // La riga copre tutte le sezioni della Top 10: si spegne la voce intera,
      // altrimenti spegnendo una sezione alla volta la prima sparirebbe.
      if (action.kind === "streamingSection" && items.length > 1) {
        const { service, country, source, variant } = action
        const sel = sanitizeGenericStreamingSelections(streamingSelections)?.find(
          (s) => s.service === service && s.chartSlug === country && s.source === (source ?? "auto") && (s.variant ?? null) === (variant ?? null),
        )
        if (sel && sel.sections.every((section) => items.some((i) => i.streamingSection === section))) {
          action = { kind: "streamingSelection", service, country, source, variant, section: action.section }
        }
      }
      // La voce intera si accende una volta sola, qualunque sezione la nomini.
      const whole = action.kind === "streamingSelection"
      actions.set(JSON.stringify(action, (key, value) => (whole && key === "section" ? undefined : value)), action)
    }
    return [...actions.values()]
  }

  const toggle = (name: string, items: CatalogEntryItem[]) => {
    const actions = toggleActions(items)
    const wasOn = items.every((i) => i.enabled)
    actions.forEach(run)
    if (wasOn) {
      toast(t("ui.catalogDisabledToast", { name }), {
        action: { label: t("ui.undo"), onClick: () => actions.forEach(run) },
      })
    }
  }

  const toggleHome = (items: CatalogEntryItem[]) => {
    const show = !items.every((i) => i.showInHome)
    for (const item of items) if (item.showInHome !== show) toggleCatalogHome(item.id)
  }

  /** `undefined` = Film e Serie hanno formati diversi. */
  const shapeOf = (items: CatalogEntryItem[]): CatalogShapeChoice | undefined => {
    const shapes = new Set(items.map((i) => catalogShapes?.[i.id] ?? null))
    return shapes.size === 1 ? [...shapes][0] : undefined
  }
  const setShape = (items: CatalogEntryItem[], shape: CatalogShapeChoice) => {
    for (const item of items) setCatalogShape(item.id, shape)
  }

  /** `undefined` = Film e Serie hanno layout diversi; `null` = automatico. */
  const layoutOf = (items: CatalogEntryItem[]): PosterLayout | null | undefined => {
    const layouts = new Set(items.map((i) => catalogLayouts?.[i.id] ?? null))
    return layouts.size === 1 ? [...layouts][0] : undefined
  }
  const setLayout = (items: CatalogEntryItem[], layout: PosterLayout | null) => {
    for (const item of items) setCatalogLayout(item.id, layout)
  }

  /** Testo di partenza del campo: il nome salvato, emoji comprese. */
  const editName = (group: CatalogRowGroup) => {
    const [first] = group.items
    if (!catalogRenames[first.id]) return group.defaultName
    if (group.items.length === 1) return first.storedName
    const suffix = labels.map((l) => ` — ${l}`).find((s) => first.storedName.endsWith(s))
    return suffix ? first.storedName.slice(0, -suffix.length) : first.storedName
  }
  const rename = (group: CatalogRowGroup, value: string) => {
    if (value.trim() === editName(group)) return
    for (const { id, value: name } of rowRenames(group, value, labels)) renameCatalog(id, name)
  }
  const isRenamed = (items: CatalogEntryItem[]) => items.some((i) => !!catalogRenames[i.id])
  const restoreName = (items: CatalogEntryItem[]) => {
    for (const item of items) renameCatalog(item.id, "")
  }

  const remove = (items: CatalogEntryItem[]) => {
    for (const baseId of new Set(items.flatMap((i) => (i.isCustom && i.customBaseId ? [i.customBaseId] : [])))) {
      void removeCustomCatalog(baseId)
    }
    const { streaming } = catalogDeletion(inventory, new Set(items.map((i) => i.id)), customCatalogs)
    if (streaming.length > 0) removeStreamingSelections(streaming)
  }

  /**
   * L'ordine con cui la Serie (o il Film) di `item` gli sta accanto e le due
   * voci si uniscono; null se non c'è una compagna che si possa unire.
   */
  const mergeOrder = (item: CatalogEntryItem): string[] | null => {
    for (const partner of inventory) {
      if (partner.id === item.id || !partner.enabled || partner.type === item.type) continue
      const [movie, series] = item.type === "movie" ? [item, partner] : [partner, item]
      const next = inventory.filter((c) => c.id !== series.id)
      next.splice(next.findIndex((c) => c.id === movie.id) + 1, 0, series)
      const merged = groupCatalogInventory(next.filter((c) => c.enabled), labels, animeName)
      if (merged.some((row) => row.key === `${movie.id}+${series.id}`)) return next.map((c) => c.id)
    }
    return null
  }

  return { toggle, toggleHome, shapeOf, setShape, layoutOf, setLayout, editName, rename, isRenamed, restoreName, remove, mergeOrder, setCatalogOrder }
}

export type RowCommands = ReturnType<typeof useRowCommands>
