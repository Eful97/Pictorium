import { currentPathUuid, userAuthHeaders } from "@/lib/user-token"

/**
 * Request for `/api/health` as this browser sees the services: the device's
 * own TMDB key first, then the keys of the active personal space.
 */
export function fetchHealth(): Promise<Response> {
  const id = currentPathUuid() || window.sessionStorage?.getItem("pictorium_active_space") || null
  const key = localStorage.getItem("tmdb_key") || ""
  const headers: Record<string, string> = {}
  if (key) headers["x-api-key"] = key
  if (id) Object.assign(headers, userAuthHeaders(id))
  const url = id ? `/api/health?u=${encodeURIComponent(id)}` : "/api/health"
  return fetch(url, { headers: Object.keys(headers).length > 0 ? headers : undefined })
}
