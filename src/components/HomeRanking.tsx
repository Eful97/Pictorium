"use client"

import { useRef, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { usePosterEditorOptional } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"
import { getRegionDef } from "@/lib/regions"
import { rankingTitle } from "@/lib/ranking-title"
import { fadeOnLoad, preferredScrollBehavior } from "@/lib/motion"

const MAX = 10
const TYPES = [
  { type: "movie", label: "ui.movie" },
  { type: "tv", label: "ui.tvSeries" },
] as const

/** Today's ranking under the hero, movies or series (separate numbering). Raw
 *  TMDB posters (no server render), click opens the title editor. */
export function HomeRanking() {
  const trending = usePSelector((v) => v.trending)
  const posterUrl = usePSelector((v) => v.posterUrl)
  const titleOf = usePSelector((v) => v.titleOf)
  const navigateToPoster = usePSelector((v) => v.navigateToPoster)
  const region = getRegionDef(usePosterEditorOptional()?.defaultRegion)
  const { t, lang } = useT()
  const [chosen, setChosen] = useState<"movie" | "tv">("movie")
  const list = useRef<HTMLUListElement>(null)
  // One "page" of the row; right-to-left rows scroll with negative offsets.
  const scrollRow = (step: 1 | -1) => {
    const el = list.current
    if (el) el.scrollBy({ left: (getComputedStyle(el).direction === "rtl" ? -step : step) * el.clientWidth, behavior: preferredScrollBehavior() })
  }

  const rows = TYPES.map((row) => ({
    ...row,
    items: trending.filter((i) => i.media_type === row.type && i.poster_path).sort((a, b) => a.rank - b.rank).slice(0, MAX),
  })).filter((row) => row.items.length)
  if (!rows.length) return null
  const row = rows.find((r) => r.type === chosen) ?? rows[0]

  return (
    <section className="home-ranking">
      <div className="home-ranking-head">
        <h2 id="home-ranking-title">{rankingTitle(t, region, lang)}</h2>
        {rows.length > 1 && (
          <div className="home-ranking-tabs">
            {rows.map((r) => (
              <button type="button" key={r.type} aria-pressed={r.type === row.type} onClick={() => setChosen(r.type)}>{t(r.label)}</button>
            ))}
          </div>
        )}
        {row.items.length > 1 && (
          <div className="home-ranking-arrows">
            <button type="button" aria-label={t("ui.scrollPrev")} onClick={() => scrollRow(-1)}><ChevronLeft className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" /></button>
            <button type="button" aria-label={t("ui.scrollNext")} onClick={() => scrollRow(1)}><ChevronRight className="w-4 h-4 rtl:-scale-x-100" aria-hidden="true" /></button>
          </div>
        )}
      </div>
      {/* A new element per type, so the switch starts again from the first title. */}
      <ul key={row.type} ref={list} aria-labelledby="home-ranking-title">
        {row.items.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => navigateToPoster(item)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- original TMDB poster */}
              <img {...fadeOnLoad} src={posterUrl(item.poster_path!, "w342")} alt={titleOf(item)} loading="lazy" decoding="async" />
              <span aria-hidden="true">{item.rank}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
