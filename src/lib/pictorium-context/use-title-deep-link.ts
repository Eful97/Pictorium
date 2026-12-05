"use client"

import { useEffect, useRef } from "react"
import type { SearchResult, Mapping, PosterShape } from "../types"
import { http, userFetch } from "../http"
import type { RefObject } from "react"

/**
 * One-shot `?title=<type>:<id>&shape=...` deep link: consumed from the URL
 * on mount, settled against the saved mapping of that exact title, then
 * opened. Retired Badge Lab params are dropped and ignored.
 */
export function useTitleDeepLink({
  lang, mappingsMap, openPosterBrowserRef, t,
}: {
  lang: string
  mappingsMap: Map<string, Mapping>
  openPosterBrowserRef: RefObject<(item: SearchResult, shapeOverride?: PosterShape | undefined, existingOverride?: Mapping | null | undefined) => Promise<number>>
  t: (key: string, params?: Record<string, string | number> | undefined) => string
}) {
  // Lab "Use for title" handoff consume (one-shot, staged-only, never saves):
  // `?title=movie:123&shape=poster&fam=quality&preset=<id>&rev=<rev>` reopens
  // Title deep-link open (`?title=<type>:<id>&shape=...`, e.g. shared links):
  // opens the exact title and stages nothing (the custom badge library is
  // retired: legacy Lab handoff params `fam`/`preset`/`rev` are consumed from
  // the URL for hygiene but ignored — never fetched, never staged).
  // Params are consumed from the URL immediately (no loops, no resurrect on
  // reload); malformed handoffs are ignored silently. The open settles
  // authoritatively per-id (GET /api/mappings/[id], owner-aware: 200 =
  // mapped, 404 = unmapped; anything else never opens) so a saved mapping is
  // honored even while the list is still pending.
  const handoffConsumedRef = useRef(false)
  const mappingsGenRef = useRef(0)
  useEffect(() => { mappingsGenRef.current += 1 }, [mappingsMap])
  useEffect(() => {
    if (handoffConsumedRef.current || typeof window === "undefined") return
    handoffConsumedRef.current = true
    let sp: URLSearchParams
    try {
      sp = new URLSearchParams(window.location.search)
    } catch {
      return
    }
    const titleParam = sp.get("title")
    const shapeParam = sp.get("shape")
    if (!titleParam) return
    try {
      const url = new URL(window.location.href)
      for (const k of ["title", "shape", "fam", "preset", "rev"]) url.searchParams.delete(k)
      window.history.replaceState(window.history.state, "", url)
    } catch {
      /* non-fatal: the consumed-flag above still prevents loops */
    }
    const fail = (msg: string): void => {
      import("sonner").then(({ toast }) => toast.error(msg))
    }
    const titleMatch = titleParam ? /^(movie|tv):([1-9]\d{0,9})$/.exec(titleParam) : null
    if (!titleMatch) {
      return
    }
    const mediaType = titleMatch[1] as "movie" | "tv"
    const tmdbId = Number(titleMatch[2])
    const handoffShape: PosterShape = shapeParam === "landscape" ? "landscape" : "poster"
    void (async () => {
      // Title identity first (details for a real SearchResult; the open flow
      // refetches anyway — this only seeds title/poster for the header).
      // No api_key: the server resolves request > namespace > instance, same
      // as catalogs. Failure = honest error, no open, no stage.
      let item: SearchResult
      try {
        const details = await http<{
          title?: string | null; name?: string | null; poster_path?: string | null
          release_date?: string | null; first_air_date?: string | null
        }>(`/api/tmdb/${tmdbId}/details?type=${mediaType}&language=${encodeURIComponent(lang)}`)
        const title = (mediaType === "movie" ? details.title : details.name) || ""
        item = {
          id: tmdbId,
          media_type: mediaType,
          title: mediaType === "movie" ? title : undefined,
          name: mediaType === "tv" ? title : undefined,
          poster_path: null,
          release_date: details.release_date ?? undefined,
          first_air_date: details.first_air_date ?? undefined,
        }
      } catch {
        fail(t("ui.loadError"))
        return
      }
      // Authoritative per-id settlement: the open must see the saved mapping
      // for THIS exact title even while the list is still pending. A single
      // owner-authed GET decides: 200 = mapped (pass the mapping straight
      // into the open so the list race can never force the unmapped branch),
      // 404 = authoritatively unmapped (open with an explicit null, never the
      // stale list). Any other outcome (401/429/5xx/network/timeout) is
      // transient or denied: honest error, no open, never treated
      // as "no mapping" (a full-replacement save over 0/0 would follow).
      // Exact target only, same namespace via userFetch — no new auth leaks.
      let authoritative: Mapping | null
      try {
        const res = await userFetch(`/api/mappings/${mediaType}:${tmdbId}`)
        if (res.ok) {
          const body = (await res.json()) as Mapping
          if (body == null || body.tmdbId !== tmdbId || body.mediaType !== mediaType) {
            fail(t("ui.loadError"))
            return
          }
          authoritative = body
        } else if (res.status === 404) {
          authoritative = null
        } else {
          fail(t("ui.loadError"))
          return
        }
      } catch {
        fail(t("ui.loadError"))
        return
      }
      await openPosterBrowserRef.current(item, handoffShape, authoritative)
      // No canvas override here: the open above already initialized the
      // shape-effective values for the handoff shape (setting only the canvas
      // after the init would keep the other shape's values — desync).
    })()
    // Mount-only consume (openPosterBrowserRef stays live; setters stable).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return {  }
}
