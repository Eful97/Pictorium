/**
 * Extra del `meta`: chip persone (`links`) e riga finale della descrizione.
 * Tutto deriva dalla risposta TMDB già scaricata (`getFullDetails`): zero
 * richieste in più.
 */

export interface MetaPersonLink {
  name: string
  category: "Cast" | "Directors" | "Writers"
  url: string
}

interface ExtrasDetails {
  production_companies?: { name?: string }[]
  production_countries?: { name?: string }[]
  networks?: { name?: string }[]
  created_by?: { name?: string }[]
  credits?: { cast?: { name: string; character?: string }[] }
}

const MAX_FOOTER_CAST = 5
const MAX_FOOTER_COMPANIES = 3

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

const LABELS = {
  it: { cast: "Cast", creators: "Creato da", network: "Network", production: "Produzione" },
  en: { cast: "Cast", creators: "Created by", network: "Network", production: "Production" },
} as const

/**
 * Trama + righe finali (cast con personaggio, creatori, network, studi e
 * paesi). Le righe senza dati sono omesse; senza trama restano solo le righe.
 */
export function buildDescription(
  plot: string | undefined,
  details: ExtrasDetails,
  language: string,
): string | undefined {
  const l = language.toLowerCase().startsWith("it") ? LABELS.it : LABELS.en
  const lines: string[] = []

  const cast = (details.credits?.cast || [])
    .filter((c) => c.name?.trim())
    .slice(0, MAX_FOOTER_CAST)
    .map((c) => (c.character?.trim() ? `${c.name.trim()} (${c.character.trim()})` : c.name.trim()))
  if (cast.length > 0) lines.push(`${l.cast}: ${cast.join(", ")}`)

  const creators = uniqueNames(details.created_by, 3)
  if (creators.length > 0) lines.push(`${l.creators}: ${creators.join(", ")}`)

  const networks = uniqueNames(details.networks, MAX_FOOTER_COMPANIES)
  if (networks.length > 0) lines.push(`${l.network}: ${networks.join(", ")}`)

  const studios = uniqueNames(details.production_companies, MAX_FOOTER_COMPANIES)
  const countries = uniqueNames(details.production_countries, 3)
  if (studios.length > 0 || countries.length > 0) {
    const parts = [studios.join(", "), countries.join(", ")].filter(Boolean)
    lines.push(`${l.production}: ${parts.join(" · ")}`)
  }

  const body = plot?.trim()
  if (!body && lines.length === 0) return undefined
  return [body, lines.join("\n")].filter(Boolean).join("\n\n")
}
