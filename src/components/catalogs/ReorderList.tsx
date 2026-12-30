"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, GripVertical, Trash2 } from "lucide-react"
import { catalogDeletion, type CatalogEntryItem, type CatalogRowGroup } from "@/lib/catalog-inventory"
import { ANIME_FREE_ORDER_MARKER, isAnimeBuiltinCatalogId } from "@/lib/catalog-definitions"
import { moveKeys, reorderedIds, type ReorderMove } from "@/lib/catalog-reorder"
import { usePSelector } from "@/lib/context"
import { Toggle } from "@/components/Toggle"
import { useT } from "@/lib/contexts/TranslationContext"
import { rowCovers } from "@/components/catalogs/catalog-data"
import { posterUrl } from "@/lib/utils"
import { genericJwServiceKey } from "@/lib/streaming-catalogs"
import { PROVIDER_GLASS_BRAND_PALETTE } from "@/lib/provider-brand-palette"

const ICON_BUTTON = "flex h-11 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:text-foreground hover:bg-surface2 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange disabled:opacity-25 disabled:hover:bg-transparent"
const BAR_BUTTON = "flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-surface2 px-3 text-xs font-semibold text-foreground transition active:scale-95 disabled:opacity-40"
/** Fascia ai bordi della finestra in cui il trascinamento scorre la pagina. */
const EDGE = 80
const EASE = "cubic-bezier(.2,.8,.2,1)"

interface ReorderListProps {
  rows: CatalogRowGroup[]
  inventory: readonly CatalogEntryItem[]
  onOrder: (ids: string[]) => void
  onRemove: (items: CatalogEntryItem[]) => void
  onToggle: (row: CatalogRowGroup) => void
  /** Riga già in trascinamento (partito dalla maniglia della riga normale). */
  initialDrag?: string | null
}

/** Servizi fuori dalla palette dei poster. */
const EXTRA_COLORS: Record<string, string> = { rai: "#1B6CF2", discovery: "#2DB5A5", "discovery-plus": "#2DB5A5", infinity: "#E6007E" }

function platformColor(item: CatalogEntryItem): string | undefined {
  const service = item.streamingService ?? /^(?:pictorium|posterium)-([a-z]+)-/.exec(item.id)?.[1]
  if (!service) return undefined
  const key = genericJwServiceKey(service)
  if (!key) return EXTRA_COLORS[service]
  return PROVIDER_GLASS_BRAND_PALETTE[key === "now" ? "sky" : key]
}

/** Colore della piattaforma; le altre righe usano la locandina già vista, se c'è. */
function RowGlow({ row }: { row: CatalogRowGroup }) {
  const color = platformColor(row.items[0])
  const cover = rowCovers.get(row.key)
  if (!color && !cover) return null
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]">
      <span
        className="catalog-row__glow reorder-glow"
        style={color ? { backgroundColor: color } : { backgroundImage: `url(${posterUrl(cover!, "w185")})` }}
      />
    </span>
  )
}

export function ReorderList({ rows, inventory, onOrder, onRemove, onToggle, initialDrag = null }: ReorderListProps) {
  const { t } = useT()
  const customCatalogs = usePSelector((v) => v.customCatalogs)
  const free = usePSelector((v) => v.catalogOrder).includes(ANIME_FREE_ORDER_MARKER)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [armed, setArmed] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ key: string; over: number | null } | null>(initialDrag ? { key: initialDrag, over: null } : null)

  const isAnime = (row: CatalogRowGroup) => row.items.every((i) => isAnimeBuiltinCatalogId(i.id))
  const keys = rows.map((r) => r.key)
  const animeKeys = new Set(rows.filter(isAnime).map((r) => r.key))
  /** Finché non li si sposta, gli anime restano in fondo: le altre righe non li scavalcano. */
  const scopeFor = (moving: ReadonlySet<string>) =>
    free || [...moving].some((k) => animeKeys.has(k)) ? keys : keys.filter((k) => !animeKeys.has(k))
  const chosen = keys.filter((k) => selected.has(k))
  /** Una riga scelta porta con sé le altre scelte. */
  const movingFor = (key: string): ReadonlySet<string> => new Set(selected.has(key) ? chosen : [key])

  const orderFor = (moving: ReadonlySet<string>, move: ReorderMove) => {
    const scope = scopeFor(moving)
    return [...moveKeys(scope, moving, move), ...keys.filter((k) => !scope.includes(k))]
  }

  /** Salva lo spostamento; false se non cambia nulla. */
  const apply = (moving: ReadonlySet<string>, move: ReorderMove) => {
    const byKey = new Map(rows.map((r) => [r.key, r.items.map((i) => i.id)]))
    const next = orderFor(moving, move)
    const all = inventory.map((i) => i.id)
    const ids = reorderedIds(all, next.map((k) => byKey.get(k)!))
    if (ids.join() === all.join()) return false
    // Anime di nuovo tutti in coda: torna la regola "in fondo".
    const moved = animeKeys.size > 0 && next.slice(-animeKeys.size).some((k) => !animeKeys.has(k))
    onOrder(moved ? [...ids, ANIME_FREE_ORDER_MARKER] : ids)
    return true
  }

  // Trascinando, le righe scivolano già al posto che avranno; con i pulsanti
  // scivolano dal vecchio al nuovo. Posizioni di layout: le trasformazioni non le toccano.
  const list = useRef<HTMLUListElement>(null)
  const tops = useRef(new Map<string, number>())
  const order = useRef("")
  const dropped = useRef(false)
  useLayoutEffect(() => {
    const els = Array.from(list.current?.children ?? []) as HTMLElement[]
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    const shift = new Map<string, number>()
    if (drag && drag.over !== null && els.length > 1) {
      const gap = els[1].offsetTop - els[0].offsetTop - els[0].offsetHeight
      let y = els[0].offsetTop
      for (const key of orderFor(movingFor(drag.key), { to: drag.over })) {
        const el = els[keys.indexOf(key)]
        shift.set(key, y - el.offsetTop)
        y += el.offsetHeight + gap
      }
    }
    const changed = order.current !== keys.join()
    els.forEach((el, i) => {
      const dy = shift.get(keys[i])
      el.style.transition = drag && !still ? `transform 220ms ${EASE}, scale 150ms, box-shadow 150ms` : ""
      el.style.transform = dy ? `translateY(${dy}px)` : ""
      const before = tops.current.get(keys[i])
      if (changed && !dropped.current && !still && before !== undefined && before !== el.offsetTop) {
        el.animate?.([{ transform: `translateY(${before - el.offsetTop}px)` }, { transform: "translateY(0)" }], { duration: 260, easing: EASE })
      }
      tops.current.set(keys[i], el.offsetTop)
    })
    if (changed) { order.current = keys.join(); dropped.current = false }
  })

  // Ascoltatori sulla finestra: valgono anche se il dito o il mouse sono partiti
  // da una maniglia che intanto non c'è più (riga normale → Riordina).
  const live = useRef({ drag, apply, movingFor })
  useEffect(() => { live.current = { drag, apply, movingFor } })
  const dragKey = drag?.key
  useEffect(() => {
    if (!dragKey) return
    let y: number | null = null
    let frame = 0
    const scroll = () => {
      if (y !== null) {
        const speed = y < EDGE ? y - EDGE : y > window.innerHeight - EDGE ? y - (window.innerHeight - EDGE) : 0
        if (speed) window.scrollBy(0, speed / 4)
      }
      frame = requestAnimationFrame(scroll)
    }
    const move = (e: PointerEvent) => {
      y = e.clientY
      // La riga sotto il puntatore si legge dal layout: quelle in movimento non contano.
      const els = Array.from(list.current?.children ?? []) as HTMLElement[]
      const top = y - (list.current?.getBoundingClientRect().top ?? 0)
      const at = els.findIndex((el) => top < el.offsetTop + el.offsetHeight)
      const over = at < 0 ? els.length - 1 : at
      setDrag((d) => (d && d.over !== over ? { ...d, over } : d))
    }
    const end = () => {
      const { drag: current, apply: commit, movingFor: group } = live.current
      if (current && current.over !== null) dropped.current = commit(group(current.key), { to: current.over })
      setDrag(null)
    }
    const cancel = () => setDrag(null)
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") cancel() }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", cancel)
    window.addEventListener("keydown", escape)
    frame = requestAnimationFrame(scroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", end)
      window.removeEventListener("pointercancel", cancel)
      window.removeEventListener("keydown", escape)
    }
  }, [dragKey])

  // Spostando una riga il browser può togliere il fuoco: torna sul comando usato.
  const refocus = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (refocus.current && document.activeElement === document.body) refocus.current.focus()
    refocus.current = null
  })
  const act = (el: HTMLElement, key: string, move: ReorderMove) => {
    refocus.current = el
    apply(movingFor(key), move)
  }

  const items = rows.filter((r) => selected.has(r.key)).flatMap((r) => r.items)
  const deletion = catalogDeletion(inventory, new Set(items.map((i) => i.id)), customCatalogs)
  const deletable = deletion.streaming.length + deletion.custom.reduce((n, c) => n + c.derivedIds.length, 0)
  const signature = items.map((i) => i.id).sort().join()
  const all = rows.length > 0 && rows.every((r) => selected.has(r.key))
  const select = (next: ReadonlySet<string>) => { setSelected(next); setArmed(null) }
  const toggleOne = (key: string) => {
    const next = new Set(selected)
    if (!next.delete(key)) next.add(key)
    select(next)
  }
  const movers: Array<[string, ReorderMove, typeof ArrowUp]> = [
    ["ui.moveTop", "top", ArrowUpToLine],
    ["ui.moveUp1", "up", ArrowUp],
    ["ui.moveDown1", "down", ArrowDown],
    ["ui.moveBottom", "bottom", ArrowDownToLine],
  ]

  return (
    <div>
      <div className="sticky top-2 z-30 mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface px-3 py-2">
        <label className="flex min-h-9 items-center gap-2 text-xs font-semibold text-foreground">
          <input type="checkbox" className="h-4 w-4 accent-accent-orange" checked={all} onChange={() => select(all ? new Set() : new Set(rows.map((r) => r.key)))} />
          {chosen.length || selected.size ? t("ui.selectedCount", { count: selected.size }) : t("ui.selectAll")}
        </label>
        {selected.size > 0 && (
          <div className="ml-auto flex flex-wrap items-center gap-1">
            {movers.map(([label, move, Icon]) => (
              <button key={label} type="button" aria-label={t(label)} title={t(label)} disabled={chosen.length === 0} className={ICON_BUTTON} onClick={(e) => { refocus.current = e.currentTarget; apply(new Set(chosen), move) }}>
                <Icon className="h-4 w-4" aria-hidden="true" />
              </button>
            ))}
            {deletable > 0 && (
              <button
                type="button"
                className={`${BAR_BUTTON} ${armed === signature ? "border-danger text-danger" : ""}`}
                onClick={() => {
                  if (armed !== signature) { setArmed(signature); return }
                  onRemove(items)
                  select(new Set())
                }}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                {armed === signature ? t("ui.confirmDeleteCatalog") : t("ui.deleteSelected", { count: deletable })}
              </button>
            )}
            <button type="button" className={BAR_BUTTON} onClick={() => select(new Set())}>{t("ui.deselect")}</button>
          </div>
        )}
      </div>

      <ul ref={list} className="relative grid grid-cols-1 gap-1.5">
        {rows.map((row) => {
          const index = keys.indexOf(row.key)
          const scope = scopeFor(movingFor(row.key))
          const moving = drag !== null && movingFor(drag.key).has(row.key)
          return (
            <li
              key={row.key}
              // Tutta la riga seleziona; i comandi fanno il loro. Da tastiera c'è la casella.
              onClick={(e) => { if (!(e.target as HTMLElement).closest("button, input, a, label")) toggleOne(row.key) }}
              className={`cursor-pointer relative isolate flex items-center gap-1 rounded-xl border bg-surface px-1.5 sm:gap-2 sm:px-2 ${selected.has(row.key) ? "border-accent-orange" : "border-border"} ${moving ? "z-10 scale-[1.02] border-accent-orange shadow-xl shadow-black/40" : ""}`}
            >
              <RowGlow row={row} />
                <button
                  type="button"
                  aria-label={`${t("ui.dragOne")}: ${row.name}`}
                  title={t("ui.dragOne")}
                  className={`${ICON_BUTTON} cursor-grab touch-none!`}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return
                    e.preventDefault()
                    setDrag({ key: row.key, over: null })
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
                    e.preventDefault()
                    act(e.currentTarget, row.key, e.key === "ArrowUp" ? "up" : "down")
                  }}
                >
                  <GripVertical className="h-4 w-4" aria-hidden="true" />
                </button>
              <input
                type="checkbox"
                className="h-4 w-4 shrink-0 accent-accent-orange"
                aria-label={row.name}
                checked={selected.has(row.key)}
                onChange={() => toggleOne(row.key)}
              />
              <span className="min-w-0 flex-1 py-1.5">
                <span className="block truncate text-sm font-semibold text-foreground">{row.name}</span>
                <span className="block truncate text-xs text-muted">
                  {row.items.map((i) => t(i.type === "movie" ? "ui.movie" : i.type === "series" ? "ui.tvSeries" : "ui.streamSectionMixed")).join(" · ")}
                </span>
              </span>
              <Toggle value onChange={() => onToggle(row)} label={`${row.name} — Stremio`} title={t("ui.disableStremio")} />
              {movers.map(([label, move, Icon]) => {
                const single = move === "up" ? "ui.moveUp" : move === "down" ? "ui.moveDown" : label
                const edge = move === "up" || move === "top" ? index === 0 : index >= scope.length - 1
                return (
                  <button
                    key={label}
                    type="button"
                    aria-label={`${t(single)}: ${row.name}`}
                    title={t(single)}
                    disabled={edge && !selected.has(row.key)}
                    className={`${ICON_BUTTON} ${move === "top" || move === "bottom" ? "hidden sm:flex" : ""}`}
                    onClick={(e) => act(e.currentTarget, row.key, move)}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </button>
                )
              })}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
