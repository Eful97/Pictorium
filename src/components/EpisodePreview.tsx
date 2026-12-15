"use client"

import { useEffect, useRef, useState } from "react"
import {
  AlertTriangle,
  Film,
  Image as ImageIcon,
  ImageOff,
  Maximize2 } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { contentLanguageForUiLang } from "@/lib/regions"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { userFetch } from "@/lib/http"
import { EpisodeStillStudio, STILL_THUMB_BASE, stillPathFromThumbnail, type PreviewSeason, type PreviewVideo } from "@/components/EpisodeStillStudio"

interface PreviewPayload {
  videos: PreviewVideo[]
  seasons: PreviewSeason[]
  totalEpisodes: number
  totalSeasons: number
  autoDefault?: { groupId: string; name: string } | null
  error?: string
}

/** Episode that seeds the studio when the single entry button opens it. */
interface PreviewEpisodeSeed {
  season: number
  episode: number
  defaultStill: string | null
  /** Raw episode cover from the preview payload (static fallback, no picker). */
  coverUrl?: string | null
}

export function EpisodePreview({
  autoOpenThumbnailStudio = false,
  onAutoOpenThumbnailStudio,
}: {
  /** Miniature-zone entry: open the still studio once the preview resolves. */
  autoOpenThumbnailStudio?: boolean
  /** Fired when the one-shot auto-open has been honoured. */
  onAutoOpenThumbnailStudio?: () => void
} = {}) {
  const { t, lang } = useT()
  const selected = usePSelector((v) => v.selected)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const tvdbApiKey = usePSelector((v) => v.tvdbApiKey)
  const serverKeyStatus = usePSelector((v) => v.serverKeyStatus)
  const hasTvdbKey = !!tvdbApiKey || !!serverKeyStatus?.tvdb
  const ed = usePosterEditor()

  const [data, setData] = useState<PreviewPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Episode that seeds the studio when the single entry button opens it
  // (closed = null). The season/episode list itself lives inside the studio.
  const [studioEpisode, setStudioEpisode] = useState<PreviewEpisodeSeed | null>(null)
  // Miniature-zone entry intent: latched so clearing the prop (after the open)
  // cannot cancel a pending open, and consumed once per mount.
  const autoOpenRequestedRef = useRef(autoOpenThumbnailStudio)
  useEffect(() => {
    if (autoOpenThumbnailStudio) autoOpenRequestedRef.current = true
  }, [autoOpenThumbnailStudio])

  // Episode titles follow the active UI language exactly like `/meta`
  // (content language from UI language + default region): changing the
  // language must refetch the localized episode/season names.
  const previewLanguage = contentLanguageForUiLang(lang, ed.defaultRegion)
  const episodeGroupId = ed.episodeGroupId
  const tvdbOrdering = episodeGroupId === "tvdb" || (episodeGroupId?.startsWith("tvdb:") ?? false)
  const isTvdbSource = tvdbOrdering || ed.episodeMetadataSource === "tvdb" || ed.defaultEpisodeMetadataSource === "tvdb"
  // Space base still provider for the studio (initial tab/selection and the
  // composed `?stills=` note). Uses the SAME resolved `isTvdbSource` as the
  // preview fetch (token/default), so the studio and `/meta` agree on the
  // provider the space actually serves; the tabs let the user override one
  // episode in either direction.
  const tvdbStills = isTvdbSource
  // The stills endpoint only knows standard TMDB numbering: custom groups,
  // AniZip, TVDB ORDERING and the AUTO-APPLIED Parts default resolve stills by
  // a different numbering. That is a warning INSIDE the studio, never a
  // disabled entry button: the metadata SOURCE (TMDB/TVDB enrichment) does not
  // renumber at all, and a dead "Vedi tutti" button (the old gate) looked like
  // a broken picker. `autoDefault` = the server actually applied a group.
  const standardNumbering =
    (episodeGroupId === null || episodeGroupId === "standard") && !data?.autoDefault

  useEffect(() => {
    if (!selected || selected.media_type !== "tv") {
      setData(null)
      return
    }
    let active = true
    setLoading(true)
    setError(null)

    const params = new URLSearchParams({
      tmdbId: String(selected.id),
      lang: previewLanguage,
    })
    if (episodeGroupId && episodeGroupId !== "standard") {
      params.set("episodeGroupId", episodeGroupId)
    } else if (episodeGroupId === "standard") {
      // "standard" esplicito: disattiva il default automatico Parts
      params.set("episodeGroupId", "standard")
    }
    // episodeGroupId null = nessuna scelta: parametro omesso → il server
    // applica il default automatico Parts quando rilevato (meta-handler sync)
    if (tvdbApiKey) params.set("tvdb_key", tvdbApiKey)
    // per l'anteprima TVDB mostra sempre thumbnail TVDB se disponibile
    if (isTvdbSource) params.set("source", "tvdb")

    userFetch(`/api/preview/episodes?${params.toString()}`, {
      headers: tmdbKey ? { "x-api-key": tmdbKey } : undefined,
    })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json()
      })
      .then((json: PreviewPayload) => {
        if (!active) return
        if (json.error && (!json.videos || json.videos.length === 0)) {
          setError(json.error)
        } else {
          setData(json)
          setStudioEpisode(null)
        }
      })
      .catch((e) => {
        if (!active) return
        setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- selected is object identity, we want id+type
  }, [selected?.id, selected?.media_type, episodeGroupId, tmdbKey, tvdbApiKey, isTvdbSource, previewLanguage])

  // First episode of the visible ordering seeds the studio; the studio's own
  // left pane navigates between seasons and episodes.
  let entryEpisode: PreviewEpisodeSeed | null = null
  for (const s of data?.seasons ?? []) {
    const first = s.episodes[0]
    if (first) {
      entryEpisode = {
        season: first.season,
        episode: first.episode,
        defaultStill: stillPathFromThumbnail(first.thumbnail),
        coverUrl: first.thumbnail ?? null,
      }
      break
    }
  }

  // Miniature-zone entry: open the still studio as soon as the first episode of
  // the visible ordering is available. Consumed once; a later tab switch or a
  // manual studio close never re-opens it.
  useEffect(() => {
    if (!autoOpenRequestedRef.current || !entryEpisode) return
    autoOpenRequestedRef.current = false
    setStudioEpisode(entryEpisode)
    onAutoOpenThumbnailStudio?.()
  }, [entryEpisode, onAutoOpenThumbnailStudio])

  if (!selected || selected.media_type !== "tv") return null

  return (
    <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-3 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-zinc-200 flex items-center gap-1.5 text-xs tracking-tight">
          <Film className="w-3.5 h-3.5 text-accent-orange" aria-hidden="true" />
          {t("ui.epPreviewTitle")}
        </span>
        {!loading && data && (
          <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-md bg-white/[0.06] text-zinc-300 border border-white/10 shrink-0">
            {t("ui.epPreviewCount", { seasons: data.totalSeasons, episodes: data.totalEpisodes })}
          </span>
        )}
      </div>

      {!loading && !error && data?.autoDefault && (
        <div className="rounded-lg bg-accent-orange/10 border border-accent-orange/30 px-3 py-2">
          <p className="text-[11px] leading-relaxed text-zinc-200">{t("ui.epAutoDefault", { name: data.autoDefault.name })}</p>
        </div>
      )}

      {loading && (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-11 rounded-lg skeleton-shimmer" />
          ))}
          <p className="text-[11px] text-zinc-500 text-center py-1 leading-relaxed">Carico episodi da {(episodeGroupId === "tvdb" || episodeGroupId?.startsWith("tvdb:")) ? "TheTVDB" : "TMDB"}…</p>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-[11px] leading-relaxed text-red-300">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
          <p className="min-w-0 break-words">Errore anteprima: {error}</p>
        </div>
      )}

      {isTvdbSource && !hasTvdbKey && (
        <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-[11px] leading-relaxed text-amber-300">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
          <p className="min-w-0">{t("ui.tvdbKeyMissingWarn")}</p>
        </div>
      )}

      {!loading && !error && data && data.seasons.length === 0 && (
        <div className="flex flex-col items-center gap-1.5 py-4 text-center">
          <ImageOff className="w-5 h-5 text-zinc-600" aria-hidden="true" />
          <p className="text-[11px] text-zinc-500 italic">{t("ui.noEpisodes")}</p>
        </div>
      )}

      {!loading && !error && data && data.seasons.length > 0 && (
        <div
          data-testid="episode-studio-entry"
          className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2"
        >
          <span className="block w-14 h-8 shrink-0 overflow-hidden rounded-md border border-white/10 bg-zinc-800 flex items-center justify-center">
            {entryEpisode?.defaultStill ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                data-testid="episode-still-cover"
                src={`${STILL_THUMB_BASE}${entryEpisode.defaultStill}`}
                alt=""
                loading="lazy"
                className="w-full h-full object-cover"
              />
            ) : entryEpisode?.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                data-testid="episode-still-cover"
                src={entryEpisode.coverUrl}
                alt=""
                loading="lazy"
                className="w-full h-full object-cover"
              />
            ) : (
              <ImageIcon className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
            )}
          </span>
          <span className="min-w-0 flex-1 text-[11px] font-medium text-zinc-200 inline-flex items-center gap-1.5">
            <ImageIcon className="w-3 h-3 shrink-0 text-accent-orange" aria-hidden="true" />
            <span className="truncate">{t("ui.episodeThumbnails")}</span>
          </span>
          {/* Both providers open the same studio: the right pane exposes the
              TMDB | TVDB tabs, so a TVDB space can pick a TMDB still and vice
              versa without a second editor. */}
          <button
            type="button"
            data-testid="episode-still-expand"
            aria-expanded={studioEpisode !== null}
            aria-haspopup="dialog"
            // `entryEpisode` is always set when the entry row renders (it
            // requires at least one episode): the button never opens on a
            // null seed. The visible action stays "Vedi tutti" and the
            // label/tooltip spell out WHAT opens (the thumbnail studio).
            aria-label={`${t("ui.episodeThumbnails")} — ${t("ui.viewAll")}`}
            title={`${t("ui.episodeThumbnails")} — ${t("ui.viewAll")}`}
            disabled={!entryEpisode}
            onClick={() => {
              if (entryEpisode) setStudioEpisode(entryEpisode)
            }}
            className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg border border-white/15 bg-white/5 text-[10px] font-semibold text-zinc-100 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            <Maximize2 className="w-3 h-3" aria-hidden="true" />
            {t("ui.viewAll")}
          </button>
        </div>
      )}

      {studioEpisode && (
        <EpisodeStillStudio
          seriesId={selected.id}
          season={studioEpisode.season}
          episode={studioEpisode.episode}
          title={selected.title || selected.name || ""}
          malId={selected.anime_ids?.mal?.[0] ?? null}
          tmdbKey={tmdbKey}
          defaultStill={studioEpisode.defaultStill}
          seasons={data?.seasons ?? []}
          standardNumbering={standardNumbering}
          stills={tvdbStills ? "tvdb" : "tmdb"}
          onClose={() => setStudioEpisode(null)}
        />
      )}

      <p className="text-[11px] text-zinc-500 leading-relaxed">
        È la stessa lista che Stremio riceverà su <span className="font-mono text-zinc-400">/meta/series/{selected?.id}.json</span>. Apri lo studio delle miniature per scegliere le immagini degli episodi prima di salvare.
      </p>
    </div>
  )
}
