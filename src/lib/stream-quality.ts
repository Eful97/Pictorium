import { getJWTitleQualityResult } from "./justwatch"
import { envWithFallback } from "./env-compat"
import type { VideoFormat } from "./av-specs"

// Tier/soglia in quality-tiers.ts (zero dipendenze): qui solo re-export per
// compatibilità degli import esistenti (+ import type per l'uso locale).
import type { StreamQuality } from "./quality-tiers"
export type { StreamQuality } from "./quality-tiers"
export { parseMinQuality, isQualityAtLeast, applyMinQuality } from "./quality-tiers"

const STREAM_CACHE_TTL = 30 * 60 * 1000 // 30 minutes
const STREAM_CACHE_TTL_NULL = 2 * 60 * 1000 // 2 minutes for null (evita cache avvelenata su Vercel)

// Quality source: "justwatch" (default: live JustWatch only, zero Torrentio),
// "none" (no live provider; local DB still applies). The legacy value
// "torrentio" (and any unknown value) is deterministically normalized to
// "justwatch": it NEVER triggers a live Torrentio call. Torrentio data is
// used ONLY to expand/update the local database (av-specs.json) via the
// operator-invoked offline scripts in scripts/torrentio-*.mjs — never at
// runtime. Module level: restart. The local AV database (av-specs.json)
// stays first upstream (poster route: qQuality > av-specs.json > live).
const QUALITY_SOURCE_RAW = (envWithFallback("QUALITY_SOURCE") || "justwatch").toLowerCase().trim()
const QUALITY_SOURCE_NORMALIZED: "justwatch" | "none" =
  QUALITY_SOURCE_RAW === "none" ? "none" : "justwatch"
if (QUALITY_SOURCE_RAW !== "justwatch" && QUALITY_SOURCE_RAW !== "none") {
  console.warn(
    `[pictorium] PICTORIUM_QUALITY_SOURCE="${QUALITY_SOURCE_RAW}" is deprecated/unknown: ` +
      `normalized to "justwatch" (live Torrentio is disabled; Torrentio feeds only the offline DB import)`,
  )
}
const QUALITY_SOURCE = QUALITY_SOURCE_NORMALIZED

// Esito del rilevamento qualità: "resolved" = chiamata completata (anche con
// quality null = esito negativo accertato, es. film 1950 senza stream);
// "timeout" = abort per deadline; "error" = HTTP non-OK / rete. Solo
// resolved-null può cachare a lungo: timeout/error danno render degradato con
// TTL effimero (vedi route poster), altrimenti un outage di 10s avvelena la
// cache per 6h.
export type QualityStatus = "resolved" | "timeout" | "error"
// "torrentio" kept as a deprecated union member so existing mocks/typings
// still compile; the runtime NEVER returns it (no live Torrentio source).
export type QualitySource = "torrentio" | "justwatch" | "none"

export interface StreamQualityResult {
  readonly quality: StreamQuality | null
  readonly status: QualityStatus
  readonly source: QualitySource
  readonly rawTokens?: string[]
  /** Formati A/V live (JustWatch videoTechnology/audioTechnology). */
  readonly formats?: VideoFormat[]
}

const qualityCache = new Map<string, { quality: StreamQualityResult; timestamp: number }>()
// Entry da ~100B ma chiavi per-titolo: cap FIFO per i processi long-running.
const STREAM_QUALITY_CACHE_MAX = 2000
function qualityCacheSet(key: string, value: { quality: StreamQualityResult; timestamp: number }): void {
  if (qualityCache.size >= STREAM_QUALITY_CACHE_MAX) qualityCache.delete(qualityCache.keys().next().value!)
  qualityCache.set(key, value)
}

/** True se l'errore è uno scatto di deadline (AbortSignal.timeout / race). */
export function isQualityTimeout(err: unknown): boolean {
  // DOMException di abort/timeout (fetch): in Node NON è instanceof Error,
  // quindi il check sul nome viene prima e copre entrambi i nomi standard.
  if (err instanceof DOMException && (err.name === "AbortError" || err.name === "TimeoutError")) return true
  if (typeof DOMException !== "undefined" && (err as DOMException)?.name === "AbortError") return true
  if (err instanceof Error) {
    if (err.name === "AbortError" || err.name === "TimeoutError") return true
    if (/aborted|timeout|timed out/i.test(err.message)) return true
  }
  return false
}

/**
 * Token grezzi (es. ["2160p","4k"]) dai label dichiarati degli stream — pure
 * helpers tenuti qui per compatibilità/test, nessun fetch runtime.
 */
export function extractRawQualityTokens(
  streams: Array<{ name?: string; title?: string; behaviorHints?: { filename?: string; bingeGroup?: string } }>,
): string[] {
  const found = new Set<string>()
  if (!Array.isArray(streams)) return []
  for (const s of streams) {
    const text = `${s.name || ""} ${s.title || ""} ${s.behaviorHints?.filename || ""} ${s.behaviorHints?.bingeGroup || ""}`
    for (const m of text.matchAll(/\b(2160[pi]?|1080[pi]?|fhd|fullhd|720[pi]?|hdtv|hd|480[pi]?|576[pi]?|sd|dvdrip|cam|ts)\b/gi)) {
      found.add(m[1].toLowerCase())
    }
    // Token 4K attaccati (4KHDR, 4kDV, 2160pHDR, UHD4K…): il \b fallisce tra
    // due word-char, quindi substring sul testo normalizzato.
    const low = text.toLowerCase().replace(/[._\-+]+/g, " ")
    if (low.includes("2160")) found.add("2160p")
    if (low.includes("4k")) found.add("4k")
    if (low.includes("uhd")) found.add("uhd")
  }
  return [...found]
}

const STREAM_TIER_RANK: Record<StreamQuality, number> = { SD: 0, HD: 1, FHD: 2, "4K": 3 }

/**
 * Qualità di un singolo stream da label dichiarati (offline/import + debug).
 * Regola unica: la risoluzione numerica esplicita vince sulla parola di
 * sorgente — un `UHD BluRay 1080p` o un `4K Remaster 1080p` è un file 1080p
 * (FHD), non un 4K. I token 4K attaccati (4KHDR, 2160pHDR…) sono rilevati via
 * substring perché `\b` fallisce tra word-char.
 */
export function parseSingleStreamQuality(
  s: { name?: string; title?: string; behaviorHints?: { filename?: string; bingeGroup?: string } }
): StreamQuality | null {
  const raw = `${s?.name || ""} ${s?.title || ""} ${s?.behaviorHints?.filename || ""} ${s?.behaviorHints?.bingeGroup || ""}`
  const text = raw.toLowerCase().replace(/[._\-+]+/g, " ")
  if (text.includes("2160")) return "4K"
  if (/\b(1080[pi]?|fhd|fullhd)\b/.test(text)) return "FHD"
  if (/\b(720[pi]?|hd|hdtv)\b/.test(text)) return "HD"
  if (/\b(480[pi]?|576[pi]?|sd|dvdrip|cam|ts)\b/.test(text)) return "SD"
  if (text.includes("4k") || text.includes("uhd")) return "4K"
  return null
}

export function parseStreamQualityFromStreams(
  streams: Array<{ name?: string; title?: string; behaviorHints?: { filename?: string; bingeGroup?: string } }>
): StreamQuality | null {
  if (!Array.isArray(streams) || streams.length === 0) return null

  let best: StreamQuality | null = null
  for (const s of streams) {
    const q = parseSingleStreamQuality(s)
    if (q && (best === null || STREAM_TIER_RANK[q] > STREAM_TIER_RANK[best])) {
      if (q === "4K") return "4K"
      best = q
    }
  }
  return best
}

export async function resolveStreamQuality(
  type: "movie" | "series",
  imdbId?: string | null,
  tmdbId?: number | null,
  searchTitle?: string | null,
  signal?: AbortSignal,
  seasonCount?: number | null,
  /** Paese JustWatch (default "IT"): la qualità streaming dipende dal catalogo regionale. */
  region?: string | null,
): Promise<StreamQualityResult> {
  const lastSeason = seasonCount != null ? Math.trunc(seasonCount) : NaN
  const seasonSuffix = type === "series" && Number.isFinite(lastSeason) && lastSeason > 0 ? `:s${lastSeason}` : ""
  // The country is part of the identity: JustWatch quality is regional.
  const cacheKey = `${type}:${(region || "IT").toUpperCase()}:${imdbId || tmdbId || searchTitle}${seasonSuffix}`
  const cached = qualityCache.get(cacheKey)
  if (cached) {
    // TTL differenziato per esito: resolved (anche null) 30min, timeout/error
    // 2min — un outage non deve restare appiccicato alla chiave.
    const ttl = cached.quality.status === "resolved" ? STREAM_CACHE_TTL : STREAM_CACHE_TTL_NULL
    if (Date.now() - cached.timestamp < ttl) return cached.quality
  }

  const store = (r: StreamQualityResult): StreamQualityResult => {
    qualityCacheSet(cacheKey, { quality: r, timestamp: Date.now() })
    return r
  }

  // Sorgente "none": nessun provider, esito negativo accertato senza rete.
  if (QUALITY_SOURCE === "none") {
    return store({ quality: null, status: "resolved", source: "none" })
  }

  // Live chain: SOLO JustWatch (local DB first resta nel poster route:
  // qQuality > av-specs.json > live). Il legacy "torrentio" è già
  // normalizzato a "justwatch" a livello modulo: nessun fetch Torrentio qui.
  // Niente getExternalIds: la qualità JW si risolve per tmdbId, senza
  // network extra per l'IMDb ID.
  if (tmdbId) {
    try {
      const jw = await getJWTitleQualityResult(
        tmdbId,
        type === "movie" ? "MOVIE" : "SHOW",
        searchTitle,
        region || "IT",
        signal
      )
      if (jw.quality) {
        // Qualità accertata → resolved con TTL pieno.
        return store({ quality: jw.quality, status: "resolved", source: "justwatch", formats: jw.formats })
      }
      // ok=false (breaker aperto o trasporto fallito) = incertezza, NON miss:
      // error effimero. Solo ok=true con quality null è esito negativo accertato.
      if (!jw.ok) {
        return store({
          quality: null,
          status: signal?.aborted ? "timeout" : "error",
          source: "justwatch",
        })
      }
      return store({ quality: null, status: "resolved", source: "justwatch", formats: jw.formats })
    } catch (err) {
      return store({ quality: null, status: isQualityTimeout(err) ? "timeout" : "error", source: "justwatch" })
    }
  }

  return store({ quality: null, status: "resolved", source: "justwatch" })
}

export function __resetStreamQualityCache() {
  qualityCache.clear()
}
