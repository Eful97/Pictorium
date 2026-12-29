import { BADGE_FRAME_FAMILIES, BADGE_FRAME_REGISTRY, frameShapeApplies, titleFrameToSave, type BadgeFrameFamily, type FrameKey, type LandFrameKey } from "@/lib/badge-frame"
import { useCallback } from "react"
import { titleOf, isCustomPosterUrl, splitCustomPosterSave, splitCustomBackdropSave } from "../utils"
import { t } from "../i18n"
import { isManualAccent } from "../accent-color"
import { sanitizeLogoText, normalizeLogoFont, TEXT_LOGO_DEFAULT_FONT } from "../text-logo"
import { normalizeGenreName } from "../genre-normalize"
import { isExtraBadgeStyleTransport, isAgeBadgeStyle, isAwardBadgeMode, DEFAULT_AGE_BADGE_STYLE, DEFAULT_AWARD_BADGE_MODE } from "../badge-styles"
import { DEFAULT_AGE_COUNTRY } from "../certification"
import { MAPPING_SHAPE_LAND_KEYS } from "../visual-presets"
import { http, ApiError } from "../http"
import { sanitizeEpisodeThumbnailStills } from "../episode-stills"
import type { PosterSaveDeps, SaveConfigOverrides } from "./deps-types"
import { saveSuccessToastPosition, toastTimer } from "./toast-position"
import { computeSaveBadges } from "./save-badges"
import { computeNetworkLogoSave } from "./network-logo"
import { computeRotationOptIn } from "./rotation-opt-in"
import { computeStyleBackfill } from "./style-backfill"

export function useSaveConfig(deps: PosterSaveDeps) {
  const {
    selected, previewPoster, selectedLogo, logoAutoSelected, setPreviewId, posters, metaInfo, imdbTop250,
    trendRank, mdblistAnimeList, mappingsMap, loadMappings, logoScale, logoOffsetX, logoOffsetY, selectedBackdrop,
    backdropScale, backdropOffsetX, backdropOffsetY, globalBadges, rankingBadges, customBadge, badgeStyle, rankingBadgeStyle,
    extraBadgeStyle, badgeFont, qualityBadgeStyle, qualityGroupLayout, videoFormats, badgeGenre, badgeYear, badgeRating,
    badgeQuality, ageBadge, ageCountry, ageBadgeStyle, awardBadgeStyle, customRatings, ratingSources, titleRatingsMax, separateRatings,
    separateRatingsStyle, seasonalTheme, defaultBadgeStyle, defaultRankingBadgeStyle, defaultExtraBadgeStyle, defaultGlobalBadges, defaultRankingBadges, defaultBadgeGenre,
    defaultBadgeYear, defaultBadgeRating, defaultBadgeQuality, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultAwardBadgeStyle, defaultCustomRatings,
    defaultSeparateRatings, defaultBadgeFont, defaultQualityBadgeStyle, defaultQualityGroupLayout, defaultVideoFormats, defaultNetworkLogo, defaultNetworkLogoPosition, defaultNetworkLogoStyle, defaultRibbonEnabled,
    defaultLogoAnchor, defaultQualityAnchor, defaultSeparateAnchor, defaultTopBadgeAnchor, defaultExtraBadgeAnchor, defaultBottomAnchor, blurEnabled, blurIntensity,
    blurFade, blurDarkness, landscapeBlur, landscapeBlurDirty, landscapeDefaults, tintStrength, topShade, topShadeHeight,
    gradientHeight, topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, genreBadgeScale,
    qualityBadgeScale, networkLogoScale, separateBadgeScale, separateBadgeOffsetX, separateBadgeOffsetY, badgeItemTransforms, genreBadgeOffsetX, genreBadgeOffsetY,
    qualityBadgeOffsetX, qualityBadgeOffsetY, networkLogoOffsetX, networkLogoOffsetY, rotationPosters, rotationIncludeNonClean, rotationIncludeOriginal, titleOrigLang,
    autoRotateClean, autoRotateCleanOverride, defaultAutoRotateClean, excludedPosters, accentColor, autoAccentColor, accentColorTop, logoDisabled, portraitBaseBackdropPath,
    portraitBaseLogoPath, logoText, logoFont, rotationBackdrops, autoRotateBackdrop, autoRotateBackdropOverride, defaultAutoRotateBackdrop, excludedBackdrops,
    backdrops, networkLogo, networkLogoPosition, networkLogoStyle, networkLogoFollowTitle, ribbonEnabled, lang, episodeGroupId, posterShape,
    posterLayout, posterFreshScope, posterLayoutOthers, logoAnchor, qualityAnchor, qualityFrame, networkFrame, separateFrame, logoFrame,
    rankFrame, extraFrame, genreFrame, separateAnchor, topBadgeAnchor, extraBadgeAnchor, bottomAnchor, episodeThumbnailStills,
    thumbnailRotationOverride, defaultSashOrder, logoScaleExplicit
  } = deps
  const saveConfig = useCallback(async (overrides: SaveConfigOverrides = {}) => {
    const posterToSave = overrides.previewPoster ?? previewPoster
    const backdropToSaveOverride = overrides.selectedBackdrop !== undefined ? overrides.selectedBackdrop : selectedBackdrop
    if (!selected || !posterToSave) return

    // Profilo stateless: il mapping per-titolo non può essere salvato (nessuno
    // storage server). La config di stile viaggia comunque nel link `?config=`.
    // Use shared badge computation — identical to server
    const { animeRankData, badgeExtra, badgeRank, badgeLabel } = computeSaveBadges(selected, metaInfo, imdbTop250, trendRank, mdblistAnimeList, rankingBadges, lang, defaultSashOrder)
    const isClean = posterToSave.iso_639_1 === null
    const isNewMapping = !mappingsMap.has(`${selected.media_type}:${selected.id}`)
    // Tile custom selezionato: posterPath resta il riferimento TMDB (fallback
    // del render) e l'URL va in customPosterUrl. Tile TMDB: custom azzerato
    // (il save congela lo stato mostrato). Vedi splitCustomPosterSave.
    const saveSplit = splitCustomPosterSave(posterToSave.file_path, selected.poster_path)
    const nextExcludedPosters = overrides.excludedPosters ?? excludedPosters
    const nextRotationPosters = overrides.rotationPosters ?? rotationPosters
    const excludedSet = new Set(nextExcludedPosters)
    // Per-title rotation override: `null` = untouched, the field is omitted and
    // the saved title does not rotate. The space default only seeds the pool
    // here, so the per-title toggle has something to turn on. `undefined` comes
    // from legacy callers (historical behavior).
    const legacyRotation = autoRotateCleanOverride === undefined
    const autoRotateExplicit = !legacyRotation
    const rotationEnabled = legacyRotation
      ? defaultAutoRotateClean
      : (autoRotateCleanOverride ?? defaultAutoRotateClean)
    const baseRotationPosters = nextRotationPosters.length > 0
      ? nextRotationPosters
      : rotationEnabled && isClean && (isNewMapping || autoRotateExplicit)
        ? posters.filter(p => p.iso_639_1 === null).map(p => p.file_path)
        : []
    const effectiveRotationPosters = baseRotationPosters.filter((path) => !excludedSet.has(path))
    // Risolvi network logo da salvare: SVG first → TMDB fallback, stesso ordine del poster-service
    const { networkLogoPath, networkLogoName } = computeNetworkLogoSave(metaInfo)
    // Dual-format My Posters: gli slider mostrano il profilo del formato in
    // editing, quindi il save scrive il profilo attivo e PRESERVA l'altro dal
    // mapping esistente (mai azzerato dal save dell'altro formato). Per i
    // mapping nuovi il profilo verticale eredita gli slider (portrait subito
    // funzionante). Lo sfondo è editabile solo in landscape: in portrait si
    // preserva quello salvato, altrimenti ogni save verticale cancellerebbe
    // il 16:9 (oggi removeBackdrop + save portrait = backdrop perso).
    const prevMapping = mappingsMap.get(`${selected.media_type}:${selected.id}`) ?? null
    const isLandscapeMode = posterShape === "landscape"
    // Portrait cover family (shared identity of the OTHER shape on a landscape
    // save). The editor opens a saved mapping on its saved portrait tile
    // (custom URL when present, TMDB posterPath otherwise, see
    // applyLoadedSelection), so a DIFFERENT live tile means an explicit pick in
    // this session. Same boundary as the backdrop preservation below: unchanged
    // → the saved portrait family is kept verbatim; explicit pick → the live
    // tile is committed (both fields split together, never a mixed pair).
    const prevPortraitFile = prevMapping?.customPosterUrl && isCustomPosterUrl(prevMapping.customPosterUrl)
      ? prevMapping.customPosterUrl
      : (prevMapping?.posterPath ?? null)
    const portraitChangedInSession = !prevMapping || posterToSave.file_path !== prevPortraitFile
    const portraitSplit = isLandscapeMode && prevMapping && !portraitChangedInSession
      ? { posterPath: prevMapping.posterPath, customPosterUrl: prevMapping.customPosterUrl ?? null }
      : saveSplit
    // Logo manuale anche su portrait non-clean: il default resta nessun auto
    // (auto solo da clean/landscape a monte), ma la scelta manuale persiste.
    const hideAutoLogo = isLandscapeMode && !!backdropToSaveOverride?.iso_639_1 && logoAutoSelected
    const effectiveLogoPath = !logoDisabled && !hideAutoLogo ? (selectedLogo?.file_path || null) : null
    // Text-as-logo: una sola sorgente logo. Con un wordmark digitato non si
    // salva il logo immagine (vince il testo, come in preview e al render);
    // svuotando il campo torna il logo selezionato. `logoDisabled` azzera
    // entrambi (scelta esplicita di nessun logo).
    const savedLogoText = logoDisabled ? null : sanitizeLogoText(logoText)
    // Single shared logo (documented in .agents/render-params.md: the logo is
    // NOT per-format). Returning to portrait on a base with baked-in text
    // withdraws the AUTO-installed logo from the live preview only; that is not
    // an explicit "no logo" choice, so the save must keep the previously saved
    // `logoPath` instead of erasing it (silent logo loss on shape switch).
    // Precedence: an explicit removal (logoDisabled from removeLogo/reset), a
    // wordmark source, or a live logo always win; only a withdrawn AUTO logo
    // keeps the saved path, and only when that path actually rendered
    // (previous logoDisabled never resurrected). A manual pick clears the
    // auto provenance, so it never resurrects the old logo.
    const preservedAutoLogoPath = !effectiveLogoPath && !logoDisabled && !savedLogoText &&
      logoAutoSelected === true && prevMapping?.logoDisabled !== true && prevMapping?.logoPath
      ? prevMapping.logoPath
      : null
    // Base portrait auto congelata: la base è il crop del backdrop, che senza
    // logo sarebbe un'immagine senza titolo (stesso invariante del ramo
    // automatico, che senza logo torna al poster in lingua). Se l'editor non
    // ha un logo scelto si congela quello che il renderer comporrebbe sulla
    // base (stessa selezione condivisa). `logoDisabled` (scelta esplicita) non
    // viene mai scavalcato: il provider passa null in quel caso.
    const savedLogoPath = savedLogoText
      ? null
      : (effectiveLogoPath ?? (logoDisabled ? null : (portraitBaseLogoPath ?? preservedAutoLogoPath ?? null)))
    // Logo identity is per SHAPE in the saved mapping: the flat fields own the
    // portrait shape, the landscape profile owns the landscape shape (see
    // Mapping / effectiveMappingForShape). `liveLogoFont`/`profileLogoPath`
    // are the LIVE landscape identity written to the profile; the flat below
    // preserves the portrait identity verbatim (staged portrait stanza when
    // the other shape was visited, else the saved mapping) so a landscape save
    // can never leak its logo onto a portrait clean (Test URL / renderer).
    const liveLogoFont = savedLogoText ? logoFont : null
    const profileLogoPath = savedLogoText ? null : (effectiveLogoPath ?? null)
    const { rotationNonCleanPosters, rotationPosterLanguages } = computeRotationOptIn(posters, effectiveRotationPosters, prevMapping)
    const savedOriginalLanguage = typeof titleOrigLang === "string"
      && titleOrigLang.length > 0 && titleOrigLang.length <= 8 ? titleOrigLang : undefined
    const originalOptIn = rotationIncludeOriginal === true
      && !!savedOriginalLanguage && rotationNonCleanPosters.length > 0
    // Flat defaults for the independence boundary, in mapping-bare names
    // (`showBadges`, `badgeStyle`, …): the chain-effective freeze for
    // inherit-null/absent saved flats. A level the caller did not pass stays
    // `undefined` (= unknown provenance → legacy fallback, documented).
    const flatDefaultsChain: Record<string, unknown> = {
      showBadges: defaultGlobalBadges,
      rankingBadges: defaultRankingBadges,
      badgeGenre: defaultBadgeGenre,
      badgeYear: defaultBadgeYear,
      badgeRating: defaultBadgeRating,
      badgeQuality: defaultBadgeQuality,
      // Badge età per-titolo: provenance per il freeze chain-correct del
      // backfill (un OFF esplicito con default ON congela ON nel profilo
      // dell'altro formato; assente = fallback legacy, mai il live editato).
      ageBadge: defaultAgeBadge,
      ageCountry: defaultAgeCountry,
      ageBadgeStyle: defaultAgeBadgeStyle,
      awardBadgeStyle: defaultAwardBadgeStyle,
      customRatings: defaultCustomRatings,
      separateRatings: defaultSeparateRatings,
      badgeStyle: defaultBadgeStyle,
      rankingBadgeStyle: defaultRankingBadgeStyle,
      extraBadgeStyle: defaultExtraBadgeStyle,
      badgeFont: defaultBadgeFont,
      qualityBadgeStyle: defaultQualityBadgeStyle,
      qualityGroupLayout: defaultQualityGroupLayout,
      videoFormats: defaultVideoFormats,
      networkLogo: defaultNetworkLogo,
      networkLogoPosition: defaultNetworkLogoPosition,
      networkLogoStyle: defaultNetworkLogoStyle,
      logoAnchor: defaultLogoAnchor,
      qualityAnchor: defaultQualityAnchor,
      separateAnchor: defaultSeparateAnchor,
      topBadgeAnchor: defaultTopBadgeAnchor,
      extraBadgeAnchor: defaultExtraBadgeAnchor,
      bottomAnchor: defaultBottomAnchor,
      ribbonEnabled: defaultRibbonEnabled,
    }
    // Staged edits of the shape NOT in editing (EditView shape stash, passed
    // as `otherShapeStash`): portrait values for a landscape save, landscape
    // values for a portrait save. Newer than the saved mapping when present.
    const otherStash = (overrides.otherShapeStash ?? null) as Record<string, unknown> | null
    const portraitStash = isLandscapeMode ? otherStash : null
    const landscapeStash = !isLandscapeMode ? otherStash : null
    // Portrait-flat writer (correction c1): a landscape save preserves the
    // flat VERBATIM — staged portrait value when present (newer than the
    // saved mapping, or the only portrait value for a new mapping), else the
    // saved flat (concrete stays, null stays null, absent stays absent on the
    // full-replace POST), else absent for a new mapping (inherit — never a
    // clone of the edited landscape live value into the portrait flat).
    const keepFlatKey = <T>(key: string, current: T): T => {
      if (!isLandscapeMode) return current
      const stashed = portraitStash?.[key]
      if (stashed !== undefined) return stashed as T
      if (prevMapping) return (prevMapping as unknown as Record<string, unknown>)[key] as T
      return undefined as T
    }
    // Sfumatura landscape: i valori live della sezione Orizzontale vincono
    // quando la sezione è stata toccata oppure il save avviene in landscape
    // (la preview li mostra) — altrimenti il profilo salvato resta intatto
    // (niente freeze involontario dei default al save portrait).
    const useLandscapeBlur = landscapeBlurDirty || isLandscapeMode
    const landscapeBlurPatch = {
      gradientHeight: landscapeBlur.gradientHeight,
      blurEnabled: landscapeBlur.blurEnabled,
      blurIntensity: landscapeBlur.blurIntensity,
      blurFade: landscapeBlur.blurFade,
      blurDarkness: landscapeBlur.blurDarkness,
      tintStrength: landscapeBlur.tintStrength,
      topShade: landscapeBlur.topShade,
      topShadeHeight: landscapeBlur.topShadeHeight,
    }
    // Stili/toggle per-titolo con indipendenza per formato (stessa regola del
    // tuning): i live sono la veste del formato in editing. Normalizzati come
    // il flat storico (extra transport-validated, formati null = eredita).
    const styleLive: Record<string, unknown> = {
      showBadges: globalBadges,
      rankingBadges,
      badgeGenre,
      badgeYear,
      badgeRating,
      badgeQuality,
      // Badge età per-titolo live (fallback default/factory per i chiamanti
      // legacy senza live: mai undefined nel boundary — un undefined
      // congelerebbe un backfill spurio nel profilo dell'altro formato).
      ageBadge: ageBadge ?? defaultAgeBadge ?? false,
      ageCountry: ageCountry ?? defaultAgeCountry ?? DEFAULT_AGE_COUNTRY,
      ageBadgeStyle: isAgeBadgeStyle(ageBadgeStyle)
        ? ageBadgeStyle
        : (isAgeBadgeStyle(defaultAgeBadgeStyle) ? defaultAgeBadgeStyle : DEFAULT_AGE_BADGE_STYLE),
      awardBadgeStyle: isAwardBadgeMode(awardBadgeStyle)
        ? awardBadgeStyle
        : (isAwardBadgeMode(defaultAwardBadgeStyle) ? defaultAwardBadgeStyle : DEFAULT_AWARD_BADGE_MODE),
      customRatings,
      separateRatings,
      badgeStyle,
      rankingBadgeStyle,
      extraBadgeStyle: isExtraBadgeStyleTransport(extraBadgeStyle) ? extraBadgeStyle : null,
      badgeFont,
      qualityBadgeStyle,
      qualityGroupLayout,
      videoFormats: videoFormats ?? null,
      networkLogo,
      networkLogoPosition,
      networkLogoStyle,
      logoAnchor,
      qualityAnchor,
      separateAnchor,
      topBadgeAnchor,
      extraBadgeAnchor,
      bottomAnchor,
      ribbonEnabled,
    }
    const styleBackfill = computeStyleBackfill(isLandscapeMode, prevMapping, styleLive, flatDefaultsChain, landscapeDefaults, landscapeStash)
    // Staged landscape style edits (both-shape edits before save): the stash
    // holds the last landscape live values (true effective, user intent) and
    // wins over the pre-edit backfill for the style keys it carries. Tuning,
    // logo and gradient keep their existing rules (prev-preserved / dirty).
    // The formerly-shared visuals travel in the same stash verbatim
    // (customBadge/accent/preset draft, null included: explicit auto/none —
    // the switch-restore materializes the effective look into live, so a
    // stashed null is never an untouched inherit).
    const landscapeStashStyles: Record<string, unknown> = {}
    if (landscapeStash) {
      const stashRec = landscapeStash as Record<string, unknown>
      for (const k of MAPPING_SHAPE_LAND_KEYS) {
        const v = stashRec[k]
        if (v !== undefined) landscapeStashStyles[k] = v
      }
    }
    // Retired Badge Lab (custom badge library removed): the editor no longer
    // stages family bindings, so the stored values round-trip verbatim —
    // never edited, never deleted by a save (full-replace upsert would drop
    // omitted keys). The renderer ignores them unconditionally.
    const prevRec = (prevMapping ?? null) as unknown as Record<string, unknown> | null
    const carryStored = (key: string): unknown =>
      prevRec && Object.prototype.hasOwnProperty.call(prevRec, key) ? prevRec[key] : undefined
    const prevLandRec = (prevMapping?.landscape ?? null) as unknown as Record<string, unknown> | null
    const carryStoredLand = (key: string): unknown =>
      prevLandRec && Object.prototype.hasOwnProperty.call(prevLandRec, key) ? prevLandRec[key] : undefined
    // Logo identity is per SHAPE in the saved mapping (see Mapping /
    // effectiveMappingForShape): the flat fields are the PORTRAIT identity,
    // the landscape profile owns the landscape identity. A landscape save
    // preserves the portrait stanza VERBATIM — staged portrait draft when the
    // other shape was visited in this session, else the saved mapping, else
    // the live values for a brand-new mapping (historical behavior) — instead
    // of clobbering it with the landscape live logo (the leak that made a
    // portrait clean show the landscape logo on the Test URL).
    const LOGO_IDENTITY_KEYS = ["logoDisabled", "logoPath", "logoText", "logoFont"] as const
    const hasLogoKeys = (rec: Record<string, unknown> | null | undefined): boolean =>
      !!rec && LOGO_IDENTITY_KEYS.some((k) => Object.prototype.hasOwnProperty.call(rec, k))
    const ownKey = (rec: Record<string, unknown> | null, key: string): boolean =>
      !!rec && Object.prototype.hasOwnProperty.call(rec, key)
    const portraitLogoSavedVerbatim: Record<string, unknown> = prevRec && prevMapping
      ? {
          logoPath: ownKey(prevRec, "logoPath") ? (prevMapping.logoPath ?? null) : null,
          ...(ownKey(prevRec, "logoText") ? { logoText: prevMapping.logoText } : {}),
          ...(ownKey(prevRec, "logoFont") ? { logoFont: prevMapping.logoFont } : {}),
          ...(prevMapping.logoDisabled === true ? { logoDisabled: true } : {}),
        }
      : {}
    const portraitLogoStashed = portraitStash && hasLogoKeys(portraitStash as Record<string, unknown>)
      ? {
          logoPath: (portraitStash as Record<string, unknown>).logoPath ?? null,
          logoText: (portraitStash as Record<string, unknown>).logoText ?? null,
          logoFont: (portraitStash as Record<string, unknown>).logoFont ?? null,
          logoDisabled: (portraitStash as Record<string, unknown>).logoDisabled === true ? true : undefined,
        }
      : null
    const flatLogoFields: Record<string, unknown> = isLandscapeMode
      ? (portraitLogoStashed ?? (prevMapping ? portraitLogoSavedVerbatim : {
          logoPath: savedLogoPath,
          logoText: savedLogoText,
          logoFont: liveLogoFont,
          logoDisabled: logoDisabled || undefined,
        }))
      : {
          logoPath: savedLogoPath,
          logoText: savedLogoText,
          logoFont: liveLogoFont,
          logoDisabled: logoDisabled || undefined,
        }
    // Landscape logo stanza from staged landscape edits (portrait save after
    // visiting the other shape): the draft is newer than the saved profile.
    const landscapeLogoStashed: Record<string, unknown> | null =
      landscapeStash && hasLogoKeys(landscapeStash as Record<string, unknown>)
        ? {
            logoDisabled: (landscapeStash as Record<string, unknown>).logoDisabled === true,
            logoPath: (landscapeStash as Record<string, unknown>).logoPath ?? null,
            logoText: (landscapeStash as Record<string, unknown>).logoText ?? null,
            logoFont: (landscapeStash as Record<string, unknown>).logoFont ?? null,
          }
        : null
    // Portrait save on a PRE-FIX landscape profile (no logo keys yet): the
    // landscape shape rendered the inherited flat. Freeze that pre-edit
    // identity when the portrait edit moves it, so a portrait save never moves
    // the landscape look — the same sibling boundary as the style backfill
    // above, and never a profile created just for the logo.
    const logoProfileBackfill: Record<string, unknown> =
      (!isLandscapeMode && prevMapping?.landscape && !hasLogoKeys(prevMapping.landscape as Record<string, unknown>))
        ? (() => {
            const prevLogoDisabled = prevMapping.logoDisabled === true
            const prevLogoPath = prevLogoDisabled ? null : (prevMapping.logoPath ?? null)
            const prevLogoText = prevLogoDisabled ? null : sanitizeLogoText(prevMapping.logoText ?? null)
            const prevLogoFont = prevLogoText ? (prevMapping.logoFont ?? TEXT_LOGO_DEFAULT_FONT) : null
            const nextLogoDisabled = logoDisabled === true
            const nextLogoPath = savedLogoText ? null : (savedLogoPath ?? null)
            const moved = prevLogoDisabled !== nextLogoDisabled
              || prevLogoPath !== nextLogoPath
              || prevLogoText !== savedLogoText
              || (prevLogoText !== null && normalizeLogoFont(prevLogoFont) !== normalizeLogoFont(liveLogoFont))
            return moved
              ? { logoDisabled: prevLogoDisabled, logoPath: prevLogoPath, logoText: prevLogoText, logoFont: prevLogoFont }
              : {}
          })()
        : {}
    const landscapeProfile = isLandscapeMode
      ? {
          // Correzione c1: auto (provenance) → null (resta auto al
          // rank-change; mai 100 baked sui fallback Standard). Espliciti
          // (anche 75/100/150/200) congelati invariati.
          logoScale: logoScaleExplicit === false ? null : logoScale, logoOffsetX, logoOffsetY,
          topBadgeScale, topBadgeOffsetX, topBadgeOffsetY,
          extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY,
          genreBadgeScale, genreBadgeOffsetX, genreBadgeOffsetY,
          qualityBadgeScale, qualityBadgeOffsetX, qualityBadgeOffsetY,
          separateBadgeScale,
          separateBadgeOffsetX, separateBadgeOffsetY,
          badgeItemTransforms,
          separateRatingsStyle,
          posterLayout,
          posterFreshScope,
          posterLayoutOthers,
          networkLogoScale, networkLogoOffsetX, networkLogoOffsetY,
          networkLogoFollowTitle,
          // Logo identity per-shape: the profile owns the LIVE landscape logo
          // verbatim (null = explicit "no logo/text" for this shape), so the
          // portrait flat above stays independent.
          logoDisabled,
          logoPath: profileLogoPath,
          logoText: savedLogoText,
          logoFont: liveLogoFont,
          ...styleLive,
          // Visuali un tempo condivisi, per-formato in landscape: il profilo
          // possiede il live della forma in editing (mai il flat portrait).
          // customBadge verbatim (null = auto, mai resurrect); accentColor
          // manual-or-null (null = automatico esplicito, mai auto congelato);
          // preset coppia atomica (null/null = nessun preset per la forma).
          customBadge,
          accentColor: isManualAccent(accentColor, autoAccentColor) ? accentColor : null,
          accentColorTop: accentColorTop ?? "auto",
          // Retired Badge Lab (custom badge library removed): the stored
          // profile keys round-trip verbatim (never edited, never deleted).
          ...(carryStoredLand("badgePresetId") !== undefined ? { badgePresetId: carryStoredLand("badgePresetId") } : {}),
          ...(carryStoredLand("badgePresetRev") !== undefined ? { badgePresetRev: carryStoredLand("badgePresetRev") } : {}),
          ...(carryStoredLand("badgePresets") !== undefined ? { badgePresets: carryStoredLand("badgePresets") } : {}),
          ...(carryStoredLand("badgePresetFollows") !== undefined ? { badgePresetFollows: carryStoredLand("badgePresetFollows") } : {}),
          ...landscapeBlurPatch,
        }
      : (useLandscapeBlur || prevMapping?.landscape || Object.keys(styleBackfill).length > 0 || Object.keys(landscapeStashStyles).length > 0 || landscapeLogoStashed != null || Object.keys(logoProfileBackfill).length > 0
          ? (() => {
            const merged = {
              ...(prevMapping?.landscape ?? null),
              ...styleBackfill,
              ...landscapeStashStyles,
              ...(useLandscapeBlur ? landscapeBlurPatch : {}),
              // Logo identity: freeze the pre-edit landscape look when the
              // portrait save moves it (pre-fix profile), staged landscape
              // edits win (newer than the saved profile).
              ...logoProfileBackfill,
              ...(landscapeLogoStashed ?? {}),
            }
            return merged
          })()
          : null)
    const backdropToSave = isLandscapeMode
      ? (backdropToSaveOverride?.file_path || null)
      : (backdropToSaveOverride?.file_path ?? prevMapping?.backdropPath ?? null)
    // Landscape custom split (portrait mirror above): custom tile →
    // backdropPath keeps the TMDB reference (render fallback if the URL dies)
    // and the URL goes to customBackdropUrl; TMDB tile or missing backdrop
    // (automatic) → custom cleared, the save freezes the shown state. The
    // portrait save preserves the saved customBackdropUrl verbatim
    // (per-format independence: portrait never touches landscape).
    const prevBackdropTmdbRef = prevMapping?.backdropPath && !isCustomPosterUrl(prevMapping.backdropPath)
      ? prevMapping.backdropPath
      : null
    const backdropSplit = isLandscapeMode
      ? (backdropToSave
        ? splitCustomBackdropSave(backdropToSave, prevBackdropTmdbRef)
        : { backdropPath: null as string | null, customBackdropUrl: null as string | null })
      : { backdropPath: backdropToSave, customBackdropUrl: prevMapping?.customBackdropUrl ?? null }
    // Esclusione con fallback (override presente): mirror di selectBackdrop,
    // che resetta scala/offset a 100/0/0 insieme alla selezione — senza, il save
    // conserverebbe le trasformazioni dello sfondo appena escluso.
    const backdropScaleToSave = overrides.selectedBackdrop !== undefined ? 100 : (isLandscapeMode ? backdropScale : (prevMapping?.backdropScale ?? backdropScale))
    const backdropOffsetXToSave = overrides.selectedBackdrop !== undefined ? 0 : (isLandscapeMode ? backdropOffsetX : (prevMapping?.backdropOffsetX ?? backdropOffsetX))
    const backdropOffsetYToSave = overrides.selectedBackdrop !== undefined ? 0 : (isLandscapeMode ? backdropOffsetY : (prevMapping?.backdropOffsetY ?? backdropOffsetY))
    // Rotazione sfondi landscape (mirror verticale): in portrait si preserva
    // quella salvata, altrimenti ogni save verticale cancellerebbe la
    // rotazione 16:9. Per i mapping nuovi in landscape con auto-rotate ON,
    // la lista parte da tutti gli sfondi disponibili.
    const nextExcludedBackdrops = overrides.excludedBackdrops ?? excludedBackdrops
    const nextRotationBackdrops = overrides.rotationBackdrops ?? rotationBackdrops
    const excludedBackdropSet = new Set(nextExcludedBackdrops)
    const baseRotationBackdrops = isLandscapeMode
      ? (nextRotationBackdrops.length > 0
        ? nextRotationBackdrops
        : defaultAutoRotateBackdrop && isNewMapping
          ? backdrops.filter((b) => b.iso_639_1 === null).map((b) => b.file_path)
          : [])
      : (prevMapping?.cleanBackdrops ?? [])
    const effectiveRotationBackdrops = baseRotationBackdrops.filter((path) => !excludedBackdropSet.has(path))
    try {
      await http("/api/mappings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tmdbId: selected.id,
          mediaType: selected.media_type,
          title: titleOf(selected),
          posterPath: portraitSplit.posterPath,
          // Portrait cover identity: on landscape saves the SAVED portrait
          // family (posterPath + customPosterUrl, split together) is preserved
          // unless the live portrait tile differs from the saved one — an
          // explicit pick in this session is committed whole. Without a
          // mapping (first save) the live value is frozen, like cover-only
          // from the portrait file. Same boundary as backdrop preservation.
          customPosterUrl: portraitSplit.customPosterUrl,
          // Logo identity per-shape (see flatLogoFields above): the flat is
          // the PORTRAIT shape; a landscape save preserves it verbatim instead
          // of writing the landscape live logo here.
          ...flatLogoFields,
          // Wordmark salvato (testo + font del bundle): i titoli senza logo
          // TMDB mantengono il proprio titolo composto anche su Stremio.
          originalPosterPath: selected.poster_path,
          language: posterToSave.iso_639_1,
          logoScale: keepFlatKey("logoScale", logoScaleExplicit === false ? null : logoScale),
          logoOffsetX: keepFlatKey("logoOffsetX", logoOffsetX),
          logoOffsetY: keepFlatKey("logoOffsetY", logoOffsetY),
          backdropPath: backdropSplit.backdropPath,
          backdropLanguage: backdropSplit.customBackdropUrl || !backdropToSaveOverride
            ? (prevMapping?.backdropPath === backdropSplit.backdropPath ? prevMapping?.backdropLanguage : null)
            : backdropToSaveOverride.iso_639_1,
          customBackdropUrl: backdropSplit.customBackdropUrl,
          // Base portrait congelata in modalità auto (solo portrait, vedi
          // provider): null = base storica dal poster, così un tile scelto in
          // griglia azzera la provenienza auto. In landscape il portrait è
          // l'ALTRO formato: preservato verbatim come la cover identity.
          portraitBackdropPath: isLandscapeMode && prevMapping
            ? (prevMapping.portraitBackdropPath ?? null)
            : (portraitBaseBackdropPath ?? null),
          backdropScale: backdropScaleToSave,
          backdropOffsetX: backdropOffsetXToSave,
          backdropOffsetY: backdropOffsetYToSave,
          genreName: normalizeGenreName(metaInfo.genres[0]?.name, lang) || null,
          voteAverage: metaInfo.voteAverage || null,
          // IMDb ID per provider custom rating: evita getExternalIds sui salvati.
          imdbId: metaInfo.imdb_id || null,
          wikidataId: metaInfo.wikidata_id || null,
          trendRank: trendRank ?? undefined,
          trendPeriod: "day",
          // Solo scelta manuale: l'auto-rilevato coincide con autoAccentColor e
          // non deve congelarsi nel mapping, altrimenti il calcolo server non
          // girerebbe più per questo titolo (né in preview né su Stremio).
          // Per-formato: in landscape il flat resta quello salvato VERBATIM
          // (mai clobberato dal live dell'altro formato); dallo stash portrait
          // vince la chiave PRESENTE (stessa semantica presence di keepFlatKey:
          // manuale valido stashato, oppure null = automatico ESPLICITO che
          // azzera il flat come un save portrait — mai resurrect del manuale
          // salvato; assente = mai visitato = salvato verbatim). Gli auto
          // effettivi non si congelano mai (il save scrive manual-or-null per
          // forma, mai l'hex campionato). Azzerare il flat portrait
          // (automatico) viaggia anche via save landscape quando lo stash
          // portrait lo dichiara esplicito; senza stash resta il salvato.
          accentColor: isLandscapeMode
            ? (() => {
              if (portraitStash != null && "accentColor" in portraitStash) {
                const stashed = (portraitStash as Record<string, unknown>).accentColor
                if (stashed === null) return undefined
                if (
                  typeof stashed === "string" &&
                  /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(stashed)
                ) {
                  return stashed
                }
              }
              return ((prevMapping?.accentColor ?? undefined) as string | undefined)
            })()
            : (isManualAccent(accentColor, autoAccentColor) ? accentColor : undefined),
          accentColorTop: isLandscapeMode
            ? ((portraitStash as Record<string, unknown> | null | undefined)?.accentColorTop as string | undefined) ?? prevMapping?.accentColorTop ?? undefined
            : accentColorTop ?? "auto",
          showBadges: keepFlatKey("showBadges", globalBadges),
          rankingBadges: keepFlatKey("rankingBadges", rankingBadges),
          // Snapshot esplicito per-titolo (freeze): valori pieni, mai
          // `undefined`="segui i default". Così cambiare le Impostazioni dopo
          // il save non muove più questo poster. I mapping vecchi con
          // `undefined` continuano a seguire i default finché non risalvati.
          // Per-formato: in landscape il flat resta quello salvato (mai
          // clobberato dalla veste dell'altro formato), come il tuning.
          badgeGenre: keepFlatKey("badgeGenre", badgeGenre),
          badgeYear: keepFlatKey("badgeYear", badgeYear),
          badgeRating: keepFlatKey("badgeRating", badgeRating),
          badgeQuality: keepFlatKey("badgeQuality", badgeQuality),
          // Badge età congelato per-titolo (stessa regola per-shape degli
          // altri toggle/stili: flat preservato in landscape, live in
          // portrait). I mapping vecchi senza chiavi restano senza chiavi
          // finché non risalvati (mai migrazione in lettura).
          ageBadge: keepFlatKey("ageBadge", ageBadge),
          ageCountry: keepFlatKey("ageCountry", ageCountry),
          ageBadgeStyle: keepFlatKey("ageBadgeStyle", ageBadgeStyle),
          awardBadgeStyle: keepFlatKey("awardBadgeStyle", awardBadgeStyle),
          customRatings: keepFlatKey("customRatings", customRatings),
          ratingSources: ratingSources ?? undefined,
          separateRatingsMax: titleRatingsMax,
          separateRatings: keepFlatKey("separateRatings", separateRatings),
          // Stile condiviso ma con profilo landscape preservato: in landscape
          // il flat resta quello salvato (mai clobberato dallo slider del
          // formato), come le altre scale con keepFlatKey.
          separateRatingsStyle: keepFlatKey("separateRatingsStyle", separateRatingsStyle),
          tvType: metaInfo.type || null,
          tvStatus: metaInfo.status || null,
          releaseDate: metaInfo.release_date || null,
          firstAirDate: metaInfo.first_air_date || null,
          badgeExtra,
          badgeRank,
          badgeLabel,
          animeRank: animeRankData?.rank ?? null,
          // Extra testuale per-titolo: in portrait il live ("" mai dal UI —
          // blur coerce a null), in landscape il flat salvato VERBATIM (mai
          // clobberato dal live dell'altro formato; staged portrait vince).
          customBadge: keepFlatKey("customBadge", customBadge),
          // Retired Badge Lab (custom badge library removed): the stored flat
          // keys round-trip verbatim (never edited, never deleted).
          ...(carryStored("badgePresetId") !== undefined ? { badgePresetId: carryStored("badgePresetId") } : {}),
          ...(carryStored("badgePresetRev") !== undefined ? { badgePresetRev: carryStored("badgePresetRev") } : {}),
          ...(carryStored("badgePresets") !== undefined ? { badgePresets: carryStored("badgePresets") } : {}),
          ...(carryStored("badgePresetFollows") !== undefined ? { badgePresetFollows: carryStored("badgePresetFollows") } : {}),
          badgeStyle: keepFlatKey("badgeStyle", badgeStyle),
          rankingBadgeStyle: keepFlatKey("rankingBadgeStyle", rankingBadgeStyle),
          // Transport snapshot (renderer boundary escluso): stili concreti e
          // sentinel "follow-rank" viaggiano validati; null/garbage = legacy.
          // Per-formato come gli altri stili (flat preservato in landscape).
          extraBadgeStyle: keepFlatKey("extraBadgeStyle", isExtraBadgeStyleTransport(extraBadgeStyle) ? extraBadgeStyle : null),
          badgeFont: keepFlatKey("badgeFont", badgeFont),
          qualityBadgeStyle: keepFlatKey("qualityBadgeStyle", qualityBadgeStyle),
          qualityGroupLayout: keepFlatKey("qualityGroupLayout", qualityGroupLayout),
          videoFormats: keepFlatKey("videoFormats", videoFormats !== undefined ? videoFormats : undefined),
          defaultBadgeStyle,
          defaultRankingBadgeStyle,
          defaultExtraBadgeStyle,
          blurEnabled: keepFlatKey("blurEnabled", blurEnabled),
          blurIntensity: keepFlatKey("blurIntensity", blurIntensity),
          blurFade: keepFlatKey("blurFade", blurFade),
          blurDarkness: keepFlatKey("blurDarkness", blurDarkness),
          tintStrength: keepFlatKey("tintStrength", tintStrength),
          topShade: keepFlatKey("topShade", topShade),
          topShadeHeight: keepFlatKey("topShadeHeight", topShadeHeight),
          gradientHeight: keepFlatKey("gradientHeight", gradientHeight),
          topBadgeScale: keepFlatKey("topBadgeScale", topBadgeScale),
          topBadgeOffsetX: keepFlatKey("topBadgeOffsetX", topBadgeOffsetX),
          topBadgeOffsetY: keepFlatKey("topBadgeOffsetY", topBadgeOffsetY),
          // Tuning extra: null = fallback legacy (mai migrato in automatico:
          // solo un edit extra esplicito lo scrive, vedi materializzazione).
          extraBadgeScale: keepFlatKey("extraBadgeScale", extraBadgeScale),
          extraBadgeOffsetX: keepFlatKey("extraBadgeOffsetX", extraBadgeOffsetX),
          extraBadgeOffsetY: keepFlatKey("extraBadgeOffsetY", extraBadgeOffsetY),
          genreBadgeScale: keepFlatKey("genreBadgeScale", genreBadgeScale),
          qualityBadgeScale: keepFlatKey("qualityBadgeScale", qualityBadgeScale),
          separateBadgeScale: keepFlatKey("separateBadgeScale", separateBadgeScale),
          separateBadgeOffsetX: keepFlatKey("separateBadgeOffsetX", separateBadgeOffsetX),
          separateBadgeOffsetY: keepFlatKey("separateBadgeOffsetY", separateBadgeOffsetY),
          // Per-item corrections: canonical form of the edited title. Absent
          // (null) = automatic layout, like every other geometry value.
          badgeItemTransforms: keepFlatKey("badgeItemTransforms", badgeItemTransforms),
          networkLogoScale: keepFlatKey("networkLogoScale", networkLogoScale),
          genreBadgeOffsetX: keepFlatKey("genreBadgeOffsetX", genreBadgeOffsetX),
          genreBadgeOffsetY: keepFlatKey("genreBadgeOffsetY", genreBadgeOffsetY),
          qualityBadgeOffsetX: keepFlatKey("qualityBadgeOffsetX", qualityBadgeOffsetX),
          qualityBadgeOffsetY: keepFlatKey("qualityBadgeOffsetY", qualityBadgeOffsetY),
          networkLogoOffsetX: keepFlatKey("networkLogoOffsetX", networkLogoOffsetX),
          networkLogoOffsetY: keepFlatKey("networkLogoOffsetY", networkLogoOffsetY),
          cleanPosters: effectiveRotationPosters.length > 0 ? effectiveRotationPosters : undefined,
          // Il formato in editing riparte da zero; un save in landscape non
          // deve azzerare indice/timer del verticale (l'altro formato).
          cleanPosterIndex: isLandscapeMode ? (prevMapping?.cleanPosterIndex ?? 0) : 0,
          cleanPosterUpdatedAt: isLandscapeMode
            ? (prevMapping?.cleanPosterUpdatedAt ?? new Date().toISOString())
            : new Date().toISOString(),
          // Explicit override persisted; inherit (null) omits the field so the
          // space default keeps driving the title after the save.
          autoRotateClean: effectiveRotationPosters.length > 1
            ? (autoRotateCleanOverride === undefined ? autoRotateClean : (autoRotateCleanOverride ?? undefined))
            : undefined,
          // Opt-in rotation metadata derived from the effective pool above.
          // Absent (no non-clean path in the pool) = legacy clean-only; this
          // full-replace POST then clears any previously saved opt-in.
          // "My language" follows its own checkbox (omitted dep = legacy
          // derived-from-pool). OFF + original ON keeps only original posters
          // active; both OFF leaves non-clean paths inert (filtered out).
          rotationIncludeNonClean: rotationNonCleanPosters.length > 0
            && (rotationIncludeNonClean ?? true) ? true : undefined,
          rotationIncludeOriginal: originalOptIn ? true : undefined,
          rotationOriginalLanguage: originalOptIn ? savedOriginalLanguage : undefined,
          rotationNonCleanPosters: rotationNonCleanPosters.length > 0 ? rotationNonCleanPosters : undefined,
          rotationPosterLanguages: Object.keys(rotationPosterLanguages).length > 0 ? rotationPosterLanguages : undefined,
          excludedPosters: nextExcludedPosters.length > 0 ? nextExcludedPosters : undefined,
          cleanBackdrops: effectiveRotationBackdrops.length > 0 ? effectiveRotationBackdrops : undefined,
          cleanBackdropIndex: isLandscapeMode ? 0 : (prevMapping?.cleanBackdropIndex ?? undefined),
          cleanBackdropUpdatedAt: isLandscapeMode ? new Date().toISOString() : (prevMapping?.cleanBackdropUpdatedAt ?? undefined),
          // Ereditato (null) = campo omesso, il default di spazio continua a
          // governare. In portrait non si tocca il formato landscape: si
          // preserva il valore salvato, mai il live (che può essere ereditato).
          autoRotateBackdrop: isLandscapeMode
            ? (effectiveRotationBackdrops.length > 1
              ? (autoRotateBackdropOverride === undefined ? autoRotateBackdrop : (autoRotateBackdropOverride ?? undefined))
              : undefined)
            : (prevMapping?.autoRotateBackdrop ?? undefined),
          excludedBackdrops: nextExcludedBackdrops.length > 0 ? nextExcludedBackdrops : undefined,
          networkLogo: keepFlatKey("networkLogo", networkLogo !== undefined ? networkLogo : undefined),
          // Follow congelato per-titolo (flat in portrait, preservato in
          // landscape come gli altri tuning per-shape): in landscape il flat
          // resta quello salvato, mai clobberato dal valore del formato.
          networkLogoFollowTitle: isLandscapeMode
            ? (prevMapping?.networkLogoFollowTitle ?? undefined)
            : networkLogoFollowTitle,
          // Posizione congelata per-titolo (freeze come gli altri toggle):
          // "auto" esplicito così il titolo non segue più i default dopo il save.
          // Per-formato: in landscape il flat resta quello salvato.
          networkLogoPosition: keepFlatKey("networkLogoPosition", networkLogoPosition),
          networkLogoStyle: keepFlatKey("networkLogoStyle", networkLogoStyle),
          // Cornici: una bozza invariata non congela il globale nel mapping (vedi titleFrameToSave).
          ...(Object.fromEntries(BADGE_FRAME_FAMILIES.map((f) => {
            const key = BADGE_FRAME_REGISTRY[f].key
            const draft = ({ network: networkFrame, quality: qualityFrame, separate: separateFrame, logo: logoFrame, rank: rankFrame, extra: extraFrame, genre: genreFrame } as const)[f]
            return [key, isLandscapeMode ? keepFlatKey(key, draft) : titleFrameToSave(draft, prevMapping?.[key])]
          })) as Partial<Record<FrameKey, string | null | undefined>>),
          // Cornici landscape (chiavi flat `<family>FrameLandscape`): la bozza e' quella della
          // shape corrente. In landscape scrive la bozza; in portrait il valore landscape resta
          // quello dello stash landscape (se presente) o del mapping, mai la bozza portrait.
          ...(Object.fromEntries(BADGE_FRAME_FAMILIES.map((f) => {
            const key = BADGE_FRAME_REGISTRY[f].landKey
            const prev = prevMapping?.[key]
            if (!frameShapeApplies(f, "landscape")) return [key, prev]
            if (isLandscapeMode) {
              const draft = ({ network: networkFrame, quality: qualityFrame, separate: separateFrame, logo: logoFrame, rank: rankFrame, extra: extraFrame, genre: genreFrame } as Record<BadgeFrameFamily, string | null>)[f] ?? null
              return [key, titleFrameToSave(draft, prev)]
            }
            const stashed = landscapeStash?.[BADGE_FRAME_REGISTRY[f].key]
            if (stashed !== undefined) return [key, titleFrameToSave(stashed as string | null, prev)]
            return [key, prev]
          })) as Partial<Record<LandFrameKey, string | null | undefined>>),
          logoAnchor: keepFlatKey("logoAnchor", logoAnchor),
          qualityAnchor: keepFlatKey("qualityAnchor", qualityAnchor),
          separateAnchor: keepFlatKey("separateAnchor", separateAnchor),
          topBadgeAnchor: keepFlatKey("topBadgeAnchor", topBadgeAnchor),
          extraBadgeAnchor: keepFlatKey("extraBadgeAnchor", extraBadgeAnchor),
          bottomAnchor: keepFlatKey("bottomAnchor", bottomAnchor),
          ribbonEnabled: keepFlatKey("ribbonEnabled", ribbonEnabled !== undefined ? ribbonEnabled : undefined),
          networkLogoPath: networkLogoPath ?? null,
          networkLogoName: networkLogoName ?? null,
          episodeGroupId: episodeGroupId || undefined,
          // Per-title thumbnail settings. The POST is a full replacement, and
          // null means "cleared / inherit": an omitted key would let the server
          // restore what a settings-only record still holds.
          episodeThumbnailStills: sanitizeEpisodeThumbnailStills(episodeThumbnailStills),
          thumbnailRotation: typeof thumbnailRotationOverride === "boolean" ? thumbnailRotationOverride : null,
          posterShape,
          // Graphical layout congelato per-titolo (flat in portrait, preservato
          // in landscape come gli altri tuning per-shape): in landscape il flat
          // resta quello salvato, mai clobberato dal valore del formato.
          posterLayout: keepFlatKey("posterLayout", posterLayout),
          // Fresh apply scope congelato per-titolo (stessa regola per-shape
          // del layout sopra): in landscape il flat resta quello salvato.
          posterFreshScope: keepFlatKey("posterFreshScope", posterFreshScope),
          posterLayoutOthers: keepFlatKey("posterLayoutOthers", posterLayoutOthers),
          // Cornice stagionale congelata per-titolo (flat unico condiviso
          // tra i formati: nessuna indipendenza per-formato, nessuno stash
          // landscape, nessun backfill — come ratingSources sopra). Null =
          // Automatico (assente nel payload = segue la lista di origine);
          // "none" = sopprime un tema ereditato; i temi seguono il titolo.
          seasonalTheme: seasonalTheme ?? undefined,
          landscape: landscapeProfile,
        }),
      })
      setPreviewId(`${selected.media_type}:${selected.id}`)
      // Conferma pillola/goccia arancio (lo stile e l'animazione vengono dal CSS globale).
      // Per-title success only: bottom-right on desktop via per-toast override;
      // below lg it inherits the global top-center.
      if (!overrides.silent) {
        const successPosition = saveSuccessToastPosition()
        import("sonner").then(({ toast }) => toast.success(t("ui.saveSuccess"), {
          ...toastTimer(2500),
          ...(successPosition ? { position: successPosition } : {}),
        }))
      }
      await loadMappings()
      return true
    } catch (error) {
      // 401 = istanza con ADMIN_TOKEN/multi-user senza sblocco: il generico
      // "errore" non dice cosa fare — guida allo sblocco admin (che abilita
      // anche i salvataggi, vedi ui.adminTokenDesc).
      if (!overrides.silent) {
        const toastMsg = error instanceof ApiError && error.status === 401
          ? t("ui.clearCacheUnauthorized")
          : t("ui.saveError")
        import("sonner").then(({ toast }) => toast.error(toastMsg))
      }
      if (overrides.silent) throw error
      return false
    }
  }, [selected, previewPoster, selectedLogo, metaInfo, logoScale, logoOffsetX, logoOffsetY, trendRank, globalBadges, rankingBadges, badgeGenre, badgeYear, badgeRating, badgeQuality, ageBadge, ageCountry, ageBadgeStyle, awardBadgeStyle, customRatings, ratingSources, titleRatingsMax, separateRatings, separateRatingsStyle, seasonalTheme, mdblistAnimeList, loadMappings, customBadge, badgeStyle, rankingBadgeStyle, extraBadgeStyle, badgeFont, qualityBadgeStyle, videoFormats, blurEnabled, blurIntensity, blurFade, blurDarkness, landscapeBlur, landscapeBlurDirty, tintStrength, topShade, topShadeHeight, gradientHeight, topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, genreBadgeScale, qualityBadgeScale, separateBadgeScale, separateBadgeOffsetX, separateBadgeOffsetY, badgeItemTransforms, networkLogoScale, genreBadgeOffsetX, genreBadgeOffsetY, qualityBadgeOffsetX, qualityBadgeOffsetY, networkLogoOffsetX, networkLogoOffsetY, rotationPosters, rotationIncludeNonClean, rotationIncludeOriginal, titleOrigLang, autoRotateClean, autoRotateCleanOverride, defaultAutoRotateClean, excludedPosters, rotationBackdrops, autoRotateBackdrop, defaultAutoRotateBackdrop, excludedBackdrops, backdrops, defaultBadgeStyle, defaultRankingBadgeStyle, defaultExtraBadgeStyle, defaultGlobalBadges, defaultRankingBadges, defaultBadgeGenre, defaultBadgeYear, defaultBadgeRating, defaultBadgeQuality, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultAwardBadgeStyle, defaultCustomRatings, defaultSeparateRatings, defaultBadgeFont, defaultQualityBadgeStyle, defaultVideoFormats, defaultNetworkLogo, defaultNetworkLogoPosition, defaultNetworkLogoStyle, defaultLogoAnchor, defaultQualityAnchor, defaultSeparateAnchor, defaultTopBadgeAnchor, defaultExtraBadgeAnchor, defaultBottomAnchor, defaultRibbonEnabled, posters, mappingsMap, accentColor, autoAccentColor, accentColorTop, backdropOffsetX, backdropOffsetY, backdropScale, selectedBackdrop, networkLogo, networkLogoPosition, networkLogoStyle, logoAnchor, qualityAnchor, separateAnchor, topBadgeAnchor, extraBadgeAnchor, bottomAnchor, networkLogoFollowTitle, ribbonEnabled, episodeGroupId, episodeThumbnailStills, thumbnailRotationOverride, posterShape, posterLayout, posterFreshScope, posterLayoutOthers, portraitBaseBackdropPath, portraitBaseLogoPath, logoAutoSelected, logoText, logoFont]) // eslint-disable-line react-hooks/exhaustive-deps -- intentionally complete to save all poster state

  return saveConfig
}
