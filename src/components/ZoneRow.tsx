"use client"

import React, { type ReactNode, type Ref } from "react"
import { CheckSquare, Pencil, RotateCcw, Square } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { posterUrl } from "@/lib/utils"
import type { Mapping } from "@/lib/types"
import { fadeOnLoad } from "@/lib/motion"

/**
 * Wide row shared by the two lists of the Ordinamenti zone (season orders and
 * plots): original TMDB poster, title, the list's own content and the two
 * actions. The glow is a blurred copy of that same poster.
 */
export function ZoneRow({ rowRef, testId, editTestId, resetTestId, idx, mapping, poster, placeholder, busy, selectMode, selected, onOpen, onReset, onToggle, children }: {
  rowRef: Ref<HTMLLIElement>
  testId: string
  editTestId: string
  resetTestId: string
  idx: number
  mapping: Mapping
  poster: string | null
  placeholder: ReactNode
  busy: boolean
  selectMode: boolean
  selected: boolean
  onOpen: (mapping: Mapping) => void
  onReset: (mapping: Mapping) => void
  onToggle: (key: string) => void
  children: ReactNode
}) {
  const { t } = useT()
  const key = `${mapping.mediaType}:${mapping.tmdbId}`
  const actionCls = "h-11 inline-flex sm:flex-none items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"
  const src = poster ? posterUrl(poster, "w185") : null

  return (
    <li
      ref={rowRef}
      data-testid={testId}
      className={`row-cv group min-w-0 ${idx < 12 ? "animate-stagger-in" : ""}`}
      style={idx < 12 ? { animationDelay: `${Math.min(idx * 30, 300)}ms` } : undefined}
    >
      <div
        onClick={selectMode ? () => onToggle(key) : undefined}
        onKeyDown={selectMode ? (event) => {
          if (event.key === " " || event.key === "Enter") { event.preventDefault(); onToggle(key) }
        } : undefined}
        role={selectMode ? "checkbox" : undefined}
        aria-checked={selectMode ? selected : undefined}
        aria-label={selectMode ? mapping.title : undefined}
        tabIndex={selectMode ? 0 : undefined}
        className={`surface-card relative isolate overflow-hidden flex flex-wrap sm:flex-nowrap items-center gap-x-3.5 gap-y-3 sm:gap-x-5 rounded-2xl border p-3.5 sm:p-4 ${selectMode ? "cursor-pointer" : ""} ${selected ? "border-blue-400/60 bg-blue-500/[0.08]" : "border-white/10"} transition-colors hover:border-white/20`}
      >
        {src && (
          // eslint-disable-next-line @next/next/no-img-element -- blurred copy of the poster below
          <img src={src} alt="" aria-hidden="true" loading="lazy" decoding="async" className="pointer-events-none absolute -left-10 -top-14 -z-10 h-64 w-72 object-cover opacity-30 blur-[60px] saturate-[1.7]" />
        )}
        {selectMode && (
          <span className="shrink-0 text-blue-400" aria-hidden="true">
            {selected ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5 text-zinc-500" />}
          </span>
        )}
        <button
          type="button"
          onClick={selectMode ? undefined : () => onOpen(mapping)}
          tabIndex={selectMode ? -1 : undefined}
          aria-label={`${t("ui.orderingEdit")}: ${mapping.title}`}
          className="shrink-0 w-[72px] sm:w-24 aspect-[2/3] rounded-xl overflow-hidden bg-black/40 shadow-lg shadow-black/50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"
        >
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element -- TMDB dynamic URL
            <img {...fadeOnLoad} src={src} alt="" loading="lazy" decoding="async" draggable={false} className="w-full h-full object-cover" />
          ) : (
            <span className="w-full h-full flex items-center justify-center text-zinc-600" aria-hidden="true">{placeholder}</span>
          )}
        </button>

        <div className="flex-1 min-w-0">
          <p className="text-lg font-bold tracking-tight text-foreground truncate">{mapping.title}</p>
          {children}
        </div>

        {!selectMode && (
          <div className="flex w-full sm:w-auto shrink-0 items-center gap-2">
            <button type="button" onClick={() => onOpen(mapping)} aria-label={`${t("ui.orderingEdit")}: ${mapping.title}`} data-testid={editTestId}
              className={`${actionCls} flex-1 bg-foreground text-background`}>
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              {t("ui.orderingEdit")}
            </button>
            <button type="button" onClick={() => onReset(mapping)} disabled={busy} aria-label={`${t("ui.orderingReset")}: ${mapping.title}`} title={t("ui.orderingReset")} data-testid={resetTestId}
              className={`${actionCls} shrink-0 bg-white/[0.09] text-foreground hover:bg-red-500/15 hover:text-red-300`}>
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t("ui.orderingReset")}</span>
            </button>
          </div>
        )}
      </div>
    </li>
  )
}
