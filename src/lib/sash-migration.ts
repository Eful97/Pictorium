import { DEFAULT_SASH_ORDER, type SashBucket } from "./badge-priority"

/** Buckets that used to have their own switch, with the content tags that cover each. */
const RETIRED_SWITCH_TAGS = {
  upcoming: ["upcoming"],
  new: ["newMovie", "newSeries", "justAdded", "newSeason", "nextEpisode"],
} as const

const hasExtras = (order: readonly SashBucket[]) => order.some((b) => b !== "rank")

function restore(order: SashBucket[], bucket: SashBucket): SashBucket[] {
  if (!hasExtras(order) || order.includes(bucket)) return order
  const home = DEFAULT_SASH_ORDER.indexOf(bucket)
  const at = order.findIndex((b) => DEFAULT_SASH_ORDER.indexOf(b) > home)
  return at < 0 ? [...order, bucket] : [...order.slice(0, at), bucket, ...order.slice(at)]
}

/**
 * The "upcoming" and "new" category switches are gone: Tags & Networks is the
 * only place that turns them off. A bucket missing in every shape becomes
 * disabled tags; missing in one shape only, it comes back (tags are shared by
 * both shapes). An order without any non-rank bucket is the "Badge extra"
 * master being off: left untouched. Pure and idempotent.
 */
export function migrateRetiredSashSwitches(
  flat: SashBucket[],
  landscape: SashBucket[] | null,
  tags: string[],
): { flat: SashBucket[]; landscape: SashBucket[] | null; tags: string[] } {
  const active = [flat, landscape ?? flat].filter(hasExtras)
  const out = { flat, landscape, tags }
  for (const bucket of ["upcoming", "new"] as const) {
    if (active.length > 0 && active.every((o) => !o.includes(bucket))) {
      out.tags = [...new Set([...out.tags, ...RETIRED_SWITCH_TAGS[bucket]])]
    }
    out.flat = restore(out.flat, bucket)
    out.landscape = out.landscape && restore(out.landscape, bucket)
  }
  return out
}
