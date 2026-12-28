"use client"

import React, { useEffect, useRef, useState } from "react"
import { FileText } from "lucide-react"
import type { Mapping } from "@/lib/types"
import { ZoneRow } from "@/components/ZoneRow"
import { loadFallbackPoster } from "@/lib/fallback-poster"

/**
 * Row of the "Trame" list (zona Ordinamenti): title with a hand-written plot.
 * Settings-only records have no poster, so a plot icon stands in; the plot
 * preview is clamped to three lines.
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
  return (
    <ZoneRow rowRef={rowRef} testId="plot-row" editTestId="plot-edit" resetTestId="plot-reset" idx={idx} mapping={mapping}
      poster={mapping.posterPath || fallbackPoster} placeholder={<FileText className="w-5 h-5" />}
      busy={busy} selectMode={selectMode} selected={selected} onOpen={onOpen} onReset={onReset} onToggle={onToggle}>
      <p className="mt-1.5 max-w-[72ch] text-sm leading-relaxed text-zinc-300 line-clamp-3 whitespace-pre-line break-words" data-testid="plot-preview">
        {mapping.customPlot}
      </p>
    </ZoneRow>
  )
})
