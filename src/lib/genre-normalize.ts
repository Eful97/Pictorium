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
 * localizza in quasi nessuna lingua (solo he/ro/ar/tr li traducono); en e le lingue
 * senza riga usano l'etichetta inglese breve.
 * Aggiungere una lingua = una riga (+ colore in GENRE_FALLBACK, badges.ts).
 */
export const COMPOUND_LABELS: Record<string, { scifi: string; action: string; war: string }> = {
  it: { scifi: "Fantascienza", action: "Azione", war: "Guerra" },
  vi: { scifi: "Viễn tưởng", action: "Hành động", war: "Chiến tranh" },
  ms: { scifi: "Fiksyen Sains", action: "Aksi", war: "Perang" },
  fr: { scifi: "Science-fiction", action: "Action", war: "Guerre" },
  de: { scifi: "Sci-Fi", action: "Action", war: "Krieg" },
  es: { scifi: "Ciencia ficción", action: "Acción", war: "Guerra" },
  ja: { scifi: "SF", action: "アクション", war: "戦争" },
  ko: { scifi: "SF", action: "액션", war: "전쟁" },
  pt: { scifi: "Ficção científica", action: "Ação", war: "Guerra" },
  cs: { scifi: "Sci-fi", action: "Akční", war: "Válečný" },
  nl: { scifi: "Sci-fi", action: "Actie", war: "Oorlog" },
  sv: { scifi: "Science fiction", action: "Action", war: "Krig" },
  pl: { scifi: "Sci-Fi", action: "Akcja", war: "Wojna" },
}

/**
 * TMDB non ha alcun nome di genere in malese (ms/ms-MY/ms-SG: ogni `name` è
 * null e i dettagli tornano in inglese), quindi per `ms` ogni genere si
 * traduce qui, per nome inglese TMDB (minuscolo). Compositi TV esclusi: li
 * gestisce COMPOUND_LABELS.
 */
export const MS_GENRE_LABELS: Record<string, string> = {
  action: "Aksi", adventure: "Pengembaraan", animation: "Animasi", comedy: "Komedi",
  crime: "Jenayah", documentary: "Dokumentari", drama: "Drama", family: "Keluarga",
  fantasy: "Fantasi", history: "Sejarah", horror: "Seram", music: "Muzik",
  mystery: "Misteri", romance: "Percintaan", "science fiction": "Fiksyen Sains",
  "tv movie": "Filem TV", thriller: "Thriller", war: "Perang", western: "Barat",
  kids: "Kanak-kanak", news: "Berita", reality: "Realiti", soap: "Opera Sabun",
  talk: "Bual Bicara",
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
  const base = (lang || "").slice(0, 2).toLowerCase()
  const L = COMPOUND_LABELS[base] ?? EN_LABELS
  if (key === "sci-fi & fantasy") return L.scifi
  if (key === "action & adventure") return L.action
  if (key === "war & politics") return L.war
  return (base === "ms" ? MS_GENRE_LABELS[key] : undefined) ?? trimmed
}
