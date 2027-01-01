import { cacheGet, cacheSet } from "@/lib/cache"
import { getGenreList, getImages, posterUrlOriginal } from "@/lib/tmdb"
import { fetchCinemetaRating, type CinemetaMediaType } from "@/lib/cinemeta"
import { combineAbortSignals } from "@/lib/abort-signal"
import type { PosterShape } from "@/lib/types"
import { isTaiwanTitleLang, taiwanTitleArtworkPool } from "@/lib/title-language"
import { StremioCatalogType, StremioMeta, catalogTimeoutSignal } from "./shared"

/**
 * Catalog `imdbRating` contract: always a 0-10 scale decimal string, never a
 * percentage. Percent-based providers (Rotten Tomatoes, MDBList percent rows,
 * custom rating percent values) must never leak here: TMDB `vote_average` is
 * 0-10, so anything outside `(0.1, 10]` is fail-closed like a missing vote.
 * `0` keeps the historical "no vote" semantics.
 */
export function normalizeCatalogRating(value: number | null | undefined): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0.1 || value > 10) return undefined
  return value.toFixed(1)
}


/** Same guard for a cached raw body field (persisted `imdbRating` string). */
export function normalizeCatalogRatingString(value: unknown): string | undefined {
  if (typeof value !== "string" || value.trim() === "") return undefined
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return undefined
  return normalizeCatalogRating(parsed)
}


/**
 * Catalog row `imdbRating` source: Cinemeta IMDb is authoritative and
 * unconditional (the contract is "the field is IMDb"; the poster badge keeps
 * following `rsrc`). TMDB `vote_average` is the fail-open fallback — miss,
 * transport error, open breaker or a missing/invalid IMDb id all keep the row
 * served with the TMDB value instead of dropping the field or failing.
 *
 * Both paths pass through `normalizeCatalogRating`, so `<0.1`, `>10`, `0` and
 * absent never emit a value (never a fake "0.0").
 */
export async function cinemetaImdbOrTmdb(
  imdbId: string | null | undefined,
  tmdbRating: number | null | undefined,
  mediaType?: CinemetaMediaType,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const clean = typeof imdbId === "string" ? imdbId.trim().toLowerCase() : ""
  if (CATALOG_IMDB_ID_RE.test(clean)) {
    try {
      // Per-row cap equal to the catalog TMDB budget: a cold Cinemeta lookup
      // (including its secondary-type miss attempt) can never stretch a grid
      // row past the same fail-open ceiling as the details fetch.
      const rating = await fetchCinemetaRating(clean, mediaType, signal ?? catalogTimeoutSignal())
      const normalized = normalizeCatalogRating(rating)
      if (normalized !== undefined) return normalized
    } catch {
      // fail-open: TMDB `vote_average` below
    }
  }
  return normalizeCatalogRating(tmdbRating)
}


/**
 * Logo separato per NuvioTV: quando la riga espone un rendering landscape
 * (`landscapePoster`, logo già baked-in) Nuvio sovrapporrebbe il `logo` a
 * un secondo logo sopra l'immagine Pictorium. Ometterlo spegne l'overlay (il
 * /meta fa lo stesso, così l'arricchimento non lo reintroduce). Vale per i
 * titoli landscape storici E per i titoli dual-format (entrambi i canvas
 * serviti: la vista orizzontale usa il landscape).
 */
export function rowLogoSuppressed(posterShape: PosterShape, landscapePoster: string | undefined): boolean {
  return posterShape === "landscape" || landscapePoster !== undefined
}


export function catalogLogoForShape(
  posterShape: PosterShape,
  logo: string | undefined,
  landscapePoster?: string,
): string | undefined {
  return rowLogoSuppressed(posterShape, landscapePoster) ? undefined : logo
}


/**
 * Mappa genre_ids → nomi localizzati per le righe di ricerca (TMDB `/genre/list`).
 * La risposta è cachata da tmdbFetch (LRU 5 min) ed è condivisa tra richieste;
 * in caso di errore degrada a mappa vuota (righe senza generi).
 */
export async function tmdbGenreNames(stType: "movie" | "series", apiKey?: string, lang = "it-IT"): Promise<Map<number, string>> {
  try {
    const list = await getGenreList(stType === "movie" ? "movie" : "tv", lang, apiKey)
    return new Map((list.genres || []).map((g) => [g.id, g.name]))
  } catch {
    return new Map()
  }
}


/**
 * Le opzioni `genre` del manifest sono etichette fisse italiane/inglesi
 * (build-manifest: MOVIE_GENRES / SERIES_GENRES / ANIME_GENRES), identiche per
 * ogni regione. I `genres` dei meta arrivano invece da TMDB nella lingua della
 * regione: con IT combaciavano per costruzione, ma con he-IL (o ja-JP, ko-KR,
 * de-DE...) il confronto per sottostringa non trova nulla e il catalogo
 * filtrato per genere torna VUOTO. Questa tabella riporta l'etichetta del
 * manifest all'id TMDB, così il nome localizzato si ricava dalla /genre/list
 * già in cache e il confronto avviene nella lingua giusta.
 */
const MANIFEST_GENRE_TMDB_IDS: Record<string, number> = {
  azione: 28, avventura: 12, animazione: 16, commedia: 35, crime: 80,
  documentario: 99, dramma: 18, famiglia: 10751, fantascienza: 878,
  fantasy: 14, guerra: 10752, horror: 27, mistero: 9648, musica: 10402,
  romance: 10749, storia: 36, thriller: 53, western: 37,
  "action & adventure": 10759, family: 10751, kids: 10762, news: 10763,
  reality: 10764, "sci-fi & fantasy": 10765, soap: 10766, talk: 10767,
  "war & politics": 10768,
}


export function genreNamesFromIds(genreIds: number[] | undefined, genreNames: Map<number, string>): string[] | undefined {
  if (!genreIds || genreIds.length === 0) return undefined
  const names = genreIds.map((gid) => genreNames.get(gid)).filter((g): g is string => !!g)
  return names.length > 0 ? names : undefined
}


export async function catalogLogo(mediaType: "movie" | "tv", tmdbId: number, apiKey?: string, tmdbLang = "it-IT", signal?: AbortSignal): Promise<string | undefined> {
  // A5: memo 24h (hit) / 1h (miss). Il logo in catalogo è richiesto per ogni
  // item a ogni catalogo freddo (fino a 3N upstream con details+externalIds):
  // i path TMDB sono immutabili, quindi l'hit vale 24h; il miss solo 1h così
  // un logo aggiunto su TMDB viene scoperto entro l'ora. Wrapper oggetto
  // perché cacheGet segnala il miss con null (un null cachato sarebbe
  // indistinguibile). La chiave esclude l'api_key (non influisce sul payload).
  // Solo gli esiti certi vanno in memo: su eccezione (timeout/rate-limit) non
  // si cacha, così un errore transient non oscura il logo per un'ora.
  const taiwanTitle = isTaiwanTitleLang(tmdbLang)
  // Different memo key: never reuse generic zh artwork for Taiwan.
  const primary = taiwanTitle ? "zh-tw" : tmdbLang.slice(0, 2).toLowerCase()
  const memoKey = `catalog:logo:${mediaType}:${tmdbId}:${taiwanTitle ? "zh-tw-country-v2" : primary}`
  const memo = cacheGet<{ logo: string | null }>(memoKey)
  if (memo) return memo.logo ?? undefined
  try {
    // D4: tetto 1500ms (prima 2500). Il logo in catalogo è guarnizione: su
    // cold catalog 20 loghi × coda/concorrenza 5 valgono secondi di route
    // (maxDuration 60). Oltre il tetto → undefined, il poster resta completo.
    const logoSignal = combineAbortSignals(signal, 1500)
    const images = await getImages(mediaType, tmdbId, taiwanTitle ? "zh,en,null" : `${primary},en,null`, apiKey, logoSignal)
    if (images?.logos && images.logos.length > 0) {
      const itLogo = taiwanTitle
        ? taiwanTitleArtworkPool(images.logos, undefined).find((l) => l.iso_639_1 !== null)
        : images.logos.find((l) => l.iso_639_1 === primary) || images.logos[0]
      if (itLogo?.file_path) {
        const logoUrl = posterUrlOriginal(itLogo.file_path)
        cacheSet(memoKey, { logo: logoUrl }, ["catalog", "tmdb"], 24 * 60 * 60 * 1000)
        return logoUrl
      }
    }
    // A miss memo is only valid when the lookup actually ran: on
    // cancellation (request budget abort or the 1500ms logo cap firing) the
    // outcome is "unknown", and freezing a null for an hour would hide a
    // logo that resolves fine on retry.
    if (signal?.aborted || logoSignal.aborted) return undefined
    cacheSet(memoKey, { logo: null }, ["catalog", "tmdb"], 60 * 60 * 1000)
  } catch {
    // logo opzionale — ignora errori (rate limit, 404, timeout)
  }
  return undefined
}




/**
 * ID del catalogo Stremio: l'imdbId valido della fonte vince (così Stremio
 * interroga direttamente Pictorium per la risorsa `meta` con l'id portabile
 * `tt...`); senza imdbId valido si ricade sul provider id `tmdb:<id>`.
 * Validazione fail-closed (`tt` + 7-10 cifre, come `isValidImdbId` in
 * `imdb-csv.ts`): stringhe vuote/spurie e numeri nudi non escono mai come
 * id del meta. Normalizzazione in minuscolo: il resolver `/meta` matcha il
 * prefisso `tt` minuscolo.
 */
export const CATALOG_IMDB_ID_RE = /^tt\d{7,10}$/i


export function catalogMetaId(imdbId: string | null | undefined, tmdbId: number): string {
  const clean = typeof imdbId === "string" ? imdbId.trim() : ""
  if (CATALOG_IMDB_ID_RE.test(clean)) return clean.toLowerCase()
  return `tmdb:${tmdbId}`
}


/**
 * Navigazione video solo film (parità Easy Catalogs): le preview movie
 * espongono `behaviorHints.defaultVideoId` = id emesso giocabile (id IMDb
 * valido nel caso normale, fallback tipato `tmdb:<id>`) con
 * `hasScheduledVideos:false` e `videos:[]` (shape Easy). Unico punto di
 * costruzione: i rami serie restano byte-identici (nessun hint applicato).
 */
export function movieCatalogVideoHints(metaId: string): Pick<StremioMeta, "behaviorHints" | "videos"> {
  return { behaviorHints: { defaultVideoId: metaId, hasScheduledVideos: false }, videos: [] }
}


/**
 * Local genre-name filter (M6 stride reuse): same predicate the tail filter
 * applies to whole bodies, factored so the custom genre-filtered scan can
 * test each enrichment stride and stop early instead of enriching ~100 rows
 * before filtering.
 */
export function filterMetasByCatalogGenre(
  metas: StremioMeta[],
  genre: string,
  genreNameMap: Map<number, string>,
): StremioMeta[] {
  const gLower = genre.toLowerCase()
  const isFamily = gLower === "famiglia" || gLower === "family"
  const isSciFi = gLower === "fantascienza" || gLower.includes("sci-fi")
  const isAction = gLower === "azione" || gLower.includes("action")
  // Nome del genere nella lingua della regione (vedi MANIFEST_GENRE_TMDB_IDS).
  // Resta undefined per le etichette fuori tabella o quando /genre/list
  // fallisce: in quel caso il filtro degrada al confronto di prima.
  const tmdbGenreId = MANIFEST_GENRE_TMDB_IDS[gLower]
  const localizedGenre = tmdbGenreId !== undefined
    ? genreNameMap.get(tmdbGenreId)?.toLowerCase()
    : undefined
  return metas.filter((m) => {
    if (!m.genres || m.genres.length === 0) return true
    return m.genres.some((g) => {
      const gn = g.toLowerCase()
      if (gn.includes(gLower) || gLower.includes(gn)) return true
      if (localizedGenre && (gn.includes(localizedGenre) || localizedGenre.includes(gn))) return true
      if (isFamily && (gn.includes("famiglia") || gn.includes("family"))) return true
      if (isSciFi && (gn.includes("fantascienza") || gn.includes("sci-fi"))) return true
      if (isAction && (gn.includes("azione") || gn.includes("action"))) return true
      return false
    })
  })
}


export function withMovieCatalogHints(metas: StremioMeta[], stType: StremioCatalogType): StremioMeta[] {
  if (stType !== "movie") return metas
  return metas.map((m) => ({ ...m, ...movieCatalogVideoHints(m.id) }))
}
