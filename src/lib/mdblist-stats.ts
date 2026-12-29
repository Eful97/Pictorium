// Process-local counters with fixed dimensions. HTTP attempts include errors
// and public list fallbacks. Cache hits cover raw ratings and MDBList lists.
const requests = {
  ratingGet: 0,
  ratingBatch: 0,
  listItems: 0,
  listBrowse: 0,
  publicList: 0,
}
const cacheHits = { ram: 0, kv: 0, disk: 0 }
let batchTitles = 0
const prefill = { populated: 0, usedByPosters: 0 }

// Keep provenance on in-process values only. Aliases and derived ratings
// share the same marker, without retaining cache keys or changing payloads.
const prefillUsage = new WeakMap<object, { used: boolean }>()

export function recordMdbPrefill(value: object): void {
  prefillUsage.set(value, { used: false })
  prefill.populated++
}

export function inheritMdbPrefill<T extends object>(from: object, to: T): T {
  const usage = prefillUsage.get(from)
  if (usage) prefillUsage.set(to, usage)
  return to
}

export function recordMdbPrefillPosterUse(value: object): void {
  const usage = prefillUsage.get(value)
  if (!usage || usage.used) return
  usage.used = true
  prefill.usedByPosters++
}

export function recordMdbRequest(kind: keyof typeof requests, titles = 0): void {
  requests[kind]++
  batchTitles += titles
}

export function recordMdbCacheHit(source: keyof typeof cacheHits): void {
  cacheHits[source]++
}

export function getMdbStats() {
  return {
    scope: "process" as const,
    requests: { ...requests },
    batchTitles,
    cacheHits: { ...cacheHits },
    prefill: { ...prefill },
  }
}
