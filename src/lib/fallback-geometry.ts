/**
 * Fallback-layout geometry (`fbg`).
 *
 * The poster has two whole-poster layouts: `ranked` (rank badge on top) and
 * `fallback` (extra top badge / no rank). The top slot already owns a profile
 * per layout (`tbs/tox/toy` vs `exs/exox/exoy`). Every OTHER family
 * (genre, quality, separate, network, logo) keeps its flat geometry for the
 * ranked layout and may own a COMPLETE (scale + X + Y) profile for the
 * fallback layout in this single serialized map.
 *
 * Contract:
 * - entry absent  => the fallback layout inherits the whole ranked triple;
 * - entry present => complete triple, scale `null` = automatic (logo/network);
 * - no `fbg`      => every render/URL is byte-identical to before.
 *
 * Wire form: `g:s,x,y;q:...` (s = integer or `a` for automatic).
 */
import { getQualityBadgeOffsetDefault, getSeparateBadgeDefaultScale } from "./badge-styles"

export type FallbackGeometryFamily = "genre" | "quality" | "separate" | "network" | "logo"

export interface FallbackGeometryEntry {
  /** null = automatic scale. */
  readonly scale: number | null
  readonly offsetX: number
  readonly offsetY: number
}

export type FallbackGeometry = Partial<Record<FallbackGeometryFamily, FallbackGeometryEntry>>

export type GeometryLayout = "ranked" | "fallback"

const KEYS: Readonly<Record<string, FallbackGeometryFamily>> = {
  g: "genre",
  q: "quality",
  s: "separate",
  n: "network",
  l: "logo",
}
const CODES: Readonly<Record<FallbackGeometryFamily, string>> = {
  genre: "g",
  quality: "q",
  separate: "s",
  network: "n",
  logo: "l",
}
const ORDER: readonly FallbackGeometryFamily[] = ["genre", "quality", "separate", "network", "logo"]

const MAX_LEN = 200
const OFFSET_MAX = 2000
const SCALE_MIN = 10
const SCALE_MAX = 400

const int = (raw: string): number | null => {
  if (!/^-?\d{1,5}$/.test(raw)) return null
  return Number(raw)
}

/** Tolerant parse: any malformed entry is dropped (= inherit ranked). */
export function parseFallbackGeometry(raw: string | null | undefined): FallbackGeometry {
  if (!raw || raw.length > MAX_LEN) return {}
  const out: Partial<Record<FallbackGeometryFamily, FallbackGeometryEntry>> = {}
  for (const part of raw.split(";")) {
    const m = /^([a-z]):([^,]+),([^,]+),([^,]+)$/.exec(part)
    if (!m) continue
    const family = KEYS[m[1]]
    if (!family) continue
    const scale = m[2] === "a" ? null : int(m[2])
    const x = int(m[3])
    const y = int(m[4])
    if (x === null || y === null) continue
    if (m[2] !== "a" && (scale === null || scale < SCALE_MIN || scale > SCALE_MAX)) continue
    if (Math.abs(x) > OFFSET_MAX || Math.abs(y) > OFFSET_MAX) continue
    out[family] = { scale, offsetX: x, offsetY: y }
  }
  return out
}

/** Canonical form (fixed family order); empty map = null (param absent). */
export function serializeFallbackGeometry(geometry: FallbackGeometry | null | undefined): string | null {
  if (!geometry) return null
  const parts: string[] = []
  for (const family of ORDER) {
    const e = geometry[family]
    if (!e) continue
    const s = e.scale === null ? "a" : String(Math.round(e.scale))
    parts.push(`${CODES[family]}:${s},${Math.round(e.offsetX)},${Math.round(e.offsetY)}`)
  }
  return parts.length > 0 ? parts.join(";") : null
}

/**
 * Canonicalize an untrusted wire string (parse + serialize). With `quantize`
 * the numerics collapse onto the coarse render steps (scale 10, offsets 5), so
 * near-identical payloads share ONE cache key.
 */
export function canonicalFallbackGeometry(
  raw: string | null | undefined,
  options?: { readonly quantize?: boolean },
): string | null {
  const parsed = parseFallbackGeometry(raw)
  if (!options?.quantize) return serializeFallbackGeometry(parsed)
  const q: Partial<Record<FallbackGeometryFamily, FallbackGeometryEntry>> = {}
  for (const family of ORDER) {
    const e = parsed[family]
    if (!e) continue
    q[family] = {
      scale: e.scale === null ? null : Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round(e.scale / 10) * 10)),
      offsetX: Math.round(e.offsetX / 5) * 5,
      offsetY: Math.round(e.offsetY / 5) * 5,
    }
  }
  return serializeFallbackGeometry(q)
}

/** Replace one family's entry (null removes it = inherit ranked again). */
export function withFallbackGeometryEntry(
  geometry: FallbackGeometry,
  family: FallbackGeometryFamily,
  entry: FallbackGeometryEntry | null,
): FallbackGeometry {
  const next: Partial<Record<FallbackGeometryFamily, FallbackGeometryEntry>> = { ...geometry }
  if (entry) next[family] = entry
  else delete next[family]
  return next
}

/** Field names of the flat (ranked) geometry for each family. */
export interface FamilyGeometryFields {
  readonly scale: string
  readonly x: string
  readonly y: string
}
export const FAMILY_GEOMETRY_FIELDS: Readonly<Record<FallbackGeometryFamily, FamilyGeometryFields>> = {
  genre: { scale: "genreBadgeScale", x: "genreBadgeOffsetX", y: "genreBadgeOffsetY" },
  quality: { scale: "qualityBadgeScale", x: "qualityBadgeOffsetX", y: "qualityBadgeOffsetY" },
  separate: { scale: "separateBadgeScale", x: "separateBadgeOffsetX", y: "separateBadgeOffsetY" },
  network: { scale: "networkLogoScale", x: "networkLogoOffsetX", y: "networkLogoOffsetY" },
  logo: { scale: "logoScale", x: "logoOffsetX", y: "logoOffsetY" },
}

/** Query param that overrides each flat geometry field. */
export const GEOMETRY_QUERY_PARAMS: Readonly<Record<string, string>> = {
  logoScale: "scale", logoOffsetX: "ox", logoOffsetY: "oy",
  genreBadgeScale: "gscale", genreBadgeOffsetX: "gox", genreBadgeOffsetY: "goy",
  qualityBadgeScale: "qscale", qualityBadgeOffsetX: "qox", qualityBadgeOffsetY: "qoy",
  separateBadgeScale: "sepscale", separateBadgeOffsetX: "sepox", separateBadgeOffsetY: "sepoy",
  networkLogoScale: "netscale", networkLogoOffsetX: "nox", networkLogoOffsetY: "noy",
}

/**
 * Drop the families a title customised (a flat value differing from the global
 * one): per-title geometry is shared by both layouts and beats the global `fbg`.
 */
export function dropTitleOwnedGeometry(
  geometry: FallbackGeometry,
  title: object | null | undefined,
  global: object,
  shape: "poster" | "landscape" = "poster",
): FallbackGeometry {
  if (!title) return geometry
  // Same fall-through values the renderer uses when a global key is absent.
  const neutrals: Record<string, number | null> = {
    logoScale: null,
    qualityBadgeOffsetX: getQualityBadgeOffsetDefault(shape, "x"),
    qualityBadgeOffsetY: getQualityBadgeOffsetDefault(shape, "y"),
    separateBadgeScale: getSeparateBadgeDefaultScale(null),
  }
  const t = title as Record<string, unknown>
  const g = global as Record<string, unknown>
  let out = geometry
  for (const family of ORDER) {
    const f = FAMILY_GEOMETRY_FIELDS[family]
    const owned = [f.scale, f.x, f.y].some((key) => {
      const neutral = key in neutrals ? neutrals[key] : key === f.scale ? 100 : 0
      return t[key] != null && t[key] !== (g[key] ?? neutral)
    })
    if (owned) out = withFallbackGeometryEntry(out, family, null)
  }
  return out
}

/**
 * Remap the flat geometry to the layout actually painted. `ranked` (or no
 * `fbg`) returns the base untouched; `fallback` overrides, per family, the
 * COMPLETE triple when an entry exists.
 */
export function applyLayoutGeometry<T extends object>(
  base: T,
  geometry: FallbackGeometry | null | undefined,
  layout: GeometryLayout,
): T {
  if (layout !== "fallback" || !geometry) return base
  let out: Record<string, unknown> | null = null
  for (const family of ORDER) {
    const e = geometry[family]
    if (!e) continue
    const f = FAMILY_GEOMETRY_FIELDS[family]
    out ??= { ...(base as Record<string, unknown>) }
    // Auto (`a`) exists only for the title logo: elsewhere it keeps the ranked
    // scale, and explicit values stay inside the flat 10..200 range.
    if (e.scale !== null) out[f.scale] = Math.min(200, e.scale)
    else if (family === "logo") out[f.scale] = undefined
    out[f.x] = e.offsetX
    out[f.y] = e.offsetY
  }
  return (out ?? base) as T
}

/**
 * Layout the renderer will actually paint, decided ONCE before geometry is
 * consumed (same decision the geometry report publishes).
 */
export function resolvePosterGeometryLayout(input: {
  readonly topBadgeType: string | null | undefined
  readonly showComingSoon: boolean
  readonly isFresh: boolean
  readonly isCard: boolean
  readonly cardRankDisplayable?: boolean
  readonly freshRank?: boolean
}): GeometryLayout {
  if (input.topBadgeType !== "rank") return "fallback"
  if (input.isCard) return input.cardRankDisplayable ? "ranked" : "fallback"
  if (input.isFresh) return input.freshRank ? "ranked" : "fallback"
  return input.showComingSoon ? "fallback" : "ranked"
}
