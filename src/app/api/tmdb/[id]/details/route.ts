import { lookupAVSpecsServer } from "@/lib/av-specs-remote"
import crypto from "node:crypto"
import { NextRequest } from "next/server"
import { getDetails, getDetailsWithExternalIds, getExternalIds, resolveRouteApiKey } from "@/lib/tmdb"
import { RATINGS_PARTIAL_TTL_MS, fetchAggregatedRating, isMdbTmdbIdentityUsable, resolveRatingSources } from "@/lib/ratings"
import { computeVote } from "@/lib/rating-weights"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { cacheGet, cacheSet } from "@/lib/cache"
import { envWithFallback } from "@/lib/env-compat"
import { isTaiwanTitleLang, taiwanTitleText } from "@/lib/title-language"
import { findAnimeByTmdb } from "@/lib/anime-id-map"

// Tetto massimo per l'attesa del voto medio TMDB+IMDb (MDBList): se il fetch
// è lento si usa il voto TMDB, coerente con la route poster (stesso knob
// PICTORIUM_RATING_WAIT_MS, stesso default).
const RATING_WAIT_MS = (() => {
  const raw = envWithFallback("RATING_WAIT_MS")
  const n = raw ? parseInt(raw, 10) : 1500
  return Number.isFinite(n) && n >= 300 && n <= 10000 ? n : 1500
})()

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const rl = await rateLimit(rateLimitKey(req), "tmdb")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  const { id } = await params
  const type = req.nextUrl.searchParams.get("type") || "movie"
  const language = req.nextUrl.searchParams.get("language") || "it-IT"
  const taiwanTitle = isTaiwanTitleLang(req.nextUrl.searchParams.get("title_lang"))
  const apiKey = await resolveRouteApiKey(req)
  const mdblistKey = await resolveRouteApiKey(req, "mdblist")
  const simklKey = await resolveRouteApiKey(req, "simkl")
  const omdbKey = await resolveRouteApiKey(req, "omdb")
  // Stesso default della poster route: assente/vuota/invalida -> IMDb-only
  // (`DEFAULT_RATING_SOURCES`), mai legacy all-source. Solo default locale,
  // nessun mapping o token.
  const ratingSources = resolveRatingSources(req.nextUrl.searchParams.get("rsrc"))
  const mediaType = type === "tv" || type === "series" ? "tv" : "movie"
  const tmdbId = Number(id)
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
    return Response.json({ genres: [], voteAverage: 0, voteCount: 0, status: null, type: null, release_date: null, first_air_date: null, last_air_date: null, next_episode_to_air: null, number_of_seasons: null, number_of_episodes: null, title: null, name: null, imdb_id: null })
  }
  // Return every association for this media side, without choosing a season.
  // Computed outside the details cache so snapshot updates also reach cache hits.
  const animeMatches = findAnimeByTmdb(tmdbId, mediaType)
  const anime_ids = {
    kitsu: [...new Set(animeMatches.flatMap((match) => match.k ? [match.k] : []))],
    mal: [...new Set(animeMatches.flatMap((match) => match.m ? [match.m] : []))],
  }
  // mdblist_key, simkl_key e rsrc cambiano il voto medio → parte del cache key.
  // Le fonti anime non hanno chiavi (endpoint pubblici): rsrcKey le copre.
  const mdblistHash = mdblistKey ? crypto.createHash("sha1").update(mdblistKey).digest("hex").slice(0, 8) : ""
  const simklHash = simklKey ? crypto.createHash("sha1").update(simklKey).digest("hex").slice(0, 8) : ""
  const omdbHash = omdbKey ? crypto.createHash("sha1").update(omdbKey).digest("hex").slice(0, 8) : ""
  const rsrcKey = ratingSources.slice().sort().join(",")
  // v15: default esplicito IMDb-only, mai all-source; nuova precedenza direct.
  // (Il frammento rsrcKey distingue comunque le selezioni, incluso il vecchio
  // default imdb+tmdb: le entry pre-cambio non vengono riusate.)
  const cacheKey = `details:v15${taiwanTitle ? "tw" : ""}:${type}:${tmdbId}:${language}:${mdblistHash || "nomk"}:${simklHash || "nosk"}:${rsrcKey}${omdbHash ? `:om${omdbHash}` : ""}`
  interface Genre { id: number; name: string }
  interface Episode { id: number; name: string; air_date: string | null; episode_number: number; season_number: number }

  const cached = cacheGet<{ title?: string; name?: string; genres: Genre[]; voteAverage: number; voteCount: number; type?: string; status?: string; release_date?: string; first_air_date?: string; last_air_date?: string; next_episode_to_air?: Episode | null; number_of_seasons?: number; number_of_episodes?: number; networks?: { id: number; name: string; logo_path: string | null; origin_country: string }[]; production_companies?: { id: number; name: string; logo_path: string | null; origin_country: string }[]; imdb_id?: string | null; wikidata_id?: string | null; original_language?: string }>(cacheKey)
  if (cached) return Response.json({ ...cached, anime_ids, avSpecs: lookupAVSpecsServer((cached as { imdb_id?: string | null }).imdb_id) })
  try {
    const detailsSignal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(8000) : undefined
    const combined = await getDetailsWithExternalIds(mediaType, tmdbId, language, apiKey, detailsSignal, 8000, ...(taiwanTitle ? [true] as const : [])).catch(() => null)
    const appendedImdbId = combined?.external_ids?.imdb_id
    const appendedWikidataId = combined?.external_ids?.wikidata_id
    // Explicit null is a known absence. Missing or malformed appended fields
    // can still be recovered from the standalone IDs endpoint.
    const hasImdbId = appendedImdbId === null || typeof appendedImdbId === "string"
    const hasWikidataId = appendedWikidataId === null || typeof appendedWikidataId === "string"
    const [data, fallbackIds] = await Promise.all([
      combined ?? getDetails(mediaType, tmdbId, language, apiKey, detailsSignal, 8000, ...(taiwanTitle ? [true] as const : [])),
      hasImdbId && hasWikidataId
        ? null
        : getExternalIds(mediaType, tmdbId, apiKey, detailsSignal, 8000).catch(() => null),
    ])
    const imdbId = hasImdbId ? appendedImdbId : fallbackIds?.imdb_id ?? null
    const wikidataId = hasWikidataId ? appendedWikidataId : fallbackIds?.wikidata_id ?? null
    let aggregatedData: Awaited<ReturnType<typeof fetchAggregatedRating>> = null
    let ratingsPartial = false
    // Task C: senza IMDb ma con TMDB id + tipo esplicito (qui mediaType è
    // sempre movie|tv) si richiedono comunque le fonti via /tmdb/{movie|show}/.
    const canRequestRatings = !!imdbId || isMdbTmdbIdentityUsable(tmdbId, mediaType)
    const rating = canRequestRatings
      ? (await (async () => {
          // Fix L19: timer della race cancellato se vince il fetch del rating.
          // Il signal dedicato abortisce l'upstream residuo in finally (niente
          // zombie oltre la race: prima la route non passava alcun signal).
          const ratingCtrl = new AbortController()
          let ratingTimer: ReturnType<typeof setTimeout> | undefined
          const ratingTimeout = new Promise<Awaited<ReturnType<typeof fetchAggregatedRating>>>((resolve) => {
            ratingTimer = setTimeout(() => resolve(null), RATING_WAIT_MS)
          })
          try {
            const wantSimkl = !!(ratingSources.includes("simkl") && simklKey)
            const wantAnilist = !!ratingSources.includes("anilist")
            const wantKitsu = !!ratingSources.includes("kitsu")
            const wantImdb = ratingSources.includes("imdb")
            const aggregated = await Promise.race([
              fetchAggregatedRating(imdbId, mdblistKey, ratingCtrl.signal, {
                simklKey,
                omdbKey,
                tmdbId,
                mediaType,
                wantSimkl,
                wantAnilist,
                wantKitsu,
                wantImdb,
                jwTitle: data.title || data.name || null,
                requestedSources: ratingSources,
                ratingWaitMs: RATING_WAIT_MS,
                tmdbFallbackVote: data.vote_average ?? undefined,
                tmdbFallbackVoteCount: data.vote_count,
              }).catch(() => null),
              ratingTimeout,
            ])
            aggregatedData = aggregated
            ratingsPartial = aggregated?.partial === true
            const avgVote = computeVote(aggregated, ratingSources)
            return avgVote ?? data.vote_average ?? 0
          } finally {
            if (ratingTimer) clearTimeout(ratingTimer)
            ratingCtrl.abort()
          }
        })())
      : data.vote_average ?? 0
    // The preview uses wikidata_id for its awards REST lookup.
    const body = { title: data.title, name: data.name, genres: data.genres || [], voteAverage: rating, voteCount: data.vote_count, type: data.type, status: data.status, release_date: data.release_date, first_air_date: data.first_air_date, last_air_date: data.last_air_date, next_episode_to_air: data.next_episode_to_air, number_of_seasons: data.number_of_seasons, number_of_episodes: data.number_of_episodes, networks: data.networks, production_companies: data.production_companies, imdb_id: imdbId, wikidata_id: wikidataId, original_language: data.original_language, aggregatedRatings: aggregatedData, ...(taiwanTitle ? { wordmarkTitle: taiwanTitleText(data) } : {}) }
    cacheSet(cacheKey, body, ["tmdb", "details"], ratingsPartial ? RATINGS_PARTIAL_TTL_MS : undefined)
    return Response.json({ ...body, anime_ids, avSpecs: lookupAVSpecsServer(imdbId) })
  } catch {
    return Response.json({ genres: [], voteAverage: 0, voteCount: 0, status: null, type: null, release_date: null, first_air_date: null, last_air_date: null, next_episode_to_air: null, number_of_seasons: null, number_of_episodes: null, title: null, name: null, imdb_id: null })
  }
}
