import { envWithFallback } from "@/lib/env-compat"
import { APP_VERSION } from "@/generated/app-version"

/** Instance-level Trakt client ID (`PICTORIUM_TRAKT_CLIENT_ID`), if configured. */
export function getTraktClientId(): string | undefined {
  return envWithFallback("TRAKT_CLIENT_ID") || process.env.TRAKT_CLIENT_ID
}

/**
 * Official Trakt v2 headers. With `accessToken` the call is authenticated as the
 * owner (private lists + watchlist); without, it uses the instance client ID
 * (public data). The token lives only in server memory, never in logs, URLs or
 * cache keys.
 */
export function traktHeaders(clientId: string, accessToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    "trakt-api-version": "2",
    "trakt-api-key": clientId,
    "User-Agent": `Mozilla/5.0 Pictorium/${APP_VERSION}`,
  }
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  return headers
}

export function traktApiBase(): string {
  const override = process.env.TRAKT_API_URL?.replace(/\/+$/, "")
  if (override) return override
  return "https://api.trakt.tv"
}
