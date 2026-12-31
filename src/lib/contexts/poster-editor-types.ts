// Contract of the poster editor context: the value shape and the exported
// editor types. Split out of PosterEditorContext.tsx (no behavior change);
// PosterEditorContext re-exports everything here, so imports stay stable.
import type { GenreSeparator, GenreStarTone } from "../badge-svg/genre-basic"

import { type LogoAnchor } from "@/lib/logo-layout"
import { type QualityAnchor, type SeparateAnchor, type BottomAnchor, type TopBadgeAnchor, type ExtraBadgeAnchor } from "@/lib/badge-anchor"
import type { TMDBImage, NetworkLogoPosition, NetworkLogoStyle, PosterLayout, PosterFreshScope, PosterOtherLayout, PosterShape, ShapeDraft } from "@/lib/types"
import { type DefaultSyncStatus, type DefaultsState, type StagedSaveResult } from "@/lib/useDefaults"
import type { LandscapeServerDefaults } from "@/lib/server-defaults"
import { type BadgeFrameFamily, type FrameLayout } from "@/lib/badge-frame"
import type { DateFormat } from "@/lib/release-badge"
import type { BadgeStyle, RankingBadgeStyle, ExtraBadgeStyle, ExtraBadgeFollowRank, QualityBadgeStyle, QualityGroupLayout, BadgeFont, SeparateRatingsStyle } from "@/lib/badge-styles"
import type { AgeBadgeStyle, AwardBadgeMode, SeparateBottomColor } from "@/lib/badge-styles"
import type { SashBucket } from "@/lib/badge-priority"
import { type SeasonalThemeChoice } from "@/lib/seasonal-theme"
import type { QualityMarkId } from "@/lib/quality-badge-pack"
import type { VisualPresetValues } from "@/lib/visual-presets"
import { type ShapeDraftShape } from "@/lib/shape-draft"
import type { ImageQuality, ThumbnailQuality } from "@/lib/image-quality"
import type { ActivePresetBaseline, ActivePresetMeta } from "@/lib/active-preset-baseline"


/**
 * PosterEditorCtx — possiede il proprio stato di editing (badge defaults,
 * posizionamento logo/backdrop, rotazione, esclusioni).
 * È il SINGLE SOURCE OF TRUTH per tutti i campi editor.
 *
 * I consumer che usano SOLO usePosterEditor() (le pagine dell'editor)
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
export type ThumbnailBadgeStyle = import("@/lib/badge-styles").ThumbnailBadgeStyle

/** Thumbnail badge-stack corner anchor (renderer `anchor` contract). */
export type ThumbnailBadgeAnchor = "tl" | "tr" | "bl" | "br"

/** Thumbnail ★ vote source (mirrors the renderer `source` contract; default IMDb). */
export type ThumbnailVoteSource = "imdb" | "tmdb" | "both" | "seriesgraph"

/** Filler banner layout (mirrors the renderer `fillStyle` contract; default corner). */
export type ThumbnailFillerStyle = "corner" | "strip" | "notch"

/** Whole-thumbnail layout (`tlayout`; default `standard`). */
export type ThumbnailLayout = import("@/lib/badge-styles").ThumbnailLayout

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
  /** Salta Animation nella selezione del genere mostrato (default OFF). */
  badgeSkipAnimationGenre: boolean
  setBadgeSkipAnimationGenre: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Mostra un secondo genere nella riga del badge (default OFF). */
  badgeSecondGenre: boolean
  setBadgeSecondGenre: (v: boolean | ((prev: boolean) => boolean)) => void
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
  titleRatingsMax: number | null
  setTitleRatingsMax: (v: number | null | ((prev: number | null) => number | null)) => void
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
  posterLayoutOthers: PosterOtherLayout
  setPosterLayoutOthers: (v: PosterOtherLayout | ((prev: PosterOtherLayout) => PosterOtherLayout)) => void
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
  networkLogoStyle: NetworkLogoStyle
  logoAnchor: LogoAnchor
  qualityAnchor: QualityAnchor
  /** Cornice qualità permille (portrait): "x,y,w,h", "0" = none, null = eredita. */
  qualityFrame: string | null
  /** Cornice network permille (shape aperta): "x,y,w,h", "0" = none, null = eredita. */
  networkFrame: string | null
  /** Cornice rating separati permille (shape aperta, solo Standard). */
  separateFrame: string | null
  logoFrame: string | null
  rankFrame: string | null
  extraFrame: string | null
  genreFrame: string | null
  separateAnchor: SeparateAnchor
  topBadgeAnchor: TopBadgeAnchor
  extraBadgeAnchor: ExtraBadgeAnchor
  bottomAnchor: BottomAnchor
  setNetworkLogoPosition: (v: NetworkLogoPosition | ((prev: NetworkLogoPosition) => NetworkLogoPosition)) => void
  setNetworkLogoStyle: (v: NetworkLogoStyle | ((prev: NetworkLogoStyle) => NetworkLogoStyle)) => void
  setLogoAnchor: (v: LogoAnchor | ((prev: LogoAnchor) => LogoAnchor)) => void
  setQualityAnchor: (v: QualityAnchor | ((prev: QualityAnchor) => QualityAnchor)) => void
  /** Bozza per-title di una famiglia cornice (chiave = BADGE_FRAME_REGISTRY[family].key). */
  setFrame: (family: BadgeFrameFamily, v: string | null) => void
  /** Cornice qualità globale (defaults surface); la bozza per-title resta `qualityFrame`. */
  defaultQualityFrame: string | null
  defaultNetworkFrame: string | null
  defaultSeparateFrame: string | null
  defaultLogoFrame: string | null
  defaultRankFrame: string | null
  defaultExtraFrame: string | null
  defaultGenreFrame: string | null
  /** Cornici globali landscape (flat `default<Family>FrameLandscape`). */
  defaultNetworkFrameLandscape: string | null
  defaultQualityFrameLandscape: string | null
  defaultSeparateFrameLandscape: string | null
  defaultLogoFrameLandscape: string | null
  defaultRankFrameLandscape: string | null
  defaultExtraFrameLandscape: string | null
  defaultGenreFrameLandscape: string | null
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
  defaultPlotSource: "tmdb" | "tvdb" | "imdb"
  setDefaultPlotSource: (v: "tmdb" | "tvdb" | "imdb" | ((prev: "tmdb" | "tvdb" | "imdb") => "tmdb" | "tvdb" | "imdb")) => void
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
  defaultThumbnailLayout: ThumbnailLayout
  setDefaultThumbnailLayout: (v: ThumbnailLayout | ((prev: ThumbnailLayout) => ThumbnailLayout)) => void
  defaultThumbnailStackFrame: string | null
  setDefaultThumbnailStackFrame: (v: string | null | ((prev: string | null) => string | null)) => void
  defaultThumbnailFillerFrame: string | null
  setDefaultThumbnailFillerFrame: (v: string | null | ((prev: string | null) => string | null)) => void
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
  /** Fallback-layout geometry profile (`fbg`, canonical wire form). Null = fallback follows ranked. */
  defaultFallbackGeometry: string | null
  setDefaultFallbackGeometry: (v: string | null | ((prev: string | null) => string | null)) => void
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
  defaultBadgeSkipAnimationGenre: boolean
  setDefaultBadgeSkipAnimationGenre: (v: boolean | ((prev: boolean) => boolean)) => void
  defaultBadgeSecondGenre: boolean
  setDefaultBadgeSecondGenre: (v: boolean | ((prev: boolean) => boolean)) => void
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
  defaultPosterLayoutOthers: PosterOtherLayout
  setDefaultPosterLayoutOthers: (v: PosterOtherLayout | ((prev: PosterOtherLayout) => PosterOtherLayout)) => void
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
  defaultPreRegion2: string | null
  setDefaultPreRegion2: (v: string | null) => void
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
  defaultDisableCleanBackdrops: boolean
  setDefaultDisableCleanBackdrops: (v: boolean | ((prev: boolean) => boolean)) => void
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
  /** Separatore badge genere/voto/anno (default `auto` = resa storica per stile). */
  defaultGenreSeparator: GenreSeparator
  defaultGenreStarTone: GenreStarTone
  setDefaultGenreSeparator: (v: GenreSeparator | ((prev: GenreSeparator) => GenreSeparator)) => void
  setDefaultGenreStarTone: (v: GenreStarTone | ((prev: GenreStarTone) => GenreStarTone)) => void
  /** Maiuscolo badge sopra (extra, ranking/nastro, caption premi) (default OFF). */
  defaultUppercaseTop: boolean
  defaultSeparateNativeScale: boolean
  defaultSeparateRatingsMax: number
  defaultShowVoteCounts: boolean
  setDefaultUppercaseTop: (v: boolean | ((prev: boolean) => boolean)) => void
  setDefaultSeparateNativeScale: (v: boolean | ((prev: boolean) => boolean)) => void
  setDefaultSeparateRatingsMax: (v: number | ((prev: number) => number)) => void
  setDefaultShowVoteCounts: (v: boolean | ((prev: boolean) => boolean)) => void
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
  defaultNetworkLogoStyle: NetworkLogoStyle
  defaultLogoAnchor: LogoAnchor
  defaultQualityAnchor: QualityAnchor
  defaultSeparateAnchor: SeparateAnchor
  defaultTopBadgeAnchor: TopBadgeAnchor
  defaultExtraBadgeAnchor: ExtraBadgeAnchor
  defaultBottomAnchor: BottomAnchor
  setDefaultNetworkLogoPosition: (v: NetworkLogoPosition | ((prev: NetworkLogoPosition) => NetworkLogoPosition)) => void
  setDefaultNetworkLogoStyle: (v: NetworkLogoStyle | ((prev: NetworkLogoStyle) => NetworkLogoStyle)) => void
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
  defaultPreEffects: string
  setDefaultPreEffects: (v: string | ((prev: string) => string)) => void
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
  /** Language of the title artwork on posters (default `auto` = follows `lang`). */
  defaultTitleLang: string
  setDefaultTitleLang: (v: string | ((prev: string) => string)) => void
  /** Formato data badge "in uscita" (default `locale` = segue la lingua). */
  defaultDateFormat: DateFormat
  setDefaultDateFormat: (v: DateFormat | ((prev: DateFormat) => DateFormat)) => void
  /** Qualità immagini per forma (solo istanze private con l'opzione abilitata). */
  defaultImageQualityPortrait: ImageQuality
  setDefaultImageQualityPortrait: (v: ImageQuality) => void
  defaultImageQualityLandscape: ImageQuality
  setDefaultImageQualityLandscape: (v: ImageQuality) => void
  defaultImageQualityThumbnail: ThumbnailQuality
  setDefaultImageQualityThumbnail: (v: ThumbnailQuality) => void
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
  /** Ombra portata sotto al logo titolo (Impostazioni, default acceso). */
  defaultLogoShadow: boolean
  setDefaultLogoShadow: (v: boolean | ((prev: boolean) => boolean)) => void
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
   * overrode it (the save persists the boolean), false = untouched (the
   * save omits the field and the saved title does not rotate).
   */
  autoRotateCleanExplicit: boolean
  /** Explicit per-poster ON/OFF: sets the effective value and marks it as an override. */
  setAutoRotateCleanOverride: (v: boolean) => void
  /**
   * Hydration/reset helper: sets effective value + provenance together.
   * Opening a saved title passes `explicit = mapping.autoRotateClean != null`;
   * a brand-new title passes `explicit = false`.
   */
  setAutoRotateCleanState: (value: boolean, explicit: boolean) => void
  excludedPosters: string[]
  setExcludedPosters: (v: string[] | ((prev: string[]) => string[])) => void
  /** Rotazione 24h sfondi landscape (mirror verticale, stato per-titolo). */
  rotationBackdrops: string[]
  setRotationBackdrops: (v: string[] | ((prev: string[]) => string[])) => void
  autoRotateBackdrop: boolean
  setAutoRotateBackdrop: (v: boolean | ((prev: boolean) => boolean)) => void
  /** Provenienza: true = scelta per-titolo, false = mai toccata (fermo). */
  autoRotateBackdropExplicit: boolean
  setAutoRotateBackdropState: (value: boolean, explicit: boolean) => void
  setAutoRotateBackdropOverride: (v: boolean) => void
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
