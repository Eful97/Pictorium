import { cacheGet, cacheSet } from "./cache"
import { tmdbFindByImdbTyped } from "@/lib/tmdb"
import { createLogger } from "@/lib/logger"

const log = createLogger("imdb-resolver")

type TmdbKind = "movie" | "tv"

export interface ResolveImdbOptions {
  /** Chiamata solo se il tipo reale del titolo differisce da quello richiesto. */
  readonly onType?: (mediaType: TmdbKind) => void
}

export async function resolveImdbToTmdb(
  imdbId: string,
  mediaType: TmdbKind,
  apiKey?: string,
  opts?: ResolveImdbOptions,
): Promise<number | null> {
  // Regex stretta: formato IMDb valido (tt + cifre). Protegge anche l'URL
  // da payload arbitrari (la stringa entra nel path del find).
  const cleanId = imdbId.trim()
  if (!/^tt\d+$/.test(cleanId)) return null

  // `tmdb2`: la cache ora salva anche il tipo reale. Il vecchio prefisso
  // `imdb:tmdb:` poteva tenere per 7gg un id FILM sotto la chiave `:tv`.
  const cacheKey = `imdb:tmdb2:${cleanId}:${mediaType}`
  // Sentinella id -1 per i no-match cachati: cacheGet non distingue un null
  // cachato da un miss.
  const cached = cacheGet<{ id: number; type: TmdbKind }>(cacheKey)
  if (cached !== null) {
    if (cached.id === -1) return null
    if (cached.type !== mediaType) opts?.onType?.(cached.type)
    return cached.id
  }

  // S9: la chiave arriva esplicita (richiesta/profilo), mai da una chiave
  // d'istanza.
  if (!apiKey) return null

  try {
    // Fix L22: il fetch passa dal layer condiviso tmdb.ts (cache 5min a chiave
    // neutra + inflight coalescing) invece di un fetch dedicato duplicato.
    // La cache lunga (7gg / 60s no-match) resta qui, sopra quella di rete.
    const found = await tmdbFindByImdbTyped(cleanId, mediaType, apiKey)

    if (found) {
      cacheSet(cacheKey, { id: found.id, type: found.mediaType }, ["tmdb", "imdb"], 86400 * 7 * 1000)
      if (found.mediaType !== mediaType) opts?.onType?.(found.mediaType)
      return found.id
    }
    // No-match confermato (risposta 200 senza risultati): cache breve — un
    // titolo può essere aggiunto a TMDB nel giro di giorni, non minuti.
    cacheSet(cacheKey, { id: -1, type: mediaType }, ["tmdb", "imdb"], 60_000)
    return null
  } catch (e) {
    // Errore di rete: NON cachare il fallimento, ritenta al prossimo accesso.
    log.error(`Failed to resolve ${cleanId}`, { error: e instanceof Error ? e.message : String(e) })
  }

  return null
}
