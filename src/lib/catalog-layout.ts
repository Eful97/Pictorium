import { normalizeCatalogId } from "./catalog-definitions"
import { isPosterLayout, type PosterLayout } from "./types"

/**
 * Per-catalog poster layout, keyed by the manifest/route catalog id (same keys
 * as `catalogShapes`). Absent key = automatic (global/per-title chain).
 *
 * Applies only to titles WITHOUT a saved poster mapping: a saved title keeps
 * its own layout. `/meta` has no catalog context and ignores it.
 */
export type CatalogLayouts = Record<string, PosterLayout>

export const CATALOG_LAYOUTS_STORAGE_KEY = "pictorium_catalog_layouts"

export const MAX_CATALOG_LAYOUTS = 200

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"])

/** Drops unknown layouts, pollution keys, over-long keys and over-cap entries. */
export function sanitizeCatalogLayouts(input: unknown): CatalogLayouts {
  const out: CatalogLayouts = {}
  if (typeof input !== "object" || input === null || Array.isArray(input)) return out
  let count = 0
  for (const [rawKey, value] of Object.entries(input)) {
    if (count >= MAX_CATALOG_LAYOUTS) break
    if (FORBIDDEN_KEYS.has(rawKey)) continue
    const key = normalizeCatalogId(rawKey)
    if (!key || key.length > 80 || FORBIDDEN_KEYS.has(key)) continue
    if (!isPosterLayout(value) || Object.prototype.hasOwnProperty.call(out, key)) continue
    out[key] = value
    count += 1
  }
  return out
}

export function getCatalogLayout(catalogId: string, layouts: unknown): PosterLayout | undefined {
  const clean = sanitizeCatalogLayouts(layouts)
  const key = normalizeCatalogId(catalogId)
  return Object.prototype.hasOwnProperty.call(clean, key) ? clean[key] : undefined
}
