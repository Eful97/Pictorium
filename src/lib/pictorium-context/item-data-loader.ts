"use client"

import type { SearchResult, TMDBImage } from "../types"
import { mergeImageLists, type ImageLists } from "../utils"
import { matchTMDBStudios } from "../badge-labels"
import { getRegionDef, contentLanguageForUiLang } from "../regions"
import { http } from "../http"
import type { useNavigation } from "../useNavigation"
import { type AggregatedRatings } from "../ratings"
import { computeVote } from "../rating-weights"
import type { MetaInfo } from "../context-types"
import type { Dispatch, SetStateAction, RefObject } from "react"
import type { PosterEditorCtx } from "../contexts/PosterEditorContext"
import type { LocalConfigTokenStatus } from "../useLocalConfigToken"
import { posterImageLanguages, isTaiwanTitleLang, preferArtworkRegion, resolveArtworkLocale, resolveTitleLang } from "../title-language"

/**
 * Builds the loader of the open title's data, shared by the title open and
 * the locale refresh: details and images publish together, rank and awards
 * enrich afterwards, and a superseded or aborted load never writes state.
 * Rebuilt on every render so it always reads the latest values.
 */
export function createItemDataLoader(editorCtx: PosterEditorCtx, {
  currentUserId, lang, loadAbortRef, localConfigToken, localConfigTokenStatus, mdblistApiKey, navigation,
  setMdblistMatch, setMetaInfo, setServiceErrors, setTrendRank, tmdbKey,
}: {
  currentUserId: string | null
  lang: string
  loadAbortRef: RefObject<AbortController | null>
  localConfigToken: string | null
  localConfigTokenStatus: LocalConfigTokenStatus
  mdblistApiKey: string
  navigation: ReturnType<typeof useNavigation>
  setMdblistMatch: Dispatch<SetStateAction<{ key: string; rank: number; } | null>>
  setMetaInfo: Dispatch<SetStateAction<MetaInfo>>
  setServiceErrors: Dispatch<SetStateAction<Record<string, boolean>>>
  setTrendRank: Dispatch<SetStateAction<number | null>>
  tmdbKey: string
}) {
  const { ratingSources, setBackdrops } = editorCtx
  // --- Caricamento dati item corrente (M16) ---
  // Condiviso tra openPosterBrowser e l'effetto cambio lingua: ricarica
  // dettagli + rank + awards + immagini, aggiornando metaInfo (generi/voto/badge),
  // trendRank, mdblistMatch, posters/logos/backdrops e titolo. La guardia
  // fetchIdRef evita che una risposta stale sovrascriva la selezione corrente.
  // The main path publishes artwork as soon as details+images resolve — rank
  // and awards enrich afterwards without blocking the editor (see pending).
  async function loadCurrentItemData(item: SearchResult, fetchId: number, sourcesOverride?: string[]) {
    // A replacement load aborts the previous network work; exiting the editor
    // or unmounting aborts via the lifecycle effect above. Aborting only stops
    // the network: every state update below still checks fetchIdRef.
    loadAbortRef.current?.abort()
    const controller = new AbortController()
    loadAbortRef.current = controller
    const signal = controller.signal
    const isCurrent = () => navigation.fetchIdRef.current === fetchId && loadAbortRef.current === controller && !signal.aborted
    const itemId = item.id
    const itemType = item.media_type
    const mdblistParam = mdblistApiKey ? "&mdblist_key=" + encodeURIComponent(mdblistApiKey) : ""
    // Fonti esplicite all'apertura titolo (mapping salvato): la closure
    // `ratingSources` vale ancora la sessione precedente finché setRatingSources
    // non committa — senza override il voto congelato in metaInfo userebbe le
    // fonti vecchie e gareggerebbe col refetch dell'effetto [ratingSources].
    const activeSources = sourcesOverride ?? ratingSources
    const rsrcParam = activeSources && activeSources.length > 0 ? "&rsrc=" + encodeURIComponent(activeSources.join(",")) : ""
    const regionLang = contentLanguageForUiLang(lang, editorCtx.defaultRegion)
    const titleLang = resolveTitleLang(lang, editorCtx.defaultTitleLang)
    const titleLangParam = isTaiwanTitleLang(titleLang) ? `&title_lang=${titleLang}` : ""
    const detailsUrl = `/api/tmdb/${itemId}/details?type=${itemType}&language=${regionLang}&api_key=${tmdbKey}${mdblistParam}${rsrcParam}${titleLangParam}`
    // Le immagini partono SUBITO in parallelo ai details (non dopo): la lingua
    // originale serve solo ad allargare la query quando è fuori da lang/en.
    // Niente retry qui: i dati si ricaricano al tick dopo, e un retry
    // triplicherebbe la coda peggiore (30s × 3) proprio sul path critico.
    const defaultImageLangs = posterImageLanguages(lang, titleLang)
    const imagesUrl = (langs: string) => `/api/tmdb/${itemId}/images?type=${itemType}&languages=${langs}&api_key=${tmdbKey}`
    const emptyLists: ImageLists = { posters: [], logos: [], backdrops: [] }
    type AwardPayload = { awards: string[]; nominations: string[]; studios: string[]; director: string | null; keywords: string[] }
    const noAwards: AwardPayload = { awards: [], nominations: [], studios: [], director: null, keywords: [] }
    // Optional enrichment (rank + awards) resolves in parallel with the main
    // path and never blocks it. Results arriving before the base publish are
    // stashed and merged into it, so an early optional response is never wiped
    // by the later base publish; results arriving after update only their owned
    // fields via functional updates, so manual edits and artwork selection
    // survive. Failures settle to the previous empty fallbacks without
    // rejecting the artwork path.
    const pending: { rankSettled: boolean; rank: number | null; awardsSettled: boolean; awards: AwardPayload } = {
      rankSettled: false, rank: null, awardsSettled: false, awards: noAwards,
    }
    let basePublished = false
    // Studios matched from TMDB networks/companies win over the awards
    // fallback. The base publish fills this before merging stashed awards;
    // late awards reuse it so they never overwrite a TMDB match.
    let tmdbMatchedStudios: string[] = []
    const applyAwards = (a: AwardPayload) => {
      if (!isCurrent()) return
      setMetaInfo((prev) => {
        if (navigation.fetchIdRef.current !== fetchId || signal.aborted) return prev
        return {
          ...prev,
          awards: a.awards,
          nominations: a.nominations,
          studios: tmdbMatchedStudios.length > 0 ? prev.studios : a.studios,
          director: a.director,
          keywords: a.keywords,
        }
      })
    }
    const regionLangForRank = getRegionDef(editorCtx.defaultRegion).lang
    // Namespace-aware rank (same Top 20 source as the catalogs): without it
    // the preview badge would always read JustWatch. Errors settle to null
    // via the rejection path below — never a JW substitution. Device config
    // token when the namespace is not enough; never browser-cached (the URL
    // does not version the selection). While a device token is pending or
    // failed the rank stays unsettled here (no silent namespace read); the
    // persistence effect refreshes once it resolves.
    const rankConfigParam = localConfigToken ? `&config=${encodeURIComponent(localConfigToken)}` : ""
    const rankUserParam = currentUserId ? `&u=${encodeURIComponent(currentUserId)}` : ""
    if (localConfigTokenStatus !== "pending" && localConfigTokenStatus !== "error") {
    http<{ rank: number | null }>(`/api/trending/rank?type=${itemType}&id=${itemId}&api_key=${encodeURIComponent(tmdbKey)}&region=${encodeURIComponent(editorCtx.defaultRegion)}&lang=${encodeURIComponent(regionLangForRank)}${rankUserParam}${rankConfigParam}`, { timeout: 15000, signal, cache: "no-store" }).then(
      (d) => {
        if (!isCurrent()) return
        pending.rank = d?.rank ?? null
        pending.rankSettled = true
        if (basePublished) setTrendRank(pending.rank || null)
      },
      () => {
        if (!isCurrent()) return
        pending.rank = null
        pending.rankSettled = true
        if (basePublished) setTrendRank(null)
      },
    )
    }
    http<AwardPayload>(`/api/awards/${itemType}/${itemId}?api_key=${encodeURIComponent(tmdbKey)}&lang=${encodeURIComponent(lang)}`, { timeout: 15000, signal }).then(
      (d) => {
        if (!isCurrent()) return
        pending.awards = { awards: d?.awards || [], nominations: d?.nominations || [], studios: d?.studios || [], director: d?.director || null, keywords: d?.keywords || [] }
        pending.awardsSettled = true
        if (basePublished) applyAwards(pending.awards)
      },
      () => {
        if (!isCurrent()) return
        pending.awards = noAwards
        pending.awardsSettled = true
        if (basePublished) applyAwards(noAwards)
      },
    )
    const imagesPromise: Promise<ImageLists | null> = http<ImageLists>(imagesUrl(defaultImageLangs), { timeout: 30000, retries: 0, signal }).catch(() => {
      // Abort is not an error: drop without the empty fallback so the caller
      // publishes nothing for a superseded load.
      if (!isCurrent()) return null
      return emptyLists
    })
    const detailsPromise: Promise<{ genres: { id: number; name: string }[]; voteAverage: number; voteCount: number; status: string | null; type: string | null; release_date: string | null; first_air_date: string | null; last_air_date: string | null; next_episode_to_air: { air_date: string; episode_number: number; season_number: number } | null; number_of_seasons: number | null; number_of_episodes: number | null; title: string | null; name: string | null; imdb_id: string | null; wikidata_id?: string | null; networks: { name: string; logo_path: string | null; origin_country?: string }[]; production_companies: { name: string; logo_path: string | null; origin_country?: string }[]; original_language: string; wordmarkTitle?: string; anime_ids?: SearchResult["anime_ids"]; avSpecs?: { quality?: string; formats?: readonly string[] } | null; aggregatedRatings?: AggregatedRatings | null } | null> = http<{ genres: { id: number; name: string }[]; voteAverage: number; voteCount: number; status: string | null; type: string | null; release_date: string | null; first_air_date: string | null; last_air_date: string | null; next_episode_to_air: { air_date: string; episode_number: number; season_number: number } | null; number_of_seasons: number | null; number_of_episodes: number | null; title: string | null; name: string | null; imdb_id: string | null; wikidata_id?: string | null; networks: { name: string; logo_path: string | null; origin_country?: string }[]; production_companies: { name: string; logo_path: string | null; origin_country?: string }[]; original_language: string; anime_ids?: SearchResult["anime_ids"]; aggregatedRatings?: AggregatedRatings | null }>(detailsUrl, { timeout: 30000, signal }).catch((e) => {
      // Abort is not a service error: no outage flag, no fallback published.
      if (!isCurrent()) return null
      console.error("[pictorium] Details fetch failed:", e)
      setServiceErrors((prev) => ({ ...prev, tmdb: true }))
      return { genres: [] as { id: number; name: string }[], voteAverage: 0, voteCount: 0, status: null, type: null, release_date: null, first_air_date: null, last_air_date: null, next_episode_to_air: null, number_of_seasons: null, number_of_episodes: null, title: null, name: null, imdb_id: null, wikidata_id: null, networks: [] as { name: string; logo_path: string | null; origin_country?: string }[], production_companies: [] as { name: string; logo_path: string | null; origin_country?: string }[], original_language: "en", aggregatedRatings: null }
    })
    // Main path waits only for details+images: rank/awards enrich later.
    const [details, initialData] = await Promise.all([detailsPromise, imagesPromise])
    if (!details || !initialData || !isCurrent()) return null
    const origLang = details.original_language
    const imageLangs = origLang && origLang !== lang && origLang !== titleLang && origLang !== "en" ? `${defaultImageLangs},${origLang}` : defaultImageLangs
    let data = initialData
    if (imageLangs !== defaultImageLangs) {
      // Solo quando la lingua originale aggiunge copertura: refetch e merge.
      try {
        const extra = await http<ImageLists>(imagesUrl(imageLangs), { timeout: 30000, retries: 0, signal })
        if (!isCurrent()) return null
        data = mergeImageLists(data, extra)
      } catch {
        if (!isCurrent()) return null
        // Retry failure keeps the base-language artwork (previous behavior).
      }
    }
    if (!isCurrent()) return null
    data = preferArtworkRegion(data, resolveArtworkLocale(lang, editorCtx.defaultTitleLang))
    // Single base publish: artwork + details. Already-settled optional results
    // merge in; pending ones apply later via their functional updates above.
    navigation.setSelected({ ...item, imdb_id: details.imdb_id, anime_ids: details.anime_ids, wordmarkTitle: details.wordmarkTitle })
    navigation.setPosters(data.posters || [])
    navigation.setLogos(data.logos || [])
    setBackdrops(data.backdrops || [])
    if (details.title) navigation.setSelected((prev) => ({ ...prev!, title: details.title! }))
    if (details.name) navigation.setSelected((prev) => ({ ...prev!, name: details.name! }))
    const tmdbNetworks = itemType === "tv" ? (details.networks || []).map((n: { name: string }) => n.name) : (details.production_companies || []).map((c: { name: string }) => c.name)
    tmdbMatchedStudios = matchTMDBStudios(tmdbNetworks)
    const settledAwards = pending.awardsSettled ? pending.awards : noAwards
    // The vote follows the sources active for this fetch (the same `rsrc`
    // the details URL carried): with aggregated ratings the average is
    // computed locally, so a raw server vote never sticks, and a later manual
    // source change recomputes from the newest array via the effect below.
    const baseVote = (computeVote(details.aggregatedRatings ?? null, activeSources) ?? details.voteAverage) || 0
    setMetaInfo({ avSpecs: details.avSpecs ?? null, genres: details.genres || [], voteAverage: baseVote, aggregatedRatings: details.aggregatedRatings ?? null, imdb_id: details.imdb_id ?? undefined, wikidata_id: details.wikidata_id ?? undefined, type: details.type ?? undefined, status: details.status ?? undefined, release_date: details.release_date ?? undefined, first_air_date: details.first_air_date ?? undefined, last_air_date: details.last_air_date ?? undefined, next_episode_to_air: details.next_episode_to_air ?? undefined, number_of_seasons: details.number_of_seasons ?? undefined, number_of_episodes: details.number_of_episodes ?? undefined, awards: settledAwards.awards, nominations: settledAwards.nominations, studios: tmdbMatchedStudios.length ? tmdbMatchedStudios : settledAwards.studios, director: settledAwards.director, keywords: settledAwards.keywords, networksDetailed: details.networks || [], productionCompaniesDetailed: details.production_companies || [] })
    if (pending.rankSettled) setTrendRank(pending.rank || null)
    // A pending new rank must not leave the previous load's rank visible.
    else setTrendRank(null)
    basePublished = true
    const extImdbId = item.imdb_id || details.imdb_id
    if (extImdbId) {
      http<{ match?: { key: string; rank: number } }>(`/api/mdblist?imdb=${extImdbId}&api_key=${mdblistApiKey}`, { timeout: 15000, signal }).then((d) => {
        if (!isCurrent()) return
        setMdblistMatch(d?.match || null)
      }).catch((e) => {
        // Abort is not an error: silent, no fallback applied to another load.
        if (!isCurrent()) return
        console.error("[pictorium] MDBList lookup failed:", e)
      })
    } else {
      setMdblistMatch(null)
    }
    if (!item.poster_path && data.posters?.length > 0) {
      const first = data.posters.find((p: TMDBImage) => p.iso_639_1) || data.posters[0]
      navigation.setSelected((prev) => ({ ...prev!, poster_path: first.file_path }))
    }
    return { details, data, itemId, itemType, signal }
  }
  return loadCurrentItemData
}
