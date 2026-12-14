import { parseSashOrder, type SashBucket } from "@/lib/badge-priority"

// Rank-only stash: rank OFF remembers the exact order (rank position
// included) per edit target, so rank ON restores it without reshuffling the
// other categories. The award/extra master never touches it.
export const RANK_SASH_STASH_KEY = "pictorium_rank_sash_stash"
export const RANK_SASH_STASH_KEY_LANDSCAPE = "pictorium_rank_sash_stash:landscape"

// Extras master stash: OFF remembers exactly which NON-rank buckets were
// enabled (per edit target), so ON restores those categories without
// resurrecting ones the user had individually disabled. Never shares keys
// with the rank stash (the two masters stay independent).
export const EXTRA_SASH_STASH_KEY = "pictorium_extra_sash_stash"
export const EXTRA_SASH_STASH_KEY_LANDSCAPE = "pictorium_extra_sash_stash:landscape"

// Staged-mode stash (five-tab settings): in-memory per edit target, never
// localStorage and never a durable config write before the global Save.
// Standalone (mode undefined) keeps the legacy localStorage stash.
const stagedStash = new Map<string, SashBucket[]>()

export function stashSashOrder(key: string, order: readonly SashBucket[] | null | undefined, staged?: boolean): void {
  if (staged) {
    if (order && order.length > 0) stagedStash.set(key, [...order])
    return
  }
  try {
    if (order && order.length > 0) localStorage.setItem(key, JSON.stringify(order))
  } catch {}
}

export function popStashedSashOrder(key: string, staged?: boolean): SashBucket[] | null {
  if (staged) {
    const hit = stagedStash.get(key) ?? null
    if (hit) stagedStash.delete(key)
    return hit && hit.length > 0 ? hit : null
  }
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    localStorage.removeItem(key)
    const arr: unknown = JSON.parse(raw)
    if (!Array.isArray(arr)) return null
    const parsed = parseSashOrder(arr.join(","))
    return parsed && parsed.length > 0 ? parsed : null
  } catch {
    return null
  }
}
