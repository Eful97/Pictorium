// Selezione dei generi MOSTRATI nel badge (mai il `genreName` salvato nel
// mapping: quello resta `genres[0]` perché il filtro Anime lo legge).
// Confronto su id numerico TMDB, mai sul nome localizzato: 16 = Animation
// (costante canonica in `poster-badge`, riusata qui — un solo valore).

import { TMDB_ANIMATION_GENRE_ID } from "./poster-badge"

export interface DisplayGenre {
  readonly id: number
  readonly name: string
}

export interface DisplayGenreSelection {
  /** Primo genere mostrato (null = lista vuota). */
  readonly primary: DisplayGenre | null
  /** Secondo genere mostrato, solo con `secondGenre` attivo e disponibile. */
  readonly secondary: DisplayGenre | null
}

function isUsableGenre(g: unknown): g is DisplayGenre {
  if (!g || typeof g !== "object") return false
  const rec = g as { id?: unknown; name?: unknown }
  return typeof rec.id === "number" && Number.isFinite(rec.id)
    && typeof rec.name === "string" && rec.name.trim().length > 0
}

/**
 * Coppia di generi da mostrare, in ordine di lista TMDB.
 * - `skipAnimation` OFF: `[genres[0], genres[1]]` (storico).
 * - `skipAnimation` ON: salta l'id 16 finché esiste un'alternativa; se la
 *   lista è solo Animation, resta Animation.
 * - `secondGenre` OFF: `secondary` è sempre null (resa storica).
 */
export function pickDisplayGenres(
  genres: readonly DisplayGenre[] | null | undefined,
  opts?: { skipAnimation?: boolean; secondGenre?: boolean },
): DisplayGenreSelection {
  const list = (Array.isArray(genres) ? genres.filter(isUsableGenre) : [])
  if (!list.length) return { primary: null, secondary: null }
  const skip = opts?.skipAnimation === true
  const ordered = skip && list.some((g) => g.id !== TMDB_ANIMATION_GENRE_ID)
    ? [...list.filter((g) => g.id !== TMDB_ANIMATION_GENRE_ID), ...list.filter((g) => g.id === TMDB_ANIMATION_GENRE_ID)]
    : list
  return {
    primary: ordered[0] ?? null,
    secondary: opts?.secondGenre === true ? (ordered[1] ?? null) : null,
  }
}

/** Primo genere mostrato (compatibilità per i chiamanti a genere singolo). */
export function pickDisplayGenre(
  genres: readonly DisplayGenre[] | null | undefined,
  opts?: { skipAnimation?: boolean },
): DisplayGenre | null {
  return pickDisplayGenres(genres, { skipAnimation: opts?.skipAnimation }).primary
}
