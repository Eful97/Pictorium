import { TWO_WEEKS_MS } from "@/lib/constants"

/** Cache lifetime of episode data for series with recent/imminent episodes. */
export const ACTIVE_EPISODES_TTL_MS = 60 * 60 * 1000

/**
 * True when any episode airs within two weeks of `now` (past or future):
 * that is when TMDB/TVDB are still adding plots, titles and stills, so long
 * caches would keep them missing. Missing/invalid dates never count.
 */
export function hasActiveEpisodes(airDates: Iterable<string | null | undefined>, now: number = Date.now()): boolean {
  for (const date of airDates) {
    if (date && Math.abs(Date.parse(date) - now) <= TWO_WEEKS_MS) return true
  }
  return false
}
