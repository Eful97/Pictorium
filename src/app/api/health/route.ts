import fsp from "node:fs/promises"
import path from "node:path"
import { NextResponse } from "next/server"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { DATA_DIR } from "@/lib/data-dir"
import { getAll, getStorageMode } from "@/lib/store"
import { isPosterMapping } from "@/lib/types"
import { getStorageBackend } from "@/lib/kv"
import { checkTmdbEndpoint, resolveUserApiKeys } from "@/lib/tmdb"
import { getJWRankings } from "@/lib/justwatch"
import { getTop10 } from "@/lib/flixpatrol"
import { extractUserParam, getScopedUserId, checkUserAuth, userDir } from "@/lib/user-auth"
import { ownFillerMapInfo, ownFillerRuntimeInfo } from "@/lib/anime-filler"
import { avSpecsRuntimeInfo } from "@/lib/av-specs-remote"
import { awardsRuntimeInfo } from "@/lib/awards-remote"
import { theatricalRuntimeInfo } from "@/lib/theatrical-remote"
import { resolveEpisodeRatingsProvider, voteFallbackCount } from "@/lib/episode-ratings-provider"
import { traktRatingsRuntimeInfo } from "@/lib/trakt-imdb-ratings"
import { imdbDatasetBuiltAt } from "@/lib/imdb-ratings-db"

// Fix L15: i campi streaming devono testare DAVVERO JustWatch e FlixPatrol
// (prima testavano due endpoint TMDB, fuorviante). I probe girano solo con
// una chiave TMDB presente: senza, la status page mostra già "chiave mancante"
// e i test restano veloci (niente rete).
const PROBE_TIMEOUT_MS = 4000

async function withTimeout<T>(run: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("probe timeout")), PROBE_TIMEOUT_MS)
  })
  try {
    return await Promise.race([run(), timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function probeJustWatch(): Promise<{ ok: boolean; status: number; time: number }> {
  const start = Date.now()
  try {
    // Cache condivisa 30min: i probe successivi sono istantanei.
    await withTimeout(() => getJWRankings("MOVIE", "IT", 1))
    return { ok: true, status: 200, time: Date.now() - start }
  } catch {
    return { ok: false, status: 0, time: Date.now() - start }
  }
}

async function probeFlixPatrol(): Promise<{ ok: boolean; status: number; time: number }> {
  const start = Date.now()
  try {
    // Cache disco+memoria 4h: i probe successivi non toccano la rete.
    await withTimeout(() => getTop10("netflix", "italy", undefined, { enrich: false }))
    return { ok: true, status: 200, time: Date.now() - start }
  } catch {
    return { ok: false, status: 0, time: Date.now() - start }
  }
}

async function fileExists(file: string): Promise<boolean> {
  try {
    await fsp.access(file)
    return true
  } catch {
    return false
  }
}

async function canRead(file: string): Promise<boolean> {
  try {
    await fsp.readFile(file, "utf-8")
    return true
  } catch {
    return false
  }
}

async function canWriteDir(dir: string): Promise<boolean> {
  const probe = path.join(dir, `.pictorium-healthcheck-${Date.now()}`)
  try {
    await fsp.writeFile(probe, "ok")
    await fsp.unlink(probe)
    return true
  } catch {
    return false
  }
}

export async function GET(request: Request) {
  // D1: probe di liveness per Docker/entrypoint (`?probe=1`) — 200 senza
  // chiave e senza probe upstream. Prima /api/health senza x-api-key
  // rispondeva sempre 503: HEALTHCHECK restava unhealthy (restart loop) e
  // l'entrypoint non superava mai il gate di boot (self-warmup mai avviato).
  // Fuori dal rate-limit di proposito: la liveness non deve dipendere dal
  // traffico. Zero I/O: processo che risponde = vivo.
  if (new URL(request.url).searchParams.get("probe") === "1") {
    return NextResponse.json({ status: "alive", timestamp: new Date().toISOString() }, { status: 200 })
  }

  const rl = await rateLimit(rateLimitKey(request), "default")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)

  const rawUser = extractUserParam(request)
  // Anti-oracle (v1.23.0): ?u=<uuid> senza credenziale dello spazio veniva
  // usato per testare le chiavi TMDB private altrui e contarne i mapping.
  // Il namespace vale solo con auth verificata, altrimenti stato globale.
  const claimedUser = getScopedUserId(rawUser)
  const scopedUserId = claimedUser && (await checkUserAuth(request, claimedUser)) ? claimedUser : null

  // Risolve la chiave da header x-api-key, namespace utente (?u= o /u/), o fallback d'istanza.
  // Il namespace vale solo se autenticato (scopedUserId sopra): passare
  // l'override esplicito impedisce a resolveRouteApiKey di ri-derivare ?u=
  // da sola e testare chiavi private altrui (anti-oracle).
  const apiKey = (await resolveUserApiKeys(request, scopedUserId)).tmdb.key || ""

  const [tmdbTrending, tmdbSearch, tmdbPopular, externalIds] = apiKey
    ? await Promise.all([
        checkTmdbEndpoint("/trending/all/week", apiKey),
        checkTmdbEndpoint("/search/multi?query=test", apiKey),
        checkTmdbEndpoint("/movie/popular", apiKey),
        checkTmdbEndpoint("/movie/550/external_ids", apiKey),
      ])
    : [
        { ok: false, status: 401, time: 0 },
        { ok: false, status: 401, time: 0 },
        { ok: false, status: 401, time: 0 },
        { ok: false, status: 401, time: 0 },
      ]

  // In parallelo: ciascuna sonda ha 4 s di budget, in fila sommerebbero le attese.
  const [justwatch, flixpatrol] = apiKey
    ? await Promise.all([probeJustWatch(), probeFlixPatrol()])
    : [
        { ok: false, status: 401, time: 0 },
        { ok: false, status: 401, time: 0 },
      ]

  const targetDir = scopedUserId ? userDir(scopedUserId) : DATA_DIR
  const mappingsFile = path.join(targetDir, "mappings.json")
  const defaultsFile = path.join(targetDir, "defaults.json")

  if (!scopedUserId) {
    await fsp.mkdir(DATA_DIR, { recursive: true }).catch(() => {})
  }

  const mappings = (await getAll(scopedUserId).catch(() => [])).filter(isPosterMapping)
  const lastMappingUpdatedAt = mappings
    .map((m) => m.updatedAt)
    .filter(Boolean)
    .sort()
    .at(-1) ?? null

  const storageMode = getStorageMode()
  const dirToCheck = (await fileExists(targetDir)) ? targetDir : DATA_DIR

  const storage = {
    mode: storageMode,
    // Diagnostica: quale backend KV è attivo ("redis" nativo, "upstash" REST, null = file).
    // `mode` resta il contratto ("kv" | "file"): Redis conta come "kv".
    storageBackend: getStorageBackend(),
    // dataDir NON esposto: rivelerebbe il path assoluto del filesystem (info leak)
    dataDirExists: storageMode === "file" ? await fileExists(targetDir) : null,
    dataDirWritable: storageMode === "file" ? await canWriteDir(dirToCheck) : null,
    mappingsFileExists: storageMode === "file" ? await fileExists(mappingsFile) : null,
    dataFileExists: storageMode === "file" ? await fileExists(mappingsFile) : null,
    mappingsReadable: storageMode === "file" ? await canRead(mappingsFile) : null,
    mappingsWritable: storageMode === "file" ? await canWriteDir(dirToCheck) : null,
    defaultsFileExists: storageMode === "file" ? await fileExists(defaultsFile) : null,
    defaultsReadable: storageMode === "file" ? await canRead(defaultsFile) : null,
    defaultsWritable: storageMode === "file" ? await canWriteDir(dirToCheck) : null,
    mappingCount: mappings.length,
    mappingsCount: mappings.length,
    lastMappingUpdatedAt,
  }

  // Anime filler own DB provenance (additive diagnostics): last successful
  // remote load, source and snapshot metadata. The helpers are fail-open and
  // only schedule the existing background refresh, so this never adds a
  // network wait; a disabled/unreachable remote stays source "bundled" with
  // refreshedAt null.
  const filler = (() => {
    try {
      const runtime = ownFillerRuntimeInfo()
      const info = ownFillerMapInfo()
      return {
        enabled: runtime.enabled,
        source: runtime.source,
        refreshedAt: runtime.refreshedAt,
        refreshHours: runtime.refreshHours,
        revision: info.revision,
        snapshotDate: info.snapshotDate,
        recordCount: info.recordCount,
      }
    } catch {
      return {
        enabled: false,
        source: "bundled" as const,
        refreshedAt: null,
        refreshHours: 24,
        revision: null,
        snapshotDate: null,
        recordCount: 0,
      }
    }
  })()

  // Quality (AV specs) DB provenance, same fail-open contract as `filler`.
  const quality = (() => {
    try {
      return avSpecsRuntimeInfo()
    } catch {
      return { enabled: false, source: "bundled" as const, refreshedAt: null, refreshHours: 24, recordCount: 0, movieCount: null, seriesCount: null }
    }
  })()

  // Theatrical (in theaters / upcoming) DB provenance, same fail-open contract.
  const theatrical = (() => {
    try {
      return theatricalRuntimeInfo()
    } catch {
      return { enabled: false, source: "bundled" as const, refreshedAt: null, refreshHours: 6, recordCount: 0, snapshotDate: null, active: false, inTheatersCount: null, upcomingCount: null, incompleteRegions: [] }
    }
  })()

  // Episode ★ diagnostics: counters only, no ids, keys or paths.
  const episodeRatings = (() => {
    try {
      return { provider: resolveEpisodeRatingsProvider().provider, trakt: traktRatingsRuntimeInfo(), fallbacks: voteFallbackCount(), imdbIndexBuiltAt: imdbDatasetBuiltAt() }
    } catch {
      return undefined
    }
  })()

  const health = {
    status: tmdbTrending.ok && tmdbSearch.ok ? "healthy" : "degraded",
    timestamp: new Date().toISOString(),
    tmdb: { apiKey: !!apiKey, trending: tmdbTrending, search: tmdbSearch, popular: tmdbPopular, externalIds },
    // Nessun dettaglio di runtime (versioni, platform, NODE_ENV): rivelerli
    // aiuterebbe a bersagliare CVE note. L'endpoint dice solo se l'istanza
    // risponde e se le dipendenze esterne sono raggiungibili.
    streaming: { justwatch, flixpatrol },
    storage,
    filler,
    quality,
    theatrical,
    awards: awardsRuntimeInfo(),
    episodeRatings,
  }

  const storageOk = storageMode === "kv" || storage.dataDirWritable || storage.mappingCount === 0
  const statusCode = tmdbTrending.ok && tmdbSearch.ok && storageOk ? 200 : 503
  return NextResponse.json(health, { status: statusCode })
}
