/**
 * Riordino per righe: ogni riga è un gruppo di id che si spostano insieme.
 * Funzioni pure, nessuna conoscenza di React.
 */
import { ANIME_FREE_ORDER_MARKER } from "./catalog-definitions"

export type ReorderMove = "up" | "down" | "top" | "bottom" | { to: number }

/** Nuovo ordine delle chiavi spostabili. `{ to }` è la posizione della riga su cui si lascia. */
export function moveKeys(keys: readonly string[], moving: ReadonlySet<string>, move: ReorderMove): string[] {
  const picked = keys.filter((k) => moving.has(k))
  const rest = keys.filter((k) => !moving.has(k))
  if (picked.length === 0) return [...keys]
  if (move === "top") return [...picked, ...rest]
  if (move === "bottom") return [...rest, ...picked]
  if (move === "up" || move === "down") {
    const next = [...keys]
    const step = move === "up" ? -1 : 1
    // Si parte dal lato verso cui si va, così un blocco resta compatto.
    for (let i = step < 0 ? 0 : next.length - 1; i >= 0 && i < next.length; i -= step) {
      const j = i + step
      if (moving.has(next[i]) && j >= 0 && j < next.length && !moving.has(next[j])) [next[i], next[j]] = [next[j], next[i]]
    }
    return next
  }
  const target = keys[move.to]
  if (target === undefined || moving.has(target)) return [...keys]
  // Scendendo si atterra dopo il bersaglio, salendo prima.
  const after = move.to > keys.indexOf(picked[0])
  rest.splice(rest.indexOf(target) + (after ? 1 : 0), 0, ...picked)
  return rest
}

/**
 * Ordine completo da salvare: le righe nell'ordine nuovo occupano i posti che
 * avevano le voci mostrate; quelle non mostrate (spente) restano dove sono.
 * Dentro una riga vale l'ordine di partenza: spostare non scambia Film e Serie.
 */
export function reorderedIds(all: readonly string[], groups: ReadonlyArray<readonly string[]>): string[] {
  const shown = new Set(groups.flat())
  const sequence = groups.flatMap((ids) => [...ids].sort((a, b) => all.indexOf(a) - all.indexOf(b)))
  let next = 0
  return all.map((id) => (shown.has(id) ? sequence[next++] : id))
}

/** Chi salva un ordine senza toccare gli anime conserva la loro libertà. */
export function keepAnimeMarker(previous: readonly string[], ids: string[]): string[] {
  return previous.includes(ANIME_FREE_ORDER_MARKER) ? [...ids, ANIME_FREE_ORDER_MARKER] : ids
}
