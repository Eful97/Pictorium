import { NextRequest } from "next/server"
import { checkAdminToken, isSameOrigin, adminAuthResponse, originMismatchResponse } from "@/lib/auth"
import { checkUserAuth, extractUserParam, getScopedUserId, invalidUserResponse, isMultiUserEnabled, userAuthResponse } from "@/lib/user-auth"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { readJsonBody, BodyTooLargeError, DEFAULT_MAX_BODY_BYTES } from "@/lib/read-body"
import { signProxyTarget } from "@/lib/proxy-target-signature"
import { resolveAndCheckBlocked } from "@/lib/safe-remote-fetch"

/**
 * POST `{url}` → `{sig}`: firma il target di un link proxy addon (vedi
 * proxy-target-signature). Solo chi gestisce l'istanza (admin/PIN) o il
 * proprietario autenticato dello spazio `?u=`, solo same-origin.
 */
export async function POST(req: NextRequest) {
  const rl = await rateLimit(rateLimitKey(req), "config")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  const rawUser = extractUserParam(req)
  if (rawUser && isMultiUserEnabled() && !getScopedUserId(rawUser)) return invalidUserResponse()
  const scoped = getScopedUserId(rawUser)
  if (scoped) {
    if (!(await checkUserAuth(req, scoped))) return userAuthResponse()
  } else if (!(await checkAdminToken(req))) {
    return adminAuthResponse()
  }
  if (!isSameOrigin(req)) return originMismatchResponse()

  let body: unknown
  try {
    body = await readJsonBody(req, DEFAULT_MAX_BODY_BYTES)
  } catch (e) {
    if (e instanceof BodyTooLargeError) return Response.json({ error: "Request body too large" }, { status: 413 })
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  const url = (body as { url?: unknown } | null)?.url
  if (typeof url !== "string" || !url.trim() || url.length > 2048) {
    return Response.json({ error: "Missing url" }, { status: 400 })
  }
  const withScheme = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`
  if (await resolveAndCheckBlocked(withScheme)) {
    return Response.json({ error: "Invalid target URL" }, { status: 400 })
  }
  const sig = await signProxyTarget(url)
  if (!sig) return Response.json({ error: "Invalid target URL" }, { status: 400 })
  return Response.json({ sig }, { headers: { "Cache-Control": "no-store" } })
}
