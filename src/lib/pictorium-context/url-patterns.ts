import type { LandscapeServerDefaults } from "@/lib/server-defaults"
import type { PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { type ExtraBadgeFollowRank, type ExtraBadgeStyle, isExtraBadgeStyle, isExtraFollowRank } from "../badge-styles"
import { effectiveShapeDefaultAge, effectiveShapeDefaultAwardMode, effectiveShapeDefaultFreshScope, effectiveShapeDefaultLayoutOthers, effectiveShapeDefaultLayout } from "../poster-layout-resolve"
import { buildUrlPattern } from "../poster-url"

/**
 * Copyable poster URL templates (TMDB primary + IMDb fallback, Nuvio shape
 * variants). Without an open title (previewId null: home / Settings) the
 * template follows the live defaults; with a title open it follows the
 * current per-title state. Pure: extracted from usePictorium's useMemo.
 */
export type BuildUrlPatternsEditor = Pick<PosterEditorCtx,
  | "ageBadge"
  | "ageBadgeStyle"
  | "ageCountry"
  | "awardBadgeStyle"
  | "badgeFont"
  | "badgeGenre"
  | "badgeGenreShort"
  | "badgeSkipAnimationGenre"
  | "badgeSecondGenre"
  | "badgeItemTransforms"
  | "badgeQuality"
  | "badgeRating"
  | "badgeStyle"
  | "badgeYear"
  | "blurDarkness"
  | "blurEnabled"
  | "blurFade"
  | "blurIntensity"
  | "bottomAnchor"
  | "customBadge"
  | "customRatings"
  | "defaultAgeBadge"
  | "defaultAgeBadgeStyle"
  | "defaultAgeCountry"
  | "defaultAwardBadgeStyle"
  | "defaultBadgeFont"
  | "defaultBadgeGenre"
  | "defaultBadgeGenreShort"
  | "defaultBadgeSkipAnimationGenre"
  | "defaultBadgeSecondGenre"
  | "defaultBadgeItemTransforms"
  | "defaultFallbackGeometry"
  | "defaultBadgeOverflow"
  | "defaultBadgeQuality"
  | "defaultBadgeRating"
  | "defaultBadgeStyle"
  | "defaultBadgeYear"
  | "defaultBlurDarkness"
  | "defaultBlurEnabled"
  | "defaultBlurFade"
  | "defaultBlurIntensity"
  | "defaultBottomAnchor"
  | "defaultCustomRatings"
  | "defaultTitleLang"
  | "defaultDateFormat"
  | "defaultExtraBadgeAnchor"
  | "defaultExtraBadgeOffsetX"
  | "defaultExtraBadgeOffsetY"
  | "defaultExtraBadgeScale"
  | "defaultExtraBadgeStyle"
  | "defaultGenreBadgeOffsetX"
  | "defaultGenreBadgeOffsetY"
  | "defaultGenreBadgeScale"
  | "defaultGenreTopWhenFree"
  | "defaultGlobalBadges"
  | "defaultGradientHeight"
  | "defaultLogoAlign"
  | "defaultLogoAnchor"
  | "defaultNetworkLogo"
  | "defaultNetworkLogoFollowTitle"
  | "defaultNetworkLogoOffsetX"
  | "defaultNetworkLogoOffsetY"
  | "defaultNetworkLogoPosition"
  | "defaultNetworkLogoStyle"
  | "defaultNetworkLogoScale"
  | "defaultPosterFreshScope"
  | "defaultPosterLayoutOthers"
  | "defaultPosterLayout"
  | "defaultPosterShape"
  | "defaultPreRelease"
  | "defaultQualityAnchor"
  | "defaultSeparateAnchor"
  | "defaultQualityBadgeOffsetX"
  | "defaultQualityBadgeOffsetY"
  | "defaultQualityBadgeScale"
  | "defaultQualityBadgeStyle"
  | "defaultQualityGroupLayout"
  | "defaultRankingBadgeStyle"
  | "defaultRankingBadges"
  | "defaultRatingSources"
  | "defaultRibbonEnabled"
  | "defaultRibbonSide"
  | "defaultSepColor"
  | "defaultSeparateBadgeOffsetX"
  | "defaultSeparateBadgeOffsetY"
  | "defaultSeparateBadgeScale"
  | "defaultSeparateRatings"
  | "defaultSeparateRatingsStyle"
  | "defaultTintStrength"
  | "defaultTopBadgeAnchor"
  | "defaultTopBadgeOffsetX"
  | "defaultTopBadgeOffsetY"
  | "defaultTopBadgeScale"
  | "defaultTopShade"
  | "defaultTopShadeHeight"
  | "defaultLogoShadow"
  | "defaultUppercaseBottom"
  | "defaultGenreSeparator"
  | "defaultGenreStarTone"
  | "defaultUppercaseTop"
  | "defaultSeparateNativeScale"
  | "defaultSeparateRatingsMax"
  | "defaultShowVoteCounts"
  | "defaultVideoFormats"
  | "extraBadgeAnchor"
  | "extraBadgeOffsetX"
  | "extraBadgeOffsetY"
  | "extraBadgeScale"
  | "extraBadgeStyle"
  | "genreBadgeOffsetX"
  | "genreBadgeOffsetY"
  | "genreBadgeScale"
  | "globalBadges"
  | "gradientHeight"
  | "landscapeBlur"
  | "logoAlign"
  | "logoAnchor"
  | "networkLogo"
  | "networkLogoFollowTitle"
  | "networkLogoOffsetX"
  | "networkLogoOffsetY"
  | "networkLogoPosition"
  | "networkLogoStyle"
  | "networkLogoScale"
  | "posterFreshScope"
  | "posterLayoutOthers"
  | "posterLayout"
  | "posterShape"
  | "preRelease"
  | "qualityAnchor"
  | "separateAnchor"
  | "qualityBadgeOffsetX"
  | "qualityBadgeOffsetY"
  | "qualityBadgeScale"
  | "qualityBadgeStyle"
  | "qualityGroupLayout"
  | "rankingBadgeStyle"
  | "rankingBadges"
  | "ratingSources"
  | "titleRatingsMax"
  | "ribbonEnabled"
  | "ribbonSide"
  | "separateBadgeOffsetX"
  | "separateBadgeOffsetY"
  | "separateBadgeScale"
  | "separateRatings"
  | "separateRatingsStyle"
  | "tintStrength"
  | "topBadgeAnchor"
  | "topBadgeOffsetX"
  | "topBadgeOffsetY"
  | "topBadgeScale"
  | "topShade"
  | "topShadeHeight"
  | "videoFormats"
>

export interface BuildUrlPatternsInputs {
  currentUserId: string | null
  instanceHasMdblistKey: boolean
  instanceHasTmdbKey: boolean
  landscapeDefaults: LandscapeServerDefaults
  lang: string
  localConfigToken: string | null
  mdblistApiKey: string
  previewId: string | null
  serverKeyStatus: { tmdb: boolean; mdblist: boolean; tvdb: boolean; omdb: boolean; } | null
  tmdbKey: string
}

export function buildUrlPatterns(ed: BuildUrlPatternsEditor, p: BuildUrlPatternsInputs) {
  const {
    ageBadge,
    ageBadgeStyle,
    ageCountry,
    awardBadgeStyle,
    badgeFont,
    badgeGenre,
    badgeGenreShort,
    badgeSkipAnimationGenre,
    badgeSecondGenre,
    badgeItemTransforms,
    badgeQuality,
    badgeRating,
    badgeStyle,
    badgeYear,
    blurDarkness,
    blurEnabled,
    blurFade,
    blurIntensity,
    bottomAnchor,
    customBadge,
    customRatings,
    defaultAgeBadge,
    defaultAgeBadgeStyle,
    defaultAgeCountry,
    defaultAwardBadgeStyle,
    defaultBadgeFont,
    defaultBadgeGenre,
    defaultBadgeGenreShort,
    defaultBadgeSkipAnimationGenre,
    defaultBadgeSecondGenre,
    defaultBadgeItemTransforms,
    defaultFallbackGeometry,
    defaultBadgeOverflow,
    defaultBadgeQuality,
    defaultBadgeRating,
    defaultBadgeStyle,
    defaultBadgeYear,
    defaultBlurDarkness,
    defaultBlurEnabled,
    defaultBlurFade,
    defaultBlurIntensity,
    defaultBottomAnchor,
    defaultCustomRatings,
    defaultTitleLang,
    defaultDateFormat,
    defaultExtraBadgeAnchor,
    defaultExtraBadgeOffsetX,
    defaultExtraBadgeOffsetY,
    defaultExtraBadgeScale,
    defaultExtraBadgeStyle,
    defaultGenreBadgeOffsetX,
    defaultGenreBadgeOffsetY,
    defaultGenreBadgeScale,
    defaultGenreTopWhenFree,
    defaultGlobalBadges,
    defaultGradientHeight,
    defaultLogoAlign,
    defaultLogoAnchor,
    defaultNetworkLogo,
    defaultNetworkLogoFollowTitle,
    defaultNetworkLogoOffsetX,
    defaultNetworkLogoOffsetY,
    defaultNetworkLogoPosition,
    defaultNetworkLogoStyle,
    defaultNetworkLogoScale,
    defaultPosterFreshScope,
    defaultPosterLayoutOthers,
    defaultPosterLayout,
    defaultPosterShape,
    defaultPreRelease,
    defaultQualityAnchor,
    defaultSeparateAnchor,
    defaultQualityBadgeOffsetX,
    defaultQualityBadgeOffsetY,
    defaultQualityBadgeScale,
    defaultQualityBadgeStyle,
    defaultQualityGroupLayout,
    defaultRankingBadgeStyle,
    defaultRankingBadges,
    defaultRatingSources,
    defaultRibbonEnabled,
    defaultRibbonSide,
    defaultSepColor,
    defaultSeparateBadgeOffsetX,
    defaultSeparateBadgeOffsetY,
    defaultSeparateBadgeScale,
    defaultSeparateRatings,
    defaultSeparateRatingsStyle,
    defaultTintStrength,
    defaultTopBadgeAnchor,
    defaultTopBadgeOffsetX,
    defaultTopBadgeOffsetY,
    defaultTopBadgeScale,
    defaultTopShade,
    defaultTopShadeHeight,
    defaultLogoShadow,
    defaultUppercaseBottom,
    defaultGenreSeparator,
    defaultGenreStarTone,
    defaultUppercaseTop,
    defaultSeparateNativeScale,
    defaultSeparateRatingsMax,
    defaultShowVoteCounts,
    defaultVideoFormats,
    extraBadgeAnchor,
    extraBadgeOffsetX,
    extraBadgeOffsetY,
    extraBadgeScale,
    extraBadgeStyle,
    genreBadgeOffsetX,
    genreBadgeOffsetY,
    genreBadgeScale,
    globalBadges,
    gradientHeight,
    landscapeBlur,
    logoAlign,
    logoAnchor,
    networkLogo,
    networkLogoFollowTitle,
    networkLogoOffsetX,
    networkLogoOffsetY,
    networkLogoPosition,
    networkLogoStyle,
    networkLogoScale,
    posterFreshScope,
    posterLayoutOthers,
    posterLayout,
    posterShape,
    preRelease,
    qualityAnchor,
    separateAnchor,
    qualityBadgeOffsetX,
    qualityBadgeOffsetY,
    qualityBadgeScale,
    qualityBadgeStyle,
    qualityGroupLayout,
    rankingBadgeStyle,
    rankingBadges,
    ratingSources,
    titleRatingsMax,
    ribbonEnabled,
    ribbonSide,
    separateBadgeOffsetX,
    separateBadgeOffsetY,
    separateBadgeScale,
    separateRatings,
    separateRatingsStyle,
    tintStrength,
    topBadgeAnchor,
    topBadgeOffsetX,
    topBadgeOffsetY,
    topBadgeScale,
    topShade,
    topShadeHeight,
    videoFormats,
  } = ed
  const { currentUserId, instanceHasMdblistKey, instanceHasTmdbKey, landscapeDefaults, lang, localConfigToken, mdblistApiKey, previewId, serverKeyStatus, tmdbKey } = p
  const noPreview = !previewId
  // Template WYSIWYG: a titolo aperto la sfumatura segue il profilo del
  // formato in editing (landscapeBlur in orizzontale), come la preview.
  const tmplLandscape = !noPreview && posterShape === "landscape"
  // Badge età per i template senza titolo: il template segue il trio
  // effettivo per forma (`land ?? flat`, stessa regola della preview, di
  // layout/scope e del server) nella forma di consegna — un portrait ON
  // non accende mai un landscape e viceversa (WYSIWYG preview/template/
  // Stremio). A titolo aperto il live per-titolo vince (vedi base sotto).
  const deliveryAge = effectiveShapeDefaultAge(
    defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle,
    landscapeDefaults, defaultPosterShape === "landscape" ? "landscape" : "poster",
  )
  const deliveryAwardStyle = effectiveShapeDefaultAwardMode(
    defaultAwardBadgeStyle, landscapeDefaults,
    defaultPosterShape === "landscape" ? "landscape" : "poster",
  )
  const deliveryLandscape = noPreview && defaultPosterShape === "landscape"
  // Delivery-shape effective extra (task 3B2): a landscape profile that
  // OWNS the key — including explicit `null` (follow own rank) — shadows
  // the portrait flat so the template never bakes the portrait style into
  // the landscape URL (both builders omit `xbs`; the server ownership guard
  // then resolves the own-rank fallback — or the shared `config` token when
  // one travels — identically for preview and template).
  const tmplRawExtra = deliveryLandscape && landscapeDefaults != null && "extraBadgeStyle" in landscapeDefaults
    ? (landscapeDefaults as { extraBadgeStyle?: unknown }).extraBadgeStyle
    : undefined
  const tmplEffExtra = isExtraFollowRank(tmplRawExtra) || isExtraBadgeStyle(typeof tmplRawExtra === "string" ? tmplRawExtra : null)
    ? (tmplRawExtra as ExtraBadgeStyle | ExtraBadgeFollowRank)
    : defaultExtraBadgeStyle
  // Delivery-shape effective align: landscape profile override wins,
  // null/absent follows the flat, flat null (auto) stays omitted (the
  // server resolves landscape "left" itself — legacy URLs byte-identical).
  const tmplEffAlign = deliveryLandscape
    ? (landscapeDefaults?.logoAlign ?? defaultLogoAlign)
    : defaultLogoAlign
  // Delivery-shape effective quality group layout: the landscape profile
  // for a landscape delivery, otherwise the shared flat default.
  const tmplQgl = deliveryLandscape
    ? (landscapeDefaults?.qualityGroupLayout ?? defaultQualityGroupLayout)
    : defaultQualityGroupLayout
  const base = {
    globalBadges: noPreview ? defaultGlobalBadges : globalBadges,
    rankingBadges: noPreview ? defaultRankingBadges : rankingBadges,
    badgeStyle: noPreview ? defaultBadgeStyle : badgeStyle,
    rankingBadgeStyle: noPreview ? defaultRankingBadgeStyle : rankingBadgeStyle,
    extraBadgeStyle: noPreview ? tmplEffExtra : extraBadgeStyle,
    badgeFont: noPreview ? defaultBadgeFont : badgeFont,
    uppercaseBottom: defaultUppercaseBottom,
    genreSeparator: defaultGenreSeparator,
    genreStarTone: defaultGenreStarTone,
    uppercaseTop: defaultUppercaseTop,
    separateNativeScale: defaultSeparateNativeScale,
    showVoteCounts: defaultShowVoteCounts,
    sepColor: defaultSepColor,
    qualityBadgeStyle: noPreview ? defaultQualityBadgeStyle : qualityBadgeStyle,
    qualityGroupLayout: noPreview ? tmplQgl : qualityGroupLayout,
    videoFormats: noPreview ? defaultVideoFormats : (videoFormats ?? defaultVideoFormats),
    badgeGenre: noPreview ? defaultBadgeGenre : badgeGenre,
    badgeYear: noPreview ? defaultBadgeYear : badgeYear,
    badgeGenreShort: noPreview ? defaultBadgeGenreShort : badgeGenreShort,
    badgeSkipAnimationGenre: noPreview ? defaultBadgeSkipAnimationGenre : badgeSkipAnimationGenre,
    badgeSecondGenre: noPreview ? defaultBadgeSecondGenre : badgeSecondGenre,
    badgeRating: noPreview ? defaultBadgeRating : badgeRating,
    badgeQuality: noPreview ? defaultBadgeQuality : badgeQuality,
    // Badge età per-titolo: vedi tmplAge/deliveryAge sopra per i default;
    // a titolo aperto vince il live del titolo (già effettivo per forma),
    // senza titolo il default effettivo della forma di consegna.
    ageBadge: noPreview ? deliveryAge.ageBadge : ageBadge,
    ageCountry: noPreview ? deliveryAge.ageCountry : ageCountry,
    ageBadgeStyle: noPreview ? deliveryAge.ageBadgeStyle : ageBadgeStyle,
    // Modalità premi per-titolo: a titolo aperto vince il live (già
    // effettivo per forma), senza titolo il default effettivo di forma.
    awardBadgeStyle: noPreview ? deliveryAwardStyle : awardBadgeStyle,
    customRatings: noPreview ? defaultCustomRatings : customRatings,
    ratingSources: noPreview ? defaultRatingSources : ratingSources,
    separateRatingsMax: noPreview ? defaultSeparateRatingsMax : titleRatingsMax ?? defaultSeparateRatingsMax,
    separateRatings: noPreview ? defaultSeparateRatings : separateRatings,
    separateRatingsStyle: noPreview ? defaultSeparateRatingsStyle : separateRatingsStyle,
    customBadge,
    gradientHeight: noPreview ? defaultGradientHeight : tmplLandscape ? landscapeBlur.gradientHeight : gradientHeight,
    blurIntensity: noPreview ? defaultBlurIntensity : tmplLandscape ? landscapeBlur.blurIntensity : blurIntensity,
    blurFade: noPreview ? defaultBlurFade : tmplLandscape ? landscapeBlur.blurFade : blurFade,
    blurDarkness: noPreview ? defaultBlurDarkness : tmplLandscape ? landscapeBlur.blurDarkness : blurDarkness,
    blurEnabled: noPreview ? defaultBlurEnabled : tmplLandscape ? landscapeBlur.blurEnabled : blurEnabled,
    tintStrength: noPreview ? defaultTintStrength : tmplLandscape ? landscapeBlur.tintStrength : tintStrength,
    topShade: noPreview ? defaultTopShade : tmplLandscape ? landscapeBlur.topShade : topShade,
    topShadeHeight: noPreview ? defaultTopShadeHeight : tmplLandscape ? landscapeBlur.topShadeHeight : topShadeHeight,
    logoShadow: defaultLogoShadow,
    networkLogo: noPreview ? defaultNetworkLogo : networkLogo,
    networkLogoPosition: noPreview ? defaultNetworkLogoPosition : networkLogoPosition,
    networkLogoStyle: noPreview ? defaultNetworkLogoStyle : networkLogoStyle,
    logoAnchor: noPreview ? defaultLogoAnchor : logoAnchor,
    qualityAnchor: noPreview ? defaultQualityAnchor : qualityAnchor,
    separateAnchor: noPreview ? defaultSeparateAnchor : separateAnchor,
    topBadgeAnchor: noPreview ? defaultTopBadgeAnchor : topBadgeAnchor,
    extraBadgeAnchor: noPreview ? defaultExtraBadgeAnchor : extraBadgeAnchor,
    bottomAnchor: noPreview ? defaultBottomAnchor : bottomAnchor,
    networkLogoFollowTitle: noPreview ? defaultNetworkLogoFollowTitle : networkLogoFollowTitle,
    preRelease: noPreview ? defaultPreRelease : preRelease,
    ribbonSide: noPreview ? defaultRibbonSide : ribbonSide,
    ribbonEnabled: noPreview ? defaultRibbonEnabled : ribbonEnabled,
    posterShape: noPreview ? defaultPosterShape : posterShape,
    // Defaults-only template follows the effective per-shape default
    // (`land ?? flat`, same rule as the server and the open path): with a
    // landscape delivery default the baked layout is the landscape profile.
    // Known Nuvio limitation: `shape={shape}` templates bake this single
    // value for the default delivery shape — a divergent per-shape pair
    // (portrait standard / landscape fresh) cannot freeze both in one
    // explicit param; the dynamic shape then renders this baked value for
    // both shapes. Per-shape delivery needs follow-space (live) or
    // per-shape fixed templates. Same freeze rule for `posterFreshScope`
    // below (one baked scope per template).
    posterLayout: noPreview
      ? effectiveShapeDefaultLayout(defaultPosterLayout, landscapeDefaults, defaultPosterShape)
      : posterLayout,
    // Fresh scope: stessa regola del layout (land ?? flat) — i template
    // seguono il default effettivo per forma, come il server.
    posterFreshScope: noPreview
      ? effectiveShapeDefaultFreshScope(defaultPosterFreshScope, landscapeDefaults, defaultPosterShape)
      : posterFreshScope,
    posterLayoutOthers: noPreview
      ? effectiveShapeDefaultLayoutOthers(defaultPosterLayoutOthers, landscapeDefaults, defaultPosterShape)
      : posterLayoutOthers,
    logoAlign: noPreview ? (tmplEffAlign ?? undefined) : logoAlign,
    topBadgeScale: noPreview ? defaultTopBadgeScale : topBadgeScale,
    topBadgeOffsetX: noPreview ? defaultTopBadgeOffsetX : topBadgeOffsetX,
    topBadgeOffsetY: noPreview ? defaultTopBadgeOffsetY : topBadgeOffsetY,
    // Extra tuning: solo esplicito (null = fallback legacy classifica, template invariati).
    extraBadgeScale: noPreview ? (defaultExtraBadgeScale ?? undefined) : (extraBadgeScale ?? undefined),
    extraBadgeOffsetX: noPreview ? (defaultExtraBadgeOffsetX ?? undefined) : (extraBadgeOffsetX ?? undefined),
    extraBadgeOffsetY: noPreview ? (defaultExtraBadgeOffsetY ?? undefined) : (extraBadgeOffsetY ?? undefined),
    genreBadgeScale: noPreview ? defaultGenreBadgeScale : genreBadgeScale,
    qualityBadgeScale: noPreview ? defaultQualityBadgeScale : qualityBadgeScale,
    separateBadgeScale: noPreview ? defaultSeparateBadgeScale : separateBadgeScale,
    separateBadgeOffsetX: noPreview ? defaultSeparateBadgeOffsetX : separateBadgeOffsetX,
    separateBadgeOffsetY: noPreview ? defaultSeparateBadgeOffsetY : separateBadgeOffsetY,
    badgeItemTransforms: noPreview ? defaultBadgeItemTransforms : badgeItemTransforms,
    // Global (per-title geometry is shared by both layouts): the saved/draft
    // profile of the space defaults, explicit so a cleared draft stays cleared.
    fallbackGeometry: (deliveryLandscape || tmplLandscape ? landscapeDefaults?.fallbackGeometry : defaultFallbackGeometry) ?? null,
    networkLogoScale: noPreview ? defaultNetworkLogoScale : networkLogoScale,
    genreBadgeOffsetX: noPreview ? defaultGenreBadgeOffsetX : genreBadgeOffsetX,
    genreBadgeOffsetY: noPreview ? defaultGenreBadgeOffsetY : genreBadgeOffsetY,
    qualityBadgeOffsetX: noPreview ? defaultQualityBadgeOffsetX : qualityBadgeOffsetX,
    qualityBadgeOffsetY: noPreview ? defaultQualityBadgeOffsetY : qualityBadgeOffsetY,
    networkLogoOffsetX: noPreview ? defaultNetworkLogoOffsetX : networkLogoOffsetX,
    networkLogoOffsetY: noPreview ? defaultNetworkLogoOffsetY : networkLogoOffsetY,
    tmdbKey, lang, mdblistApiKey,
    titleLang: defaultTitleLang,
    dateFormat: defaultDateFormat,
    genreTopWhenFree: defaultGenreTopWhenFree,
    badgeOverflow: (defaultPosterShape === "landscape" ? landscapeDefaults?.badgeOverflow : undefined) ?? defaultBadgeOverflow,
    // AIO multi-user: `u=` nel template + niente chiavi in chiaro quando il
    // namespace le ha server-side (il server risolve da namespace).
    userId: currentUserId,
    // Spazi senza namespace (local-only): il token firmato porta cataloghi
    // e selezione Top 20 del device; assente altrove (template invariati).
    configToken: localConfigToken ?? undefined,
    // Instance presence: il server risolve dallo store d'istanza (o env), il
    // template non deve portare una chiave ridondante in chiaro. Mai valori
    // dal server: solo i booleani di presenza.
    omitApiKey: instanceHasTmdbKey || serverKeyStatus?.tmdb === true,
    omitMdblistKey: instanceHasMdblistKey || serverKeyStatus?.mdblist === true,
    // I template seguono sempre lo spazio: il builder omette i visuali (il
    // server li risolve dallo spazio/istanza).
    followSpace: true,
  }
  return {
    urlPattern: buildUrlPattern({ ...base, idPlaceholder: "{tmdb_id}" }),
    urlPatternImdb: buildUrlPattern({ ...base, idPlaceholder: "{imdb_id}" }),
    urlPatternAuto: buildUrlPattern({ ...base, idPlaceholder: "{tmdb_id|imdb_id}" }),
    urlPatternNuvio: buildUrlPattern({ ...base, idPlaceholder: "{tmdb_id}", shapePlaceholder: "{shape}" }),
    urlPatternNuvioImdb: buildUrlPattern({ ...base, idPlaceholder: "{imdb_id}", shapePlaceholder: "{shape}" }),
    urlPatternNuvioAuto: buildUrlPattern({ ...base, idPlaceholder: "{tmdb_id|imdb_id|id}", shapePlaceholder: "{shape}" }),
  }
}
