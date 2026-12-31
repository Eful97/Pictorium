import { PRE_EFFECTS_PATTERN } from "@/lib/pre-effects"
import { LOGO_ANCHORS } from "@/lib/logo-layout"
import { SEPARATE_BOTTOM_COLORS } from "@/lib/badge-styles"
import { BADGE_OVERFLOW_MODES } from "@/lib/badge-overflow"
import { frameSlotSchema, FRAME_KEYS, LAND_FRAME_KEYS, VARIANT_FRAME_KEYS, frameFieldSchemas, landFrameFieldSchemas, variantFrameFieldSchemas } from "@/lib/badge-frame"
import { QUALITY_ANCHORS, SEPARATE_ANCHORS, BOTTOM_ANCHORS, TOP_BADGE_ANCHORS, EXTRA_BADGE_ANCHORS } from "@/lib/badge-anchor"
import { NextRequest } from "next/server"
import { getServerDefaultsForWrite, setServerDefaults, getServerDefaultsForUser, getStoredUserDefaults, setServerDefaultsForUser, getInstanceEnvDefaults, type ServerDefaults } from "@/lib/server-defaults"
import { cacheInvalidatePosterData } from "@/lib/cache"
import { bumpCatalogEpoch } from "@/lib/catalog-epoch"
import { checkAdminToken, requireAdminToken, isSameOrigin, adminAuthResponse, originMismatchResponse } from "@/lib/auth"
import { checkUserAuth, getScopedUserId, extractUserParam, invalidUserResponse, isMultiUserEnabled, userAuthResponse, scopedRateLimitKey } from "@/lib/user-auth"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { getWarmupCatalogs } from "@/lib/catalog-definitions"
import { StorageReadError, storageUnavailableResponse } from "@/lib/storage-read-error"
import { createLogger } from "@/lib/logger"
import { z } from "zod"
const PRE_EFFECTS_SCHEMA = z.string().regex(PRE_EFFECTS_PATTERN)
import { MAX_DISABLED_NETWORKS } from "@/lib/network-keys"
import { BADGE_STYLES, RANKING_BADGE_STYLES, QUALITY_BADGE_STYLES, AGE_BADGE_STYLES, AWARD_BADGE_MODES, BADGE_FONTS, SEPARATE_RATINGS_STYLES, EXTRA_BADGE_STYLES, EXTRA_BADGE_FOLLOW_RANK } from "@/lib/badge-styles"
import { POSTER_LAYOUTS, POSTER_FRESH_SCOPES, POSTER_OTHER_LAYOUTS, NETWORK_LOGO_POSITIONS, NETWORK_LOGO_STYLES } from "@/lib/types"
import { QUALITY_GROUP_LAYOUTS, THUMBNAIL_BADGE_STYLES, THUMBNAIL_LAYOUTS } from "@/lib/badge-styles"
import { readJsonBody, BodyTooLargeError, DEFAULT_MAX_BODY_BYTES } from "@/lib/read-body"
import { envWithFallback } from "@/lib/env-compat"
import { SHAPE_FLAT_TO_LANDSCAPE, snapshotMissingLandscape } from "@/lib/visual-presets"
import { badgeGeometryShape } from "@/lib/badge-geometry-params"
import { qualityMarkListSchema, retiredBadgeFamilyBindingsSchema } from "@/lib/validation"
import { parseGenericVariantId } from "@/lib/streaming-catalogs"
import { isLandscapeResetKey, sanitizeLandscapeReset } from "@/lib/landscape-reset"
import { getInstanceKeyStatus } from "@/lib/instance-keys"
import { BEST_FIT_GLOBAL } from "@/lib/best-fit-config"

const log = createLogger("defaults")

const addonExtraSchema = z.object({
  name: z.string().max(40),
  isRequired: z.boolean().optional(),
  options: z.array(z.string().max(40)).max(100).optional(),
  optionsLimit: z.number().finite().optional(),
})

const addonSourceSchema = z.object({
  manifestUrl: z.string().max(500),
  catalogId: z.string().max(100),
  catalogType: z.enum(["movie", "series"]),
  extra: z.array(addonExtraSchema).max(20).optional(),
  addonId: z.string().max(100).optional(),
  addonName: z.string().max(100).optional(),
})

const customCatalogSchema = z.object({
  id: z.string().max(64),
  name: z.string().max(100),
  type: z.enum(["movie", "series", "mixed"]),
  url: z.string().max(500),
  enabled: z.boolean().optional(),
  datasetId: z.string().max(64).optional(),
  // Optional provider sort (validated against the provider allowlist at
  // fetch time): persisted so the served order matches the configured one.
  sortBy: z.string().max(32).optional(),
  sortHow: z.enum(["asc", "desc"]).optional(),
  addon: addonSourceSchema.optional(),
})

/**
 * Opt-in streaming selection (service + country). Bounds mirror the
 * contract in `streaming-catalogs.ts`: allowlisted service, free-form
 * country (sanitized fail-closed at every read — unknown never becomes
 * Italy), sections incl. `all` (mixed overall), optional source policy
 * (absent = `auto`) and feed variant (absent = base chart), max 200 entries
 * per space. Stored raw, sanitized at read like `region`.
 */
const streamingSelectionSchema = z.object({
  // Loose like `region` on purpose: the allowlist + fail-closed normalization
  // happen at every read (`sanitizeStreamingSelections`) — unknown services
  // never become another service, unknown countries never become Italy.
  service: z.string().max(64),
  country: z.string().max(64),
  sections: z.array(z.enum(["movies", "series", "all"])).max(3).optional(),
  enabled: z.boolean().optional(),
  source: z.enum(["auto", "flixpatrol", "justwatch"]).optional(),
  // Feed variant chart (absent/"" = base chart). Present-but-invalid values
  // fail closed at the write boundary (400, never a silent coerce to base):
  // the single canonical `parseGenericVariantId` leaf decides validity, so
  // the write regex can never drift from the read gate in
  // `sanitizeGenericStreamingSelections`.
  variant: z.string().max(64).optional().refine(
    (v) => v === undefined || v === "" || parseGenericVariantId(v) !== null,
    { message: "variant must be a valid feed variant id" },
  ),
})

const defaultsBadgeGeometry = { scale: z.number().optional(), offset: z.number().optional() }
// Null = the extra badge follows the ranking tuning.
const defaultsExtraGeometry = { scale: z.number().nullable().optional(), offset: z.number().nullable().optional() }

const defaultsSchema = z.object({
  badgeStyle: z.enum(BADGE_STYLES).optional(),
  /**
   * Retired Badge Lab family map (custom badge library removed): inert
   * stored key, never rendered. Same fail-closed write boundary as before.
   */
  badgePresets: retiredBadgeFamilyBindingsSchema,
  rankingBadgeStyle: z.enum(RANKING_BADGE_STYLES).optional(),
  /** Standalone extra-badge style (flat-only): absent/null = legacy `rs` fallback; "follow-rank" = explicit own-rank. */
  extraBadgeStyle: z.union([z.enum(EXTRA_BADGE_STYLES), z.literal(EXTRA_BADGE_FOLLOW_RANK)]).nullable().optional(),
  badgeFont: z.enum(BADGE_FONTS).optional(),
  qualityBadgeStyle: z.enum(QUALITY_BADGE_STYLES).nullable().optional(),
  /** Modalità del top-badge premi (default "badge" = resa testuale storica). */
  awardBadgeStyle: z.enum(AWARD_BADGE_MODES).nullable().optional(),
  // Shared tolerant schema: stale pack ids dropped, capped, never a 400 (the
  // renderer already fails closed on unknown ids).
  videoFormats: qualityMarkListSchema.nullable().optional(),
  defaultVideoFormats: qualityMarkListSchema.nullable().optional(),
  logoShadow: z.boolean().optional(),
  blurEnabled: z.boolean().optional(),
  blurIntensity: z.number().optional(),
  blurFade: z.number().optional(),
  blurDarkness: z.number().optional(),
  tintStrength: z.number().optional(),
  topShade: z.number().optional(),
  topShadeHeight: z.number().optional(),
  gradientHeight: z.number().optional(),
  ...badgeGeometryShape(["topBadge"], defaultsBadgeGeometry),
  ...badgeGeometryShape(["extraBadge"], defaultsExtraGeometry),
  ...badgeGeometryShape(["genreBadge", "qualityBadge"], defaultsBadgeGeometry),
  /** Per-item corrections (stable identity, canonical wire form). Max 4k, bounded. */
  badgeItemTransforms: z.string().max(4096).nullable().optional(),
  /** Fallback-layout geometry profile (`fbg`, canonical wire form). */
  fallbackGeometry: z.string().max(200).nullable().optional(),
  ...badgeGeometryShape(["separateBadge", "networkLogo"], defaultsBadgeGeometry),
  globalBadges: z.boolean().optional(),
  rankingBadges: z.boolean().optional(),
  badgeGenre: z.boolean().optional(),
  badgeYear: z.boolean().optional(),
  badgeGenreShort: z.boolean().optional(),
  badgeSkipAnimationGenre: z.boolean().optional(),
  badgeSecondGenre: z.boolean().optional(),
  badgeRating: z.boolean().optional(),
  badgeQuality: z.boolean().optional(),
  /** Badge età testuale (default OFF). Flat portrait (il profilo
   *  `landscape` sotto può divergere per forma). */
  ageBadge: z.boolean().optional(),
  /** Paese classificazione età (default "IT"): validazione lasca, la
   *  normalizzazione fail-closed avviene in risoluzione (poster-config). */
  ageCountry: z.string().max(8).optional(),
  /** Stile pill età (default "standard" = resa storica). Flat portrait come
   *  il toggle età (profilo `landscape` sotto per la forma orizzontale). */
  ageBadgeStyle: z.enum(AGE_BADGE_STYLES).nullable().optional(),
  customRatings: z.boolean().optional(),
  // Endpoint provider custom rating (non-segreto; la chiave resta solo env).
  // Stessi vincoli del fetch: placeholder {imdbId}, http/https, no credenziali.
  customRatingEndpoint: z.string().max(500).optional().refine((v) => {
    if (!v) return true
    if (!v.includes("{imdbId}")) return false
    try {
      const url = new URL(v)
      return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password
    } catch {
      return false
    }
  }, { message: "customRatingEndpoint must be an http(s) URL containing {imdbId} without credentials" }),
  customRatingApiKeyHeader: z.string().max(64).optional(),
  ratingSources: z.array(z.string()).optional(),
  separateRatings: z.boolean().optional(),
  separateRatingsStyle: z.enum(SEPARATE_RATINGS_STYLES).optional(),
  sashOrder: z.array(z.string().max(20)).optional(),
  autoRotateClean: z.boolean().optional(),
  /** Default rotazione poster: Solo clean / Clean + lingua (assente = OFF storico). */
  defaultRotationIncludeNonClean: z.boolean().optional(),
  defaultRotationIncludeOriginal: z.boolean().optional(),
  defaultAutoRotateBackdrop: z.boolean().optional(),
  disableCleanPosters: z.boolean().optional(),
  disableCleanBackdrops: z.boolean().optional(),
  // Automazioni globali (default ON): flat names on the wire; absent = ON so
  // existing spaces keep current behavior (PUT merges).
  portraitBackdropFallback: z.boolean().optional(),
  autoWordmark: z.boolean().optional(),
  // Maiuscolo badge sotto (genere · voto · anno, nomi rating custom) (default OFF: assente = resa storica).
  uppercaseBottom: z.boolean().optional(),
  genreSeparator: z.enum(["auto", "dot", "bar", "slash", "none"]).optional(),
  genreStarTone: z.enum(["auto", "mono", "gold"]).optional(),
  // Maiuscolo badge sopra (extra, ranking/nastro, caption premi) (default OFF: assente = resa storica).
  uppercaseTop: z.boolean().optional(),
  separateNativeScale: z.boolean().optional(),
  showVoteCounts: z.boolean().optional(),
  separateRatingsMax: z.number().int().min(1).max(5).optional(),
  // Colore forzato barra/pill rating separati (default auto: assente = resa storica).
  sepColor: z.enum(SEPARATE_BOTTOM_COLORS).optional(),
  defaultLogoFitEnabled: z.boolean().optional(),
  defaultPortraitFitEnabled: z.boolean().optional(),
  defaultLandscapeFitEnabled: z.boolean().optional(),
  networkLogo: z.boolean().optional(),
  networkLogoPosition: z.enum(NETWORK_LOGO_POSITIONS).optional(),
  networkLogoStyle: z.enum(NETWORK_LOGO_STYLES).optional(),
  logoAnchor: z.enum(LOGO_ANCHORS).optional(),
  qualityAnchor: z.enum(QUALITY_ANCHORS).optional(),
  ...frameFieldSchemas(),
  ...landFrameFieldSchemas(),
  ...variantFrameFieldSchemas(),
  separateAnchor: z.enum(SEPARATE_ANCHORS).optional(),
  topBadgeAnchor: z.enum(TOP_BADGE_ANCHORS).optional(),
  extraBadgeAnchor: z.enum(EXTRA_BADGE_ANCHORS).optional(),
  bottomAnchor: z.enum(BOTTOM_ANCHORS).optional(),
  networkLogoFollowTitle: z.boolean().nullable().optional(),
  // Default logo film (null = auto-fit/0, mai spazzatura dallo storage).
  logoScale: z.number().nullable().optional(),
  logoOffsetX: z.number().nullable().optional(),
  logoOffsetY: z.number().nullable().optional(),
  preRelease: z.boolean().optional(),
  preEffects: PRE_EFFECTS_SCHEMA.optional(),
  preRegion2: z.string().max(2).optional(),
  ribbonSide: z.enum(["left", "right"]).optional(),
  ribbonEnabled: z.boolean().optional(),
  posterShape: z.enum(["poster", "landscape"]).optional(),
  /** Graphical poster layout (flat): absent = standard historic render. */
  posterLayout: z.enum(POSTER_LAYOUTS).optional(),
  /** Fresh apply scope (flat): absent = all historic render. */
  posterFreshScope: z.enum(POSTER_FRESH_SCOPES).optional(),
  posterLayoutOthers: z.enum(POSTER_OTHER_LAYOUTS).optional(),
  /** Quality group layout (flat): absent = stacked historic column. */
  qualityGroupLayout: z.enum(QUALITY_GROUP_LAYOUTS).optional(),
  logoAlign: z.enum(["left", "center"]).nullable().optional(),
  episodeMetadataSource: z.enum(["tmdb", "tvdb"]).optional(),
  // Fonte della trama del titolo in /meta (indipendente dalle miniature/episodi).
  plotSource: z.enum(["tmdb", "tvdb", "imdb"]).optional(),
  // Composed episode thumbnails (default OFF: absent keeps raw stills).
  episodeThumbnails: z.boolean().optional(),
  // Miniature visual choices (default renderer look: pill/tr/0/0/no blur/imdb).
  // Meta-only: stored so the /meta composited URL matches the preview exactly.
  thumbnailBadgeStyle: z
    .enum([...THUMBNAIL_BADGE_STYLES, "dot"])
    // Backward-compatible alias: the retired `dot` id (round score badge) is
    // normalized to the canonical `circle`, so stored/defaults payloads from
    // older clients keep working without persisting the legacy value.
    .transform((v) => (v === "dot" ? "circle" : v))
    .optional(),
  thumbnailAnchor: z.enum(["tl", "tr", "bl", "br"]).optional(),
  thumbnailOffsetX: z.number().min(-2000).max(2000).optional(),
  thumbnailOffsetY: z.number().min(-2000).max(2000).optional(),
  thumbnailBadgeScale: z.number().min(10).max(200).optional(),
  thumbnailBlur: z.boolean().optional(),
  thumbnailVoteSource: z.enum(["imdb", "tmdb", "both", "seriesgraph"]).optional(),
  // Daily still rotation for composed episode thumbnails (default OFF: absent
  // keeps the fixed still and byte-identical /meta bodies).
  thumbnailRotation: z.boolean().optional(),
  // Anime filler classification banner (default OFF: absent keeps the
  // compositor URL byte-identical; no display strings, only neutral codes).
  thumbnailFillerBadge: z.boolean().optional(),
  // Banner layout for composed episode thumbnails: `corner` (default compact
  // chip, absent render) or `strip` (full-width top plate). Display-only, flat.
  thumbnailFillerStyle: z.enum(["corner", "strip", "notch"]).optional(),
  // Whole-thumbnail layout (`tlayout`): `standard` = free badges.
  thumbnailLayout: z.enum(THUMBNAIL_LAYOUTS).optional(),
  // Cornici miniature (permille `x,y,w,h` o "0"): pila voto/custom e chip filler.
  thumbnailStackFrame: frameSlotSchema,
  thumbnailFillerFrame: frameSlotSchema,
  region: z.string().max(32).optional(),
  // UI language (sanitized at read via isSupportedUiLang, like `region`).
  lang: z.string().max(8).optional(),
  // Title artwork language: UI code or `auto` (sanitized at read via parseTitleLang).
  titleLang: z.string().max(8).optional(),
  dateFormat: z.enum(["locale", "dmy", "mdy", "iso"]).optional(),
  // Qualità immagini (Preferenze): salvata sempre, applicata solo se
  // senza multi-user.
  imageQualityPortrait: z.enum(["low", "medium", "high"]).optional(),
  imageQualityLandscape: z.enum(["low", "medium", "high"]).optional(),
  imageQualityThumbnail: z.enum(["low", "reduced", "medium", "high"]).optional(),
  genreTopWhenFree: z.boolean().optional(),
  badgeOverflow: z.enum(BADGE_OVERFLOW_MODES).optional(),
  /**
   * Additive clear contract (transport only, never stored): profile keys to
   * delete after the normal merge/backfill, because omitting them cannot
   * express a deletion over a deep merge. Allowlisted + fail-closed; the
   * client only emits canonical, sorted keys.
   */
  landscapeReset: z.array(z.string().max(64)).max(64).optional().refine(
    (keys) => keys === undefined || keys.every(isLandscapeResetKey),
    { message: "landscapeReset must contain supported landscape profile keys" },
  ),
  // Landscape defaults profile (shared visuals that may diverge per shape +
  // blur/gradient + badge scales/offsets, mirroring LandscapeServerDefaults):
  // absent keys follow flats. Mirrors flat validation; explicit
  // `false`/`[]`/`0` are real values.
  landscape: z.object({
    gradientHeight: z.number().optional(),
    blurEnabled: z.boolean().optional(),
    blurIntensity: z.number().optional(),
    blurFade: z.number().optional(),
    blurDarkness: z.number().optional(),
    tintStrength: z.number().optional(),
    topShade: z.number().optional(),
    topShadeHeight: z.number().optional(),
    logoScale: z.number().nullable().optional(),
    logoOffsetX: z.number().nullable().optional(),
    logoOffsetY: z.number().nullable().optional(),
    ...badgeGeometryShape(["topBadge"], defaultsBadgeGeometry),
    ...badgeGeometryShape(["extraBadge"], defaultsExtraGeometry),
    ...badgeGeometryShape(["genreBadge", "qualityBadge"], defaultsBadgeGeometry),
    /** Per-item corrections (stable identity, canonical wire form). */
    badgeItemTransforms: z.string().max(4096).nullable().optional(),
    fallbackGeometry: z.string().max(200).nullable().optional(),
    ...badgeGeometryShape(["separateBadge"], defaultsBadgeGeometry),
    separateRatingsStyle: z.enum(SEPARATE_RATINGS_STYLES).optional(),
    posterLayout: z.enum(POSTER_LAYOUTS).optional(),
    posterFreshScope: z.enum(POSTER_FRESH_SCOPES).optional(),
    posterLayoutOthers: z.enum(POSTER_OTHER_LAYOUTS).optional(),
    qualityGroupLayout: z.enum(QUALITY_GROUP_LAYOUTS).optional(),
    ...badgeGeometryShape(["networkLogo"], defaultsBadgeGeometry),
    badgeStyle: z.enum(BADGE_STYLES).optional(),
    /**
     * BadgeLab family map del profilo: stesso contratto sparso del flat
     * (chiave presente — incluso null — vince, assente eredita il flat).
     */
    badgePresets: retiredBadgeFamilyBindingsSchema,
    rankingBadgeStyle: z.enum(RANKING_BADGE_STYLES).optional(),
    extraBadgeStyle: z.union([z.enum(EXTRA_BADGE_STYLES), z.literal(EXTRA_BADGE_FOLLOW_RANK)]).nullable().optional(),
    badgeFont: z.enum(BADGE_FONTS).optional(),
    qualityBadgeStyle: z.enum(QUALITY_BADGE_STYLES).nullable().optional(),
    videoFormats: qualityMarkListSchema.nullable().optional(),
    globalBadges: z.boolean().optional(),
    rankingBadges: z.boolean().optional(),
    badgeGenre: z.boolean().optional(),
    badgeYear: z.boolean().optional(),
    badgeGenreShort: z.boolean().optional(),
  badgeSkipAnimationGenre: z.boolean().optional(),
  badgeSecondGenre: z.boolean().optional(),
    badgeRating: z.boolean().optional(),
    badgeQuality: z.boolean().optional(),
    /**
     * Badge età testuale per-shape (default = flat portrait): assente/null =
     * segue il flat, `false` esplicito vince (un portrait ON non attiva mai un
     * landscape mai configurato).
     */
    ageBadge: z.boolean().optional(),
    /** Paese classificazione età per-shape (assente/null/invalido = flat). */
    ageCountry: z.string().max(8).optional(),
    /** Stile pill età per-shape (assente/null/invalido = flat). */
    ageBadgeStyle: z.enum(AGE_BADGE_STYLES).nullable().optional(),
    /** Modalità premi per-forma (assente/null/invalido = flat). */
    awardBadgeStyle: z.enum(AWARD_BADGE_MODES).nullable().optional(),
    minQuality: z.enum(["SD", "HD", "FHD", "4K"]).optional(),
    customRatings: z.boolean().optional(),
    separateRatings: z.boolean().optional(),
    networkLogo: z.boolean().optional(),
    networkLogoPosition: z.enum(NETWORK_LOGO_POSITIONS).optional(),
    networkLogoStyle: z.enum(NETWORK_LOGO_STYLES).optional(),
    badgeOverflow: z.enum(BADGE_OVERFLOW_MODES).optional(),
    watchProvidersMax: z.number().int().min(1).max(6).optional(),
    watchRegion: z.string().max(2).optional(),
    logoAnchor: z.enum(LOGO_ANCHORS).optional(),
    qualityAnchor: z.enum(QUALITY_ANCHORS).optional(),
    separateAnchor: z.enum(SEPARATE_ANCHORS).optional(),
    topBadgeAnchor: z.enum(TOP_BADGE_ANCHORS).optional(),
    extraBadgeAnchor: z.enum(EXTRA_BADGE_ANCHORS).optional(),
    bottomAnchor: z.enum(BOTTOM_ANCHORS).optional(),
    networkLogoFollowTitle: z.boolean().nullable().optional(),
    /**
     * Logo-block alignment override ("left"/"center"); absent/null = follow
     * the flat (flat null = per-shape auto). Task 3B2 shape independence.
     */
    logoAlign: z.enum(["left", "center"]).nullable().optional(),
    preRelease: z.boolean().optional(),
    preEffects: PRE_EFFECTS_SCHEMA.optional(),
    ribbonSide: z.enum(["left", "right"]).optional(),
    ribbonEnabled: z.boolean().optional(),
    sashOrder: z.array(z.string().max(20)).optional(),
  }).optional(),
  customCatalogs: z.array(customCatalogSchema).optional(),
  streamingSelections: z.array(streamingSelectionSchema).max(200).optional(),
  // Widened to the derived streaming catalog id cap (160): the field may
  // reference an imported Top 10 list, not only a custom id (64).
  rankingSourceMovie: z.string().max(160).optional(),
  rankingSourceSeries: z.string().max(160).optional(),
  disabledCatalogIds: z.array(z.string().max(80)).optional(),
  homeDisabledCatalogIds: z.array(z.string().max(80)).optional(),
  catalogOrder: z.array(z.string().max(80)).optional(),
  catalogRenames: z.record(z.string().max(80), z.string().max(100)).optional(),
  catalogShowEmojis: z.boolean().optional(),
  hideUnreleasedMovies: z.boolean().optional(),
  // Per-catalog card format (TaskB): persisted values ONLY poster|landscape;
  // absent/deleted key = follow the global posterShape. Unknown enums fail
  // the PUT (never silently defaulted); prototype keys are rejected and the
  // map is capped like the other catalog records.
  catalogShapes: z.record(z.string().max(80), z.enum(["poster", "landscape"])).optional().refine((v) => {
    if (!v) return true
    const keys = Object.keys(v)
    if (keys.length > 200) return false
    return !keys.some((k) => k === "__proto__" || k === "constructor" || k === "prototype")
  }, { message: "catalogShapes must have at most 200 entries and no prototype keys" }),
  catalogLayouts: z.record(z.string().max(80), z.enum(POSTER_LAYOUTS)).optional().refine((v) => {
    if (!v) return true
    const keys = Object.keys(v)
    if (keys.length > 200) return false
    return !keys.some((k) => k === "__proto__" || k === "constructor" || k === "prototype")
  }),
  // Custom seasonal keywords per theme (user-scoped): extra whole-word/phrase
  // matches for the automatic catalog-name recognition (see seasonal-theme.ts).
  // Bounded like the other catalog records; sanitized again at match time.
  seasonalHalloweenKeywords: z.array(z.string().max(40)).max(20).optional(),
  seasonalChristmasKeywords: z.array(z.string().max(40)).max(20).optional(),
  // Space-wide automatic exclusions (shared across shapes, no per-title
  // fields, no preset recipes): bounded allowlist IDs, sanitized again at
  // match time. Absent/empty = historical behavior. The networks bound is
  // 74 canonical marks + the Other-group sentinel (same list, never a key).
  disabledContentTags: z.array(z.string().max(40)).max(64).optional(),
  disabledNetworks: z.array(z.string().max(40)).max(MAX_DISABLED_NETWORKS).optional(),
  watchProviders: z.boolean().optional(),
  watchRegion: z.string().max(2).optional(),
  watchProvidersLandscape: z.boolean().optional(),
  watchProvidersMax: z.number().int().min(1).max(6).optional(),
  typeIcon: z.boolean().optional(),
  rankTrend: z.boolean().optional(),
  rankTrendLandscape: z.boolean().optional(),
  typeIconLandscape: z.boolean().optional(),
})

function isPlainLandscapeRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v)
}

/**
 * Strict shape-independence backfill for direct API edits (task 3B1,
 * generalization of the age-trio snapshot): a partial PUT that touches flat
 * (portrait) keys without providing the matching `landscape` keys freezes
 * the PRE-merge effective flat values into the profile, so later portrait
 * edits can't leak into a never-configured landscape. Per key: only keys
 * present in the body AND missing both in the body profile and in the stored
 * profile are frozen; explicit stored values (incl. `false`/`0`/`[]` and the
 * explicit logo/extra `null`s) are never touched nor rebased. Arrays are
 * cloned. `storedBase` is the persisted profile (merge base, never env);
 * `effectiveFlats` is the pre-merge effective flat namespace (stored + env,
 * so operator instance defaults survive in the snapshot).
 */
function backfillLandscapeOnFlatEdit(
  storedBase: Record<string, unknown>,
  effectiveFlats: Record<string, unknown>,
  data: Record<string, unknown>,
): void {
  const landPatch = isPlainLandscapeRecord(data.landscape)
    ? (data.landscape as Record<string, unknown>)
    : null
  const presence = { ...storedBase, ...(landPatch ?? {}) }
  const changedFlatKeys: string[] = []
  const flatsRecord: Record<string, unknown> = {}
  for (const [flatKey] of Object.entries(SHAPE_FLAT_TO_LANDSCAPE)) {
    const bareKey = flatKey.charAt(7).toLowerCase() + flatKey.slice(8)
    flatsRecord[flatKey] = effectiveFlats[bareKey]
    if (bareKey in data) changedFlatKeys.push(flatKey)
  }
  const adds = snapshotMissingLandscape(flatsRecord, presence, changedFlatKeys) as Record<string, unknown>
  // Deep-merge the profile (never a wholesale replace): a partial `landscape`
  // patch must not discard unrelated stored profile fields. Stored base
  // first, snapshot fills gaps, the explicit body patch wins.
  data.landscape = { ...storedBase, ...adds, ...(landPatch ?? {}) }
}

/**
 * Apply the additive clear AFTER the merge/backfill (a flat edit backfill can
 * legitimately reintroduce a key): the explicit reset wins over both the
 * stored profile and the body patch, so a cleared key really inherits again.
 * The transport field itself never reaches storage.
 */
function applyLandscapeReset(data: Record<string, unknown>, reset: readonly string[]): void {
  if (reset.length === 0) return
  const land = isPlainLandscapeRecord(data.landscape) ? { ...data.landscape } : {}
  for (const key of reset) delete land[key]
  data.landscape = land
}

/** null = storage unreadable: the editor must not take empty settings for the saved ones. */
async function loadDefaultsForEditor(userId: string | null): Promise<ServerDefaults | null> {
  try {
    return await getServerDefaultsForUser(userId, { strict: true })
  } catch (e) {
    if (e instanceof StorageReadError) return null
    throw e
  }
}

export async function GET(req: NextRequest) {
  const rawUser = extractUserParam(req)
  const rawInvalid = !!rawUser && isMultiUserEnabled() && !getScopedUserId(rawUser)
  const scoped = getScopedUserId(rawUser)
  // Rate-limit come il PUT (prima era senza: oracolo password + scrypt senza
  // alcun freno oltre al fail limiter centrale).
  const rl = await rateLimit(rawInvalid ? rateLimitKey(req) : (scoped ? await scopedRateLimitKey(req, scoped) : rateLimitKey(req)), "defaults")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  if (rawInvalid) return invalidUserResponse()
  if (scoped) {
    if (!(await checkUserAuth(req, scoped))) return userAuthResponse()
    // Namespace: effettivo utente, mai serverKeys (slice 2 per le chiavi).
    const d = await loadDefaultsForEditor(scoped)
    if (!d) return storageUnavailableResponse()
    // Interruttore d'istanza del best-fit: flag PUBBLICO (solo "on"/"off"/
    // "auto"), l'editor lo usa per mostrare lo stato effettivo invece del solo
    // toggle utente — con l'env a "on" il server forza il best-fit e il client
    // deve saperlo, altrimenti preview e poster divergono.
    return Response.json({ ...d, bestFitGlobal: BEST_FIT_GLOBAL })
  }
  const d = await loadDefaultsForEditor(null)
  if (!d) return storageUnavailableResponse()
  // Flag pubblici (solo booleani): dicono al client se l'istanza ha chiavi
  // env OPPURE salvate nello store d'istanza (cifrato, configurato dalla UI),
  // così la welcome screen appare solo quando non c'è chiave da nessuna
  // parte (né browser né server). I VALORI restano dietro requireAdminToken
  // qui sotto — un booleano non espone alcun segreto (l'health endpoint
  // rivela già lo stesso segnale via status degraded/healthy). Lo store
  // d'istanza degrada a `null` (mai throw): un outage non rompe /api/defaults.
  const instancePresence = await getInstanceKeyStatus().catch(() => null)
  const hasInstanceKeys = {
    tmdbKey: !!(envWithFallback("TMDB_KEY") || process.env.TMDB_API_KEY) || (instancePresence?.tmdb === true && !instancePresence.disabled?.tmdb),
    mdblistKey: !!(envWithFallback("MDBLIST_KEY") || process.env.MDBLIST_API_KEY) || (instancePresence?.mdblist === true && !instancePresence.disabled?.mdblist),
    tvdbKey: !!(envWithFallback("TVDB_API_KEY") || process.env.TVDB_API_KEY) || (instancePresence?.tvdb === true && !instancePresence.disabled?.tvdb),
    omdbKey: !!(envWithFallback("OMDB_KEY") || process.env.OMDB_API_KEY) || (instancePresence?.omdb === true && !instancePresence.disabled?.omdb),
  }
  // Le chiavi d'istanza non devono mai trapelare: il ramo fail-closed
  // requireAdminToken (solo ADMIN_TOKEN o sessione PIN valida) le espone,
  // mentre la lettura non autenticata riceve solo i booleani. `serverKeys`
  // resta la proiezione degli ENV (lo store d'istanza non viene mai echoato).
  if (await requireAdminToken(req)) {
    const serverKeys = {
      tmdbKey: envWithFallback("TMDB_KEY") || process.env.TMDB_API_KEY || "",
      mdblistApiKey: envWithFallback("MDBLIST_KEY") || process.env.MDBLIST_API_KEY || "",
      tvdbApiKey: envWithFallback("TVDB_API_KEY") || process.env.TVDB_API_KEY || "",
    }
    return Response.json({ ...d, hasInstanceKeys, serverKeys, bestFitGlobal: BEST_FIT_GLOBAL })
  }
  // Addon and list URLs often embed the owner's configuration or credentials:
  // only who may save the settings reads them. The flag tells the editor the
  // list exists, so it never saves an empty one over it.
  const visible: ServerDefaults & { customCatalogsHidden?: true } = { ...d }
  if (d.customCatalogs?.length && !(await checkAdminToken(req))) {
    delete visible.customCatalogs
    visible.customCatalogsHidden = true
  }
  return Response.json({ ...visible, hasInstanceKeys, bestFitGlobal: BEST_FIT_GLOBAL })
}

export async function PUT(req: NextRequest) {
  const rawUser = extractUserParam(req)
  const rawInvalid = !!rawUser && isMultiUserEnabled() && !getScopedUserId(rawUser)
  const scoped = getScopedUserId(rawUser)
  const rl = await rateLimit(rawInvalid ? rateLimitKey(req) : (scoped ? await scopedRateLimitKey(req, scoped) : rateLimitKey(req)), "defaults")
  if (!rl.ok) return rateLimitResponse(rl.retAfter)
  if (rawInvalid) return invalidUserResponse()
  if (scoped) {
    if (!(await checkUserAuth(req, scoped))) return userAuthResponse()
    if (!isSameOrigin(req)) return originMismatchResponse()
  } else {
    if (!(await checkAdminToken(req))) return adminAuthResponse()
    if (!isSameOrigin(req)) return originMismatchResponse()
  }
  let body: unknown
  try {
    body = await readJsonBody(req, DEFAULT_MAX_BODY_BYTES)
  } catch (e) {
    if (e instanceof BodyTooLargeError) return Response.json({ error: "Request body too large" }, { status: 413 })
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }
  const parsed = defaultsSchema.safeParse(body)
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.flatten() }, { status: 400 })
  }
  if (parsed.data.videoFormats === undefined && parsed.data.defaultVideoFormats !== undefined) {
    parsed.data.videoFormats = parsed.data.defaultVideoFormats
  }
  const landscapeReset = sanitizeLandscapeReset(parsed.data.landscapeReset)
  delete (parsed.data as { landscapeReset?: unknown }).landscapeReset
  try {
    if (scoped) {
      // Merge sullo STORATO (mai sull'effettivo ENV+storato): l'env resta
      // dinamica, nel file finiscono solo scelte dell'utente. Lo snapshot
      // landscape usa l'effettivo (storato + env d'istanza) come sorgente
      // così i default d'istanza dell'operatore sopravvivono al freeze.
      const stored = await getStoredUserDefaults(scoped)
      const storedLand = isPlainLandscapeRecord(stored.landscape)
        ? (stored.landscape as unknown as Record<string, unknown>)
        : {}
      backfillLandscapeOnFlatEdit(
        storedLand,
        { ...getInstanceEnvDefaults(), ...stored } as unknown as Record<string, unknown>,
        parsed.data as unknown as Record<string, unknown>,
      )
      applyLandscapeReset(parsed.data as unknown as Record<string, unknown>, landscapeReset)
      const next: Record<string, unknown> = { ...stored, ...parsed.data }
      // Stessa regola del globale: null cornice = chiave rimossa, mai persistita.
      for (const frameKey of [...FRAME_KEYS, ...LAND_FRAME_KEYS, ...VARIANT_FRAME_KEYS]) {
        if (next[frameKey] === null) delete next[frameKey]
      }
      await setServerDefaultsForUser(scoped, next as ServerDefaults)
      // Il cambio defaults ruota le chiavi catalogo/meta del namespace via
      // epoch utente — niente wipe globale (il save di A non tocca B).
      await bumpCatalogEpoch(scoped)
      return Response.json({ ok: true })
    }
    const current = await getServerDefaultsForWrite()
    // Merge invece di replace: un payload parziale NON deve azzerare i default
    // già salvati (altrimenti salvare un solo campo cancellerebbe gli altri).
    // Snapshot landscape prima del merge (vedi backfill sopra); `current` è
    // già l'effettivo (storato + env) quindi la sorgente include i default
    // d'istanza. Il profilo `landscape` fonde per-chiave (mai replace).
    const currentLand = isPlainLandscapeRecord(current.landscape)
      ? (current.landscape as unknown as Record<string, unknown>)
      : {}
    backfillLandscapeOnFlatEdit(
      currentLand,
      current as unknown as Record<string, unknown>,
      parsed.data as unknown as Record<string, unknown>,
    )
    applyLandscapeReset(parsed.data as unknown as Record<string, unknown>, landscapeReset)
    const next: Record<string, unknown> = { ...current, ...parsed.data }
    // Cornici: null = nessuna cornice → chiave RIMOSSA (mai persistita come null;
    // il PUT resta capace di azzerare un valore già salvato).
    for (const frameKey of [...FRAME_KEYS, ...LAND_FRAME_KEYS, ...VARIANT_FRAME_KEYS]) {
      if (next[frameKey] === null) delete next[frameKey]
    }
    // Await: la 200 arriva solo a persistenza completata (altrimenti una GET
    // successiva può leggere ancora i vecchi default).
    await setServerDefaults(next as ServerDefaults)
  } catch (error) {
    if (error instanceof StorageReadError) return storageUnavailableResponse()
    const message = error instanceof Error ? error.message : String(error)
    return Response.json({ error: `Failed to save: ${message}` }, { status: 500 })
  }
  cacheInvalidatePosterData()
  // Bump epoch cataloghi (F3): il cambio default globali impatta tutti i
  // poster URL (con lo sd-hash nel key come seconda rete di sicurezza).
  await bumpCatalogEpoch()
  // Warm catalog cache — ricostruisci cataloghi principali in background.
  // Usa un origin interno fisso (127.0.0.1) invece dell'origin derivato dall'
  // header Host della richiesta: quest'ultimo è controllabile dal client
  // (host header injection → SSRF). Su Vercel (serverless) il self-fetch non
  // esiste: lo saltiamo per evitare warning ingannevoli.
  if (!process.env.VERCEL) {
    const internalOrigin = `http://127.0.0.1:${process.env.PORT || "3000"}`
    for (const catalog of getWarmupCatalogs()) {
      const catalogUrl = `${internalOrigin}/catalog/${catalog.type}/${catalog.id}.json`
      void fetch(catalogUrl, { signal: AbortSignal.timeout(15000) }).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        log.warn(`Catalog warmup failed for ${catalog.id}`, { error: message })
      })
    }
  }
  return Response.json({ ok: true })
}
