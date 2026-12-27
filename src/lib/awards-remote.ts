/**
 * Server-only remote snapshot of awards and IMDb Top 250 (repo
 * `pictorium-awards-database`, refreshed weekly by a GitHub Action). Same
 * pattern as `av-specs-remote.ts`: fetched in the background (a lookup never
 * waits for the network), conditional (ETag), fail-closed (bad status, size,
 * JSON or schema, or a suspicious shrink keep the previous data).
 *
 * Awards are ADDITIVE over the lists bundled in `award-ids.ts`: the client
 * preview merges the same bundled lists on its own, so a remote removal would
 * make editor and poster disagree. Corrections ship with the app.
 *
 * Env: `PICTORIUM_AWARDS_URL` (`off` disables), `PICTORIUM_AWARDS_REFRESH_HOURS`
 * (default 24, 0 = once per process).
 */
import { BUNDLED_AWARD_COUNT, lookupAwardIds, sortAwards, type AwardCanonicalName, type AwardIdLookup } from "@/lib/award-ids"

const DEFAULT_REMOTE_URL = "https://raw.githubusercontent.com/Eful97/pictorium-awards-database/main/awards.json"
const REMOTE_URL = (process.env.PICTORIUM_AWARDS_URL ?? "").trim() || DEFAULT_REMOTE_URL
const REMOTE_DISABLED = REMOTE_URL.toLowerCase() === "off"
const configuredHours = Number(process.env.PICTORIUM_AWARDS_REFRESH_HOURS?.trim() || "24")
const REFRESH_HOURS = Number.isFinite(configuredHours) && configuredHours >= 0 ? configuredHours : 24
const REFRESH_MS = REFRESH_HOURS === 0 ? Number.POSITIVE_INFINITY : REFRESH_HOURS * 60 * 60 * 1000
const RETRY_MS = 5 * 60 * 1000
const FETCH_TIMEOUT_MS = 5000
const MAX_BYTES = 2 * 1024 * 1024
/** The first published snapshot holds over 3,200 facts: far fewer means a broken file. */
const MIN_REMOTE_FACTS = 1000
const MIN_REMOTE_RATIO = 0.75
const IMDB_ID = /^tt\d{7,8}$/

const ORGS = {
  movie: ["Oscar", "Cannes", "Venezia", "BAFTA", "Golden Globe", "David"],
  tv: ["Emmy", "Golden Globe"],
} as const satisfies Record<string, readonly AwardCanonicalName[]>

interface Snapshot {
  awards: ReadonlyMap<string, AwardIdLookup>
  facts: number
  top250: readonly string[]
  generatedAt: string
}

let remote: Snapshot | null = null
let loadedAt = 0
let lastAttemptAt = 0
let inFlight = false
let etag: string | null = null

/** Null unless the whole document has the expected shape. */
function parseSnapshot(raw: unknown): Snapshot | null {
  const doc = raw as { version?: unknown; generatedAt?: unknown; awards?: Record<string, Record<string, { win?: unknown; nom?: unknown } | undefined> | undefined>; top250?: unknown } | null
  if (doc?.version !== 1 || typeof doc.generatedAt !== "string" || !Number.isFinite(Date.parse(doc.generatedAt))) return null
  const top250 = doc.top250
  if (!Array.isArray(top250) || top250.length !== 250 || new Set(top250).size !== 250
    || !top250.every((id) => typeof id === "string" && IMDB_ID.test(id))) return null
  const awards = new Map<string, AwardIdLookup>()
  let facts = 0
  for (const media of ["movie", "tv"] as const) {
    for (const org of ORGS[media]) {
      const lists = doc.awards?.[media]?.[org]
      for (const [ids, field] of [[lists?.win, "wins"], [lists?.nom, "noms"]] as const) {
        if (!Array.isArray(ids)) return null
        for (const id of ids) {
          if (!Number.isInteger(id) || id <= 0) return null
          const key = `${media}:${id}`
          const entry = awards.get(key) ?? { wins: [], noms: [] }
          entry[field].push(org)
          awards.set(key, entry)
          facts++
        }
      }
    }
  }
  return facts >= MIN_REMOTE_FACTS ? { awards, facts, top250, generatedAt: doc.generatedAt } : null
}

async function fetchRemote(): Promise<boolean> {
  try {
    const response = await fetch(REMOTE_URL, {
      headers: etag ? { "If-None-Match": etag } : {},
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (response.status === 304 && remote) {
      loadedAt = Date.now()
      return true
    }
    if (!response.ok) return false
    if (Number(response.headers.get("content-length")) > MAX_BYTES) return false
    const text = await response.text()
    if (text.length > MAX_BYTES) return false
    const snapshot = parseSnapshot(JSON.parse(text))
    if (!snapshot || (remote && snapshot.facts < remote.facts * MIN_REMOTE_RATIO)) return false
    remote = snapshot
    loadedAt = Date.now()
    etag = response.headers.get("etag")
    return true
  } catch {
    return false
  }
}

function maybeRefresh(): void {
  if (REMOTE_DISABLED || inFlight) return
  const now = Date.now()
  if (remote && now - loadedAt < REFRESH_MS) return
  if (now - lastAttemptAt < RETRY_MS) return
  lastAttemptAt = now
  inFlight = true
  void fetchRemote().finally(() => { inFlight = false })
}

/** Bundled lists plus whatever the remote snapshot adds. A win hides the nomination of the same award. */
export function lookupAwardsServer(tmdbId: number, mediaType: "movie" | "tv"): AwardIdLookup {
  maybeRefresh()
  const bundled = lookupAwardIds(tmdbId, mediaType)
  const extra = remote?.awards.get(`${mediaType}:${tmdbId}`)
  if (!extra) return bundled
  const wins = [...new Set([...bundled.wins, ...extra.wins])]
  const noms = [...new Set([...bundled.noms, ...extra.noms])].filter((org) => !wins.includes(org))
  return { wins: sortAwards(wins), noms: sortAwards(noms) }
}

/** IMDb Top 250 in chart order, or null until a snapshot is loaded. */
export function remoteTop250(): readonly string[] | null {
  maybeRefresh()
  return remote?.top250 ?? null
}

/** Provenance for /api/health; only schedules the background refresh. */
export function awardsRuntimeInfo() {
  maybeRefresh()
  return {
    enabled: !REMOTE_DISABLED,
    source: remote ? ("remote" as const) : ("bundled" as const),
    refreshedAt: remote ? new Date(loadedAt).toISOString() : null,
    refreshHours: REFRESH_HOURS,
    recordCount: remote?.facts ?? BUNDLED_AWARD_COUNT,
    snapshotDate: remote?.generatedAt.slice(0, 10) ?? null,
  }
}

/** Refresh now and report whether the snapshot is current. */
export async function refreshAwardsNow(): Promise<boolean> {
  if (REMOTE_DISABLED) return false
  lastAttemptAt = Date.now()
  return fetchRemote()
}
