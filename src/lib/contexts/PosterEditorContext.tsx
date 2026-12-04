"use client"

import { type LogoAnchor } from "@/lib/logo-layout"
import { type QualityAnchor, type SeparateAnchor, type BottomAnchor, type TopBadgeAnchor, type ExtraBadgeAnchor } from "@/lib/badge-anchor"
import { createContext, useContext, useState, useMemo, useCallback, useRef } from "react"
import type { TMDBImage, NetworkLogoPosition, PosterLayout, PosterFreshScope, PosterShape, ShapeDraft } from "@/lib/types"
import { useDefaults, useDefaultsSetter, type DefaultSyncStatus, type DefaultsState, type StagedSaveResult } from "@/lib/useDefaults"
import type { LandscapeServerDefaults } from "@/lib/server-defaults"
import { BADGE_FRAME_REGISTRY, defaultFrameKeyFor, type BadgeFrameFamily, type FrameLayout } from "@/lib/badge-frame"
import type { DateFormat } from "@/lib/release-badge"
import type { BadgeStyle, RankingBadgeStyle, ExtraBadgeStyle, ExtraBadgeFollowRank, QualityBadgeStyle, QualityGroupLayout, BadgeFont, SeparateRatingsStyle } from "@/lib/badge-styles"
import type { AgeBadgeStyle, AwardBadgeMode, SeparateBottomColor } from "@/lib/badge-styles"

import { DEFAULT_AGE_BADGE_STYLE, DEFAULT_AWARD_BADGE_MODE, getSeparateBadgeDefaultScale, isAgeBadgeStyle, isAwardBadgeMode } from "@/lib/badge-styles"
import { DEFAULT_AGE_COUNTRY, normalizeCertificationCountry } from "@/lib/certification"
import type { SashBucket } from "@/lib/badge-priority"
import { normalizeSeasonalThemeChoice, type SeasonalThemeChoice } from "@/lib/seasonal-theme"
import type { QualityMarkId } from "@/lib/quality-badge-pack"
import type { VisualPresetValues } from "@/lib/visual-presets"
import { independentLandscapeDefaults } from "@/lib/visual-presets"
import { materializeExtraTuning, clearedExtraForPresetApply } from "@/lib/extra-materialize"
import { projectPerTitleVisualPreset } from "@/lib/per-title-preset"
import { logoEffectiveAutoScale } from "@/lib/logo-selection"
import { canonicalizeBadgeItemTransforms, resolveShapeBadgeItemTransforms } from "@/lib/badge-item-transforms"
import { TEXT_LOGO_DEFAULT_FONT } from "@/lib/text-logo"
import { resolveNetworkEffectiveView } from "@/lib/network-follow"
import { cloneShapeDraft, type ShapeDraftShape } from "@/lib/shape-draft"
import type { ImageQuality } from "@/lib/image-quality"
import type { ActivePresetBaseline, ActivePresetMeta } from "@/lib/active-preset-baseline"

/**
 * PosterEditorCtx — possiede il proprio stato di editing (badge defaults,
 * posizionamento logo/backdrop, rotazione, esclusioni).
 * È il SINGLE SOURCE OF TRUTH per tutti i campi editor.
 *
 * I consumer che usano SOLO usePosterEditor() (es. BadgeControls, TransformControls)
 * NON ri-renderizzano quando cambia trending/search/navigation.
 */
/**
 * Profilo sfumatura/blur landscape (sezione Trasforma · Orizzontale).
 * Sottoinsieme dei campi di LandscapeSettings (sfumatura completa, non badge:
 * quelli restano flat + stash al cambio formato). Valori sempre concreti,
 * inizializzati all'apertura titolo.
 */
/**
 * Settings edit target: which canvas the Impostazioni controls and preview
 * act on. `thumbnail` is a preview-only THIRD target (episode thumbnail
 * compositor); it never changes the persisted delivery shape. Lives in the
 * editor context so the choice survives settings tab switches and panel
 * remounts, exactly like the portrait/landscape target always did.
 */
export type EditTargetShape = "portrait" | "landscape" | "thumbnail"

/** Thumbnail vote-badge style (mirrors the renderer `bstyle` contract). */
export type ThumbnailBadgeStyle = "pill" | "bordo" | "vetro" | "branded" | "naked" | "score" | "circle"

/** Thumbnail badge-stack corner anchor (renderer `anchor` contract). */
export type ThumbnailBadgeAnchor = "tl" | "tr" | "bl" | "br"

/** Thumbnail ★ vote source (mirrors the renderer `source` contract; default IMDb). */
export type ThumbnailVoteSource = "imdb" | "tmdb"

/** Filler banner layout (mirrors the renderer `fillStyle` contract; default corner). */
export type ThumbnailFillerStyle = "corner" | "strip" | "notch"

export interface LandscapeBlurState {
  gradientHeight: number
  blurEnabled: boolean
  blurIntensity: number
  blurFade: number
  blurDarkness: number
  tintStrength: number
  topShade: number
  /** Altezza ombra superiore (% canvas) del profilo landscape. */
  topShadeHeight: number
}

/** Default di formato per il profilo landscape (mirror server/stremio-poster-url: fade 70). */
export const LANDSCAPE_BLUR_DEFAULTS: LandscapeBlurState = {
  gradientHeight: 30,
  blurEnabled: true,
  blurIntensity: 20,
  blurFade: 70,
  blurDarkness: 30,
  tintStrength: 20,
  topShade: 50,
  topShadeHeight: 25,
}

export interface PosterEditorCtx {
  applyVisualPreset: (values: VisualPresetValues, target?: "portrait" | "landscape", meta?: ActivePresetMeta) => void
  /**
   * Persisted applied-preset reset references (one per shape), when the
   * settings session owns them. Absent outside the settings draft.
   */
  activePresetBaselines?: Partial<Record<"portrait" | "landscape", ActivePresetBaseline>>
  /**
   * Explicitly refresh the applied-preset reference after an approved preset
   * update. Never called by the global Save or by a plain apply.
   */
  refreshActivePresetBaseline?: (shape: "portrait" | "landscape", meta?: ActivePresetMeta) => void
  /**
   * Landscape profile reset: baseline-aware when an applied preset exists,
   * otherwise the documented clear-to-inherit contract.
   */
  resetLandscapeKeys?: (keys: readonly (keyof LandscapeServerDefaults)[]) => void
  /**
   * Applica uno snapshot visuale (built-in/salvato) al SOLO titolo corrente,
   * nel formato in editing: proiezione allowlisted via
   * `projectPerTitleVisualPreset` (mai `applyVisualPreset`, che scrive i
   * `default*` globali). Nessun cambio default, nessun autosave, artwork e
   * orientamento preservati. Gradiente del formato attivo incluso (flat in
   * portrait, profilo Orizzontale in landscape via `setLandscapeBlur`).
   * `logo` (il logo selezionato del titolo, task2 UI lo passa): serve a
   * risolvere la scala `null` del preset (documented auto-fit) via
   * `logoEffectiveAutoScale(logo, { posterLayout, posterFreshScope,
   * displayedRank: null })` (Fresh effettivo scope-all = 100, ranked + rank
   * ignoto = aspect conservativo riallineato dal rank-effect; Standard =
   * `logoDefaultScale(logo) ?? 75`); assente/senza dimensioni in Standard = 75. La
   * selezione artwork non cambia mai. Auto marca provenance (mai baked).
   */
  applyPerTitleVisualPreset: (values: VisualPresetValues, logo?: Pick<TMDBImage, "width" | "height"> | null) => void
  /**
   * Riporta TUTTI i visuali per-titolo ai default globali (stessi fallback
   * `mapping-assente ?? default*` dell'apertura titolo senza mapping), senza
   * toccare i default stessi. Usato dopo un salvataggio "solo copertina":
   * il mapping salvato congela solo cover + logo, quindi la preview (sempre
   * esplicita) deve mostrare i default per corrispondere al poster salvato.
   * Artwork (poster/backdrop/logo selezionati), logoDisabled, formato canvas,
   * rotazioni, esclusioni ed episodeGroupId restano intatti; `logo` (il logo
   * mantenuto) serve a risolvere la scala come `selectLogo` (default di
   * formato espliciti > auto EFFETTIVO `logoEffectiveAutoScale`
   * (Fresh scope-all = 100, ranked + rank ignoto = aspect, Standard = auto-fit
   * `logoDefaultScale(logo) ?? 75`), stessa catena del server per mapping senza
   * tuning; gli auto marcano provenance, mai baked). L'accent manuale si
   * azzera dal chiamante (stato context).
   */
  resetPerTitleVisuals: (logo?: Pick<TMDBImage, "width" | "height"> | null) => void
  // ---- Badges ----
  globalBadges: boolean
  setGlobalBadges: (v: boolean | ((prev: boolean) => boolean)) => void
  rankingBadges: boolean
  setRankingBadges: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Componenti del badge genere/rating (default tutti ON). */
  badgeGenre: boolean
  setBadgeGenre: (v: boolean | ((prev: boolean) => boolean)) => void
  badgeYear: boolean
  setBadgeYear: (v: boolean | ((prev: boolean) => boolean)) => void
  badgeGenreShort: boolean
  setBadgeGenreShort: (v: boolean | ((prev: boolean) => boolean)) => void
  badgeRating: boolean
  setBadgeRating: (v: boolean | ((prev: boolean) => boolean)) => void
  badgeQuality: boolean
  setBadgeQuality: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Badge età per-titolo del poster in editing (default OFF). */
  ageBadge: boolean
  setAgeBadge: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Paese della classificazione età per-titolo ("IT" = resa storica). */
  ageCountry: string
  setAgeCountry: (v: string | ((prev: string) => string)) => void
  /** Stile della pill età per-titolo ("standard" = resa storica). */
  ageBadgeStyle: AgeBadgeStyle
  setAgeBadgeStyle: (v: AgeBadgeStyle | ((prev: AgeBadgeStyle) => AgeBadgeStyle)) => void
  /** Modalità del top-badge premi per-titolo ("badge" = resa testuale storica). */
  awardBadgeStyle: AwardBadgeMode
  setAwardBadgeStyle: (v: AwardBadgeMode | ((prev: AwardBadgeMode) => AwardBadgeMode)) => void
  /** Riga rating custom provider (default ON quando il provider è configurato). */
  customRatings: boolean
  setCustomRatings: (v: boolean | ((prev: boolean) => boolean)) => void
  ratingSources: string[]
  setRatingSources: (v: string[] | ((prev: string[]) => string[])) => void
  /** Colonna rating separati a destra (sostituisce la media ★, default OFF). */
  separateRatings: boolean
  setSeparateRatings: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Layout dei rating separati del poster in editing ("column" = colonna storica). */
  separateRatingsStyle: SeparateRatingsStyle
  setSeparateRatingsStyle: (v: SeparateRatingsStyle | ((prev: SeparateRatingsStyle) => SeparateRatingsStyle)) => void
  /** Graphical poster layout del poster in editing ("standard" = resa storica). */
  posterLayout: PosterLayout
  setPosterLayout: (v: PosterLayout | ((prev: PosterLayout) => PosterLayout)) => void
  /** Fresh apply scope del poster in editing ("ranked" = default: solo con rank). */
  posterFreshScope: PosterFreshScope
  setPosterFreshScope: (v: PosterFreshScope | ((prev: PosterFreshScope) => PosterFreshScope)) => void
  /**
   * Cornice stagionale per-titolo in editing (flat unico, entrambe le
   * forme): null = Automatico (segue la lista di origine), "none" =
   * sopprime il tema ereditato, "halloween"/"christmas" = scelta esplicita
   * che segue il titolo. Nessun default globale, nessun profilo landscape.
   */
  seasonalTheme: SeasonalThemeChoice | null
  setSeasonalTheme: (v: SeasonalThemeChoice | null | ((prev: SeasonalThemeChoice | null) => SeasonalThemeChoice | null)) => void
  badgeStyle: BadgeStyle
  setBadgeStyle: (v: BadgeStyle | ((prev: BadgeStyle) => BadgeStyle)) => void
  rankingBadgeStyle: RankingBadgeStyle
  setRankingBadgeStyle: (v: RankingBadgeStyle | ((prev: RankingBadgeStyle) => RankingBadgeStyle)) => void
  /** Standalone extra-badge style in editing (null = legacy `rs` fallback; "follow-rank" = explicit own-rank). */
  extraBadgeStyle: ExtraBadgeStyle | ExtraBadgeFollowRank | null
  setExtraBadgeStyle: (v: ExtraBadgeStyle | ExtraBadgeFollowRank | null | ((prev: ExtraBadgeStyle | ExtraBadgeFollowRank | null) => ExtraBadgeStyle | ExtraBadgeFollowRank | null)) => void
  /** Font dei testi badge del poster in editing ("inter" = resa storica). */
  badgeFont: BadgeFont
  setBadgeFont: (v: BadgeFont | ((prev: BadgeFont) => BadgeFont)) => void
  /** Stile icone del badge qualità del poster in editing. */
  qualityBadgeStyle: QualityBadgeStyle
  setQualityBadgeStyle: (v: QualityBadgeStyle | ((prev: QualityBadgeStyle) => QualityBadgeStyle)) => void
  /** Layout del gruppo qualità del poster in editing ("stacked" = colonna storica). */
  qualityGroupLayout: QualityGroupLayout
  setQualityGroupLayout: (v: QualityGroupLayout | ((prev: QualityGroupLayout) => QualityGroupLayout)) => void
  /** Formati A/V del poster in editing. */
  videoFormats: QualityMarkId[] | null
  setVideoFormats: (v: QualityMarkId[] | null | ((prev: QualityMarkId[] | null) => QualityMarkId[] | null)) => void
  customBadge: string | null
  setCustomBadge: (v: string | null | ((prev: string | null) => string | null)) => void

  networkLogo: boolean
  setNetworkLogo: (v: boolean | ((prev: boolean) => boolean)) => void
  networkLogoPosition: NetworkLogoPosition
  logoAnchor: LogoAnchor
  qualityAnchor: QualityAnchor
  /** Cornice qualità permille (portrait): "x,y,w,h", "0" = none, null = eredita. */
  qualityFrame: string | null
  /** Cornice network permille (shape aperta): "x,y,w,h", "0" = none, null = eredita. */
  networkFrame: string | null
  /** Cornice rating separati permille (shape aperta, solo Standard). */
  separateFrame: string | null
  separateAnchor: SeparateAnchor
  topBadgeAnchor: TopBadgeAnchor
  extraBadgeAnchor: ExtraBadgeAnchor
  bottomAnchor: BottomAnchor
  setNetworkLogoPosition: (v: NetworkLogoPosition | ((prev: NetworkLogoPosition) => NetworkLogoPosition)) => void
  setLogoAnchor: (v: LogoAnchor | ((prev: LogoAnchor) => LogoAnchor)) => void
  setQualityAnchor: (v: QualityAnchor | ((prev: QualityAnchor) => QualityAnchor)) => void
  /** Bozza per-title di una famiglia cornice (chiave = BADGE_FRAME_REGISTRY[family].key). */
  setFrame: (family: BadgeFrameFamily, v: string | null) => void
  /** Cornice qualità globale (defaults surface); la bozza per-title resta `qualityFrame`. */
  defaultQualityFrame: string | null
  defaultNetworkFrame: string | null
  defaultSeparateFrame: string | null
  /** Cornici globali landscape (flat `default<Family>FrameLandscape`). */
  defaultNetworkFrameLandscape: string | null
  defaultQualityFrameLandscape: string | null
  defaultSeparateFrameLandscape: string | null
  /** Cornici globali per layout (Fresh/Card, portrait). */
  defaultNetworkFrameFresh: string | null
  defaultQualityFrameFresh: string | null
  defaultNetworkFrameCard: string | null
  defaultQualityFrameCard: string | null
  /** Default globale di una famiglia cornice (chiave = defaultKey). */
  /** Con `shape` = "landscape" scrive la chiave landscape (`defaultLandKey`): portrait e landscape non si toccano. */
  /** `layout` Fresh/Card scrive la chiave del layout (`default*FrameFresh`/`Card`). */
  setDefaultFrame: (family: BadgeFrameFamily, v: string | null, shape?: string | null, layout?: FrameLayout) => void
  setSeparateAnchor: (v: SeparateAnchor | ((prev: SeparateAnchor) => SeparateAnchor)) => void
  setTopBadgeAnchor: (v: TopBadgeAnchor | ((prev: TopBadgeAnchor) => TopBadgeAnchor)) => void
  setExtraBadgeAnchor: (v: ExtraBadgeAnchor | ((prev: ExtraBadgeAnchor) => ExtraBadgeAnchor)) => void
  setBottomAnchor: (v: BottomAnchor | ((prev: BottomAnchor) => BottomAnchor)) => void
  /** Il network segue il titolo nel poster in editing (false = posizione assoluta). */
  networkLogoFollowTitle: boolean
  setNetworkLogoFollowTitle: (v: boolean | ((prev: boolean) => boolean)) => void
  preRelease: boolean
  setPreRelease: (v: boolean | ((prev: boolean) => boolean)) => void
  ribbonSide: "left" | "right"
  setRibbonSide: (v: "left" | "right" | ((prev: "left" | "right") => "left" | "right")) => void
  /** Nastro stile Netflix all'angolo (false = badge classifica centrato). */
  ribbonEnabled: boolean
  setRibbonEnabled: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Allineamento blocco logo/metadati del poster in editing. */
  logoAlign: "left" | "center"
  setLogoAlign: (v: "left" | "center" | ((prev: "left" | "center") => "left" | "center")) => void
  /** Formato canvas del poster in editing (switch per-titolo in EditView). */
  posterShape: PosterShape
  setPosterShape: (v: PosterShape | ((prev: PosterShape) => PosterShape)) => void
  /**
   * Settings edit target (preview-only, never the delivery format):
   * Verticale / Orizzontale / Miniature. Default `portrait` preserves the
   * historical behavior.
   */
  editTargetShape: EditTargetShape
  setEditTargetShape: (v: EditTargetShape | ((prev: EditTargetShape) => EditTargetShape)) => void
  /**
   * Thumbnail vote-badge style (pill/bordo/vetro/branded/naked/score/circle). Persisted as a flat
   * space default (`thumbnailBadgeStyle`) so Stremio `/meta` matches the
   * settings preview; never a poster render param.
   */
  thumbnailBadgeStyle: ThumbnailBadgeStyle
  setThumbnailBadgeStyle: (v: ThumbnailBadgeStyle | ((prev: ThumbnailBadgeStyle) => ThumbnailBadgeStyle)) => void
  /** Corner anchor (default top-right) + manual px offsets from it (persisted). */
  thumbnailBadgeAnchor: ThumbnailBadgeAnchor
  setThumbnailBadgeAnchor: (v: ThumbnailBadgeAnchor | ((prev: ThumbnailBadgeAnchor) => ThumbnailBadgeAnchor)) => void
  thumbnailBadgeOffsetX: number
  setThumbnailBadgeOffsetX: (v: number | ((prev: number) => number)) => void
  thumbnailBadgeOffsetY: number
  setThumbnailBadgeOffsetY: (v: number | ((prev: number) => number)) => void
  /** Badge-stack scale percent (`bscale`, 10..200; default 100). */
  thumbnailBadgeScale: number
  setThumbnailBadgeScale: (v: number | ((prev: number) => number)) => void
  /** Thumbnail spoiler blur (default OFF; separate from poster blur, persisted). */
  thumbnailBlurEnabled: boolean
  setThumbnailBlurEnabled: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Thumbnail ★ vote source (default imdb, persisted). */
  thumbnailVoteSource: ThumbnailVoteSource
  setThumbnailVoteSource: (v: ThumbnailVoteSource | ((prev: ThumbnailVoteSource) => ThumbnailVoteSource)) => void
  episodeMetadataSource: "tmdb" | "tvdb"
  setEpisodeMetadataSource: (v: "tmdb" | "tvdb" | ((prev: "tmdb" | "tvdb") => "tmdb" | "tvdb")) => void
  region: string
  setRegion: (v: string | ((prev: string) => string)) => void

  // ---- Defaults ----
  defaultBadgeStyle: BadgeStyle
  setDefaultBadgeStyle: (v: BadgeStyle | ((prev: BadgeStyle) => BadgeStyle)) => void
  defaultRankingBadgeStyle: RankingBadgeStyle
  setDefaultRankingBadgeStyle: (v: RankingBadgeStyle | ((prev: RankingBadgeStyle) => RankingBadgeStyle)) => void
  /** Standalone extra-badge style default (null = legacy `rs` fallback; "follow-rank" = explicit own-rank). */
  defaultExtraBadgeStyle: ExtraBadgeStyle | ExtraBadgeFollowRank | null
  setDefaultExtraBadgeStyle: (v: ExtraBadgeStyle | ExtraBadgeFollowRank | null | ((prev: ExtraBadgeStyle | ExtraBadgeFollowRank | null) => ExtraBadgeStyle | ExtraBadgeFollowRank | null)) => void
  /** Font dei testi badge di default ("inter" = resa storica). */
  defaultBadgeFont: BadgeFont
  setDefaultBadgeFont: (v: BadgeFont | ((prev: BadgeFont) => BadgeFont)) => void

  /** Stile icone del badge qualità di default. */
  defaultQualityBadgeStyle: QualityBadgeStyle
  setDefaultQualityBadgeStyle: (v: QualityBadgeStyle | ((prev: QualityBadgeStyle) => QualityBadgeStyle)) => void
  /** Layout del gruppo qualità di default ("stacked" = colonna storica). */
  defaultQualityGroupLayout: QualityGroupLayout
  setDefaultQualityGroupLayout: (v: QualityGroupLayout | ((prev: QualityGroupLayout) => QualityGroupLayout)) => void
  /** Formati A/V di default. */
  defaultVideoFormats: QualityMarkId[]
  setDefaultVideoFormats: (v: QualityMarkId[] | ((prev: QualityMarkId[]) => QualityMarkId[])) => void
  defaultEpisodeMetadataSource: "tmdb" | "tvdb"
  setDefaultEpisodeMetadataSource: (v: "tmdb" | "tvdb" | ((prev: "tmdb" | "tvdb") => "tmdb" | "tvdb")) => void
  /** Episode thumbnails composed by /api/thumbnail in /meta (default OFF). */
  defaultEpisodeThumbnails: boolean
  setDefaultEpisodeThumbnails: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Miniature visual choices (flat, meta-only) — persisted `default*` truth. */
  defaultThumbnailBadgeStyle: ThumbnailBadgeStyle
  defaultThumbnailAnchor: ThumbnailBadgeAnchor
  defaultThumbnailOffsetX: number
  defaultThumbnailOffsetY: number
  /** Miniature badge-stack scale percent (`bscale`; default 100). */
  defaultThumbnailBadgeScale: number
  defaultThumbnailBlur: boolean
  defaultThumbnailVoteSource: ThumbnailVoteSource
  /** Miniature daily still rotation (`rotate`; default OFF). */
  defaultThumbnailRotation: boolean
  setDefaultThumbnailRotation: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Anime filler classification banner on episode thumbnails (`fill=`; default OFF). */
  defaultThumbnailFillerBadge: boolean
  setDefaultThumbnailFillerBadge: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Layout of the filler banner (`fillStyle`; default `corner`). */
  defaultThumbnailFillerStyle: ThumbnailFillerStyle
  setDefaultThumbnailFillerStyle: (v: ThumbnailFillerStyle | ((prev: ThumbnailFillerStyle) => ThumbnailFillerStyle)) => void
  defaultBlurEnabled: boolean
  setDefaultBlurEnabled: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultBlurIntensity: number
  setDefaultBlurIntensity: (v: number | ((prev: number) => number)) => void
  defaultTintStrength: number
  setDefaultTintStrength: (v: number | ((prev: number) => number)) => void
  defaultBlurFade: number
  setDefaultBlurFade: (v: number | ((prev: number) => number)) => void
  defaultBlurDarkness: number
  setDefaultBlurDarkness: (v: number | ((prev: number) => number)) => void
  defaultGradientHeight: number
  setDefaultGradientHeight: (v: number | ((prev: number) => number)) => void
  /** Scala % logo di default (null = auto-fit per aspect, storico). */
  defaultLogoScale: number | null
  setDefaultLogoScale: (v: number | null | ((prev: number | null) => number | null)) => void
  /** Offset px logo di default (null = 0). */
  defaultLogoOffsetX: number | null
  setDefaultLogoOffsetX: (v: number | null | ((prev: number | null) => number | null)) => void
  defaultLogoOffsetY: number | null
  setDefaultLogoOffsetY: (v: number | null | ((prev: number | null) => number | null)) => void
  defaultTopBadgeScale: number
  setDefaultTopBadgeScale: (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => void
  defaultTopBadgeOffsetX: number
  setDefaultTopBadgeOffsetX: (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => void
  defaultTopBadgeOffsetY: number
  setDefaultTopBadgeOffsetY: (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => void
  /** Tuning EXTRA superiore di default (null = fallback legacy classifica). */
  defaultExtraBadgeScale: number | null
  setDefaultExtraBadgeScale: (v: number | null | ((prev: number | null) => number | null)) => void
  defaultExtraBadgeOffsetX: number | null
  setDefaultExtraBadgeOffsetX: (v: number | null | ((prev: number | null) => number | null)) => void
  defaultExtraBadgeOffsetY: number | null
  setDefaultExtraBadgeOffsetY: (v: number | null | ((prev: number | null) => number | null)) => void
  defaultGenreBadgeScale: number
  setDefaultGenreBadgeScale: (v: number | ((prev: number) => number)) => void
  defaultQualityBadgeScale: number
  setDefaultQualityBadgeScale: (v: number | ((prev: number) => number)) => void
  /** Scala % rating separati di default (default unico 130). */
  defaultSeparateBadgeScale: number
  setDefaultSeparateBadgeScale: (v: number | ((prev: number) => number)) => void
  /** Offset px gruppo rating separati di default (default 0). */
  defaultSeparateBadgeOffsetX: number
  setDefaultSeparateBadgeOffsetX: (v: number | ((prev: number) => number)) => void
  /** Offset px gruppo rating separati di default (default 0). */
  defaultSeparateBadgeOffsetY: number
  setDefaultSeparateBadgeOffsetY: (v: number | ((prev: number) => number)) => void
  /**
   * Per-ITEM corrections of the badge groups (single rating pill / single
   * quality-AV mark) in canonical wire form. Null = automatic layout.
   */
  defaultBadgeItemTransforms: string | null
  setDefaultBadgeItemTransforms: (v: string | null | ((prev: string | null) => string | null)) => void
  defaultNetworkLogoScale: number
  setDefaultNetworkLogoScale: (v: number | ((prev: number) => number)) => void
  defaultNetworkLogoOffsetX: number
  setDefaultNetworkLogoOffsetX: (v: number | ((prev: number) => number)) => void
  defaultNetworkLogoOffsetY: number
  setDefaultNetworkLogoOffsetY: (v: number | ((prev: number) => number)) => void
  defaultGenreBadgeOffsetX: number
  setDefaultGenreBadgeOffsetX: (v: number | ((prev: number) => number)) => void
  defaultGenreBadgeOffsetY: number
  setDefaultGenreBadgeOffsetY: (v: number | ((prev: number) => number)) => void
  defaultQualityBadgeOffsetX: number
  setDefaultQualityBadgeOffsetX: (v: number | ((prev: number) => number)) => void
  defaultQualityBadgeOffsetY: number
  setDefaultQualityBadgeOffsetY: (v: number | ((prev: number) => number)) => void
  defaultGlobalBadges: boolean
  setDefaultGlobalBadges: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultRankingBadges: boolean
  setDefaultRankingBadges: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultBadgeGenre: boolean
  setDefaultBadgeGenre: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultBadgeYear: boolean
  setDefaultBadgeYear: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultBadgeGenreShort: boolean
  setDefaultBadgeGenreShort: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultBadgeRating: boolean
  setDefaultBadgeRating: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultBadgeQuality: boolean
  setDefaultBadgeQuality: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Badge età testuale di default (default OFF). */
  defaultAgeBadge: boolean
  setDefaultAgeBadge: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Paese classificazione età di default ("IT"). Globale, mai auto-cambiato. */
  defaultAgeCountry: string
  setDefaultAgeCountry: (v: string | ((prev: string) => string)) => void
  /** Stile pill età di default ("standard" = resa storica). Globale, mai auto-cambiato. */
  defaultAgeBadgeStyle: AgeBadgeStyle
  setDefaultAgeBadgeStyle: (v: AgeBadgeStyle | ((prev: AgeBadgeStyle) => AgeBadgeStyle)) => void
  /** Modalità del top-badge premi di default ("badge" = resa testuale storica). */
  defaultAwardBadgeStyle: AwardBadgeMode
  setDefaultAwardBadgeStyle: (v: AwardBadgeMode | ((prev: AwardBadgeMode) => AwardBadgeMode)) => void
  defaultCustomRatings: boolean
  setDefaultCustomRatings: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Endpoint provider custom rating (non-segreto; chiave solo env). */
  defaultCustomRatingEndpoint?: string
  setDefaultCustomRatingEndpoint: (v: string | undefined | ((prev: string | undefined) => string | undefined)) => void
  defaultCustomRatingApiKeyHeader?: string
  setDefaultCustomRatingApiKeyHeader: (v: string | undefined | ((prev: string | undefined) => string | undefined)) => void
  defaultRatingSources: string[]
  setDefaultRatingSources: (v: string[] | ((prev: string[]) => string[])) => void
  defaultSeparateRatings: boolean
  setDefaultSeparateRatings: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Layout dei rating separati di default ("column" = colonna destra storica). */
  defaultSeparateRatingsStyle: SeparateRatingsStyle
  setDefaultSeparateRatingsStyle: (v: SeparateRatingsStyle | ((prev: SeparateRatingsStyle) => SeparateRatingsStyle)) => void
  /** Graphical poster layout di default ("standard" = resa storica). */
  defaultPosterLayout: PosterLayout
  setDefaultPosterLayout: (v: PosterLayout | ((prev: PosterLayout) => PosterLayout)) => void
  /** Fresh apply scope di default ("ranked" = default: solo con rank; "all" = override esplicito). */
  defaultPosterFreshScope: PosterFreshScope
  setDefaultPosterFreshScope: (v: PosterFreshScope | ((prev: PosterFreshScope) => PosterFreshScope)) => void
  /** Bucket sash abilitati (ordine canonico; vuota = tutto spento). */
  defaultSashOrder: SashBucket[]
  setDefaultSashOrder: (v: SashBucket[] | ((prev: SashBucket[]) => SashBucket[])) => void
  /**
   * Tag badge automatici disabilitati space-wide (ID canonici, vedi
   * `content-tags.ts`). Condivisi tra forme: nessun profilo landscape,
   * nessun per-titolo, nessuna recipe preset. Assente/vuoto = storico.
   */
  defaultDisabledContentTags: string[]
  setDefaultDisabledContentTags: (v: string[] | ((prev: string[]) => string[])) => void
  /**
   * Mark network disabilitati space-wide (ID canonici, vedi
   * `network-keys.ts`). Stesso contratto dei tag sopra.
   */
  defaultDisabledNetworks: string[]
  setDefaultDisabledNetworks: (v: string[] | ((prev: string[]) => string[])) => void
  defaultWatchProviders: boolean
  setDefaultWatchProviders: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultWatchRegion: string | null
  setDefaultWatchRegion: (v: string | null) => void
  /** "Dove guardare" sui landscape (indipendente dal verticale) e max icone 1..6. */
  defaultWatchProvidersLandscape: boolean
  setDefaultWatchProvidersLandscape: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultWatchProvidersMax: number
  setDefaultWatchProvidersMax: (v: number) => void
  /** Icona tipo film/serie: verticale e landscape indipendenti (default OFF). */
  /** Freccia di movimento JW nel badge rank (`rt=1`), default OFF. */
  defaultRankTrend: boolean
  setDefaultRankTrend: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultRankTrendLandscape: boolean
  setDefaultRankTrendLandscape: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultTypeIcon: boolean
  setDefaultTypeIcon: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultTypeIconLandscape: boolean
  setDefaultTypeIconLandscape: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultAutoRotateClean: boolean
  setDefaultAutoRotateClean: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Default rotazione poster: include i poster della lingua corrente (false = Solo clean). */
  defaultRotationIncludeNonClean: boolean
  setDefaultRotationIncludeNonClean: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Default rotazione poster: include i poster nella lingua originale del titolo. */
  defaultRotationIncludeOriginal: boolean
  setDefaultRotationIncludeOriginal: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Disattiva i poster clean TMDB nella selezione automatica (default OFF). */
  defaultDisableCleanPosters: boolean
  setDefaultDisableCleanPosters: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Base portrait automatica da backdrop quando manca un clean (default ON, globale). */
  defaultPortraitBackdropFallback: boolean
  setDefaultPortraitBackdropFallback: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Wordmark automatico dal titolo quando manca un logo (default ON, globale). */
  defaultAutoWordmark: boolean
  setDefaultAutoWordmark: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Maiuscolo badge sotto (genere · voto · anno, nomi rating custom) (default OFF). */
  defaultUppercaseBottom: boolean
  setDefaultUppercaseBottom: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Maiuscolo badge sopra (extra, ranking/nastro, caption premi) (default OFF). */
  defaultUppercaseTop: boolean
  setDefaultUppercaseTop: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Colore forzato barra/pill rating separati (default auto, globale). */
  defaultSepColor: SeparateBottomColor
  setDefaultSepColor: (v: SeparateBottomColor) => void
  defaultAutoRotateBackdrop: boolean
  setDefaultAutoRotateBackdrop: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Best-fit automatico per formato (sdoppiato dal vecchio flag unico). */
  defaultPortraitFitEnabled: boolean
  setDefaultPortraitFitEnabled: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultLandscapeFitEnabled: boolean
  setDefaultLandscapeFitEnabled: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultNetworkLogo: boolean
  setDefaultNetworkLogo: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultNetworkLogoPosition: NetworkLogoPosition
  defaultLogoAnchor: LogoAnchor
  defaultQualityAnchor: QualityAnchor
  defaultSeparateAnchor: SeparateAnchor
  defaultTopBadgeAnchor: TopBadgeAnchor
  defaultExtraBadgeAnchor: ExtraBadgeAnchor
  defaultBottomAnchor: BottomAnchor
  setDefaultNetworkLogoPosition: (v: NetworkLogoPosition | ((prev: NetworkLogoPosition) => NetworkLogoPosition)) => void
  setDefaultLogoAnchor: (v: LogoAnchor | ((prev: LogoAnchor) => LogoAnchor)) => void
  setDefaultQualityAnchor: (v: QualityAnchor | ((prev: QualityAnchor) => QualityAnchor)) => void
  setDefaultSeparateAnchor: (v: SeparateAnchor | ((prev: SeparateAnchor) => SeparateAnchor)) => void
  setDefaultTopBadgeAnchor: (v: TopBadgeAnchor | ((prev: TopBadgeAnchor) => TopBadgeAnchor)) => void
  setDefaultExtraBadgeAnchor: (v: ExtraBadgeAnchor | ((prev: ExtraBadgeAnchor) => ExtraBadgeAnchor)) => void
  setDefaultBottomAnchor: (v: BottomAnchor | ((prev: BottomAnchor) => BottomAnchor)) => void
  /** Il network segue il titolo di default (true = layout storico). */
  defaultNetworkLogoFollowTitle: boolean
  setDefaultNetworkLogoFollowTitle: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultPreRelease: boolean
  setDefaultPreRelease: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultRibbonSide: "left" | "right"
  setDefaultRibbonSide: (v: "left" | "right" | ((prev: "left" | "right") => "left" | "right")) => void
  /** Nastro stile Netflix all'angolo di default (false = badge classifica centrato). */
  defaultRibbonEnabled: boolean
  setDefaultRibbonEnabled: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Allineamento di default (null = default di formato). */
  defaultLogoAlign: "left" | "center" | null
  setDefaultLogoAlign: (v: "left" | "center" | null | ((prev: "left" | "center" | null) => "left" | "center" | null)) => void
  /** Formato canvas di default (Impostazioni globali). */
  defaultPosterShape: PosterShape
  setDefaultPosterShape: (v: PosterShape | ((prev: PosterShape) => PosterShape)) => void
  /**
   * Profilo default landscape (Impostazioni · Orizzontale): chiavi assenti
   * seguono i flat (portrait). Patch parziale; reset = segui tutto.
   */
  landscape: LandscapeServerDefaults
  setLandscape: (patch: Partial<LandscapeServerDefaults>, opts?: { materialize?: boolean }) => void
  resetLandscape: () => void
  defaultRegion: string
  setDefaultRegion: (v: string | ((prev: string) => string)) => void
  /** Formato data badge "in uscita" (default `locale` = segue la lingua). */
  defaultDateFormat: DateFormat
  setDefaultDateFormat: (v: DateFormat | ((prev: DateFormat) => DateFormat)) => void
  /** Qualità immagini per forma (solo istanze private con l'opzione abilitata). */
  defaultImageQualityPortrait: ImageQuality
  setDefaultImageQualityPortrait: (v: ImageQuality) => void
  defaultImageQualityLandscape: ImageQuality
  setDefaultImageQualityLandscape: (v: ImageQuality) => void
  defaultImageQualityThumbnail: ImageQuality
  setDefaultImageQualityThumbnail: (v: ImageQuality) => void
  /** Portrait: genere/voto nello slot alto libero (default false). */
  defaultGenreTopWhenFree: boolean
  defaultBadgeOverflow: "move" | "hide"
  setDefaultGenreTopWhenFree: (v: boolean) => void
  setDefaultBadgeOverflow: (v: "move" | "hide") => void
  loadDefaultsToState: () => void
  /** Authoritative defaults sync state (local + server truth for the footer). */
  defaultSyncStatus: DefaultSyncStatus
  /** Immediate server retry of the current defaults payload (single PUT). */
  retryDefaultSync: () => Promise<boolean>
  /**
   * Authoritative explicit staged save (settings draft foundation): one PUT
   * of the exact staged default fields via the useDefaults sequence/status
   * machinery, no auto-effect duplicate. Failure leaves outer defaults and
   * durable storage unchanged.
   */
  saveStagedDefaults: (staged: DefaultsState) => Promise<StagedSaveResult>

  // ---- Blur ----
  blurEnabled: boolean
  setBlurEnabled: (v: boolean | ((prev: boolean) => boolean)) => void
  blurIntensity: number
  setBlurIntensity: (v: number | ((prev: number) => number)) => void
  /**
   * Sfumatura/blur del profilo landscape (sezione Trasforma · Orizzontale):
   * valori live indipendenti dai flat (profilo portrait). Inizializzati
   * all'apertura titolo da mapping.landscape > default di formato.
   */
  landscapeBlur: LandscapeBlurState
  setLandscapeBlur: (patch: Partial<LandscapeBlurState>) => void
  resetLandscapeBlur: (values: LandscapeBlurState) => void
  /** True se la sezione Orizzontale è stata toccata nella sessione (guida il save). */
  landscapeBlurDirty: boolean
  /** Intensità tinta di scena 0-100 (default 20). */
  tintStrength: number
  setTintStrength: (v: number | ((prev: number) => number)) => void
  /** Ombra lineare superiore 0-100 in editing (solo per-titolo, default 50). */
  topShade: number
  setTopShade: (v: number | ((prev: number) => number)) => void
  /**
   * Altezza ombra superiore 0-100 (% canvas) in editing (solo per-titolo,
   * default 25 = look storico). 0 = ombra disattivata.
   */
  topShadeHeight: number
  setTopShadeHeight: (v: number | ((prev: number) => number)) => void
  /** Ombra superiore di default 0-100 (Impostazioni globali, default 50). */
  defaultTopShade: number
  setDefaultTopShade: (v: number | ((prev: number) => number)) => void
  /** Altezza ombra superiore di default 0-100 (Impostazioni, default 25). */
  defaultTopShadeHeight: number
  setDefaultTopShadeHeight: (v: number | ((prev: number) => number)) => void
  blurFade: number
  setBlurFade: (v: number | ((prev: number) => number)) => void
  blurDarkness: number
  setBlurDarkness: (v: number | ((prev: number) => number)) => void

  // ---- Gradient ----
  gradientHeight: number
  setGradientHeight: (v: number | ((prev: number) => number)) => void

  // ---- Badge superiore (rank/extra in alto) ----
  topBadgeScale: number
  setTopBadgeScale: (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => void
  topBadgeOffsetX: number
  setTopBadgeOffsetX: (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => void
  topBadgeOffsetY: number
  setTopBadgeOffsetY: (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => void
  /** Tuning EXTRA superiore in editing (null = fallback legacy classifica). */
  extraBadgeScale: number | null
  setExtraBadgeScale: (v: number | null | ((prev: number | null) => number | null)) => void
  extraBadgeOffsetX: number | null
  setExtraBadgeOffsetX: (v: number | null | ((prev: number | null) => number | null)) => void
  extraBadgeOffsetY: number | null
  setExtraBadgeOffsetY: (v: number | null | ((prev: number | null) => number | null)) => void

  // ---- Badge genere/rating in basso ----
  genreBadgeScale: number
  setGenreBadgeScale: (v: number | ((prev: number) => number)) => void
  genreBadgeOffsetX: number
  setGenreBadgeOffsetX: (v: number | ((prev: number) => number)) => void
  genreBadgeOffsetY: number
  setGenreBadgeOffsetY: (v: number | ((prev: number) => number)) => void

  // ---- Badge qualità streaming ----
  qualityBadgeScale: number
  setQualityBadgeScale: (v: number | ((prev: number) => number)) => void
  qualityBadgeOffsetX: number
  setQualityBadgeOffsetX: (v: number | ((prev: number) => number)) => void
  qualityBadgeOffsetY: number
  setQualityBadgeOffsetY: (v: number | ((prev: number) => number)) => void

  // ---- Rating separati (scala relativa UI su raw 130; offset gruppo, default 0) ----
  separateBadgeScale: number
  setSeparateBadgeScale: (v: number | ((prev: number) => number)) => void
  separateBadgeOffsetX: number
  setSeparateBadgeOffsetX: (v: number | ((prev: number) => number)) => void
  separateBadgeOffsetY: number
  setSeparateBadgeOffsetY: (v: number | ((prev: number) => number)) => void
  /** Per-ITEM corrections of the badge groups (canonical wire form, null = auto). */
  badgeItemTransforms: string | null
  setBadgeItemTransforms: (v: string | null | ((prev: string | null) => string | null)) => void

  // ---- Logo network ----
  networkLogoScale: number
  setNetworkLogoScale: (v: number | ((prev: number) => number)) => void
  networkLogoOffsetX: number
  setNetworkLogoOffsetX: (v: number | ((prev: number) => number)) => void
  networkLogoOffsetY: number
  setNetworkLogoOffsetY: (v: number | ((prev: number) => number)) => void

  // ---- Logo ----
  logoScale: number
  setLogoScale: (v: number | ((prev: number) => number), opts?: { auto?: boolean }) => void
  /**
   * Provenance della scala titolo (correzione c1: esplicito vs automatico):
   * true = scelta utente/default esplicito (preview emette il valore, il save
   * lo congela, rank/scope/layout non lo toccano mai); false = auto (preview
   * emette il sentinel `scale=0` e il server risolve Fresh-100 vs aspect
   * Standard, il save scrive null, solo gli auto si ricalcolano al
   * rank-arrival/change, ranking on/off, scope ranked↔all e reset/switch).
   * Un 100 automatico non è mai un 100 esplicito: toggle/reset non lo
   * promuovono a Standard baked.
   */
  logoScaleExplicit: boolean
  logoOffsetX: number
  setLogoOffsetX: (v: number | ((prev: number) => number)) => void
  logoOffsetY: number
  setLogoOffsetY: (v: number | ((prev: number) => number)) => void
  logoDisabled: boolean
  setLogoDisabled: (v: boolean | ((prev: boolean) => boolean)) => void
  /**
   * Provenienza del logo selezionato: true = installato da un ramo automatico
   * (ingresso in Orizzontale, base clean, base portrait da backdrop), false =
   * scelta manuale o override salvato. Serve al cambio formato: tornando in
   * Verticale su una base con il titolo già cotto solo il logo automatico va
   * ritirato (doppio titolo), la scelta manuale resta sovrana. Quando il logo
   * viene ritirato resta true (nessun logo live ma provenienza auto): il
   * ritiro è solo di preview e il save conserva il `logoPath` salvato.
   */
  logoAutoSelected: boolean
  setLogoAutoSelected: (v: boolean) => void
  /**
   * Logo testuale (titoli senza logo TMDB): testo digitato dall'utente,
   * reso dal server con uno dei font del bundle (`logoFont`, enum badge).
   * Vince sul logo immagine selezionato (una sola sorgente logo) e si
   * azzera svuotando il campo; stringa vuota = nessun logo (comportamento
   * storico). Mai un font caricato: solo l'enum.
   */
  logoText: string
  setLogoText: (v: string | ((prev: string) => string)) => void
  logoFont: BadgeFont
  setLogoFont: (v: BadgeFont | ((prev: BadgeFont) => BadgeFont)) => void
  // ---- Backdrop ----
  backdrops: TMDBImage[]
  setBackdrops: (v: TMDBImage[] | ((prev: TMDBImage[]) => TMDBImage[])) => void
  selectedBackdrop: TMDBImage | null
  setSelectedBackdrop: (v: TMDBImage | null | ((prev: TMDBImage | null) => TMDBImage | null)) => void
  backdropScale: number
  setBackdropScale: (v: number | ((prev: number) => number)) => void
  backdropOffsetX: number
  setBackdropOffsetX: (v: number | ((prev: number) => number)) => void
  backdropOffsetY: number
  setBackdropOffsetY: (v: number | ((prev: number) => number)) => void

  // ---- Rotation / esclusioni ----
  rotationPosters: string[]
  setRotationPosters: (v: string[] | ((prev: string[]) => string[])) => void
  /**
   * Opt-in per-title del pool di rotazione portrait: true = clean + i poster
   * della lingua corrente, false (default) = Solo clean (comportamento
   * storico). È solo stato di editing: il save deriva la metadata persistita
   * dal pool effettivo (`rotationPosters`), quindi spegnerlo deve rimuovere i
   * path non-clean dal pool (mai resurrect).
   */
  rotationIncludeNonClean: boolean
  setRotationIncludeNonClean: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Checkbox "lingua originale": poster nella `original_language` del titolo nel pool. */
  rotationIncludeOriginal: boolean
  setRotationIncludeOriginal: (v: boolean | ((prev: boolean) => boolean)) => void
  autoRotateClean: boolean
  setAutoRotateClean: (v: boolean | ((prev: boolean) => boolean)) => void
  /**
   * Provenance of the per-title rotation flag: true = the user explicitly
   * overrode it (the save persists the boolean), false = the title inherits
   * the space default (the save omits the field, so the global toggle keeps
   * governing it — `null` on the wire).
   */
  autoRotateCleanExplicit: boolean
  /** Explicit per-poster ON/OFF: sets the effective value and marks it as an override. */
  setAutoRotateCleanOverride: (v: boolean) => void
  /** Back to inherit: effective value follows the space default, override cleared. */
  resetAutoRotateCleanOverride: () => void
  /**
   * Hydration/reset helper: sets effective value + provenance together.
   * Opening a saved title passes `explicit = mapping.autoRotateClean != null`;
   * a brand-new title passes `explicit = false` (inherit).
   */
  setAutoRotateCleanState: (value: boolean, explicit: boolean) => void
  excludedPosters: string[]
  setExcludedPosters: (v: string[] | ((prev: string[]) => string[])) => void
  /** Rotazione 24h sfondi landscape (mirror verticale, stato per-titolo). */
  rotationBackdrops: string[]
  setRotationBackdrops: (v: string[] | ((prev: string[]) => string[])) => void
  autoRotateBackdrop: boolean
  setAutoRotateBackdrop: (v: boolean | ((prev: boolean) => boolean)) => void
  excludedBackdrops: string[]
  setExcludedBackdrops: (v: string[] | ((prev: string[]) => string[])) => void

  // ---- Episode Group (TV Series parts/seasons order) ----
  episodeGroupId: string | null
  setEpisodeGroupId: (v: string | null | ((prev: string | null) => string | null)) => void
  /**
   * Per-episode still overrides (`S:E` → TMDB still path), persisted on the
   * title mapping. Only explicit user choices live here; absent = inherit the
   * episode's raw TMDB still. Sanitized at the write boundary (`/meta` and
   * the mapping schema validate the same rule).
   */
  episodeThumbnailStills: Record<string, string>
  setEpisodeThumbnailStills: (v: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>)) => void
  /**
   * Per-title daily still rotation (`rotate`) override: `true`/`false` are
   * explicit choices, `null` = inherit the space `defaultThumbnailRotation`.
   * Persisted on the title mapping (`thumbnailRotation`). `/meta` resolves
   * query > mapping > config token > defaults; thumbnails-only, flat (never a
   * poster render parameter).
   */
  thumbnailRotationOverride: boolean | null
  setThumbnailRotationOverride: (v: boolean | null | ((prev: boolean | null) => boolean | null)) => void
  /**
   * Shared per-title other-shape draft stash (see `src/lib/shape-draft.ts`):
   * single owner keyed by `perTitleDraftKey(userId, mediaType, id)`. EditView
   * mirrors its shape-switch stash here; normal Save passes its local stash
   * explicitly (wins) while exclusion autosaves resolve the shared draft via
   * `useSharedShapeStash` — same `otherShapeStash` save boundary. Per
   * provider instance (refs, never module-global): nothing leaks across
   * sessions. Key mismatch reads null; a new key claim drops the old entry,
   * so a new title identity never consumes the previous title's draft.
   */
  /** Mirror a staged other-shape draft (ownership moves to `titleKey`). */
  stashShapeDraft: (titleKey: string, shape: ShapeDraftShape, draft: ShapeDraft) => void
  /** Read a staged draft for exactly `titleKey` (null on key mismatch). */
  readShapeDraft: (titleKey: string, shape: ShapeDraftShape) => ShapeDraft | null
  /** Claim ownership for `titleKey` with empty drafts (title open). */
  resetShapeDraftsForTitle: (titleKey: string) => void
}

const Ctx = createContext<PosterEditorCtx | null>(null)

export function usePosterEditor() {
  const v = useContext(Ctx)
  if (!v) throw new Error("usePosterEditor must be inside PosterEditorProvider")
  return v
}

/** Come `usePosterEditor` ma senza provider: `null` fuori dall'editor (nessun throw). */
export function usePosterEditorOptional(): PosterEditorCtx | null {
  return useContext(Ctx)
}

/**
 * H3: narrow region-actions context. AppShell only needs to set the region
 * from the onboarding LangPicker — subscribing to the whole PosterEditorCtx
 * re-rendered the entire shell on EVERY editor field change (every slider
 * tick). This context carries a single stable callback, so the shell never
 * re-renders for editor ticks. Minimal safe step: the monolithic editor
 * context itself is untouched; a full selector/split of the editor store
 * remains follow-up work (documented in the task report).
 */
const EditorRegionActionsCtx = createContext<{ applyRegion: (regionCode: string) => void } | null>(null)

export function useEditorRegionActions() {
  const v = useContext(EditorRegionActionsCtx)
  if (!v) throw new Error("useEditorRegionActions must be inside PosterEditorProvider")
  return v
}

/**
 * PosterEditorProvider — ORA possiede il proprio stato.
 * Non dipende più da PictoriumCtx.
 * Crea useDefaults() internamente per badge/blur/gradient defaults persistenti,
 * e useState per logo/backdrop/rotazione/editing.
 */
export function PosterEditorProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const defaults = useDefaults()

  // ---- Logo state ----
  // logoScaleExplicit (correzione c1): false = auto (sentinel: preview
  // `scale=0`, save null, ricalcolato solo dagli auto-path), true = scelta
  // utente o default esplicito (congelato, mai toccato dal rank-effect).
  // Stato iniziale auto (75 = fallback aspect senza dimensioni, mai baked).
  // Scala e provenienza (explicit) si aggiornano sempre insieme: un solo stato.
  const [logoScaleState, setLogoScaleState] = useState({ scale: 75, explicit: false })
  const logoScale = logoScaleState.scale
  const logoScaleExplicit = logoScaleState.explicit
  const setLogoScale = useCallback(
    (v: number | ((prev: number) => number), opts?: { auto?: boolean }) => {
      const next = typeof v === "function" ? v(logoScale) : v
      setLogoScaleState({ scale: next, explicit: opts?.auto !== true })
    }, [logoScale])
  const [logoOffsetX, setLogoOffsetX] = useState(0)
  const [logoOffsetY, setLogoOffsetY] = useState(0)
  const [logoDisabled, setLogoDisabled] = useState(false)
  // Provenienza del logo (vedi `logoAutoSelected` nel contratto del context):
  // false di default = nessun logo installato da un ramo automatico.
  const [logoAutoSelected, setLogoAutoSelected] = useState(false)
  // Text-as-logo: testo digitato + font del bundle (enum badge). Vuoto =
  // nessun logo, cioè la resa storica dei titoli senza logo TMDB.
  const [logoText, setLogoText] = useState("")
  const [logoFont, setLogoFont] = useState<BadgeFont>(TEXT_LOGO_DEFAULT_FONT)

  // ---- Backdrop state ----
  const [backdrops, setBackdrops] = useState<TMDBImage[]>([])
  const [selectedBackdrop, setSelectedBackdrop] = useState<TMDBImage | null>(null)
  const [backdropScale, setBackdropScale] = useState(100)
  const [backdropOffsetX, setBackdropOffsetX] = useState(0)
  const [backdropOffsetY, setBackdropOffsetY] = useState(0)

  // ---- Rotation / esclusioni ----
  const [rotationPosters, setRotationPosters] = useState<string[]>([])
  // Opt-in rotazione portrait (Solo clean = false, default). Stato live
  // per-titolo: l'apertura lo riallinea al mapping salvato, il save deriva la
  // metadata dal pool effettivo (vedi usePosterSave).
  const [rotationIncludeNonClean, setRotationIncludeNonClean] = useState(false)
  const [rotationIncludeOriginal, setRotationIncludeOriginal] = useState(false)
  const [autoRotateClean, setAutoRotateClean] = useState(false)
  // Per-title override provenance: null/absent on the wire = inherit the
  // space default (`defaultAutoRotateClean`). Explicit ON/OFF is persisted by
  // the save; an untouched title keeps inheriting (no migration of saves).
  const [autoRotateCleanExplicit, setAutoRotateCleanExplicit] = useState(false)
  const [excludedPosters, setExcludedPosters] = useState<string[]>([])
  const [rotationBackdrops, setRotationBackdrops] = useState<string[]>([])
  const [autoRotateBackdrop, setAutoRotateBackdrop] = useState(false)
  const [excludedBackdrops, setExcludedBackdrops] = useState<string[]>([])

  // ---- Settings edit target (preview-only) ----
  // Not a persisted default and not a per-title mapping field: it only
  // selects what the settings preview/controls surface targets. The default
  // keeps the historical portrait behavior byte-identical.
  const [editTargetShape, setEditTargetShape] = useState<EditTargetShape>("portrait")

  // ---- Episode Group state ----
  const [episodeGroupId, setEpisodeGroupId] = useState<string | null>(null)
  const [episodeThumbnailStills, setEpisodeThumbnailStills] = useState<Record<string, string>>({})
  // Per-title thumbnail rotation override (null = inherit the space default).
  const [thumbnailRotationOverride, setThumbnailRotationOverrideState] = useState<boolean | null>(null)

  // Shared per-title other-shape draft stash (boundary documented in
  // `src/lib/shape-draft.ts`): single owner + per-shape staged drafts, refs
  // only (no re-render on stash — readers pull synchronously at save time).
  const shapeDraftOwnerRef = useRef<string | null>(null)
  const shapeDraftsRef = useRef(new Map<ShapeDraftShape, ShapeDraft>())
  const stashShapeDraft = useCallback(
    (titleKey: string, shape: ShapeDraftShape, draft: ShapeDraft) => {
      if (shapeDraftOwnerRef.current !== titleKey) {
        shapeDraftsRef.current.clear()
        shapeDraftOwnerRef.current = titleKey
      }
      shapeDraftsRef.current.set(shape, cloneShapeDraft(draft))
    }, [])
  const readShapeDraft = useCallback(
    (titleKey: string, shape: ShapeDraftShape): ShapeDraft | null => {
      if (shapeDraftOwnerRef.current !== titleKey) return null
      const found = shapeDraftsRef.current.get(shape)
      return found ? cloneShapeDraft(found) : null
    }, [])
  const resetShapeDraftsForTitle = useCallback((titleKey: string) => {
    if (shapeDraftOwnerRef.current !== titleKey) {
      shapeDraftsRef.current.clear()
      shapeDraftOwnerRef.current = titleKey
    }
  }, [])

  // ---- Custom badge ----
  const [customBadge, setCustomBadge] = useState<string | null>(null)

  // Badge età per-titolo (stesso pattern dei visuali un tempo condivisi
  // sopra: stato live per-titolo, mai nei default persistiti — i default
  // restano i `defaultAge*`, con legacy alias bare `ageBadge*` intatti).
  // Iniziali = resa storica (l'apertura titolo li riallinea sempre a
  // mapping-effettivo > default di forma, mai colori/valori stantii).
  const [ageBadge, setAgeBadgeState] = useState<boolean>(false)
  const [ageCountry, setAgeCountryState] = useState<string>(DEFAULT_AGE_COUNTRY)
  const [ageBadgeStyle, setAgeBadgeStyleState] = useState<AgeBadgeStyle>(DEFAULT_AGE_BADGE_STYLE)
  // Modalità premi per-titolo (default "badge" = resa storica): stato live
  // dedicato, riallineato all'apertura titolo come l'età sopra.
  const [awardBadgeStyle, setAwardBadgeStyleState] = useState<AwardBadgeMode>(DEFAULT_AWARD_BADGE_MODE)
  // Cornice stagionale per-titolo: stato live dedicato (come l'età sopra),
  // null = Automatico (segue la lista di origine). Iniziale = Automatico
  // (l'apertura titolo lo riallinea sempre al mapping salvato, mai valori
  // stantii del titolo precedente).
  const [seasonalTheme, setSeasonalThemeState] = useState<SeasonalThemeChoice | null>(null)

  const {
    globalBadges, rankingBadges, networkLogo, networkLogoPosition, networkLogoFollowTitle, preRelease, ribbonSide, ribbonEnabled, posterShape, logoAlign,
    logoAnchor,
    qualityAnchor,
    networkFrame,
    qualityFrame,
    separateFrame,
    defaultNetworkFrame,
    defaultQualityFrame,
    defaultSeparateFrame,
    defaultNetworkFrameLandscape,
    defaultQualityFrameLandscape,
    defaultSeparateFrameLandscape,
    defaultNetworkFrameFresh,
    defaultQualityFrameFresh,
    defaultNetworkFrameCard,
    defaultQualityFrameCard,
    separateAnchor,
    topBadgeAnchor,
    extraBadgeAnchor,
    bottomAnchor,
    badgeGenre, badgeYear, badgeGenreShort, badgeRating, badgeQuality, customRatings, ratingSources, separateRatings, separateRatingsStyle, posterLayout, posterFreshScope,
    gradientHeight, blurIntensity, blurFade, blurDarkness, blurEnabled, tintStrength, topShade, topShadeHeight,
    topBadgeScale, topBadgeOffsetX, topBadgeOffsetY,
    extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY,
    genreBadgeScale, qualityBadgeScale, networkLogoScale,
    separateBadgeScale,
    separateBadgeOffsetX, separateBadgeOffsetY,
    badgeItemTransforms,
    genreBadgeOffsetX, genreBadgeOffsetY, qualityBadgeOffsetX, qualityBadgeOffsetY,
    networkLogoOffsetX, networkLogoOffsetY,
    badgeStyle, rankingBadgeStyle, qualityBadgeStyle, qualityGroupLayout, videoFormats,
    extraBadgeStyle,
    badgeFont, defaultBadgeFont,
    defaultBadgeStyle, defaultRankingBadgeStyle, defaultQualityBadgeStyle, defaultQualityGroupLayout, defaultVideoFormats,
    defaultExtraBadgeStyle,
    defaultBlurEnabled, defaultBlurIntensity, defaultBlurFade, defaultBlurDarkness, defaultTintStrength, defaultTopShade, defaultTopShadeHeight,
    defaultGradientHeight, defaultGlobalBadges, defaultRankingBadges,
    defaultLogoScale, defaultLogoOffsetX, defaultLogoOffsetY,
    defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY,
    defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY,
    defaultGenreBadgeScale, defaultQualityBadgeScale, defaultNetworkLogoScale,
    defaultSeparateBadgeScale,
    defaultSeparateBadgeOffsetX, defaultSeparateBadgeOffsetY,
    defaultBadgeItemTransforms,
    defaultGenreBadgeOffsetX, defaultGenreBadgeOffsetY, defaultQualityBadgeOffsetX, defaultQualityBadgeOffsetY,
    defaultNetworkLogoOffsetX, defaultNetworkLogoOffsetY,
    defaultBadgeGenre, defaultBadgeYear, defaultBadgeGenreShort, defaultBadgeRating, defaultBadgeQuality, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultAwardBadgeStyle, defaultCustomRatings, defaultCustomRatingEndpoint, defaultCustomRatingApiKeyHeader, defaultRatingSources, defaultSeparateRatings, defaultSeparateRatingsStyle, defaultPosterLayout, defaultPosterFreshScope, defaultSashOrder, defaultDisabledContentTags, defaultDisabledNetworks, defaultWatchProviders, defaultWatchRegion, defaultWatchProvidersLandscape, defaultWatchProvidersMax, defaultRankTrend, defaultRankTrendLandscape, defaultTypeIcon, defaultTypeIconLandscape,
    defaultAutoRotateClean, defaultRotationIncludeNonClean, defaultRotationIncludeOriginal, defaultAutoRotateBackdrop, defaultPortraitFitEnabled, defaultLandscapeFitEnabled, defaultNetworkLogo, defaultNetworkLogoPosition, defaultNetworkLogoFollowTitle, defaultPreRelease, defaultRibbonSide, defaultRibbonEnabled, defaultPosterShape, defaultLogoAlign,
    defaultLogoAnchor,
    defaultQualityAnchor,
    defaultSeparateAnchor,
    defaultTopBadgeAnchor,
    defaultExtraBadgeAnchor,
    defaultBottomAnchor,
    defaultDisableCleanPosters,
    defaultPortraitBackdropFallback,
    defaultAutoWordmark,
    defaultUppercaseBottom,
    defaultUppercaseTop,
    defaultSepColor,
    landscape: landscapeDefaults,
    episodeMetadataSource, defaultEpisodeMetadataSource,
    defaultEpisodeThumbnails,
    defaultThumbnailBadgeStyle,
    defaultThumbnailAnchor,
    defaultThumbnailOffsetX,
    defaultThumbnailOffsetY,
    defaultThumbnailBadgeScale,
    defaultThumbnailBlur,
    defaultThumbnailVoteSource,
    defaultThumbnailRotation,
    defaultThumbnailFillerBadge,
    defaultThumbnailFillerStyle,
    region, defaultRegion, defaultDateFormat, defaultImageQualityPortrait, defaultImageQualityLandscape, defaultImageQualityThumbnail, defaultGenreTopWhenFree, defaultBadgeOverflow,
    loadDefaultsToState, update,
  } = defaults
  const { defaultSyncStatus, retryDefaultSync, saveStagedDefaults } = defaults

  // Miniature visual choices: persisted defaults (flat, meta-only). Consumers
  // keep the historical `thumbnail*` names (settings panel + drag adapter), so
  // nothing else changes; every write goes through the same defaults update
  // path, which is what makes the /meta compositor URL match the WYSIWYG
  // preview (acceptance: a saved choice reaches Stremio).
  const thumbnailBadgeStyle = defaultThumbnailBadgeStyle
  const thumbnailBadgeAnchor = defaultThumbnailAnchor
  const thumbnailBadgeOffsetX = defaultThumbnailOffsetX
  const thumbnailBadgeOffsetY = defaultThumbnailOffsetY
  const thumbnailBadgeScale = defaultThumbnailBadgeScale
  const thumbnailBlurEnabled = defaultThumbnailBlur
  const thumbnailVoteSource = defaultThumbnailVoteSource
  const setThumbnailBadgeStyle = useDefaultsSetter(update, "defaultThumbnailBadgeStyle")
  const setThumbnailBadgeAnchor = useDefaultsSetter(update, "defaultThumbnailAnchor")
  const setThumbnailBadgeOffsetX = useDefaultsSetter(update, "defaultThumbnailOffsetX")
  const setThumbnailBadgeOffsetY = useDefaultsSetter(update, "defaultThumbnailOffsetY")
  const setThumbnailBadgeScale = useCallback(
    (v: number | ((prev: number) => number)) => {
      const next = typeof v === "function" ? v(defaultThumbnailBadgeScale) : v
      // Same 10..200 contract as the renderer/query parser.
      update({ defaultThumbnailBadgeScale: Math.max(10, Math.min(200, Math.round(next))) })
    }, [defaultThumbnailBadgeScale, update])
  const setThumbnailBlurEnabled = useDefaultsSetter(update, "defaultThumbnailBlur")
  const setThumbnailVoteSource = useDefaultsSetter(update, "defaultThumbnailVoteSource")
  const setDefaultThumbnailRotation = useDefaultsSetter(update, "defaultThumbnailRotation")
  const setDefaultThumbnailFillerBadge = useDefaultsSetter(update, "defaultThumbnailFillerBadge")
  const setDefaultThumbnailFillerStyle = useDefaultsSetter(update, "defaultThumbnailFillerStyle")
  const setThumbnailRotationOverride = useCallback(
    (v: boolean | null | ((prev: boolean | null) => boolean | null)) => {
      setThumbnailRotationOverrideState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return typeof next === "boolean" ? next : null
      })
    }, [])

  // Per-title rotation override (see interface contract): explicit values are
  // saved, the reset returns to inherit so the space default keeps governing.
  const setAutoRotateCleanOverride = useCallback((v: boolean) => {
    setAutoRotateClean(v)
    setAutoRotateCleanExplicit(true)
  }, [])
  const resetAutoRotateCleanOverride = useCallback(() => {
    setAutoRotateClean(defaultAutoRotateClean)
    setAutoRotateCleanExplicit(false)
  }, [defaultAutoRotateClean])
  const setAutoRotateCleanState = useCallback((value: boolean, explicit: boolean) => {
    setAutoRotateClean(value)
    setAutoRotateCleanExplicit(explicit)
  }, [])

  const setGlobalBadges = useDefaultsSetter(update, "globalBadges")
  const setRankingBadges = useDefaultsSetter(update, "rankingBadges")
  const setBadgeGenre = useDefaultsSetter(update, "badgeGenre")
  const setBadgeYear = useDefaultsSetter(update, "badgeYear")
  const setBadgeGenreShort = useDefaultsSetter(update, "badgeGenreShort")
  const setBadgeRating = useDefaultsSetter(update, "badgeRating")
  const setBadgeQuality = useDefaultsSetter(update, "badgeQuality")
  // Badge età per-titolo: stato live dedicato (vedi sopra), mai `update()`
  // sui default. Paese/stile validati fail-closed come il server (mai
  // GLOBAL/spazzatura nel live — il render li normalizza comunque).
  const setAgeBadge = useCallback(
    (v: boolean | ((prev: boolean) => boolean)) => {
      setAgeBadgeState((prev) => (typeof v === "function" ? v(prev) : v))
    }, [])
  const setAgeCountry = useCallback(
    (v: string | ((prev: string) => string)) => {
      setAgeCountryState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return normalizeCertificationCountry(next) ?? DEFAULT_AGE_COUNTRY
      })
    }, [])
  const setAgeBadgeStyle = useCallback(
    (v: AgeBadgeStyle | ((prev: AgeBadgeStyle) => AgeBadgeStyle)) => {
      setAgeBadgeStyleState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return isAgeBadgeStyle(next) ? next : DEFAULT_AGE_BADGE_STYLE
      })
    }, [])
  const setAwardBadgeStyle = useCallback(
    (v: AwardBadgeMode | ((prev: AwardBadgeMode) => AwardBadgeMode)) => {
      setAwardBadgeStyleState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return isAwardBadgeMode(next) ? next : DEFAULT_AWARD_BADGE_MODE
      })
    }, [])
  const setCustomRatings = useDefaultsSetter(update, "customRatings")
  const setRatingSources = useDefaultsSetter(update, "ratingSources")
  const setSeparateRatings = useDefaultsSetter(update, "separateRatings")
  const setSeparateRatingsStyle = useCallback(
    (v: SeparateRatingsStyle | ((prev: SeparateRatingsStyle) => SeparateRatingsStyle)) => {
      const next = typeof v === "function" ? v(separateRatingsStyle) : v
      // Solo azione esplicita di cambio stile: se la scala è ancora al
      // default del vecchio stile segue il default del nuovo (bar → 130),
      // altrimenti il custom (es. 120) si preserva. Setter scala invariato.
      update(separateBadgeScale === getSeparateBadgeDefaultScale(separateRatingsStyle)
        ? { separateRatingsStyle: next, separateBadgeScale: getSeparateBadgeDefaultScale(next) }
        : { separateRatingsStyle: next })
    }, [separateRatingsStyle, separateBadgeScale, update])
  // Graphical poster layout in editing: scelta esplicita per formato, mai
  // migrazione degli altri visuali (tornando a standard badge/logo/transform
  // restano intatti — il layout non li tocca).
  const setPosterLayout = useDefaultsSetter(update, "posterLayout")
  // Fresh apply scope in editing: scelta esplicita indipendente dal layout —
  // selezionare Standard conserva la preferenza (tornando a Fresh si ritrova).
  const setPosterFreshScope = useDefaultsSetter(update, "posterFreshScope")
  // Cornice stagionale per-titolo: stato live dedicato (mai `update()` sui
  // default — non esiste un default globale). Null = Automatico (segue la
  // lista); valori non validi normalizzati ad Automatico (fail-closed come
  // il server, mai spazzatura nel live).
  const setSeasonalTheme = useCallback(
    (v: SeasonalThemeChoice | null | ((prev: SeasonalThemeChoice | null) => SeasonalThemeChoice | null)) => {
      setSeasonalThemeState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return normalizeSeasonalThemeChoice(next)
      })
    }, [])
  const setNetworkLogo = useDefaultsSetter(update, "networkLogo")
  const setNetworkLogoPosition = useDefaultsSetter(update, "networkLogoPosition")
  const setLogoAnchor = useDefaultsSetter(update, "logoAnchor")
  const setQualityAnchor = useDefaultsSetter(update, "qualityAnchor")
  const setFrame = useCallback(
    (family: BadgeFrameFamily, v: string | null) => update({ [BADGE_FRAME_REGISTRY[family].key]: v } as Partial<DefaultsState>),
    [update])
  const setDefaultFrame = useCallback(
    (family: BadgeFrameFamily, v: string | null, shape?: string | null, layout: FrameLayout = "standard") => {
      update({ [defaultFrameKeyFor(family, shape, layout)]: v } as Partial<DefaultsState>)
    },
    [update])
  const setSeparateAnchor = useDefaultsSetter(update, "separateAnchor")
  const setTopBadgeAnchor = useDefaultsSetter(update, "topBadgeAnchor")
  const setExtraBadgeAnchor = useDefaultsSetter(update, "extraBadgeAnchor")
  const setBottomAnchor = useDefaultsSetter(update, "bottomAnchor")
  const setNetworkLogoFollowTitle = useDefaultsSetter(update, "networkLogoFollowTitle")
  const setPreRelease = useDefaultsSetter(update, "preRelease")
  const setRibbonSide = useDefaultsSetter(update, "ribbonSide")
  const setRibbonEnabled = useDefaultsSetter(update, "ribbonEnabled")
  const setPosterShape = useCallback(
    (v: PosterShape | ((prev: PosterShape) => PosterShape)) => {
      const next = typeof v === "function" ? v(posterShape) : v
      // Solo allineamento: i valori sfumatura sono profili dedicati per
      // formato (flat = portrait, landscapeBlur = landscape) e non si
      // toccano al cambio formato. Task 3B2: in landscape vince l'override
      // del profilo Orizzontale (`land ?? flat`, flat null = sinistra auto);
      // i portrait restano sempre centrati per contratto.
      update({
        posterShape: next,
        logoAlign: next === "landscape" ? (landscapeDefaults?.logoAlign ?? defaultLogoAlign ?? "left") : "center",
      })
    }, [posterShape, update, defaultLogoAlign, landscapeDefaults])
  // Regola di split corrente/default (vale per TUTTI i setter di questo file):
  // i setter dell'editor (setX) scrivono solo il valore corrente del poster
  // aperto, i setter delle Impostazioni (setDefaultX) solo il default globale.
  // I flussi automatici (apertura/selezione poster, slider del poster corrente)
  // non devono riscrivere il default salvato, altrimenti al rientro il default
  // risulta "cambiato da solo"; e cambiare un default non deve riscrivere il
  // poster aperto, altrimenti il salvataggio per-titolo non congela nulla.
  const setGradientHeight = useDefaultsSetter(update, "gradientHeight")
  // Editing CLASSIFICA first materializes the previous independent EXTRA
  // (all still-following axes) BEFORE the rank change, so the extra badge
  // keeps its pixels. Sync paths (shape switch, mapping load, defaults
  // propagation) pass { materialize: false }: they restore/move values,
  // never edit them. Editing EXTRA never touches the classifica.
  const setTopBadgeScale = useCallback(
    (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => {
      const next = typeof v === "function" ? v(topBadgeScale) : v
      const mat = opts?.materialize === false ? null : materializeExtraTuning({
        rank: { scale: topBadgeScale, offsetX: topBadgeOffsetX, offsetY: topBadgeOffsetY },
        nextRank: { scale: next },
        extra: { scale: extraBadgeScale, offsetX: extraBadgeOffsetX, offsetY: extraBadgeOffsetY },
        fallbackExtra: { scale: defaultExtraBadgeScale, offsetX: defaultExtraBadgeOffsetX, offsetY: defaultExtraBadgeOffsetY },
      })
      update(mat
        ? { topBadgeScale: next, extraBadgeScale: mat.scale, extraBadgeOffsetX: mat.offsetX, extraBadgeOffsetY: mat.offsetY }
        : { topBadgeScale: next })
    }, [topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, update])
  const setTopBadgeOffsetX = useCallback(
    (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => {
      const next = typeof v === "function" ? v(topBadgeOffsetX) : v
      const mat = opts?.materialize === false ? null : materializeExtraTuning({
        rank: { scale: topBadgeScale, offsetX: topBadgeOffsetX, offsetY: topBadgeOffsetY },
        nextRank: { offsetX: next },
        extra: { scale: extraBadgeScale, offsetX: extraBadgeOffsetX, offsetY: extraBadgeOffsetY },
        fallbackExtra: { scale: defaultExtraBadgeScale, offsetX: defaultExtraBadgeOffsetX, offsetY: defaultExtraBadgeOffsetY },
      })
      update(mat
        ? { topBadgeOffsetX: next, extraBadgeScale: mat.scale, extraBadgeOffsetX: mat.offsetX, extraBadgeOffsetY: mat.offsetY }
        : { topBadgeOffsetX: next })
    }, [topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, update])
  const setTopBadgeOffsetY = useCallback(
    (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => {
      const next = typeof v === "function" ? v(topBadgeOffsetY) : v
      const mat = opts?.materialize === false ? null : materializeExtraTuning({
        rank: { scale: topBadgeScale, offsetX: topBadgeOffsetX, offsetY: topBadgeOffsetY },
        nextRank: { offsetY: next },
        extra: { scale: extraBadgeScale, offsetX: extraBadgeOffsetX, offsetY: extraBadgeOffsetY },
        fallbackExtra: { scale: defaultExtraBadgeScale, offsetX: defaultExtraBadgeOffsetX, offsetY: defaultExtraBadgeOffsetY },
      })
      update(mat
        ? { topBadgeOffsetY: next, extraBadgeScale: mat.scale, extraBadgeOffsetX: mat.offsetX, extraBadgeOffsetY: mat.offsetY }
        : { topBadgeOffsetY: next })
    }, [topBadgeScale, topBadgeOffsetX, topBadgeOffsetY, extraBadgeScale, extraBadgeOffsetX, extraBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, update])
  const setExtraBadgeScale = useDefaultsSetter(update, "extraBadgeScale")
  const setExtraBadgeOffsetX = useDefaultsSetter(update, "extraBadgeOffsetX")
  const setExtraBadgeOffsetY = useDefaultsSetter(update, "extraBadgeOffsetY")
  const setGenreBadgeScale = useDefaultsSetter(update, "genreBadgeScale")
  const setGenreBadgeOffsetX = useDefaultsSetter(update, "genreBadgeOffsetX")
  const setGenreBadgeOffsetY = useDefaultsSetter(update, "genreBadgeOffsetY")
  const setQualityBadgeScale = useDefaultsSetter(update, "qualityBadgeScale")
  const setQualityBadgeOffsetX = useDefaultsSetter(update, "qualityBadgeOffsetX")
  const setQualityBadgeOffsetY = useDefaultsSetter(update, "qualityBadgeOffsetY")
  const setSeparateBadgeScale = useDefaultsSetter(update, "separateBadgeScale")
  const setSeparateBadgeOffsetX = useDefaultsSetter(update, "separateBadgeOffsetX")
  const setSeparateBadgeOffsetY = useDefaultsSetter(update, "separateBadgeOffsetY")
  const setBadgeItemTransforms = useCallback(
    (v: string | null | ((prev: string | null) => string | null)) => {
      const next = typeof v === "function" ? v(badgeItemTransforms) : v
      // Canonical at the write boundary: one stored form per configuration.
      update({ badgeItemTransforms: canonicalizeBadgeItemTransforms(next) })
    }, [badgeItemTransforms, update])
  const setNetworkLogoScale = useDefaultsSetter(update, "networkLogoScale")
  const setNetworkLogoOffsetX = useDefaultsSetter(update, "networkLogoOffsetX")
  const setNetworkLogoOffsetY = useDefaultsSetter(update, "networkLogoOffsetY")
  const setBlurIntensity = useDefaultsSetter(update, "blurIntensity")
  const setTintStrength = useDefaultsSetter(update, "tintStrength")
  const setTopShade = useDefaultsSetter(update, "topShade")
  const setDefaultTopShade = useDefaultsSetter(update, "defaultTopShade")
  const setTopShadeHeight = useDefaultsSetter(update, "topShadeHeight")
  const setDefaultTopShadeHeight = useDefaultsSetter(update, "defaultTopShadeHeight")
  const setBlurFade = useDefaultsSetter(update, "blurFade")
  const setBlurDarkness = useDefaultsSetter(update, "blurDarkness")
  const setBlurEnabled = useDefaultsSetter(update, "blurEnabled")
  // Profilo sfumatura landscape (Trasforma · Orizzontale): stato per-titolo
  // indipendente dai flat (profilo portrait). Ogni patch utente alza il flag
  // dirty (guida il save); resetLandscapeBlur lo reinizializza (apertura titolo).
  // Valori e flag dirty si aggiornano sempre insieme: un solo stato.
  const [landscapeBlurState, setLandscapeBlurState] = useState<{ values: LandscapeBlurState; dirty: boolean }>(
    { values: LANDSCAPE_BLUR_DEFAULTS, dirty: false })
  const landscapeBlur = landscapeBlurState.values
  const landscapeBlurDirty = landscapeBlurState.dirty
  const setLandscapeBlur = useCallback(
    (patch: Partial<LandscapeBlurState>) => {
      setLandscapeBlurState((prev) => ({ values: { ...prev.values, ...patch }, dirty: true }))
    }, [])
  const resetLandscapeBlur = useCallback(
    (values: LandscapeBlurState) => {
      setLandscapeBlurState({ values, dirty: false })
    }, [])
  const setBadgeStyle = useDefaultsSetter(update, "badgeStyle")
  const setRankingBadgeStyle = useDefaultsSetter(update, "rankingBadgeStyle")
  const setExtraBadgeStyle = useDefaultsSetter(update, "extraBadgeStyle")
  const setBadgeFont = useDefaultsSetter(update, "badgeFont")
  const setQualityBadgeStyle = useDefaultsSetter(update, "qualityBadgeStyle")
  const setQualityGroupLayout = useDefaultsSetter(update, "qualityGroupLayout")
  const setVideoFormats = useDefaultsSetter(update, "videoFormats")
  const setDefaultBadgeStyle = useDefaultsSetter(update, "defaultBadgeStyle")
  const setDefaultRankingBadgeStyle = useDefaultsSetter(update, "defaultRankingBadgeStyle")
  const setDefaultExtraBadgeStyle = useDefaultsSetter(update, "defaultExtraBadgeStyle")
  const setDefaultBadgeFont = useDefaultsSetter(update, "defaultBadgeFont")
  const setDefaultQualityBadgeStyle = useDefaultsSetter(update, "defaultQualityBadgeStyle")
  const setDefaultQualityGroupLayout = useDefaultsSetter(update, "defaultQualityGroupLayout")
  const setDefaultVideoFormats = useDefaultsSetter(update, "defaultVideoFormats")
  const setDefaultBlurEnabled = useDefaultsSetter(update, "defaultBlurEnabled")
  const setDefaultBlurIntensity = useDefaultsSetter(update, "defaultBlurIntensity")
  const setDefaultTintStrength = useDefaultsSetter(update, "defaultTintStrength")
  const setDefaultBlurFade = useDefaultsSetter(update, "defaultBlurFade")
  const setDefaultBlurDarkness = useDefaultsSetter(update, "defaultBlurDarkness")
  const setDefaultGradientHeight = useDefaultsSetter(update, "defaultGradientHeight")
  const setDefaultTopBadgeScale = useCallback(
    (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => {
      const next = typeof v === "function" ? v(defaultTopBadgeScale) : v
      const mat = opts?.materialize === false ? null : materializeExtraTuning({
        rank: { scale: defaultTopBadgeScale, offsetX: defaultTopBadgeOffsetX, offsetY: defaultTopBadgeOffsetY },
        nextRank: { scale: next },
        extra: { scale: defaultExtraBadgeScale, offsetX: defaultExtraBadgeOffsetX, offsetY: defaultExtraBadgeOffsetY },
      })
      update(mat
        ? { defaultTopBadgeScale: next, defaultExtraBadgeScale: mat.scale, defaultExtraBadgeOffsetX: mat.offsetX, defaultExtraBadgeOffsetY: mat.offsetY }
        : { defaultTopBadgeScale: next })
    }, [defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, update])
  const setDefaultExtraBadgeScale = useDefaultsSetter(update, "defaultExtraBadgeScale")
  const setDefaultExtraBadgeOffsetX = useDefaultsSetter(update, "defaultExtraBadgeOffsetX")
  const setDefaultExtraBadgeOffsetY = useDefaultsSetter(update, "defaultExtraBadgeOffsetY")
  const setDefaultLogoScale = useDefaultsSetter(update, "defaultLogoScale")
  const setDefaultLogoOffsetX = useDefaultsSetter(update, "defaultLogoOffsetX")
  const setDefaultLogoOffsetY = useDefaultsSetter(update, "defaultLogoOffsetY")
  const setDefaultTopBadgeOffsetX = useCallback(
    (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => {
      const next = typeof v === "function" ? v(defaultTopBadgeOffsetX) : v
      const mat = opts?.materialize === false ? null : materializeExtraTuning({
        rank: { scale: defaultTopBadgeScale, offsetX: defaultTopBadgeOffsetX, offsetY: defaultTopBadgeOffsetY },
        nextRank: { offsetX: next },
        extra: { scale: defaultExtraBadgeScale, offsetX: defaultExtraBadgeOffsetX, offsetY: defaultExtraBadgeOffsetY },
      })
      update(mat
        ? { defaultTopBadgeOffsetX: next, defaultExtraBadgeScale: mat.scale, defaultExtraBadgeOffsetX: mat.offsetX, defaultExtraBadgeOffsetY: mat.offsetY }
        : { defaultTopBadgeOffsetX: next })
    }, [defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, update])
  const setDefaultTopBadgeOffsetY = useCallback(
    (v: number | ((prev: number) => number), opts?: { materialize?: boolean }) => {
      const next = typeof v === "function" ? v(defaultTopBadgeOffsetY) : v
      const mat = opts?.materialize === false ? null : materializeExtraTuning({
        rank: { scale: defaultTopBadgeScale, offsetX: defaultTopBadgeOffsetX, offsetY: defaultTopBadgeOffsetY },
        nextRank: { offsetY: next },
        extra: { scale: defaultExtraBadgeScale, offsetX: defaultExtraBadgeOffsetX, offsetY: defaultExtraBadgeOffsetY },
      })
      update(mat
        ? { defaultTopBadgeOffsetY: next, defaultExtraBadgeScale: mat.scale, defaultExtraBadgeOffsetX: mat.offsetX, defaultExtraBadgeOffsetY: mat.offsetY }
        : { defaultTopBadgeOffsetY: next })
    }, [defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, update])
  const setDefaultGenreBadgeScale = useDefaultsSetter(update, "defaultGenreBadgeScale")
  const setDefaultGenreBadgeOffsetX = useDefaultsSetter(update, "defaultGenreBadgeOffsetX")
  const setDefaultGenreBadgeOffsetY = useDefaultsSetter(update, "defaultGenreBadgeOffsetY")
  const setDefaultQualityBadgeScale = useDefaultsSetter(update, "defaultQualityBadgeScale")
  const setDefaultQualityBadgeOffsetX = useDefaultsSetter(update, "defaultQualityBadgeOffsetX")
  const setDefaultQualityBadgeOffsetY = useDefaultsSetter(update, "defaultQualityBadgeOffsetY")
  const setDefaultSeparateBadgeScale = useDefaultsSetter(update, "defaultSeparateBadgeScale")
  const setDefaultSeparateBadgeOffsetX = useDefaultsSetter(update, "defaultSeparateBadgeOffsetX")
  const setDefaultSeparateBadgeOffsetY = useDefaultsSetter(update, "defaultSeparateBadgeOffsetY")
  const setDefaultBadgeItemTransforms = useCallback(
    (v: string | null | ((prev: string | null) => string | null)) => {
      const next = typeof v === "function" ? v(defaultBadgeItemTransforms) : v
      // Canonical at the write boundary: one stored form per configuration.
      update({ defaultBadgeItemTransforms: canonicalizeBadgeItemTransforms(next) })
    }, [defaultBadgeItemTransforms, update])
  const setDefaultNetworkLogoScale = useDefaultsSetter(update, "defaultNetworkLogoScale")
  const setDefaultNetworkLogoOffsetX = useDefaultsSetter(update, "defaultNetworkLogoOffsetX")
  const setDefaultNetworkLogoOffsetY = useDefaultsSetter(update, "defaultNetworkLogoOffsetY")
  const setDefaultGlobalBadges = useDefaultsSetter(update, "defaultGlobalBadges")
  const setDefaultRankingBadges = useDefaultsSetter(update, "defaultRankingBadges")
  const setDefaultBadgeGenre = useDefaultsSetter(update, "defaultBadgeGenre")
  const setDefaultBadgeYear = useDefaultsSetter(update, "defaultBadgeYear")
  const setDefaultBadgeGenreShort = useDefaultsSetter(update, "defaultBadgeGenreShort")
  const setDefaultBadgeRating = useDefaultsSetter(update, "defaultBadgeRating")
  const setDefaultBadgeQuality = useDefaultsSetter(update, "defaultBadgeQuality")
  // Setter età portrait: prima della PRIMA modifica congelano nel profilo
  // landscape il valore flat corrente (snapshot esplicito, mai reseed dopo
  // l'update) così un portrait ON non attiva un landscape mai configurato. Il
  // profilo già esplicito (incluso `false`) non si tocca mai.
  const setDefaultAgeBadge = useCallback(
    (v: boolean | ((prev: boolean) => boolean)) => {
      const next = typeof v === "function" ? v(defaultAgeBadge) : v
      update((prev) => prev.landscape.ageBadge === undefined
        ? { defaultAgeBadge: next, landscape: { ...prev.landscape, ageBadge: prev.defaultAgeBadge } }
        : { defaultAgeBadge: next })
    }, [defaultAgeBadge, update])
  const setDefaultAgeCountry = useCallback(
    (v: string | ((prev: string) => string)) => {
      const next = typeof v === "function" ? v(defaultAgeCountry) : v
      update((prev) => prev.landscape.ageCountry === undefined
        ? { defaultAgeCountry: next, landscape: { ...prev.landscape, ageCountry: prev.defaultAgeCountry } }
        : { defaultAgeCountry: next })
    }, [defaultAgeCountry, update])
  const setDefaultAgeBadgeStyle = useCallback(
    (v: AgeBadgeStyle | ((prev: AgeBadgeStyle) => AgeBadgeStyle)) => {
      const next = typeof v === "function" ? v(defaultAgeBadgeStyle) : v
      update((prev) => prev.landscape.ageBadgeStyle === undefined
        ? { defaultAgeBadgeStyle: next, landscape: { ...prev.landscape, ageBadgeStyle: prev.defaultAgeBadgeStyle } }
        : { defaultAgeBadgeStyle: next })
    }, [defaultAgeBadgeStyle, update])
  const setDefaultAwardBadgeStyle = useCallback(
    (v: AwardBadgeMode | ((prev: AwardBadgeMode) => AwardBadgeMode)) => {
      const next = typeof v === "function" ? v(defaultAwardBadgeStyle) : v
      // Portrait edit snapshots the pre-edit value into a still-inheriting
      // landscape profile (same boundary as the age style): pixels unchanged,
      // later portrait edits can never leak across shapes.
      update((prev) => prev.landscape.awardBadgeStyle === undefined
        ? { defaultAwardBadgeStyle: next, landscape: { ...prev.landscape, awardBadgeStyle: prev.defaultAwardBadgeStyle } }
        : { defaultAwardBadgeStyle: next })
    }, [defaultAwardBadgeStyle, update])
  const setDefaultCustomRatings = useDefaultsSetter(update, "defaultCustomRatings")
  const setDefaultCustomRatingEndpoint = useDefaultsSetter(update, "defaultCustomRatingEndpoint")
  const setDefaultCustomRatingApiKeyHeader = useDefaultsSetter(update, "defaultCustomRatingApiKeyHeader")
  const setDefaultRatingSources = useDefaultsSetter(update, "defaultRatingSources")
  const setDefaultSeparateRatings = useDefaultsSetter(update, "defaultSeparateRatings")
  const setDefaultSeparateRatingsStyle = useCallback(
    (v: SeparateRatingsStyle | ((prev: SeparateRatingsStyle) => SeparateRatingsStyle)) => {
      const next = typeof v === "function" ? v(defaultSeparateRatingsStyle) : v
      // Stesso follow del setter editor ma sul default globale (defaults panel).
      update(defaultSeparateBadgeScale === getSeparateBadgeDefaultScale(defaultSeparateRatingsStyle)
        ? { defaultSeparateRatingsStyle: next, defaultSeparateBadgeScale: getSeparateBadgeDefaultScale(next) }
        : { defaultSeparateRatingsStyle: next })
    }, [defaultSeparateRatingsStyle, defaultSeparateBadgeScale, update])
  const setDefaultPosterLayout = useDefaultsSetter(update, "defaultPosterLayout")
  const setDefaultPosterFreshScope = useDefaultsSetter(update, "defaultPosterFreshScope")
  const setDefaultSashOrder = useDefaultsSetter(update, "defaultSashOrder")
  const setDefaultDisabledContentTags = useDefaultsSetter(update, "defaultDisabledContentTags")
  const setDefaultDisabledNetworks = useDefaultsSetter(update, "defaultDisabledNetworks")
  const setDefaultWatchProviders = useDefaultsSetter(update, "defaultWatchProviders")
  const setDefaultWatchRegion = useCallback(
    (v: string | null) => update({ defaultWatchRegion: v }), [update])
  const setDefaultWatchProvidersLandscape = useDefaultsSetter(update, "defaultWatchProvidersLandscape")
  const setDefaultWatchProvidersMax = useCallback(
    (v: number) => update({ defaultWatchProvidersMax: v }), [update])
  const setDefaultRankTrend = useDefaultsSetter(update, "defaultRankTrend")
  const setDefaultRankTrendLandscape = useDefaultsSetter(update, "defaultRankTrendLandscape")
  const setDefaultTypeIcon = useDefaultsSetter(update, "defaultTypeIcon")
  const setDefaultTypeIconLandscape = useDefaultsSetter(update, "defaultTypeIconLandscape")
  const setDefaultAutoRotateClean = useDefaultsSetter(update, "defaultAutoRotateClean")
  const setDefaultRotationIncludeNonClean = useDefaultsSetter(update, "defaultRotationIncludeNonClean")
  const setDefaultRotationIncludeOriginal = useDefaultsSetter(update, "defaultRotationIncludeOriginal")
  const setDefaultAutoRotateBackdrop = useDefaultsSetter(update, "defaultAutoRotateBackdrop")
  const setDefaultDisableCleanPosters = useDefaultsSetter(update, "defaultDisableCleanPosters")
  const setDefaultPortraitBackdropFallback = useDefaultsSetter(update, "defaultPortraitBackdropFallback")
  const setDefaultAutoWordmark = useDefaultsSetter(update, "defaultAutoWordmark")
  const setDefaultUppercaseBottom = useDefaultsSetter(update, "defaultUppercaseBottom")
  const setDefaultUppercaseTop = useDefaultsSetter(update, "defaultUppercaseTop")
  const setDefaultSepColor = useCallback(
    (v: SeparateBottomColor) => { update({ defaultSepColor: v }) },
    [update])
  const setDefaultPortraitFitEnabled = useDefaultsSetter(update, "defaultPortraitFitEnabled")
  const setDefaultLandscapeFitEnabled = useDefaultsSetter(update, "defaultLandscapeFitEnabled")
  const setDefaultNetworkLogo = useDefaultsSetter(update, "defaultNetworkLogo")
  const setDefaultNetworkLogoPosition = useDefaultsSetter(update, "defaultNetworkLogoPosition")
  const setDefaultLogoAnchor = useDefaultsSetter(update, "defaultLogoAnchor")
  const setDefaultQualityAnchor = useDefaultsSetter(update, "defaultQualityAnchor")
  const setDefaultSeparateAnchor = useDefaultsSetter(update, "defaultSeparateAnchor")
  const setDefaultTopBadgeAnchor = useDefaultsSetter(update, "defaultTopBadgeAnchor")
  const setDefaultExtraBadgeAnchor = useDefaultsSetter(update, "defaultExtraBadgeAnchor")
  const setDefaultBottomAnchor = useDefaultsSetter(update, "defaultBottomAnchor")
  const setDefaultNetworkLogoFollowTitle = useDefaultsSetter(update, "defaultNetworkLogoFollowTitle")
  const setDefaultPreRelease = useDefaultsSetter(update, "defaultPreRelease")
  const setDefaultRibbonSide = useDefaultsSetter(update, "defaultRibbonSide")
  const setDefaultRibbonEnabled = useDefaultsSetter(update, "defaultRibbonEnabled")
  const setDefaultPosterShape = useDefaultsSetter(update, "defaultPosterShape")
  // Profilo default landscape: patch parziale (chiavi assenti = segui i flat),
  // reset = svuota (torna a seguire tutto). Passa da update → auto-persist +
  // sync server come gli altri default. Un edit classifica materializza prima
  // l'extra indipendente precedente (stesse regole dei flat); i sync che
  // ripristinano valori passano { materialize: false }.
  const setLandscape = useCallback(
    (patch: Partial<LandscapeServerDefaults>, opts?: { materialize?: boolean }) => {
      // Functional merge: back-to-back patches in one handler never clobber
      // each other on the stale `landscapeDefaults` closure.
      update((prev) => {
        // Rank-key PRESENCE (not value): group resets/dblclick send own keys
        // as undefined, but the effective rank still changes (profile cleared
        // falls back to flats), so the extra must freeze instead of dragging.
        const rankKeys = ["topBadgeScale", "topBadgeOffsetX", "topBadgeOffsetY"] as const
        const touchesRank = rankKeys.some((k) => k in patch)
        // Next effective rank AFTER this patch (explicit undefined = cleared
        // and falls back to flats), compared against the current effective.
        const nextEff = (
          key: (typeof rankKeys)[number],
          flat: number,
        ): number => ((key in patch ? patch[key] : prev.landscape[key]) ?? flat) as number
        const mat = opts?.materialize === false || !touchesRank ? null : materializeExtraTuning({
          rank: {
            scale: prev.landscape.topBadgeScale ?? prev.defaultTopBadgeScale,
            offsetX: prev.landscape.topBadgeOffsetX ?? prev.defaultTopBadgeOffsetX,
            offsetY: prev.landscape.topBadgeOffsetY ?? prev.defaultTopBadgeOffsetY,
          },
          nextRank: {
            scale: nextEff("topBadgeScale", prev.defaultTopBadgeScale),
            offsetX: nextEff("topBadgeOffsetX", prev.defaultTopBadgeOffsetX),
            offsetY: nextEff("topBadgeOffsetY", prev.defaultTopBadgeOffsetY),
          },
          extra: {
            scale: prev.landscape.extraBadgeScale,
            offsetX: prev.landscape.extraBadgeOffsetX,
            offsetY: prev.landscape.extraBadgeOffsetY,
          },
          fallbackExtra: {
            scale: prev.defaultExtraBadgeScale,
            offsetX: prev.defaultExtraBadgeOffsetX,
            offsetY: prev.defaultExtraBadgeOffsetY,
          },
        })
        return {
          landscape: {
            ...prev.landscape,
            ...(mat ? { extraBadgeScale: mat.scale, extraBadgeOffsetX: mat.offsetX, extraBadgeOffsetY: mat.offsetY } : null),
            ...patch,
          },
        }
      })
    }, [update])
  const resetLandscape = useCallback(
    () => {
      // Reset per-shape (task 3B1): indipendente e shape-appropriate, mai
      // clear-to-follow. Congela l'effettivo portrait corrente per ogni chiave
      // (stessi pixel del follow, poi scollegato), qualità ai canonici 0/0
      // landscape e trio età ai default originali OFF/IT/standard (un flat ON
      // non riattiva mai il landscape resettato). Singolo update atomico.
      update((prev) => ({
        landscape: independentLandscapeDefaults(
          prev as unknown as Record<string, unknown>,
        ),
      }))
    }, [update])
  const setLogoAlign = useDefaultsSetter(update, "logoAlign")
  const setDefaultLogoAlign = useDefaultsSetter(update, "defaultLogoAlign")
  const setEpisodeMetadataSource = useDefaultsSetter(update, "episodeMetadataSource")
  const setDefaultEpisodeMetadataSource = useDefaultsSetter(update, "defaultEpisodeMetadataSource")
  const setDefaultEpisodeThumbnails = useDefaultsSetter(update, "defaultEpisodeThumbnails")
  const setRegion = useDefaultsSetter(update, "region")
  const setDefaultRegion = useDefaultsSetter(update, "defaultRegion")
  const setDefaultDateFormat = useDefaultsSetter(update, "defaultDateFormat")
  const setDefaultImageQualityPortrait = useCallback(
    (v: ImageQuality) => update({ defaultImageQualityPortrait: v }), [update])
  const setDefaultImageQualityLandscape = useCallback(
    (v: ImageQuality) => update({ defaultImageQualityLandscape: v }), [update])
  const setDefaultImageQualityThumbnail = useCallback(
    (v: ImageQuality) => update({ defaultImageQualityThumbnail: v }), [update])
  const setDefaultGenreTopWhenFree = useCallback(
    (v: boolean) => update({ defaultGenreTopWhenFree: v }), [update])

  const setDefaultBadgeOverflow = useCallback(
    (v: "move" | "hide") => update({ defaultBadgeOverflow: v }), [update])

  // H3: stable region applier for AppShell (LangPicker). Reads the latest
  // setters via ref so its identity never changes — the shell subscribes to
  // this narrow context only and skips every editor-tick re-render. Same
  // order as the previous inline handler (default first, then live).
  const regionActionsRef = useRef({ setRegion, setDefaultRegion })
  regionActionsRef.current = { setRegion, setDefaultRegion }
  const applyRegion = useCallback((regionCode: string) => {
    regionActionsRef.current.setDefaultRegion(regionCode)
    regionActionsRef.current.setRegion(regionCode)
  }, [])
  const regionActionsValue = useMemo(() => ({ applyRegion }), [applyRegion])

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
        patch.landscape = l
      }
    } else {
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
      badgeStyle: land?.badgeStyle ?? defaultBadgeStyle,
      rankingBadgeStyle: land?.rankingBadgeStyle ?? defaultRankingBadgeStyle,
      extraBadgeStyle: land?.extraBadgeStyle ?? defaultExtraBadgeStyle,
      badgeFont: land?.badgeFont ?? defaultBadgeFont,
      qualityBadgeStyle: land?.qualityBadgeStyle ?? defaultQualityBadgeStyle,
      qualityGroupLayout: land?.qualityGroupLayout ?? defaultQualityGroupLayout,
      videoFormats: land?.videoFormats ?? defaultVideoFormats,
      networkLogo: land?.networkLogo ?? defaultNetworkLogo,
      networkLogoPosition: land?.networkLogoPosition ?? defaultNetworkLogoPosition,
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
  }, [update, posterShape, landscapeDefaults, defaultGlobalBadges, defaultRankingBadges, defaultBadgeGenre, defaultBadgeYear, defaultBadgeGenreShort, defaultBadgeRating, defaultBadgeQuality, defaultAgeBadge, defaultAgeCountry, defaultAgeBadgeStyle, defaultAwardBadgeStyle, defaultCustomRatings, defaultRatingSources, defaultSeparateRatings, defaultSeparateRatingsStyle, defaultPosterLayout, defaultPosterFreshScope, defaultBadgeStyle, defaultRankingBadgeStyle, defaultExtraBadgeStyle, defaultBadgeFont, defaultQualityBadgeStyle, defaultQualityGroupLayout, defaultVideoFormats, defaultNetworkLogo, defaultNetworkLogoPosition, defaultLogoAnchor, defaultTopBadgeAnchor, defaultExtraBadgeAnchor, defaultBottomAnchor, defaultNetworkLogoFollowTitle, defaultRibbonEnabled, defaultGradientHeight, defaultBlurEnabled, defaultBlurIntensity, defaultBlurFade, defaultBlurDarkness, defaultTintStrength, defaultTopShade, defaultTopShadeHeight, defaultTopBadgeScale, defaultTopBadgeOffsetX, defaultTopBadgeOffsetY, defaultExtraBadgeScale, defaultExtraBadgeOffsetX, defaultExtraBadgeOffsetY, defaultGenreBadgeScale, defaultGenreBadgeOffsetX, defaultGenreBadgeOffsetY, defaultQualityBadgeScale, defaultQualityBadgeOffsetX, defaultQualityBadgeOffsetY, defaultSeparateBadgeScale, defaultSeparateBadgeOffsetX, defaultSeparateBadgeOffsetY, defaultNetworkLogoScale, defaultNetworkLogoOffsetX, defaultNetworkLogoOffsetY, defaultLogoScale, defaultLogoOffsetX, defaultLogoOffsetY, setAgeBadge, setAgeCountry, setAgeBadgeStyle, setAwardBadgeStyle, setSeasonalTheme]) // eslint-disable-line react-hooks/exhaustive-deps -- setter refs are stable

  const editorCtx = useMemo<PosterEditorCtx>(
    () => ({
      applyVisualPreset,
      applyPerTitleVisualPreset,
      resetPerTitleVisuals,
      // Badges
      globalBadges,
      setGlobalBadges,
      rankingBadges,
      setRankingBadges,
      badgeGenre,
      setBadgeGenre,
      badgeYear,
      setBadgeYear,
      badgeGenreShort,
      setBadgeGenreShort,
      badgeRating,
      setBadgeRating,
      badgeQuality,
      setBadgeQuality,
      ageBadge,
      setAgeBadge,
      ageCountry,
      setAgeCountry,
      ageBadgeStyle,
      setAgeBadgeStyle,
      awardBadgeStyle,
      setAwardBadgeStyle,
      customRatings,
      setCustomRatings,
      ratingSources,
      setRatingSources,
      separateRatings,
      setSeparateRatings,
      separateRatingsStyle,
      setSeparateRatingsStyle,
      posterLayout,
      setPosterLayout,
      posterFreshScope,
      setPosterFreshScope,
      seasonalTheme,
      setSeasonalTheme,
      badgeStyle,
      setBadgeStyle,
      rankingBadgeStyle,
      setRankingBadgeStyle,
      extraBadgeStyle,
      setExtraBadgeStyle,
      badgeFont,
      setBadgeFont,
      qualityBadgeStyle,
      setQualityBadgeStyle,
      qualityGroupLayout,
      setQualityGroupLayout,
      videoFormats,
      setVideoFormats,
      customBadge,
      setCustomBadge,
      networkLogo,
      setNetworkLogo,
      networkLogoPosition,
      logoAnchor,
      qualityAnchor,
      networkFrame,
      qualityFrame,
      separateFrame,
      defaultNetworkFrame,
      defaultQualityFrame,
      defaultSeparateFrame,
      defaultNetworkFrameLandscape,
      defaultQualityFrameLandscape,
      defaultSeparateFrameLandscape,
      defaultNetworkFrameFresh,
      defaultQualityFrameFresh,
      defaultNetworkFrameCard,
      defaultQualityFrameCard,
      separateAnchor,
      topBadgeAnchor,
      extraBadgeAnchor,
      bottomAnchor,
      setNetworkLogoPosition,
      setLogoAnchor,
      setQualityAnchor,
      setFrame,
      setDefaultFrame,
      setSeparateAnchor,
      setTopBadgeAnchor,
      setExtraBadgeAnchor,
      setBottomAnchor,
      networkLogoFollowTitle,
      setNetworkLogoFollowTitle,
      preRelease,
      setPreRelease,
      ribbonSide,
      setRibbonSide,
      ribbonEnabled,
      setRibbonEnabled,
      posterShape,
      setPosterShape,
      editTargetShape,
      setEditTargetShape,
      thumbnailBadgeStyle,
      setThumbnailBadgeStyle,
      thumbnailBadgeAnchor,
      setThumbnailBadgeAnchor,
      thumbnailBadgeOffsetX,
      setThumbnailBadgeOffsetX,
      thumbnailBadgeOffsetY,
      setThumbnailBadgeOffsetY,
      thumbnailBadgeScale,
      setThumbnailBadgeScale,
      thumbnailBlurEnabled,
      setThumbnailBlurEnabled,
      thumbnailVoteSource,
      setThumbnailVoteSource,
      logoAlign,
      setLogoAlign,
      episodeMetadataSource,
      setEpisodeMetadataSource,
      region,
      setRegion,

      // Defaults
      defaultBadgeStyle,
      setDefaultBadgeStyle,
      defaultRankingBadgeStyle,
      setDefaultRankingBadgeStyle,
      defaultExtraBadgeStyle,
      setDefaultExtraBadgeStyle,
      defaultBadgeFont,
      setDefaultBadgeFont,
      defaultQualityBadgeStyle,
      setDefaultQualityBadgeStyle,
      defaultQualityGroupLayout,
      setDefaultQualityGroupLayout,
      defaultVideoFormats,
      setDefaultVideoFormats,
      defaultEpisodeMetadataSource,
      setDefaultEpisodeMetadataSource,
      defaultEpisodeThumbnails,
      setDefaultEpisodeThumbnails,
      defaultThumbnailBadgeStyle,
      defaultThumbnailAnchor,
      defaultThumbnailOffsetX,
      defaultThumbnailOffsetY,
      defaultThumbnailBadgeScale,
      defaultThumbnailBlur,
      defaultThumbnailVoteSource,
      defaultThumbnailRotation,
      setDefaultThumbnailRotation,
      defaultThumbnailFillerBadge,
      setDefaultThumbnailFillerBadge,
      defaultThumbnailFillerStyle,
      setDefaultThumbnailFillerStyle,
      defaultBlurEnabled,
      setDefaultBlurEnabled,
      defaultBlurIntensity,
      setDefaultBlurIntensity,
      defaultTintStrength,
      setDefaultTintStrength,
      defaultBlurFade,
      setDefaultBlurFade,
      defaultBlurDarkness,
      setDefaultBlurDarkness,
      defaultGradientHeight,
      setDefaultGradientHeight,
      defaultLogoScale,
      setDefaultLogoScale,
      defaultLogoOffsetX,
      setDefaultLogoOffsetX,
      defaultLogoOffsetY,
      setDefaultLogoOffsetY,
      defaultTopBadgeScale,
      setDefaultTopBadgeScale,
      defaultTopBadgeOffsetX,
      setDefaultTopBadgeOffsetX,
      defaultTopBadgeOffsetY,
      setDefaultTopBadgeOffsetY,
      defaultExtraBadgeScale,
      setDefaultExtraBadgeScale,
      defaultExtraBadgeOffsetX,
      setDefaultExtraBadgeOffsetX,
      defaultExtraBadgeOffsetY,
      setDefaultExtraBadgeOffsetY,
      defaultGenreBadgeScale,
      setDefaultGenreBadgeScale,
      defaultGenreBadgeOffsetX,
      setDefaultGenreBadgeOffsetX,
      defaultGenreBadgeOffsetY,
      setDefaultGenreBadgeOffsetY,
      defaultQualityBadgeScale,
      setDefaultQualityBadgeScale,
      defaultSeparateBadgeScale,
      setDefaultSeparateBadgeScale,
      defaultSeparateBadgeOffsetX,
      setDefaultSeparateBadgeOffsetX,
      defaultSeparateBadgeOffsetY,
      setDefaultSeparateBadgeOffsetY,
      defaultBadgeItemTransforms,
      setDefaultBadgeItemTransforms,
      defaultQualityBadgeOffsetX,
      setDefaultQualityBadgeOffsetX,
      defaultQualityBadgeOffsetY,
      setDefaultQualityBadgeOffsetY,
      defaultNetworkLogoScale,
      setDefaultNetworkLogoScale,
      defaultNetworkLogoOffsetX,
      setDefaultNetworkLogoOffsetX,
      defaultNetworkLogoOffsetY,
      setDefaultNetworkLogoOffsetY,
      defaultGlobalBadges,
      setDefaultGlobalBadges,
      defaultRankingBadges,
      setDefaultRankingBadges,
      defaultBadgeGenre,
      setDefaultBadgeGenre,
      defaultBadgeYear,
      setDefaultBadgeYear,
      defaultBadgeGenreShort,
      setDefaultBadgeGenreShort,
      defaultBadgeRating,
      setDefaultBadgeRating,
      defaultBadgeQuality,
      setDefaultBadgeQuality,
      defaultAgeBadge,
      setDefaultAgeBadge,
      defaultAgeCountry,
      setDefaultAgeCountry,
      defaultAgeBadgeStyle,
      setDefaultAgeBadgeStyle,
      defaultAwardBadgeStyle,
      setDefaultAwardBadgeStyle,
      defaultCustomRatings,
      setDefaultCustomRatings,
      defaultCustomRatingEndpoint,
      setDefaultCustomRatingEndpoint,
      defaultCustomRatingApiKeyHeader,
      setDefaultCustomRatingApiKeyHeader,
      defaultRatingSources,
      setDefaultRatingSources,
      defaultSeparateRatings,
      setDefaultSeparateRatings,
      defaultSeparateRatingsStyle,
      setDefaultSeparateRatingsStyle,
      defaultPosterLayout,
      setDefaultPosterLayout,
      defaultPosterFreshScope,
      setDefaultPosterFreshScope,
      defaultSashOrder,
      setDefaultSashOrder,
      defaultDisabledContentTags,
      setDefaultDisabledContentTags,
      defaultDisabledNetworks,
      setDefaultDisabledNetworks,
      defaultWatchProviders,
      setDefaultWatchProviders,
      defaultWatchRegion,
      setDefaultWatchRegion,
      defaultWatchProvidersLandscape,
      setDefaultWatchProvidersLandscape,
      defaultWatchProvidersMax,
      setDefaultWatchProvidersMax,
      defaultRankTrend,
      setDefaultRankTrend,
      defaultRankTrendLandscape,
      setDefaultRankTrendLandscape,
      defaultTypeIcon,
      setDefaultTypeIcon,
      defaultTypeIconLandscape,
      setDefaultTypeIconLandscape,
      defaultAutoRotateClean,
      setDefaultAutoRotateClean,
      defaultRotationIncludeNonClean,
      setDefaultRotationIncludeNonClean,
      defaultRotationIncludeOriginal,
      setDefaultRotationIncludeOriginal,
      defaultDisableCleanPosters,
      setDefaultDisableCleanPosters,
      defaultPortraitBackdropFallback,
      setDefaultPortraitBackdropFallback,
      defaultAutoWordmark,
      setDefaultAutoWordmark,
      defaultUppercaseBottom,
      setDefaultUppercaseBottom,
      defaultUppercaseTop,
      setDefaultUppercaseTop,
      defaultSepColor,
      setDefaultSepColor,
      defaultAutoRotateBackdrop,
      setDefaultAutoRotateBackdrop,
      defaultPortraitFitEnabled,
      setDefaultPortraitFitEnabled,
      defaultLandscapeFitEnabled,
      setDefaultLandscapeFitEnabled,
      defaultNetworkLogo,
      setDefaultNetworkLogo,
      defaultNetworkLogoPosition,
      defaultLogoAnchor,
      defaultQualityAnchor,
      defaultSeparateAnchor,
      defaultTopBadgeAnchor,
      defaultExtraBadgeAnchor,
      defaultBottomAnchor,
      setDefaultNetworkLogoPosition,
      setDefaultLogoAnchor,
      setDefaultQualityAnchor,
      setDefaultSeparateAnchor,
      setDefaultTopBadgeAnchor,
      setDefaultExtraBadgeAnchor,
      setDefaultBottomAnchor,
      defaultNetworkLogoFollowTitle,
      setDefaultNetworkLogoFollowTitle,
      defaultPreRelease,
      setDefaultPreRelease,
      defaultRibbonSide,
      setDefaultRibbonSide,
      defaultRibbonEnabled,
      setDefaultRibbonEnabled,
      defaultPosterShape,
      setDefaultPosterShape,
      landscape: landscapeDefaults,
      setLandscape,
      resetLandscape,
      defaultLogoAlign,
      setDefaultLogoAlign,
      defaultRegion,
      setDefaultRegion,
      defaultDateFormat,
      setDefaultDateFormat,
      defaultImageQualityPortrait,
      setDefaultImageQualityPortrait,
      defaultImageQualityLandscape,
      setDefaultImageQualityLandscape,
      defaultImageQualityThumbnail,
      setDefaultImageQualityThumbnail,
      defaultGenreTopWhenFree,
      defaultBadgeOverflow,
      setDefaultGenreTopWhenFree,
      setDefaultBadgeOverflow,
      loadDefaultsToState,
      defaultSyncStatus,
      retryDefaultSync,
      saveStagedDefaults,

      // Blur
      blurEnabled,
      setBlurEnabled,
      landscapeBlur,
      setLandscapeBlur,
      resetLandscapeBlur,
      landscapeBlurDirty,
      blurIntensity,
      setBlurIntensity,
      tintStrength,
      setTintStrength,
      topShade,
      setTopShade,
      topShadeHeight,
      setTopShadeHeight,
      defaultTopShade,
      setDefaultTopShade,
      defaultTopShadeHeight,
      setDefaultTopShadeHeight,
      blurFade,
      setBlurFade,
      blurDarkness,
      setBlurDarkness,

      // Gradient
      gradientHeight,
      setGradientHeight,

      // Badge superiore
      topBadgeScale,
      setTopBadgeScale,
      topBadgeOffsetX,
      setTopBadgeOffsetX,
      topBadgeOffsetY,
      setTopBadgeOffsetY,
      extraBadgeScale,
      setExtraBadgeScale,
      extraBadgeOffsetX,
      setExtraBadgeOffsetX,
      extraBadgeOffsetY,
      setExtraBadgeOffsetY,

      // Badge genere
      genreBadgeScale,
      setGenreBadgeScale,
      genreBadgeOffsetX,
      setGenreBadgeOffsetX,
      genreBadgeOffsetY,
      setGenreBadgeOffsetY,

      // Badge qualità
      qualityBadgeScale,
      setQualityBadgeScale,
      qualityBadgeOffsetX,
      setQualityBadgeOffsetX,
      qualityBadgeOffsetY,
      setQualityBadgeOffsetY,

      // Colonna rating separati
      separateBadgeScale,
      setSeparateBadgeScale,
      separateBadgeOffsetX,
      setSeparateBadgeOffsetX,
      separateBadgeOffsetY,
      setSeparateBadgeOffsetY,
      badgeItemTransforms,
      setBadgeItemTransforms,

      // Logo network
      networkLogoScale,
      setNetworkLogoScale,
      networkLogoOffsetX,
      setNetworkLogoOffsetX,
      networkLogoOffsetY,
      setNetworkLogoOffsetY,

      // Logo
      logoScale,
      setLogoScale,
      logoScaleExplicit,
      logoOffsetX,
      setLogoOffsetX,
      logoOffsetY,
      setLogoOffsetY,
      logoDisabled,
      setLogoDisabled,
      logoAutoSelected,
      setLogoAutoSelected,
      logoText,
      setLogoText,
      logoFont,
      setLogoFont,

      // Backdrop
      backdrops,
      setBackdrops,
      selectedBackdrop,
      setSelectedBackdrop,
      backdropScale,
      setBackdropScale,
      backdropOffsetX,
      setBackdropOffsetX,
      backdropOffsetY,
      setBackdropOffsetY,

      // Rotation
      rotationPosters,
      setRotationPosters,
      rotationIncludeNonClean,
      setRotationIncludeNonClean,
      rotationIncludeOriginal,
      setRotationIncludeOriginal,
      autoRotateClean,
      setAutoRotateClean,
      autoRotateCleanExplicit,
      setAutoRotateCleanOverride,
      resetAutoRotateCleanOverride,
      setAutoRotateCleanState,
      excludedPosters,
      setExcludedPosters,
      rotationBackdrops,
      setRotationBackdrops,
      autoRotateBackdrop,
      setAutoRotateBackdrop,
      excludedBackdrops,
      setExcludedBackdrops,

      // Episode Group
      episodeGroupId,
      setEpisodeGroupId,

      // Per-episode still overrides (persisted on the title mapping)
      episodeThumbnailStills,
      setEpisodeThumbnailStills,

      // Per-title daily still rotation override (null = inherit the space default)
      thumbnailRotationOverride,
      setThumbnailRotationOverride,

      // Shared per-title other-shape draft stash (save boundary)
      stashShapeDraft,
      readShapeDraft,
      resetShapeDraftsForTitle,
    }),
    [
      // Badges
      globalBadges, setGlobalBadges,
      rankingBadges, setRankingBadges,
      badgeGenre, setBadgeGenre,
      badgeYear, setBadgeYear,
      badgeGenreShort, setBadgeGenreShort,
      badgeRating, setBadgeRating,
      badgeQuality, setBadgeQuality,
      ageBadge, setAgeBadge,
      ageCountry, setAgeCountry,
      ageBadgeStyle, setAgeBadgeStyle,
      awardBadgeStyle, setAwardBadgeStyle,
      customRatings, setCustomRatings,
      ratingSources, setRatingSources,
      separateRatings, setSeparateRatings,
      separateRatingsStyle, setSeparateRatingsStyle,
      posterLayout, setPosterLayout,
      posterFreshScope, setPosterFreshScope,
      seasonalTheme, setSeasonalTheme,
      badgeStyle, setBadgeStyle,
      rankingBadgeStyle, setRankingBadgeStyle,
      extraBadgeStyle, setExtraBadgeStyle,
      badgeFont, setBadgeFont,
      qualityBadgeStyle, setQualityBadgeStyle,
      qualityGroupLayout, setQualityGroupLayout,
      videoFormats, setVideoFormats,
      customBadge, setCustomBadge,
      networkLogo, setNetworkLogo,
      networkLogoPosition, setNetworkLogoPosition,
      logoAnchor,
      setLogoAnchor,
      qualityAnchor,
      networkFrame,
      qualityFrame,
      separateFrame,
      defaultNetworkFrame,
      defaultQualityFrame,
      defaultSeparateFrame,
      defaultNetworkFrameLandscape,
      defaultQualityFrameLandscape,
      defaultSeparateFrameLandscape,
      defaultNetworkFrameFresh,
      defaultQualityFrameFresh,
      defaultNetworkFrameCard,
      defaultQualityFrameCard,
      separateAnchor,
      topBadgeAnchor,
      extraBadgeAnchor,
      setQualityAnchor,
      setFrame,
      setDefaultFrame,
      setSeparateAnchor,
      setTopBadgeAnchor,
      setExtraBadgeAnchor,
      bottomAnchor,
      setBottomAnchor,
      networkLogoFollowTitle, setNetworkLogoFollowTitle,
      preRelease, setPreRelease,
      ribbonSide, setRibbonSide,
      ribbonEnabled, setRibbonEnabled,
      posterShape, setPosterShape,
      editTargetShape, setEditTargetShape,
      thumbnailBadgeStyle, setThumbnailBadgeStyle,
      thumbnailBadgeAnchor, setThumbnailBadgeAnchor,
      thumbnailBadgeOffsetX, setThumbnailBadgeOffsetX,
      thumbnailBadgeOffsetY, setThumbnailBadgeOffsetY,
      thumbnailBadgeScale, setThumbnailBadgeScale,
      thumbnailBlurEnabled, setThumbnailBlurEnabled,
      thumbnailVoteSource, setThumbnailVoteSource,
      logoAlign, setLogoAlign,
      episodeMetadataSource, setEpisodeMetadataSource,
      region, setRegion,
      defaultRegion, setDefaultRegion,
      defaultDateFormat, setDefaultDateFormat,
      defaultImageQualityPortrait, setDefaultImageQualityPortrait,
      defaultImageQualityLandscape, setDefaultImageQualityLandscape,
      defaultImageQualityThumbnail, setDefaultImageQualityThumbnail,
      defaultGenreTopWhenFree, setDefaultGenreTopWhenFree,
      defaultBadgeOverflow, setDefaultBadgeOverflow,

      // Defaults
      defaultBadgeStyle, setDefaultBadgeStyle,
      defaultRankingBadgeStyle, setDefaultRankingBadgeStyle,
      defaultExtraBadgeStyle, setDefaultExtraBadgeStyle,
      defaultBadgeFont, setDefaultBadgeFont,
      defaultQualityBadgeStyle, setDefaultQualityBadgeStyle,
      defaultQualityGroupLayout, setDefaultQualityGroupLayout,
      defaultVideoFormats, setDefaultVideoFormats,
      defaultEpisodeMetadataSource, setDefaultEpisodeMetadataSource,
      defaultEpisodeThumbnails, setDefaultEpisodeThumbnails,
      defaultThumbnailBadgeStyle, defaultThumbnailAnchor,
      defaultThumbnailOffsetX, defaultThumbnailOffsetY,
      defaultThumbnailBadgeScale,
      defaultThumbnailBlur, defaultThumbnailVoteSource, defaultThumbnailRotation, setDefaultThumbnailRotation,
      defaultThumbnailFillerBadge, setDefaultThumbnailFillerBadge,
      defaultThumbnailFillerStyle, setDefaultThumbnailFillerStyle,
      defaultBlurEnabled, setDefaultBlurEnabled,
      defaultBlurIntensity, setDefaultBlurIntensity,
      defaultTintStrength, setDefaultTintStrength,
      defaultBlurFade, setDefaultBlurFade,
      defaultBlurDarkness, setDefaultBlurDarkness,
      defaultGradientHeight, setDefaultGradientHeight,
      defaultLogoScale, setDefaultLogoScale,
      defaultLogoOffsetX, setDefaultLogoOffsetX,
      defaultLogoOffsetY, setDefaultLogoOffsetY,
      defaultTopBadgeScale, setDefaultTopBadgeScale,
      defaultTopBadgeOffsetX, setDefaultTopBadgeOffsetX,
      defaultTopBadgeOffsetY, setDefaultTopBadgeOffsetY,
      defaultExtraBadgeScale, setDefaultExtraBadgeScale,
      defaultExtraBadgeOffsetX, setDefaultExtraBadgeOffsetX,
      defaultExtraBadgeOffsetY, setDefaultExtraBadgeOffsetY,
      defaultGenreBadgeScale,
      setDefaultGenreBadgeScale,
      defaultGenreBadgeOffsetX,
      setDefaultGenreBadgeOffsetX,
      defaultGenreBadgeOffsetY,
      setDefaultGenreBadgeOffsetY,
      defaultQualityBadgeScale,
      setDefaultQualityBadgeScale,
      defaultSeparateBadgeScale,
      setDefaultSeparateBadgeScale,
      defaultSeparateBadgeOffsetX,
      setDefaultSeparateBadgeOffsetX,
      defaultSeparateBadgeOffsetY,
      setDefaultSeparateBadgeOffsetY,
      defaultBadgeItemTransforms,
      setDefaultBadgeItemTransforms,
      defaultQualityBadgeOffsetX,
      setDefaultQualityBadgeOffsetX,
      defaultQualityBadgeOffsetY,
      setDefaultQualityBadgeOffsetY,
      defaultNetworkLogoScale,
      setDefaultNetworkLogoScale,
      defaultNetworkLogoOffsetX,
      setDefaultNetworkLogoOffsetX,
      defaultNetworkLogoOffsetY,
      setDefaultNetworkLogoOffsetY,
      defaultGlobalBadges, setDefaultGlobalBadges,
      defaultRankingBadges, setDefaultRankingBadges,
      defaultBadgeGenre, setDefaultBadgeGenre,
      defaultBadgeYear, setDefaultBadgeYear,
      defaultBadgeGenreShort, setDefaultBadgeGenreShort,
      defaultBadgeRating, setDefaultBadgeRating,
      defaultBadgeQuality, setDefaultBadgeQuality,
      defaultAgeBadge, setDefaultAgeBadge,
      defaultAgeCountry, setDefaultAgeCountry,
      defaultAgeBadgeStyle, setDefaultAgeBadgeStyle,
      defaultAwardBadgeStyle, setDefaultAwardBadgeStyle,
      defaultCustomRatings, setDefaultCustomRatings,
      defaultCustomRatingEndpoint, setDefaultCustomRatingEndpoint,
      defaultCustomRatingApiKeyHeader, setDefaultCustomRatingApiKeyHeader,
      defaultRatingSources, setDefaultRatingSources,
      defaultSeparateRatings, setDefaultSeparateRatings,
      defaultSeparateRatingsStyle, setDefaultSeparateRatingsStyle,
      defaultPosterLayout, setDefaultPosterLayout,
      defaultPosterFreshScope, setDefaultPosterFreshScope,
      defaultSashOrder, setDefaultSashOrder,
      defaultDisabledContentTags, setDefaultDisabledContentTags,
      defaultDisabledNetworks, setDefaultDisabledNetworks,
      defaultWatchProviders, setDefaultWatchProviders, defaultWatchRegion, setDefaultWatchRegion, defaultWatchProvidersLandscape, setDefaultWatchProvidersLandscape, defaultWatchProvidersMax, setDefaultWatchProvidersMax, defaultTypeIcon, defaultRankTrend, setDefaultRankTrend, defaultRankTrendLandscape, setDefaultRankTrendLandscape, setDefaultTypeIcon, defaultTypeIconLandscape, setDefaultTypeIconLandscape,
      defaultAutoRotateClean, setDefaultAutoRotateClean,
      defaultRotationIncludeNonClean, setDefaultRotationIncludeNonClean,
      defaultRotationIncludeOriginal, setDefaultRotationIncludeOriginal,
      defaultDisableCleanPosters, setDefaultDisableCleanPosters,
      defaultPortraitBackdropFallback, setDefaultPortraitBackdropFallback,
      defaultAutoWordmark, setDefaultAutoWordmark,
      defaultUppercaseBottom, setDefaultUppercaseBottom,
      defaultUppercaseTop, setDefaultUppercaseTop,
      defaultSepColor, setDefaultSepColor,
      defaultAutoRotateBackdrop, setDefaultAutoRotateBackdrop,
      defaultPortraitFitEnabled, setDefaultPortraitFitEnabled,
      defaultLandscapeFitEnabled, setDefaultLandscapeFitEnabled,
      defaultNetworkLogo, setDefaultNetworkLogo,
      defaultNetworkLogoPosition, setDefaultNetworkLogoPosition,
      defaultLogoAnchor,
      setDefaultLogoAnchor,
      defaultQualityAnchor,
      defaultSeparateAnchor,
      defaultTopBadgeAnchor,
      defaultExtraBadgeAnchor,
      setDefaultQualityAnchor,
      setDefaultSeparateAnchor,
      setDefaultTopBadgeAnchor,
      setDefaultExtraBadgeAnchor,
      defaultBottomAnchor,
      setDefaultBottomAnchor,
      defaultNetworkLogoFollowTitle, setDefaultNetworkLogoFollowTitle,
      defaultPreRelease, setDefaultPreRelease,
      defaultRibbonSide, setDefaultRibbonSide,
      defaultRibbonEnabled, setDefaultRibbonEnabled,
      defaultPosterShape, setDefaultPosterShape,
      landscapeDefaults, setLandscape, resetLandscape,
      defaultLogoAlign, setDefaultLogoAlign,
      loadDefaultsToState, applyVisualPreset, applyPerTitleVisualPreset, resetPerTitleVisuals,
      defaultSyncStatus, retryDefaultSync, saveStagedDefaults,

      // Blur
      blurEnabled, setBlurEnabled,
      landscapeBlur, setLandscapeBlur, resetLandscapeBlur, landscapeBlurDirty,
      blurIntensity, setBlurIntensity,
      tintStrength, setTintStrength,
      topShade, setTopShade,
      topShadeHeight, setTopShadeHeight,
      defaultTopShade, setDefaultTopShade,
      defaultTopShadeHeight, setDefaultTopShadeHeight,
      blurFade, setBlurFade,
      blurDarkness, setBlurDarkness,

      // Gradient
      gradientHeight, setGradientHeight,

      // Badge superiore
      topBadgeScale, setTopBadgeScale,
      topBadgeOffsetX, setTopBadgeOffsetX,
      topBadgeOffsetY, setTopBadgeOffsetY,
      extraBadgeScale, setExtraBadgeScale,
      extraBadgeOffsetX, setExtraBadgeOffsetX,
      extraBadgeOffsetY, setExtraBadgeOffsetY,

      // Badge genere
      genreBadgeScale, setGenreBadgeScale,
      genreBadgeOffsetX, setGenreBadgeOffsetX,
      genreBadgeOffsetY, setGenreBadgeOffsetY,

      // Badge qualità
      qualityBadgeScale, setQualityBadgeScale,
      qualityBadgeOffsetX, setQualityBadgeOffsetX,
      qualityBadgeOffsetY, setQualityBadgeOffsetY,

      // Colonna rating separati
      separateBadgeScale, setSeparateBadgeScale,
      separateBadgeOffsetX, setSeparateBadgeOffsetX,
      separateBadgeOffsetY, setSeparateBadgeOffsetY, badgeItemTransforms, setBadgeItemTransforms,

      // Logo network
      networkLogoScale, setNetworkLogoScale,
      networkLogoOffsetX, setNetworkLogoOffsetX,
      networkLogoOffsetY, setNetworkLogoOffsetY,

      // Logo
      logoScale, setLogoScale, logoScaleExplicit,
      logoOffsetX, setLogoOffsetX,
      logoOffsetY, setLogoOffsetY,
      logoDisabled, setLogoDisabled,
      logoAutoSelected, setLogoAutoSelected,
      logoText, setLogoText, logoFont, setLogoFont,

      // Backdrop
      backdrops, setBackdrops,
      selectedBackdrop, setSelectedBackdrop,
      backdropScale, setBackdropScale,
      backdropOffsetX, setBackdropOffsetX,
      backdropOffsetY, setBackdropOffsetY,

      // Rotation
      rotationPosters, setRotationPosters,
      rotationIncludeNonClean, setRotationIncludeNonClean,
      rotationIncludeOriginal, setRotationIncludeOriginal,
      autoRotateClean, setAutoRotateClean,
      autoRotateCleanExplicit, setAutoRotateCleanOverride, resetAutoRotateCleanOverride, setAutoRotateCleanState,
      excludedPosters, setExcludedPosters,
      rotationBackdrops, setRotationBackdrops,
      autoRotateBackdrop, setAutoRotateBackdrop,
      excludedBackdrops, setExcludedBackdrops,

      // Episode Group
      episodeGroupId, setEpisodeGroupId,
      episodeThumbnailStills, setEpisodeThumbnailStills,
      thumbnailRotationOverride, setThumbnailRotationOverride,

      // Shared per-title other-shape draft stash (stable callbacks)
      stashShapeDraft, readShapeDraft, resetShapeDraftsForTitle,
    ],
  )

  return (
    <EditorRegionActionsCtx.Provider value={regionActionsValue}>
      <Ctx.Provider value={editorCtx}>{children}</Ctx.Provider>
    </EditorRegionActionsCtx.Provider>
  )
}

/**
 * Value-only PosterEditor override (settings draft foundation): merges a
 * partial value over the outer provider WITHOUT creating a nested real
 * provider (no useDefaults, no state, no persistence). Used to preview
 * staged settings drafts through the existing settings UI.
 */
export function PosterEditorValueOverride({
  value,
  children,
}: {
  value: Partial<PosterEditorCtx>
  children: React.ReactNode
}) {
  const outer = useContext(Ctx)
  if (!outer) throw new Error("usePosterEditor must be inside PosterEditorProvider")
  const merged = useMemo(() => ({ ...outer, ...value }), [outer, value])
  return <Ctx.Provider value={merged}>{children}</Ctx.Provider>
}
