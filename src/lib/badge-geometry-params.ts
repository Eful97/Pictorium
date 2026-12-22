/**
 * Registry of the badge geometry render parameters: scale (%) and offsets (px)
 * of every badge family. One entry here feeds the query names, the saved and
 * token schemas, the server chain, the per-shape overlay and the cache hardening.
 *
 * Still written by hand: URL emission, whose parameter order is a contract, and
 * the editor state/controls. `badge-geometry-params.test.ts` fails when one of
 * those files never names a parameter; it does not check every single use.
 *
 * Browser-safe and without runtime imports: `poster-config` ships to the client.
 */
export const BADGE_GEOMETRY_QUERY = {
  // Ranking badge; offsets apply to the centred styles only.
  topBadgeScale: "tscale", topBadgeOffsetX: "tox", topBadgeOffsetY: "toy",
  // Extra badge, same offset rule. Null/absent = it follows the ranking tuning,
  // until the first ranking edit writes its own values.
  extraBadgeScale: "exscale", extraBadgeOffsetX: "exox", extraBadgeOffsetY: "exoy",
  // Genre/rating badge; offsets apply to every style but bar.
  genreBadgeScale: "gscale", genreBadgeOffsetX: "gox", genreBadgeOffsetY: "goy",
  qualityBadgeScale: "qscale", qualityBadgeOffsetX: "qox", qualityBadgeOffsetY: "qoy",
  // Separate ratings move as one group, never the single providers. Portrait bar: Y only.
  separateBadgeScale: "sepscale", separateBadgeOffsetX: "sepox", separateBadgeOffsetY: "sepoy",
  networkLogoScale: "netscale", networkLogoOffsetX: "nox", networkLogoOffsetY: "noy",
} as const

export type BadgeGeometryKey = keyof typeof BADGE_GEOMETRY_QUERY
export type BadgeGeometryFamily = BadgeGeometryKey extends infer K ? K extends `${infer F}Scale` ? F : never : never
type ScaleKey<F extends string> = `${F}Scale`
type OffsetKey<F extends string> = `${F}OffsetX` | `${F}OffsetY`
type FamilyKey<F extends BadgeGeometryFamily> = Extract<ScaleKey<F> | OffsetKey<F>, BadgeGeometryKey>

/** Optional geometry fields; `Extra` is the value type of the nullable extra family. */
export type BadgeGeometryFields<T, Extra = T> = {
  [K in BadgeGeometryKey]?: K extends `extra${string}` ? Extra : T
}

export const BADGE_GEOMETRY_KEYS = Object.keys(BADGE_GEOMETRY_QUERY) as BadgeGeometryKey[]

function isScaleKey(key: BadgeGeometryKey): boolean {
  return key.endsWith("Scale")
}

export const BADGE_GEOMETRY_SCALE_QUERY: readonly string[] =
  BADGE_GEOMETRY_KEYS.filter(isScaleKey).map((key) => BADGE_GEOMETRY_QUERY[key])
export const BADGE_GEOMETRY_OFFSET_QUERY: readonly string[] =
  BADGE_GEOMETRY_KEYS.filter((key) => !isScaleKey(key)).map((key) => BADGE_GEOMETRY_QUERY[key])

/** Scale, offset X, offset Y of one family, with literal types. */
export function badgeGeometryKeys<F extends BadgeGeometryFamily>(family: F) {
  return [`${family}Scale`, `${family}OffsetX`, `${family}OffsetY`] as const
}

/** Settings state name -> stored name (`defaultTopBadgeScale` -> `topBadgeScale`). */
export function defaultBadgeGeometryKeys<F extends BadgeGeometryFamily>(families: readonly F[]) {
  const map: Record<string, BadgeGeometryKey> = {}
  for (const family of families) {
    for (const key of badgeGeometryKeys<BadgeGeometryFamily>(family)) map[`default${key[0].toUpperCase()}${key.slice(1)}`] = key
  }
  return map as { [K in FamilyKey<F> as `default${Capitalize<K>}`]: K }
}

/** Render bounds: scale 10..200 %, offsets ±2000 px (further is off canvas anyway). */
export function clampBadgeGeometry(key: BadgeGeometryKey, value: number): number {
  const [min, max] = isScaleKey(key) ? [10, 200] : [-2000, 2000]
  return Math.min(Math.max(Math.round(value), min), max)
}

/**
 * Schema fields for the given families, in the given order. Spread it where the
 * fields belong: zod emits keys in shape order, and that order reaches signed
 * tokens and config hashes.
 */
export function badgeGeometryShape<F extends BadgeGeometryFamily, S, O>(
  families: readonly F[],
  fields: { readonly scale: S; readonly offset: O },
) {
  const shape: Record<string, S | O> = {}
  for (const family of families) {
    const [scale, x, y] = badgeGeometryKeys(family)
    shape[scale] = fields.scale
    shape[x] = fields.offset
    shape[y] = fields.offset
  }
  return shape as Record<ScaleKey<F>, S> & Record<OffsetKey<F>, O>
}

type Values = { readonly [K in BadgeGeometryKey]?: number | null }

/** Landscape profile over the flat values: a null or absent key inherits. */
export function overlayBadgeGeometry<F extends BadgeGeometryFamily>(families: readonly F[], over: Values, base: Values) {
  const out: Record<string, number | null | undefined> = {}
  for (const family of families) {
    for (const key of badgeGeometryKeys<BadgeGeometryFamily>(family)) out[key] = over[key] ?? base[key]
  }
  return out as Record<FamilyKey<F>, number | null | undefined>
}

/** Bounded copy of untrusted token values; null and absent become undefined. */
export function boundBadgeGeometry<F extends BadgeGeometryFamily>(families: readonly F[], data: Values) {
  const out: Record<string, number | undefined> = {}
  for (const family of families) {
    for (const key of badgeGeometryKeys<BadgeGeometryFamily>(family)) {
      const value = data[key]
      out[key] = value != null ? clampBadgeGeometry(key, value) : undefined
    }
  }
  return out as Record<FamilyKey<F>, number | undefined>
}

/**
 * Server chain: query > `levels` in order (mapping, config token, defaults) > `fallback`.
 * - A query value that is present but unusable gives `invalid`, never the next level.
 * - Saved scales are bounded and non-finite ones skipped; saved offsets pass
 *   through untouched (historic behaviour, part of existing renders).
 */
export function resolveBadgeGeometry<T extends number | null>(
  key: BadgeGeometryKey,
  query: URLSearchParams,
  levels: readonly (Values | null | undefined)[],
  fallback: T,
  invalid: T = fallback,
): number | T {
  const scale = isScaleKey(key)
  const raw = query.get(BADGE_GEOMETRY_QUERY[key])
  if (raw !== null) {
    const value = raw ? Number(raw) : NaN
    return Number.isFinite(value) && !(scale && value === 0) ? clampBadgeGeometry(key, value) : invalid
  }
  for (const level of levels) {
    const value = level?.[key]
    if (value == null) continue
    if (!scale) return value
    if (Number.isFinite(value)) return clampBadgeGeometry(key, value)
  }
  return fallback
}
