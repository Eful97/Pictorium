"use client"

import React from "react"
import { Check } from "lucide-react"
import { PosterDepthEdge, PosterDepthSheen } from "@/components/PosterDepthGlow"
import type { SimklCardItem } from "@/components/SimklCard"
import { useT } from "@/lib/contexts/TranslationContext"
import { posterUrl } from "@/lib/utils"

interface PosterStripProps {
  items: SimklCardItem[]
  savedKeys?: Set<string>
  onItemClick?: (item: SimklCardItem) => void
}

/** Striscia di poster sovrapposti (massimo 10), condivisa da schede e righe. */
export function PosterStrip({ items, savedKeys, onItemClick }: PosterStripProps) {
  const { t } = useT()
  const displayItems = items.slice(0, 10)

  return (
      <div className="posters">
        {displayItems.length === 0 ? (
          // Honest empty state (genuine empty snapshot, never a fetch
          // failure — those keep their own error/notice branches): a blank
          // 185px rail hides the outcome and looks broken. The rail keeps its
          // geometry (no layout shift when rows arrive); only the void gets a
          // message, reusing the platform-sections empty copy (no new i18n).
          <div className="flex items-center justify-center w-full h-full px-4 text-center text-xs text-muted" role="status">
            {t("ui.customNoTitles")}
          </div>
        ) : (
        displayItems.map((item, idx) => {
          const path = item.poster_path || item.posterPath
          const src = path ? posterUrl(path, "w185") : ""
          const mediaType = item.media_type || item.mediaType || "movie"
          const tmdbId = item.tmdbId ?? item.id
          const itemKey = `${mediaType}:${tmdbId}`
          const isSaved = tmdbId && savedKeys?.has(itemKey)

          return (
            <div
              key={`${mediaType}:${tmdbId ?? "item"}-${idx}`}
              className="relative isolate shrink-0 overflow-hidden cursor-pointer"
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation()
                onItemClick?.(item)
              }}
              // Fix L31: le tile interne erano click-only (inaccessibili da
              // tastiera); ora Enter/Space attivano lo stesso handler.
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault()
                  e.stopPropagation()
                  onItemClick?.(item)
                }
              }}
            >
              <PosterDepthEdge edgeStrength={40} edgeCoverage={10} />
              {/* h-full sul wrapper: senza altezza definita, l'h-full dell'img
                  collassa sul ratio intrinseco (115px × ratio) e i poster più
                  "quadrati" del 2:3 (es. Sesto Senso 836×1203) lasciano una
                  striscia vuota in fondo alla tile 170px. Con h-full l'img
                  riempie sempre e object-cover ritaglia simmetrico. */}
              <div className="relative z-[1] h-full">
                {src ? (
                  // eslint-disable-next-line @next/next/no-img-element -- remote TMDB poster tiles (lazy, optimized by CDN)
                  <img
                    src={src}
                    srcSet={path && !path.startsWith("http") ? `${src} 1x, ${posterUrl(path, "w342")} 2x` : undefined}
                    alt={item.title ?? item.name ?? ""}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="poster-placeholder w-full h-full" />
                )}
                {isSaved && (
                  <div
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-lg ring-1 ring-white/30 z-10"
                    title={t("ui.alreadyCustomized")}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </div>
                )}
              </div>
              <PosterDepthSheen sheenStrength={20} />
            </div>
          )
        })
        )}
      </div>
  )
}
