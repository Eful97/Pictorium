"use client"

import { dropTitleOwnedGeometry, parseFallbackGeometry, serializeFallbackGeometry } from "../fallback-geometry"
import { useState, useEffect, useCallback, useRef } from "react"
import type { Mapping } from "../types"
import { resolvePreviewFrameParam } from "../badge-frame"
import { effectiveShapeDefaultAge, effectiveShapeDefaultAwardMode } from "../poster-layout-resolve"
import { isCustomPosterUrl } from "../utils"
import { useAutoRootColors } from "../useAutoRootColors"
import { buildPreviewUrl } from "../poster-url"
import { pickDisplayGenres } from "../genre-select"
import { selectBestLogo } from "../logo-selection"
import { isTaiwanTitleLang, resolveTitleLang, selectLandscapeBackdrop } from "../title-language"
import type { useTrending } from "../useTrending"
import type { useNavigation } from "../useNavigation"
import { resolveAutoWordmark, sanitizeLogoText } from "../text-logo"
import type { MetaInfo } from "../context-types"
import type { Dispatch, SetStateAction } from "react"
import type { PosterEditorCtx } from "../contexts/PosterEditorContext"
import type { LocalConfigTokenStatus } from "../useLocalConfigToken"

/**
 * Editor preview URL: portrait base provenance (server-composed base versus
 * an explicit pick), the automatic wordmark, the preview URL builder, the
 * color gate on title open and the debounce of continuous tuning, plus the
 * poster color detection that feeds the gate.
 */
export function usePreviewUrl(editorCtx: PosterEditorCtx, {
  accentColor, autoAccentColor, accentColorTop, bottomEdgeColor, currentUserId, lang, localConfigToken,
  localConfigTokenStatus, mappingsMap, metaInfo, navigation, portraitBasePick, posterPickedKey,
  setAccentColor, setAutoAccentColor, setBottomEdgeColor, setTopEdgeColor, stremioPreview, stremioPreviewUrl,
  titleOrigLang, tmdbKey, topEdgeColor, trendRank, trending,
}: {
  accentColor: string | null
  autoAccentColor: string | null
  accentColorTop: string | null
  bottomEdgeColor: string | null
  currentUserId: string | null
  lang: string
  localConfigToken: string | null
  localConfigTokenStatus: LocalConfigTokenStatus
  mappingsMap: Map<string, Mapping>
  metaInfo: MetaInfo
  navigation: ReturnType<typeof useNavigation>
  portraitBasePick: { key: string; path: string; } | null
  posterPickedKey: string | null
  setAccentColor: Dispatch<SetStateAction<string | null>>
  setAutoAccentColor: Dispatch<SetStateAction<string | null>>
  setBottomEdgeColor: Dispatch<SetStateAction<string | null>>
  setTopEdgeColor: Dispatch<SetStateAction<string | null>>
  stremioPreview: boolean
  stremioPreviewUrl: string | null
  titleOrigLang: string | null
  tmdbKey: string
  topEdgeColor: string | null
  trendRank: number | null
  trending: ReturnType<typeof useTrending>
}) {
  const {
    globalBadges, rankingBadges, badgeGenre, badgeYear, badgeSkipAnimationGenre, badgeSecondGenre, badgeRating, badgeQuality, ageBadge, ageCountry,
    ageBadgeStyle, awardBadgeStyle, customRatings, ratingSources, titleRatingsMax, separateRatings, separateRatingsStyle,
    posterLayout, posterFreshScope, posterLayoutOthers, seasonalTheme, badgeStyle, rankingBadgeStyle, extraBadgeStyle, badgeFont,
    qualityBadgeStyle, qualityGroupLayout, videoFormats, customBadge, networkLogo, networkLogoPosition, networkLogoStyle,
    logoAnchor, qualityAnchor, networkFrame, qualityFrame, separateFrame, logoFrame, rankFrame, extraFrame, genreFrame, separateAnchor, topBadgeAnchor,
    extraBadgeAnchor, bottomAnchor, networkLogoFollowTitle, preRelease, ribbonSide, ribbonEnabled,
    posterShape, logoAlign, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultAwardBadgeStyle,
    defaultDisableCleanPosters, defaultPortraitBackdropFallback, defaultAutoWordmark, defaultUppercaseBottom, defaultGenreSeparator, defaultGenreStarTone,
    defaultUppercaseTop, defaultSeparateNativeScale, defaultShowVoteCounts, defaultSeparateRatingsMax, defaultSepColor, blurEnabled, landscapeBlur, landscape: landscapeDefaults,
    blurIntensity, tintStrength, topShade, topShadeHeight, blurFade, blurDarkness, gradientHeight,
    topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY,
    genreBadgeScale, qualityBadgeScale, separateBadgeScale, separateBadgeOffsetX, separateBadgeOffsetY,
    badgeItemTransforms, networkLogoScale, genreBadgeOffsetX, genreBadgeOffsetY, qualityBadgeOffsetX,
    qualityBadgeOffsetY, networkLogoOffsetX, networkLogoOffsetY, logoScale, logoScaleExplicit, logoOffsetX,
    logoOffsetY, logoDisabled, logoText, logoFont, backdrops, selectedBackdrop, backdropScale,
    backdropOffsetX, backdropOffsetY,
  } = editorCtx
  // Fallback-layout geometry profile of the ACTIVE shape: landscape owns its own
  // profile and never inherits the portrait one (canvas-bound).
  const savedFallbackGeometry = (posterShape === "landscape"
    ? landscapeDefaults?.fallbackGeometry
    : editorCtx.defaultFallbackGeometry) ?? null
  const globalGeometry: Record<string, unknown> = {
    logoScale: editorCtx.defaultLogoScale, logoOffsetX: editorCtx.defaultLogoOffsetX, logoOffsetY: editorCtx.defaultLogoOffsetY,
    genreBadgeScale: editorCtx.defaultGenreBadgeScale, genreBadgeOffsetX: editorCtx.defaultGenreBadgeOffsetX, genreBadgeOffsetY: editorCtx.defaultGenreBadgeOffsetY,
    qualityBadgeScale: editorCtx.defaultQualityBadgeScale, qualityBadgeOffsetX: editorCtx.defaultQualityBadgeOffsetX, qualityBadgeOffsetY: editorCtx.defaultQualityBadgeOffsetY,
    separateBadgeScale: editorCtx.defaultSeparateBadgeScale, separateBadgeOffsetX: editorCtx.defaultSeparateBadgeOffsetX, separateBadgeOffsetY: editorCtx.defaultSeparateBadgeOffsetY,
    networkLogoScale: editorCtx.defaultNetworkLogoScale, networkLogoOffsetX: editorCtx.defaultNetworkLogoOffsetX, networkLogoOffsetY: editorCtx.defaultNetworkLogoOffsetY,
    ...(posterShape === "landscape"
      ? Object.fromEntries(Object.entries(landscapeDefaults ?? {}).filter(([, v]) => v !== undefined))
      : {}),
  }
  const fallbackGeometry: string | null = serializeFallbackGeometry(dropTitleOwnedGeometry(
    parseFallbackGeometry(savedFallbackGeometry),
    {
      logoScale: logoScaleExplicit ? logoScale : null, logoOffsetX, logoOffsetY,
      genreBadgeScale, genreBadgeOffsetX, genreBadgeOffsetY,
      qualityBadgeScale, qualityBadgeOffsetX, qualityBadgeOffsetY,
      separateBadgeScale, separateBadgeOffsetX, separateBadgeOffsetY,
      networkLogoScale, networkLogoOffsetX, networkLogoOffsetY,
    },
    globalGeometry,
    posterShape === "landscape" ? "landscape" : "poster",
  )) || null
  const [previewUrl, setPreviewUrl] = useState("")
  // --- Base portrait scelta dal SERVER (ramo automatico senza poster clean) ---
  // Il renderer unico compone la base dal primo backdrop (crop 2:3 attention)
  // con il logo sopra. La preview non deve fissare `poster=`: lasciando
  // decidere lo stesso ramo, la parità è garantita per costruzione. Elegibilità
  // identica al ramo automatico (portrait, clean abilitati, nessun poster
  // clean, backdrops e loghi disponibili, base non custom) PIÙ la provenance:
  // un tile cliccato in griglia è una scelta esplicita e vince sempre, anche
  // ri-selezionando il poster in lingua.
  const selectedPosterKey = navigation.selected ? `${navigation.selected.media_type}:${navigation.selected.id}` : null
  const selectedPosterMapping = selectedPosterKey ? (mappingsMap.get(selectedPosterKey) ?? null) : null
  const savedPortraitBase = selectedPosterMapping?.portraitBackdropPath ?? null
  const posterPicked = selectedPosterKey !== null && posterPickedKey === selectedPosterKey
  // Scelta esplicita della base dal picker (solo per il titolo in editing).
  const portraitBaseChoice = selectedPosterKey !== null && portraitBasePick?.key === selectedPosterKey
    ? portraitBasePick.path
    : null
  // Eleggibilità della base da backdrop: stessa del ramo automatico del
  // renderer (portrait, base non custom, titolo senza poster clean con clean
  // abilitati, backdrops e una sorgente titolo) più i mapping che hanno già la
  // base congelata (`portraitBackdropPath`: stesso backdrop, stesso crop).
  // Sorgente titolo = logo TMDB oppure wordmark automatico (stessa scelta del
  // server: senza logo il titolo composto è il wordmark automatico).
  // I mapping salvati prima di quel campo restano sul poster (nessuna
  // migrazione).
  const autoWordmarkSource = navigation.selected
    ? resolveAutoWordmark({
      enabled: defaultAutoWordmark,
      preserveCase: isTaiwanTitleLang(resolveTitleLang(lang, editorCtx.defaultTitleLang)),
      title: navigation.selected.title || navigation.selected.name || null,
      hasImageLogo: false,
      hasTypedText: false,
      logoDisabled: false,
      baseIsTextless: true,
    })
    : null
  const portraitBaseEligible = posterShape !== "landscape"
    && !!navigation.selected
    && !!navigation.previewPoster
    && !isCustomPosterUrl(navigation.previewPoster.file_path)
    && (savedPortraitBase !== null
      || (!selectedPosterMapping
        && !defaultDisableCleanPosters
        && defaultPortraitBackdropFallback
        && !navigation.posters.some((p) => p.iso_639_1 === null)
        && (isTaiwanTitleLang(resolveTitleLang(lang, editorCtx.defaultTitleLang)) ? backdrops.some((b) => b.iso_639_1 === null) : backdrops.length > 0)
        && (!!selectBestLogo(navigation.logos, resolveTitleLang(lang, editorCtx.defaultTitleLang), titleOrigLang) || autoWordmarkSource !== null)))
  // Provenienza: un tile di poster cliccato in griglia è una scelta esplicita
  // e vince sulla base decisa dal server; una scelta di backdrop fatta dopo
  // (picker) è altrettanto esplicita e riporta la base sul backdrop.
  const previewBaseAuto = portraitBaseEligible && (!posterPicked || portraitBaseChoice !== null)
  // Picker visibile anche con un poster scelto: tornare alla base da backdrop
  // deve restare possibile (guardia: serve almeno un backdrop clean).
  const portraitBasePickable = portraitBaseEligible && backdrops.some((b) => b.iso_639_1 === null)
  // Backdrop da congelare al save (null = base = poster). Titolo già salvato:
  // si conserva il suo path; titolo nuovo: la scelta del picker o la stessa
  // scelta del server (primo backdrop clean, poi il primo in qualsiasi lingua).
  const portraitBaseBackdropPath = previewBaseAuto
    ? (portraitBaseChoice ?? savedPortraitBase ?? backdrops.find((b) => b.iso_639_1 === null)?.file_path ?? backdrops[0]?.file_path ?? null)
    : null
  // Logo che il renderer compone sulla base auto: senza, il crop salvato
  // sarebbe un'immagine senza titolo su Stremio. Congelato al save solo se
  // l'editor non ha un logo scelto e non l'ha disattivato (stessa selezione
  // condivisa del ramo automatico; silenziosa qui: è in render scope, il log
  // lo emette il server).
  const portraitBaseLogoPath = previewBaseAuto && !navigation.selectedLogo && !logoDisabled
    ? (selectBestLogo(navigation.logos, resolveTitleLang(lang, editorCtx.defaultTitleLang), titleOrigLang)?.file_path ?? null)
    : null
  // Wordmark automatico della preview: nessun logo immagine, nessun testo
  // digitato, nessun logo disattivato e base senza titolo cotto (poster clean,
  // base auto, o backdrop del landscape). Il testo NON viene emesso: viaggia
  // solo `lauto=1` e il server lo deriva dal titolo (il save non eredita mai
  // un wordmark automatico). `true`/`false` stabile per le deps del callback.
  const landscapeBackdrop = posterShape === "landscape"
    ? selectedBackdrop ?? selectLandscapeBackdrop(backdrops, resolveTitleLang(lang, editorCtx.defaultTitleLang), titleOrigLang, editorCtx.defaultDisableCleanBackdrops)
    : null
  const backdropHasPrintedTitle = !!landscapeBackdrop?.iso_639_1 && !isCustomPosterUrl(landscapeBackdrop.file_path)
  const hideAutoLogo = !!landscapeBackdrop?.iso_639_1 && editorCtx.logoAutoSelected
  const previewLogo = backdropHasPrintedTitle || hideAutoLogo ? null : navigation.selectedLogo
  const previewLogoText = logoDisabled || backdropHasPrintedTitle ? null : logoText
  const autoWordmark = resolveAutoWordmark({
    enabled: defaultAutoWordmark,
    preserveCase: isTaiwanTitleLang(resolveTitleLang(lang, editorCtx.defaultTitleLang)),
    title: navigation.selected ? (navigation.selected.title || navigation.selected.name || null) : null,
    hasImageLogo: !!previewLogo,
    hasTypedText: !!sanitizeLogoText(previewLogoText),
    logoDisabled,
    baseIsTextless: posterShape === "landscape"
      ? !landscapeBackdrop || (landscapeBackdrop.iso_639_1 === null && !isCustomPosterUrl(landscapeBackdrop.file_path))
      : previewBaseAuto || (!!navigation.previewPoster
        && navigation.previewPoster.iso_639_1 === null
        && !isCustomPosterUrl(navigation.previewPoster.file_path)),
  }) !== null

  const buildPreviewUrlCb = useCallback(() => {
    // Token suspend: while the device config is minting (or failed), no
    // preview is (re)built — the server would resolve the empty namespace
    // instead of the device selection. The effect below refires on ready.
    if (localConfigTokenStatus === "pending" || localConfigTokenStatus === "error") return
    // Toggle Stremio attivo e URL risolto: mostra l'artefatto finale vero.
    // In caricamento (null) resta l'editor: niente flash vuoto.
    if (stremioPreview && stremioPreviewUrl) {
      setPreviewUrl(stremioPreviewUrl)
      return
    }
    // Profili sfumatura per formato: in landscape la preview mostra i valori
    // live della sezione Orizzontale (quelli salvati nel profilo), in
    // portrait i flat. Tinta e ombra superiore restano condivise (flat).
    const isLandscapePreview = posterShape === "landscape"
    // Badge età per-titolo: la preview segue il live del titolo in editing
    // (già effettivo per formato all'apertura e allo switch — mapping >
    // default di forma), così la query esplicita vince sul server per la
    // forma mostrata (WYSIWYG). Senza titolo si segue il default di forma.
    const previewAgeDefaults = effectiveShapeDefaultAge(
      defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle,
      landscapeDefaults, isLandscapePreview ? "landscape" : "poster",
    )
    const previewAgeBadge = navigation.selected ? ageBadge : previewAgeDefaults.ageBadge
    const previewAgeCountry = navigation.selected ? ageCountry : previewAgeDefaults.ageCountry
    const previewAgeBadgeStyle = navigation.selected ? ageBadgeStyle : previewAgeDefaults.ageBadgeStyle
    const previewAwardBadgeStyle = navigation.selected
      ? awardBadgeStyle
      : effectiveShapeDefaultAwardMode(defaultAwardBadgeStyle, landscapeDefaults, isLandscapePreview ? "landscape" : "poster")
    // Retired Badge Lab (custom badge library removed): no staged family
    // bindings travel in preview URLs (the renderer ignores them anyway).
    // Base portrait dal server: vedi previewBaseAuto (provenance
    // `posterPickedKey` inclusa). La preview non emette `poster=` quando la
    // base la decide il renderer unico (stessi byte di Stremio).
    const url = buildPreviewUrl(
      {
        selected: navigation.selected,
        previewPoster: navigation.previewPoster,
        previewBaseAuto,
        // Scelta live del backdrop che alimenta la base verticale: viaggia
        // come `pbase` (il server croppa quel backdrop) e diventa
        // `portraitBackdropPath` al save. Solo in base auto (clean abilitati e
        // base composta dal renderer) e mai per il path già salvato, che il
        // server risolve dal mapping.
        portraitBasePath: previewBaseAuto && portraitBaseChoice !== null && portraitBaseChoice !== savedPortraitBase
          ? portraitBaseChoice
          : null,
        selectedLogo: previewLogo,
        // Text-as-logo: il wordmark digitato viaggia come `ltext`/`lfont`
        // (il server lo renderizza con i font del bundle, stesso renderer
        // della preview e di Stremio). Vince sul logo immagine selezionato;
        // con i loghi disattivati non viaggia (il testo resta in editor e
        // torna riattivandoli, come per il logo immagine).
        logoText: previewLogoText,
        logoFont,
        // Wordmark automatico (nessun logo TMDB, base textless): solo il flag,
        // mai il testo. Logo immagine/testo digitato/disattivato hanno
        // precedenza e lo spengono (`autoWordmark` è già il risultato).
        autoWordmark,
        selectedBackdrop,
        // Contesto effimero lista di origine (vedi useNavigation) sotto la
        // scelta per-titolo in editing (`seasonalThemeChoice`): guida il
        // `theme=` della preview, stesso renderer di Stremio (WYSIWYG).
        seasonalTheme: navigation.seasonalTheme,
        seasonalThemeChoice: seasonalTheme ?? null,
        logoScale, logoOffsetX, logoOffsetY,
        // Correzione c1: gli auto emettono il sentinel `scale=0` (il server
        // risolve Fresh-100 vs aspect dal rank mostrato); gli espliciti il valore.
        logoScaleIsAuto: !logoScaleExplicit,
        backdropScale, backdropOffsetX, backdropOffsetY,
        metaInfo, trendRank, mdblistAnimeList: trending.mdblistAnimeList,
        topEdgeColor, bottomEdgeColor, accentColor, autoAccentColor, accentColorTop, lang, tmdbKey,
        region: editorCtx.defaultRegion,
        // Rank/region effimeri di lista (decisione A): la preview usa lo
        // stesso snapshot Stremio della riga cliccata (stesso `rk=`/`region=`).
        listRank: navigation.listRank ?? null,
        listRegion: navigation.listRegion ?? null,
        titleLang: editorCtx.defaultTitleLang,
        dateFormat: editorCtx.defaultDateFormat,
        // Preview WYSIWYG nel namespace (altrimenti mostra il globale).
        userId: currentUserId,
      },
      { globalBadges, rankingBadges, badgeStyle, rankingBadgeStyle, extraBadgeStyle, badgeFont, uppercaseBottom: defaultUppercaseBottom, genreSeparator: defaultGenreSeparator, genreStarTone: defaultGenreStarTone, uppercaseTop: defaultUppercaseTop, separateNativeScale: defaultSeparateNativeScale, showVoteCounts: defaultShowVoteCounts, separateRatingsMax: titleRatingsMax ?? defaultSeparateRatingsMax, sepColor: defaultSepColor, qualityBadgeStyle, qualityGroupLayout, videoFormats, badgeGenre, badgeYear, badgeSkipAnimationGenre, badgeSecondGenre, badgeRating, badgeQuality, ageBadge: previewAgeBadge, ageCountry: previewAgeCountry, ageBadgeStyle: previewAgeBadgeStyle, awardBadgeStyle: previewAwardBadgeStyle, customRatings, ratingSources, separateRatings, separateRatingsStyle, posterLayout, posterFreshScope, posterLayoutOthers, customBadge, disabledContentTags: editorCtx.defaultDisabledContentTags ?? undefined, disabledNetworks: editorCtx.defaultDisabledNetworks ?? undefined, watchProviders: isLandscapePreview ? editorCtx.defaultWatchProvidersLandscape : editorCtx.defaultWatchProviders, watchProvidersMax: editorCtx.defaultWatchProvidersMax, watchRegion: editorCtx.defaultWatchRegion, typeIcon: isLandscapePreview ? editorCtx.defaultTypeIconLandscape : editorCtx.defaultTypeIcon, rankTrend: isLandscapePreview ? editorCtx.defaultRankTrendLandscape : editorCtx.defaultRankTrend, gradientHeight: isLandscapePreview ? landscapeBlur.gradientHeight : gradientHeight, blurIntensity: isLandscapePreview ? landscapeBlur.blurIntensity : blurIntensity, blurFade: isLandscapePreview ? landscapeBlur.blurFade : blurFade, blurDarkness: isLandscapePreview ? landscapeBlur.blurDarkness : blurDarkness, blurEnabled: isLandscapePreview ? landscapeBlur.blurEnabled : blurEnabled, tintStrength: isLandscapePreview ? landscapeBlur.tintStrength : tintStrength, topShade: isLandscapePreview ? landscapeBlur.topShade : topShade, topShadeHeight: isLandscapePreview ? landscapeBlur.topShadeHeight : topShadeHeight, logoShadow: editorCtx.defaultLogoShadow, networkLogo, networkLogoPosition, networkLogoStyle, logoAnchor, qualityAnchor, networkFrame: resolvePreviewFrameParam("network", isLandscapePreview ? "landscape" : "poster", networkFrame, isLandscapePreview ? editorCtx.defaultNetworkFrameLandscape : editorCtx.defaultNetworkFrame), qualityFrame: resolvePreviewFrameParam("quality", isLandscapePreview ? "landscape" : "poster", qualityFrame, isLandscapePreview ? editorCtx.defaultQualityFrameLandscape : editorCtx.defaultQualityFrame), separateFrame: resolvePreviewFrameParam("separate", isLandscapePreview ? "landscape" : "poster", separateFrame, isLandscapePreview ? editorCtx.defaultSeparateFrameLandscape : editorCtx.defaultSeparateFrame), logoFrame: resolvePreviewFrameParam("logo", isLandscapePreview ? "landscape" : "poster", logoFrame, isLandscapePreview ? editorCtx.defaultLogoFrameLandscape : editorCtx.defaultLogoFrame), rankFrame: resolvePreviewFrameParam("rank", isLandscapePreview ? "landscape" : "poster", rankFrame, isLandscapePreview ? editorCtx.defaultRankFrameLandscape : editorCtx.defaultRankFrame), extraFrame: resolvePreviewFrameParam("extra", isLandscapePreview ? "landscape" : "poster", extraFrame, isLandscapePreview ? editorCtx.defaultExtraFrameLandscape : editorCtx.defaultExtraFrame), genreFrame: resolvePreviewFrameParam("genre", isLandscapePreview ? "landscape" : "poster", genreFrame, isLandscapePreview ? editorCtx.defaultGenreFrameLandscape : editorCtx.defaultGenreFrame), separateAnchor, topBadgeAnchor, extraBadgeAnchor, bottomAnchor, networkLogoFollowTitle, preRelease, ribbonSide, ribbonEnabled, posterShape, logoAlign, topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale: extraBadgeScale ?? undefined, extraBadgeOffsetX: extraBadgeOffsetX ?? undefined, extraBadgeOffsetY: extraBadgeOffsetY ?? undefined, genreBadgeScale, qualityBadgeScale, networkLogoScale, separateBadgeScale, separateBadgeOffsetX, separateBadgeOffsetY, badgeItemTransforms, fallbackGeometry, genreBadgeOffsetX, genreBadgeOffsetY, qualityBadgeOffsetX, qualityBadgeOffsetY, networkLogoOffsetX, networkLogoOffsetY, genreTopWhenFree: editorCtx.defaultGenreTopWhenFree, badgeOverflow: editorCtx.defaultBadgeOverflow },
      localConfigToken,
    )
    setPreviewUrl(url)
  }, [stremioPreview, networkFrame, qualityFrame, separateFrame, logoFrame, rankFrame, extraFrame, genreFrame, editorCtx.defaultNetworkFrame, editorCtx.defaultQualityFrame, editorCtx.defaultSeparateFrame, editorCtx.defaultLogoFrame, editorCtx.defaultRankFrame, editorCtx.defaultExtraFrame, editorCtx.defaultGenreFrame, editorCtx.defaultNetworkFrameLandscape, editorCtx.defaultQualityFrameLandscape, editorCtx.defaultSeparateFrameLandscape, editorCtx.defaultLogoFrameLandscape, editorCtx.defaultRankFrameLandscape, editorCtx.defaultExtraFrameLandscape, editorCtx.defaultGenreFrameLandscape, stremioPreviewUrl, navigation.selected, navigation.previewPoster, previewLogo, navigation.seasonalTheme, navigation.listRank, navigation.listRegion, seasonalTheme, selectedBackdrop,
    previewBaseAuto, portraitBaseChoice, savedPortraitBase, previewLogoText, logoFont, autoWordmark,
    logoScale, logoScaleExplicit, logoOffsetX, logoOffsetY, backdropScale, backdropOffsetX, backdropOffsetY,
    metaInfo, trendRank, trending.mdblistAnimeList, topEdgeColor, bottomEdgeColor, accentColor, autoAccentColor, accentColorTop, lang, tmdbKey,
    editorCtx.defaultRegion, editorCtx.defaultTitleLang, editorCtx.defaultDateFormat, editorCtx.defaultGenreTopWhenFree, editorCtx.defaultBadgeOverflow, currentUserId, localConfigToken, localConfigTokenStatus,
    editorCtx.defaultLogoShadow, defaultUppercaseBottom, defaultGenreSeparator, defaultGenreStarTone, defaultUppercaseTop, defaultSeparateNativeScale, defaultShowVoteCounts, defaultSeparateRatingsMax, defaultSepColor, globalBadges, rankingBadges, badgeStyle, rankingBadgeStyle, extraBadgeStyle, badgeFont, qualityBadgeStyle, qualityGroupLayout, videoFormats, badgeGenre, badgeYear, badgeSkipAnimationGenre, badgeSecondGenre, badgeRating, badgeQuality, ageBadge, ageCountry, ageBadgeStyle, awardBadgeStyle, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultAwardBadgeStyle, customRatings, ratingSources, titleRatingsMax, separateRatings, separateRatingsStyle, posterLayout, posterFreshScope, posterLayoutOthers, customBadge, editorCtx.defaultDisabledContentTags, editorCtx.defaultDisabledNetworks, editorCtx.defaultWatchProviders, editorCtx.defaultWatchProvidersLandscape, editorCtx.defaultWatchProvidersMax, editorCtx.defaultWatchRegion, editorCtx.defaultTypeIcon, editorCtx.defaultTypeIconLandscape, editorCtx.defaultRankTrend, editorCtx.defaultRankTrendLandscape, gradientHeight, blurIntensity, blurFade, blurDarkness, blurEnabled, landscapeBlur, landscapeDefaults, tintStrength, topShade, topShadeHeight, networkLogo, networkLogoPosition, networkLogoStyle, logoAnchor, qualityAnchor, separateAnchor, topBadgeAnchor, extraBadgeAnchor, bottomAnchor, networkLogoFollowTitle, preRelease, ribbonSide, ribbonEnabled, posterShape, logoAlign, topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, genreBadgeScale, qualityBadgeScale, networkLogoScale, separateBadgeScale, separateBadgeOffsetX, separateBadgeOffsetY, badgeItemTransforms, fallbackGeometry, genreBadgeOffsetX, genreBadgeOffsetY, qualityBadgeOffsetX, qualityBadgeOffsetY, networkLogoOffsetX, networkLogoOffsetY])

  // H2: gate anti stale-color. All'apertura di un titolo la preview non si
  // costruisce finché useRootColors non ha risolto i colori del poster
  // CORRENTE (ref sotto): senza, il primo frame usa topEdge/bottomEdge del
  // titolo precedente e ogni apertura costa due render server. Il reset
  // azzera i bordi al cambio titolo così il primo build usa i colori
  // calcolati dal server sui byte correnti (nessun frame stale).
  const colorsResolvedForRef = useRef<string | null>(null)
  const handleColorsResolved = useCallback((posterKey: string | null) => {
    colorsResolvedForRef.current = posterKey
  }, [])
  const selectedTitleKey = navigation.selected ? `${navigation.selected.media_type}:${navigation.selected.id}` : null
  useEffect(() => {
    colorsResolvedForRef.current = null
    setTopEdgeColor(null)
    setBottomEdgeColor(null)
  }, [selectedTitleKey, setBottomEdgeColor, setTopEdgeColor])

  // A1: trailing debounce della preview URL (200ms). Ogni tick di slider
  // cambia l'identità di buildPreviewUrlCb → senza debounce ogni pixel di
  // drag genera una URL e un render server (storm). Il timer si resetta a
  // ogni tick: solo l'ultimo stato dopo la pausa fa partire XHR + sharp.
  // Le scelte DISCRETE (poster/backdrop/logo, badge e stili, toggle) cambiano
  // il render in un colpo solo: bypassano il debounce e aggiornano la preview
  // subito (nessuna attesa di 200ms). Il tuning continuo (scale/offset/
  // gradiente/blur/tinta/ombre, drag) resta sul trailing debounce.
  // Cambio di titolo selezionato = fire immediato (niente attesa).
  const lastPreviewSelectedId = useRef<number | null>(null)
  const lastDiscretePreviewSignature = useRef<string>("")
  useEffect(() => {
    if (!navigation.selected) { lastPreviewSelectedId.current = null; lastDiscretePreviewSignature.current = ""; setPreviewUrl(""); return }
    const selectedId = navigation.selected.id
    const openingTitle = lastPreviewSelectedId.current !== selectedId
    // Firma delle sole scelte discrete: identità (poster/backdrop/logo) e
    // selettori che cambiano il render in un'unica transizione. Il tuning
    // continuo è escluso di proposito e resta sul debounce sotto; anche il
    // testo logo digitato resta sul debounce (è un input per-keystroke).
    const discreteSignature = [
      navigation.previewPoster?.file_path ?? "",
      navigation.selectedLogo?.file_path ?? "",
      selectedBackdrop?.file_path ?? "",
      previewBaseAuto ? "1" : "0",
      portraitBaseChoice ?? "",
      savedPortraitBase ?? "",
      logoFont,
      logoDisabled ? "1" : "0",
      autoWordmark ? "1" : "0",
      customBadge,
      awardBadgeStyle,
      badgeStyle,
      rankingBadgeStyle,
      extraBadgeStyle,
      ageBadgeStyle,
      badgeFont,
      qualityBadgeStyle,
      separateRatingsStyle,
      posterLayout,
      posterFreshScope,
      posterLayoutOthers,
      videoFormats ? videoFormats.join(",") : "",
      globalBadges ? "1" : "0",
      rankingBadges ? "1" : "0",
      separateRatings ? "1" : "0",
      customRatings ? "1" : "0",
      preRelease ? "1" : "0",
      posterShape,
    ].join("|")
    const discreteChanged = discreteSignature !== lastDiscretePreviewSignature.current
    lastDiscretePreviewSignature.current = discreteSignature
    // H2 gate: aspetta i colori del poster corrente prima di costruire.
    // Senza poster (titolo senza immagini) nessun wait: gateKey null passa.
    const gatePoster = posterShape === "landscape" ? (selectedBackdrop ?? navigation.previewPoster) : navigation.previewPoster
    const gateKey = gatePoster?.file_path ?? null
    // Solo il PRIMO build di un titolo appena aperto aspetta i colori: gli
    // edit live dello stesso titolo (slider continui e scelte discrete)
    // seguono il ramo sotto (immediato o trailing debounce), altrimenti ogni
    // modifica riparte dall'attesa e la preview non raggiunge lo stato live
    // finché i colori non si risolvono.
    if (openingTitle && gateKey && colorsResolvedForRef.current !== gateKey) {
      // Liveness fallback: se il thumb non si carica mai (CDN bloccato,
      // jsdom nei test) i colori non si risolvono e senza questo ramo la
      // preview resterebbe vuota per sempre. Dopo il wait si costruisce
      // comunque coi colori calcolati dal server sui byte correnti — il
      // reset sopra garantisce che non siano mai quelli del titolo
      // precedente (mai uno stale frame, solo un build in più nel caso
      // patologico). Il titolo si considera aperto solo qui: il gate è
      // one-shot per apertura, non per ogni rebuild.
      const timer = setTimeout(() => {
        lastPreviewSelectedId.current = selectedId
        if (colorsResolvedForRef.current !== gateKey) buildPreviewUrlCb()
      }, 1000)
      return () => clearTimeout(timer)
    }
    if (openingTitle) {
      lastPreviewSelectedId.current = selectedId
      buildPreviewUrlCb()
      return
    }
    // Scelta discreta (badge/stile/toggle/poster): nessuna attesa, il render
    // parte subito. Solo il tuning continuo resta sul trailing debounce.
    if (discreteChanged) {
      buildPreviewUrlCb()
      return
    }
    const timer = setTimeout(buildPreviewUrlCb, 200)
    return () => clearTimeout(timer)
  }, [navigation.selected, navigation.previewPoster, navigation.selectedLogo, buildPreviewUrlCb, posterShape, selectedBackdrop,
    // Le scelte discrete sono già deps di buildPreviewUrlCb (l'identità cambia
    // con loro): dichiararle qui rende esplicita la firma e tiene il lint pulito,
    // senza aggiungere esecuzioni rispetto a prima.
    previewBaseAuto, portraitBaseChoice, savedPortraitBase, logoFont, logoDisabled, autoWordmark,
    customBadge, awardBadgeStyle, badgeStyle, rankingBadgeStyle, extraBadgeStyle, ageBadgeStyle, badgeFont,
    qualityBadgeStyle, separateRatingsStyle, posterLayout, posterFreshScope, posterLayoutOthers, videoFormats,
    globalBadges, rankingBadges, separateRatings, customRatings, preRelease])

  // --- Color detection ---
  useAutoRootColors({
    posterShape,
    selectedBackdrop,
    previewPoster: navigation.previewPoster,
    // L'accento segue il genere MOSTRATO (stesso criterio del server).
    firstGenreName: pickDisplayGenres(metaInfo.genres, { skipAnimation: badgeSkipAnimationGenre === true }).primary?.name,
    lang,
    accentColor,
    autoAccentColor,
    setAccentColor,
    setAutoAccentColor,
    setTopEdgeColor,
    setBottomEdgeColor,
    onResolved: handleColorsResolved,
  })
  return { previewUrl, portraitBasePickable, portraitBaseBackdropPath, portraitBaseLogoPath }
}
