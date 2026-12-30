"use client"

import { Fragment, type MouseEvent } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { usePosterEditorOptional } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"
import { getRegionDef, regionName } from "@/lib/regions"
import { fadeOnLoad, preferredScrollBehavior } from "@/lib/motion"

const MAX = 10
const ROWS = [
  { type: "movie", label: "ui.movie" },
  { type: "tv", label: "ui.tvSeries" },
] as const

/** Classifiche di oggi sotto l'hero, una riga per film e una per serie (hanno
 *  numerazioni separate). Poster TMDB grezzi (zero render server), click →
 *  editor del titolo. Senza classifiche non compare. */
/** Scorre di una "pagina" la riga che segue l'intestazione del bottone. */
function scrollRow(e: MouseEvent<HTMLButtonElement>, dir: 1 | -1) {
  const list = e.currentTarget.closest(".home-ranking-head")?.nextElementSibling
  list?.scrollBy({ left: dir * list.clientWidth * 0.8, behavior: preferredScrollBehavior() })
}

export function HomeRanking() {
  const trending = usePSelector((v) => v.trending)
  const posterUrl = usePSelector((v) => v.posterUrl)
  const titleOf = usePSelector((v) => v.titleOf)
  const navigateToPoster = usePSelector((v) => v.navigateToPoster)
  const region = getRegionDef(usePosterEditorOptional()?.defaultRegion)
  const { t, lang } = useT()

  const rows = ROWS.map((row) => ({
    ...row,
    items: trending.filter((i) => i.media_type === row.type && i.poster_path).sort((a, b) => a.rank - b.rank).slice(0, MAX),
  })).filter((row) => row.items.length)
  if (!rows.length) return null

  return (
    <section className="home-ranking">
      {rows.map((row) => (
        <Fragment key={row.type}>
          <div className="home-ranking-head">
            <h2 id={`home-ranking-${row.type}`}>
              {t("ui.homeTopToday")} · {t(row.label)}{" "}
              <span role="img" aria-label={regionName(region, lang, t("ui.regionGlobal"))}>{region.flag}</span>
            </h2>
            <button type="button" className="home-ranking-arrow" aria-label={t("ui.scrollPrev")} onClick={(e) => scrollRow(e, -1)}>
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <button type="button" className="home-ranking-arrow" aria-label={t("ui.scrollNext")} onClick={(e) => scrollRow(e, 1)}>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <ul aria-labelledby={`home-ranking-${row.type}`}>
            {row.items.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => navigateToPoster(item)}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- poster TMDB originale */}
                  <img {...fadeOnLoad} src={posterUrl(item.poster_path!, "w342")} alt={titleOf(item)} loading="lazy" decoding="async" />
                  <span aria-hidden="true">{item.rank}</span>
                </button>
              </li>
            ))}
          </ul>
        </Fragment>
      ))}
    </section>
  )
}
