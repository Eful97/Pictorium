"use client"

import React, { useEffect } from "react"
import { rowCovers } from "@/components/catalogs/catalog-data"
import { PosterStrip } from "@/components/PosterStrip"
import type { SimklCardItem } from "@/components/SimklCard"
import { useT } from "@/lib/contexts/TranslationContext"
import { posterUrl } from "@/lib/utils"

export interface CatalogRowSlot {
  key: "movie" | "series" | "all"
  items: SimklCardItem[]
  status: "loading" | "ready" | "error" | "noKey"
  /** Totale reale della lista (la striscia ne mostra al massimo 10). */
  total?: number
  /** Messaggio d'errore già tradotto. */
  error?: string
  /** Icona o nome della fonte di questo slot. */
  source?: React.ReactNode
  /** Avviso sulla riga (lista vecchia, data mancante, credito). */
  notice?: React.ReactNode
  /** Data di pubblicazione, mostrata nel menu (assente se la fonte non ne ha). */
  updatedAt?: number | null
}

interface CatalogRowProps {
  name: string
  /** Chiave sotto cui ricordare la locandina della luce. */
  coverKey?: string
  /** Variante della Top 10, per distinguere righe con lo stesso nome. */
  variantLabel?: string | null
  /** Una voce, oppure Film e Serie (affiancati). */
  slots: CatalogRowSlot[]
  savedKeys?: Set<string>
  onOpenGrid: (slot: CatalogRowSlot) => void
  onItemClick: (item: SimklCardItem, slot: CatalogRowSlot) => void
  onRetry: (slot: CatalogRowSlot) => void
  /** Maniglia di trascinamento, prima del nome. */
  handle?: React.ReactNode
  /** Interruttore e menu, a destra. */
  actions?: React.ReactNode
  /** Clic sul nome da computer. Da telefono il nome apre la griglia. */
  onRename?: () => void
  /** Campo di rinomina, al posto del nome. */
  editor?: React.ReactNode
}

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-orange"

export function CatalogRow({ name, coverKey = name, variantLabel, slots, savedKeys, onOpenGrid, onItemClick, onRetry, handle, actions, onRename, editor }: CatalogRowProps) {
  const { t } = useT()
  const covered = slots.find((s) => s.items.length > 0)?.items[0]
  const cover = covered?.poster_path || covered?.posterPath
  useEffect(() => { if (cover) rowCovers.set(coverKey, cover) }, [coverKey, cover])
  const [first] = slots
  if (!first) return null

  const paired = slots.length > 1
  const slotLabel = { movie: t("ui.movie"), series: t("ui.tvSeries"), all: t("ui.streamSectionMixed") }

  // Fonte, conteggio e avviso: solo da desktop.
  const meta = (slot: CatalogRowSlot) => {
    const count = slot.total ?? slot.items.length
    return (
      <div className="hidden min-w-0 items-center gap-2 text-[13px] text-muted md:flex">
        {slot.source}
        {slot.status === "ready" && count > 0 && (
          <button type="button" onClick={() => onOpenGrid(slot)} className={`min-h-11 cursor-pointer whitespace-nowrap rounded hover:text-foreground hover:underline ${FOCUS}`}>
            {count} {count === 1 ? t("ui.itemOne") : t("ui.itemMany")}
          </button>
        )}
        {slot.notice}
      </div>
    )
  }

  const body = (slot: CatalogRowSlot) =>
    slot.status === "ready" ? (
      // Clic sul fondo della striscia: griglia completa (i poster fermano la
      // propagazione). Da tastiera ci si arriva dal titolo.
      <div className="cursor-pointer" onClick={() => onOpenGrid(slot)}>
        <PosterStrip items={slot.items} savedKeys={savedKeys} onItemClick={(item) => onItemClick(item, slot)} />
      </div>
    ) : (
      // Stessa altezza della striscia: nessun salto quando arrivano i poster.
      <div className="flex h-(--rail-h) items-center justify-center gap-3 px-4 text-center text-xs text-muted" role="status">
        {slot.status === "loading" ? (
          <>
            <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-accent-orange/30 border-t-accent-orange" />
            {t("ui.loadingCatalogs")}
          </>
        ) : slot.status === "noKey" ? (
          t("ui.streamNoKeyNotice")
        ) : (
          <>
            <span>{slot.error}</span>
            <button type="button" onClick={() => onRetry(slot)} className={`btn-ghost min-h-11 shrink-0 px-3 ${FOCUS}`}>
              {t("ui.retry")}
            </button>
          </>
        )}
      </div>
    )

  const title = "block min-h-11 max-w-full truncate text-left text-[17px] font-semibold text-foreground md:text-[19px]"

  const desktop = () => typeof window.matchMedia === "function" && window.matchMedia("(min-width: 760px)").matches
  const nameClick = () => {
    if (onRename && desktop()) onRename()
    else onOpenGrid(first)
  }

  return (
    <article className="catalog-row" aria-label={name}>
      {cover && (
        <div aria-hidden="true" className="catalog-row__clip">
          <div className="catalog-row__glow" style={{ backgroundImage: `url(${posterUrl(cover, "w185")})` }} />
        </div>
      )}

      <div className="flex items-center gap-1 pr-1.5 pl-4 md:gap-2.5 md:pt-2 md:pr-2.5">
        {handle}
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {editor ?? (
            <h3 className="min-w-0 flex-1 md:flex-none">
              {paired && !onRename ? (
                <span className={`${title} leading-11`}>{name}</span>
              ) : (
                <button type="button" onClick={nameClick} title={t(onRename ? "ui.renameCatalog" : "ui.viewAll")} className={`${title} cursor-pointer rounded-lg ${FOCUS}`}>
                  {name}
                </button>
              )}
            </h3>
          )}
          {variantLabel && (
            <span className="shrink-0 rounded-md border border-border bg-surface2 px-2 py-0.5 text-[11px] font-medium text-muted">{variantLabel}</span>
          )}
          {!paired && meta(first)}
        </div>
        {actions}
      </div>

      <div className="overflow-hidden rounded-b-[18px]">
      {paired ? (
        <div className="grid lg:grid-cols-2">
          {slots.map((slot) => (
            <section key={slot.key} aria-label={slotLabel[slot.key]} className="min-w-0">
              <div className="flex items-center gap-2.5 px-4">
                <button type="button" onClick={() => onOpenGrid(slot)} title={t("ui.viewAll")} className={`min-h-11 shrink-0 cursor-pointer rounded text-[13px] font-semibold text-foreground hover:underline ${FOCUS}`}>
                  {slotLabel[slot.key]}
                </button>
                {meta(slot)}
              </div>
              {body(slot)}
            </section>
          ))}
        </div>
      ) : (
        body(first)
      )}
      </div>
    </article>
  )
}
