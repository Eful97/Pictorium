/**
 * IMDb ratings from IMDb's own non-commercial datasets: every instance
 * downloads them itself (nothing is redistributed).
 *
 * Lookups are synchronous and never wait on the network: the index is read from
 * disk on first use and refreshed in the background daily at 03:00 UTC (IMDb
 * republishes shortly after midnight), or on the first lookup of an instance
 * whose file predates that time. Fail-open to `null` (callers keep their
 * previous source). On Vercel there is no runtime
 * download: the file built by `scripts/build-imdb-index.mjs` ships with the
 * deployment.
 *
 * Env: `PICTORIUM_IMDB_DATASETS_URL` (origin override; `off` disables).
 * Server code only.
 */
import { readFileSync, statSync } from "node:fs"
import fsp from "node:fs/promises"
import path from "node:path"
import { atomicWriteFile } from "@/lib/atomic-write"
import { DATA_DIR } from "@/lib/data-dir"
import { downloadImdbIndex, loadImdbIndex } from "@/lib/imdb-index.mjs"
import { createLogger } from "@/lib/logger"

const log = createLogger("imdb-ratings-db")

const DEFAULT_BASE_URL = "https://datasets.imdbws.com"
const DAY_MS = 24 * 60 * 60 * 1000
const REFRESH_UTC_HOUR = 3
const RETRY_MS = 60 * 60 * 1000
const FILE_NAME = "imdb-ratings.bin"

type ImdbIndex = ReturnType<typeof loadImdbIndex>

let index: ImdbIndex | null = null
let loadedFromDisk = false
let builtAt = 0
let lastAttemptAt = 0
let inFlight = false
let timer: NodeJS.Timeout | null = null

function baseUrl(): string | null {
  const raw = (process.env.PICTORIUM_IMDB_DATASETS_URL ?? "").trim()
  if (raw.toLowerCase() === "off") return null
  return (raw || DEFAULT_BASE_URL).replace(/\/+$/, "")
}

function filePath(): string {
  return process.env.VERCEL ? path.join(process.cwd(), "data", FILE_NAME) : path.join(DATA_DIR, FILE_NAME)
}

/** Most recent daily refresh time at or before `now`. */
export function lastRefreshSlot(now: number): number {
  const offset = REFRESH_UTC_HOUR * 60 * 60 * 1000
  return Math.floor((now - offset) / DAY_MS) * DAY_MS + offset
}

/** Refresh on time even without traffic; armed by the first lookup. */
function scheduleNext(): void {
  const now = Date.now()
  timer = setTimeout(() => {
    timer = null
    current()
  }, lastRefreshSlot(now) + DAY_MS - now)
  timer.unref()
}

function loadFromDisk(): void {
  loadedFromDisk = true
  try {
    const file = filePath()
    index = loadImdbIndex(readFileSync(file))
    builtAt = statSync(file).mtimeMs
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
      log.warn("IMDb index unreadable", { error: e instanceof Error ? e.message : String(e) })
    }
  }
}

async function refresh(url: string): Promise<void> {
  try {
    const buffer = await downloadImdbIndex(url)
    index = loadImdbIndex(buffer)
    builtAt = Date.now()
    log.info("IMDb ratings updated", { titles: index.titleCount })
    try {
      await fsp.mkdir(DATA_DIR, { recursive: true })
      await atomicWriteFile(filePath(), buffer, { renameRetry: { attempts: 5 } })
    } catch (e) {
      // Read-only data dir: keep serving from memory.
      log.warn("IMDb index not persisted", { error: e instanceof Error ? e.message : String(e) })
    }
  } catch (e) {
    log.warn("IMDb datasets download failed", { error: e instanceof Error ? e.message : String(e) })
  } finally {
    inFlight = false
  }
}

function current(): ImdbIndex | null {
  const url = baseUrl()
  if (!url) return null
  if (!loadedFromDisk) loadFromDisk()
  if (process.env.VERCEL) return index
  if (!timer) scheduleNext()
  const now = Date.now()
  if (!inFlight && builtAt < lastRefreshSlot(now) && now - lastAttemptAt >= RETRY_MS) {
    inFlight = true
    lastAttemptAt = now
    void refresh(url)
  }
  return index
}

/** Build time of the loaded index (ISO), null when none. No side effects. */
export function imdbDatasetBuiltAt(): string | null {
  return index && builtAt ? new Date(builtAt).toISOString() : null
}

/** True once an index is available (also starts the background refresh). */
export function isImdbDatasetReady(): boolean {
  return current() !== null
}

export function imdbDatasetRating(imdbId: string | null | undefined): number | null {
  return imdbId ? (current()?.rating(imdbId) ?? null) : null
}

export function imdbDatasetVotes(imdbId: string | null | undefined): number | null {
  return imdbId ? (current()?.votes(imdbId) ?? null) : null
}

/** Rated episodes of a series keyed `"<season>:<episode>"`; empty when unknown. */
export function imdbDatasetEpisodes(imdbId: string | null | undefined): Map<string, number> {
  return (imdbId ? current()?.episodes(imdbId) : null) ?? new Map()
}
