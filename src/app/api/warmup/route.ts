import { NextRequest } from "next/server"
import { isGenreSeparator } from "@/lib/badge-svg/genre-basic"
import { isGenreStarTone } from "@/lib/badge-svg/genre-basic"
import { getJWRankings } from "@/lib/justwatch"
import { refreshAwardsNow } from "@/lib/awards-remote"
import { warmTop250 } from "@/lib/imdb-top250"

// Vercel: il warmup itera decine di poster in batch → richiede il massimo
// consentito qui (60s). Per le Vercel docs correnti (Functions limits, Fluid
// compute) il default E il massimo Hobby sono 300s, quindi 60s resta dentro
// i limiti di ogni piano; non alzarlo (upper bound diversi per piano/account
// e OOM/load sotto traffico reale).
export const maxDuration = 60
import { buildPosterPublicUrl } from "@/lib/poster-public-url"
import { getServerDefaults } from "@/lib/server-defaults"
import { buildStremioPosterSearchParams } from "@/lib/stremio-poster-params"
import { getWarmupCatalogs } from "@/lib/catalog-definitions"
import { getRegionDef, normalizeRegion } from "@/lib/regions"
import { getAll } from "@/lib/store"
import { isPosterMapping } from "@/lib/types"
import { getTrending, resolveRouteApiKey } from "@/lib/tmdb"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { POSTER_REFRESH_PARAM } from "@/lib/poster-runtime-cache"
import { checkAdminToken, adminAuthResponse, constantTimeEqual, isSameOrigin, originMismatchResponse } from "@/lib/auth"
import { createLogger } from "@/lib/logger"
import { envWithFallback } from "@/lib/env-compat"

const log = createLogger("warmup")

type PosterRouteType = "movie" | "series"
type WarmupStatus = "ok" | "fail"

interface WarmupTarget {
  readonly type: PosterRouteType
  readonly id: number
  readonly source: string
}

interface WarmupResult extends WarmupTarget {
  readonly status: WarmupStatus
  readonly statusCode?: number
}

interface BoundedIntInput {
  readonly value: string | null
  readonly fallback: number
  readonly min: number
  readonly max: number
}

interface BuildPosterUrlInput {
  readonly req: NextRequest
  readonly target: WarmupTarget
  readonly lang: string
}

function boundedInt(input: BoundedIntInput): number {
  const parsed = Number(input.value)
  if (!Number.isFinite(parsed)) return input.fallback
  return Math.min(Math.max(Math.floor(parsed), input.min), input.max)
}

function routeTypeForMedia(mediaType: "movie" | "tv"): PosterRouteType {
  return mediaType === "tv" ? "series" : "movie"
}

function dedupeTargets(targets: readonly WarmupTarget[]): WarmupTarget[] {
  const seen = new Set<string>()
  const unique: WarmupTarget[] = []
  for (const target of targets) {
    const key = `${target.type}:${target.id}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(target)
  }
  return unique
}

function addTarget(targets: WarmupTarget[], target: WarmupTarget): void {
  if (target.id > 0) targets.push(target)
}

function buildPosterUrl(input: BuildPosterUrlInput): URL {
  // C2: origin self-fetch — MAI dalla richiesta (host header injection/SSRF).
  // Loopback per locale/VPS; su Vercel il loopback non instrada (istanze
  // effimere) → VERCEL_URL fornita dalla piattaforma; override esplicito via
  // env per custom. Vedi selfFetchOrigin().
  const url = buildPosterPublicUrl(`/api/poster/${input.target.type}/${input.target.id}`, {
    origin: selfFetchOrigin(),
    preferCdn: input.req.nextUrl.searchParams.get("edge") !== "0",
  })
  const defaults = getServerDefaults()
  const params = buildStremioPosterSearchParams({
    lang: input.lang,
    // Stesse chiavi servite dai cataloghi (compact, v1.23.0): scaldare le
    // URL esplicite scalderebbe chiavi che nessuno richiede più.
    compactTuning: true,
    globalBadges: defaults.globalBadges,
    rankingBadges: defaults.rankingBadges,
    badgeStyle: defaults.badgeStyle,
    rankingBadgeStyle: defaults.rankingBadgeStyle,
    gradientHeight: defaults.gradientHeight,
    blurIntensity: defaults.blurIntensity,
    blurFade: defaults.blurFade,
    blurDarkness: defaults.blurDarkness,
    blurEnabled: defaults.blurEnabled,
    logoShadow: defaults.logoShadow !== false ? true : undefined,
    topBadgeScale: defaults.topBadgeScale,
    topBadgeOffsetX: defaults.topBadgeOffsetX,
    topBadgeOffsetY: defaults.topBadgeOffsetY,
    // Extra tuning: explicit only (undefined = absent = legacy fallback, `dv` invariato).
    extraBadgeScale: defaults.extraBadgeScale ?? undefined,
    extraBadgeOffsetX: defaults.extraBadgeOffsetX ?? undefined,
    extraBadgeOffsetY: defaults.extraBadgeOffsetY ?? undefined,
    genreBadgeScale: defaults.genreBadgeScale,
    qualityBadgeScale: defaults.qualityBadgeScale,
    separateRatings: defaults.separateRatings,
    separateRatingsStyle: defaults.separateRatingsStyle,
    separateBadgeScale: defaults.separateBadgeScale,
    separateBadgeOffsetX: defaults.separateBadgeOffsetX,
    separateBadgeOffsetY: defaults.separateBadgeOffsetY,
    networkLogoScale: defaults.networkLogoScale,
    genreBadgeOffsetX: defaults.genreBadgeOffsetX,
    genreBadgeOffsetY: defaults.genreBadgeOffsetY,
    qualityBadgeOffsetX: defaults.qualityBadgeOffsetX,
    qualityBadgeOffsetY: defaults.qualityBadgeOffsetY,
    networkLogoOffsetX: defaults.networkLogoOffsetX,
    networkLogoOffsetY: defaults.networkLogoOffsetY,
    // Maiuscolo badge sotto/sopra: stesse chiavi che i cataloghi emettono con ON.
    uppercaseBottom: defaults.uppercaseBottom === true ? true : undefined,
    genreSeparator: isGenreSeparator(defaults.genreSeparator) && defaults.genreSeparator !== "auto" ? defaults.genreSeparator : undefined,
    genreStarTone: isGenreStarTone(defaults.genreStarTone) && defaults.genreStarTone !== "auto" ? defaults.genreStarTone : undefined,
    uppercaseTop: defaults.uppercaseTop === true ? true : undefined,
    separateNativeScale: defaults.separateNativeScale === true ? true : undefined,
    showVoteCounts: defaults.showVoteCounts === true ? true : undefined,
    separateRatingsMax: defaults.separateRatingsMax,
    sepColor: defaults.sepColor === "white" || defaults.sepColor === "black" ? defaults.sepColor : undefined,
  })
  params.forEach((value, key) => url.searchParams.set(key, value))
  // Loopback: render within THIS request. A stale hit would answer at once and
  // leave the render to a detached refresh, so `concurrency` would cap nothing
  // (after an update every poster is stale). Fresh posters are still just hits.
  // Never on a CDN/public URL: the marker would warm a different edge entry.
  if (url.hostname === "127.0.0.1") url.searchParams.set(POSTER_REFRESH_PARAM, "1")
  return url
}

/** C2: origin fidato per il self-fetch (mai dalla richiesta). */
function selfFetchOrigin(): string {
  const explicit = envWithFallback("WARMUP_ORIGIN")?.trim().replace(/\/+$/, "")
  if (explicit) return explicit
  const vercel = process.env.VERCEL_URL?.trim()
  if (vercel) return `https://${vercel}`
  return `http://127.0.0.1:${process.env.PORT || "3000"}`
}

export async function POST(req: NextRequest) {
  const warmupToken = envWithFallback("WARMUP_TOKEN")
  // Auth coerente con le altre route admin (fail-closed: token admin o sessione
  // PIN; aperto solo in dev loopback / ALLOW_DEV_ADMIN). Il warmup è un
  // amplificatore di richieste (1 req → molti poster tentati), quindi
  // PICTORIUM_WARMUP_TOKEN resta un secondo fattore opzionale: se configurato,
  // richiede x-warmup-token esatto OPPURE un admin token valido.
  const warmupHeaderOk = !warmupToken
    ? undefined
    : (() => {
        const header = req.headers.get("x-warmup-token")
        return !!header && constantTimeEqual(header, warmupToken)
      })()
  if (warmupHeaderOk !== true && !(await checkAdminToken(req))) return adminAuthResponse()
  const rl = await rateLimit(rateLimitKey(req), "warmup")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  if (!isSameOrigin(req)) return originMismatchResponse()

  return runWarmup(req)
}

export async function GET(req: NextRequest) {
  // Vercel Cron invoca il path con GET allegando automaticamente
  // `Authorization: Bearer <CRON_SECRET>` quando la env var esiste. Mai
  // user-agent o altri segnali non autenticati: la route è un amplificatore
  // di richieste (fail-closed senza CRON_SECRET).
  const cronSecret = process.env.CRON_SECRET?.trim()
  if (!cronSecret) {
    log.warn("Cron warmup rejected: CRON_SECRET not configured")
    return adminAuthResponse()
  }
  const auth = req.headers.get("authorization")
  if (!auth || !constantTimeEqual(auth, `Bearer ${cronSecret}`)) return adminAuthResponse()
  const rl = await rateLimit(rateLimitKey(req), "warmup")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  if (!isSameOrigin(req)) return originMismatchResponse()

  return runWarmup(req)
}

async function runWarmup(req: NextRequest) {
  const deadlineAt = Date.now() + 50_000
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), 50_000)
  })
  try {
    return await prepareWarmup(req, deadlineAt, expired)
  } finally {
    clearTimeout(timer)
  }
}

async function prepareWarmup(req: NextRequest, deadlineAt: number, expired: Promise<null>) {
  const key = await Promise.race([resolveRouteApiKey(req).then(apiKey => ({ apiKey })), expired])
  if (!key) return new Response("Warmup timed out", { status: 503 })
  const { apiKey } = key
  const concurrency = boundedInt({ value: req.nextUrl.searchParams.get("concurrency"), fallback: 3, min: 1, max: 8 })
  // C2: regione per le classifiche JW (prima hardcoded IT) — la cache key
  // include già `:r<CODE>`, quindi scaldare altre regioni non avvelena IT.
  // La lingua default resta "it" salvo regione esplicita (nessun cambio di
  // comportamento per le chiamate esistenti senza parametri).
  const regionParam = req.nextUrl.searchParams.get("region") || req.nextUrl.searchParams.get("country")
  const warmRegion = normalizeRegion(regionParam || "IT")
  const warmRegionDef = getRegionDef(warmRegion)
  const warmLang = req.nextUrl.searchParams.get("lang") || (regionParam ? warmRegionDef.lang || "it" : "it")
  // C2: resume — offset nella coda dedup + nextOffset in risposta per
  // concatenare chiamate sotto la deadline interna di 50s.
  const queueOffset = boundedInt({ value: req.nextUrl.searchParams.get("offset"), fallback: 0, min: 0, max: 10000 })
  // C2: warm dei cataloghi (default off — upstream costoso). Scalda gli 8
  // WARMUP_CATALOG_IDS così il primo browse non è freddo N+1; con C1 i body
  // finiscono anche in KV cross-istanza. Chiavi pass-through dalla richiesta.
  const warmCatalogs = req.nextUrl.searchParams.get("catalogs") === "1"
  // D2: default dimezzati (~110 target invece di ~340). Prima ogni warmup
  // senza parametri veniva spesso troncato dalla deadline interna di 50s,
  // sprecando lavoro e — al boot su 512M — rischiando OOM contro il traffico
  // reale. La deadline resta per ragioni di OOM/carico, non per un limite
  // Hobby (il massimo Hobby attuale è 300s per le Vercel docs correnti).
  // Chi vuole di più passa i parametri espliciti (max invariati).
  const trendingLimit = boundedInt({ value: req.nextUrl.searchParams.get("trending"), fallback: 20, min: 0, max: 100 })
  const justWatchLimit = boundedInt({ value: req.nextUrl.searchParams.get("justwatch"), fallback: 10, min: 0, max: 50 })
  const mappingLimit = boundedInt({ value: req.nextUrl.searchParams.get("mappings"), fallback: 50, min: 0, max: 500 })

  try {
    // F4: precarica la chart IMDb Top 250 fuori dal critical path dei render
    // (primo accesso = download HTML 1-2MB). Non-fatale e idempotente.
    // Dopo lo snapshot dei premi, che di norma contiene già la chart; i poster
    // partono a snapshot caricato (max 5s), o resterebbero in cache senza novità.
    const awardsReady = refreshAwardsNow()
    void awardsReady.then(() => Date.now() < deadlineAt ? warmTop250() : undefined).catch(() => {})
    const sources = await Promise.race([expired, Promise.allSettled([
      getTrending("movie", "day", apiKey, 1),
      getTrending("tv", "day", apiKey, 1),
      justWatchLimit > 0 ? getJWRankings("MOVIE", warmRegion, justWatchLimit) : Promise.resolve([]),
      justWatchLimit > 0 ? getJWRankings("SHOW", warmRegion, justWatchLimit) : Promise.resolve([]),
      getAll(),
      awardsReady,
    ])])
    if (!sources) return new Response("Warmup timed out", { status: 503 })
    const [movies, tv, jwMovies, jwShows, mappings] = sources

    const targets: WarmupTarget[] = []
    if (movies.status === "fulfilled") {
      for (const item of movies.value.results.slice(0, trendingLimit)) {
        addTarget(targets, { type: "movie", id: item.id, source: "trending" })
      }
    }
    if (tv.status === "fulfilled") {
      for (const item of tv.value.results.slice(0, trendingLimit)) {
        addTarget(targets, { type: "series", id: item.id, source: "trending" })
      }
    }
    if (jwMovies.status === "fulfilled") {
      for (const item of jwMovies.value) {
        addTarget(targets, { type: "movie", id: item.tmdbId, source: "justwatch" })
      }
    }
    if (jwShows.status === "fulfilled") {
      for (const item of jwShows.value) {
        addTarget(targets, { type: "series", id: item.tmdbId, source: "justwatch" })
      }
    }
    if (mappings.status === "fulfilled") {
      for (const mapping of mappings.value.filter(isPosterMapping).slice(0, mappingLimit)) {
        addTarget(targets, { type: routeTypeForMedia(mapping.mediaType), id: mapping.tmdbId, source: "mapping" })
      }
    }

    const queue = dedupeTargets(targets)
    const results: WarmupResult[] = []

    // Fix M14: deadline complessivo sotto maxDuration (60s). Prima i batch
    // sequenziali con timeout 20s l'uno potevano sommare ~14 min nel caso
    // peggiore: la funzione serverless veniva terminata a metà senza ritorno.
    // Dopo la deadline non si avviano più nuovi batch (il timeout di
    // ogni fetch in corso è ridotto al tempo residuo).
    // C2: resume via ?offset= — la coda è deterministica (stessi target,
    // stesso ordine) così chiamate successive proseguono da nextOffset.
    const workQueue = queue.slice(queueOffset)
    for (let i = 0; i < workQueue.length; i += concurrency) {
      const remaining = deadlineAt - Date.now()
      // A batch started with almost no time left only aborts, yet counts as
      // processed and nextOffset would skip its targets.
      if (remaining < 1_000) {
        log.warn("Warmup deadline reached — batch loop truncated", { processed: results.length, total: workQueue.length })
        break
      }
      const batch = workQueue.slice(i, i + concurrency)
      const batchTimeout = Math.min(20_000, remaining)
      const batchResults = await Promise.all(batch.map(async (target): Promise<WarmupResult> => {
        try {
          const res = await fetch(buildPosterUrl({ req, target, lang: warmLang }), {
            signal: AbortSignal.timeout(batchTimeout),
            // Forward the resolved key via header — never in the URL (no secrets in logs).
            ...(apiKey ? { headers: { "x-api-key": apiKey } } : {}),
          })
          if (!res.ok) return { ...target, status: "fail", statusCode: res.status }
          // D2: basta scaldare la cache server — il body non serve: cancellarlo
          // invece di allocare l'intero JPEG nell'orchestratore (prima
          // `arrayBuffer()` teneva ogni poster in memoria per niente).
          await res.body?.cancel().catch(() => {})
          return { ...target, status: "ok" }
        } catch (error: unknown) {
          if (error instanceof Error) log.error("Poster failed", { error: error.message })
          return { ...target, status: "fail" }
        }
      }))
      results.push(...batchResults)
    }
    const processedTotal = queueOffset + results.length
    const nextOffset = processedTotal < queue.length ? processedTotal : null

    // C2: warm cataloghi (solo con ?catalogs=1). Stesso self-fetch dei poster:
    // scalda la cache catalogo (L1 + KV via C1) così il primo browse non paga
    // N+1 freddo. Chiavi pass-through SOLO via header x-api-key (mai in URL:
    // niente segreti in query/log). Senza api_key i cataloghi TMDB tornano
    // vuoti (come da contratto), gli anime/MDBList usano la catena
    // namespace/istanza/env della route catalogo.
    // Bound catalog fan-out: previously all warmup catalogs (8) were fetched in
    // parallel, each triggering up to ~5 TMDB calls (~40 concurrent on a cold
    // instance). Run them in small sequential batches to cap concurrency at 2
    // while preserving the 50s overall deadline and 20s per-batch cap.
    const CATALOG_WARMUP_CONCURRENCY = 2
    let catalogResults: WarmupResult[] | undefined
    if (warmCatalogs && Date.now() < deadlineAt) {
      const defs = getWarmupCatalogs()
      const collected: WarmupResult[] = []
      for (let i = 0; i < defs.length; i += CATALOG_WARMUP_CONCURRENCY) {
        if (Date.now() >= deadlineAt) break
        const batch = defs.slice(i, i + CATALOG_WARMUP_CONCURRENCY)
        const batchResults = await Promise.all(batch.map(async (def): Promise<WarmupResult> => {
          const target = { type: def.type, id: 0, source: `catalog:${def.id}` }
          try {
            const url = buildPosterPublicUrl(`/catalog/${def.type}/${def.id}.json`, { origin: selfFetchOrigin() })
            url.searchParams.set("region", warmRegion)
            const remaining = deadlineAt - Date.now()
            if (remaining <= 0) return { ...target, status: "fail" }
            const res = await fetch(url, {
              signal: AbortSignal.timeout(Math.min(20_000, remaining)),
              ...(apiKey ? { headers: { "x-api-key": apiKey } } : {}),
            })
            if (!res.ok) return { ...target, status: "fail", statusCode: res.status }
            await res.body?.cancel().catch(() => {})
            return { ...target, status: "ok" }
          } catch {
            return { ...target, status: "fail" }
          }
        }))
        collected.push(...batchResults)
      }
      catalogResults = collected
    }

    return Response.json({
      total: queue.length,
      ok: results.filter((result) => result.status === "ok").length,
      fail: results.filter((result) => result.status === "fail").length,
      offset: queueOffset,
      nextOffset,
      results,
      ...(catalogResults ? {
        catalogs: {
          ok: catalogResults.filter((r) => r.status === "ok").length,
          fail: catalogResults.filter((r) => r.status === "fail").length,
          results: catalogResults,
        },
      } : {}),
    })
  } catch (error: unknown) {
    if (error instanceof Error) log.error("Failed", { error: error.message })
    return new Response("Warmup failed", { status: 500 })
  }
}
