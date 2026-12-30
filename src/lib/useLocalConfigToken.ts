"use client"

import { useEffect, useState } from "react"
import { isProfilelessOnMultiUser } from "./guest-guard"
import { mintConfigToken } from "./mint-config-token"
import type { CustomCatalogConfig } from "./types"

export interface LocalConfigTokenInput {
  /**
   * Opt-in streaming selections staged/saved on the device (service +
   * country). Always carried when defined — even as explicit [] — so the
   * issued token reflects a cleared device instead of inheriting the
   * namespace fill (same absent-vs-explicit boundary as the space-wide
   * exclusions below). The server sanitizes again at match time.
   */
  readonly streamingSelections?: readonly import("./streaming-catalogs").StreamingSelection[]
  readonly customCatalogs: readonly CustomCatalogConfig[]
  readonly rankingSourceMovie: string
  readonly rankingSourceSeries: string
  readonly catalogShapes?: Readonly<Record<string, string>>
  readonly catalogLayouts?: Readonly<Record<string, string>>
  readonly catalogShowEmojis?: boolean
  readonly hideUnreleasedMovies?: boolean
  readonly seasonalHalloweenKeywords?: readonly string[]
  readonly seasonalChristmasKeywords?: readonly string[]
  /**
   * Space-wide automatic exclusions staged/saved on the device (canonical IDs,
   * TMDB-fallback sentinel included). Always carried — even as explicit [] —
   * so the issued token reflects a cleared device instead of inheriting the
   * instance defaults. The server sanitizes again at match time.
   */
  readonly disabledContentTags?: readonly string[]
  readonly disabledNetworks?: readonly string[]
  readonly watchProviders?: boolean
  readonly watchRegion?: string | null
  readonly preRegion2?: string | null
  /** UI language: profileless multi-user can't persist it as a server default, so it travels in the token. */
  readonly lang?: string
  /** Title artwork language: always carried, so an explicit `auto` wins over the instance default. */
  readonly titleLang?: string
}

/**
 * Token lifecycle for spaces without a namespace. `off` behaves exactly as
 * before (no token anywhere); `pending` suspends rank/preview consumers;
 * `error` surfaces visibly instead of silently falling back to namespace JW;
 * `ready` always carries the token for the CURRENT inputs (a stale token
 * from another list is never served: it clears first, then remints).
 */
export type LocalConfigTokenStatus = "off" | "pending" | "ready" | "error"

export interface LocalConfigToken {
  readonly token: string | null
  readonly status: LocalConfigTokenStatus
}

/**
 * Signed `?config=` token mirroring the device catalog state, minted only
 * where the namespace is not enough (local-only/profileless spaces): rank
 * and preview requests append it so the server resolves the device selection
 * instead of the (empty) namespace defaults. Everywhere else it stays
 * off/null and URLs are byte-identical to before (no token churn, no bloat).
 * Failures retry once, then hold a visible error until the inputs change.
 */
const RETRY_DELAY_MS = 1500

export function useLocalConfigToken(input: LocalConfigTokenInput): LocalConfigToken {
  const [token, setToken] = useState<string | null>(null)
  const [status, setStatus] = useState<LocalConfigTokenStatus>("off")

  useEffect(() => {
    let cancelled = false
    // Never serve the previous list token for new inputs (not even while
    // reminting): consumers suspend on pending instead.
    setToken(null)
    setStatus("pending")
    let retries = 0
    const attempt = async (): Promise<void> => {
      try {
        if (!(await isProfilelessOnMultiUser())) {
          if (!cancelled) {
            setToken(null)
            setStatus("off")
          }
          return
        }
      } catch {
        if (!cancelled) {
          setToken(null)
          setStatus("off")
        }
        return
      }
      const minted = await mintConfigToken({
        customCatalogs: input.customCatalogs,
        // Opt-in streaming selections: carried when defined, even as
        // explicit [] (device cleared wins over the namespace fill).
        ...(input.streamingSelections !== undefined
          ? { streamingSelections: [...input.streamingSelections] }
          : {}),
        rankingSourceMovie: input.rankingSourceMovie,
        rankingSourceSeries: input.rankingSourceSeries,
        ...(input.catalogShapes && Object.keys(input.catalogShapes).length > 0
          ? { catalogShapes: input.catalogShapes }
          : {}),
        ...(input.catalogLayouts && Object.keys(input.catalogLayouts).length > 0
          ? { catalogLayouts: input.catalogLayouts }
          : {}),
        // Display-only pref: carried only when hidden so default URLs stay
        // byte-identical (no token churn, no refetch while shown).
        ...(input.catalogShowEmojis === false ? { catalogShowEmojis: false } : {}),
        // Filter pref: carried only when ON (default URLs stay byte-identical).
        ...(input.hideUnreleasedMovies === true ? { hideUnreleasedMovies: true } : {}),
        // Custom seasonal keywords: carried only when non-empty (same
        // byte-identical-URLs rule); the server sanitizes again at match.
        ...(input.seasonalHalloweenKeywords && input.seasonalHalloweenKeywords.length > 0
          ? { seasonalHalloweenKeywords: [...input.seasonalHalloweenKeywords] }
          : {}),
        ...(input.seasonalChristmasKeywords && input.seasonalChristmasKeywords.length > 0
          ? { seasonalChristmasKeywords: [...input.seasonalChristmasKeywords] }
          : {}),
        // Space-wide exclusions: ALWAYS carried (even explicit []) so the
        // issued token reflects the device — including a cleared device —
        // instead of inheriting the instance defaults. Explicit [] wins over
        // instance lists server-side (route composes partial after instance).
        ...(input.disabledContentTags !== undefined
          ? { disabledContentTags: [...input.disabledContentTags] }
          : {}),
        ...(input.disabledNetworks !== undefined
          ? { disabledNetworks: [...input.disabledNetworks] }
          : {}),
        ...(input.watchProviders === true
          ? { watchProviders: true, ...(input.watchRegion ? { watchRegion: input.watchRegion } : {}) }
          : {}),
        ...(input.preRegion2 ? { preRegion2: input.preRegion2 } : {}),
        ...(input.lang ? { lang: input.lang } : {}),
        ...(input.titleLang ? { titleLang: input.titleLang } : {}),
      })
      if (cancelled) return
      if (minted) {
        setToken(minted)
        setStatus("ready")
        return
      }
      // Bounded explicit retry: one more attempt, then a visible error until
      // the inputs change (a change mints a new payload key anyway).
      if (retries < 1) {
        retries += 1
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
        if (!cancelled) await attempt()
        return
      }
      setToken(null)
      setStatus("error")
    }
    void attempt()
    return () => {
      cancelled = true
    }
  }, [input.streamingSelections, input.customCatalogs, input.rankingSourceMovie, input.rankingSourceSeries, input.catalogShapes, input.catalogLayouts, input.catalogShowEmojis, input.hideUnreleasedMovies, input.seasonalHalloweenKeywords, input.seasonalChristmasKeywords, input.disabledContentTags, input.disabledNetworks, input.watchProviders, input.watchRegion, input.preRegion2, input.lang, input.titleLang])

  return { token, status }
}
