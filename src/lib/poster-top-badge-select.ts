import { comingSoonRibbonLayout } from "./svg-badge"
import { computeTopBadge, getNextEpisodeLabel, isNetworkStudio, type BadgeInput } from "./poster-badge"
import { isNextEpisodeBadgeKey, DEFAULT_SASH_ORDER } from "./badge-priority"
import { getUpcomingReleaseLabel } from "./release-badge"
import { directorBadgeLabel } from "./awards"
import { isRankKey } from "./i18n"
import type { GenerationInput } from "./poster-generation-input"


export type TopBadge = { type: "extra"; label: string } | { type: "rank"; rank: number; label: string; ribbonLabel?: string }

type TopBadgeSelectArgs = {
  input: GenerationInput
  mediaType: GenerationInput["mediaType"]
  releaseDate: GenerationInput["releaseDate"]
  firstAirDate: GenerationInput["firstAirDate"]
  lastAirDate: GenerationInput["lastAirDate"]
  seasonCount: GenerationInput["seasonCount"]
  nextEpisodeAirDate: GenerationInput["nextEpisodeAirDate"]
  nextEpisodeSeason: GenerationInput["nextEpisodeSeason"]
  nextEpisodeNumber: GenerationInput["nextEpisodeNumber"]
  numberOfEpisodes: GenerationInput["numberOfEpisodes"]
  originCountries: GenerationInput["originCountries"]
  genreIds: GenerationInput["genreIds"]
  voteAverage: GenerationInput["voteAverage"]
  finalRank: GenerationInput["finalRank"]
  animeRankResult: GenerationInput["animeRankResult"]
  wikidataResult: GenerationInput["wikidataResult"]
  t: GenerationInput["t"]
  tvType: GenerationInput["tvType"]
  tvStatus: GenerationInput["tvStatus"]
  tmdbKeywords: GenerationInput["tmdbKeywords"]
  imdbTop250: GenerationInput["imdbTop250"]
  whatsonFeatures: GenerationInput["whatsonFeatures"]
  disabledContentTags: GenerationInput["disabledContentTags"]
  locale: GenerationInput["locale"]
  sashOrder: GenerationInput["sashOrder"]
  queryExtra: GenerationInput["queryExtra"]
  qLabel: GenerationInput["qLabel"]
  rankingEnabled: GenerationInput["rankingEnabled"]
  preRelease: boolean
  preInTheaters: boolean
  preBeige: boolean
  badgePw: number
}

// Estratto da poster-service.ts (righe 197-301): selezione badge top (rank/extra/Coming Soon/nastro).
// Funzione sincrona e pura: nessuna lettura di stato esterno oltre agli argomenti.
export function selectTopBadge({
  input, mediaType, releaseDate, firstAirDate, lastAirDate, seasonCount, nextEpisodeAirDate, nextEpisodeSeason,
  nextEpisodeNumber, numberOfEpisodes, originCountries, genreIds, voteAverage, finalRank, animeRankResult,
  wikidataResult, t, tvType, tvStatus, tmdbKeywords, imdbTop250, whatsonFeatures, disabledContentTags, locale,
  sashOrder, queryExtra, qLabel, rankingEnabled, preRelease, preInTheaters, preBeige, badgePw,
}: TopBadgeSelectArgs) {
  const badgeInput: BadgeInput = {
    mediaType,
    tmdbId: input.tmdbId ?? null,
    digitalReleaseDate: input.digitalReleaseDate ?? null,
    releaseDate: releaseDate ?? null,
    firstAirDate: firstAirDate ?? null,
    lastAirDate: lastAirDate ?? null,
    seasonCount: seasonCount ?? null,
    nextEpisodeAirDate: nextEpisodeAirDate ?? null,
    nextEpisodeSeason: nextEpisodeSeason ?? null,
    nextEpisodeNumber: nextEpisodeNumber ?? null,
    numberOfEpisodes: numberOfEpisodes ?? null,
    originCountries: [...originCountries],
    genreIds: genreIds ? [...genreIds] : null,
    voteAverage: voteAverage ?? 0,
    trendRank: finalRank,
    animeRank: animeRankResult,
    awards: wikidataResult.awards,
    nominations: wikidataResult.nominations,
    studios: wikidataResult.studios,
    director: directorBadgeLabel(wikidataResult.director, t),
    tvType: tvType ?? null,
    tvStatus,
    keywords: [...tmdbKeywords],
    imdbTop250: !!imdbTop250,
    whatsonFeatures: whatsonFeatures ?? null,
    disabledContentTags: disabledContentTags ?? null,
  }
  const computed = computeTopBadge(badgeInput, t, locale, sashOrder ?? null, input.dateFormat ?? "locale")
  const studioBadge = computed.studioBadge
  const isNetStudio = isNetworkStudio(studioBadge)

  let topBadge: { type: "extra"; label: string } | { type: "rank"; rank: number; label: string; ribbonLabel?: string } | null = null
  // Canonical manual next-episode identity resolves to the CURRENT dated
  // label (or nothing when elapsed). Any other manual text wins verbatim;
  // an elapsed identity falls through to the computed badge (no stale date).
  const isManualNextToken = isNextEpisodeBadgeKey(queryExtra ?? null)
  const manualNextLabel = isManualNextToken
    ? getNextEpisodeLabel({
      mediaType,
      airDate: nextEpisodeAirDate ?? null,
      locale,
      dateFormat: input.dateFormat ?? "locale",
      t,
    })
    : null
  const effectiveQueryExtra = isManualNextToken ? manualNextLabel : queryExtra
  // "Badge extra" master (Informazioni): every NON-rank top badge is off when
  // the caller cleared all non-rank sash buckets, while the rank bucket stays
  // (classification follows its own switch). A manual custom extra (`extra=`)
  // must follow the same gate so it cannot resurrect a hidden extra; Coming
  // Soon/preRelease is NOT gated here — it has its own dedicated selector.
  const extrasEnabled = (sashOrder ?? DEFAULT_SASH_ORDER).some((b) => b !== "rank")
  const gatedQueryExtra = extrasEnabled ? effectiveQueryExtra : null
  // The top slot (rank AND explicit extra) is governed ONLY by the TOP
  // toggles (rankingEnabled/sash/queryExtra): disabling the lower
  // genre/rating group (badgesEnabled = false) hides just that row and
  // must NOT suppress rank/extra here. Genuine ranking OFF still hides the
  // slot via the rankingEnabled gate below — never force-enabled.
  if (rankingEnabled) {
    if (gatedQueryExtra) {
      topBadge = { type: "extra" as const, label: gatedQueryExtra }
    } else if (computed.badge) {
      const b = computed.badge
      if (b.type === "extra") {
        topBadge = { type: "extra" as const, label: b.label }
      } else {
        // Sottotitolo nastro: override custom esplicito (non rank-key) vince,
        // altrimenti il periodo computato ("Oggi", anche per gli anime).
        // Preserve old Taiwanese poster URLs that explicitly carried the previous label.
        const rankLabel = qLabel === "今日" && t("badge.today") === "TODAY" ? "TODAY" : qLabel
        const customRibbon = rankLabel && !isRankKey(rankLabel) ? rankLabel : undefined
        topBadge = { type: "rank" as const, rank: b.rank!, label: rankLabel || b.rankLabel || b.label, ribbonLabel: customRibbon ?? b.ribbonLabel ?? b.label }
      }
    }
  }
  // Badge Coming Soon: vince sul badge calcolato ma non sul custom esplicito
  // (`queryExtra`) né sull'upcomingRelease teatrale (che ha già la data).
  // Indipendente da rankingEnabled e dal master "Badge extra": è stato del
  // contenuto con il proprio selettore (`preRelease`), quindi resta visibile
  // anche con le classifiche o gli extra spenti. Il custom (`extra=`) è invece
  // soggetto al master: quando gli extra sono spenti non può risuscitarlo.
  // Fase teatrale: un film già uscito in sala usa l'etichetta "Al cinema"
  // (badge extra normale, nessun nastro); solo il non-ancora-uscito resta
  // "Prossimamente" col nastro angolare rosso.
  const comingSoonLabel = t("badge.comingSoon")
  const inTheatersLabel = t("badge.inTheaters")
  // Uscita digitale futura nota (serie: prima messa in onda): "In uscita <data>" al posto del generico
  // "Prossimamente". Niente `status`: "Released" qui riguarda solo la sala.
  const digitalLabel = preInTheaters ? null : getUpcomingReleaseLabel({
    mediaType, releaseDate: input.digitalReleaseDate, firstAirDate, locale, dateFormat: input.dateFormat ?? "locale", t,
  })
  const preReleaseLabel = preInTheaters ? inTheatersLabel : digitalLabel ?? comingSoonLabel
  // `pre` ON: le tre etichette (data "In uscita", "Prossimamente", "Al cinema")
  // vivono nel nastro rosso. `pre` OFF (preBeige): stesse etichette ma come
  // badge extra beige normale, soggetto a classifiche + master "Badge extra".
  const preBeigeActive = preBeige && rankingEnabled && extrasEnabled
  const isUpcomingTop = !!computed.upcomingRelease
    && topBadge?.type === "extra"
    && topBadge.label === computed.upcomingRelease
  if ((preRelease || preBeigeActive) && !gatedQueryExtra && !isUpcomingTop) {
    topBadge = { type: "extra" as const, label: preReleaseLabel }
  }
  const showComingSoon = !!preRelease && !gatedQueryExtra
    && topBadge?.type === "extra"
    && (topBadge.label === preReleaseLabel || isUpcomingTop)
  // Il nastro rosso segue SOLO `preRelease` (effetto pre-digital): è
  // indipendente da `ribbonEnabled`, che governa il nastro delle classifiche.
  // `pre` OFF → niente nastro (al più il badge beige, vedi preBeige).
  // Testo effettivo del nastro (una delle tre etichette).
  const ribbonTextLabel = showComingSoon && topBadge?.type === "extra" ? topBadge.label : comingSoonLabel
  const ribbonLayout = showComingSoon ? comingSoonRibbonLayout(badgePw, input.preEffects?.style) : null

  return { computed, studioBadge, isNetStudio, topBadge, gatedQueryExtra, comingSoonLabel, showComingSoon, ribbonTextLabel, ribbonLayout }
}

