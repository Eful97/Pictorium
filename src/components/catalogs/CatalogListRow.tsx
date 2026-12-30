"use client"

import { useEffect, useRef, useState } from "react"
import { posterLayoutName } from "@/components/PosterLayoutPicker"
import { PublicationLine } from "@/components/PublicationLine"
import type { SimklCardItem } from "@/components/SimklCard"
import { Toggle } from "@/components/Toggle"
import { isCatalogDeletable, type CatalogEntryItem, type CatalogRowGroup } from "@/lib/catalog-inventory"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { genericVariantLabel } from "@/lib/streaming-catalogs"
import { POSTER_LAYOUTS } from "@/lib/types"
import { CatalogRow, type CatalogRowSlot } from "./CatalogRow"
import { RowMenu, type RowMenuSection } from "./RowMenu"
import { useCatalogSlot } from "./useCatalogSlot"
import type { RowCommands } from "./useRowCommands"

interface CatalogListRowProps {
  group: CatalogRowGroup
  savedKeys: Set<string>
  commands: RowCommands
  /** Maniglia per riordinare (solo computer). */
  handle?: React.ReactNode
  registerRefresh: (key: string, refresh: (() => Promise<boolean>) | null) => void
  refreshAll: () => void
  /** Aggiorna solo le fonti di queste voci. */
  onRefresh: (items: CatalogEntryItem[]) => void
  onOpenGrid: (entry: CatalogEntryItem, slot: CatalogRowSlot) => void
  onItemClick: (item: SimklCardItem, entry: CatalogEntryItem) => void
  /** Presente sulle righe Film+Serie. */
  onSplit?: () => void
  /** Presente sulle righe singole con una compagna. */
  onMerge?: () => void
}

/** Una riga della pagina: carica i suoi dati quando si avvicina allo schermo. */
export function CatalogListRow({ group, savedKeys, commands, handle, registerRefresh, refreshAll, onRefresh, onOpenGrid, onItemClick, onSplit, onMerge }: CatalogListRowProps) {
  const { t } = useT()
  const customCatalogs = usePSelector((v) => v.customCatalogs)
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)

  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === "undefined") {
      setNear(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        setNear(true)
        observer.disconnect()
      },
      { rootMargin: "200px" },
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])

  // Al massimo due voci per riga (Film e Serie).
  const first = useCatalogSlot(group.items[0], near, registerRefresh, refreshAll)
  const second = useCatalogSlot(group.items[1] ?? null, near, registerRefresh, refreshAll)
  const loaded = [first, second].filter((s) => s !== null)
  const indexOf = (slot: CatalogRowSlot) => loaded.findIndex((s) => s.slot.key === slot.key)
  // Variante uguale per tutte le voci: sta accanto al nome; altrimenti sulla sua metà.
  const variant = group.items.every((i) => i.streamingVariant === group.items[0].streamingVariant) ? group.items[0].streamingVariant : null
  const { items, name } = group

  const startRename = () => setEditing(commands.editName(group))
  const save = () => {
    if (editing !== null) commands.rename(group, editing)
    setEditing(null)
  }

  const layout = commands.layoutOf(items)
  const layoutLabel = layout ? posterLayoutName(layout, t) : null

  const sections = (): RowMenuSection[] => {
    const home = items.every((i) => i.showInHome) ? true : items.some((i) => i.showInHome) ? "mixed" : false
    const shape = commands.shapeOf(items)
    const custom = items[0].isCustom ? customCatalogs.find((c) => c.id === items[0].customBaseId) : undefined
    let host: string | undefined
    if (custom) {
      const url = custom.addon?.manifestUrl ?? custom.url
      try { host = new URL(url).hostname } catch { host = url }
    }
    const dated = loaded.filter((s) => s.slot.updatedAt !== undefined)
    const deletable = items.filter(isCatalogDeletable)
    // Un misto personale sparisce intero anche se la riga è solo una metà.
    const bothHalves = custom?.type === "mixed"

    return [
      {
        items: [
          { label: t("ui.renameCatalog"), onSelect: startRename },
          ...(commands.isRenamed(items) ? [{ label: t("ui.restoreName"), onSelect: () => commands.restoreName(items) }] : []),
          { label: t("ui.disableStremio"), onSelect: () => commands.toggle(name, items), className: "md:hidden" },
          { label: t("ui.showInHome"), kind: "check" as const, checked: home as boolean | "mixed", onSelect: () => commands.toggleHome(items) },
        ],
        note: home === "mixed" ? t("ui.homeDiffers") : undefined,
      },
      {
        title: t("ui.posterShape"),
        items: ([[null, "ui.catalogShapeFollowGlobal"], ["poster", "ui.posterShapePortrait"], ["landscape", "ui.posterShapeLandscape"]] as const).map(
          ([value, key]) => ({ label: t(key), kind: "radio" as const, checked: shape === value, onSelect: () => commands.setShape(items, value) }),
        ),
        note: shape === undefined ? t("ui.shapeDiffers") : undefined,
      },
      {
        items: [{
          label: t("ui.catalogLayout"),
          value: layout === undefined ? undefined : layoutLabel ?? t("ui.catalogLayoutAuto"),
          sub: {
            items: [null, ...POSTER_LAYOUTS].map((value) => ({
              label: value ? posterLayoutName(value, t) : t("ui.catalogLayoutAuto"),
              kind: "radio" as const,
              checked: layout === value,
              onSelect: () => commands.setLayout(items, value),
            })),
            note: t("ui.catalogLayoutNote"),
          },
        }],
        note: layout === undefined ? t("ui.layoutsDiffer") : undefined,
      },
      {
        items: [
          ...(onSplit ? [{ label: t("ui.splitRow"), onSelect: onSplit }] : []),
          ...(onMerge ? [{ label: t("ui.mergeRow"), onSelect: onMerge }] : []),
          { label: t("ui.refreshNow"), onSelect: () => onRefresh(items) },
        ],
        note: (custom || dated.length > 0) && (
          <>
            {custom && <div className="truncate">{custom.name} · {custom.addon ? `${host} · ${custom.addon.catalogId}` : host}</div>}
            {dated.map((s) => (
              <div key={s.slot.key} className="flex flex-wrap gap-x-1.5">
                {dated.length > 1 && <span>{t(s.slot.key === "movie" ? "ui.movie" : "ui.tvSeries")}:</span>}
                <PublicationLine value={s.slot.updatedAt ?? null} />
              </div>
            ))}
          </>
        ),
      },
      ...(deletable.length > 0
        ? [{
            items: [{
              label: t(bothHalves ? "ui.deleteBothHalves" : "ui.deleteCatalog"),
              confirm: t("ui.confirmDeleteCatalog"),
              danger: true,
              onSelect: () => commands.remove(deletable),
            }],
          }]
        : []),
    ]
  }

  // Film e Serie separati possono avere lo stesso nome: il tipo li distingue.
  const type = onMerge && items.length === 1 ? items[0].type : null
  const kind = type === "movie" ? t("ui.movie") : type === "series" ? t("ui.tvSeries") : null
  const typeLabel = kind && !name.endsWith(kind) ? kind : null

  return (
    <div ref={ref} className="min-w-0">
      <CatalogRow
        name={name}
        coverKey={group.key}
        variantLabel={[variant ? genericVariantLabel(variant) : null, typeLabel, layoutLabel].filter(Boolean).join(" · ") || null}
        slots={loaded.map((s, i) => {
          const own = !variant && items[i].streamingVariant
          if (!own) return s.slot
          return { ...s.slot, source: <>{s.slot.source}<span className="rounded-md border border-border bg-surface2 px-2 py-0.5 text-[11px] font-medium">{genericVariantLabel(own)}</span></> }
        })}
        savedKeys={savedKeys}
        handle={handle}
        onOpenGrid={(slot) => onOpenGrid(items[indexOf(slot)], slot)}
        onItemClick={(item, slot) => onItemClick(item, items[indexOf(slot)])}
        onRetry={(slot) => loaded[indexOf(slot)].retry()}
        onRename={startRename}
        editor={editing === null ? undefined : (
          <form className="min-w-0 flex-1 py-1 md:max-w-sm" onSubmit={(e) => { e.preventDefault(); save() }}>
            <input
              autoFocus
              value={editing}
              aria-label={t("ui.renameCatalog")}
              onChange={(e) => setEditing(e.target.value)}
              onBlur={save}
              onKeyDown={(e) => { if (e.key === "Escape") setEditing(null) }}
              className="min-h-11 w-full min-w-0 rounded-xl bg-surface2 px-3 text-[15px] text-foreground focus-visible:outline-2 focus-visible:outline-accent-orange"
            />
            <span className="block truncate px-1 text-xs text-muted">{t("ui.origName", { name: group.defaultName })}</span>
          </form>
        )}
        actions={
          <>
            <span className="hidden md:inline-flex">
              <Toggle value onChange={() => commands.toggle(name, items)} label={`${name} — Stremio`} title={t("ui.disableStremio")} />
            </span>
            <RowMenu label={name} sections={sections()} />
          </>
        }
      />
    </div>
  )
}
