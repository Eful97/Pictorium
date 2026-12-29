import type { PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { PRE_EFFECTS_ALL, canonicalPreEffects } from "./pre-effects"
import { userFetch } from "@/lib/http"
import { isProfilelessOnMultiUser, shouldSkipServerSync } from "@/lib/guest-guard"
import { defaultsStorageKey, rememberSavedDefaults } from "@/lib/useDefaults"
import { pickSavedUiLang, uiLangSyncKey } from "@/lib/regions"
import { currentPathUuid } from "@/lib/user-token"
import { BADGE_FRAME_FAMILIES, BADGE_FRAME_REGISTRY, FRAME_LAYOUT_VARIANTS, FRAME_VARIANT_FAMILIES, frameLayoutSpec, type FrameKey, type LandFrameKey, type VariantFrameKey } from "@/lib/badge-frame"

function safeSetItem(key: string, val: string) {
  try { localStorage.setItem(key, val) } catch { /* localStorage non disponibile */ }
}

function safeGetItem(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

const langSyncKey = () => uiLangSyncKey(currentPathUuid())

/** Persists the chosen UI language as an instance/space default (PUT merges), so
 *  Stremio catalog posters/meta use it even when no chart region implies it
 *  (e.g. `vi`). The picker never blocks: a failed PUT stays "pending" and is
 *  retried by `reconcileUiLang` at the next defaults load. */
export async function syncUiLangDefault(lang: string): Promise<void> {
  const key = langSyncKey()
  safeSetItem(key, "pending")
  try {
    if (await shouldSkipServerSync()) return
    const res = await userFetch("/api/defaults", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang }) })
    // A newer pick may have replaced this one while the PUT was in flight.
    if (res.ok && safeGetItem("preferred_lang") === lang) safeSetItem(key, "ok")
  } catch { /* stays pending */ }
}

/**
 * Aligns the UI language of this browser with the one saved in the space, once
 * the space defaults are loaded. Returns the language to adopt from the server,
 * or null. A pick the server never received (failed PUT, profile created after
 * the pick) is sent instead.
 */
export async function reconcileUiLang(serverRaw: unknown): Promise<string | null> {
  if (await shouldSkipServerSync().catch(() => true)) return null
  const server = pickSavedUiLang(serverRaw)
  const local = pickSavedUiLang(safeGetItem("preferred_lang"))
  if (server && server === local) {
    safeSetItem(langSyncKey(), "ok")
    return null
  }
  const state = safeGetItem(langSyncKey())
  if (local && (!server || state === "pending")) {
    await syncUiLangDefault(local)
    return null
  }
  // Two languages and no trace of which came last: leave both as they are,
  // the next pick on this browser settles it.
  if (local && state !== "ok") return null
  return server
}

/** Stores a language taken from the space: already on the server, nothing to send. */
export function storeAdoptedUiLang(lang: string): void {
  safeSetItem("preferred_lang", lang)
  safeSetItem(langSyncKey(), "ok")
}

/** Saves the defaults to localStorage and syncs them to the server.
 *  Writes ONLY the defaults: an open poster is left untouched (its per-title
 *  values stay frozen in the mapping on save).
 *  Returns `true` when there is nothing to warn about: the PUT /api/defaults
 *  succeeded, or it was skipped on purpose (multi-user root editor without an
 *  admin session, where the visitor gets the "no profile" notice instead).
 *  Returns `false` when the PUT failed (network, 401 admin fail-closed, 5xx):
 *  the instance defaults used by Stremio catalog posters stay the old ones. */
export async function saveDefaults(ed: PosterEditorCtx): Promise<boolean> {
  // Endpoint provider: quando il display è OFF il campo è nascosto — un URL
  // stale/invalido (senza {imdbId}) non deve far fallire l'intero PUT 400.
  const endpointForSave = ed.defaultCustomRatings ? (ed.defaultCustomRatingEndpoint ?? "") : ""
  const d = {
    globalBadges: ed.defaultGlobalBadges,
    rankingBadges: ed.defaultRankingBadges,
    badgeGenre: ed.defaultBadgeGenre,
    badgeYear: ed.defaultBadgeYear,
    badgeGenreShort: ed.defaultBadgeGenreShort,
    badgeSkipAnimationGenre: ed.defaultBadgeSkipAnimationGenre,
    badgeSecondGenre: ed.defaultBadgeSecondGenre,
    badgeRating: ed.defaultBadgeRating,
    badgeQuality: ed.defaultBadgeQuality,
    // Badge età portrait (default OFF, paese IT): persistito come gli altri
    // default (PUT /api/defaults + localStorage via `d` sotto); il profilo
    // landscape (con il suo trio età) viaggia in `landscape` sotto.
    ageBadge: ed.defaultAgeBadge,
    ageCountry: ed.defaultAgeCountry,
    ageBadgeStyle: ed.defaultAgeBadgeStyle,
    awardBadgeStyle: ed.defaultAwardBadgeStyle,
    customRatings: ed.defaultCustomRatings,    customRatingEndpoint: endpointForSave,
    customRatingApiKeyHeader: ed.defaultCustomRatingApiKeyHeader ?? "",
    ratingSources: ed.defaultRatingSources,
    separateRatings: ed.defaultSeparateRatings,
    separateRatingsStyle: ed.defaultSeparateRatingsStyle,
    posterLayout: ed.defaultPosterLayout,
    posterFreshScope: ed.defaultPosterFreshScope,
    posterLayoutOthers: ed.defaultPosterLayoutOthers,
    sashOrder: ed.defaultSashOrder,
    // Esclusioni automatiche space-wide (flat condivisi, nessun profilo):
    // persistite come gli altri default (PUT + localStorage via `d` sotto).
    disabledContentTags: ed.defaultDisabledContentTags,
    disabledNetworks: ed.defaultDisabledNetworks,
    watchProviders: ed.defaultWatchProviders,
    watchRegion: ed.defaultWatchRegion ?? "",
    preRegion2: ed.defaultPreRegion2 ?? "",
    watchProvidersLandscape: ed.defaultWatchProvidersLandscape,
    watchProvidersMax: ed.defaultWatchProvidersMax,
    typeIcon: ed.defaultTypeIcon,
    rankTrend: ed.defaultRankTrend,
    rankTrendLandscape: ed.defaultRankTrendLandscape,
    typeIconLandscape: ed.defaultTypeIconLandscape,
    badgeStyle: ed.defaultBadgeStyle,
    rankingBadgeStyle: ed.defaultRankingBadgeStyle,
    extraBadgeStyle: ed.defaultExtraBadgeStyle ?? null,
    qualityBadgeStyle: ed.defaultQualityBadgeStyle,
    qualityGroupLayout: ed.defaultQualityGroupLayout,
    videoFormats: ed.defaultVideoFormats,
    blurEnabled: ed.defaultBlurEnabled,
    blurIntensity: ed.defaultBlurIntensity,
    blurFade: ed.defaultBlurFade,
    blurDarkness: ed.defaultBlurDarkness,
    tintStrength: ed.defaultTintStrength,
    topShade: ed.defaultTopShade,
    topShadeHeight: ed.defaultTopShadeHeight,
    gradientHeight: ed.defaultGradientHeight,
    topBadgeScale: ed.defaultTopBadgeScale,
    topBadgeOffsetX: ed.defaultTopBadgeOffsetX,
    topBadgeOffsetY: ed.defaultTopBadgeOffsetY,
    // Extra indipendente (null = fallback legacy classifica, mai migrato qui).
    extraBadgeScale: ed.defaultExtraBadgeScale ?? null,
    extraBadgeOffsetX: ed.defaultExtraBadgeOffsetX ?? null,
    extraBadgeOffsetY: ed.defaultExtraBadgeOffsetY ?? null,
    genreBadgeScale: ed.defaultGenreBadgeScale,
    qualityBadgeScale: ed.defaultQualityBadgeScale,
    separateBadgeScale: ed.defaultSeparateBadgeScale,
    separateBadgeOffsetX: ed.defaultSeparateBadgeOffsetX,
    separateBadgeOffsetY: ed.defaultSeparateBadgeOffsetY,
    // Per-item corrections (canonical wire form, null = automatic layout):
    // without it a manual save would drop them from the stored defaults.
    badgeItemTransforms: ed.defaultBadgeItemTransforms ?? null,
    // Fallback-layout geometry profile: `null` is the explicit clear (PUT merges).
    fallbackGeometry: ed.defaultFallbackGeometry ?? null,
    networkLogoScale: ed.defaultNetworkLogoScale,
    genreBadgeOffsetX: ed.defaultGenreBadgeOffsetX,
    genreBadgeOffsetY: ed.defaultGenreBadgeOffsetY,
    qualityBadgeOffsetX: ed.defaultQualityBadgeOffsetX,
    qualityBadgeOffsetY: ed.defaultQualityBadgeOffsetY,
    networkLogoOffsetX: ed.defaultNetworkLogoOffsetX,
    networkLogoOffsetY: ed.defaultNetworkLogoOffsetY,
    autoRotateClean: ed.defaultAutoRotateClean,
    defaultRotationIncludeNonClean: ed.defaultRotationIncludeNonClean,
    defaultRotationIncludeOriginal: ed.defaultRotationIncludeOriginal,
    defaultAutoRotateBackdrop: ed.defaultAutoRotateBackdrop,
    disableCleanPosters: ed.defaultDisableCleanPosters,
    disableCleanBackdrops: ed.defaultDisableCleanBackdrops,
    portraitBackdropFallback: ed.defaultPortraitBackdropFallback,
    autoWordmark: ed.defaultAutoWordmark,
    uppercaseBottom: ed.defaultUppercaseBottom,
    genreSeparator: ed.defaultGenreSeparator,
    genreStarTone: ed.defaultGenreStarTone,
    uppercaseTop: ed.defaultUppercaseTop,
    separateNativeScale: ed.defaultSeparateNativeScale,
    separateRatingsMax: ed.defaultSeparateRatingsMax,
    showVoteCounts: ed.defaultShowVoteCounts,
    sepColor: ed.defaultSepColor,
    defaultPortraitFitEnabled: ed.defaultPortraitFitEnabled,
    defaultLandscapeFitEnabled: ed.defaultLandscapeFitEnabled,
    defaultNetworkLogo: ed.defaultNetworkLogo,
    networkLogoPosition: ed.defaultNetworkLogoPosition,
    networkLogoStyle: ed.defaultNetworkLogoStyle,
    logoAnchor: ed.defaultLogoAnchor,
    qualityAnchor: ed.defaultQualityAnchor,
    ...(Object.fromEntries(BADGE_FRAME_FAMILIES.map((f) => [
      BADGE_FRAME_REGISTRY[f].key,
      ed[BADGE_FRAME_REGISTRY[f].defaultKey] ?? null,
    ])) as Partial<Record<FrameKey, string | null>>),
    ...(Object.fromEntries(BADGE_FRAME_FAMILIES.map((f) => [
      BADGE_FRAME_REGISTRY[f].landKey,
      ed[BADGE_FRAME_REGISTRY[f].defaultLandKey] ?? null,
    ])) as Partial<Record<LandFrameKey, string | null>>),
    ...(Object.fromEntries(FRAME_LAYOUT_VARIANTS.flatMap((v) => FRAME_VARIANT_FAMILIES.map((f) => [
      frameLayoutSpec(f, v).key,
      ed[frameLayoutSpec(f, v).defaultKey] ?? null,
    ]))) as Partial<Record<VariantFrameKey, string | null>>),
    separateAnchor: ed.defaultSeparateAnchor,
    topBadgeAnchor: ed.defaultTopBadgeAnchor,
    extraBadgeAnchor: ed.defaultExtraBadgeAnchor,
    bottomAnchor: ed.defaultBottomAnchor,
    networkLogoFollowTitle: ed.defaultNetworkLogoFollowTitle,
    preRelease: ed.defaultPreRelease,
    // Always explicit: the server merges PUTs, so omitting the all-on default would keep a stale "bl".
    preEffects: canonicalPreEffects(ed.defaultPreEffects) ?? PRE_EFFECTS_ALL,
    defaultRibbonSide: ed.defaultRibbonSide,
    defaultEpisodeMetadataSource: ed.defaultEpisodeMetadataSource,
    plotSource: ed.defaultPlotSource,
    episodeThumbnails: ed.defaultEpisodeThumbnails,
    // Miniature visual choices (WYSIWYG parity with /meta): the manual save
    // carries the same live values the settings preview emits.
    thumbnailBadgeStyle: ed.thumbnailBadgeStyle,
    thumbnailAnchor: ed.thumbnailBadgeAnchor,
    thumbnailOffsetX: ed.thumbnailBadgeOffsetX,
    thumbnailOffsetY: ed.thumbnailBadgeOffsetY,
    thumbnailBadgeScale: ed.thumbnailBadgeScale,
    thumbnailBlur: ed.thumbnailBlurEnabled,
    thumbnailVoteSource: ed.thumbnailVoteSource,
    thumbnailRotation: ed.defaultThumbnailRotation,
    thumbnailFillerBadge: ed.defaultThumbnailFillerBadge,
    thumbnailFillerStyle: ed.defaultThumbnailFillerStyle,
    thumbnailLayout: ed.defaultThumbnailLayout,
    logoShadow: ed.defaultLogoShadow,
    thumbnailStackFrame: ed.defaultThumbnailStackFrame ?? "0",
    thumbnailFillerFrame: ed.defaultThumbnailFillerFrame ?? "0",
    region: ed.defaultRegion,
    titleLang: ed.defaultTitleLang,
    dateFormat: ed.defaultDateFormat,
    imageQualityPortrait: ed.defaultImageQualityPortrait,
    imageQualityLandscape: ed.defaultImageQualityLandscape,
    imageQualityThumbnail: ed.defaultImageQualityThumbnail,
    genreTopWhenFree: ed.defaultGenreTopWhenFree,
    badgeOverflow: ed.defaultBadgeOverflow,
    networkLogo: ed.defaultNetworkLogo,
    ribbonSide: ed.defaultRibbonSide,
    ribbonEnabled: ed.defaultRibbonEnabled,
    posterShape: ed.defaultPosterShape,
    logoAlign: ed.defaultLogoAlign,
    episodeMetadataSource: ed.defaultEpisodeMetadataSource,
    // Default logo (null = auto-fit/0): senza, il save manuale cancellerebbe
    // dal localStorage i default impostati nella sezione Logo.
    logoScale: ed.defaultLogoScale,
    logoOffsetX: ed.defaultLogoOffsetX,
    logoOffsetY: ed.defaultLogoOffsetY,
    // Profilo Orizzontale: senza, il save manuale cancellerebbe dal localStorage
    // gli override impostati nella sezione Orizzontale (l'auto-persist li scrive).
    landscape: ed.landscape,
  }
  safeSetItem(defaultsStorageKey(), JSON.stringify(d))
  // Multi-user root editor without an admin session: the PUT can only 401.
  // Keep it local; true = nothing for the caller to warn about.
  if (await isProfilelessOnMultiUser()) {
    return true
  }
  // userFetch: su path /u/<uuid> il PUT va nel namespace (token da storage).
  const storageKey = defaultsStorageKey()
  const syncPromise = userFetch("/api/defaults", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) })
    .then((res) => {
      if (res.ok) {
        rememberSavedDefaults(storageKey, d)
        return true
      }
      // 401 (admin fail-closed) / 403 origin / 5xx: il localStorage è salvato ma
      // i default D'ISTANZA no — e su Stremio i poster dei cataloghi usano quelli.
      // Ritorna false così il chiamante può avvisare l'utente del desync.
      console.warn(`[defaults] Failed to sync server defaults: HTTP ${res.status}`)
      return false
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[defaults] Failed to sync server defaults: ${message}`)
      return false
    })
  return syncPromise
}
