"use client"

import { useCallback } from "react"
import type { TMDBImage } from "@/lib/types"
import { type DefaultsState } from "@/lib/useDefaults"
import type { VisualPresetValues } from "@/lib/visual-presets"
import { clearedExtraForPresetApply } from "@/lib/extra-materialize"
import { projectPerTitleVisualPreset } from "@/lib/per-title-preset"
import { logoEffectiveAutoScale } from "@/lib/logo-selection"
import { resolveShapeBadgeItemTransforms } from "@/lib/badge-item-transforms"
import { resolveNetworkEffectiveView } from "@/lib/network-follow"
import type { EditorDefaults } from "./editor-defaults"
import type { useEditorArtworkState } from "./use-artwork-state"
import type { useEditorPerTitleBadges } from "./use-per-title-badges"
import type { useLandscapeBlurState } from "./use-landscape-blur-state"

/**
 * Look-level editor actions: apply a visual preset to the defaults, project
 * a preset onto the title being edited, and reset the per-title visuals to
 * the effective shape defaults after a cover-only save.
 */
export function useVisualPresetActions(defaults: EditorDefaults, { setLogoScale, setLogoOffsetX, setLogoOffsetY, setBackdropScale, setBackdropOffsetX, setBackdropOffsetY, setCustomBadge, setAgeBadge, setAgeCountry, setAgeBadgeStyle, setAwardBadgeStyle, setSeasonalTheme, setLandscapeBlur, resetLandscapeBlur }: Pick<ReturnType<typeof useEditorArtworkState>, "setLogoScale" | "setLogoOffsetX" | "setLogoOffsetY" | "setBackdropScale" | "setBackdropOffsetX" | "setBackdropOffsetY">
  & Pick<ReturnType<typeof useEditorPerTitleBadges>, "setCustomBadge" | "setAgeBadge" | "setAgeCountry" | "setAgeBadgeStyle" | "setAwardBadgeStyle" | "setSeasonalTheme">
  & Pick<ReturnType<typeof useLandscapeBlurState>, "setLandscapeBlur" | "resetLandscapeBlur">) {
  const {
    defaultAgeBadge, defaultAgeBadgeStyle, defaultAgeCountry, defaultAwardBadgeStyle, defaultBadgeFont,
    defaultBadgeGenre, defaultBadgeGenreShort, defaultBadgeItemTransforms, defaultBadgeQuality,
    defaultBadgeRating, defaultBadgeStyle, defaultBadgeYear, defaultBlurDarkness, defaultBlurEnabled,
    defaultBlurFade, defaultBlurIntensity, defaultBottomAnchor, defaultCustomRatings,
    defaultExtraBadgeAnchor, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, defaultExtraBadgeScale,
    defaultExtraBadgeStyle, defaultGenreBadgeOffsetX, defaultGenreBadgeOffsetY, defaultGenreBadgeScale,
    defaultGlobalBadges, defaultGradientHeight, defaultLogoAnchor, defaultLogoOffsetX, defaultLogoOffsetY,
    defaultLogoScale, defaultNetworkLogo, defaultNetworkLogoFollowTitle, defaultNetworkLogoOffsetX,
    defaultNetworkLogoOffsetY, defaultNetworkLogoPosition, defaultNetworkLogoStyle, defaultNetworkLogoScale, defaultPosterFreshScope, defaultPosterLayoutOthers,
    defaultPosterLayout, defaultQualityAnchor, defaultQualityBadgeOffsetX, defaultQualityBadgeOffsetY,
    defaultQualityBadgeScale, defaultQualityBadgeStyle, defaultQualityGroupLayout, defaultRankingBadgeStyle,
    defaultRankingBadges, defaultRatingSources, defaultRibbonEnabled, defaultSeparateAnchor,
    defaultSeparateBadgeOffsetX, defaultSeparateBadgeOffsetY, defaultSeparateBadgeScale,
    defaultSeparateRatings, defaultSeparateRatingsStyle, defaultTintStrength, defaultTopBadgeAnchor,
    defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultTopBadgeScale, defaultTopShade,
    defaultTopShadeHeight, defaultVideoFormats, posterFreshScope, posterLayout, posterShape, update,
    landscape: landscapeDefaults,
  } = defaults
  const applyVisualPreset = useCallback((values: VisualPresetValues, target: "portrait" | "landscape" = "portrait") => {
    // Preset senza follow (legacy) o null = eredita: mai null nello stato
    // (i default restano booleani come gli altri toggle).
    const { defaultNetworkLogoFollowTitle, ...rest } = values
    const patch = { ...(defaultNetworkLogoFollowTitle == null ? rest : { ...rest, defaultNetworkLogoFollowTitle }) } as Record<string, unknown>
    // Full look application per edit target: a legacy preset without extra
    // clears the TARGET's missing/null extra axes to null (follow the
    // target's own rank, keeps legacy URLs); a modern preset with explicit
    // extra always wins. The other shape is never touched (its frozen
    // preservation from the isolated helpers survives). Layers without rank
    // keys (partial other-family patches) are left untouched.
    if (target === "landscape") {
      const land = patch.landscape
      if (land != null && typeof land === "object") {
        // Copy: patch.landscape may alias the caller's object (live profile
        // or a frozen preset), never mutate input.
        const l = { ...(land as Record<string, unknown>) }
        const cleared = clearedExtraForPresetApply(
          {
            scale: l.topBadgeScale as number | null | undefined,
            offsetX: l.topBadgeOffsetX as number | null | undefined,
            offsetY: l.topBadgeOffsetY as number | null | undefined,
          },
          {
            scale: l.extraBadgeScale as number | null | undefined,
            offsetX: l.extraBadgeOffsetX as number | null | undefined,
            offsetY: l.extraBadgeOffsetY as number | null | undefined,
          },
        )
        if (cleared) {
          l.extraBadgeScale = cleared.scale
          l.extraBadgeOffsetX = cleared.offsetX
          l.extraBadgeOffsetY = cleared.offsetY
        }
        // A preset replaces the whole look of the target: its fallback-layout
        // geometry profile (`fbg`) is not part of any preset, so it is cleared
        // (explicit null shadows the saved one) instead of keeping the previous
        // look's sizes/offsets in the Fallback layout.
        l.fallbackGeometry = (l.fallbackGeometry as string | null | undefined) ?? null
        patch.landscape = l
      }
    } else {
      patch.defaultFallbackGeometry = (patch.defaultFallbackGeometry as string | null | undefined) ?? null
      const cleared = clearedExtraForPresetApply(
        {
          scale: patch.defaultTopBadgeScale as number | null | undefined,
          offsetX: patch.defaultTopBadgeOffsetX as number | null | undefined,
          offsetY: patch.defaultTopBadgeOffsetY as number | null | undefined,
        },
        {
          scale: patch.defaultExtraBadgeScale as number | null | undefined,
          offsetX: patch.defaultExtraBadgeOffsetX as number | null | undefined,
          offsetY: patch.defaultExtraBadgeOffsetY as number | null | undefined,
        },
      )
      if (cleared) {
        patch.defaultExtraBadgeScale = cleared.scale
        patch.defaultExtraBadgeOffsetX = cleared.offsetX
        patch.defaultExtraBadgeOffsetY = cleared.offsetY
      }
    }
    update(patch as Partial<DefaultsState>)
  }, [update])

  // Per-title preset apply (EditView quick chooser): proiezione pura sul
  // formato in editing, MAI default*. Un solo merge atomico di chiavi bare
  // via update() (live draft: nessun PUT default, payload invariato); logo e
  // sfumatura landscape vivono in useState locali e passano dai setter
  // dedicati (setLandscapeBlur alza il dirty come un edit, guida il save).
  // posterShape/artwork/Badge Lab binding intoccati (la proiezione non li
  // emette).
  const applyPerTitleVisualPreset = useCallback((values: VisualPresetValues, logo?: Pick<TMDBImage, "width" | "height"> | null) => {
    const projection = projectPerTitleVisualPreset(values, posterShape)
    if (Object.keys(projection.bare).length > 0) {
      update(projection.bare)
    }
    if (projection.logo.scale !== undefined) {
      // Explicit number = exact (explicit); null = documented auto-fit request
      // on the CURRENT title's logo (correzione c1: Fresh EFFETTIVO via
      // logoEffectiveAutoScale con rank ignoto qui — scope "all" = 100, ranked
      // = aspect conservativo riallineato dal rank-effect in context — mai 100
      // baked; Standard = single source logoDefaultScale, fallback 75).
      // Never preserve the live scale. Auto marks provenance (preview
      // sentinel, save null); explicit marks explicit.
      // The auto scale resolves against the APPLIED layout/scope (the staged
      // bare values when the preset owns them), never the live pre-apply
      // pair — otherwise applying Fresh to a Standard title (or back) would
      // bake the outgoing look's scale while the staged recipe says otherwise.
      if (projection.logo.scale === null) {
        const appliedLayout = typeof projection.bare.posterLayout === "string"
          ? projection.bare.posterLayout
          : posterLayout
        const appliedScope = typeof projection.bare.posterFreshScope === "string"
          ? projection.bare.posterFreshScope
          : posterFreshScope
        setLogoScale(
          logoEffectiveAutoScale(logo, { posterLayout: appliedLayout, posterFreshScope: appliedScope, displayedRank: null }),
          { auto: true },
        )
      } else {
        setLogoScale(projection.logo.scale)
      }
    }
    if (projection.logo.offsetX !== undefined) setLogoOffsetX(projection.logo.offsetX)
    if (projection.logo.offsetY !== undefined) setLogoOffsetY(projection.logo.offsetY)
    if (posterShape === "landscape" && Object.keys(projection.landscapeBlur).length > 0) {
      setLandscapeBlur(projection.landscapeBlur)
    }
  }, [posterShape, posterLayout, posterFreshScope, update, setLogoScale, setLogoOffsetX, setLogoOffsetY, setLandscapeBlur])

  // Reset post-"solo copertina": un solo merge atomico dei bare visuali ai
  // default EFFETTIVI di formato (stessa `effectiveDefaultsForShape` del
  // server: in landscape il profilo Orizzontale vince sui flat chiave per
  // chiave, mai i flat grezzi — altrimenti preview=100 e salvato=140).
  // Extra: esplicito effettivo (profilo ?? globale, null = fallback legacy
  // preservato con check undefined — mai sempre-null); videoFormats:
  // effettivo esplicito (profilo ?? globale, null eredita il globale via
  // ??). Network follow/offset via `resolveNetworkEffectiveView` (stessa
  // semantica server: un flat fixed portrait non leakka assoluti in
  // landscape). Logo e disabled preservati (congelati dal save); la scala
  // segue `selectLogo` (default di formato > default globali > auto-fit sul
  // logo mantenuto, mai il live manuale). Sfumatura landscape dal profilo
  // Orizzontale (dirty azzerato via resetLandscapeBlur); i flat sfumatura
  // restano il profilo portrait. Intoccati: logoDisabled, posterShape,
  // logoAlign, artwork, rotazioni, esclusioni, episodeGroupId,
  // preRelease/ribbonSide (solo globali).
  const resetPerTitleVisuals = useCallback((logo?: Pick<TMDBImage, "width" | "height"> | null) => {
    const isLandReset = posterShape === "landscape"
    const land = isLandReset ? (landscapeDefaults ?? null) : null
    // Effective network view (server semantics, mapping assente: solo default
    // globali + profilo — mai leak di assoluti portrait in landscape).
    const netResetView = resolveNetworkEffectiveView(
      null,
      {
        networkLogoFollowTitle: defaultNetworkLogoFollowTitle,
        networkLogoOffsetX: defaultNetworkLogoOffsetX,
        networkLogoOffsetY: defaultNetworkLogoOffsetY,
      },
      land,
      isLandReset ? "landscape" : "poster",
    )
    update({
      globalBadges: land?.globalBadges ?? defaultGlobalBadges,
      rankingBadges: land?.rankingBadges ?? defaultRankingBadges,
      badgeGenre: land?.badgeGenre ?? defaultBadgeGenre,
      badgeYear: land?.badgeYear ?? defaultBadgeYear,
      badgeRating: land?.badgeRating ?? defaultBadgeRating,
      badgeQuality: land?.badgeQuality ?? defaultBadgeQuality,
      customRatings: land?.customRatings ?? defaultCustomRatings,
      ratingSources: defaultRatingSources,
      separateRatings: land?.separateRatings ?? defaultSeparateRatings,
      separateRatingsStyle: land?.separateRatingsStyle ?? defaultSeparateRatingsStyle,
      posterLayout: land?.posterLayout ?? defaultPosterLayout,
      posterFreshScope: land?.posterFreshScope ?? defaultPosterFreshScope,
      posterLayoutOthers: land?.posterLayoutOthers ?? defaultPosterLayoutOthers,
      badgeStyle: land?.badgeStyle ?? defaultBadgeStyle,
      rankingBadgeStyle: land?.rankingBadgeStyle ?? defaultRankingBadgeStyle,
      extraBadgeStyle: land?.extraBadgeStyle ?? defaultExtraBadgeStyle,
      badgeFont: land?.badgeFont ?? defaultBadgeFont,
      qualityBadgeStyle: land?.qualityBadgeStyle ?? defaultQualityBadgeStyle,
      qualityGroupLayout: land?.qualityGroupLayout ?? defaultQualityGroupLayout,
      videoFormats: land?.videoFormats ?? defaultVideoFormats,
      networkLogo: land?.networkLogo ?? defaultNetworkLogo,
      networkLogoPosition: land?.networkLogoPosition ?? defaultNetworkLogoPosition,
      networkLogoStyle: land?.networkLogoStyle ?? defaultNetworkLogoStyle,
      logoAnchor: land?.logoAnchor ?? defaultLogoAnchor,
      qualityAnchor: land?.qualityAnchor ?? defaultQualityAnchor,
      separateAnchor: land?.separateAnchor ?? defaultSeparateAnchor,
      topBadgeAnchor: land?.topBadgeAnchor ?? defaultTopBadgeAnchor,
      extraBadgeAnchor: land?.extraBadgeAnchor ?? defaultExtraBadgeAnchor,
      bottomAnchor: land?.bottomAnchor ?? defaultBottomAnchor,
      networkLogoFollowTitle: netResetView.follow,
      ribbonEnabled: land?.ribbonEnabled ?? defaultRibbonEnabled,
      gradientHeight: defaultGradientHeight,
      blurEnabled: defaultBlurEnabled,
      blurIntensity: defaultBlurIntensity,
      blurFade: defaultBlurFade,
      blurDarkness: defaultBlurDarkness,
      tintStrength: defaultTintStrength,
      topShade: defaultTopShade,
      topShadeHeight: defaultTopShadeHeight,
      topBadgeScale: land?.topBadgeScale ?? defaultTopBadgeScale,
      topBadgeOffsetX: land?.topBadgeOffsetX ?? defaultTopBadgeOffsetX,
      topBadgeOffsetY: land?.topBadgeOffsetY ?? defaultTopBadgeOffsetY,
      // Null esplicito del profilo = fallback legacy (preservato): solo
      // undefined eredita il globale. Mai sempre-null (rispetta l'extra
      // globale esplicito).
      extraBadgeScale: land?.extraBadgeScale !== undefined ? land.extraBadgeScale : defaultExtraBadgeScale,
      extraBadgeOffsetX: land?.extraBadgeOffsetX !== undefined ? land.extraBadgeOffsetX : defaultExtraBadgeOffsetX,
      extraBadgeOffsetY: land?.extraBadgeOffsetY !== undefined ? land.extraBadgeOffsetY : defaultExtraBadgeOffsetY,
      genreBadgeScale: land?.genreBadgeScale ?? defaultGenreBadgeScale,
      genreBadgeOffsetX: land?.genreBadgeOffsetX ?? defaultGenreBadgeOffsetX,
      genreBadgeOffsetY: land?.genreBadgeOffsetY ?? defaultGenreBadgeOffsetY,
      qualityBadgeScale: land?.qualityBadgeScale ?? defaultQualityBadgeScale,
      qualityBadgeOffsetX: land?.qualityBadgeOffsetX ?? defaultQualityBadgeOffsetX,
      qualityBadgeOffsetY: land?.qualityBadgeOffsetY ?? defaultQualityBadgeOffsetY,
      separateBadgeScale: land?.separateBadgeScale ?? defaultSeparateBadgeScale,
      separateBadgeOffsetX: land?.separateBadgeOffsetX ?? defaultSeparateBadgeOffsetX,
      separateBadgeOffsetY: land?.separateBadgeOffsetY ?? defaultSeparateBadgeOffsetY,
      // Per-item corrections: profile wins when the shape owns the key
      // (including an explicit `null` = automatic layout), else the flat
      // (same inherit contract as every other geometry field).
      badgeItemTransforms: resolveShapeBadgeItemTransforms(land, defaultBadgeItemTransforms),
      networkLogoScale: land?.networkLogoScale ?? defaultNetworkLogoScale,
      networkLogoOffsetX: netResetView.follow ? netResetView.relativeX : (netResetView.fixedX ?? defaultNetworkLogoOffsetX),
      networkLogoOffsetY: netResetView.follow ? netResetView.relativeY : (netResetView.fixedY ?? defaultNetworkLogoOffsetY),
    })
    const isLand = posterShape === "landscape"
    // Scala titolo: default effettivi di formato (espliciti, anche 75/200) >
    // auto EFFETTIVO sul logo mantenuto (correzione c1: scope "all" + fresh =
    // 100, ranked + rank ignoto = aspect conservativo — mai 75/100 baked come
    // esplicito; il rank-effect in context riallinea i soli auto al rank noto).
    // Espliciti sempre preservati; gli auto marcano provenance (save null).
    const resetLayout = (isLand ? landscapeDefaults?.posterLayout : undefined) ?? defaultPosterLayout
    const resetScope = (isLand ? landscapeDefaults?.posterFreshScope : undefined) ?? defaultPosterFreshScope
    const resetDefaultScale = (isLand ? landscapeDefaults?.logoScale : undefined) ?? defaultLogoScale
    if (resetDefaultScale != null) {
      setLogoScale(resetDefaultScale)
    } else {
      setLogoScale(
        logoEffectiveAutoScale(logo, { posterLayout: resetLayout, posterFreshScope: resetScope, displayedRank: null }),
        { auto: true },
      )
    }
    setLogoOffsetX((isLand ? landscapeDefaults?.logoOffsetX : undefined) ?? defaultLogoOffsetX ?? 0)
    setLogoOffsetY((isLand ? landscapeDefaults?.logoOffsetY : undefined) ?? defaultLogoOffsetY ?? 0)
    setBackdropScale(100)
    setBackdropOffsetX(0)
    setBackdropOffsetY(0)
    setCustomBadge(null)
    // Badge età per-titolo: default effettivi di forma (mai il live del
    // titolo precedente — stesso isolamento degli altri visuali; i setter
    // validano fail-closed come il server).
    setAgeBadge(isLandReset ? (land?.ageBadge ?? defaultAgeBadge) : defaultAgeBadge)
    setAgeCountry(isLandReset ? (land?.ageCountry ?? defaultAgeCountry) : defaultAgeCountry)
    setAgeBadgeStyle(isLandReset ? (land?.ageBadgeStyle ?? defaultAgeBadgeStyle) : defaultAgeBadgeStyle)
    setAwardBadgeStyle(isLandReset ? (land?.awardBadgeStyle ?? defaultAwardBadgeStyle) : defaultAwardBadgeStyle)
    // Cornice stagionale per-titolo: il save "solo copertina" azzera la
    // scelta (Automatico = segue la lista) come gli altri visuali custom —
    // il mapping congelato contiene solo cover/logo/metadati.
    setSeasonalTheme(null)
    resetLandscapeBlur({
      gradientHeight: landscapeDefaults?.gradientHeight ?? defaultGradientHeight,
      blurEnabled: landscapeDefaults?.blurEnabled ?? defaultBlurEnabled,
      blurIntensity: landscapeDefaults?.blurIntensity ?? defaultBlurIntensity,
      blurFade: landscapeDefaults?.blurFade ?? defaultBlurFade ?? 70,
      blurDarkness: landscapeDefaults?.blurDarkness ?? defaultBlurDarkness,
      tintStrength: landscapeDefaults?.tintStrength ?? defaultTintStrength,
      topShade: landscapeDefaults?.topShade ?? defaultTopShade,
      topShadeHeight: landscapeDefaults?.topShadeHeight ?? defaultTopShadeHeight,
    })
  }, [update, posterShape, landscapeDefaults, defaultGlobalBadges, defaultRankingBadges, defaultBadgeGenre, defaultBadgeYear, defaultBadgeGenreShort, defaultBadgeRating, defaultBadgeQuality, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultAwardBadgeStyle, defaultCustomRatings, defaultRatingSources, defaultSeparateRatings, defaultSeparateRatingsStyle, defaultPosterLayout, defaultPosterFreshScope, defaultPosterLayoutOthers, defaultBadgeStyle, defaultRankingBadgeStyle, defaultExtraBadgeStyle, defaultBadgeFont, defaultQualityBadgeStyle, defaultQualityGroupLayout, defaultVideoFormats, defaultNetworkLogo, defaultNetworkLogoPosition, defaultNetworkLogoStyle, defaultLogoAnchor, defaultTopBadgeAnchor, defaultExtraBadgeAnchor, defaultBottomAnchor, defaultNetworkLogoFollowTitle, defaultRibbonEnabled, defaultGradientHeight, defaultBlurEnabled, defaultBlurIntensity, defaultBlurFade, defaultBlurDarkness, defaultTintStrength, defaultTopShade, defaultTopShadeHeight, defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, defaultGenreBadgeScale, defaultGenreBadgeOffsetX, defaultGenreBadgeOffsetY, defaultQualityBadgeScale, defaultQualityBadgeOffsetX, defaultQualityBadgeOffsetY, defaultSeparateBadgeScale, defaultSeparateBadgeOffsetX, defaultSeparateBadgeOffsetY, defaultNetworkLogoScale, defaultNetworkLogoOffsetX, defaultNetworkLogoOffsetY, defaultLogoScale, defaultLogoOffsetX, defaultLogoOffsetY, setAgeBadge, setAgeCountry, setAgeBadgeStyle, setAwardBadgeStyle, setSeasonalTheme]) // eslint-disable-line react-hooks/exhaustive-deps -- setter refs are stable
  return { applyVisualPreset, applyPerTitleVisualPreset, resetPerTitleVisuals }
}
