import { fetchCinemetaTmdbId } from "./cinemeta"
import { concurrentMap } from "./episode-ordering"

interface CrossedEdge {
  readonly node?: {
    readonly content?: {
      readonly externalIds?: { readonly tmdbId?: number | string | null; readonly imdbId?: string | null }
    }
  }
}

/**
 * JustWatch a volte incrocia gli id di due titoli (es. IMDb di "Benvenuti al
 * Sud" col TMDB id del seguito): la locandina mostrava un film e Stremio ne
 * apriva un altro. Quando discordano vince l'IMDb id.
 */
export async function fixCrossedIds<E extends CrossedEdge>(edges: E[], objectType: string, signal?: AbortSignal): Promise<E[]> {
  const type = objectType === "MOVIE" ? "movie" : "series"
  return concurrentMap(edges, async (edge) => {
    const content = edge?.node?.content
    const ids = content?.externalIds
    if (!ids?.imdbId || !ids.tmdbId) return edge
    const tmdbId = await fetchCinemetaTmdbId(ids.imdbId, type, signal)
    if (!tmdbId || tmdbId === Number(ids.tmdbId)) return edge
    return { ...edge, node: { ...edge.node, content: { ...content, externalIds: { ...ids, tmdbId } } } }
  }, 10)
}
