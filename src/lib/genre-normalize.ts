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
  zh: { scifi: "科幻", action: "動作", war: "戰爭" },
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
const ZH_TW_GENRE_LABELS: Record<string, string> = {
  action: "動作", adventure: "冒險", animation: "動畫", comedy: "喜劇", crime: "犯罪",
  documentary: "紀錄片", drama: "劇情", family: "家庭", fantasy: "奇幻", history: "歷史",
  horror: "恐怖", music: "音樂", mystery: "懸疑", romance: "愛情", "science fiction": "科幻",
  "tv movie": "電視電影", thriller: "驚悚", war: "戰爭", western: "西部", kids: "兒童",
  news: "新聞", reality: "實境", soap: "連續劇", talk: "談話節目",
  "科幻與奇幻": "科幻", "動作與冒險": "動作", "戰爭與政治": "戰爭", "纪录": "紀錄片", "纪录片": "紀錄片",
}
// TMDB sometimes returns Mainland Chinese names even for language=zh-TW.
// Resolve the official genre IDs first; these are language-independent.
export const ZH_TW_GENRES_BY_ID: Readonly<Record<number, string>> = {
  28: "動作", 12: "冒險", 16: "動畫", 35: "喜劇", 80: "犯罪",
  99: "紀錄片", 18: "劇情", 10751: "家庭", 14: "奇幻", 36: "歷史",
  27: "恐怖", 10402: "音樂", 9648: "懸疑", 10749: "愛情", 878: "科幻",
  10770: "電視電影", 53: "驚悚", 10752: "戰爭", 37: "西部",
  10759: "動作與冒險", 10762: "兒童", 10763: "新聞", 10764: "實境",
  10765: "科幻與奇幻", 10766: "連續劇", 10767: "談話節目", 10768: "戰爭與政治",
}

// Older mappings and explicit poster URLs store the name, not the genre ID.
const ZH_TW_ALIASES: Record<string, string> = {
  "动作": "動作", "冒险": "冒險", "动画": "動畫", "喜剧": "喜劇",
  "记录": "紀錄片", "记录片": "紀錄片", "紀錄": "紀錄片", "記錄片": "紀錄片",
  "剧情": "劇情", "戏剧": "劇情", "戲劇": "劇情", "历史": "歷史",
  "音乐": "音樂", "悬疑": "懸疑", "爱情": "愛情", "电视电影": "電視電影",
  "战争": "戰爭", "儿童": "兒童", "新闻": "新聞", "现实": "實境",
  "真人秀": "實境", "真人實境秀": "實境", "肥皂剧": "連續劇", "肥皂劇": "連續劇",
  "连续剧": "連續劇", "脱口秀": "談話節目", "脫口秀": "談話節目", "谈话": "談話節目",
  "谈话节目": "談話節目", "动作与冒险": "動作", "动作冒险": "動作",
  "科幻与奇幻": "科幻", "科幻奇幻": "科幻", "战争与政治": "戰爭", "战争政治": "戰爭",
  "科幻片": "科幻", "恐怖片": "恐怖", "惊悚": "驚悚", "西部片": "西部",
}

/** Keep the full genre name in metadata (including the three TV compounds). */
export function localizeTaiwanGenreList<T extends { id: number; name: string }>(genres: T[], lang: string): T[] {
  if (!/^zh(?:[-_]|$)/i.test(lang)) return genres
  return genres.map((g) => ({ ...g, name: ZH_TW_GENRES_BY_ID[g.id] ?? normalizeGenreName(g.name, lang) }))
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
  return (base === "ms" ? MS_GENRE_LABELS[key] : base === "zh" ? (ZH_TW_GENRE_LABELS[key] ?? ZH_TW_ALIASES[key]) : undefined) ?? trimmed
}
