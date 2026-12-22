import type { resolveCustomRatingConfig, RatingItem } from "@/lib/custom-rating"
import { mergeDemoSampleRatings, neutralSampleRatings } from "@/lib/demo-samples"
import { fetchAggregatedRating, pickSeparateRatings, type resolveRatingSources, type SeparateRating } from "@/lib/ratings"
import { computeVote } from "@/lib/rating-weights"
import type { resolveSeparateNativeScale } from "@/lib/poster-config"
import { RATING_WAIT_MS } from "./constants"
import type { PosterTitleMeta } from "./sources"

interface RatingsWaitInput {
  aggregatedRating: ReturnType<typeof fetchAggregatedRating> | null
  ratingAbort: AbortController | null
  multiRatingOnly: boolean
  ratingKeyFromRequest: boolean
  neutralSample: boolean
  demoSamples: boolean
  sepDisplay: boolean
  reqRatingSources: ReturnType<typeof resolveRatingSources>
  customRatingConfig: ReturnType<typeof resolveCustomRatingConfig>
  separateNativeScale: ReturnType<typeof resolveSeparateNativeScale>
}

/** Attende (con tetto) i rating aggregati; muta `ratings` e `titleMeta.voteAverage`. */
export async function awaitRatings(input: RatingsWaitInput, ratings: RatingItem[], titleMeta: PosterTitleMeta) {
  const {
    aggregatedRating, ratingAbort, multiRatingOnly, ratingKeyFromRequest, neutralSample, demoSamples,
    sepDisplay, reqRatingSources, customRatingConfig, separateNativeScale,
  } = input
  // Colonna rating separati: popolata dai sources aggregati dopo la race.
  let sepItems: SeparateRating[] = []
  // A1: upgrade del voto con la media TMDB+IMDb, ma con tetto breve: oltre
  // RATING_WAIT_MS si usa il voto TMDB già impostato (niente blocco lungo).
  // Dopo la race, se il fetch è ancora in corso viene abortito (no-op se ha
  // già vinto): il risultato è scartato, non ha senso tenerlo in background.
  // Demo samples: merge gap-only sulle fonti richieste (i voti reali non si
  // toccano mai). Nessuna attesa aggiuntiva: la race sotto è quella esistente,
  // saltata del tutto senza promise di fetch. Il rendering resta gated dai
  // toggle a valle (br/custom/sep), mai forzato qui.
  let aggregated: Awaited<ReturnType<typeof fetchAggregatedRating>> = null
  let ratingsDegraded = false
  if (aggregatedRating) {
    // Fix L3: timer della race RATING_WAIT cancellato se vince il fetch.
    let ratingTimer: ReturnType<typeof setTimeout> | undefined
    const ratingTimeout = new Promise<Awaited<ReturnType<typeof fetchAggregatedRating>>>((resolve) => {
      ratingTimer = setTimeout(() => resolve(null), RATING_WAIT_MS)
    })
    aggregated = await Promise.race([aggregatedRating, ratingTimeout])
    if (ratingTimer) clearTimeout(ratingTimer)
    ratingAbort?.abort()
    // Una chiave MDBList/Simkl/OMDb passata dalla richiesta (query/header) che non
    // produce rating: render degradato, TTL effimero. La chiave di cache non
    // contiene la chiave (solo `mdb=1`/`simkl=1`), quindi senza questo una
    // chiave non valida in query lasciava in cache per 6-24 h, per tutti, un
    // poster senza rating (audit M5). Le chiavi di spazio/istanza restano
    // sulla policy di prima (un timeout non accorcia il TTL).
    ratingsDegraded = (aggregated === null || aggregated.partial === true) && ratingKeyFromRequest
  }
  // Copia merged (mai in place: l'aggregato reale può essere cachato).
  const effectiveAggregated = neutralSample
    ? neutralSampleRatings(reqRatingSources)
    : demoSamples ? mergeDemoSampleRatings(aggregated, reqRatingSources) : aggregated
  if (effectiveAggregated) {
    const imdbRating = effectiveAggregated?.sources.imdb
    if (customRatingConfig.enabled && typeof imdbRating === "number" && Number.isFinite(imdbRating) && imdbRating > 0 && imdbRating <= 10) {
      ratings.push({ id: "imdb", name: "IMDb", value: imdbRating, format: "decimal" })
    }
    if (!multiRatingOnly) {
      const avgVote = computeVote(effectiveAggregated, reqRatingSources)
      if (typeof avgVote === "number" && avgVote > 0) titleMeta.voteAverage = avgVote
    }
    // Colonna separati: dai sources aggregati (anche con media skippata via
    // multiRatingOnly — i sources servono comunque). Vuoto → fallback media.
    // Vale per entrambi i canvas (la colonna segue il badge qualità).
    if (sepDisplay) sepItems = pickSeparateRatings(effectiveAggregated, reqRatingSources, undefined, separateNativeScale)
    ratingAbort?.abort()
  }
  return { aggregated, ratingsDegraded, sepItems }
}
