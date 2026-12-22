import fsp from "node:fs/promises"
import path from "node:path"

/**
 * In-memory index of a flat directory of `.bin` cache files, with a byte cap:
 * least-recently-used files go first. Shared by the poster and artwork disk
 * caches. `atime` carries the last use (set explicitly on hits, so `noatime`
 * mounts work too).
 */
export function createDiskLruIndex(maxBytes: number) {
  let index: Map<string, { size: number; usedAt: number }> | null = null
  let loading: Promise<void> | null = null
  let totalBytes = 0

  return {
    /** Forget everything in memory (the files are the caller's business). */
    reset(): void {
      index = null
      totalBytes = 0
    },
    async ensure(dir: string): Promise<void> {
      if (index) return
      loading ??= (async () => {
        const next = new Map<string, { size: number; usedAt: number }>()
        let bytes = 0
        await fsp.mkdir(dir, { recursive: true })
        for (const name of await fsp.readdir(dir)) {
          if (!name.endsWith(".bin")) continue
          const st = await fsp.stat(path.join(dir, name)).catch(() => null)
          if (!st) continue
          next.set(name, { size: st.size, usedAt: Math.max(st.atimeMs, st.mtimeMs) })
          bytes += st.size
        }
        index = next
        totalBytes = bytes
      })().finally(() => { loading = null })
      await loading
    },
    track(name: string, size: number): void {
      if (!index) return
      const prev = index.get(name)
      if (prev) totalBytes -= prev.size
      index.set(name, { size, usedAt: Date.now() })
      totalBytes += size
    },
    touch(name: string, usedAt: number): void {
      const entry = index?.get(name)
      if (entry) entry.usedAt = usedAt
    },
    forget(name: string): void {
      const prev = index?.get(name)
      if (prev) { totalBytes -= prev.size; index!.delete(name) }
    },
    async evictIfNeeded(dir: string): Promise<void> {
      if (!index || totalBytes <= maxBytes) return
      // ponytail: full sort on overflow only, O(n log n) on a few thousand files.
      const target = maxBytes * 0.9
      for (const [name, e] of [...index].sort((a, b) => a[1].usedAt - b[1].usedAt)) {
        if (totalBytes <= target || !index) break
        // A concurrent eviction (or wipe) may already have dropped it.
        if (!index.delete(name)) continue
        totalBytes -= e.size
        await fsp.unlink(path.join(dir, name)).catch(() => {})
      }
    },
  }
}
