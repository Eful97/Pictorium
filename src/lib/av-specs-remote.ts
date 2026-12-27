/**
 * Server-only AV specs resolver: remote snapshot over the bundled seed.
 *
 * `src/data/av-specs.json` (see `av-specs.ts`) is the bundled SEED. At runtime
 * the same-shaped JSON is fetched from GitHub every 24 h and its entries win
 * over the seed per imdb id; ids absent remotely still resolve from the seed.
 * The refresh is fire-and-forget (a lookup never waits for the network) and
 * fail-closed (bad status, size, JSON or too few valid entries keep the
 * previous index). Same pattern as `anime-filler.ts`.
 *
 * Env: `PICTORIUM_AV_SPECS_URL` (`off` disables), `PICTORIUM_AV_SPECS_REFRESH_HOURS`
 * (0 = once per process). Import from server code only: the client keeps the
 * bundled seed through `lookupAVSpecs`.
 */
import { createHash } from "node:crypto"
import avSpecsData from "@/data/av-specs.json"
import { isVideoFormat, type AVSpecEntry, type VideoFormat } from "@/lib/av-specs"

const seed = new Map<string, AVSpecEntry>(Object.entries(avSpecsData as Record<string, AVSpecEntry>))

/** Bundled seed only (no remote overlay): offline fallback and tests. */
export function lookupBundledAVSpecs(id: string | null | undefined): AVSpecEntry | null {
  return id ? (seed.get(id.trim()) ?? null) : null
}

const DEFAULT_REMOTE_URL = "https://raw.githubusercontent.com/Eful97/pictorium-quality-database/main/av-specs.json"
const configuredUrl = (process.env.PICTORIUM_AV_SPECS_URL ?? "").trim()
const REMOTE_URL = configuredUrl === "" ? DEFAULT_REMOTE_URL : configuredUrl
const REMOTE_DISABLED = REMOTE_URL.toLowerCase() === "off"
const configuredHours = Number(process.env.PICTORIUM_AV_SPECS_REFRESH_HOURS?.trim() || "24")
const REFRESH_HOURS = Number.isFinite(configuredHours) && configuredHours >= 0 ? configuredHours : 24
const REFRESH_MS = REFRESH_HOURS === 0 ? Number.POSITIVE_INFINITY : REFRESH_HOURS * 60 * 60 * 1000
const RETRY_MS = 5 * 60 * 1000
const FETCH_TIMEOUT_MS = 5000
const MAX_BYTES = 5 * 1024 * 1024
const MIN_REMOTE_ENTRIES = 100
/** A refresh smaller than this share of the active data (remote, else seed) is rejected. */
const MIN_REMOTE_RATIO = 0.75
const QUALITIES: ReadonlySet<string> = new Set(["4K", "FHD", "HD", "SD"])
const IMDB_ID = /^tt\d+$/

let remote: ReadonlyMap<string, AVSpecEntry> | null = null
let loadedAt = 0
let lastAttemptAt = 0
let inFlight = false
let etag: string | null = null
let epoch: string | null = null
let prevEpoch: string | null = null
/** Per-type title counts published in the DB repo README stats block (null until read). */
let typeCounts: { movies: number; series: number } | null = null

function parseEntry(raw: unknown): AVSpecEntry | null {
  if (!raw || typeof raw !== "object") return null
  const { quality, formats } = raw as { quality?: unknown; formats?: unknown }
  const q = typeof quality === "string" && QUALITIES.has(quality) ? (quality as AVSpecEntry["quality"]) : undefined
  const f = Array.isArray(formats) ? (formats.filter((x) => typeof x === "string" && isVideoFormat(x)) as VideoFormat[]) : undefined
  if (!q && (!f || f.length === 0)) return null
  return { ...(q ? { quality: q } : {}), ...(f && f.length > 0 ? { formats: f } : {}) }
}

function parseSnapshot(parsed: unknown): Map<string, AVSpecEntry> | null {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
  const map = new Map<string, AVSpecEntry>()
  for (const [id, raw] of Object.entries(parsed as Record<string, unknown>)) {
    if (!IMDB_ID.test(id)) continue
    const entry = parseEntry(raw)
    if (entry) map.set(id, entry)
  }
  return map.size >= MIN_REMOTE_ENTRIES ? map : null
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
    const map = parseSnapshot(JSON.parse(text))
    if (!map) return false
    if (map.size < (remote?.size ?? seed.size) * MIN_REMOTE_RATIO) return false
    remote = map
    const nextEpoch = createHash("sha1").update(text).digest("hex").slice(0, 8)
    if (epoch && epoch !== nextEpoch) prevEpoch = epoch
    epoch = nextEpoch
    loadedAt = Date.now()
    etag = response.headers.get("etag")
    return true
  } catch {
    return false
  }
}

/** Parse "### Movies / ### TV series" `- Total: N` lines from the README stats block. */
export function parseReadmeCounts(md: string): { movies: number; series: number } | null {
  const total = (heading: RegExp) => {
    const m = md.match(new RegExp(heading.source + "[^#]*?-\\s*Total:\\s*(\\d+)", "i"))
    return m ? Number(m[1]) : null
  }
  const movies = total(/###\s*Movies/)
  const series = total(/###\s*TV series/)
  return movies !== null && series !== null ? { movies, series } : null
}

async function fetchTypeCounts(): Promise<void> {
  try {
    const response = await fetch(new URL("README.md", REMOTE_URL), {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    })
    if (!response.ok) return
    const text = await response.text()
    if (text.length > MAX_BYTES) return
    typeCounts = parseReadmeCounts(text) ?? typeCounts
  } catch {
    /* fail-open: keep previous counts */
  }
}

function maybeRefresh(): void {
  if (REMOTE_DISABLED || inFlight) return
  const now = Date.now()
  if (remote && now - loadedAt < REFRESH_MS) return
  if (now - lastAttemptAt < RETRY_MS) return
  lastAttemptAt = now
  inFlight = true
  void fetchRemote().then((ok) => (ok ? fetchTypeCounts() : undefined)).finally(() => {
    inFlight = false
  })
}

/** Remote entry when loaded, else the bundled seed; null when neither knows the id. */
export function lookupAVSpecsServer(id: string | null | undefined): AVSpecEntry | null {
  maybeRefresh()
  if (!id) return null
  return remote?.get(id.trim()) ?? lookupBundledAVSpecs(id)
}

/**
 * Content hash of the loaded remote snapshot (null before the first load).
 * Goes into the poster cache key so a data update is not served from posters
 * rendered with the old data, like the filler snapshot epoch.
 */
export function avSpecsEpoch(): string | null {
  return epoch
}

/**
 * Epoch of the snapshot this process held before the current one (null when
 * the data never changed since the first load). The poster route reads the
 * posters of that epoch as stale-while-revalidate while the new key warms up.
 */
export function avSpecsPrevEpoch(): string | null {
  return prevEpoch
}

export interface AVSpecsRuntimeInfo {
  enabled: boolean
  source: "remote" | "bundled"
  refreshedAt: string | null
  refreshHours: number
  recordCount: number
  /** Titles per type from the DB repo README; null when not read yet. */
  movieCount: number | null
  seriesCount: number | null
}

/** Quality DB provenance for the status page; only schedules the background refresh. */
export function avSpecsRuntimeInfo(): AVSpecsRuntimeInfo {
  maybeRefresh()
  return {
    enabled: !REMOTE_DISABLED,
    source: remote ? "remote" : "bundled",
    refreshedAt: remote ? new Date(loadedAt).toISOString() : null,
    refreshHours: REFRESH_HOURS,
    recordCount: remote?.size ?? seed.size,
    movieCount: typeCounts?.movies ?? null,
    seriesCount: typeCounts?.series ?? null,
  }
}

/** Test/admin hook: refresh now and report whether the snapshot is current. */
export async function refreshAVSpecsNow(): Promise<boolean> {
  if (REMOTE_DISABLED) return false
  lastAttemptAt = Date.now()
  return fetchRemote()
}

/** Test hook: drop remote state. */
export function __resetAVSpecsRemoteForTests(): void {
  remote = null
  loadedAt = 0
  lastAttemptAt = 0
  inFlight = false
  etag = null
  epoch = null
  prevEpoch = null
  typeCounts = null
}
