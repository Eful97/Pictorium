/**
 * Estrae l'id del titolo dagli id Stremio "avvolti" che arrivano sulla poster
 * route (template Nuvio `{id}`), cosi' invece di un 400 si rende il titolo.
 *
 * Due forme, entrambe fail-closed (nessun match = id invariato):
 * 1. Righe sintetiche Up Next / Resume / Unwatched di AIOMetadata: il prefisso
 *    di riga avvolge l'id reale (che contiene ':' ma mai '_'):
 *    `upnext_tt0121955_trakt123`, `mdblist_upnext_tmdb:2190_S1E1`,
 *    `simkl_upnext_tt0121955_S1E1`, `pmdb_resume_tmdb:2190_` (film: niente
 *    dopo l'ultimo `_`), `unwatched_tt0121955`.
 * 2. Qualunque altro id che porta ESATTAMENTE un id IMDb come segmento intero
 *    (separatori `: _ /`), es. `tt0121955:1:2` (episodio) o
 *    `had:episode:tt13491734:6:6`. Mai se i `tt` distinti sono piu' di uno
 *    (non si sa quale titolo), e mai per un namespace con il suo parser
 *    (`tmdb:`, `tvdb:`, `kitsu:`...): quelli restano com'erano, suffisso incluso.
 *    Solo un `tt...` si prende cosi': un numero nudo potrebbe essere un id
 *    TMDB/TVDB o un numero di episodio.
 *
 * Pura e senza I/O: l'id risultante riprende il percorso storico di
 * `admitPosterRequest` (alias, mapping, `/find`), quindi cache key e render
 * degli id gia' validi restano byte-identici.
 */

const PARSED_NAMESPACES = new Set(["tmdb", "tvdb", "tvdbc", "kitsu", "mal", "anilist", "anidb"])

// Id che la route sa gia' interpretare: restano invariati.
const OWN_ID_RE = /^(?:tt\d{1,10}|(?:tmdb|tvdbc?|kitsu|anilist|mal|anidb):\d{1,10})$/i
const IMDB_SEGMENT_RE = /^tt\d{1,10}$/i
const SEGMENT_SPLIT_RE = /[:_/]/

const WRAPPED_RE =
  /^(?:(?:mdblist_upnext|simkl_upnext|pmdb_resume|upnext)_([^_]+)_[A-Za-z0-9]*|unwatched_([^_]+))$/

/** Tetto sulla lunghezza grezza: oltre, nessun tentativo di estrazione. */
const MAX_RAW_ID_LENGTH = 128

export function unwrapPosterId(raw: string): string {
  const id = raw.trim()
  if (!id || id.length > MAX_RAW_ID_LENGTH || OWN_ID_RE.test(id)) return raw

  const wrapped = WRAPPED_RE.exec(id)
  if (wrapped) {
    const inner = wrapped[1] ?? wrapped[2]
    if (inner && OWN_ID_RE.test(inner)) return inner
  }

  const segments = id.split(SEGMENT_SPLIT_RE)
  if (PARSED_NAMESPACES.has(segments[0]!.toLowerCase())) return raw
  const found = new Set(segments.filter((s) => IMDB_SEGMENT_RE.test(s)).map((s) => s.toLowerCase()))
  if (found.size !== 1) return raw
  return [...found][0]!
}
