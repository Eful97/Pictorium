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
  // Map, poi `fromEntries`: nessuna scrittura su proprietà con nome esterno.
  const out = new Map<string, PosterLayout>()
  if (typeof input !== "object" || input === null || Array.isArray(input)) return {}
  for (const [rawKey, value] of Object.entries(input)) {
    if (out.size >= MAX_CATALOG_LAYOUTS) break
    if (FORBIDDEN_KEYS.has(rawKey)) continue
    const key = normalizeCatalogId(rawKey)
    if (!key || key.length > 80 || FORBIDDEN_KEYS.has(key)) continue
    if (!isPosterLayout(value) || out.has(key)) continue
    out.set(key, value)
  }
  return Object.fromEntries(out)
}

export function getCatalogLayout(catalogId: string, layouts: unknown): PosterLayout | undefined {
  const clean = sanitizeCatalogLayouts(layouts)
  const key = normalizeCatalogId(catalogId)
  return Object.prototype.hasOwnProperty.call(clean, key) ? clean[key] : undefined
}
