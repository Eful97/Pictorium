// Normalizzazione dei generi composti TV di TMDB in etichette brevi da badge.
//
// TMDB unifica le serie sotto tre generi composti mai localizzati in it-IT e vi-VN:
// 10759 "Action & Adventure", 10765 "Sci-Fi & Fantasy", 10768 "War & Politics".
// Stampati crudi rubano spazio nel badge e stonano in italiano. Questo helper
// è l'unica verità condivisa client/server (Golden Rule): stessa input,
// stessa etichetta in preview e nel poster Stremio.
//
// Idempotente: normalizzare un valore già normalizzato lo restituisce invariato.
// I generi non composti passano invariati (trim soltanto).

/**
 * Etichette brevi dei tre composti per lingua (prefisso ISO-639-1). TMDB non li
 * localizza in it-IT e vi-VN; ogni altra lingua usa l'etichetta inglese breve.
 * Aggiungere una lingua = una riga (+ colore in GENRE_FALLBACK, badges.ts).
 */
const COMPOUND_LABELS: Record<string, { scifi: string; action: string; war: string }> = {
  it: { scifi: "Fantascienza", action: "Azione", war: "Guerra" },
  vi: { scifi: "Viễn tưởng", action: "Hành động", war: "Chiến tranh" },
}
const EN_LABELS = { scifi: "Sci-Fi", action: "Action", war: "War" }

export function normalizeGenreName(
  raw: string | null | undefined,
  lang?: string | null,
): string {
  if (!raw) return ""
  const trimmed = raw.trim()
  if (!trimmed) return ""
  const key = trimmed.toLowerCase()
  const L = COMPOUND_LABELS[(lang || "").slice(0, 2).toLowerCase()] ?? EN_LABELS
  if (key === "sci-fi & fantasy") return L.scifi
  if (key === "action & adventure") return L.action
  if (key === "war & politics") return L.war
  return trimmed
}
