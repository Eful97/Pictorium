import { concurrentMap } from "@/lib/episode-ordering"
import { detectPreDigital, shouldDetectPreDigital } from "@/lib/pre-digital-detect"
import { parseTmdbDate } from "@/lib/release-badge"
import { lookupTheatrical } from "@/lib/theatrical-remote"
import { getDetails, tmdbFindByImdb } from "@/lib/tmdb"

/**
 * Filtro "titoli non ancora usciti in digitale" (opt-in `hideUnreleasedMovies`):
 * film pre-digitali e serie con `first_air_date` futura (stesso criterio del
 * badge "In uscita").
 * Applicato DOPO la cache del body (il body resta identico con toggle ON/OFF:
 * nessun frammento di cache key, effetto immediato) e solo sulla risposta:
 * snapshot pinnati, rank e finestre `skip` restano quelli della fonte (mai
 * rinumerati). Fail-open ovunque: dato ignoto, timeout o errore = titolo
 * visibile. Verdetti cachati per (regione, tmdbId) con TTL per esito.
 */

const PER_TITLE_TIMEOUT_MS = 2500
const PAGE_DEADLINE_MS = 3000
const CONCURRENCY = 5
const TTL_HIDDEN_MS = 6 * 60 * 60 * 1000
const TTL_VISIBLE_MS = 24 * 60 * 60 * 1000
const MAX_VERDICTS = 4000

interface Verdict { hidden: boolean; exp: number }
const verdicts = new Map<string, Verdict>()

function putVerdict(key: string, hidden: boolean): void {
  if (verdicts.size >= MAX_VERDICTS) {
    const oldest = verdicts.keys().next().value
    if (oldest !== undefined) verdicts.delete(oldest)
  }
  verdicts.set(key, { hidden, exp: Date.now() + (hidden ? TTL_HIDDEN_MS : TTL_VISIBLE_MS) })
}

/** Solo per i test. */
export function __resetUnreleasedVerdicts(): void { verdicts.clear(); imdbToTmdb.clear() }

/**
 * Cataloghi coperti: classifiche built-in, Top 10 streaming e TUTTI i cataloghi
 * importati (custom, addon). Esclusi: ricerca (chi cerca un titolo deve
 * trovarlo) e anime. Le liste custom "upcoming" JustWatch sono escluse dal
 * chiamante (per definizione contengono solo titoli non ancora usciti).
 */
export function isUnreleasedFilterCatalog(catalogId: string): boolean {
  return !catalogId.startsWith("pictorium-search") && !catalogId.startsWith("pictorium-anime")
}

const POSTER_ID_RE = /\/api\/poster\/(?:movie|tv|series)\/(\d+)/
const TMDB_ID_RE = /^tmdb:(\d+)$/
const IMDB_ID_RE = /^tt\d{7,10}$/

// tt → tmdbId (stabile): evita un /find a ogni richiesta sulle liste importate.
const imdbToTmdb = new Map<string, number>()

type MetaLike = { id?: unknown; type?: unknown; poster?: unknown }

type TitleRef = { mediaType: "movie" | "tv" } & ({ tmdbId: number } | { imdbId: string })

/** Riferimento diretto (tmdbId) o da risolvere (imdbId); null = titolo non riconoscibile. */
function titleRef(m: MetaLike): TitleRef | null {
  if (m.type !== "movie" && m.type !== "series") return null
  const mediaType = m.type === "movie" ? "movie" : "tv"
  const fromPoster = typeof m.poster === "string" ? POSTER_ID_RE.exec(m.poster) : null
  const fromId = typeof m.id === "string" ? TMDB_ID_RE.exec(m.id) : null
  const n = Number((fromPoster ?? fromId)?.[1])
  if (Number.isInteger(n) && n > 0) return { mediaType, tmdbId: n }
  if (typeof m.id === "string" && IMDB_ID_RE.test(m.id)) return { mediaType, imdbId: m.id }
  return null
}

async function resolveTmdbId(ref: TitleRef, ctx: UnreleasedFilterCtx, signal: AbortSignal): Promise<number | null> {
  if ("tmdbId" in ref) return ref.tmdbId
  const cached = imdbToTmdb.get(ref.imdbId)
  if (cached) return cached
  try {
    const id = await tmdbFindByImdb(ref.imdbId, ref.mediaType, ctx.apiKey, signal)
    if (id) {
      if (imdbToTmdb.size >= MAX_VERDICTS) imdbToTmdb.clear()
      imdbToTmdb.set(ref.imdbId, id)
    }
    return id
  } catch {
    return null
  }
}

export interface UnreleasedFilterCtx {
  regionCode: string
  /** Paese secondario pre-digitale (`pr2`): digitale in uno dei due = visibile. */
  extraRegionCode?: string | null
  lang: string
  apiKey?: string
}

/** Nessun verdetto proprio: la cache TMDB dei dettagli scade già al giorno di uscita. */
async function isSeriesHidden(tmdbId: number, ctx: UnreleasedFilterCtx, signal: AbortSignal): Promise<boolean> {
  try {
    const d = await getDetails("tv", tmdbId, ctx.lang, ctx.apiKey, signal, PER_TITLE_TIMEOUT_MS)
    const firstAir = parseTmdbDate(d.first_air_date)
    return firstAir !== null && firstAir.getTime() > Date.now()
  } catch {
    return false
  }
}

async function isMovieHidden(tmdbId: number, ctx: UnreleasedFilterCtx, signal: AbortSignal): Promise<boolean | null> {
  const key = `${ctx.regionCode}:${ctx.extraRegionCode ?? ""}:${tmdbId}`
  const hit = verdicts.get(key)
  if (hit && hit.exp > Date.now()) return hit.hidden
  try {
    const d = await getDetails("movie", tmdbId, ctx.lang, ctx.apiKey, signal, PER_TITLE_TIMEOUT_MS)
    const theatricalDate = d.release_date || null
    // Film vecchio e fuori snapshot: nessun rilevamento, mai nascosto.
    if (!shouldDetectPreDigital(tmdbId, ctx.regionCode, theatricalDate)) {
      // Cachato solo se lo snapshot copre la regione: a freddo o scaduto il
      // titolo potrebbe risultare in lista pochi secondi dopo.
      if (lookupTheatrical(tmdbId, ctx.regionCode).covered) putVerdict(key, false)
      return false
    }
    const det = await detectPreDigital({
      tmdbId,
      title: d.title || d.name || null,
      theatricalDate,
      regionCode: ctx.regionCode,
      extraRegionCode: ctx.extraRegionCode,
      apiKey: ctx.apiKey,
      signal,
      timeoutMs: PER_TITLE_TIMEOUT_MS,
    })
    // Verdetto "ignoto" (nessuna prova positiva) = visibile, ma non cachato
    // a lungo: lo cacha solo se c'è una prova (fase o disponibilità).
    const hidden = det.phase !== null
    if (hidden || det.jwAvailable === true || det.digitalDate) putVerdict(key, hidden)
    return hidden
  } catch {
    return null
  }
}

export async function filterUnreleasedMovies(res: Response, ctx: UnreleasedFilterCtx): Promise<Response> {
  if (!res.ok) return res
  let body: { metas?: unknown } & Record<string, unknown>
  try {
    body = await res.clone().json()
  } catch {
    return res
  }
  const metas = body.metas
  if (!Array.isArray(metas)) return res
  const refs = metas.map((m) => titleRef(m as MetaLike))
  if (refs.every((r) => r === null)) return res

  const deadline = AbortSignal.timeout(PAGE_DEADLINE_MS)
  const result = await concurrentMap(metas, async (_m, i) => {
    const ref = refs[i]
    if (ref === null || deadline.aborted) return false
    const id = await resolveTmdbId(ref, ctx, deadline)
    if (id === null || deadline.aborted) return false
    if (ref.mediaType === "tv") return isSeriesHidden(id, ctx, deadline)
    return (await isMovieHidden(id, ctx, deadline)) === true
  }, CONCURRENCY)
  if (!result.some(Boolean)) return res

  const headers = new Headers(res.headers)
  headers.delete("content-length")
  headers.delete("content-encoding")
  return Response.json({ ...body, metas: metas.filter((_m, i) => !result[i]) }, { status: res.status, headers })
}
