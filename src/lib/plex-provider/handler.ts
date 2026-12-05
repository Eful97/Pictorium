/**
 * Plex Custom Metadata Provider (PMS 1.43.0+), served by Pictorium.
 *
 * URL layout (`{base}` = this instance):
 *
 *   {base}/api/plex/movie                  provider for Movie libraries
 *   {base}/api/plex/tv                     provider for TV libraries
 *   {base}/api/plex/t/{token}/movie|tv     same, for a multi-user space
 *
 * Plex appends the feature paths to that URL:
 *
 *   GET  …/library/metadata/{ratingKey}
 *   GET  …/library/metadata/{ratingKey}/images|children|grandchildren
 *   POST …/library/metadata/matches
 *
 * Security model (public multi-user instance):
 * - Plex calls the provider unauthenticated. Pictorium never asks for, reads
 *   or stores a Plex token, and never calls the user's Plex server.
 * - The only upstream is TMDB through the shared client (fixed host), so
 *   there is no user-controlled URL and no SSRF surface.
 * - TMDB keys come from the space (or the instance on single-user
 *   deployments), never from the request URL or headers, so a provider URL
 *   pasted in Plex never needs to carry a key.
 * - On a multi-user instance the space is named by its media server token
 *   (`mst_…`, see media-server-token.ts), never by its UUID: the provider URL
 *   and every image URL it returns carry the token, which the owner can
 *   revoke. A revoked token answers 404 everywhere.
 * - Every request goes through the `plex` rate-limit bucket, keyed per
 *   client IP and per resolved space.
 * - Shared hosting (`MULTI_USER=1` or `HOSTED_BY=elfhosted`) keeps the
 *   provider OFF unless the operator sets `PICTORIUM_PLEX_PROVIDER=1`.
 */
import type { NextRequest } from "next/server"
import { combineAbortSignals } from "@/lib/abort-signal"
import { envWithFallback } from "@/lib/env-compat"
import { createLogger } from "@/lib/logger"
import { getOriginFromRequest } from "@/lib/poster-public-url"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { BodyTooLargeError, InvalidJsonBodyError, readJsonBody } from "@/lib/read-body"
import { contentLanguageForUiLang, pickSavedUiLang } from "@/lib/regions"
import { getServerDefaultsChecked, getServerDefaultsForUser } from "@/lib/server-defaults"
import { resolveUserApiKeys } from "@/lib/tmdb"
import { touchUserActivity } from "@/lib/user-activity"
import { isMediaServerTokenFormat, resolveMediaServerToken } from "@/lib/media-server-token"
import { isMultiUserEnabled, userExists, userRateLimitKey } from "@/lib/user-auth"
import {
  PLEX_PROVIDER_IDENTIFIER,
  PLEX_PROVIDER_TITLE,
  PLEX_TYPE_NUMBER,
  parseProviderKind,
  parseRatingKey,
  ratingKeyMatchesKind,
  typesForKind,
  type PlexProviderKind,
} from "./ids"
import { PlexMatchInputError, plexMatchBodySchema, runMatch } from "./match"
import {
  buildEpisodeMetadata,
  buildMovieMetadata,
  buildSeasonChildren,
  buildSeasonMetadata,
  buildShowChildren,
  buildShowGrandchildren,
  buildShowMetadata,
  imagesOf,
  type PlexMetadata,
  type PlexRequestContext,
} from "./metadata"

const log = createLogger("plex-provider")

/** Version of the provider API contract served by Pictorium. */
export const PLEX_PROVIDER_VERSION = "1.0.0"

/** Request-wide budget: Plex waits for the provider during a library scan. */
const REQUEST_BUDGET_MS = 20_000

/** Match bodies are a handful of short fields. */
const MAX_MATCH_BODY_BYTES = 16_384

const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 500

/**
 * Provider switch. `PICTORIUM_PLEX_PROVIDER=1|0` wins; without it the
 * provider is ON for personal instances and OFF on shared hosting, where the
 * operator opens it once the scan load limits are agreed.
 */
export function isPlexProviderEnabled(): boolean {
  const raw = envWithFallback("PLEX_PROVIDER")?.trim()
  if (raw === "1") return true
  if (raw === "0") return false
  const hostedBy = (envWithFallback("HOSTED_BY") || "").trim().toLowerCase()
  return !(isMultiUserEnabled() || hostedBy === "elfhosted")
}

function json(body: unknown, status = 200, cache = true): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      // Plex caches the metadata itself; a short private cache only absorbs
      // the repeated calls of one scan. Errors are never cached.
      "Cache-Control": status === 200 && cache ? "private, max-age=300" : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

function error(status: number, message: string): Response {
  return json({ error: message }, status, false)
}

function container(kind: PlexProviderKind, items: PlexMetadata[], offset = 0, totalSize = items.length) {
  return {
    MediaContainer: {
      offset,
      totalSize,
      identifier: PLEX_PROVIDER_IDENTIFIER[kind],
      size: items.length,
      Metadata: items,
    },
  }
}

export function providerDefinition(kind: PlexProviderKind) {
  const scheme = PLEX_PROVIDER_IDENTIFIER[kind]
  return {
    MediaProvider: {
      identifier: scheme,
      title: PLEX_PROVIDER_TITLE[kind],
      version: PLEX_PROVIDER_VERSION,
      Types: typesForKind(kind).map((t) => ({ type: PLEX_TYPE_NUMBER[t], Scheme: [{ scheme }] })),
      Feature: [
        { type: "metadata", key: "/library/metadata" },
        { type: "match", key: "/library/metadata/matches" },
      ],
    },
  }
}

/** Plex sends these as headers or query parameters. */
function plexParam(req: NextRequest, name: string): string | null {
  return req.headers.get(name) ?? req.nextUrl.searchParams.get(name)
}

function flagParam(req: NextRequest, name: string): boolean {
  const v = req.nextUrl.searchParams.get(name)
  return v === "1" || v === "true"
}

/** 1-based start, as in the provider spec and Plex's reference provider. */
export function pageParams(req: NextRequest): { start: number; size: number } {
  const rawStart = Number.parseInt(plexParam(req, "X-Plex-Container-Start") ?? "", 10)
  const rawSize = Number.parseInt(plexParam(req, "X-Plex-Container-Size") ?? "", 10)
  const start = Number.isFinite(rawStart) && rawStart >= 1 ? rawStart : 1
  const size = Number.isFinite(rawSize) && rawSize >= 1 ? Math.min(rawSize, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE
  return { start, size }
}

function paged(kind: PlexProviderKind, items: PlexMetadata[], req: NextRequest) {
  const { start, size } = pageParams(req)
  const offset = start - 1
  return container(kind, items.slice(offset, offset + size), offset, items.length)
}

/** `it-IT`, `en-US`, `de`: anything else is ignored. */
function plexLanguage(req: NextRequest): string | null {
  const raw = plexParam(req, "X-Plex-Language")?.trim()
  return raw && /^[a-z]{2}(-[A-Za-z]{2})?$/.test(raw) ? raw : null
}

/** Maps upstream failures to provider status codes without leaking details. */
function upstreamFailure(err: unknown): Response {
  const message = err instanceof Error ? err.message : String(err)
  if (/\b404\b/.test(message)) return error(404, "Not found")
  if (/\b401\b|API key is missing/.test(message)) return error(503, "TMDB key unavailable for this space")
  if (err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError")) {
    return error(503, "Upstream timeout")
  }
  log.warn("Plex provider upstream failure", { error: message.slice(0, 200) })
  return error(502, "Upstream unavailable")
}

interface ParsedPath {
  token: string | null
  kind: PlexProviderKind
  rest: string[]
}

/** `[t, <token>,] <kind>, ...rest`; null for anything outside the layout. */
export function parsePlexPath(segments: string[]): ParsedPath | { invalidToken: true } | null {
  let token: string | null = null
  let i = 0
  if (segments[0] === "t") {
    if (!isMediaServerTokenFormat(segments[1])) return { invalidToken: true }
    token = segments[1]
    i = 2
  }
  const kind = parseProviderKind(segments[i])
  if (!kind) return null
  return { token, kind, rest: segments.slice(i + 1) }
}

async function handleMetadata(
  ctx: PlexRequestContext,
  req: NextRequest,
  ratingKey: string,
  sub: string | null,
): Promise<Response> {
  const key = parseRatingKey(ratingKey)
  if (!key || !ratingKeyMatchesKind(key, ctx.kind)) return error(404, "Not found")
  const includeChildren = flagParam(req, "includeChildren")

  if (sub === "children" || sub === "grandchildren") {
    let items: PlexMetadata[] | null = null
    if (sub === "children" && key.type === "show") items = await buildShowChildren(ctx, key.tmdbId)
    else if (sub === "children" && key.type === "season") items = await buildSeasonChildren(ctx, key.tmdbId, key.season)
    else if (sub === "grandchildren" && key.type === "show") items = await buildShowGrandchildren(ctx, key.tmdbId)
    else return error(404, "Not found")
    if (!items) return error(404, "Not found")
    return json(paged(ctx.kind, items, req))
  }

  let meta: PlexMetadata | null
  switch (key.type) {
    case "movie":
      meta = await buildMovieMetadata(ctx, key.tmdbId)
      break
    case "show":
      meta = await buildShowMetadata(ctx, key.tmdbId, includeChildren)
      break
    case "season":
      meta = await buildSeasonMetadata(ctx, key.tmdbId, key.season, includeChildren)
      break
    case "episode":
      meta = await buildEpisodeMetadata(ctx, key.tmdbId, key.season, key.episode)
      break
  }
  if (!meta) return error(404, "Not found")
  if (sub === "images") {
    const images = imagesOf(meta)
    return json({
      MediaContainer: {
        offset: 0,
        totalSize: images.length,
        identifier: PLEX_PROVIDER_IDENTIFIER[ctx.kind],
        size: images.length,
        Image: images,
      },
    })
  }
  return json(container(ctx.kind, [meta]))
}

async function handleMatch(ctx: PlexRequestContext, req: NextRequest): Promise<Response> {
  let raw: unknown
  try {
    raw = await readJsonBody(req, MAX_MATCH_BODY_BYTES)
  } catch (e) {
    if (e instanceof BodyTooLargeError) return error(413, "Request body too large")
    if (e instanceof InvalidJsonBodyError) return error(400, "Invalid JSON body")
    throw e
  }
  const parsed = plexMatchBodySchema.safeParse(raw)
  if (!parsed.success) return error(400, "Invalid match request")
  // Query-string flags (Plex may send them either way).
  const body = { ...parsed.data }
  if (body.manual === undefined && flagParam(req, "manual")) body.manual = true
  if (body.includeChildren === undefined && flagParam(req, "includeChildren")) body.includeChildren = true
  try {
    const items = await runMatch(ctx, body)
    // Manual searches answer with candidates; never cache them.
    return json(container(ctx.kind, items), 200, body.manual !== true)
  } catch (e) {
    if (e instanceof PlexMatchInputError) return error(400, e.message)
    throw e
  }
}

/**
 * Entry point of `src/app/api/plex/[...path]/route.ts`.
 */
export async function handlePlexProvider(
  req: NextRequest,
  segments: string[],
  method: "GET" | "POST",
): Promise<Response> {
  if (!isPlexProviderEnabled()) return error(404, "Plex provider disabled on this instance")

  const path = parsePlexPath(segments)
  if (!path) return error(404, "Not found")
  if ("invalidToken" in path) return error(404, "Unknown or revoked media server token")

  // Multi-user: the provider always works inside a space (its keys, its
  // styles), named by its media server token. The global namespace is for
  // single-user instances only, where tokens do not exist.
  const multiUser = isMultiUserEnabled()
  if (multiUser && !path.token) return error(400, "A media server token is required: use /api/plex/t/<token>/" + path.kind)
  if (!multiUser && path.token) return error(404, "Not found")

  let scopedUser: string | null = null
  if (path.token) {
    try {
      scopedUser = await resolveMediaServerToken(path.token)
    } catch {
      return error(503, "User store temporarily unavailable")
    }
  }

  // Per-space bucket only for a resolved token (random tokens must not mint
  // fresh buckets); everything else shares the client's anonymous bucket.
  const rl = await rateLimit(scopedUser ? userRateLimitKey(req, scopedUser) : rateLimitKey(req), "plex")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)

  if (path.token && !scopedUser) return error(404, "Unknown or revoked media server token")
  if (scopedUser && !(await userExists(scopedUser))) return error(404, "Unknown or revoked media server token")

  const { rest } = path
  const isRoot = rest.length === 0
  const isMatch = rest.length === 3 && rest[0] === "library" && rest[1] === "metadata" && rest[2] === "matches"
  const isMeta = (rest.length === 3 || rest.length === 4) && rest[0] === "library" && rest[1] === "metadata" && !isMatch
  const sub = rest.length === 4 ? rest[3] : null
  if (!isRoot && !isMatch && !isMeta) return error(404, "Not found")
  if (sub !== null && sub !== "images" && sub !== "children" && sub !== "grandchildren") return error(404, "Not found")
  if (isMatch && method !== "POST") return error(405, "Use POST")
  if (!isMatch && method !== "GET") return error(405, "Use GET")

  if (isRoot) return json(providerDefinition(path.kind))

  if (scopedUser) touchUserActivity(scopedUser)

  // Keys from the space or the instance only: a fresh header bag keeps any
  // `api_key` / `x-api-key` sent with the request out of the resolution.
  const keys = await resolveUserApiKeys({ headers: new Headers() }, scopedUser)
  const apiKey = keys.tmdb.key
  if (!apiKey) return error(503, "TMDB key unavailable for this space")

  const defaults = scopedUser ? await getServerDefaultsForUser(scopedUser) : await getServerDefaultsChecked()
  const libraryLang = plexLanguage(req)
  const posterLang = pickSavedUiLang(defaults.lang, libraryLang?.slice(0, 2)) ?? "it"
  const ctx: PlexRequestContext = {
    kind: path.kind,
    origin: getOriginFromRequest(req),
    user: scopedUser,
    mediaToken: scopedUser ? path.token : null,
    apiKey,
    tmdbLang: libraryLang ?? contentLanguageForUiLang(posterLang, defaults.region ?? ""),
    posterLang,
    defaults,
    signal: combineAbortSignals((req as { signal?: AbortSignal }).signal ?? null, REQUEST_BUDGET_MS),
  }

  try {
    if (isMatch) return await handleMatch(ctx, req)
    return await handleMetadata(ctx, req, rest[2], sub)
  } catch (e) {
    return upstreamFailure(e)
  }
}
