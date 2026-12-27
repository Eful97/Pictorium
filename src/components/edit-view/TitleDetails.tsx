"use client"

import { useRef, useEffect } from "react"
import { Check, ChevronDown } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { JwRankBadge } from "@/components/JwRankBadge"
import { useTvdbId } from "./useTvdbId"

export function TitleDetails({ tvdbId, cleanPoster, mappingDirty }: {
  tvdbId: ReturnType<typeof useTvdbId>
  cleanPoster: boolean
  mappingDirty: boolean
}) {
  const selected = usePSelector((v) => v.selected)
  const titleOf = usePSelector((v) => v.titleOf)
  const yearOf = usePSelector((v) => v.yearOf)
  const metaInfo = usePSelector((v) => v.metaInfo)
  const mappingsMap = usePSelector((v) => v.mappingsMap)
  const currentUserId = usePSelector((v) => v.currentUserId)
  const { t } = useT()
  const ed = usePosterEditor()
  const animeIdsRowRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const closeAnimeDropdowns = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return
      animeIdsRowRef.current?.querySelectorAll<HTMLDetailsElement>("details[open]").forEach((dropdown) => {
        if (event instanceof KeyboardEvent || !dropdown.contains(event.target as Node)) dropdown.open = false
      })
    }
    document.addEventListener("pointerdown", closeAnimeDropdowns)
    document.addEventListener("keydown", closeAnimeDropdowns)
    return () => {
      document.removeEventListener("pointerdown", closeAnimeDropdowns)
      document.removeEventListener("keydown", closeAnimeDropdowns)
    }
  }, [])
  if (!selected) return null
  return (
    <div className="mb-3 pb-3 border-b border-white/[0.08]">
      <h3 className="text-[10px] font-semibold text-muted uppercase tracking-wider mb-1.5">{t("ui.details")}</h3>
      <p className="text-sm font-bold tracking-tight text-zinc-50 truncate">{titleOf(selected)}</p>
      <div ref={animeIdsRowRef} className="text-[11px] font-mono text-zinc-400 mt-1">
        {yearOf(selected)} · {selected.media_type === "movie" ? t("ui.movie") : t("ui.tvSeries")} · TMDB <a href={`https://www.themoviedb.org/${selected.media_type}/${selected.id}`} target="_blank" rel="noopener noreferrer" className="text-zinc-300 hover:text-white underline underline-offset-2">{selected.id}</a>{selected.imdb_id ? <> · IMDB <a href={`https://www.imdb.com/title/${selected.imdb_id}`} target="_blank" rel="noopener noreferrer" title={metaInfo.avSpecs && metaInfo.imdb_id === selected.imdb_id ? [metaInfo.avSpecs.quality, ...(metaInfo.avSpecs.formats ?? [])].filter(Boolean).join(" · ") : undefined} className={`${metaInfo.avSpecs && metaInfo.imdb_id === selected.imdb_id ? "text-emerald-400 hover:text-emerald-300" : "text-zinc-300 hover:text-white"} underline underline-offset-2`}>{selected.imdb_id}</a></> : ""}{tvdbId ? <> · TVDB <a href={`https://thetvdb.com/?tab=series&id=${tvdbId}`} target="_blank" rel="noopener noreferrer" className="text-zinc-300 hover:text-white underline underline-offset-2">{tvdbId}</a></> : ""}
        {([
          { name: "Kitsu", ids: selected.anime_ids?.kitsu ?? [], base: "https://kitsu.app/anime/" },
          { name: "MAL", ids: selected.anime_ids?.mal ?? [], base: "https://myanimelist.net/anime/" },
        ]).filter((provider) => provider.ids.length > 0).map((provider) => (
          <div key={provider.name} className="inline whitespace-nowrap">
            {" · "}
            {provider.ids.length === 1 ? (
              <>{provider.name} <a href={`${provider.base}${provider.ids[0]}`} target="_blank" rel="noopener noreferrer" className="text-zinc-300 hover:text-white underline underline-offset-2">{provider.ids[0]}</a></>
            ) : (
              <details name="anime-provider-ids" className="relative inline-block align-baseline" key={`${selected.media_type}:${selected.id}:${provider.name}`}>
                <summary className="inline-flex items-center gap-1 list-none cursor-pointer text-zinc-300 hover:text-white [&::-webkit-details-marker]:hidden">
                  {provider.name} ({provider.ids.length}) <ChevronDown className="w-3 h-3" />
                </summary>
                <ul className="absolute start-0 top-full z-50 mt-1 min-w-28 max-h-48 overflow-y-auto rounded-lg border border-white/10 bg-zinc-950 p-1 shadow-xl">
                  {provider.ids.map((id) => (
                    <li key={id}><a href={`${provider.base}${id}`} target="_blank" rel="noopener noreferrer" className="block rounded px-2 py-1.5 text-zinc-300 hover:bg-white/10 hover:text-white">{provider.name} {id}</a></li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2 flex-wrap mt-2">
        {cleanPoster && (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/10 text-foreground uppercase tracking-wide">{t("ui.clean")}</span>
        )}
        {(() => {
          const key = `${selected.media_type}:${selected.id}`
          if (!mappingsMap.get(key)) return null
          if (mappingDirty) {
            return (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                {t("ui.unsavedChanges")}
              </span>
            )
          }
          return (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 flex items-center gap-1">
              <Check className="w-3 h-3 stroke-[3]" />
              {t("ui.savedShort")}
            </span>
          )
        })()}
        <JwRankBadge tmdbId={selected.id} type={selected.media_type === "movie" ? "movie" : "tv"} regionCode={ed.defaultRegion} userId={currentUserId} />
      </div>
    </div>
  )
}
