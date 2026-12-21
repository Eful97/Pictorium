"use client"

import React, { useEffect, useRef, useState } from "react"
import { CheckSquare, FileText, Pencil, RotateCcw, Square } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { posterUrl } from "@/lib/utils"
import type { Mapping } from "@/lib/types"
import { loadFallbackPoster } from "@/lib/fallback-poster"

/**
 * Row of the "Trame" list (zona Ordinamenti): title with a hand-written plot.
 * Settings-only records have no poster, so a plot icon stands in; the plot
 * preview is clamped to two lines.
 */
export const PlotRow = React.memo(function PlotRow({
  mapping,
  idx,
  tmdbKey,
  lang,
  busy,
  selectMode,
  selected,
  onOpen,
  onReset,
  onToggle,
}: {
  mapping: Mapping
  idx: number
  tmdbKey: string | null | undefined
  lang: string | null | undefined
  busy: boolean
  selectMode: boolean
  selected: boolean
  onOpen: (mapping: Mapping) => void
  onReset: (mapping: Mapping) => void
  onToggle: (key: string) => void
}) {
  const { t } = useT()
  const key = `${mapping.mediaType}:${mapping.tmdbId}`
  const rowRef = useRef<HTMLLIElement>(null)
  const [visible, setVisible] = useState(false)
  const [fallbackPoster, setFallbackPoster] = useState<string | null>(null)
  const needsPoster = !mapping.posterPath

  // A plot-only record has no saved poster: the first TMDB poster stands in,
  // resolved only once the row scrolls into view (one request per title).
  useEffect(() => {
    if (!needsPoster || visible) return
    const el = rowRef.current
    if (!el || typeof IntersectionObserver === "undefined") { setVisible(true); return }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setVisible(true); observer.disconnect() }
    }, { rootMargin: "200px" })
    observer.observe(el)
    return () => observer.disconnect()
  }, [needsPoster, visible])

  useEffect(() => {
    if (!needsPoster || !visible) return
    let active = true
    void loadFallbackPoster(mapping.tmdbId, mapping.mediaType, lang, tmdbKey).then((path) => { if (active) setFallbackPoster(path) })
    return () => { active = false }
  }, [needsPoster, visible, mapping.tmdbId, mapping.mediaType, lang, tmdbKey])
  const actionCls = "h-9 inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition duration-150 active:scale-95 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"

  return (
    <li
      ref={rowRef}
      data-testid="plot-row"
      className={`group min-w-0 ${idx < 12 ? "animate-stagger-in" : ""}`}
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
        className={`surface-card flex items-center gap-3 rounded-2xl border p-2.5 ${selectMode ? "cursor-pointer" : ""} ${selected ? "border-blue-400/60 bg-blue-500/[0.08]" : "border-white/10"} shadow-lg transition duration-300 ease-out hover:border-white/20`}
      >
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
          className="shrink-0 w-14 aspect-[2/3] rounded-lg overflow-hidden bg-black/40 border border-white/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"
        >
          {mapping.posterPath || fallbackPoster ? (
            // eslint-disable-next-line @next/next/no-img-element -- TMDB dynamic URL
            <img
              src={posterUrl(mapping.posterPath || fallbackPoster || "", "w185")}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.06]"
            />
          ) : (
            <span className="w-full h-full flex items-center justify-center text-zinc-600" aria-hidden="true">
              <FileText className="w-5 h-5" />
            </span>
          )}
        </button>

        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-semibold text-foreground truncate">{mapping.title}</p>
          <p className="mt-1 text-xs text-zinc-300 line-clamp-2 whitespace-pre-line break-words" data-testid="plot-preview">
            {mapping.customPlot}
          </p>
        </div>

        {!selectMode && (
          <div className="shrink-0 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpen(mapping)}
              aria-label={`${t("ui.orderingEdit")}: ${mapping.title}`}
              data-testid="plot-edit"
              className={`${actionCls} border-white/10 bg-white/[0.06] text-zinc-100 hover:bg-white/[0.12] w-9 sm:w-auto`}
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t("ui.orderingEdit")}</span>
            </button>
            <button
              type="button"
              onClick={() => onReset(mapping)}
              disabled={busy}
              aria-label={`${t("ui.orderingReset")}: ${mapping.title}`}
              title={t("ui.orderingReset")}
              data-testid="plot-reset"
              className={`${actionCls} w-9 border-white/10 bg-transparent text-zinc-400 hover:text-red-300 hover:bg-red-500/10 hover:border-red-400/30`}
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </li>
  )
})
