import type { SearchResult } from "../types"
import { computeTopBadge, resolveSavedBadgeExtra, type BadgeInput } from "../poster-badge"
import type { SashBucket } from "../badge-priority"
import { t } from "../i18n"
import type { EnrichedAnimeItem } from "../validation"
import type { PosterSaveDeps } from "./deps-types"

export function computeSaveBadges(
  selected: SearchResult,
  metaInfo: PosterSaveDeps['metaInfo'],
  imdbTop250: boolean | undefined,
  trendRank: number | null,
  mdblistAnimeList: EnrichedAnimeItem[],
  rankingBadges: boolean,
  lang: string,
  defaultSashOrder: readonly SashBucket[] | null | undefined,
) {
    const animeRankData = mdblistAnimeList?.find((a) => a.id === selected.id)
    const badgeInput: BadgeInput = {
      mediaType: selected.media_type === "tv" ? "tv" : "movie",
      tmdbId: selected.id,
      releaseDate: metaInfo.release_date ?? null,
      firstAirDate: metaInfo.first_air_date ?? null,
      lastAirDate: metaInfo.last_air_date ?? null,
      seasonCount: metaInfo.number_of_seasons ?? null,
      originCountries: [...(metaInfo.networksDetailed ?? []), ...(metaInfo.productionCompaniesDetailed ?? [])]
        .map((c) => c.origin_country)
        .filter((c): c is string => !!c),
      genreIds: Array.isArray(metaInfo.genres) ? metaInfo.genres.map((g) => g.id).filter((id): id is number => Number.isFinite(id)) : null,
      voteAverage: metaInfo.voteAverage,
      trendRank: trendRank ?? null,
      animeRank: animeRankData?.rank ?? null,
      awards: metaInfo.awards ?? [],
      nominations: metaInfo.nominations ?? [],
      studios: metaInfo.studios ?? [],
      director: metaInfo.director ?? null,
      tvType: selected.media_type === "tv" ? metaInfo.type : null,
      tvStatus: selected.media_type === "tv" ? metaInfo.status : null,
      nextEpisodeAirDate: selected.media_type === "tv" ? (metaInfo.next_episode_to_air?.air_date ?? null) : null,
      nextEpisodeSeason: selected.media_type === "tv" ? (metaInfo.next_episode_to_air?.season_number ?? null) : null,
      nextEpisodeNumber: selected.media_type === "tv" ? (metaInfo.next_episode_to_air?.episode_number ?? null) : null,
      numberOfEpisodes: selected.media_type === "tv" ? (metaInfo.number_of_episodes ?? null) : null,
      keywords: metaInfo.keywords ?? [],
      imdbTop250: !!imdbTop250,
    }
    const computed = computeTopBadge(badgeInput, t, lang, defaultSashOrder ?? null)
    // Time-bound mai congelati (upcoming, nuova stagione, "Ritorna"):
    // Stremio li ricalcola a runtime. Vedi resolveSavedBadgeExtra.
    const badgeExtra = resolveSavedBadgeExtra(computed, t)
    const badgeRank = (!badgeExtra && rankingBadges) ? (computed.badge?.type === "rank" ? computed.badge.rank : trendRank || undefined) : undefined
    const badgeLabel = (!badgeExtra && animeRankData) ? t("badge.anime") : (!badgeExtra && computed.badge?.type === "rank") ? (computed.badge.rankLabel || t("badge.today")) : undefined
  return { animeRankData, badgeExtra, badgeRank, badgeLabel }
}
