/**
 * Server-only remote snapshot of "in theaters / upcoming, not yet digital"
 * movies, per region (repo `pictorium-theatrical-database`, refreshed daily by
 * a GitHub Action from TMDB). Same pattern as `av-specs-remote.ts`: fetched in
 * the background (a lookup never waits for the network), conditional (ETag),
 * fail-closed (bad status, size, JSON, schema or a suspicious shrink keep the
 * previous snapshot). No bundled seed: without a usable snapshot the callers
 * fall back to the live TMDB/JustWatch detection.
 *
 * A snapshot older than `STALE_MS` (the daily run stopped) is ignored, so a
 * dead Action can never freeze "Al cinema" badges forever.
 *
 * Env: `PICTORIUM_THEATRICAL_URL` (`off` disables),
 * `PICTORIUM_THEATRICAL_REFRESH_HOURS` (default 6, 0 = once per process).
 */

export type TheatricalPhaseName = "inTheaters" | "upcoming"

export interface TheatricalEntry {
  phase: TheatricalPhaseName
  /** Regional theatrical date `YYYY-MM-DD` or null. */
  theatrical: string | null
  /** Regional digital date `YYYY-MM-DD` or null. */
  digital: string | null
}

export interface TheatricalLookup {
  /** True when a fresh snapshot covers the region completely: an absent entry then means "not pre-digital".
   *  False (with no entry) = unknown: use the live detection. */
  covered: boolean
  entry: TheatricalEntry | null
}

const DEFAULT_REMOTE_URL = "https://raw.githubusercontent.com/Eful97/pictorium-theatrical-database/main/theatrical.json"
const configuredUrl = (process.env.PICTORIUM_THEATRICAL_URL ?? "").trim()
const REMOTE_URL = configuredUrl === "" ? DEFAULT_REMOTE_URL : configuredUrl
const REMOTE_DISABLED = REMOTE_URL.toLowerCase() === "off"
const configuredHours = Number(process.env.PICTORIUM_THEATRICAL_REFRESH_HOURS?.trim() || "6")
const REFRESH_HOURS = Number.isFinite(configuredHours) && configuredHours >= 0 ? configuredHours : 6
const REFRESH_MS = REFRESH_HOURS === 0 ? Number.POSITIVE_INFINITY : REFRESH_HOURS * 60 * 60 * 1000
const RETRY_MS = 5 * 60 * 1000
const FETCH_TIMEOUT_MS = 5000
const MAX_BYTES = 5 * 1024 * 1024
const MIN_REMOTE_ENTRIES = 20
/** A refresh smaller than this share of the active snapshot is rejected. */
const MIN_REMOTE_RATIO = 0.5
/** Snapshot older than this (by its own `generatedAt`) is not trusted. */
const STALE_MS = 72 * 60 * 60 * 1000
const DAY = /^\d{4}-\d{2}-\d{2}$/
const REGION = /^[A-Z]{2}$/

interface Snapshot {
  generatedAt: string
  generatedMs: number
  regions: ReadonlyMap<string, ReadonlyMap<number, TheatricalEntry>>
  /** Regions whose discovery was truncated: an absent title there is unknown, not a negative. */
  incompleteRegions: ReadonlySet<string>
  total: number
  inTheaters: number
  upcoming: number
}

let remote: Snapshot | null = null
let loadedAt = 0
let lastAttemptAt = 0
let inFlight = false
let etag: string | null = null

const dayOrNull = (v: unknown): string | null => (typeof v === "string" && DAY.test(v) ? v : null)

function parseSnapshot(parsed: unknown): Snapshot | null {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
  const { version, generatedAt, regions, coverage } = parsed as {
    version?: unknown
    generatedAt?: unknown
    regions?: unknown
    coverage?: unknown
  }
  if (version !== 1 || typeof generatedAt !== "string") return null
  const generatedMs = Date.parse(generatedAt)
  if (!Number.isFinite(generatedMs)) return null
  if (!regions || typeof regions !== "object" || Array.isArray(regions)) return null
  const map = new Map<string, Map<number, TheatricalEntry>>()
  let total = 0
  let inTheaters = 0
  let upcoming = 0
  for (const [code, entries] of Object.entries(regions as Record<string, unknown>)) {
    if (!REGION.test(code) || !entries || typeof entries !== "object" || Array.isArray(entries)) continue
    const byId = new Map<number, TheatricalEntry>()
    for (const [idRaw, raw] of Object.entries(entries as Record<string, unknown>)) {
      const id = Number(idRaw)
      if (!Number.isInteger(id) || id <= 0 || !raw || typeof raw !== "object") continue
      const { phase, theatrical, digital } = raw as Record<string, unknown>
      if (phase !== "inTheaters" && phase !== "upcoming") continue
      byId.set(id, { phase, theatrical: dayOrNull(theatrical), digital: dayOrNull(digital) })
      total++
      if (phase === "inTheaters") inTheaters++
      else upcoming++
    }
    map.set(code, byId)
  }
  // Optional `coverage` (additive, version stays 1). Absent (older snapshots): nothing is known
  // about completeness and the previous behaviour stands. Present: a region counts as complete
  // only when it says `complete: true` without contradicting itself (`truncated: true`,
  // `errors > 0`); any malformed metadata, block included, never grants completeness.
  const incompleteRegions = new Set<string>()
  if (coverage !== undefined) {
    const block = coverage && typeof coverage === "object" && !Array.isArray(coverage) ? (coverage as Record<string, unknown>) : null
    for (const code of map.keys()) {
      const c = block?.[code]
      const ok =
        !!c && typeof c === "object" &&
        (c as Record<string, unknown>).complete === true &&
        (c as Record<string, unknown>).truncated !== true &&
        !(Number((c as Record<string, unknown>).errors) > 0)
      if (!ok) incompleteRegions.add(code)
    }
  }
  return total >= MIN_REMOTE_ENTRIES
    ? { generatedAt, generatedMs, regions: map, incompleteRegions, total, inTheaters, upcoming }
    : null
}

async function fetchRemote(): Promise<boolean> {
  try {
    const response = await fetch(REMOTE_URL, {
      headers: etag && remote ? { "if-none-match": etag } : { accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
      redirect: "follow",
    })
    if (response.status === 304 && remote) {
      loadedAt = Date.now()
      return true
    }
    if (!response.ok) return false
    const declared = Number(response.headers.get("content-length"))
    if (Number.isFinite(declared) && declared > MAX_BYTES) return false
    const text = await response.text()
    if (text.length > MAX_BYTES) return false
    const snap = parseSnapshot(JSON.parse(text))
    if (!snap) return false
    if (remote && snap.total < remote.total * MIN_REMOTE_RATIO) return false
    remote = snap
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
  void fetchRemote().finally(() => {
    inFlight = false
  })
}

function freshSnapshot(): Snapshot | null {
  return remote && Date.now() - remote.generatedMs < STALE_MS ? remote : null
}

/**
 * Entry for (tmdbId, region). `covered: false` = no usable snapshot for the
 * region (not loaded yet, stale, disabled, region not generated, or id absent
 * from an incomplete region): callers must use the live detection.
 */
export function lookupTheatrical(tmdbId: number, regionCode: string): TheatricalLookup {
  maybeRefresh()
  const snap = freshSnapshot()
  const code = regionCode.toUpperCase()
  const region = snap?.regions.get(code)
  if (!snap || !region) return { covered: false, entry: null }
  const entry = region.get(tmdbId) ?? null
  // Present = positive. Absent from a truncated region = unknown: live detection decides.
  if (!entry && snap.incompleteRegions.has(code)) return { covered: false, entry: null }
  return { covered: true, entry }
}

export interface TheatricalRuntimeInfo {
  enabled: boolean
  source: "remote" | "bundled"
  refreshedAt: string | null
  refreshHours: number
  recordCount: number
  /** `generatedAt` of the loaded snapshot (ISO), null before the first load. */
  snapshotDate: string | null
  /** True when a fresh snapshot is in use (false = live detection fallback). */
  active: boolean
  inTheatersCount: number | null
  upcomingCount: number | null
  /** Regions whose discovery was truncated: absent titles there go to the live detection. */
  incompleteRegions: string[]
}

/** Provenance for the status page; only schedules the background refresh. */
export function theatricalRuntimeInfo(): TheatricalRuntimeInfo {
  maybeRefresh()
  return {
    enabled: !REMOTE_DISABLED,
    source: remote ? "remote" : "bundled",
    refreshedAt: remote ? new Date(loadedAt).toISOString() : null,
    refreshHours: REFRESH_HOURS,
    recordCount: remote?.total ?? 0,
    snapshotDate: remote?.generatedAt ?? null,
    active: freshSnapshot() !== null,
    inTheatersCount: remote?.inTheaters ?? null,
    upcomingCount: remote?.upcoming ?? null,
    incompleteRegions: remote ? [...remote.incompleteRegions].sort() : [],
  }
}

/** Test/admin hook: refresh now and report whether the snapshot is current. */
export async function refreshTheatricalNow(): Promise<boolean> {
  if (REMOTE_DISABLED) return false
  lastAttemptAt = Date.now()
  return fetchRemote()
}

/** Test hook: drop remote state. */
export function __resetTheatricalRemoteForTests(): void {
  remote = null
  loadedAt = 0
  lastAttemptAt = 0
  inFlight = false
  etag = null
}
