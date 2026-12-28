import type { NextRequest } from "next/server"
import { fetchAddonRanking } from "@/lib/addon-ranking"
import { ANIME_RANK_MAX, isAutomaticTrendRank } from "@/lib/badge-priority"
import { familySlotKey, isChartFamilyGated, pinChartFamily, type ChartFamilyInput, type ChartFamilyPin } from "@/lib/chart-generation"
import { ensureFreshChartFamily } from "@/lib/chart-renewal"
import type { PictoriumUserConfig } from "@/lib/config-token"
import { fetchCustomRankingTop20, findRankingCustomCatalog } from "@/lib/custom-ranking"
import { createLogger } from "@/lib/logger"
import { getOriginFromRequest } from "@/lib/poster-public-url"
import { rankTrendFromPin } from "@/lib/rank-trend-label"
import { resolveRankingSource } from "@/lib/ranking-source"
import { GLOBAL_REGION_CODE, type RegionDef } from "@/lib/regions"
import type { ServerDefaults } from "@/lib/server-defaults"
import { streamingRankingCoordinates, streamingRankingItemsFromPin } from "@/lib/streaming-ranking"

/**
 * `rc=` ("rank code"): per-title version of the rank painted on the poster.
 *
 * Stremio caches images BY URL and offers no purge, so a poster whose rank
 * moves must also change URL. The token follows the same sources as the poster
 * preflight, therefore only the covers whose badge changed are downloaded
 * again. The renderer ignores it (not in POSTER_CACHE_ALLOWLIST: it never
 * splits the server cache), unlike `rk=` which overrides the rank.
 *
 * Applied to the response AFTER the body cache: a body cached for 1h (12h for
 * /meta) still carries the current ranks. Fail-open: an unknown source leaves
 * the URL untouched.
 *
 * A chart saved in a previous slot is refreshed here first, as the poster
 * preflight would do moments later: otherwise every cover of the first catalog
 * after a slot change gets a provisional URL and is downloaded twice. When the
 * refresh fails or outlasts its budget the poster may still paint a newer rank:
 * the token then carries the slot, so that image never sits under a URL reused
 * by a later rank. A chart never published is left to the poster.
 */
export const RANK_URL_PARAM = "rc"

const BUDGET_MS = 1500
/** Below BUDGET_MS, so a slow refresh still leaves the saved chart usable. */
const REFRESH_BUDGET_MS = 1200
const REFRESH_POLL_MS = 150
const POSTER_PATH_RE = /^\/api\/poster\/(movie|tv|series)\/(\d+)$/
const POSTER_FIELDS = ["poster", "landscapePoster", "banner"] as const

const log = createLogger("rank-url-token")

export interface RankUrlContext {
  readonly req: NextRequest
  readonly region: RegionDef
  readonly defaults: ServerDefaults
  readonly userConfig: Partial<PictoriumUserConfig> | null
  readonly configParam: string | null
  readonly scopedUser: string | null
  readonly apiKey?: string
  readonly mdblistKey?: string
  readonly tvdbKey?: string
}

type Slot = "movie" | "series"

interface SlotRanks {
  /** Automatic Top-20 rank; undefined = source unavailable. */
  readonly trend?: ReadonlyMap<number, number>
  readonly trendPin?: ChartFamilyPin
  readonly anime?: ReadonlyMap<number, number>
  /** Current slot of a family whose saved chart is still the previous one. */
  readonly trendStale?: string
  readonly animeStale?: string
}

function staleSlot(pin: ChartFamilyPin, family: string): string | undefined {
  const slot = familySlotKey(family)
  return pin.id < slot ? slot : undefined
}

/**
 * Saved chart of a family, refreshed when it predates the current slot. Home
 * screens open many catalogs at once and only one request owns the refresh:
 * the others wait for its publication instead of emitting provisional URLs.
 */
async function currentPin(input: ChartFamilyInput): Promise<ChartFamilyPin> {
  const saved = await pinChartFamily(input)
  if (!saved.snapshot || !staleSlot(saved, input.family)) return saved
  const signal = AbortSignal.timeout(REFRESH_BUDGET_MS)
  const refresh = async (): Promise<ChartFamilyPin> => {
    let pin = await ensureFreshChartFamily({ ...input, tmdbLang: input.regionLang, signal, prePin: saved })
    while (staleSlot(pin, input.family) && !signal.aborted && !(await isChartFamilyGated(input))) {
      await new Promise((resolve) => setTimeout(resolve, REFRESH_POLL_MS))
      pin = await pinChartFamily(input)
    }
    return pin.snapshot ? pin : saved
  }
  const expired = new Promise<ChartFamilyPin>((resolve) => {
    signal.addEventListener("abort", () => resolve(saved), { once: true })
  })
  return Promise.race([refresh().catch(() => saved), expired])
}

function topRanks(rows: Iterable<{ tmdbId?: number | null; rank: number }>): Map<number, number> {
  const out = new Map<number, number>()
  for (const { tmdbId, rank } of rows) {
    // First occurrence wins, as in the poster preflight's `find`.
    if (tmdbId && !out.has(tmdbId) && isAutomaticTrendRank(rank)) out.set(tmdbId, rank)
  }
  return out
}

async function trendRanks(ctx: RankUrlContext, slot: Slot, signal: AbortSignal): Promise<Pick<SlotRanks, "trend" | "trendPin" | "trendStale">> {
  const selection = {
    customCatalogs: ctx.userConfig?.customCatalogs ?? ctx.defaults.customCatalogs,
    streamingSelections: ctx.userConfig?.streamingSelections ?? ctx.defaults.streamingSelections,
    rankingSourceMovie: ctx.userConfig?.rankingSourceMovie ?? ctx.defaults.rankingSourceMovie,
    rankingSourceSeries: ctx.userConfig?.rankingSourceSeries ?? ctx.defaults.rankingSourceSeries,
  }
  const source = resolveRankingSource(selection, slot)
  if (source.kind === "streaming") {
    const coords = streamingRankingCoordinates(source.catalogId)
    if (!coords) return {}
    const pin = await currentPin({ regionCode: coords.regionCode, regionLang: coords.regionLang, family: coords.family })
    return pin.snapshot
      ? { trend: topRanks(streamingRankingItemsFromPin(pin, slot, coords).items), trendStale: staleSlot(pin, coords.family) }
      : {}
  }
  if (source.kind === "custom" || source.kind === "addon") {
    const custom = findRankingCustomCatalog(selection.customCatalogs, source.customId)
    if (!custom) return {}
    if (source.kind === "addon") {
      const res = await fetchAddonRanking({
        custom, slot, apiKey: ctx.apiKey, tvdbKey: ctx.tvdbKey, userId: ctx.scopedUser,
        configParam: ctx.configParam, requestOrigin: getOriginFromRequest(ctx.req), signal,
      })
      return res.status === "error" ? {} : { trend: topRanks(res.items) }
    }
    const res = await fetchCustomRankingTop20({
      custom, slot, apiKey: ctx.apiKey, mdblistKey: ctx.mdblistKey, tvdbKey: ctx.tvdbKey, userId: ctx.scopedUser, signal,
    })
    if (res.status !== "ok" && res.status !== "empty") return {}
    return { trend: topRanks(res.items.map((x, i) => ({ tmdbId: x.tmdbId, rank: i + 1 }))) }
  }
  const mode = source.mode === "popular" || source.mode === "trending" ? source.mode : "charts"
  // Unsupported pair: the poster paints no rank either.
  if (mode !== "charts" && ctx.region.code === GLOBAL_REGION_CODE) return { trend: new Map() }
  const family = `jw:${slot}:${mode}`
  const pin = await currentPin({ regionCode: ctx.region.code, regionLang: ctx.region.lang, family })
  return pin.snapshot ? { trend: topRanks(pin.snapshot.rows), trendPin: pin, trendStale: staleSlot(pin, family) } : {}
}

async function animeRanks(ctx: RankUrlContext, slot: Slot): Promise<Pick<SlotRanks, "anime" | "animeStale">> {
  const family = `anime:${slot}`
  const pin = await currentPin({
    regionCode: ctx.region.code, regionLang: ctx.region.lang, mdblistKey: ctx.mdblistKey || undefined, family,
  })
  // Anime rank = row position (same as the poster preflight).
  return pin.snapshot
    ? {
      anime: topRanks(pin.snapshot.rows.slice(0, ANIME_RANK_MAX).map((r, i) => ({ tmdbId: r.tmdbId, rank: i + 1 }))),
      animeStale: staleSlot(pin, family),
    }
    : {}
}

/** Bounded, never rejects: a slow or failing source is just "unknown". */
async function bounded<T extends object>(run: (signal: AbortSignal) => Promise<T>): Promise<T | Record<string, never>> {
  const signal = AbortSignal.timeout(BUDGET_MS)
  let onAbort: (() => void) | undefined
  const expired = new Promise<Record<string, never>>((resolve) => {
    onAbort = () => resolve({})
    signal.addEventListener("abort", onAbort, { once: true })
  })
  try {
    return await Promise.race([run(signal), expired])
  } catch (e) {
    log.debug("Rank source unavailable", { error: e instanceof Error ? e.message : String(e) })
    return {}
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort)
  }
}

interface PosterRef { readonly url: URL; readonly slot: Slot; readonly tmdbId: number }

/** Own posters that paint an automatic rank; anything else is left alone. */
function posterRef(raw: unknown, origin: string): PosterRef | null {
  if (typeof raw !== "string" || !raw.startsWith(`${origin}/api/poster/`)) return null
  let url: URL
  try { url = new URL(raw) } catch { return null }
  const m = POSTER_PATH_RE.exec(url.pathname)
  if (!m) return null
  const q = url.searchParams
  if (q.get("ranking") === "0" || q.has("rank") || q.has("rk") || q.has(RANK_URL_PARAM)) return null
  return { url, slot: m[1] === "movie" ? "movie" : "series", tmdbId: Number(m[2]) }
}

/**
 * `14`, `14u` (arrow up, `rt=1` only), `0a3` (anime #3), `0` = unranked. `x`
 * marks the one source that is unknown: a cover downloaded meanwhile must not
 * share its URL with a genuinely unranked one.
 */
function rankToken(ref: PosterRef, ranks: SlotRanks): string | null {
  if (!ranks.trend && !ranks.anime) return null
  const trend = ranks.trend?.get(ref.tmdbId) ?? null
  const dir = ref.url.searchParams.get("rt") === "1" ? rankTrendFromPin(ranks.trendPin, ref.tmdbId, trend) : null
  const anime = ranks.anime ? ranks.anime.get(ref.tmdbId) : "x"
  const stale = ranks.trendStale ?? ranks.animeStale
  return `${ranks.trend ? trend ?? 0 : "x"}${dir ? dir[0] : ""}${anime ? `a${anime}` : ""}${stale ? `s${stale}` : ""}`
}

/** Adds `rc=` to the poster URLs of a `{ metas }` or `{ meta }` response. */
export async function withRankUrlTokens(res: Response, ctx: RankUrlContext): Promise<Response> {
  if (!res.ok) return res
  let body: { metas?: unknown; meta?: unknown }
  try { body = await res.clone().json() } catch { return res }
  const metas = (Array.isArray(body.metas) ? body.metas : [body.meta])
    .filter((m): m is Record<string, unknown> => !!m && typeof m === "object")
  const origin = getOriginFromRequest(ctx.req)
  const targets = metas.flatMap((meta) => POSTER_FIELDS.flatMap((field) => {
    const ref = posterRef(meta[field], origin)
    return ref ? [{ meta, field, ref }] : []
  }))
  if (targets.length === 0) return res

  const slots = [...new Set(targets.map((t) => t.ref.slot))]
  const bySlot = new Map<Slot, SlotRanks>(await Promise.all(slots.map(async (slot) => {
    const [trend, anime] = await Promise.all([
      bounded((signal) => trendRanks(ctx, slot, signal)),
      bounded(() => animeRanks(ctx, slot)),
    ])
    return [slot, { ...trend, ...anime }] as const
  })))

  let changed = false
  for (const { meta, field, ref } of targets) {
    const token = rankToken(ref, bySlot.get(ref.slot) ?? {})
    if (token === null) continue
    const raw = meta[field] as string
    meta[field] = `${raw}${raw.includes("?") ? "&" : "?"}${RANK_URL_PARAM}=${token}`
    changed = true
  }
  if (!changed) return res
  const headers = new Headers(res.headers)
  headers.delete("content-length")
  return Response.json(body, { status: res.status, headers })
}
