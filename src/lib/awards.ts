import { lookupAwardsServer } from "./awards-remote"
import { cacheGetShared, cacheSet } from "./cache"
import { createLogger } from "./logger"
import { getMovieDirector } from "./tmdb"

// Re-export per compatibilità: le label pure vivono in badge-labels.ts
// (foglia client-safe); la route poster continua a importarle da qui.
export { matchTMDBStudios } from "./badge-labels"

const log = createLogger("awards")

/**
 * Premi, studi e regista di un titolo per i badge automatici.
 *
 * Il nome è storico: i dati NON arrivano più da Wikidata. Premi e candidature
 * vengono dalle liste incluse più le novità remote (`awards-remote.ts`), il regista da TMDB, gli studi
 * dai network/produzioni TMDB già risolti dal chiamante (`tmdbStudios`).
 */
export interface WikidataResult {
  awards: string[]
  nominations: string[]
  studios: string[]
  director: string | null
  /**
   * True quando il regista manca per un errore di rete e non perché assente:
   * il poster va in cache per poco, così il badge torna da solo.
   */
  degraded?: boolean
}

// Grafia dei crediti TMDB: è lì che si cerca il nome.
const DIRECTORS = [
  "Alfred Hitchcock", "Orson Welles", "John Ford", "Akira Kurosawa",
  "Charlie Chaplin", "Federico Fellini", "Ingmar Bergman", "Steven Spielberg",
  "Stanley Kubrick", "D.W. Griffith", "William Wyler", "Howard Hawks",
  "David Lean", "Martin Scorsese", "Jean Renoir", "Robert Bresson",
  "Jean-Luc Godard", "Frank Capra", "Andrei Tarkovsky", "Luis Buñuel",
  "Michael Powell", "John Huston", "Michael Curtiz", "Billy Wilder",
  "Carl Theodor Dreyer", "Yasujirō Ozu", "Woody Allen", "Abel Gance",
  "Ernst Lubitsch", "Paul Thomas Anderson", "Francis Ford Coppola",
  "Michelangelo Antonioni", "Sergio Leone", "F. W. Murnau", "Ridley Scott",
  "David Lynch", "George Stevens", "Fritz Lang", "Roman Polanski",
  "Miloš Forman", "James Cameron", "Tim Burton", "Elia Kazan",
  "François Truffaut", "George Cukor", "Buster Keaton", "Werner Herzog",
  "Sergei Eisenstein", "Cecil B. DeMille", "Kenji Mizoguchi", "Nicholas Ray",
  "Tod Browning", "John Sturges", "Otto Preminger", "Victor Fleming",
  "Carol Reed", "Roberto Rossellini", "Fred Zinnemann", "Sidney Lumet",
  "Marcel Carné", "Quentin Tarantino", "Raoul Walsh", "Henry King",
  "Dziga Vertov", "Lewis Milestone", "Rex Ingram", "Christopher Nolan",
  "Max Ophüls", "Denis Villeneuve", "David Fincher", "Wes Anderson",
  "Guillermo del Toro", "Bong Joon Ho", "Hayao Miyazaki", "Greta Gerwig",
  // La coppia precede i singoli: il primo match vince.
  "Paolo Sorrentino", "Joel & Ethan Coen", "Joel Coen", "Ethan Coen",
]

function matchDirectorName(name: string | null): string | null {
  if (!name) return null
  const lower = name.toLowerCase().trim()
  for (const d of DIRECTORS) {
    if (lower === d.toLowerCase() || lower.includes(d.toLowerCase())) {
      return d
    }
  }
  return null
}

/** Etichetta localizzata a render-time dal nome canonico (mai dalla cache). */
export function directorBadgeLabel(name: string | null, t?: (key: string, params?: Record<string, string | number>) => string): string | null {
  if (!name) return null
  const canonical = matchDirectorName(name) ?? name
  return t ? t("badge.director", { name: canonical }) : `Di ${canonical}`
}

const DIRECTOR_CACHE_TTL = 7 * 24 * 60 * 60 * 1000
/** Tetto della richiesta regista: un badge non deve trattenere il poster. */
const DIRECTOR_TIMEOUT_MS = 2500

/**
 * Regista noto del film (solo `DIRECTORS`). In cache condivisa per 7 giorni
 * vanno i nomi grezzi: un nome aggiunto all'elenco vale subito.
 */
async function fetchDirector(tmdbId: number, apiKey?: string, signal?: AbortSignal): Promise<string | null> {
  const cacheKey = `directors:movie:${tmdbId}`
  let names = await cacheGetShared<string[]>(cacheKey)
  if (!names) {
    names = await getMovieDirector(tmdbId, apiKey, signal, DIRECTOR_TIMEOUT_MS)
    cacheSet(cacheKey, names, ["director"], DIRECTOR_CACHE_TTL)
  }
  if (names.includes("Joel Coen") && names.includes("Ethan Coen")) return "Joel & Ethan Coen"
  return names.map(matchDirectorName).find((name) => name !== null) ?? null
}

/** Fatti del titolo per i badge automatici. Mai throw. */
export async function fetchTitleFacts(
  tmdbId: number,
  mediaType: "movie" | "tv",
  apiKey?: string,
  signal?: AbortSignal,
): Promise<WikidataResult> {
  const { wins, noms } = lookupAwardsServer(tmdbId, mediaType)
  const facts: WikidataResult = { awards: wins, nominations: noms, studios: [], director: null, degraded: false }
  // TMDB non espone un regista a livello di serie; senza chiave l'assenza è
  // stabile, non un errore da ritentare.
  if (mediaType !== "movie" || !apiKey) return facts
  try {
    return { ...facts, director: await fetchDirector(tmdbId, apiKey, signal) }
  } catch (e) {
    log.debug("Director lookup failed", { tmdbId, error: e instanceof Error ? e.message : String(e) })
    return { ...facts, degraded: true }
  }
}
