import { decodeConfig } from "@/lib/config-token"
import { envWithFallback } from "@/lib/env-compat"

/** Host della lista esplicita `PICTORIUM_PROXY_ALLOW_DOMAINS`; vuota = non impostata. */
export function explicitProxyDomains(): string[] {
  return (envWithFallback("PROXY_ALLOW_DOMAINS") ?? "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean)
}

/** Host uguale a un dominio della lista, o suo sottodominio. */
export function hostInDomains(url: URL, domains: readonly string[]): boolean {
  const host = url.hostname.toLowerCase()
  return domains.some((d) => host === d || host.endsWith(`.${d}`))
}

/**
 * Filtro host per un catalogo addon che arriva da un config token. Il token lo
 * crea chiunque, senza credenziali: se l'operatore ha elencato gli host
 * ammessi per il proxy, la stessa lista vale qui (redirect inclusi), altrimenti
 * il token la aggirerebbe. Undefined = nessun filtro: lista non impostata, o
 * catalogo che viene dai defaults dello spazio/istanza (salvati da chi li
 * gestisce) e non dal token.
 */
export function tokenAddonHostFilter(
  configParam: string | null | undefined,
  manifestUrl: string,
): ((url: URL) => boolean) | undefined {
  if (!configParam) return undefined
  const domains = explicitProxyDomains()
  if (domains.length === 0) return undefined
  const fromToken = decodeConfig(configParam)?.customCatalogs?.some((c) => c.addon?.manifestUrl === manifestUrl)
  return fromToken ? (url) => hostInDomains(url, domains) : undefined
}
