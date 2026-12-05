import { NextRequest } from "next/server"
import {
  createMediaServerToken,
  getMediaServerTokenStatus,
  revokeMediaServerToken,
} from "@/lib/media-server-token"
import { isPlexProviderEnabled } from "@/lib/plex-provider/handler"
import { rateLimit, rateLimitResponse } from "@/lib/rate-limit"
import {
  checkUserAuth,
  hasValidUserToken,
  invalidUserResponse,
  isMultiUserEnabled,
  sanitizeUserId,
  scopedRateLimitKey,
  userAuthResponse,
} from "@/lib/user-auth"

type RouteParams = { uuid: string }

/**
 * Media server token of a space (Plex provider URLs).
 *
 * GET    → `{ active, createdAt, providerEnabled }` (never the token)
 * POST   → `{ token, createdAt }`: creates or replaces it; the clear token
 *          travels only in this body, once. The previous one stops working.
 * DELETE → `{ revoked }`
 *
 * Owner only (secret or password), multi-user only, always no-store.
 */

function noStore(res: Response): Response {
  const headers = new Headers(res.headers)
  headers.set("Cache-Control", "no-store")
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

async function authorize(req: NextRequest, uuid: string): Promise<{ userId: string } | Response> {
  if (!isMultiUserEnabled()) return Response.json({ error: "Multi-user is disabled" }, { status: 404 })
  const userId = sanitizeUserId(uuid)
  if (!userId) return invalidUserResponse()
  // Valid secret: no anti-brute-force bucket (same rule as rotate/password).
  if (!(await hasValidUserToken(req, userId))) {
    const rl = await rateLimit(await scopedRateLimitKey(req, userId), "users-password")
    if (!rl.ok) return rateLimitResponse(rl.retAfter)
    if (!(await checkUserAuth(req, userId))) return userAuthResponse()
  }
  return { userId }
}

export async function GET(req: NextRequest, { params }: { params: Promise<RouteParams> }) {
  const auth = await authorize(req, (await params).uuid)
  if (auth instanceof Response) return noStore(auth)
  return noStore(Response.json({ ...(await getMediaServerTokenStatus(auth.userId)), providerEnabled: isPlexProviderEnabled() }))
}

export async function POST(req: NextRequest, { params }: { params: Promise<RouteParams> }) {
  const auth = await authorize(req, (await params).uuid)
  if (auth instanceof Response) return noStore(auth)
  try {
    return noStore(Response.json(await createMediaServerToken(auth.userId)))
  } catch {
    return noStore(Response.json({ error: "Store unavailable" }, { status: 503 }))
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<RouteParams> }) {
  const auth = await authorize(req, (await params).uuid)
  if (auth instanceof Response) return noStore(auth)
  try {
    return noStore(Response.json({ revoked: await revokeMediaServerToken(auth.userId) }))
  } catch {
    return noStore(Response.json({ error: "Store unavailable" }, { status: 503 }))
  }
}
