import { BADGE_KEY_PREFIX } from "./i18n"

/**
 * Stable identity for a manual "next episode" selection. The dropdown offers
 * the current dated label for readability, but the saved mapping stores this
 * token (never the dated text) so the runtime can resolve the CURRENT
 * eligible label — or nothing once the window elapses. Exact match only;
 * free-text badges are never pattern-matched against it.
 */
export const NEXT_EPISODE_BADGE_KEY = `${BADGE_KEY_PREFIX}badge.nextEpisode`

/** Exact-match check for the canonical next-episode identity (never a regex). */
export function isNextEpisodeBadgeKey(value: string | null | undefined): boolean {
  return value === NEXT_EPISODE_BADGE_KEY
}

export interface BadgeResult {
  type: "extra" | "rank"
  label: string
  rank?: number
  rankLabel?: string
  /**
   * Sottotitolo del nastro classifica (stili ribbon): periodo della chart
   * (es. "Oggi", stessa label del badge centrato).
   * Assente → il nastro ripiega sulla `label`.
   */
  ribbonLabel?: string
}

type T = (key: string, params?: Record<string, string | number>) => string

const _idT: T = (k) => k

/**
 * Default sash-bucket priority — identical to the former if-chain
 * (upcoming > animeRank > trendRank > isNewMovie >
 * isNewSeries > newSeason > nextEpisode > award > imdbTop250 > nomination >
 * imdbTopRanking > certifiedFresh > verifiedHot > mustSee > subGenre >
 * trueStory > basedOnBook >
 * isKDrama > director > studio > extra). Order inside each bucket is fixed;
 * the list is steerable (subset/reorder) via `sash` query or global
 * defaults — never a DSL.
 */
export const SASH_BUCKETS = ["upcoming", "rank", "new", "award", "extra"] as const

export type SashBucket = (typeof SASH_BUCKETS)[number]

/** Tetto classifica anime: la chart MDBList è intera (centinaia di titoli),
 *  il badge rank vale solo fino alla Top 20 — oltre cade al bucket
 *  successivo, come una miss da chart. Il trend è già limitato per
 *  costruzione (fetch top-20 JustWatch). */
export const ANIME_RANK_MAX = 20

/**
 * Automatic Top-20 badge window (shared contract).
 *
 * Only official integer positions 1..20 produce an automatic numeric badge
 * (general JW Top 20, selected custom Top 20, Anime Top 20). Past-window
 * officials, non-integers and absents yield none — never clamped, never
 * remapped, never filled from outside the window. Manual `rank=`
 * overrides, diagnostic `rk=` and Fresh 1..100 keep their own contracts:
 * this gate applies ONLY to automatic resolution.
 */
export function isAutomaticTrendRank(rank: unknown): rank is number {
  return Number.isInteger(rank) && (rank as number) >= 1 && (rank as number) <= 20
}

export const DEFAULT_SASH_ORDER: readonly SashBucket[] = ["upcoming", "rank", "new", "award", "extra"]

function isSashBucket(v: string): v is SashBucket {
  return (SASH_BUCKETS as readonly string[]).includes(v)
}

/**
 * Lista `sash` query: token validi, dedup, ordine dato (non listati = spenti).
 * - assente (null/undefined) → null = catena continua (defaults);
 * - presente ma vuota (`?sash=`) → [] = tutto spento esplicito;
 * - solo garbage → null = mai spazzatura (fallback default).
 */
export function parseSashOrder(raw: string | null | undefined): SashBucket[] | null {
  if (raw === null || raw === undefined) return null
  if (!raw.trim()) return []
  const out: SashBucket[] = []
  for (const tok of raw.split(",")) {
    const v = tok.trim().toLowerCase()
    if (isSashBucket(v) && !out.includes(v)) out.push(v)
  }
  return out.length > 0 ? out : null
}

/** Normalizza una lista salvata (defaults.json): validi + dedup, ORDINE SALVATO
 *  preservato (è la scala di priorità dell'utente). Vuota = tutto spento
 *  (stato valido). */
export function normalizeSashOrder(raw: unknown): SashBucket[] | null {
  if (!Array.isArray(raw)) return null
  const out: SashBucket[] = []
  for (const v of raw) {
    const b = typeof v === "string" ? v.toLowerCase() : ""
    if (isSashBucket(b) && !out.includes(b)) out.push(b)
  }
  return out
}

/**
 * Sposta un bucket nella scala (drag & drop o frecce): indici clampati,
 * no-op se fermo o assente. Pura, testabile — il componente applica solo
 * il risultato a `defaultSashOrder`.
 */
export function moveSashItem(
  order: readonly SashBucket[],
  bucket: SashBucket,
  toIndex: number,
): SashBucket[] {
  const from = order.indexOf(bucket)
  if (from < 0) return [...order]
  const to = Math.min(Math.max(toIndex, 0), order.length - 1)
  if (to === from) return [...order]
  const next = [...order]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** true se la lista equivale al default (niente emissione `sash`, niente invalidazione cache). */
export function isDefaultSashOrder(order: readonly SashBucket[] | null | undefined): boolean {
  if (!order) return true
  return order.length === DEFAULT_SASH_ORDER.length && order.every((b, i) => b === DEFAULT_SASH_ORDER[i])
}

export interface BadgeParams {
  mediaType: "movie" | "tv"
  upcomingRelease: string | null
  isNewMovie: boolean
  isNewSeries: boolean
  /** Film con uscita digitale recente (da getJustAddedLabel) o null. */
  justAdded?: string | null
  /** Already-localized "New season [S2]" label (from getNewSeasonLabel). */
  newSeason?: string | null
  /** Already-localized "Next episode {date}" label (from getNextEpisodeLabel). */
  nextEpisode?: string | null
  animeRank: number | null
  trendRank: number | null
  award: string | null
  nomination: string | null
  studio: string | null
  director: string | null
  /** Already-localized "true story / book" content labels. */
  trueStory?: string | null
  basedOnBook?: string | null
  /** Permanent format (auto at the extra tail, before returning). */
  miniseries?: string | null
  /** Ongoing series (auto at the extra tail; NEVER frozen into mappings). */
  returning?: string | null
  subGenre?: string | null
  /** Serie TV prodotta in Corea del Sud (origin country KR). */
  isKDrama?: boolean
  /** Serie finita da poco (status Ended + ultima puntata recente). */
  seriesEnded?: string | null
  /**
   * MDBList/WhatsOn feature badges (same-response `whatson_features`, zero
   * extra fetch). Bucket `extra`, ordered before sub-genres:
   * IMDb Top-250 position > Certified Fresh > Verified Hot > Must-See.
   * Each candidate yields to the next enabled one when its canonical tag
   * (`imdbTopRanking`/`certifiedFresh`/`verifiedHot`/`mustSee`) is disabled
   * space-wide, then to the next bucket.
   */
  imdbTopRanking?: number | null
  certifiedFresh?: boolean
  verifiedHot?: boolean
  mustSee?: boolean
  imdbTop250?: boolean
  extra: string | null
  /**
   * Space-wide disabled automatic content-tag IDs (canonical, see
   * `content-tags.ts`). A disabled candidate yields to the next enabled
   * candidate inside the same bucket, then to subsequent buckets.
   * Absent/empty = historical behavior. Manual explicit overrides
   * (`queryExtra`) never pass through here and stay authoritative.
   */
  disabledContentTags?: readonly string[] | null
  /**
   * Canonical sub-genre key for the current `subGenre` label (see
   * `getSubGenreMatch`): exclusions filter on the key (`subgenre:<key>` or
   * the `subgenre` family), never on the localized label.
   */
  subGenreKey?: string | null
}

function isTagOff(tagId: string, subGenreKey: string | null | undefined, disabled: readonly string[] | null | undefined): boolean {
  if (!disabled || disabled.length === 0) return false
  if (tagId === "subgenre") {
    if (disabled.includes("subgenre")) return true
    return !!subGenreKey && disabled.includes(`subgenre:${subGenreKey}`)
  }
  return disabled.includes(tagId)
}

function resolveBucket(bucket: SashBucket, params: BadgeParams, t: T): BadgeResult | null {
  const off = (tagId: string): boolean => isTagOff(tagId, params.subGenreKey, params.disabledContentTags ?? null)
  switch (bucket) {
    case "upcoming":
      if (params.upcomingRelease && !off("upcoming")) return { type: "extra", label: params.upcomingRelease }
      return null
    case "rank":
      if (params.animeRank && params.animeRank <= ANIME_RANK_MAX) return { type: "rank", label: t("badge.anime"), rank: params.animeRank, ribbonLabel: t("badge.today") }
      // Label del rank: il periodo della chart ("Oggi", stessa sorgente del
      // nastro) in tutti gli stili — i badge centrati mostrano "#N Oggi" come
      // il nastro. `ribbonLabel` resta separato per il sottotitolo del nastro.
      // qLabel/rankLabel possono comunque sovrascrivere.
      if (params.trendRank) return { type: "rank", label: t("badge.today"), rank: params.trendRank, ribbonLabel: t("badge.today") }
      return null
    case "new":
      if (params.isNewMovie && !off("newMovie")) return { type: "extra", label: t("badge.newMovie") }
      if (params.isNewSeries && !off("newSeries")) return { type: "extra", label: t("badge.newSeries") }
      if (params.justAdded && !off("justAdded")) return { type: "extra", label: params.justAdded }
      if (params.newSeason && !off("newSeason")) return { type: "extra", label: params.newSeason }
      // Time-sensitive like "new season": right after it and above awards,
      // which never expire.
      if (params.nextEpisode && !off("nextEpisode")) return { type: "extra", label: params.nextEpisode }
      return null
    case "award":
      if (params.award && !off("award")) return { type: "extra", label: params.award }
      if (params.mediaType === "movie" && params.imdbTop250 && !off("absoluteCinema")) return { type: "extra", label: t("badge.absoluteCinema") }
      if (params.nomination && !off("nomination")) return { type: "extra", label: params.nomination }
      return null
    case "extra":
      // MDBList/WhatsOn features first (most specific accolade): each one
      // respects its own canonical content-tag opt-out.
      if (params.imdbTopRanking && !off("imdbTopRanking")) {
        return { type: "extra", label: t("badge.imdbTopRanking", { rank: params.imdbTopRanking }) }
      }
      if (params.certifiedFresh && !off("certifiedFresh")) return { type: "extra", label: t("badge.certifiedFresh") }
      if (params.verifiedHot && !off("verifiedHot")) return { type: "extra", label: t("badge.verifiedHot") }
      if (params.mustSee && !off("mustSee")) return { type: "extra", label: t("badge.mustSee") }
      if (params.subGenre && !off("subgenre")) return { type: "extra", label: params.subGenre }
      // Permanent content below news/rank/awards: true story before book
      // (deterministic documented order, both below sub-genre).
      if (params.trueStory && !off("trueStory")) return { type: "extra", label: params.trueStory }
      if (params.basedOnBook && !off("basedOnBook")) return { type: "extra", label: params.basedOnBook }
      if (params.isKDrama && !off("kdrama")) return { type: "extra", label: "K-Drama" }
      if (params.director && !off("director")) return { type: "extra", label: params.director }
      if (params.studio && !off("studio")) return { type: "extra", label: params.studio }
      if (params.miniseries && !off("miniseries")) return { type: "extra", label: params.miniseries }
      if (params.returning && !off("returning")) return { type: "extra", label: params.returning }
      if (params.seriesEnded && !off("seriesEnded")) return { type: "extra", label: params.seriesEnded }
      if (params.extra && !off("absoluteCinema")) return { type: "extra", label: params.extra }
      return null
  }
}

export function computeBadge(params: BadgeParams, _t?: T, order?: readonly SashBucket[] | null): BadgeResult | null {
  const t = _t || _idT
  for (const bucket of order ?? DEFAULT_SASH_ORDER) {
    const hit = resolveBucket(bucket, params, t)
    if (hit) return hit
  }
  return null
}

/**
 * Compute the Absolute Cinema badge from IMDb chart membership.
 * Eligibility = movies ranked 1..100 of the ordered Top 250 snapshot
 * (`isImdbTop100`); the `imdbTop250` flag name is legacy and now carries
 * that Top-100 eligibility (minimal diff, documented here).
 */
export function computeAbsoluteCinema(params: {
  mediaType: "movie" | "tv"
  imdbTop250: boolean
}, _t?: T): string | null {
  const t = _t || _idT
  if (params.mediaType === "movie" && params.imdbTop250) return t("badge.absoluteCinema")
  return null
}

function keyed(key: string): string {
  return `${BADGE_KEY_PREFIX}${key}`
}

/**
 * Segni arabi vocalici/direzionali a larghezza zero (tashkeel U+064B-U+0652,
 * U+0670 + RLM/LRM/ALM): TMDB li restituisce dentro gli status arabi
 * (es. "Ended" ar = "مُنتهٍ"). Spogliarli rende il match robusto a tutte
 * le varianti di vocalizzazione.
 */
export function stripArabicDiacritics(s: string): string {
  return s.replace(/[\u064B-\u0652\u0670\u200E\u200F\u061C]/g, "")
}

/**
 * True se il `type` TMDB indica una miniserie. Solo en/it/nl: in arabo TMDB
 * restituisce il generico "مسلسلات" (indistinguibile da una serie normale),
 * quindi niente match arabo — degrada a null, mai un falso positivo.
 * Formula unica: mai forkare (usata da computeTopBadge, getAllBadgeOptions
 * e dal menu Etichette dell'editor).
 */
export function isMiniseriesType(tvType: string | null | undefined): boolean {
  const v = (tvType || "").toLowerCase().trim()
  return v === "miniseries" || v === "miniserie" || v === "mini-serie"
}

/**
 * True se lo `status` TMDB indica una serie in corso. "Returning Series"
 * (en), "In corso" (it), "موسم جديد قادم" (ar), "Yeni Sezonu Olan Diziler"
 * (tr), "Terugkerende serie" (nl), "Återkommande serie" (sv) — verificati
 * su TMDB. Formula unica: mai forkare (vedi isMiniseriesType).
 */
export function isReturningStatus(tvStatus: string | null | undefined): boolean {
  const v = (tvStatus || "").toLowerCase().trim()
  if (v === "returning series" || v === "in corso") return true
  if (v === "terugkerende serie" || v === "yeni sezonu olan diziler" || v === "återkommande serie") return true
  return stripArabicDiacritics(v) === "موسم جديد قادم"
}

export function getAllBadgeOptions(params: {
  upcomingRelease: string | null
  isNewMovie: boolean
  isNewSeries: boolean
  newSeason?: string | null
  justAdded?: string | null
  /** Already-localized "Next episode {date}" label (manual menu). */
  nextEpisode?: string | null
  animeRank: number | null
  trendRank: number | null
  award: string | null
  nomination: string | null
  /** Tutte le vittorie trovate (liste ID): il menu le offre come scelte manuali. */
  awardWins?: string[]
  studio: string | null
  director: string | null
  subGenre?: string | null
  /** Already-localized content labels (manual menu). */
  trueStory?: string | null
  basedOnBook?: string | null
  /** Already-localized "Only N episodes" label: replaces the plain Miniseries. */
  fewEpisodes?: string | null
  isKDrama?: boolean
  imdbTop250?: boolean
  seriesEnded?: string | null
  extra: string | null
  mediaType: "movie" | "tv"
  voteAverage: number
  tvType: string | null | undefined
  tvStatus: string | null | undefined
}): string[] {
  const options = new Set<string>()
  if (params.upcomingRelease) options.add(params.upcomingRelease)
  if (params.isNewMovie) options.add(keyed("badge.newMovie"))
  if (params.isNewSeries) options.add(keyed("badge.newSeries"))
  if (params.newSeason) options.add(keyed("badge.newSeason"))
  if (params.justAdded) options.add(params.justAdded)
  // Manual next-episode stores the stable token identity, never the dated
  // text: the runtime resolves the current label (or nothing when elapsed).
  if (params.nextEpisode) options.add(NEXT_EPISODE_BADGE_KEY)
  if (params.trendRank) options.add(keyed("badge.today"))
  if (params.animeRank && params.animeRank <= ANIME_RANK_MAX) options.add(keyed("badge.anime"))
  if (params.award) options.add(params.award)
  if (params.awardWins) for (const w of params.awardWins) if (w) options.add(w)
  if (params.mediaType === "movie" && params.imdbTop250) options.add(keyed("badge.absoluteCinema"))
  if (params.nomination) options.add(params.nomination)
  if (params.subGenre) options.add(params.subGenre)
  if (params.trueStory) options.add(params.trueStory)
  if (params.basedOnBook) options.add(params.basedOnBook)
  if (params.isKDrama) options.add("K-Drama")
  if (params.director) options.add(params.director)
  if (params.studio) options.add(params.studio)
  if (params.mediaType === "tv") {
    if (isMiniseriesType(params.tvType)) options.add(params.fewEpisodes ?? keyed("badge.miniseries"))
    if (isReturningStatus(params.tvStatus)) options.add(keyed("badge.returning"))
    if (params.seriesEnded) options.add(params.seriesEnded)
  }
  options.delete("")
  return [...options]
}
