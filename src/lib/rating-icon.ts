/** Soglia di Rotten Tomatoes: dal 60% in su Fresh/Hot, sotto Rotten/Stale. */
const RT_POSITIVE_PERCENT = 60

const RT_NEGATIVE_ICON: Readonly<Record<string, string>> = {
  tomatoes: "tomatoes-rotten",
  popcorntime: "popcorntime-stale",
}

/**
 * Chiave dell'icona di una fonte rating. Solo Rotten Tomatoes (critici e
 * pubblico) cambia disegno col voto; `value` è sulla scala interna 0–10 e si
 * confronta la stessa percentuale arrotondata che viene mostrata. Senza voto
 * resta l'icona positiva.
 */
export function ratingIconKey(source: string, value?: number): string {
  const id = source.toLowerCase()
  const negative = RT_NEGATIVE_ICON[id]
  if (!negative || value === undefined || !Number.isFinite(value)) return id
  return Math.round(value * 10) >= RT_POSITIVE_PERCENT ? id : negative
}
