import type { CustomRatingConfig } from "./types"
import { envWithFallback } from "../env-compat"

export type { CustomRatingConfig, RatingItem } from "./types";
export { formatRating } from "./formatter"
export { fetchCustomRatings, diagnoseCustomRatings } from "./provider";


/** Explicit overrides allow a future server-side token/UI resolver. */
export function resolveCustomRatingConfig(
  overrides: Partial<CustomRatingConfig> = {},
  sd?: { customRatingEndpoint?: string; customRatingApiKeyHeader?: string },
): CustomRatingConfig {
  const enabled = envWithFallback("CUSTOM_RATING_ENABLED")
  // Endpoint/header: valore salvato via UI > env. La chiave API resta solo env
  // (mai in defaults/token/URL: GET /api/defaults è pubblico) e viene allegata
  // SOLO all'endpoint dell'operatore (env): un endpoint scelto dall'utente su
  // istanza condivisa non deve mai ricevere il secret globale.
  const uiEndpoint = sd?.customRatingEndpoint?.trim()
  const uiHeader = sd?.customRatingApiKeyHeader?.trim()
  const envEndpoint = envWithFallback("CUSTOM_RATING_ENDPOINT") || ""
  // Server defaults already include the env endpoint: the same URL is still the
  // operator's own, so it keeps its key.
  const useUiEndpoint = !!uiEndpoint && uiEndpoint !== envEndpoint.trim()
  return {
    enabled: enabled === "true" || enabled === "1",
    endpoint: uiEndpoint || envEndpoint,
    apiKey: useUiEndpoint ? undefined : (envWithFallback("CUSTOM_RATING_API_KEY") || undefined),
    apiKeyHeader: uiHeader || envWithFallback("CUSTOM_RATING_API_KEY_HEADER") || "X-API-Key",
    ...overrides,
  }
}
