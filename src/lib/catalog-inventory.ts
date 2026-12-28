/**
 * Elenco dei cataloghi così come li vede l'utente: stesse voci e stesso ordine
 * del manifest Stremio (`build-manifest.ts`), più le voci spente. Funzioni pure.
 */
import { PICTORIUM_CATALOGS, isAnimeBuiltinCatalogId, partitionAnimeCatalogsLast, regionJwName } from "./catalog-definitions"
import { isDefaultTop20CatalogId } from "./default-lists-reset"
import { rankingSourceCatalogName, resolveCatalogDisplayName } from "./ranking-source"
import type { RegionDef } from "./regions"
import {
  genericStreamingCatalogName,
  sanitizeGenericStreamingSelections,
  streamingCatalogName,
  type GenericStreamingSection,
  type GenericStreamingSelectionInput,
  type StreamingService,
  type StreamingSourceMode,
} from "./streaming-catalogs"
import { derivedIdsForGenericSelection, isStreamingOptIn } from "./streaming-catalog-client"
import { pairCuratedLists } from "./streaming-pairing"
import type { CustomCatalogConfig } from "./types"
import { customDerivedIds } from "./useCustomCatalogs"

export interface CatalogEntryItem {
  id: string
  name: string
  /** Nome salvato (rinomina o nome di base), emoji comprese. */
  storedName: string
  originalName: string
  type: "movie" | "series" | "all"
  isCustom: boolean
  customBaseId?: string
  /** Opt-in streaming row (per derived list id): reorder/rename/home/shape reuse the existing machinery. */
  isStreaming?: boolean
  streamingService?: string
  streamingCountry?: string
  streamingSection?: GenericStreamingSection
  streamingSource?: StreamingSourceMode
  streamingVariant?: string | null
  enabled: boolean
  showInHome: boolean
}

export interface CatalogInventoryInput {
  customCatalogs: CustomCatalogConfig[]
  streamingSelections: readonly GenericStreamingSelectionInput[] | null | undefined
  rankingSourceMovie: string
  rankingSourceSeries: string
  disabledCatalogIds: readonly string[]
  homeDisabledCatalogIds: readonly string[]
  catalogOrder: readonly string[] | null | undefined
  catalogRenames: Record<string, string>
  catalogShowEmojis: boolean
  region: RegionDef
  /** Suffissi tradotti dei cataloghi personali misti. */
  movieLabel: string
  seriesLabel: string
}

export function buildCatalogInventory(input: CatalogInventoryInput): CatalogEntryItem[] {
  const {
    customCatalogs,
    streamingSelections,
    rankingSourceMovie,
    rankingSourceSeries,
    disabledCatalogIds,
    homeDisabledCatalogIds,
    catalogOrder,
    catalogRenames,
    catalogShowEmojis,
    region,
    movieLabel,
    seriesLabel,
  } = input
  const list: CatalogEntryItem[] = []
  const push = (item: Omit<CatalogEntryItem, "name">) =>
    list.push({ ...item, name: resolveCatalogDisplayName(item.storedName, catalogShowEmojis) })

  // Built-in: i nomi JW seguono la regione; i Top 20 seguono anche la fonte
  // ranking (rinomine utente > fonte ranking > nome regionale). In opt-in le
  // piattaforme storiche non sono servite, quindi non sono elencate (i toggle
  // salvati restano); Top 20 generali e anime restano sempre.
  const hideLegacyPlatforms = isStreamingOptIn(streamingSelections)
  for (const c of PICTORIUM_CATALOGS) {
    if (hideLegacyPlatforms && !isDefaultTop20CatalogId(c.id) && !c.id.startsWith("pictorium-anime")) continue
    const originalName =
      rankingSourceCatalogName(
        c.id,
        c.type,
        { customCatalogs, streamingSelections, rankingSourceMovie, rankingSourceSeries },
        region,
      ) ?? regionJwName(c.id, c.type, region) ?? c.name
    push({
      id: c.id,
      storedName: catalogRenames[c.id] || originalName,
      originalName,
      type: c.type,
      isCustom: false,
      enabled: !disabledCatalogIds.includes(c.id),
      showInHome: !homeDisabledCatalogIds.includes(c.id),
    })
  }

  // Selezioni streaming: una voce per lista derivata, anche se spenta.
  for (const sel of sanitizeGenericStreamingSelections(streamingSelections) ?? []) {
    const derivedIds = derivedIdsForGenericSelection(sel)
    for (const [index, section] of sel.sections.entries()) {
      const id = derivedIds[index]
      const originalName = sel.legacy
        ? streamingCatalogName(sel.service as StreamingService, sel.country, section as "movies" | "series")
        : genericStreamingCatalogName(sel.service, sel.chartSlug, section, sel.variant)
      push({
        id,
        storedName: catalogRenames[id] || originalName,
        originalName,
        type: section === "movies" ? "movie" : section === "series" ? "series" : "all",
        isCustom: false,
        isStreaming: true,
        streamingService: sel.service,
        streamingCountry: sel.chartSlug,
        streamingSection: section,
        streamingSource: sel.source,
        streamingVariant: sel.variant,
        enabled: sel.enabled !== false && !disabledCatalogIds.includes(id),
        showInHome: !homeDisabledCatalogIds.includes(id),
      })
    }
  }

  for (const cc of customCatalogs) {
    const baseHidden = homeDisabledCatalogIds.includes(cc.id)
    const pushCustom = (id: string, originalName: string, type: "movie" | "series") =>
      push({
        id,
        storedName: catalogRenames[id] || originalName,
        originalName,
        type,
        isCustom: true,
        customBaseId: cc.id,
        enabled: cc.enabled !== false,
        showInHome: !baseHidden && !homeDisabledCatalogIds.includes(id),
      })
    if (cc.type === "mixed") {
      pushCustom(`pictorium-custom-movie-${cc.id}`, `${cc.name} — ${movieLabel}`, "movie")
      pushCustom(`pictorium-custom-series-${cc.id}`, `${cc.name} — ${seriesLabel}`, "series")
    } else {
      pushCustom(`pictorium-custom-${cc.type}-${cc.id}`, cc.name, cc.type)
    }
  }

  if (catalogOrder && catalogOrder.length > 0) {
    const orderMap = new Map<string, number>()
    catalogOrder.forEach((id, idx) => orderMap.set(id, idx))
    list.sort((a, b) => (orderMap.get(a.id) ?? 9999) - (orderMap.get(b.id) ?? 9999))
  }

  // Anime in fondo salvo che l'utente li abbia spostati, stessa regola del manifest.
  return partitionAnimeCatalogsLast(list, catalogOrder)
}

/** Come accendere o spegnere una voce con le azioni di `useCustomCatalogs`. */
export type CatalogToggle =
  | { kind: "custom"; baseId: string }
  | { kind: "builtin"; id: string }
  | {
      kind: "streamingSelection" | "streamingSection"
      service: string
      country: string
      source?: StreamingSourceMode
      variant?: string | null
      section: GenericStreamingSection
    }

export function catalogToggle(
  item: CatalogEntryItem,
  streamingSelections: readonly GenericStreamingSelectionInput[] | null | undefined,
  disabledCatalogIds: readonly string[],
): CatalogToggle | null {
  if (item.isCustom && item.customBaseId) return { kind: "custom", baseId: item.customBaseId }
  if (!item.isStreaming || !item.streamingService || !item.streamingCountry || !item.streamingSection) {
    return { kind: "builtin", id: item.id }
  }
  // Stesso servizio in un altro paese/fonte/variante è un'identità diversa.
  const sel = sanitizeGenericStreamingSelections(streamingSelections)?.find(
    (s) =>
      s.service === item.streamingService &&
      s.chartSlug === item.streamingCountry &&
      s.source === (item.streamingSource ?? "auto") &&
      (s.variant ?? null) === (item.streamingVariant ?? null),
  )
  if (!sel) return null
  const target = {
    service: item.streamingService,
    country: item.streamingCountry,
    source: item.streamingSource,
    variant: item.streamingVariant,
    section: item.streamingSection,
  }
  // Voce spenta → riaccendi; spenta dalla lista condivisa → come un built-in;
  // altrimenti la voce si restringe (l'ultima sezione la nasconde).
  if (sel.enabled === false) return { kind: "streamingSelection", ...target }
  if (disabledCatalogIds.includes(item.id)) return { kind: "builtin", id: item.id }
  return { kind: "streamingSection", ...target }
}

/** Solo liste streaming e cataloghi personali si eliminano; gli altri si spengono. */
export function isCatalogDeletable(item: CatalogEntryItem): boolean {
  return !!item.isStreaming || (item.isCustom && !!item.customBaseId)
}

export interface CatalogDeletion {
  streaming: Array<{
    service: string
    country: string
    source?: StreamingSourceMode | null
    variant?: string | null
    section: GenericStreamingSection
  }>
  custom: Array<{ baseId: string; derivedIds: string[] }>
}

/**
 * Cosa elimina un'azione di gruppo: le liste streaming per singola sezione, i
 * cataloghi personali solo se TUTTE le loro voci sono selezionate (un misto
 * selezionato a metà non si tocca), mai i cataloghi di base.
 */
export function catalogDeletion(
  inventory: readonly CatalogEntryItem[],
  selectedIds: ReadonlySet<string>,
  customCatalogs: readonly CustomCatalogConfig[],
): CatalogDeletion {
  const streaming: CatalogDeletion["streaming"] = []
  const customBaseIds = new Set<string>()
  for (const item of inventory) {
    if (!selectedIds.has(item.id) || isDefaultTop20CatalogId(item.id)) continue
    if (item.isStreaming && item.streamingService && item.streamingCountry && item.streamingSection) {
      streaming.push({
        service: item.streamingService,
        country: item.streamingCountry,
        source: item.streamingSource,
        variant: item.streamingVariant,
        section: item.streamingSection,
      })
    } else if (item.isCustom && item.customBaseId) {
      customBaseIds.add(item.customBaseId)
    }
  }
  const custom: CatalogDeletion["custom"] = []
  for (const baseId of customBaseIds) {
    const cfg = customCatalogs.find((c) => c.id === baseId)
    if (!cfg) continue
    const derivedIds = customDerivedIds(cfg)
    if (derivedIds.every((id) => selectedIds.has(id))) custom.push({ baseId, derivedIds })
  }
  return { streaming, custom }
}

/** Una riga della pagina: una voce sola, oppure Film e Serie uniti. */
export interface CatalogRowGroup {
  key: string
  /** Nome della riga (senza il suffisso Film/Serie se unita). */
  name: string
  /** Nome che la riga ha senza rinomine. */
  defaultName: string
  /** In riga unita: Film per primo, poi Serie (l'ordine salvato non cambia). */
  items: CatalogEntryItem[]
}

/** Suffisso messo dall'app: " — Film", " — Serie TV" o la loro traduzione. */
function splitSuffix(name: string, labels: readonly string[]): { base: string; suffix: string } {
  for (const label of ["Film", "Serie TV", ...labels]) {
    const suffix = ` — ${label}`
    if (name.endsWith(suffix)) return { base: name.slice(0, -suffix.length), suffix }
  }
  return { base: name, suffix: "" }
}

/** Origine comune di una coppia Film/Serie; null = la voce resta da sola. */
function originKeys(inventory: readonly CatalogEntryItem[]): Map<string, string> {
  const keys = new Map<string, string>()
  const top10 = []
  for (const item of inventory) {
    if (item.isStreaming) {
      if (!item.enabled || !item.streamingService || !item.streamingCountry || !item.streamingSection) continue
      top10.push({
        key: item.id,
        service: item.streamingService,
        chartSlug: item.streamingCountry,
        source: item.streamingSource,
        variant: item.streamingVariant,
        section: item.streamingSection,
      })
    } else if (item.isCustom) {
      if (item.customBaseId) keys.set(item.id, `custom:${item.customBaseId}`)
    } else {
      // Built-in: pictorium-jw-movies / -series, pictorium-netflix-movies / -series…
      keys.set(item.id, `builtin:${item.id.replace(/-(movies|series)$/, "")}`)
    }
  }
  for (const block of pairCuratedLists(top10)) {
    if (block.kind !== "pair") continue
    for (const list of block.lists) keys.set(list.key, block.key)
  }
  return keys
}

const isRenamed = (item: CatalogEntryItem) => item.storedName !== item.originalName

/** Senza rinomine si unisce; con due, solo se uguali; con una, mai. */
function namesAllowMerge(a: CatalogEntryItem, b: CatalogEntryItem, labels: readonly string[]): boolean {
  if (isRenamed(a) !== isRenamed(b)) return false
  return !isRenamed(a) || splitSuffix(a.name, labels).base === splitSuffix(b.name, labels).base
}

/** Titolo di una coppia senza rinomine. Anime e Crunchyroll hanno nomi di base diversi tra Film e Serie. */
function pairTitle(movie: CatalogEntryItem, name: string, labels: readonly string[], animeName: string): string {
  // Il titolo tradotto tiene l'emoji del catalogo di base, se il nome la mostra.
  if (isAnimeBuiltinCatalogId(movie.id)) return name.startsWith("⛩️ ") ? `⛩️ ${animeName}` : animeName
  if (movie.id.startsWith("pictorium-crunchyroll-")) return name.split(" — ")[0]
  return splitSuffix(name, labels).base
}

/**
 * Unisce Film e Serie solo per la vista: stessa origine, entrambi accesi,
 * vicini nell'ordine e con nomi compatibili. Non sposta e non salva nulla.
 */
export function groupCatalogInventory(
  inventory: readonly CatalogEntryItem[],
  labels: readonly string[],
  animeName: string,
): CatalogRowGroup[] {
  const origins = originKeys(inventory)
  const rows: CatalogRowGroup[] = []
  for (let i = 0; i < inventory.length; i++) {
    const item = inventory[i]
    const next = inventory[i + 1]
    const origin = origins.get(item.id)
    if (
      next &&
      origin !== undefined &&
      origins.get(next.id) === origin &&
      item.enabled &&
      next.enabled &&
      item.type !== "all" &&
      next.type !== "all" &&
      item.type !== next.type &&
      namesAllowMerge(item, next, labels)
    ) {
      const items = item.type === "movie" ? [item, next] : [next, item]
      const [movie] = items
      const defaultName = pairTitle(movie, movie.originalName, labels, animeName)
      const name = isRenamed(movie) ? splitSuffix(movie.name, labels).base : pairTitle(movie, movie.name, labels, animeName)
      rows.push({ key: `${items[0].id}+${items[1].id}`, name, defaultName, items })
      i++
    } else {
      rows.push({ key: item.id, name: item.name, defaultName: item.originalName, items: [item] })
    }
  }
  return rows
}

/**
 * Valore da passare a `renameCatalog`: "" cancella la rinomina (nome uguale a
 * quello di base, che così continua a seguire il paese), null = non fare nulla.
 */
export function renameValue(input: string, originalName: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  return trimmed === originalName ? "" : trimmed
}

/** Rinomina di una riga: stesso nome su ogni id, con il suffisso del nome di base. */
export function rowRenames(
  row: CatalogRowGroup,
  input: string,
  labels: readonly string[],
): Array<{ id: string; value: string }> {
  const trimmed = input.trim()
  // Confermato senza modifiche: non si salva nulla.
  if (!trimmed || trimmed === row.name) return []
  return row.items.map((item) => {
    if (trimmed === row.defaultName) return { id: item.id, value: "" }
    const suffix = row.items.length > 1 ? splitSuffix(item.originalName, labels).suffix : ""
    return { id: item.id, value: renameValue(trimmed + suffix, item.originalName) ?? "" }
  })
}
