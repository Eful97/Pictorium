"use client"

import { useState } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { withIdAwards, withIdNoms } from "@/lib/award-ids"
import { getAwardBadgeLabel, getNominationBadgeLabel } from "@/lib/badge-labels"
import { getAllBadgeOptions, isMiniseriesType, isReturningStatus, NEXT_EPISODE_BADGE_KEY } from "@/lib/badge-priority"
import { badgeKey, isPrefixedKey } from "@/lib/i18n"
import { getBasedOnBookLabel, getFewEpisodesLabel, getNewSeasonLabel, getNextEpisodeLabel, getReturningSeasonLabel, getSeriesEndedLabel, getTrueStoryLabel, isAnimeDemographicEligible, isAnimeDemographicKey, isKDramaBadgeEligible } from "@/lib/poster-badge"
import { getUpcomingReleaseLabel } from "@/lib/release-badge"
import { getAllSubGenreMatches, getSubGenreLabel } from "@/lib/subgenres"

/** Texts the label of the open title can take, as saved and as shown. */
export function useTitleLabelOptions(): { value: string; label: string }[] {
  const selected = usePSelector((v) => v.selected)
  const metaInfo = usePSelector((v) => v.metaInfo)
  const mdblistAnimeList = usePSelector((v) => v.mdblistAnimeList)
  const trendRank = usePSelector((v) => v.trendRank)
  const imdbTop250 = usePSelector((v) => v.imdbTop250)
  const { t, lang } = useT()
  const ed = usePosterEditor()
  const [now] = useState(() => Date.now())
  if (!selected) return []

    const twoWeeks = 14 * 24 * 60 * 60 * 1000
    // Stesse guard del server (computeTopBadge): le date future non
    // sono mai "novità" (bug date-future: now - futuro < twoWeeks).
    const relTime = metaInfo.release_date ? new Date(metaInfo.release_date).getTime() : NaN
    const isNewMovie = selected.media_type === "movie" && Number.isFinite(relTime) ? relTime <= now && (now - relTime) < twoWeeks : false
    const firstTime = metaInfo.first_air_date ? new Date(metaInfo.first_air_date).getTime() : NaN
    const isNewSeries = selected.media_type === "tv" && Number.isFinite(firstTime) ? firstTime <= now && (now - firstTime) < twoWeeks : false
    const seriesEnded = selected.media_type === "tv" ? getSeriesEndedLabel({
      tvStatus: metaInfo.status,
      lastAirDate: metaInfo.last_air_date,
      t,
    }) : null
    const idMedia = selected.media_type === "tv" ? "tv" as const : "movie" as const
    const mergedAwards = withIdAwards(selected.id, idMedia, metaInfo.awards ?? [])
    const mergedNoms = withIdNoms(selected.id, idMedia, metaInfo.nominations ?? [])
    const award = mergedAwards.length ? getAwardBadgeLabel(mergedAwards, t) : null
    const nomination = !award && mergedNoms.length ? getNominationBadgeLabel(mergedNoms, t) : null
    const animeRankData = mdblistAnimeList?.find((a) => a.id === selected.id)
    const animeRank = animeRankData ? animeRankData.rank : null
    const studio = metaInfo.studios?.length ? metaInfo.studios[0] : null
    const tvType = selected.media_type === "tv" ? metaInfo.type : null
    const tvStatus = selected.media_type === "tv" ? metaInfo.status : null
    const extra = selected.media_type === "tv" ? (isMiniseriesType(tvType) ? t("badge.miniseries") : isReturningStatus(tvStatus) ? (getReturningSeasonLabel({ tvStatus, airDate: metaInfo.next_episode_to_air?.air_date ?? null, season: metaInfo.next_episode_to_air?.season_number ?? null, episode: metaInfo.next_episode_to_air?.episode_number ?? null, locale: lang, dateFormat: ed.defaultDateFormat, t }) ?? t("badge.returning")) : null) : null
    const upcomingRelease = getUpcomingReleaseLabel({
      mediaType: selected.media_type === "tv" ? "tv" : "movie",
      releaseDate: metaInfo.release_date,
      firstAirDate: metaInfo.first_air_date,
      locale: lang,
      dateFormat: ed.defaultDateFormat,
      status: metaInfo.status,
      t,
    })
    const demographicEligible = isAnimeDemographicEligible(selected.media_type, (metaInfo.genres || []).map((g) => g.id))
    const subGenre = demographicEligible
      ? (getAllSubGenreMatches(metaInfo.keywords || [], lang).find((m) => isAnimeDemographicKey(m.key))?.label
        ?? getSubGenreLabel(metaInfo.keywords || [], lang))
      : (getAllSubGenreMatches(metaInfo.keywords || [], lang).find((m) => !isAnimeDemographicKey(m.key))?.label ?? null)
    // Come nel motore: serie appena finita ≠ nuova stagione.
    const newSeason = selected.media_type === "tv" && !seriesEnded ? getNewSeasonLabel({
      lastAirDate: metaInfo.last_air_date,
      firstAirDate: metaInfo.first_air_date,
      seasonCount: metaInfo.number_of_seasons,
      t,
    }) : null
    // Same formulas as the server (computeTopBadge): future episode
    // 1..14d (never movies), exact keywords, miniseries 1..8.
    const nextEpisode = selected.media_type === "tv" ? getNextEpisodeLabel({
      mediaType: "tv",
      airDate: metaInfo.next_episode_to_air?.air_date ?? null,
      locale: lang,
      dateFormat: ed.defaultDateFormat,
      t,
    }) : null
    const trueStory = getTrueStoryLabel(metaInfo.keywords || [], t)
    const basedOnBook = getBasedOnBookLabel(metaInfo.keywords || [], t)
    const fewEpisodes = selected.media_type === "tv" ? getFewEpisodesLabel({
      tvType: metaInfo.type,
      episodeCount: metaInfo.number_of_episodes ?? null,
      t,
    }) : null
    const isKDrama = selected.media_type === "tv" && isKDramaBadgeEligible([
      ...(metaInfo.networksDetailed ?? []),
      ...(metaInfo.productionCompaniesDetailed ?? []),
    ].map((c) => c.origin_country).filter((c): c is string => !!c),
      Array.isArray(metaInfo.genres) ? metaInfo.genres.map((g) => g.id).filter((id): id is number => Number.isFinite(id)) : null)
    const options = getAllBadgeOptions({
      upcomingRelease, isNewMovie, isNewSeries, newSeason, nextEpisode, animeRank, trendRank: trendRank,
      // justAdded needs server-side digital data (pre-release):
      // the dropdown cannot compute it, auto stays server-side.
      justAdded: null,
      award, awardWins: mergedAwards, nomination, studio,
      director: metaInfo.director || null, subGenre, trueStory, basedOnBook, fewEpisodes, isKDrama, extra,
      seriesEnded,
      mediaType: selected.media_type === "tv" ? "tv" : "movie",
      voteAverage: metaInfo.voteAverage, tvType, tvStatus,
      imdbTop250: !!imdbTop250,
    })
    const savedMissing = ed.customBadge && !options.includes(ed.customBadge) ? ed.customBadge : null
    // The canonical next-episode token is stored, but the menu
    // shows the current dated label for readability.
    const displayFor = (o: string): string => {
      if (o === NEXT_EPISODE_BADGE_KEY) return nextEpisode ?? t("badge.nextEpisode", { date: "" }).trim()
      return isPrefixedKey(o) ? t(badgeKey(o)) : o
    }
  return (savedMissing ? [...options, savedMissing] : options).map((value) => ({ value, label: displayFor(value) }))
}

/** Text of the label: automatic, one of the list, or written by hand. `page`: full width, for the new editor. */
export function TitleLabelPicker({ page }: { page?: boolean }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const options = useTitleLabelOptions()
  const [writing, setWriting] = useState(false)
  const [text, setText] = useState("")
  const size = page ? "w-full min-h-10 px-3 py-2 text-sm" : "w-44 max-w-[55%] text-right px-2 py-1"
  if (writing) {
    return (
      <input
        autoFocus
        value={text}
        aria-label={page ? t("ui.customBadgePlaceholder") : undefined}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => { ed.setCustomBadge(text.trim() || null); setWriting(false) }}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur() }}
        maxLength={40}
        className={`editor-input ${size} min-w-0 font-medium`}
        placeholder={t("ui.customBadgePlaceholder")}
      />
    )
  }
  return (
    <select
      value={ed.customBadge ?? "__auto__"}
      aria-label={page ? t("ui.styleGroupText") : undefined}
      onChange={(e) => {
        const v = e.target.value
        if (v === "__custom__") { setText(""); setWriting(true) }
        else ed.setCustomBadge(v === "__auto__" ? null : v)
      }}
      className={`editor-input ${size} min-w-0 cursor-pointer truncate font-medium`}
    >
      <option value="__auto__">{t("ui.auto")}</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      <option value="__custom__">{t("ui.customOption")}</option>
    </select>
  )
}
