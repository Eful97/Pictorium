import type { LandscapeServerDefaults } from "@/lib/server-defaults"
import type { useNavigation } from "../useNavigation"
import type { PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { BADGE_FRAME_FAMILIES, BADGE_FRAME_REGISTRY, frameShapeApplies } from "@/lib/badge-frame"
import { sanitizeEpisodeThumbnailStills } from "../episode-stills"
import { defaultFadeForPoster, defaultHeightForPoster } from "../gradient-presets"
import { autoLogoSelection, logoEffectiveAutoScale } from "../logo-selection"
import { resolveOpenPosterFreshScope, resolveOpenPosterLayoutOthers, resolveOpenPosterLayout } from "../poster-layout-resolve"
import { isTaiwanArtwork, isTaiwanTitleLang, taiwanTitleArtworkPool } from "../title-language"
import { TEXT_LOGO_DEFAULT_FONT, resolveAutoWordmark } from "../text-logo"
import { isTvdbArtworkUrl } from "../tvdb-gallery-types"
import { type Mapping, type PosterShape, type SearchResult, type TMDBImage, effectiveMappingForShape } from "../types"
import { type ImageLists, isCustomPosterUrl } from "../utils"

/**
 * Apply a freshly loaded title (images + details) to the editor state:
 * poster/logo/backdrop picks, per-title mapping values or the shape
 * defaults, and the original-language tracking.
 *
 * Extracted verbatim from usePictorium (`applyLoadedSelection`): same body, with the hook
 * state it reads passed in explicitly.
 */
export type ApplyLoadedSelectionImplEditor = Pick<PosterEditorCtx,
  | "defaultAutoWordmark"
  | "defaultBlurFade"
  | "defaultBottomAnchor"
  | "defaultDisableCleanPosters"
  | "defaultExtraBadgeAnchor"
  | "defaultGradientHeight"
  | "defaultLogoAnchor"
  | "defaultNetworkLogo"
  | "defaultNetworkLogoPosition"
  | "defaultNetworkLogoStyle"
  | "defaultPosterFreshScope"
  | "defaultPosterLayoutOthers"
  | "defaultPosterLayout"
  | "defaultPosterShape"
  | "defaultQualityAnchor"
  | "defaultSeparateAnchor"
  | "defaultTopBadgeAnchor"
  | "loadDefaultsToState"
  | "setBlurFade"
  | "setBottomAnchor"
  | "setEpisodeGroupId"
  | "setEpisodeThumbnailStills"
  | "setExtraBadgeAnchor"
  | "setGradientHeight"
  | "setLogoAnchor"
  | "setLogoAutoSelected"
  | "setLogoDisabled"
  | "setLogoFont"
  | "setLogoScale"
  | "setLogoText"
  | "setNetworkLogo"
  | "setNetworkLogoPosition"
  | "setNetworkLogoStyle"
  | "setQualityAnchor"
  | "setFrame"
  | "setSeparateAnchor"
  | "setSelectedBackdrop"
  | "setThumbnailRotationOverride"
  | "setTopBadgeAnchor"
>

export interface ApplyLoadedSelectionImplInputs {
  applyFreshLandscapeDefaults: () => void
  data: ImageLists
  details: { original_language: string; title?: string | null; name?: string | null; }
  item: SearchResult
  landscapeDefaults: LandscapeServerDefaults
  /** Language of the title artwork (logos and printed-title posters). */
  titleLang: string
  logoScaleDefaultFor: (shape: string) => number | null
  mappingOverride: Mapping | null | undefined
  mappingsMap: Map<string, Mapping>
  navigation: ReturnType<typeof useNavigation>
  openShapeOverride: PosterShape | undefined
  /** Stored record, settings-only ones included (`mappingsMap` has posters only). */
  savedRecord: Mapping | null
  setTitleOrigLang: React.Dispatch<React.SetStateAction<string | null>>
  skipDefaultsSync: boolean
}

export function applyLoadedSelectionImpl(ed: ApplyLoadedSelectionImplEditor, p: ApplyLoadedSelectionImplInputs) {
  const {
    defaultAutoWordmark,
    defaultBlurFade,
    defaultBottomAnchor,
    defaultDisableCleanPosters,
    defaultExtraBadgeAnchor,
    defaultGradientHeight,
    defaultLogoAnchor,
    defaultNetworkLogo,
    defaultNetworkLogoPosition,
    defaultNetworkLogoStyle,
    defaultPosterFreshScope,
    defaultPosterLayoutOthers,
    defaultPosterLayout,
    defaultPosterShape,
    defaultQualityAnchor,
    defaultSeparateAnchor,
    defaultTopBadgeAnchor,
    loadDefaultsToState,
    setBlurFade,
    setBottomAnchor,
    setEpisodeGroupId,
    setEpisodeThumbnailStills,
    setExtraBadgeAnchor,
    setGradientHeight,
    setLogoAnchor,
    setLogoAutoSelected,
    setLogoDisabled,
    setLogoFont,
    setLogoScale,
    setLogoText,
    setNetworkLogo,
    setNetworkLogoPosition,
    setNetworkLogoStyle,
    setQualityAnchor,
    setFrame,
    setSeparateAnchor,
    setSelectedBackdrop,
    setThumbnailRotationOverride,
    setTopBadgeAnchor,
  } = ed
  const { applyFreshLandscapeDefaults, data, details, item, landscapeDefaults, titleLang, logoScaleDefaultFor, mappingOverride, mappingsMap, navigation, openShapeOverride, savedRecord, setTitleOrigLang, skipDefaultsSync } = p
  const itemType = item.media_type
  const itemId = item.id
  setTitleOrigLang(details.original_language ?? null)
  // Opening passes its resolved mapping so the post-fetch continuation
  // cannot read a stale list closure after hydration.
  const existing = mappingOverride !== undefined ? mappingOverride : mappingsMap.get(`${itemType}:${itemId}`)
  // Layout/scope aperti (mapping effettivo > default effettivo di formato):
  // guidano l'auto EFFETTIVO col rank. Rank-aware deliberato (correzione
  // c1): il rank mostrato è ignoto all'apertura (arriva dopo il fetch) e gli
  // auto partono conservativi (ranked = aspect Standard, all + fresh = 100)
  // col sentinel auto (preview `scale=0`, save null) — mai 100 baked che
  // congelerebbe i fallback Standard; il rank-effect sotto riallinea i soli
  // auto al rank noto. Espliciti salvati (mapping/default, anche 75/100)
  // vincono sempre e non vengono mai clobberati. L'handoff Lab viaggia con
  // la stessa forma dell'init sync sopra (openPosterBrowser la passa).
  const openShape = (openShapeOverride ?? existing?.posterShape ?? defaultPosterShape) as "poster" | "landscape"
  const openLayout = resolveOpenPosterLayout(existing ?? null, openShape, defaultPosterLayout, landscapeDefaults ?? null)
  // Scope aperto (mapping effettivo > default effettivo di formato):
  // guida l'auto EFFETTIVO col rank (mai 100 baked sui no-rank).
  const openScope = resolveOpenPosterFreshScope(existing ?? null, openShape, defaultPosterFreshScope, landscapeDefaults ?? null)
  const openOthers = resolveOpenPosterLayoutOthers(existing ?? null, openShape, defaultPosterLayoutOthers, landscapeDefaults ?? null)
  // True quando il ramo auto-logo sotto ha già impostato la scala (con le
  // dimensioni del logo): il reconciler dopo non deve clobberarla con
  // l'auto senza dimensioni.
  let scaledByAutoLogo = false
  if (existing) {
    // Logo identity is per-shape in the saved mapping (portrait flat /
    // landscape profile): hydrate the OPEN shape's effective identity, never
    // the flat of another shape (a portrait clean without logo must not
    // reopen with the landscape logo and vice versa).
    const openShapeEff = effectiveMappingForShape(existing, openShape)
    // Base custom salvata: la preview parte dal tile custom (highlight e
    // preview coerenti), non dal riferimento TMDB di fallback.
    const customFile = existing.customPosterUrl && isCustomPosterUrl(existing.customPosterUrl)
      ? existing.customPosterUrl
      : null
    const previewFilePath = customFile ?? existing.posterPath
    // Saved TVDB base reuses the stored mapping language (no new schema):
    // only genuinely textless (null, including legacy-ambiguous saves)
    // reads as clean; with-text reopens honestly non-clean. Generic custom
    // URLs keep the historical null (always clean-eligible).
    const previewLang = customFile
      ? (isTvdbArtworkUrl(customFile) ? (existing.language ?? null) : null)
      : existing.language
    const foundPoster = !customFile ? (data.posters || []).find((p: TMDBImage) => p.file_path === existing.posterPath) : undefined
    navigation.setPreviewPoster(foundPoster ? { file_path: foundPoster.file_path, iso_639_1: foundPoster.iso_639_1, vote_average: 0, width: foundPoster.width, height: foundPoster.height } : { file_path: previewFilePath, iso_639_1: previewLang, vote_average: 0, width: 0, height: 0 })
    // Text-as-logo salvato: riapre nel campo editor (stesso wordmark della
    // preview/Stremio). Vuoto/assente = nessun logo, come i mapping vecchi.
    // Per-forma: il profilo landscape possiede il proprio wordmark.
    setLogoText(openShapeEff?.logoText ?? "")
    setLogoFont(openShapeEff?.logoFont ?? TEXT_LOGO_DEFAULT_FONT)
    let foundLogo: TMDBImage | undefined
    if (openShapeEff?.logoPath) {
      foundLogo = (data.logos || []).find((l: TMDBImage) => l.file_path === openShapeEff.logoPath)
      navigation.setSelectedLogo(foundLogo ? { file_path: foundLogo.file_path, iso_639_1: existing.language, vote_average: 0, width: foundLogo.width, height: foundLogo.height } : { file_path: openShapeEff.logoPath, iso_639_1: existing.language, vote_average: 0, width: 0, height: 0 })
      // Override salvato = scelta esplicita: il cambio formato non lo ritira.
      setLogoAutoSelected(false)
    // Riapertura mapping senza logo esplicito: nessun auto su portrait
    // non-clean (solo clean o landscape); logoDisabled sempre onorato.
    // A saved TVDB custom base with recorded text (non-null language)
    // counts as non-clean: never auto-logo over baked-in text (legacy-
    // ambiguous null and generic custom URLs stay clean-eligible as before).
    } else if (!openShapeEff?.logoDisabled && (customFile ? (isTvdbArtworkUrl(customFile) ? previewLang === null : true) : (openShape === "landscape" ? !existing.backdropLanguage : (foundPoster ? foundPoster.iso_639_1 === null : previewLang === null)))) {
      const autoLogo = autoLogoSelection(data.logos || [], titleLang, details.original_language, `${itemType}/${itemId}`)
      if (autoLogo) {
        navigation.setSelectedLogo({ file_path: autoLogo.file_path, iso_639_1: autoLogo.iso_639_1, vote_average: 0, width: autoLogo.width, height: autoLogo.height })
        setLogoAutoSelected(true)
        // Scala logo: default globale per formato (esplicito) > auto
        // EFFETTIVO (correzione c1: Fresh effettivo = 100, fallback
        // Standard = aspect — rank ancora ignoto qui, quindi ranked =
        // aspect conservativo; il rank-effect riallinea i soli auto).
        // Mai curva/100 baked come esplicito.
        const shapeDefault = logoScaleDefaultFor(openShape)
        if (shapeDefault != null) setLogoScale(shapeDefault)
        else {
          setLogoScale(
            logoEffectiveAutoScale(autoLogo, { posterLayout: openLayout, posterFreshScope: openScope, posterLayoutOthers: openOthers, displayedRank: null }),
            { auto: true },
          )
        }
        scaledByAutoLogo = true
      }
    }
    // Scala salvata esplicita (mapping/default, anche 75/100/150/200) sempre
    // preservata come esplicita; solo l'assenza resta auto EFFETTIVO
    // (correzione c1: mai 100 baked sui fallback Standard; il rank-effect
    // riallinea i soli auto al rank noto). Il ramo auto-logo sopra ha già
    // impostato l'auto con le dimensioni: non clobberarlo.
    const savedOrDefault = effectiveMappingForShape(existing, openShape)?.logoScale ?? logoScaleDefaultFor(openShape)
    if (savedOrDefault != null) setLogoScale(savedOrDefault)
    else if (!scaledByAutoLogo) {
      setLogoScale(
        logoEffectiveAutoScale(null, { posterLayout: openLayout, posterFreshScope: openScope, posterLayoutOthers: openOthers, displayedRank: null }),
        { auto: true },
      )
    }
    // Saved landscape custom base: the selection restarts from the custom
    // tile (like the portrait one above), not from the TMDB fallback — so
    // shape switches and previews immediately show the frozen base.
    if (existing.customBackdropUrl && isCustomPosterUrl(existing.customBackdropUrl)) {
      setSelectedBackdrop({ file_path: existing.customBackdropUrl, iso_639_1: null, vote_average: 0, width: 0, height: 0 })
    } else if (existing.backdropPath && data.backdrops) {
      const foundBackdrop = data.backdrops.find((b: TMDBImage) => b.file_path === existing.backdropPath)
      setSelectedBackdrop(foundBackdrop || { file_path: existing.backdropPath, iso_639_1: existing.backdropLanguage ?? null, vote_average: 0, width: 0, height: 0 })
    }
    setNetworkLogo(existing.networkLogo ?? defaultNetworkLogo)
    setNetworkLogoPosition(existing.networkLogoPosition ?? defaultNetworkLogoPosition)
    setNetworkLogoStyle(existing.networkLogoStyle ?? defaultNetworkLogoStyle)
    setLogoAnchor(existing.logoAnchor ?? defaultLogoAnchor)
    setQualityAnchor(existing.qualityAnchor ?? defaultQualityAnchor)
    // Cornice del titolo (null = eredita): MAI il globale copiato nella bozza.
    // Solo portrait: in landscape la famiglia non ha cornice (bozza vuota).
    for (const f of BADGE_FRAME_FAMILIES) {
      const spec = BADGE_FRAME_REGISTRY[f]
      if (openShape === "landscape") setFrame(f, frameShapeApplies(f, "landscape") ? (existing[spec.landKey] ?? null) : null)
      else setFrame(f, existing[spec.key] ?? null)
    }
    setSeparateAnchor(existing.separateAnchor ?? defaultSeparateAnchor)
    setTopBadgeAnchor(existing.topBadgeAnchor ?? defaultTopBadgeAnchor)
    setExtraBadgeAnchor(existing.extraBadgeAnchor ?? defaultExtraBadgeAnchor)
    setBottomAnchor(existing.bottomAnchor ?? defaultBottomAnchor)
    setEpisodeGroupId(existing.episodeGroupId ?? null)
    setEpisodeThumbnailStills(sanitizeEpisodeThumbnailStills(existing.episodeThumbnailStills) ?? {})
    // Per-title rotation override: explicit true/false from the mapping,
    // null (absent) = inherit the space default.
    setThumbnailRotationOverride(
      existing.thumbnailRotation === true || existing.thumbnailRotation === false
        ? existing.thumbnailRotation
        : null,
    )
  } else {
    setLogoDisabled(false)
    setLogoAutoSelected(false)
    setLogoText("")
    setLogoFont(TEXT_LOGO_DEFAULT_FONT)
    // Fresh-title network init was already installed pre-fetch (flats, plus
    // the landscape profile via applyFreshLandscapeDefaults): re-asserting
    // the flats here would clobber the land profile, so the post-load path
    // leaves these exactly as the open sync left them (mid-load tweaks and
    // the land profile both survive).
    setEpisodeGroupId(savedRecord?.episodeGroupId ?? null)
    setEpisodeThumbnailStills(sanitizeEpisodeThumbnailStills(savedRecord?.episodeThumbnailStills) ?? {})
    setThumbnailRotationOverride(savedRecord?.thumbnailRotation ?? null)
    const autoPosters = isTaiwanTitleLang(titleLang) ? taiwanTitleArtworkPool(data.posters ?? [], details.original_language) : data.posters
    const clean = autoPosters?.find((p: TMDBImage) => p.iso_639_1 === null)
    const langPoster = autoPosters?.find((p: TMDBImage) => isTaiwanTitleLang(titleLang) ? isTaiwanArtwork(p) : p.iso_639_1 === titleLang)
    const firstPoster = autoPosters?.[0]
    // Con "disattiva clean" si salta il ramo clean+logo e si usa la catena
    // lingua -> en -> originale -> primo non-clean -> NIENTE (badge invariati,
    // niente logo sopra in portrait). Parità con la catena server no-clean
    // (route.ts:2060-2070): mai `firstPoster`, che può essere un clean. La
    // scelta manuale di un clean resta possibile.
    const firstNonClean = defaultDisableCleanPosters
      ? autoPosters?.find((p: TMDBImage) => p.iso_639_1 !== null)
      : undefined
    let chosenPoster: TMDBImage | null = null
    if (clean && !defaultDisableCleanPosters) {
      const autoLogo = autoLogoSelection(data.logos || [], titleLang, details.original_language, `${itemType}/${itemId}`)
      if (autoLogo) {
        chosenPoster = clean
        navigation.setPreviewPoster({ file_path: clean.file_path, iso_639_1: null, vote_average: 0, width: 0, height: 0 })
        navigation.setSelectedLogo({ file_path: autoLogo.file_path, iso_639_1: autoLogo.iso_639_1, vote_average: 0, width: autoLogo.width, height: autoLogo.height })
        setLogoAutoSelected(true)
        // Scala logo: default globale per formato (esplicito) > auto
        // EFFETTIVO (correzione c1 — mai 100 baked; vedi ramo mapping).
        const cleanDefault = logoScaleDefaultFor(openShape)
        if (cleanDefault != null) setLogoScale(cleanDefault)
        else {
          setLogoScale(
            logoEffectiveAutoScale(autoLogo, { posterLayout: openLayout, posterFreshScope: openScope, posterLayoutOthers: openOthers, displayedRank: null }),
            { auto: true },
          )
        }
      } else if (resolveAutoWordmark({
        enabled: defaultAutoWordmark,
        preserveCase: isTaiwanTitleLang(titleLang),
        title: details.title || details.name || item.title || item.name || null,
        hasImageLogo: false,
        hasTypedText: false,
        logoDisabled: false,
        baseIsTextless: true,
      })) {
        // Titolo senza alcun logo TMDB: il wordmark automatico è il titolo
        // composto (renderer unico). La preview deve partire dal poster
        // clean, la stessa base che il server compone per Stremio — senza,
        // mostrerebbe il poster in lingua (doppio titolo sul finale).
        chosenPoster = clean
        navigation.setPreviewPoster({ file_path: clean.file_path, iso_639_1: null, vote_average: 0, width: 0, height: 0 })
      } else {
        const enPoster = autoPosters?.find((p: TMDBImage) => p.iso_639_1 === "en")
        const origPoster = details.original_language ? autoPosters?.find((p: TMDBImage) => p.iso_639_1 === details.original_language) : undefined
        const fallbackPoster = isTaiwanTitleLang(titleLang) ? autoPosters?.find((p) => p.iso_639_1 !== null) || firstPoster : langPoster || enPoster || origPoster || firstNonClean || firstPoster
        if (fallbackPoster) {
          chosenPoster = fallbackPoster
          navigation.setPreviewPoster({ file_path: fallbackPoster.file_path, iso_639_1: fallbackPoster.iso_639_1, vote_average: 0, width: 0, height: 0 })
        }
      }
    } else if (defaultDisableCleanPosters) {
      // Flag ON e nessuna base clean: stessa catena del ramo server no-clean
      // (route.ts:2060-2070) — preferita -> inglese -> originale -> NIENTE.
      // `firstNonClean` è provabilmente non-clean (iso_639_1 !== null) e resta
      // l'ultimo anello prima del vuoto; `firstPoster` non è mai usato perché
      // può essere un clean. Nessuna selezione = preview senza base (il
      // server risponde 404/percorso no-base, mai un clean).
      const enPoster = titleLang !== "en" ? autoPosters?.find((p: TMDBImage) => p.iso_639_1 === "en") : undefined
      const origLang = details.original_language
      const origPoster = origLang && origLang !== titleLang && origLang !== "en"
        ? autoPosters?.find((p: TMDBImage) => p.iso_639_1 === origLang)
        : undefined
      const fallbackPoster = isTaiwanTitleLang(titleLang) ? firstNonClean : langPoster || enPoster || origPoster || firstNonClean
      if (fallbackPoster) {
        chosenPoster = fallbackPoster
        navigation.setPreviewPoster({ file_path: fallbackPoster.file_path, iso_639_1: fallbackPoster.iso_639_1, vote_average: 0, width: 0, height: 0 })
      }
    } else if (langPoster) {
      chosenPoster = langPoster
      navigation.setPreviewPoster({ file_path: langPoster.file_path, iso_639_1: titleLang, vote_average: 0, width: 0, height: 0 })
    } else {
      const origPoster = details.original_language ? autoPosters?.find((p: TMDBImage) => p.iso_639_1 === details.original_language) : undefined
      const fallbackPoster = isTaiwanTitleLang(titleLang) ? firstPoster : origPoster || firstNonClean || firstPoster
      if (fallbackPoster) {
        chosenPoster = fallbackPoster
        navigation.setPreviewPoster({ file_path: fallbackPoster.file_path, iso_639_1: fallbackPoster.iso_639_1, vote_average: 0, width: 0, height: 0 })
      }
    }
    // Solo landscape: senza poster clean (o con clean disattivati) il logo
    // si auto-seleziona comunque (la base è il backdrop, senza testo). In
    // portrait invariato: niente auto-logo senza clean.
    if ((!clean || defaultDisableCleanPosters) && openShape === "landscape" && (data.logos?.length ?? 0) > 0) {
      const autoLogo = autoLogoSelection(data.logos || [], titleLang, details.original_language, `${itemType}/${itemId}`)
      if (autoLogo) {
        navigation.setSelectedLogo({ file_path: autoLogo.file_path, iso_639_1: autoLogo.iso_639_1, vote_average: 0, width: autoLogo.width, height: autoLogo.height })
        setLogoAutoSelected(true)
        // Scala logo: default globale per formato (esplicito) > auto
        // EFFETTIVO (correzione c1 — mai 100 baked; vedi ramo mapping).
        const landDefault = logoScaleDefaultFor(openShape)
        if (landDefault != null) setLogoScale(landDefault)
        else {
          setLogoScale(
            logoEffectiveAutoScale(autoLogo, { posterLayout: openLayout, posterFreshScope: openScope, posterLayoutOthers: openOthers, displayedRank: null }),
            { auto: true },
          )
        }
      }
    }
    if (!skipDefaultsSync) loadDefaultsToState()
    // loadDefaultsToState resets the flats from storage: with a landscape
    // default the landscape profile is re-applied (same open-time values,
    // never another format's tweaks). With skipDefaultsSync (locale
    // refresh) the in-memory state stays intact.
    if (!skipDefaultsSync && defaultPosterShape === "landscape") applyFreshLandscapeDefaults()
    if (chosenPoster) {
      // Default personalizzati (es. preset Colore) restano assoluti;
      // solo il legacy Naturale si ricalibra per tipo poster.
      setGradientHeight(defaultHeightForPoster(defaultGradientHeight, chosenPoster))
      setBlurFade(defaultFadeForPoster(defaultBlurFade, chosenPoster))
    }
  }
}
