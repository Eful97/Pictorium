"use client"

import { useEffect, useState } from "react"
import { previewRequestHeaders } from "@/lib/user-token"

/**
 * Authenticated loading for RAW poster `<img>` URLs (preset / style
 * thumbnails).
 *
 * A plain `<img src>` cannot send request headers, so on a shared instance
 * (MULTI_USER / HOSTED_BY=elfhosted) the poster route saw those thumbnails as
 * anonymous previews: it downgraded them, dropped `demosamples`, and the demo
 * badges (e.g. the demo rank) disappeared. The Settings global preview already
 * solves this with an XHR carrying `previewRequestHeaders`
 * (`DefaultsPosterPreview`); this hook brings the same transport to the
 * thumbnail grids without changing the URL builder or the server route.
 *
 * - No credentials for that URL (`previewRequestHeaders` empty): the URL is
 *   returned untouched and `fetch` is never called.
 * - Credentials present: one `fetch` (shared per URL) → blob → object URL.
 * - Results are cached per URL in a bounded module cache (24 entries, LRU
 *   eviction revokes the evicted object URL, never one still mounted);
 *   concurrent consumers of the same URL share one in-flight request.
 * - While the authenticated fetch is pending the hook returns null: emitting the
 *   direct URL would paint the downgraded render (real title) for a moment.
 * - Unmount / URL change aborts the request when the last consumer leaves; the
 *   in-flight bookkeeping is dropped in the SAME synchronous step as the abort,
 *   so a remount in the same tick (React StrictMode) never reuses a doomed
 *   aborted promise. A cached object URL stays valid (owned by the cache,
 *   revoked on eviction).
 * - Any failure falls back to the direct URL: never throws, never blank.
 *
 * `api_key` handling is intentionally out of scope (`useSecurePosterUrl`).
 */

const MAX_CACHED_PREVIEW_URLS = 24

/** url -> object URL, in LRU order (first key = oldest). */
const cache = new Map<string, string>()
/** url -> shared in-flight request. */
const inflight = new Map<string, Promise<string>>()
/** url -> mounted consumers (the last one leaving aborts the request). */
const consumers = new Map<string, number>()
/** url -> controller of the shared in-flight request. */
const controllers = new Map<string, AbortController>()

function cacheGet(url: string): string | null {
  const hit = cache.get(url)
  if (!hit) return null
  // LRU touch: a reused entry must not be the next eviction.
  cache.delete(url)
  cache.set(url, hit)
  return hit
}

function cacheSet(url: string, objectUrl: string) {
  cache.delete(url)
  cache.set(url, objectUrl)
  for (const [staleUrl, staleObjectUrl] of cache) {
    if (cache.size <= MAX_CACHED_PREVIEW_URLS) break
    // Still on screen: revoking it would blank a mounted image.
    if (consumers.has(staleUrl)) continue
    cache.delete(staleUrl)
    URL.revokeObjectURL(staleObjectUrl)
  }
}

/** Test-only: the cache/in-flight state is module-level (process wide). */
export function __resetAuthenticatedPreviewCacheForTests() {
  for (const objectUrl of cache.values()) URL.revokeObjectURL(objectUrl)
  cache.clear()
  inflight.clear()
  consumers.clear()
  controllers.clear()
}

function requestPreview(url: string): Promise<string> {
  const shared = inflight.get(url)
  if (shared) {
    const sharedCtrl = controllers.get(url)
    // An aborted request can never produce a usable result: discard it and
    // start a fresh authenticated fetch instead of handing back the doomed
    // promise (it would resolve to the downgraded direct URL).
    if (!sharedCtrl || !sharedCtrl.signal.aborted) return shared
    if (inflight.get(url) === shared) inflight.delete(url)
    if (controllers.get(url) === sharedCtrl) controllers.delete(url)
  }
  const ctrl = new AbortController()
  controllers.set(url, ctrl)
  const pending = fetch(url, {
    // Neutral preset thumbnails are fixed samples: the server lets the browser
    // reuse them for a few minutes. Every other preview is refetched.
    cache: /[?&]sample=neutral(&|$)/.test(url) ? "default" : "no-store",
    headers: previewRequestHeaders(url),
    signal: ctrl.signal,
  })
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const blob = await res.blob()
      const objectUrl = URL.createObjectURL(blob)
      cacheSet(url, objectUrl)
      return objectUrl
    })
    .catch((error: unknown) => {
      // Direct URL = what the page showed before: safe, never blank.
      console.warn("[pictorium] Authenticated preview fetch failed, using the direct URL", error)
      return url
    })
    .finally(() => {
      if (inflight.get(url) === pending) inflight.delete(url)
      if (controllers.get(url) === ctrl) controllers.delete(url)
    })
  inflight.set(url, pending)
  return pending
}

export function useAuthenticatedPreviewUrl(url: string | null | undefined): string | null {
  const target = url ?? null
  const [resolved, setResolved] = useState<{ url: string; src: string } | null>(null)
  const needsAuth = !!target && Object.keys(previewRequestHeaders(target)).length > 0

  useEffect(() => {
    // No credential for this URL: direct src, zero extra fetches.
    if (!target || Object.keys(previewRequestHeaders(target)).length === 0) return
    let cancelled = false
    consumers.set(target, (consumers.get(target) ?? 0) + 1)
    const cached = cacheGet(target)
    if (cached) setResolved({ url: target, src: cached })
    else void requestPreview(target).then((src) => {
      if (!cancelled) setResolved({ url: target, src })
    })
    return () => {
      cancelled = true
      const left = (consumers.get(target) ?? 1) - 1
      if (left > 0) {
        consumers.set(target, left)
        return
      }
      consumers.delete(target)
      // Abort in the same synchronous step as the bookkeeping: a StrictMode
      // remount happens in this tick, and it must not find (and reuse) the
      // aborted in-flight promise, which would resolve to the downgraded
      // direct URL (no credentials → server drops `demosamples`).
      const ctrl = controllers.get(target)
      inflight.delete(target)
      controllers.delete(target)
      ctrl?.abort()
    }
  }, [target])

  if (!needsAuth) return target
  return resolved?.url === target ? resolved.src : cache.get(target) ?? null
}
