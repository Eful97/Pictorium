/**
 * Disk cache of ORIGINAL artwork bytes (posters, backdrops, logos), under the
 * RAM layer of image-bytes-cache.ts: a poster that re-renders after its TTL, or
 * after a restart, no longer downloads its sources again.
 *
 * Only TMDB/TVDB artwork is stored: there a path always means the same image, so
 * a long life cannot serve stale art. User-supplied URLs (which can change
 * content) never reach the disk. Only real raster bytes are written, so an
 * error page answered with 200 cannot stick for weeks.
 *
 * On by default where the filesystem is real (not Vercel, not tests). Never in
 * Redis/KV: binaries would eat its memory. PICTORIUM_IMG_DISK_CACHE_MB (default
 * 512, 16–10240, 0 = off) bounds the directory, least-recently-used first out.
 */
import crypto from "node:crypto"
import fsp from "node:fs/promises"
import path from "node:path"
import { atomicWriteFile } from "@/lib/atomic-write"
import { IMAGE_DISK_CACHE_DIR } from "@/lib/data-dir"
import { createDiskLruIndex } from "@/lib/disk-lru-index"
import { envWithFallback } from "@/lib/env-compat"
import { createLogger } from "@/lib/logger"

const log = createLogger("image-disk-cache")

/** Age since download (mtime); reads only move atime. */
const MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000
const STABLE_HOSTS = new Set(["image.tmdb.org", "artworks.thetvdb.com"])

const MAX_MB = (() => {
  const raw = envWithFallback("IMG_DISK_CACHE_MB")
  const n = raw?.trim() ? Number(raw) : NaN
  return n === 0 || (n >= 16 && n <= 10240) ? n : 512
})()

let dir: string | null = MAX_MB === 0 || process.env.VERCEL || process.env.VITEST ? null : IMAGE_DISK_CACHE_DIR
let index = createDiskLruIndex(MAX_MB * 1024 * 1024)

function fileNameFor(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.protocol !== "https:" || !STABLE_HOSTS.has(u.hostname) || u.search) return null
  } catch {
    return null
  }
  return `${crypto.createHash("sha256").update(url).digest("hex").slice(0, 40)}.bin`
}

function isRaster(b: Buffer): boolean {
  return b.length >= 100 && (
    b.readUIntBE(0, 3) === 0xffd8ff // JPEG
    || b.readUInt32BE(0) === 0x89504e47 // PNG
    || (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP")
  )
}

async function read(d: string, name: string): Promise<Buffer | null> {
  const file = path.join(d, name)
  try {
    // One handle for age and bytes: both always describe the same file.
    const handle = await fsp.open(file, "r")
    let mtime: Date
    let bytes: Buffer | null = null
    try {
      mtime = (await handle.stat()).mtime
      if (Date.now() - mtime.getTime() <= MAX_AGE_MS) bytes = await handle.readFile()
    } finally {
      await handle.close()
    }
    if (!bytes) {
      index.forget(name)
      await fsp.unlink(file).catch(() => {})
      return null
    }
    if (!isRaster(bytes)) return null
    const now = new Date()
    void fsp.utimes(file, now, mtime).catch(() => {})
    index.touch(name, now.getTime())
    return bytes
  } catch {
    return null
  }
}

async function write(d: string, name: string, bytes: Buffer): Promise<void> {
  try {
    const lru = index
    await lru.ensure(d)
    await atomicWriteFile(path.join(d, name), bytes)
    lru.track(name, bytes.length)
    await lru.evictIfNeeded(d)
  } catch (e) {
    log.debug("artwork disk write failed", { error: String(e) })
  }
}

/** Disk hit, else `doFetch()` + fire-and-forget persist. Disk problems are plain misses. */
export function throughImageDisk(url: string, doFetch: () => Promise<Buffer>): Promise<Buffer> {
  const d = dir
  const name = d ? fileNameFor(url) : null
  if (!d || !name) return doFetch()
  return (async () => {
    const hit = await read(d, name)
    if (hit) return hit
    const bytes = await doFetch()
    if (isRaster(bytes)) void write(d, name, bytes)
    return bytes
  })()
}

/** Test-only: point the cache at a directory (null disables) and reset state. */
export function __setImageDiskCacheForTest(next: string | null, maxBytes = MAX_MB * 1024 * 1024): void {
  dir = next
  index = createDiskLruIndex(maxBytes)
}
