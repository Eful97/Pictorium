import { type LogoAnchor } from "@/lib/logo-layout"
import { type QualityAnchor, type SeparateAnchor, type BottomAnchor, type TopBadgeAnchor, type ExtraBadgeAnchor } from "@/lib/badge-anchor"
import type { SearchResult, TMDBImage, Mapping, NetworkLogoPosition, NetworkLogoStyle, PosterShape } from "../types"
import type { SashBucket } from "../badge-priority"
import type { EnrichedAnimeItem } from "../validation"
import type { QualityMarkId } from "../quality-badge-pack"
import type { SeparateRatingsStyle, ExtraBadgeStyle, ExtraBadgeFollowRank, AgeBadgeStyle, AwardBadgeMode, BadgeFont, QualityGroupLayout } from "../badge-styles"
import type { PosterLayout, PosterFreshScope, PosterOtherLayout } from "../types"
import type { LandscapeBlurState } from "../contexts/PosterEditorContext"
import type { LandscapeServerDefaults } from "../server-defaults"
import { type MappingShapeLandKey } from "../visual-presets"

export interface PosterSaveDeps {
  selected: SearchResult | null
  previewPoster: TMDBImage | null
  selectedLogo: TMDBImage | null
  setSelectedLogo: (logo: TMDBImage | null) => void
  /**
   * Provenienza della selezione logo (`logoAutoSelected` dell'editor): i rami
   * automatici (ingresso in landscape, base clean, refresh lingua) marcano
   * true, la scelta manuale false. Opzionale per i chiamanti legacy/test che
   * non la conoscono (nessuna marcatura = scelta esplicita).
   */
  setLogoAutoSelected?: (v: boolean) => void
  /**
   * Provenienza del logo LIVE (`logoAutoSelected`, sola lettura). Resta true
   * anche quando il logo automatico viene ritirato tornando in Verticale su
   * una base col titolo cotto: il ritiro è una scelta di PREVIEW, non un "no
   * logo" esplicito. Il save usa questo segnale per conservare il `logoPath`
   * salvato invece di azzerarlo (perdita silenziosa al cambio formato).
   * Opzionale: assente = nessuna conservazione (comportamento legacy/test).
   */
  logoAutoSelected?: boolean
  setPreviewPoster: (poster: TMDBImage | null) => void
  setPreviewId: (id: string | null) => void
  posters: TMDBImage[]
  metaInfo: { genres: { id: number; name: string }[]; voteAverage: number; type?: string; status?: string; release_date?: string; first_air_date?: string; last_air_date?: string; next_episode_to_air?: { air_date: string; season_number?: number; episode_number?: number } | null; number_of_seasons?: number; number_of_episodes?: number; awards?: string[]; nominations?: string[]; studios?: string[]; director?: string | null; keywords?: string[]; imdb_id?: string | null; wikidata_id?: string | null; networksDetailed?: { name: string; logo_path: string | null; origin_country?: string }[]; productionCompaniesDetailed?: { name: string; logo_path: string | null; origin_country?: string }[] }
  /** IMDb Top 250 membership for the selected content. */
  imdbTop250?: boolean
  trendRank: number | null
  mdblistAnimeList: EnrichedAnimeItem[]
  mappingsMap: Map<string, Mapping>
  loadMappings: () => Promise<void>
  logoScale: number
  logoOffsetX: number
  logoOffsetY: number
  selectedBackdrop: TMDBImage | null
  setSelectedBackdrop: (d: TMDBImage | null) => void
  backdropScale: number
  backdropOffsetX: number
  backdropOffsetY: number
  setBackdropScale: (v: number) => void
  setBackdropOffsetX: (v: number) => void
  setBackdropOffsetY: (v: number) => void
  globalBadges: boolean
  rankingBadges: boolean
  badgeGenre: boolean
  badgeYear: boolean
  badgeRating: boolean
  badgeQuality: boolean
  /** Badge età per-titolo in editing (congelato al save; assente = default effettivi, mai migrato). */
  ageBadge?: boolean
  /** Paese classificazione età per-titolo in editing (fail-closed al render). */
  ageCountry?: string
  /** Stile pill età per-titolo in editing ("standard" = resa storica). */
  ageBadgeStyle?: AgeBadgeStyle
  /** Modalità top-badge premi per-titolo in editing ("badge" = resa storica). */
  awardBadgeStyle?: AwardBadgeMode
  customRatings: boolean
  /** Fonti del voto medio ★ per-titolo (congelate al save come gli altri badge). */
  ratingSources: string[]
  titleRatingsMax?: number | null
  /** Colonna rating separati per-titolo (congelata al save). */
  separateRatings: boolean
  /** Layout dei rating separati per-titolo (congelato al save, default "column"). */
  separateRatingsStyle: SeparateRatingsStyle
  /**
   * Cornice stagionale per-titolo in editing (flat unico, entrambe le
   * forme): null = Automatico (assente nel payload = segue la lista),
   * "none"/temi = congelati al save. Condiviso tra i formati (mai profilo
   * landscape, mai backfill per-formato).
   */
  seasonalTheme?: import("../seasonal-theme").SeasonalThemeChoice | null
  customBadge: string | null
  badgeStyle: string
  rankingBadgeStyle: string
  /** Standalone extra-badge style per-titolo (congelato al save; null = legacy eredita, "follow-rank" = own-rank esplicito persistito). */
  extraBadgeStyle: ExtraBadgeStyle | ExtraBadgeFollowRank | string | null
  /** Font dei testi badge per-titolo (congelato al save). */
  badgeFont: string
  /** Stile icone del badge qualità per-titolo (congelato al save). */
  qualityBadgeStyle: string
  /** Layout del gruppo qualità per-titolo ("stacked" = colonna storica). */
  qualityGroupLayout?: QualityGroupLayout
  /** Formati A/V abilitati per-titolo (congelati al save). */
  videoFormats?: QualityMarkId[] | null
  defaultBadgeStyle: string
  defaultRankingBadgeStyle: string
  defaultExtraBadgeStyle: ExtraBadgeStyle | ExtraBadgeFollowRank | string | null
  /** Flat style defaults for the save independence boundary (chain-correct
   *  backfill when a legacy flat is inherit-null/absent). All optional:
   *  absent = legacy factory/skip fallback (never the edited live value). */
  defaultGlobalBadges?: boolean
  defaultRankingBadges?: boolean
  defaultBadgeGenre?: boolean
  defaultBadgeYear?: boolean
  defaultBadgeRating?: boolean
  defaultBadgeQuality?: boolean
  /** Provenance default per-titolo per il boundary di indipendenza (vedi sopra). */
  defaultAgeBadge?: boolean
  defaultAgeCountry?: string
  defaultAgeBadgeStyle?: AgeBadgeStyle
  defaultAwardBadgeStyle?: AwardBadgeMode
  defaultCustomRatings?: boolean
  defaultSeparateRatings?: boolean
  defaultBadgeFont?: string
  defaultQualityBadgeStyle?: string
  /** Layout gruppo qualità di default (provenance per il boundary di indipendenza). */
  defaultQualityGroupLayout?: QualityGroupLayout
  defaultVideoFormats?: QualityMarkId[] | null
  defaultNetworkLogo?: boolean
  defaultNetworkLogoPosition?: NetworkLogoPosition
  defaultNetworkLogoStyle?: NetworkLogoStyle
  defaultLogoAnchor?: LogoAnchor
  defaultQualityAnchor?: QualityAnchor
  defaultSeparateAnchor?: SeparateAnchor
  defaultTopBadgeAnchor?: TopBadgeAnchor
  defaultExtraBadgeAnchor?: ExtraBadgeAnchor
  defaultBottomAnchor?: BottomAnchor
  defaultRibbonEnabled?: boolean
  blurEnabled: boolean
  blurIntensity: number
  blurFade: number
  blurDarkness: number
  /** Profilo sfumatura landscape live (sezione Orizzontale). */
  landscapeBlur: LandscapeBlurState
  /** True se la sezione Orizzontale è stata toccata (guida il save). */
  landscapeBlurDirty: boolean
  /** Default globali logo (flat) e profilo Orizzontale: la scelta logo li
   *  applica quando il mapping non congela valori propri (null = auto/0). */
  defaultLogoScale: number | null
  defaultLogoOffsetX: number | null
  defaultLogoOffsetY: number | null
  landscapeDefaults: LandscapeServerDefaults | null
  tintStrength: number
  /** Ombra lineare superiore 0-100 (solo per-titolo). */
  topShade: number
  /** Altezza ombra superiore 0-100 (% canvas, solo per-titolo). */
  topShadeHeight: number
  gradientHeight: number
  setGradientHeight: (v: number) => void
  setBlurFade: (v: number) => void
  setLandscapeBlur: (patch: Partial<LandscapeBlurState>) => void
  topBadgeScale: number
  topBadgeOffsetX: number
  topBadgeOffsetY: number
  /** Tuning EXTRA superiore per-titolo (congelato al save; null = fallback legacy). */
  extraBadgeScale: number | null
  extraBadgeOffsetX: number | null
  extraBadgeOffsetY: number | null
  genreBadgeScale: number
  qualityBadgeScale: number
  /** Scala % colonna rating separati per-titolo (congelata al save). */
  separateBadgeScale: number
  /** Offset px gruppo rating separati per-titolo (congelati al save). */
  separateBadgeOffsetX: number
  /** Offset px gruppo rating separati per-titolo (congelati al save). */
  separateBadgeOffsetY: number
  /**
   * Per-ITEM corrections del poster in editing (canonical wire form).
   * Congelate al save nel mapping per-titolo (null = automatico).
   */
  badgeItemTransforms?: string | null
  networkLogoScale: number
  genreBadgeOffsetX: number
  genreBadgeOffsetY: number
  qualityBadgeOffsetX: number
  qualityBadgeOffsetY: number
  networkLogoOffsetX: number
  networkLogoOffsetY: number
  rotationPosters: string[]
  /**
   * Editor checkboxes for the portrait rotation languages ("my language" /
   * "original language") + the title's `original_language`. Optional: callers
   * that omit them keep the historical save (flag derived from the pool).
   */
  rotationIncludeNonClean?: boolean
  rotationIncludeOriginal?: boolean
  titleOrigLang?: string | null
  autoRotateClean: boolean
  /**
   * Per-title rotation override provenance: boolean = explicit (persisted),
   * null/undefined = inherit the space default (field omitted from the save,
   * so the global toggle keeps governing this title). Defaults to the legacy
   * behavior (explicit) for every existing caller/test.
   */
  autoRotateCleanOverride?: boolean | null
  defaultAutoRotateClean: boolean
  excludedPosters: string[]
  rotationBackdrops: string[]
  autoRotateBackdrop: boolean
  /**
   * Provenienza dell'override landscape: boolean = esplicito (persistito),
   * null/undefined = eredita il default di spazio (campo omesso dal save).
   * Come il portrait: `undefined` legacy mantiene il comportamento storico.
   */
  autoRotateBackdropOverride?: boolean | null
  defaultAutoRotateBackdrop: boolean
  excludedBackdrops: string[]
  backdrops: TMDBImage[]
  accentColor: string | null
  /** Auto-rilevato: se coincide con accentColor, il mapping non congela alcun override. */
  autoAccentColor?: string | null
  accentColorTop?: string | null
  logoDisabled: boolean
  setLogoDisabled: (v: boolean) => void
  /**
   * Text-as-logo dell'editor: testo digitato + font del bundle (enum badge).
   * Vuoto = nessun logo; non vuoto = il testo è la sorgente logo e il logo
   * immagine non viene salvato (una sola sorgente).
   */
  logoText?: string
  logoFont?: BadgeFont
  /** Rimozione logo: azzera anche il wordmark (è un logo, non styling). */
  setLogoText?: (v: string) => void
  setLogoFont?: (v: BadgeFont) => void
  /**
   * Base portrait congelata (`portraitBackdropPath`): path del backdrop da cui
   * il renderer ricava il crop 2:3 della base. Non-null SOLO quando l'editor è
   * in base auto (titolo senza poster clean, clean abilitati, nessun tile
   * scelto in griglia); null = base = poster salvato.
   */
  portraitBaseBackdropPath?: string | null
  /**
   * Logo che il server compone sulla base auto (stessa selezione condivisa
   * `selectBestLogo`): congelato al save insieme alla base, altrimenti il crop
   * salvato resterebbe un'immagine senza titolo su Stremio.
   */
  portraitBaseLogoPath?: string | null
  setLogoScale: (v: number, opts?: { auto?: boolean }) => void
  /**
   * Provenance scala titolo (correzione c1): false/assente = auto (il save
   * scrive null così il poster resta auto al rank-change; mai 100 baked sui
   * fallback Standard). True = esplicito (congelato, anche 75/100/150/200).
   */
  logoScaleExplicit?: boolean
  setLogoOffsetX: (v: number) => void
  setLogoOffsetY: (v: number) => void
  networkLogo: boolean
  /** Ancoraggio orizzontale del logo network per-titolo (congelato al save). */
  networkLogoPosition: NetworkLogoPosition
  networkLogoStyle: NetworkLogoStyle
  logoAnchor: LogoAnchor
  qualityAnchor: QualityAnchor
  qualityFrame: string | null
  networkFrame: string | null
  separateFrame: string | null
  logoFrame: string | null
  rankFrame: string | null
  extraFrame: string | null
  genreFrame: string | null
  /** `sepanc` (opzionale: i chiamanti senza colonna separati lo omettono = auto). */
  separateAnchor?: SeparateAnchor
  topBadgeAnchor: TopBadgeAnchor
  extraBadgeAnchor: ExtraBadgeAnchor
  bottomAnchor: BottomAnchor
  /** Il network segue il titolo per-titolo (congelato al save, per-shape). */
  networkLogoFollowTitle: boolean
  /** Nastro stile Netflix all'angolo per-titolo (congelato al save). */
  ribbonEnabled: boolean
  lang: string
  /** Ordine sash dai default editor (stesso del render, o il salvataggio congela un badge diverso). */
  defaultSashOrder?: readonly SashBucket[] | null
  episodeGroupId?: string | null
  /**
   * Per-episode still overrides (`S:E` → TMDB path) chosen in the picker.
   * Persisted on the title mapping; absent/empty = raw episode stills.
   */
  episodeThumbnailStills?: Record<string, string> | null
  /**
   * Per-title daily still rotation override (`rotate`): explicit true/false,
   * null = inherit the space default. Persisted on the title mapping.
   */
  thumbnailRotationOverride?: boolean | null
  /** Formato canvas in editing (congelato per-titolo al save). */
  posterShape: PosterShape
  /** Graphical poster layout in editing (congelato per-titolo al save, per-shape). */
  posterLayout: PosterLayout
  /** Fresh apply scope in editing (congelato per-titolo al save, per-shape). */
  posterFreshScope: PosterFreshScope
  posterLayoutOthers: PosterOtherLayout
}

export interface SaveConfigOverrides {
  excludedPosters?: string[]
  rotationPosters?: string[]
  excludedBackdrops?: string[]
  rotationBackdrops?: string[]
  previewPoster?: TMDBImage
  selectedBackdrop?: TMDBImage | null
  silent?: boolean
  /**
   * Staged style values of the shape NOT in editing (EditView shape stash,
   * newer than the saved mapping): portrait values for a landscape save,
   * landscape values for a portrait save. MAPPING_SHAPE_LAND_KEYS are
   * consumed by the tuning/style boundary; the per-shape logo identity keys
   * (logoDisabled/logoPath/logoText/logoFont) travel verbatim so a staged
   * logo of the other shape is never dropped nor leaked. Absent = no staged
   * edits (boundary from the saved mapping). Enables both-shape edits before
   * a single save without leaking either look into the other.
   */
  otherShapeStash?: Partial<Record<MappingShapeLandKey | "logoDisabled" | "logoPath" | "logoText" | "logoFont", unknown>> | null
}

/**
 * Thumbnail-only write payload (`PATCH /api/mappings/<type>:<id>`): exactly the
 * per-title episode-thumbnail keys. Poster fields are never part of this
 * payload, by contract.
 */
export interface ThumbnailSettingsWrite {
  episodeThumbnailStills?: Record<string, string> | null
  thumbnailRotation?: boolean | null
}
