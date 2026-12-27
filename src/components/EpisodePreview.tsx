"use client"

import { Fragment, useEffect, useId, useRef, useState } from "react"
import { flushSync } from "react-dom"
import {
  ChevronDown,
  Film,
} from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { contentLanguageForUiLang } from "@/lib/regions"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { userFetch } from "@/lib/http"
import { episodeStillKey, sanitizeEpisodeStillPath } from "@/lib/episode-stills"
import { EpisodeStillStudio, STILL_THUMB_BASE, stillPathFromThumbnail, type PreviewSeason, type PreviewVideo } from "@/components/EpisodeStillStudio"
import { LINK_BUTTON } from "@/components/settings/SettingsRows"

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

/** Some labels open with an emoji: the title editor shows them without. */
export const plainName = (label: string) => label.replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "").trim()

/** Studio seed of an episode; of a season, its first one if it has any. */
function seedOf(season: PreviewSeason, video: PreviewVideo | undefined = season.episodes[0]): PreviewEpisodeSeed | null {
  return video ? {
    season: video.season,
    episode: video.episode,
    defaultStill: stillPathFromThumbnail(video.thumbnail),
    coverUrl: video.thumbnail ?? null,
  } : null
}

/** Still of an episode tile; the neutral placeholder when there is none. */
function TileStill({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className="ed-still">
      {src && !failed
        // eslint-disable-next-line @next/next/no-img-element -- TMDB/TVDB dynamic URL
        ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
        : <Film aria-hidden="true" />}
    </span>
  )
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
  // Season shown open, one at a time.
  const [openSeason, setOpenSeason] = useState<number | null>(null)
  const seasonsId = useId()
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
          setOpenSeason(null)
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
    entryEpisode = seedOf(s)
    if (entryEpisode) break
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

  const studio = studioEpisode && (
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
  )

  // Closing the season above must not move the pressed row away.
  const toggleSeason = (season: number, row: HTMLElement) => {
    const panel = row.closest<HTMLElement>(".ed-panel")
    const top = row.getBoundingClientRect().top
    flushSync(() => setOpenSeason((open) => (open === season ? null : season)))
    if (panel) panel.scrollTop += row.getBoundingClientRect().top - top
  }

  const ready = !loading && !error && !!data
  const label = `${t("ui.episodeThumbnails")} — ${t("ui.viewAll")}`
  return (
    <section data-testid="episode-studio-entry">
      <div className="ed-heading">
        <h3>{t("ui.episodeThumbnails")}</h3>
        {ready && entryEpisode && (
          <button type="button" data-testid="episode-still-expand" aria-haspopup="dialog" aria-label={label} title={label} className={LINK_BUTTON} onClick={() => setStudioEpisode(entryEpisode)}>
            {t("ui.viewAll")}
          </button>
        )}
      </div>
      {!loading && data && <p className="ed-count">{t("ui.orderingCounts", { seasons: data.totalSeasons, episodes: data.totalEpisodes })}</p>}
      {ready && data.autoDefault && <p className="ed-box">{plainName(t("ui.epAutoDefault", { name: data.autoDefault.name }))}</p>}
      {isTvdbSource && !hasTvdbKey && <p className="ed-box is-warn">{plainName(t("ui.tvdbKeyMissingWarn"))}</p>}
      {loading && (
        <div className="space-y-1">
          <p role="status" className="ed-count">{t("ui.loading")}</p>
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-[54px] rounded-xl skeleton-shimmer" />)}
        </div>
      )}
      {error && <p role="alert" className="ed-box is-error">{t("ui.statusError", { msg: error })}</p>}
      {ready && data.seasons.length === 0 && <p className="ed-box">{t("ui.noEpisodes")}</p>}
      {ready && data.seasons.length > 0 && (
        <div className="ed-rows ed-seasons">
          {data.seasons.map((s) => {
            const empty = s.episodes.length === 0
            const open = !empty && openSeason === s.season
            const gridId = `${seasonsId}-${s.season}`
            return (
              <Fragment key={s.season}>
                <button type="button" data-testid={`editor-season-${s.season}`} disabled={empty} aria-expanded={empty ? undefined : open} aria-controls={empty ? undefined : gridId} onClick={(e) => toggleSeason(s.season, e.currentTarget)}>
                  <span><bdi>{s.name || `S${s.season}`}</bdi></span>
                  <em>{t("ui.episodesCount", { count: s.episodes.length })}</em>
                  <ChevronDown aria-hidden="true" />
                </button>
                {!empty && (
                  <div id={gridId} className="ed-pad ed-episodes" hidden={!open}>
                    {open && s.episodes.map((video) => {
                      // A still saved in the studio wins over the payload's default.
                      const still = sanitizeEpisodeStillPath(ed.episodeThumbnailStills?.[episodeStillKey(video.season, video.episode)])
                        ?? stillPathFromThumbnail(video.thumbnail)
                      const src = still ? `${STILL_THUMB_BASE}${still}` : video.thumbnail ?? null
                      return (
                        <button type="button" key={video.id} data-testid={`editor-episode-${video.season}-${video.episode}`} aria-haspopup="dialog" title={video.name} onClick={() => setStudioEpisode(seedOf(s, video))}>
                          <TileStill key={src} src={src} />
                          <b>{t("ui.studioEpisode", { episode: video.episode })}</b>
                          <small dir="auto">{video.name}</small>
                        </button>
                      )
                    })}
                  </div>
                )}
              </Fragment>
            )
          })}
        </div>
      )}
      {studio}
    </section>
  )
}
