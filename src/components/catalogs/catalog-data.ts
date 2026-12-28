import type { SimklCardItem } from "@/components/SimklCard"
import { catalogStatusErrorKey } from "@/lib/catalog-provider-detect"
import { userFetch } from "@/lib/http"
import { currentPathUuid } from "@/lib/user-token"

/** Anteprima e griglia dei cataloghi personali. */

export interface CatalogPage {
  items: SimklCardItem[]
  total: number | null
  nextOffset: number | null
}

/** Prima locandina vista di ogni riga: Riordina ne usa i colori, senza richieste sue. */
export const rowCovers = new Map<string, string>()

export const CUSTOM_PAGE_SIZE = 30
const CUSTOM_CACHE_TTL = 5 * 60 * 1000
export const customPageCache = new Map<string, { page: CatalogPage; expires: number }>()

export function customItemsUrl(url: string, tmdbKey: string, mdblistApiKey: string, limit: number, datasetId?: string, skip?: number, section?: "movie" | "tv", addon?: { manifestUrl: string; catalogId: string; catalogType: string }): string {
  if (addon) {
    const params = new URLSearchParams({
      url: addon.manifestUrl,
      catalogId: addon.catalogId,
      type: addon.catalogType,
      limit: String(limit),
    })
    if (tmdbKey) params.set("api_key", tmdbKey)
    if (skip !== undefined) params.set("skip", String(skip))
    return `/api/stremio-addon/items?${params.toString()}`
  }
  const params = new URLSearchParams({
    url,
    api_key: tmdbKey || "",
    mdblist_key: mdblistApiKey || "",
    limit: String(limit),
  })
  if (skip !== undefined) params.set("skip", String(skip))
  if (section) params.set("media_type", section)
  if (datasetId) params.set("dataset", datasetId)
  return `/api/mdblist/custom?${params.toString()}`
}

export async function fetchCustomItems(url: string, signal?: AbortSignal): Promise<CatalogPage> {
  // userFetch (mai fetch grezzo): sui path /u/<uuid> aggiunge ?u= + token così
  // il server risolve le chiavi salvate nel profilo (con fetch grezzo le
  // copertine restavano vuote in multi-user pur funzionando in locale).
  const cacheKey = (currentPathUuid() || "") + "|" + url
  const cached = customPageCache.get(cacheKey)
  if (cached && cached.expires > Date.now()) return cached.page
  const res = await userFetch(url, { signal })
  const data = await res.json().catch(() => null)
  if (!res.ok || !Array.isArray(data?.items)) throw new Error("ui.catalogsError")
  if (data.status && data.status !== "ok" && data.status !== "empty") {
    throw new Error(catalogStatusErrorKey(data.status, data.provider))
  }
  signal?.throwIfAborted()
  const page: CatalogPage = { items: data.items, total: typeof data.total === "number" ? data.total : null, nextOffset: typeof data.nextOffset === "number" ? data.nextOffset : null }
  if (customPageCache.size >= 20) customPageCache.delete(customPageCache.keys().next().value!)
  customPageCache.set(cacheKey, { page, expires: Date.now() + CUSTOM_CACHE_TTL })
  return page
}

const previewInflight = new Map<string, Promise<CatalogPage>>()

/**
 * Anteprima condivisa: Film e Serie di un catalogo misto chiedono lo stesso
 * URL nello stesso momento e deve partire una richiesta sola. Il segnale è solo
 * il timeout: chi smonta ignora il risultato senza annullarlo agli altri.
 */
export function fetchCustomPreview(url: string): Promise<CatalogPage> {
  const key = (currentPathUuid() || "") + "|" + url
  let pending = previewInflight.get(key)
  if (!pending) {
    pending = fetchCustomItems(url, AbortSignal.timeout(30000)).finally(() => previewInflight.delete(key))
    previewInflight.set(key, pending)
  }
  return pending
}
