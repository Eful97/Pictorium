import { NextRequest } from "next/server"
import { getById, remove, removeAliasesFor, upsert } from "@/lib/store"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { cacheInvalidate, cacheInvalidatePosterDataFor, cacheInvalidatePosterDataForUser } from "@/lib/cache"
import { bumpCatalogEpoch } from "@/lib/catalog-epoch"
import { mappingUpdateSchema } from "@/lib/validation"
import { checkAdminToken, isSameOrigin, adminAuthResponse, originMismatchResponse } from "@/lib/auth"
import { checkUserAuth, getScopedUserId, extractUserParam, invalidUserResponse, isMultiUserEnabled, userAuthResponse, scopedRateLimitKey } from "@/lib/user-auth"
import { readJsonBody, BodyTooLargeError, DEFAULT_MAX_BODY_BYTES } from "@/lib/read-body"
import { sanitizeEpisodeThumbnailStills, MAX_EPISODE_STILL_OVERRIDES } from "@/lib/episode-stills"
import { isPosterMapping, type Mapping } from "@/lib/types"
import { CUSTOM_PLOT_MAX, sanitizeCustomPlot } from "@/lib/custom-plot"
import { rotationLockKey, SAVE_LOCK_WAIT_MS, withRotationLock } from "@/lib/poster-rotation"

type RouteParams = { id: string }

function resolveScope(req: NextRequest): { scoped: string | null; error?: Response } {
  const rawUser = extractUserParam(req)
  if (rawUser && isMultiUserEnabled() && !getScopedUserId(rawUser)) {
    return { scoped: null, error: invalidUserResponse() }
  }
  return { scoped: getScopedUserId(rawUser) }
}

async function checkUserWrite(req: NextRequest, scoped: string): Promise<Response | null> {
  if (!(await checkUserAuth(req, scoped))) return userAuthResponse()
  if (!isSameOrigin(req)) return originMismatchResponse()
  return null
}

export async function GET(req: NextRequest, { params }: { params: Promise<RouteParams> }) {
  const { scoped, error } = resolveScope(req)
  const rl = await rateLimit(error ? rateLimitKey(req) : (scoped ? await scopedRateLimitKey(req, scoped) : rateLimitKey(req)), "mappings")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  if (error) return error
  const { id } = await params
  const [type, tmdbIdStr] = id.split(":")
  const tmdbId = Number(tmdbIdStr)
  // Stessa validazione di PUT/DELETE (finding 17): evita chiavi arbitrarie
  // (es. "garbage:NaN") verso lo store.
  if (!tmdbId || !type || (type !== "movie" && type !== "tv")) {
    return Response.json({ error: "Invalid id format" }, { status: 400 })
  }
  if (scoped) {
    if (!(await checkUserAuth(req, scoped))) return userAuthResponse()
  }
  const mapping = await getById(type as "movie" | "tv", tmdbId, scoped)
  if (!mapping) return Response.json({ error: "not found" }, { status: 404 })
  // Fix L34: header cache esplicito. Nota fail-open: su istanza pubblica senza
  // ADMIN_TOKEN questa GET è aperta (l'editor la usa per il WYSIWYG) — i dati
  // dei mapping non sono segreti (stesso livello dei poster pubblici), ma sono
  // mutabili: no-store evita che browser/CDN servano copie stantie.
  return Response.json(mapping, { headers: { "Cache-Control": "no-store" } })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<RouteParams> }) {
  const { scoped, error } = resolveScope(req)
  const rl = await rateLimit(error ? rateLimitKey(req) : (scoped ? await scopedRateLimitKey(req, scoped) : rateLimitKey(req)), "mappings")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  if (error) return error
  if (scoped) {
    const denied = await checkUserWrite(req, scoped)
    if (denied) return denied
  } else {
    if (!(await checkAdminToken(req))) return adminAuthResponse()
    if (!isSameOrigin(req)) return originMismatchResponse()
  }
  const { id } = await params
  const [type, tmdbIdStr] = id.split(":")
  const tmdbId = Number(tmdbIdStr)
  if (!tmdbId || !type || (type !== "movie" && type !== "tv")) {
    return Response.json({ error: "Invalid id format" }, { status: 400 })
  }
  let body: unknown
  try {
    body = await readJsonBody(req, DEFAULT_MAX_BODY_BYTES)
  } catch (e) {
    if (e instanceof BodyTooLargeError) return Response.json({ error: "Request body too large" }, { status: 413 })
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  const parsed = mappingUpdateSchema.safeParse(body)
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.flatten() }, { status: 400 })
  }
  // Read-modify-write sotto il lock della rotazione: né la rotazione né questo
  // update possono riscrivere un record letto prima della scrittura dell'altro.
  const found = await withRotationLock(rotationLockKey(type, tmdbId, scoped), async () => {
    const existing = await getById(type as "movie" | "tv", tmdbId, scoped, { fresh: true })
    if (!existing) return false
    const hasField = <K extends keyof typeof parsed.data>(key: K) =>
      Object.prototype.hasOwnProperty.call(parsed.data, key)
    await upsert({
      ...existing,
      ...parsed.data,
      logoPath: hasField("logoPath") ? (parsed.data.logoPath ?? null) : existing.logoPath,
      backdropPath: hasField("backdropPath") ? (parsed.data.backdropPath ?? null) : existing.backdropPath,
      backdropLanguage: hasField("backdropLanguage") ? parsed.data.backdropLanguage
        : hasField("backdropPath") && parsed.data.backdropPath !== existing.backdropPath ? null : existing.backdropLanguage,
      customBadge: hasField("customBadge") ? (parsed.data.customBadge ?? null) : existing.customBadge,
      badgeExtra: hasField("badgeExtra") ? (parsed.data.badgeExtra ?? null) : existing.badgeExtra,
      originalPosterPath: parsed.data.originalPosterPath ?? existing.originalPosterPath,
      language: hasField("language") ? (parsed.data.language ?? null) : existing.language,
      genreName: parsed.data.genreName ?? existing.genreName,
      voteAverage: parsed.data.voteAverage ?? existing.voteAverage,
      trendRank: parsed.data.trendRank ?? existing.trendRank,
      trendPeriod: parsed.data.trendPeriod ?? existing.trendPeriod,
      tvType: parsed.data.tvType ?? existing.tvType,
      tvStatus: parsed.data.tvStatus ?? existing.tvStatus,
      accentColor: parsed.data.accentColor ?? existing.accentColor,
      accentColorTop: parsed.data.accentColorTop ?? existing.accentColorTop,
      badgeRank: parsed.data.badgeRank ?? existing.badgeRank,
      badgeLabel: parsed.data.badgeLabel ?? existing.badgeLabel,
      animeRank: hasField("animeRank") ? (parsed.data.animeRank ?? null) : existing.animeRank,
      // External-URL custom base: present → save (null = remove), absent →
      // preserve. updatedAt is always bumped → `mv` in Stremio URLs and `:mu`
      // in the cache key invalidate the previous poster. The two bases are
      // per-format independent: each PUT only touches the key it names.
      customPosterUrl: hasField("customPosterUrl") ? (parsed.data.customPosterUrl ?? null) : existing.customPosterUrl,
      customBackdropUrl: hasField("customBackdropUrl") ? (parsed.data.customBackdropUrl ?? null) : existing.customBackdropUrl,
      releaseDate: parsed.data.releaseDate ?? existing.releaseDate,
      firstAirDate: parsed.data.firstAirDate ?? existing.firstAirDate,
      logoDisabled: parsed.data.logoDisabled ?? existing.logoDisabled,
      episodeGroupId: hasField("episodeGroupId") ? (parsed.data.episodeGroupId ?? null) : existing.episodeGroupId,
      customPlot: hasField("customPlot") ? (sanitizeCustomPlot(parsed.data.customPlot) ?? null) : existing.customPlot,
      tmdbId: existing.tmdbId,
      mediaType: existing.mediaType,
      updatedAt: new Date().toISOString(),
    }, scoped)
    return true
  }, SAVE_LOCK_WAIT_MS)
  if (!found) return Response.json({ error: "not found" }, { status: 404 })
  if (scoped) {
    cacheInvalidatePosterDataForUser(type, tmdbId, scoped)
    await bumpCatalogEpoch(scoped)
    return Response.json({ ok: true })
  }
  cacheInvalidatePosterDataFor(type, tmdbId)
  cacheInvalidate("stremio")
  // Bump epoch cataloghi (F3): invalidazione cross-instance.
  await bumpCatalogEpoch()
  return Response.json({ ok: true })
}

/**
 * Thumbnail/order/plot write: persists ONLY the per-title episode-thumbnail keys
 * (`episodeThumbnailStills`, `thumbnailRotation`), the season order
 * (`episodeGroupId`, null = back to automatic) and the hand-written plot
 * (`customPlot`, null/empty = back to the chosen source) on an EXISTING mapping.
 *
 * Contract (why not PUT/POST):
 * - the full save is a replace of the whole visual state and stamps a new
 *   `updatedAt`; `updatedAt` feeds the poster `mv` URL param and the poster
 *   cache identity, so saving thumbnails used to rotate poster URLs and could
 *   freeze/reset poster state (clean rotation index/timestamp) even when the
 *   user never edited the poster;
 * - this write copies the stored mapping verbatim, changes only the two
 *   thumbnail keys and PRESERVES `updatedAt` (`keepUpdatedAt`), so poster
 *   bytes, poster URL/`mv`, rotation state and cache entries are untouched;
 * - unknown keys are rejected (strict) so this endpoint can never be used as
 *   a poster back door;
 * - meta/catalog freshness (the `/meta` body carries the composed thumbnail
 *   URLs) is granted by the catalog-epoch bump, which is cross-instance, not by
 *   the mapping timestamp;
 * - a title with no mapping still needs the full save to create its record:
 *   404 lets the caller fall back deliberately (there is no saved poster to
 *   protect in that case).
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<RouteParams> }) {
  const { scoped, error } = resolveScope(req)
  const rl = await rateLimit(error ? rateLimitKey(req) : (scoped ? await scopedRateLimitKey(req, scoped) : rateLimitKey(req)), "mappings")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  if (error) return error
  if (scoped) {
    const denied = await checkUserWrite(req, scoped)
    if (denied) return denied
  } else {
    if (!(await checkAdminToken(req))) return adminAuthResponse()
    if (!isSameOrigin(req)) return originMismatchResponse()
  }
  const { id } = await params
  const [type, tmdbIdStr] = id.split(":")
  const tmdbId = Number(tmdbIdStr)
  if (!tmdbId || !type || (type !== "movie" && type !== "tv")) {
    return Response.json({ error: "Invalid id format" }, { status: 400 })
  }
  let body: unknown
  try {
    body = await readJsonBody(req, DEFAULT_MAX_BODY_BYTES)
  } catch (e) {
    if (e instanceof BodyTooLargeError) return Response.json({ error: "Request body too large" }, { status: 413 })
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Invalid body" }, { status: 400 })
  }
  const raw = body as Record<string, unknown>
  const allowed = new Set(["episodeThumbnailStills", "thumbnailRotation", "episodeGroupId", "customPlot"])
  if (Object.keys(raw).some((key) => !allowed.has(key))) {
    return Response.json({ error: "Only thumbnail, season-order and plot settings can be written here" }, { status: 400 })
  }
  const hasStills = Object.prototype.hasOwnProperty.call(raw, "episodeThumbnailStills")
  const hasRotation = Object.prototype.hasOwnProperty.call(raw, "thumbnailRotation")
  const hasGroup = Object.prototype.hasOwnProperty.call(raw, "episodeGroupId")
  const hasPlot = Object.prototype.hasOwnProperty.call(raw, "customPlot")
  if (!hasStills && !hasRotation && !hasGroup && !hasPlot) {
    return Response.json({ error: "No thumbnail settings in body" }, { status: 400 })
  }
  let plot: string | null | undefined
  if (hasPlot) {
    const value = raw.customPlot
    if (value !== null && (typeof value !== "string" || value.length > CUSTOM_PLOT_MAX * 5)) {
      return Response.json({ error: "Invalid customPlot" }, { status: 400 })
    }
    plot = sanitizeCustomPlot(value) ?? null
  }
  let groupId: string | null | undefined
  if (hasGroup) {
    const value = raw.episodeGroupId
    if (value !== null && (typeof value !== "string" || value.length === 0 || value.length > 80)) {
      return Response.json({ error: "Invalid episodeGroupId" }, { status: 400 })
    }
    groupId = value
  }
  let stills: Record<string, string> | null | undefined
  if (hasStills) {
    const value = raw.episodeThumbnailStills
    if (value === null) {
      stills = null
    } else if (typeof value !== "object" || Array.isArray(value)) {
      return Response.json({ error: "Invalid episodeThumbnailStills" }, { status: 400 })
    } else {
      const entries = Object.entries(value as Record<string, unknown>)
      if (entries.length > MAX_EPISODE_STILL_OVERRIDES) {
        return Response.json({ error: "Invalid episodeThumbnailStills" }, { status: 400 })
      }
      if (entries.length === 0) {
        // Explicit clear ("Restore saved"/"Reset all" with nothing left):
        // drop the field so `/meta` falls back to the raw episode stills.
        stills = null
      } else {
        const sanitized = sanitizeEpisodeThumbnailStills(value)
        if (!sanitized || Object.keys(sanitized).length !== entries.length) {
          return Response.json({ error: "Invalid episodeThumbnailStills" }, { status: 400 })
        }
        stills = sanitized
      }
    }
  }
  let rotation: boolean | null | undefined
  if (hasRotation) {
    const value = raw.thumbnailRotation
    if (value !== null && typeof value !== "boolean") {
      return Response.json({ error: "Invalid thumbnailRotation" }, { status: 400 })
    }
    rotation = value
  }
  const found = await withRotationLock(rotationLockKey(type, tmdbId, scoped), async () => {
    const existing = await getById(type as "movie" | "tv", tmdbId, scoped, { fresh: true })
    if (!existing) return false
    const next: Mapping = { ...existing }
    if (hasStills) {
      if (stills === null) delete next.episodeThumbnailStills
      else next.episodeThumbnailStills = stills
    }
    if (hasRotation) {
      if (rotation === null) delete next.thumbnailRotation
      else next.thumbnailRotation = rotation
    }
    if (hasGroup) {
      if (groupId === null) delete next.episodeGroupId
      else next.episodeGroupId = groupId
    }
    if (hasPlot) {
      if (plot === null) delete next.customPlot
      else next.customPlot = plot
    }
    const stillEntries = next.episodeThumbnailStills ? Object.keys(next.episodeThumbnailStills).length : 0
    const hasThumbnailData = stillEntries > 0 || typeof next.thumbnailRotation === "boolean"
    if (!hasThumbnailData && !next.episodeGroupId && !next.customPlot && !isPosterMapping(next)) {
      // The mapping only ever held thumbnail customization (no poster, no order):
      // removing it is the clean equivalent of clearing the last thumbnail keys.
      // Full saves always carry poster data, so this never deletes a saved poster.
      await remove(type as "movie" | "tv", tmdbId, scoped)
    } else {
      await upsert(next, scoped, { keepUpdatedAt: true })
    }
    return true
  }, SAVE_LOCK_WAIT_MS)
  if (!found) return Response.json({ error: "not found" }, { status: 404 })
  // Meta/catalog freshness only: the composed thumbnail URLs live in `/meta`
  // bodies and catalog payloads consume the same epoch. Poster data/caches are
  // deliberately NOT invalidated — poster identity did not change.
  await bumpCatalogEpoch(scoped)
  if (!scoped) cacheInvalidate("stremio")
  return Response.json({ ok: true })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<RouteParams> }) {
  const { scoped, error } = resolveScope(req)
  const rl = await rateLimit(error ? rateLimitKey(req) : (scoped ? await scopedRateLimitKey(req, scoped) : rateLimitKey(req)), "mappings")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  if (error) return error
  if (scoped) {
    const denied = await checkUserWrite(req, scoped)
    if (denied) return denied
  } else {
    if (!(await checkAdminToken(req))) return adminAuthResponse()
    if (!isSameOrigin(req)) return originMismatchResponse()
  }
  const { id } = await params
  const [type, tmdbIdStr] = id.split(":")
  const tmdbId = Number(tmdbIdStr)
  // Stessa validazione del PUT: evita remove() con type/chiavi malformati
  if (!tmdbId || !type || (type !== "movie" && type !== "tv")) {
    return Response.json({ error: "Invalid id format" }, { status: 400 })
  }
  // Sotto lock: una rotazione già in corso non può ricreare il record rimosso.
  await withRotationLock(
    rotationLockKey(type, tmdbId, scoped),
    () => remove(type as "movie" | "tv", tmdbId, scoped),
    SAVE_LOCK_WAIT_MS,
  )
  // Cascata alias: senza, un alias orfano continuerebbe a dirottare il tt sul
  // tmdbId eliminato (fail-open verso il vecchio 404, mai crash — ma meglio pulire).
  await removeAliasesFor(type as "movie" | "tv", tmdbId, scoped)
  if (scoped) {
    cacheInvalidatePosterDataForUser(type as "movie" | "tv", tmdbId, scoped)
    await bumpCatalogEpoch(scoped)
    return Response.json({ ok: true })
  }
  cacheInvalidatePosterDataFor(type as "movie" | "tv", tmdbId)
  cacheInvalidate("stremio")
  await bumpCatalogEpoch()
  return Response.json({ ok: true })
}
