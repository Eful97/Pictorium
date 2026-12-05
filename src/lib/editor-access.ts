import { checkAdminToken, adminAuthResponse } from "@/lib/auth"
import { checkUserAuth, extractUserParam, getScopedUserId, invalidUserResponse, isMultiUserEnabled, userAuthResponse } from "@/lib/user-auth"

/**
 * Gate delle route che fanno fetch remoti su richiesta dell'editor (stesso
 * modello di resolve-image): dentro uno spazio serve la credenziale dello
 * spazio, fuori serve admin token o sessione PIN. Ritorna la Response di
 * rifiuto, oppure null se la richiesta può proseguire.
 */
export async function requireEditorAccess(req: Request & { nextUrl?: { searchParams: URLSearchParams } }): Promise<Response | null> {
  const rawUser = extractUserParam(req)
  if (rawUser && isMultiUserEnabled() && !getScopedUserId(rawUser)) return invalidUserResponse()
  const scoped = getScopedUserId(rawUser)
  if (scoped) return (await checkUserAuth(req, scoped)) ? null : userAuthResponse()
  return (await checkAdminToken(req)) ? null : adminAuthResponse()
}
