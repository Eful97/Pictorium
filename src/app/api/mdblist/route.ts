import { NextRequest } from "next/server"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { resolveRouteApiKey } from "@/lib/tmdb"
import { cacheGet, cacheSet } from "@/lib/cache"
import { MDBLISTS, fetchMDBList, mdblistRecentlyFailed } from "@/lib/mdblist"
import { createLogger } from "@/lib/logger"

const log = createLogger("mdblist")

export async function GET(req: NextRequest) {
  const rl = await rateLimit(rateLimitKey(req), "tmdb")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)

  const imdbId = req.nextUrl.searchParams.get('imdb')
  if (!imdbId) return Response.json({ match: null })

  const cacheKey = `mdblist:${imdbId}`
  const cached = cacheGet<{ key: string; rank: number } | { noMatch: true }>(cacheKey)
  if (cached !== null) {
    if ("noMatch" in cached) return Response.json({ match: null })
    return Response.json({ match: cached })
  }

  const apiKey = (await resolveRouteApiKey(req, "mdblist")) || ""
  if (!apiKey) return Response.json({ match: null })

  try {
    // Fix L11: si riusa fetchMDBList (cache keyed per chiave, TTL 30min, e
    // rispetta MDBLIST_API_URL dell'override E2E) — prima la route duplicava
    // URL hardcoded (api.mdblist.com) e parsing, rendendo i test E2E non
    // deterministici e la cache del tutto separata.
    // A3: i list fetch partono in parallelo; un guasto su una lista non
    // blocca le altre (fetchMDBList non rigetta).
    const lists = await Promise.all(MDBLISTS.map((list) => fetchMDBList(list.key, apiKey)))
    for (let li = 0; li < MDBLISTS.length; li++) {
      const idx = lists[li].findIndex(e => e.imdb === imdbId)
      if (idx >= 0 && idx < 20) {
        const match = { key: MDBLISTS[li].key, rank: idx + 1 }
        cacheSet(cacheKey, match, ["mdblist"])
        return Response.json({ match })
      }
    }
  } catch (e) {
    // Fallback di sicurezza: NON cachare il fallimento.
    log.error("Fetch failed", { error: e instanceof Error ? e.message : String(e) })
    return Response.json({ match: null })
  }
  // Un guasto non è un "nessun match": si ritenta al prossimo accesso.
  if (MDBLISTS.some((list) => mdblistRecentlyFailed(list.key, apiKey))) return Response.json({ match: null })
  // No-match: TTL breve — l'item può comparire in classifica a breve.
  cacheSet(cacheKey, { noMatch: true }, ["mdblist"], 60_000)
  return Response.json({ match: null })
}
