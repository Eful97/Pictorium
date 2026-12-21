/**
 * Extra del `meta`: chip persone (`links`). Derivano dalla risposta TMDB già
 * scaricata (`getFullDetails`): zero richieste in più. La descrizione resta la
 * sola trama (nessuna riga extra).
 */

export interface MetaPersonLink {
  name: string
  category: "Cast" | "Directors" | "Writers"
  url: string
}

function uniqueNames(list: { name?: string }[] | undefined, max: number): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of list || []) {
    const name = item.name?.trim()
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    out.push(name)
    if (out.length >= max) break
  }
  return out
}

/** Stesso formato di Cinemeta: il chip apre la ricerca Stremio sul nome. */
export function buildPersonLinks(
  category: MetaPersonLink["category"],
  names: string[],
): MetaPersonLink[] {
  return uniqueNames(names.map((name) => ({ name })), names.length).map((name) => ({
    name,
    category,
    url: `stremio:///search?search=${encodeURIComponent(name)}`,
  }))
}
