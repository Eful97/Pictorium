import type { Mapping } from "./types"
import { isPosterMapping } from "./types"

/**
 * Sezioni del backup scelte dall'utente in Dati & Cache. Funzioni pure, senza
 * I/O: il client le usa in export (taglio del file) e in import (merge dei
 * record per campo, così importare le miniature non cancella il poster).
 */

export const BACKUP_SECTIONS = ["settings", "catalogs", "posters", "thumbnails", "orderings", "plots"] as const
export type BackupSection = (typeof BACKUP_SECTIONS)[number]
export type BackupSections = Record<BackupSection, boolean>

export const ALL_BACKUP_SECTIONS: BackupSections = {
  settings: true,
  catalogs: true,
  posters: true,
  thumbnails: true,
  orderings: true,
  plots: true,
}

/** Campi del record `Mapping` che appartengono a ciascun gruppo "per titolo". */
export const THUMBNAIL_FIELDS = ["episodeThumbnailStills", "thumbnailRotation"] as const
export const ORDERING_FIELDS = ["episodeGroupId"] as const
/** Trama scritta a mano per titolo (sezione "Trame"). */
export const PLOT_FIELDS = ["customPlot"] as const

type AnyRecord = Record<string, unknown>

/** Voci `local` che appartengono alla sezione "cataloghi" (il resto è "impostazioni"). */
const CATALOG_LOCAL_KEYS = ["catalogs", "collections"] as const

export function hasThumbnailData(m: Mapping): boolean {
  const stills = m.episodeThumbnailStills
  return (!!stills && Object.keys(stills).length > 0) || typeof m.thumbnailRotation === "boolean"
}

export function hasOrderingData(m: Mapping): boolean {
  return typeof m.episodeGroupId === "string" && m.episodeGroupId.length > 0
}

export function hasPlotData(m: Mapping): boolean {
  return typeof m.customPlot === "string" && m.customPlot.length > 0
}

function omit(record: Mapping, fields: readonly string[]): Mapping {
  const out: AnyRecord = { ...record }
  for (const f of fields) delete out[f]
  return out as unknown as Mapping
}

function pick(record: Mapping, fields: readonly string[]): AnyRecord {
  const out: AnyRecord = {}
  const src = record as unknown as AnyRecord
  for (const f of fields) if (src[f] !== undefined) out[f] = src[f]
  return out
}

/**
 * Record da scrivere nel file per le sezioni scelte.
 * - Poster scelti: record completo dei poster, senza i gruppi non scelti.
 * - Solo miniature/ordinamenti/trame: record minimo (identità + campi del gruppo),
 *   senza `posterPath`, così l'import non può sovrascrivere il poster locale.
 */
export function sliceMappings(all: readonly Mapping[], sections: BackupSections): Mapping[] {
  const out: Mapping[] = []
  for (const m of all) {
    if (sections.posters && isPosterMapping(m)) {
      let rec = m
      if (!sections.thumbnails) rec = omit(rec, THUMBNAIL_FIELDS)
      if (!sections.orderings) rec = omit(rec, ORDERING_FIELDS)
      if (!sections.plots) rec = omit(rec, PLOT_FIELDS)
      out.push(rec)
      continue
    }
    const extra: AnyRecord = {}
    if (sections.plots && hasPlotData(m)) Object.assign(extra, pick(m, PLOT_FIELDS))
    if (sections.thumbnails && hasThumbnailData(m)) Object.assign(extra, pick(m, THUMBNAIL_FIELDS))
    if (sections.orderings && hasOrderingData(m)) Object.assign(extra, pick(m, ORDERING_FIELDS))
    if (Object.keys(extra).length === 0) continue
    out.push({
      tmdbId: m.tmdbId,
      mediaType: m.mediaType,
      title: m.title,
      updatedAt: m.updatedAt,
      ...extra,
    } as unknown as Mapping)
  }
  return out
}

/** Sezione `local` ridotta alle voci delle sezioni scelte. */
export function sliceLocal(local: AnyRecord, sections: BackupSections): AnyRecord {
  const out: AnyRecord = {}
  for (const [k, v] of Object.entries(local)) {
    const isCatalog = (CATALOG_LOCAL_KEYS as readonly string[]).includes(k)
    // Le chiavi personali hanno il proprio opt-in: seguono sempre la richiesta.
    if (k === "personalKeys" || (isCatalog ? sections.catalogs : sections.settings)) out[k] = v
  }
  return out
}

/**
 * Corpo del file di backup per le sezioni scelte, a partire dalla risposta
 * dell'export server (che contiene sempre tutto). Restituisce `null` se il
 * file risultante non avrebbe alcun contenuto utile.
 */
export function buildBackupPayload(
  server: AnyRecord,
  local: AnyRecord,
  sections: BackupSections,
): AnyRecord | null {
  const out: AnyRecord = {
    schemaVersion: server.schemaVersion,
    exportedAt: server.exportedAt,
    appVersion: server.appVersion,
    scope: server.scope,
  }
  let content = false
  const all = Array.isArray(server.mappings) ? (server.mappings as Mapping[]) : []
  if (sections.posters || sections.thumbnails || sections.orderings || sections.plots) {
    const mappings = sliceMappings(all, sections)
    if (mappings.length > 0) {
      out.mappings = mappings
      content = true
    }
  }
  if (sections.posters && Array.isArray(server.aliases) && server.aliases.length > 0) {
    out.aliases = server.aliases
    content = true
  }
  if (sections.settings && server.defaults && Object.keys(server.defaults as AnyRecord).length > 0) {
    out.defaults = server.defaults
    out.presets = server.presets ?? []
    content = true
  }
  const slicedLocal = sliceLocal(local, sections)
  if (Object.keys(slicedLocal).length > 0) {
    out.local = slicedLocal
    content = true
  }
  return content ? out : null
}

/**
 * Import: ogni record del file si fonde sul record locale dello stesso titolo,
 * sovrascrivendo solo i campi presenti. Senza record locale, il record nasce
 * come "solo impostazioni" (`posterPath: ""`) se il file non porta il poster.
 */
export function mergeMappingsForImport(fileMappings: readonly unknown[], local: readonly Mapping[]): unknown[] {
  const byKey = new Map<string, Mapping>()
  for (const m of local) byKey.set(`${m.mediaType}:${m.tmdbId}`, m)
  return fileMappings.map((raw) => {
    if (!raw || typeof raw !== "object") return raw
    const rec = raw as AnyRecord
    const existing = byKey.get(`${rec.mediaType}:${rec.tmdbId}`)
    if (existing) return { ...(existing as unknown as AnyRecord), ...rec }
    return typeof rec.posterPath === "string" ? rec : { ...rec, posterPath: "" }
  })
}
