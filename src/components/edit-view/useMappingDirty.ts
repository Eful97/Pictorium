"use client"

import { useMemo } from "react"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import type { Mapping } from "@/lib/types"
import { isGradientDirtyForShape, isArtworkDirty, isMappingDirty } from "@/lib/gradient-dirty"
import { isCustomPosterUrl } from "@/lib/utils"

/** Confronto bozza live ↔ mapping salvato (banner "non salvato" e stato del tasto Salva). */
export function useMappingDirty(selectedMapping: Mapping | undefined) {
  const accentColor = usePSelector((v) => v.accentColor)
  const autoAccentColor = usePSelector((v) => v.autoAccentColor)
  const accentColorTop = usePSelector((v) => v.accentColorTop)
  const portraitBaseBackdropPath = usePSelector((v) => v.portraitBaseBackdropPath)
  const previewPoster = usePSelector((v) => v.previewPoster)
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const ed = usePosterEditor()

  // Il modale "Testa URL Stremio" mostra lo stato SALVATO (stesso URL dei
  // cataloghi): con preset/slider non ancora salvati la sfumatura in preview
  // non corrisponde. Il confronto segue il formato visualizzato (in landscape
  // la preview mostra il profilo Orizzontale, non i flat).
  const isLandscapeTuning = ed.posterShape === "landscape"
  const gradientDirty = useMemo(() => isGradientDirtyForShape(
    isLandscapeTuning
      ? { ...ed.landscapeBlur }
      : {
        gradientHeight: ed.gradientHeight, blurEnabled: ed.blurEnabled,
        blurIntensity: ed.blurIntensity, blurFade: ed.blurFade, blurDarkness: ed.blurDarkness,
        tintStrength: ed.tintStrength, topShade: ed.topShade, topShadeHeight: ed.topShadeHeight,
      },
    selectedMapping ?? null,
    isLandscapeTuning
      ? {
        gradientHeight: ed.landscape?.gradientHeight ?? ed.defaultGradientHeight,
        blurEnabled: ed.landscape?.blurEnabled ?? ed.defaultBlurEnabled,
        blurIntensity: ed.landscape?.blurIntensity ?? ed.defaultBlurIntensity,
        blurFade: ed.landscape?.blurFade ?? ed.defaultBlurFade ?? 70,
        blurDarkness: ed.landscape?.blurDarkness ?? ed.defaultBlurDarkness,
        tintStrength: ed.landscape?.tintStrength ?? ed.defaultTintStrength,
        topShade: ed.landscape?.topShade ?? ed.defaultTopShade,
        topShadeHeight: ed.landscape?.topShadeHeight ?? ed.defaultTopShadeHeight,
      }
      : {
        gradientHeight: ed.defaultGradientHeight, blurEnabled: ed.defaultBlurEnabled,
        blurIntensity: ed.defaultBlurIntensity, blurFade: ed.defaultBlurFade, blurDarkness: ed.defaultBlurDarkness,
        tintStrength: ed.defaultTintStrength, topShade: ed.defaultTopShade,
        topShadeHeight: ed.defaultTopShadeHeight,
      },
    ed.posterShape,
  ), [ed.landscapeBlur, ed.gradientHeight, ed.blurEnabled, ed.blurIntensity, ed.blurFade, ed.blurDarkness, ed.tintStrength, ed.topShade, ed.topShadeHeight, ed.landscape, ed.defaultGradientHeight, ed.defaultBlurEnabled, ed.defaultBlurIntensity, ed.defaultBlurFade, ed.defaultBlurDarkness, ed.defaultTintStrength, ed.defaultTopShade, ed.defaultTopShadeHeight, ed.posterShape, selectedMapping, isLandscapeTuning])

  // Il modale mostra lo stato SALVATO: anche poster/sfondo/formato/logo non
  // ancora salvati divergono dalla preview (Best Fit orizzontale scelto ma
  // non salvato → Stremio mostra ancora il primo TMDB).
  const previewPosterFilePath = previewPoster?.file_path ?? null
  const previewCustomPosterUrl = previewPosterFilePath && isCustomPosterUrl(previewPosterFilePath) ? previewPosterFilePath : null
  // Landscape current base (same derivation as the portrait one above): a
  // selected custom tile counts as custom, never as a TMDB backdropPath.
  const selectedBackdropFilePath = ed.selectedBackdrop?.file_path ?? null
  const selectedCustomBackdropUrl = selectedBackdropFilePath && isCustomPosterUrl(selectedBackdropFilePath) ? selectedBackdropFilePath : null

  const artworkDirty = useMemo(() => isArtworkDirty(
    {
      posterPath: previewPosterFilePath,
      customPosterUrl: previewCustomPosterUrl,
      backdropPath: selectedBackdropFilePath,
      customBackdropUrl: selectedCustomBackdropUrl,
      posterShape: ed.posterShape,
      logoPath: selectedLogo?.file_path ?? null,
      logoDisabled: ed.logoDisabled,
    },
    selectedMapping ?? null,
    ed.defaultPosterShape,
  ), [previewPosterFilePath, previewCustomPosterUrl, selectedBackdropFilePath, selectedCustomBackdropUrl, ed.posterShape, selectedLogo?.file_path, ed.logoDisabled, selectedMapping, ed.defaultPosterShape])

  // Default effettivi del formato visualizzato per i controlli che il mapping
  // può non congelare (badge età, formati A/V, fonti voto): la baseline
  // "salvata" del dirty è `mapping ?? default di forma`, la stessa catena con
  // cui l'apertura inizializza il live — un default globale non è una modifica.
  const mappingVisualDefaults = useMemo(() => ({
    ageBadge: isLandscapeTuning
      ? (ed.landscape?.ageBadge ?? ed.defaultAgeBadge)
      : ed.defaultAgeBadge,
    ageCountry: isLandscapeTuning
      ? (ed.landscape?.ageCountry ?? ed.defaultAgeCountry)
      : ed.defaultAgeCountry,
    ageBadgeStyle: isLandscapeTuning
      ? (ed.landscape?.ageBadgeStyle ?? ed.defaultAgeBadgeStyle)
      : ed.defaultAgeBadgeStyle,
    videoFormats: isLandscapeTuning
      ? (ed.landscape?.videoFormats ?? ed.defaultVideoFormats)
      : ed.defaultVideoFormats,
    ratingSources: ed.defaultRatingSources,
    // Legacy mappings often lack the quality offsets: the live editor opens at
    // the format defaults (-4/+6 portrait, 0/0 landscape), so that is the
    // baseline — never 0.
    qualityBadgeOffsetX: isLandscapeTuning
      ? (ed.landscape?.qualityBadgeOffsetX ?? ed.defaultQualityBadgeOffsetX)
      : ed.defaultQualityBadgeOffsetX,
    qualityBadgeOffsetY: isLandscapeTuning
      ? (ed.landscape?.qualityBadgeOffsetY ?? ed.defaultQualityBadgeOffsetY)
      : ed.defaultQualityBadgeOffsetY,
  }), [isLandscapeTuning, ed.landscape, ed.defaultAgeBadge, ed.defaultAgeCountry, ed.defaultAgeBadgeStyle, ed.defaultVideoFormats, ed.defaultRatingSources, ed.defaultQualityBadgeOffsetX, ed.defaultQualityBadgeOffsetY])

  const mappingDirtyBase = useMemo(() => isMappingDirty(
    {
      artwork: {
        posterPath: previewPosterFilePath,
        customPosterUrl: previewCustomPosterUrl,
        backdropPath: selectedBackdropFilePath,
        customBackdropUrl: selectedCustomBackdropUrl,
        posterShape: ed.posterShape,
        logoPath: selectedLogo?.file_path ?? null,
        logoDisabled: ed.logoDisabled,
      },
      gradient: isLandscapeTuning
        ? { ...ed.landscapeBlur }
        : {
          gradientHeight: ed.gradientHeight, blurEnabled: ed.blurEnabled,
          blurIntensity: ed.blurIntensity, blurFade: ed.blurFade, blurDarkness: ed.blurDarkness,
          tintStrength: ed.tintStrength, topShade: ed.topShade, topShadeHeight: ed.topShadeHeight,
        },
      logoScale: ed.logoScale,
      logoOffsetX: ed.logoOffsetX,
      logoOffsetY: ed.logoOffsetY,
      topBadgeScale: ed.topBadgeScale,
      topBadgeOffsetX: ed.topBadgeOffsetX,
      topBadgeOffsetY: ed.topBadgeOffsetY,
      extraBadgeScale: ed.extraBadgeScale,
      extraBadgeOffsetX: ed.extraBadgeOffsetX,
      extraBadgeOffsetY: ed.extraBadgeOffsetY,
      genreBadgeScale: ed.genreBadgeScale,
      genreBadgeOffsetX: ed.genreBadgeOffsetX,
      genreBadgeOffsetY: ed.genreBadgeOffsetY,
      qualityBadgeScale: ed.qualityBadgeScale,
      qualityBadgeOffsetX: ed.qualityBadgeOffsetX,
      qualityBadgeOffsetY: ed.qualityBadgeOffsetY,
      separateBadgeScale: ed.separateBadgeScale,
      separateBadgeOffsetX: ed.separateBadgeOffsetX,
      separateBadgeOffsetY: ed.separateBadgeOffsetY,
      badgeItemTransforms: ed.badgeItemTransforms,
      networkLogoScale: ed.networkLogoScale,
      networkLogoOffsetX: ed.networkLogoOffsetX,
      networkLogoOffsetY: ed.networkLogoOffsetY,
      backdropScale: ed.backdropScale,
      backdropOffsetX: ed.backdropOffsetX,
      backdropOffsetY: ed.backdropOffsetY,
      globalBadges: ed.globalBadges,
      rankingBadges: ed.rankingBadges,
      badgeGenre: ed.badgeGenre,
      badgeYear: ed.badgeYear,
      badgeRating: ed.badgeRating,
      badgeQuality: ed.badgeQuality,
      customRatings: ed.customRatings,
      separateRatings: ed.separateRatings,
      separateRatingsStyle: ed.separateRatingsStyle,
      posterLayout: ed.posterLayout,
      posterFreshScope: ed.posterFreshScope,
      posterLayoutOthers: ed.posterLayoutOthers,
      networkLogo: ed.networkLogo,
      ribbonEnabled: ed.ribbonEnabled,
      networkLogoPosition: ed.networkLogoPosition,
      networkLogoStyle: ed.networkLogoStyle,
      logoAnchor: ed.logoAnchor,
      qualityAnchor: ed.qualityAnchor,
      networkFrame: ed.networkFrame,
      qualityFrame: ed.qualityFrame,
      separateFrame: ed.separateFrame,
      logoFrame: ed.logoFrame,
      rankFrame: ed.rankFrame,
      extraFrame: ed.extraFrame,
      genreFrame: ed.genreFrame,
      separateAnchor: ed.separateAnchor,
      topBadgeAnchor: ed.topBadgeAnchor,
      extraBadgeAnchor: ed.extraBadgeAnchor,
      bottomAnchor: ed.bottomAnchor,
      networkLogoFollowTitle: ed.networkLogoFollowTitle,
      qualityBadgeStyle: ed.qualityBadgeStyle,
      qualityGroupLayout: ed.qualityGroupLayout,
      badgeStyle: ed.badgeStyle,
      rankingBadgeStyle: ed.rankingBadgeStyle,
      extraBadgeStyle: ed.extraBadgeStyle,
      badgeFont: ed.badgeFont,
      awardBadgeStyle: ed.awardBadgeStyle,
      customBadge: ed.customBadge,
      ageBadge: ed.ageBadge,
      ageCountry: ed.ageCountry,
      ageBadgeStyle: ed.ageBadgeStyle,
      videoFormats: ed.videoFormats,
      ratingSources: ed.ratingSources,
      separateRatingsMax: ed.titleRatingsMax,
      seasonalTheme: ed.seasonalTheme,
      // Accent: valori live raw (la provenance manuale la decide la lib con
      // la stessa `isManualAccent` del save — mai un hex auto congelato).
      accentColor,
      autoAccentColor,
      accentColorTop,
      // Logo testuale: text-as-logo è una sorgente logo persistita.
      logoText: ed.logoText,
      logoFont: ed.logoFont,
      // Base portrait corrente (crop 2:3): congela/azzera al save portrait.
      portraitBackdropPath: portraitBaseBackdropPath,
    },
    selectedMapping ?? null,
    isLandscapeTuning
      ? {
        gradientHeight: ed.landscape?.gradientHeight ?? ed.defaultGradientHeight,
        blurEnabled: ed.landscape?.blurEnabled ?? ed.defaultBlurEnabled,
        blurIntensity: ed.landscape?.blurIntensity ?? ed.defaultBlurIntensity,
        blurFade: ed.landscape?.blurFade ?? ed.defaultBlurFade ?? 70,
        blurDarkness: ed.landscape?.blurDarkness ?? ed.defaultBlurDarkness,
        tintStrength: ed.landscape?.tintStrength ?? ed.defaultTintStrength,
        topShade: ed.landscape?.topShade ?? ed.defaultTopShade,
        topShadeHeight: ed.landscape?.topShadeHeight ?? ed.defaultTopShadeHeight,
      }
      : {
        gradientHeight: ed.defaultGradientHeight, blurEnabled: ed.defaultBlurEnabled,
        blurIntensity: ed.defaultBlurIntensity, blurFade: ed.defaultBlurFade, blurDarkness: ed.defaultBlurDarkness,
        tintStrength: ed.defaultTintStrength, topShade: ed.defaultTopShade,
        topShadeHeight: ed.defaultTopShadeHeight,
      },
    ed.defaultPosterShape,
    mappingVisualDefaults,
  ), [ed.titleRatingsMax, previewPosterFilePath, ed.networkFrame, ed.qualityFrame, ed.separateFrame, ed.logoFrame, ed.rankFrame, ed.extraFrame, ed.genreFrame, previewCustomPosterUrl, selectedBackdropFilePath, selectedCustomBackdropUrl, selectedLogo?.file_path, selectedMapping, isLandscapeTuning, ed.posterShape, ed.logoDisabled, ed.landscapeBlur, ed.gradientHeight, ed.blurEnabled, ed.blurIntensity, ed.blurFade, ed.blurDarkness, ed.tintStrength, ed.topShade, ed.topShadeHeight, ed.logoScale, ed.logoOffsetX, ed.logoOffsetY, ed.topBadgeScale, ed.topBadgeOffsetX, ed.topBadgeOffsetY, ed.extraBadgeScale, ed.extraBadgeOffsetX, ed.extraBadgeOffsetY, ed.genreBadgeScale, ed.genreBadgeOffsetX, ed.genreBadgeOffsetY, ed.qualityBadgeScale, ed.qualityBadgeOffsetX, ed.qualityBadgeOffsetY, ed.separateBadgeScale, ed.separateBadgeOffsetX, ed.separateBadgeOffsetY, ed.badgeItemTransforms, ed.networkLogoScale, ed.networkLogoOffsetX, ed.networkLogoOffsetY, ed.backdropScale, ed.backdropOffsetX, ed.backdropOffsetY, ed.globalBadges, ed.rankingBadges, ed.badgeGenre, ed.badgeYear, ed.badgeRating, ed.badgeQuality, ed.customRatings, ed.separateRatings, ed.separateRatingsStyle, ed.posterLayout, ed.posterFreshScope, ed.posterLayoutOthers, ed.networkLogo, ed.ribbonEnabled, ed.networkLogoPosition, ed.networkLogoStyle, ed.logoAnchor, ed.qualityAnchor, ed.separateAnchor, ed.topBadgeAnchor, ed.extraBadgeAnchor, ed.bottomAnchor, ed.networkLogoFollowTitle, ed.qualityBadgeStyle, ed.qualityGroupLayout, ed.badgeStyle, ed.rankingBadgeStyle, ed.extraBadgeStyle, ed.badgeFont, ed.awardBadgeStyle, ed.customBadge, ed.ageBadge, ed.ageCountry, ed.ageBadgeStyle, ed.videoFormats, ed.ratingSources, ed.seasonalTheme, accentColor, autoAccentColor, accentColorTop, ed.logoText, ed.logoFont, portraitBaseBackdropPath, mappingVisualDefaults, ed.landscape, ed.defaultGradientHeight, ed.defaultBlurEnabled, ed.defaultBlurIntensity, ed.defaultBlurFade, ed.defaultBlurDarkness, ed.defaultTintStrength, ed.defaultTopShade, ed.defaultTopShadeHeight, ed.defaultPosterShape])
  const mappingDirty = mappingDirtyBase
  return { gradientDirty, artworkDirty, mappingDirty }
}
