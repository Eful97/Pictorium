import type { BadgeGeometryFields } from "./badge-geometry-params"
import fs from "node:fs/promises"
import type { SeparateBottomColor } from "@/lib/badge-styles"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { DATA_DIR } from "@/lib/data-dir"
import { createLogger } from "@/lib/logger"
import { setAsideCorruptFile, StorageReadError } from "@/lib/storage-read-error"
import type { BadgeStyle, RankingBadgeStyle, QualityBadgeStyle, BadgeFont, SeparateRatingsStyle, ExtraBadgeStyle, ExtraBadgeFollowRank, AgeBadgeStyle, AwardBadgeMode } from "@/lib/badge-styles"
import type { StreamQuality } from "@/lib/quality-tiers"
import type { SashBucket } from "@/lib/badge-priority"
import type { QualityMarkId } from "@/lib/quality-badge-pack"
import { isQualityMarkId } from "@/lib/quality-badge-pack"
import { isBadgeStyle, isRankingBadgeStyle, isQualityBadgeStyle, isBadgeFont, isAwardBadgeMode, type QualityGroupLayout, type ThumbnailLayout } from "@/lib/badge-styles"
import type { DateFormat } from "@/lib/release-badge"
import type { ImageQuality, ThumbnailQuality } from "@/lib/image-quality"
import type { RetiredBadgeFamilyBindings } from "@/lib/types"
import { FRAME_KEYS, LAND_FRAME_KEYS, VARIANT_FRAME_KEYS, type FrameFields, type LandFrameFields, type VariantFrameFields } from "@/lib/badge-frame"
import { normalizeRegion } from "@/lib/regions"
import { envWithFallback } from "@/lib/env-compat"
import { atomicWriteFile } from "@/lib/atomic-write"
import { getKv, getStorageMode } from "@/lib/kv"
import { getCatalogEpoch } from "@/lib/catalog-epoch"

const log = createLogger("server-defaults")

/**
 * Landscape render defaults: same tunable fields as portrait plus the shared
 * visuals that may diverge per shape (styles, toggles, sash priority, A/V
 * formats, network placement, pre-release, ribbon, age certification).
 * Always shared, never per shape: vote sources (`ratingSources`), Top 20
 * source, region, date format, API keys/catalogs, logo fit and rotations
 * (already split elsewhere).
 * Absent keys follow portrait flats; explicit `false`/`[]`/`0` win over
 * flats, `null` counts as absent (logo scale/offset keep their own
 * null-means-auto/zero contract below).
 */
export interface LandscapeServerDefaults extends BadgeGeometryFields<number, number | null> {
  gradientHeight?: number
  blurEnabled?: boolean
  blurIntensity?: number
  blurFade?: number
  blurDarkness?: number
  tintStrength?: number
  topShade?: number
  /**
   * Altezza dell'ombra superiore in % del canvas 0-100 (default 25 = look
   * storico). Profilo `landscape` sopra per la forma orizzontale.
   */
  topShadeHeight?: number
  /** Scala % logo film (null = auto-fit per aspect, come senza default). */
  logoScale?: number | null
  /** Offset px logo film (null = 0). */
  logoOffsetX?: number | null
  logoOffsetY?: number | null
  /** Layout dei rating separati (default "column" = colonna destra storica). */
  /** Per-ITEM corrections (single rating pill / single quality-AV mark), canonical wire form. Null/absent = automatic layout. */
  badgeItemTransforms?: string | null
  /** Fallback-layout geometry profile (`fbg`, canonical wire form). Null/absent = fallback layout inherits the ranked geometry. */
  fallbackGeometry?: string | null
  separateRatingsStyle?: SeparateRatingsStyle
  /** Il network segue il titolo (default true). False = fisso con nox/noy per-shape. Null/assente = eredita. */
  networkLogoFollowTitle?: boolean | null
  /** Genre/rating badge style ("shadow" historic default). */
  badgeStyle?: BadgeStyle
  /** Rank badge style ("default" = auto-detect). */
  rankingBadgeStyle?: RankingBadgeStyle
  /** Standalone extra-badge style (absent/null = inherit the flat; "follow-rank" = explicit own-rank). */
  extraBadgeStyle?: ExtraBadgeStyle | ExtraBadgeFollowRank | null
  /** Badge text font ("inter" historic default). */
  badgeFont?: BadgeFont | null
  /** Quality badge icon style (standard = text pill). */
  qualityBadgeStyle?: QualityBadgeStyle | null
  /** Enabled quality marks (built-in A/V formats + pack marks). */
  videoFormats?: QualityMarkId[] | null
  globalBadges?: boolean
  rankingBadges?: boolean
  badgeGenre?: boolean
  badgeYear?: boolean
  badgeGenreShort?: boolean
  /** Salta Animation (id 16) nella selezione del genere mostrato (default OFF). */
  badgeSkipAnimationGenre?: boolean
  /** Mostra un secondo genere nella riga del badge (default OFF). */
  badgeSecondGenre?: boolean
  badgeRating?: boolean
  badgeQuality?: boolean
  /**
   * Badge età testuale per-shape (default OFF = flat portrait).
   * Assente/null = segue il flat portrait; `false` esplicito vince sul flat
   * (un portrait ON non attiva mai un landscape mai configurato).
   */
  ageBadge?: boolean | null
  /**
   * Paese della classificazione età per-shape (default = flat portrait, a sua
   * volta "IT"). Assente/null/invalido = segue il flat; mai auto-cambiato con
   * lingua UI o regione streaming.
   */
  ageCountry?: string | null
  /**
   * Stile della pill di classificazione per età per-shape (default = flat
   * portrait, a sua volta "standard" = resa storica). Assente/null/invalido =
   * segue il flat (fail-closed, mai spazzatura nel render).
   */
  ageBadgeStyle?: AgeBadgeStyle | null
  /** Modalità del top-badge premi (default = flat, a sua volta "badge"). */
  awardBadgeStyle?: AwardBadgeMode | null
  /** Minimum streaming quality tier (SD < HD < FHD < 4K). */
  minQuality?: StreamQuality
  /** Custom rating provider row (display). */
  customRatings?: boolean
  /** Separate ratings column (replaces the ★ average). */
  separateRatings?: boolean
  networkLogo?: boolean
  /** Network logo placement ("auto" = dynamic mirror, "top" = ribbon-side corner). */
  networkLogoPosition?: import("@/lib/types").NetworkLogoPosition
  networkLogoStyle?: import("@/lib/types").NetworkLogoStyle
  /** Overflow badge Auto per forma (assente = segue il flat, che vale "move"). */
  badgeOverflow?: "move" | "hide"
  /** Icone "Dove guardare" per forma, 1..6 (assente = segue il flat). */
  watchProvidersMax?: number
  /** Paese "Dove guardare" per forma: "" = paese del poster, assente = segue il flat. */
  watchRegion?: string
  logoAnchor?: import("@/lib/types").LogoAnchor
  qualityAnchor?: import("@/lib/types").QualityAnchor
  separateAnchor?: import("@/lib/types").SeparateAnchor
  topBadgeAnchor?: import("@/lib/types").TopBadgeAnchor
  extraBadgeAnchor?: import("@/lib/types").ExtraBadgeAnchor
  bottomAnchor?: import("@/lib/types").BottomAnchor
  /**
   * Logo-block alignment override ("left"/"center"); absent/null = follow the
   * flat (flat null = per-shape auto: portrait "center", landscape "left").
   * Task 3B2: the last global-only visual default with a shape contract.
   */
  logoAlign?: "left" | "center" | null
  /** Pre-digital effect (darken + Coming Soon badge, movies only). */
  preRelease?: boolean
  /** Effetti pre-digitale (`prefx`: sottoinsieme di "bgl" o "0"). Assente = tutti. */
  preEffects?: string
  ribbonSide?: "left" | "right"
  /** Corner Netflix-style ribbon (false = centered rank badge). */
  ribbonEnabled?: boolean
  /** Graphical poster layout ("standard" = historic render, "fresh" = opt-in). Assente/null = segue il flat. */
  posterLayout?: import("@/lib/types").PosterLayout | null
  /** Fresh apply scope ("ranked" = default: solo con rank; "all" = override esplicito). Assente/null = segue il flat. */
  posterFreshScope?: import("@/lib/types").PosterFreshScope | null
  posterLayoutOthers?: import("@/lib/types").PosterOtherLayout | null
  /** Quality group layout ("stacked" = historic column, "row" = horizontal). Assente/null = segue il flat. */
  qualityGroupLayout?: import("@/lib/badge-styles").QualityGroupLayout | null
  /** Enabled sash buckets (canonical order; empty = all off). */
  sashOrder?: SashBucket[]
  /**
   * Retired Badge Lab family map (custom badge library removed): inert
   * stored key, never rendered. Same sparse semantics as before so legacy
   * defaults survive untouched.
   */
  badgePresets?: RetiredBadgeFamilyBindings | null
}

/**
 * Risoluzione pura per-formato — definita nella foglia client-safe
 * `server-defaults-shape.ts` (zero import runtime: `server-defaults.ts`
 * importa `node:fs`/KV e non può stare nel bundle browser). Ri-esportata qui
 * per compatibilità: route, builder URL e test esistenti continuano a
 * importarla da questo modulo.
 */
export { effectiveDefaultsForShape } from "./server-defaults-shape"

export interface ServerDefaults extends BadgeGeometryFields<number, number | null>, FrameFields, LandFrameFields, VariantFrameFields {
  badgeStyle?: BadgeStyle
  rankingBadgeStyle?: RankingBadgeStyle
  /** Standalone extra-badge style (flat-only): absent/null = legacy `rs` fallback; flat "follow-rank" also resolves own-rank. */
  extraBadgeStyle?: ExtraBadgeStyle | ExtraBadgeFollowRank | null
  /** Font dei testi badge ("inter" = resa storica). */
  badgeFont?: BadgeFont | null
  /**
   * Retired Badge Lab family map (custom badge library removed): inert
   * stored key, never rendered. Same sparse semantics as before so legacy
   * defaults survive untouched.
   */
  badgePresets?: RetiredBadgeFamilyBindings | null
  /** Stile icone del badge qualità (standard = pill testuale). */
  qualityBadgeStyle?: QualityBadgeStyle | null
  /** Layout del gruppo qualità ("stacked" = colonna storica, "row" = orizzontale). Assente = stacked. */
  qualityGroupLayout?: QualityGroupLayout | null
  /** Marchi qualità abilitati di default (formati A/V + marchi del pack). */
  videoFormats?: QualityMarkId[] | null
  defaultVideoFormats?: QualityMarkId[] | null
  /** Ombra portata sotto al logo titolo (assente = accesa, false = spenta). Condivisa portrait/landscape. */
  logoShadow?: boolean
  blurEnabled?: boolean
  blurIntensity?: number
  blurFade?: number
  blurDarkness?: number
  /** Intensità tinta di scena 0-100 (default 20). */
  tintStrength?: number
  /** Ombra lineare superiore 0-100 (default 50). */
  topShade?: number
  /**
   * Altezza dell'ombra superiore in % del canvas 0-100 (default 25 = look
   * storico). Flat portrait, profilo `landscape` sopra per la forma
   * orizzontale.
   */
  topShadeHeight?: number
  gradientHeight?: number
  globalBadges?: boolean
  rankingBadges?: boolean
  badgeGenre?: boolean
  badgeYear?: boolean
  badgeGenreShort?: boolean
  /** Salta Animation (id 16) nella selezione del genere mostrato (default OFF). */
  badgeSkipAnimationGenre?: boolean
  /** Mostra un secondo genere nella riga del badge (default OFF). */
  badgeSecondGenre?: boolean
  badgeRating?: boolean
  badgeQuality?: boolean
  /** Badge testuale di classificazione per età (default OFF). Flat portrait:
   *  il profilo `landscape` sopra può divergere per forma (assente = segue). */
  ageBadge?: boolean
  /** Paese della classificazione età (default "IT"). Flat portrait, profilo
   *  `landscape` sopra per la forma orizzontale. Globale rispetto a lingua UI
   *  e regione streaming (mai auto-cambiato). */
  ageCountry?: string
  /** Stile della pill di classificazione per età (default "standard" = resa
   *  storica). Flat portrait come il toggle età (profilo `landscape` sopra
   *  per la forma orizzontale). */
  ageBadgeStyle?: AgeBadgeStyle | null
  /** Modalità del top-badge premi (default "badge" = resa testuale storica).
   *  Flat portrait, profilo `landscape` sopra per la forma orizzontale. */
  awardBadgeStyle?: AwardBadgeMode | null
  /** Soglia minima tier qualità streaming (SD < HD < FHD < 4K): sotto soglia niente badge. Default SD. */
  minQuality?: StreamQuality
  /** Riga rating custom provider (display). Default ON quando il provider è configurato. */
  customRatings?: boolean
  /** Endpoint provider custom rating (UI). Non-segreto; la chiave resta solo env. */
  customRatingEndpoint?: string
  /** Header della chiave provider (UI). Default "X-API-Key". */
  customRatingApiKeyHeader?: string
  /**
   * Fonti del voto medio ★. Assente = default IMDb-only (`DEFAULT_RATING_SOURCES`
   * in `rating-weights.ts`): Cinemeta è il provider primario, il voto TMDB
   * diretto resta un fallback dei caller. Una selezione salvata (anche
   * esplicita tmdb-only) vince sempre: nessuna migrazione in lettura.
   */
  ratingSources?: string[]
  /** Colonna rating separati a destra (sostituisce la media ★). Default OFF. */
  separateRatings?: boolean
  /** Layout dei rating separati (default "column" = colonna destra storica). */
  /** Per-ITEM corrections (single rating pill / single quality-AV mark), canonical wire form. Null/absent = automatic layout. */
  badgeItemTransforms?: string | null
  /** Fallback-layout geometry profile (`fbg`, canonical wire form). Null/absent = fallback layout inherits the ranked geometry. */
  fallbackGeometry?: string | null
  separateRatingsStyle?: SeparateRatingsStyle
  /** Ordine/priorità sash (sottoinsieme ammesso: non listati = spenti). Default = ordine standard. */
  sashOrder?: SashBucket[]
  autoRotateClean?: boolean
  /**
   * Default rotazione poster: include i poster della lingua corrente
   * (false = "Solo clean", comportamento storico). Vale SOLO per i titoli
   * NON mappati (rotazione dinamica 24h): i titoli mappati restano governati
   * dal flag per-titolo `rotationIncludeNonClean`, mai da questo globale.
   * Entra nella cache key perché cambia la base servita ai non mappati.
   */
  defaultRotationIncludeNonClean?: boolean
  defaultRotationIncludeOriginal?: boolean
  /** Rotazione giornaliera backdrop landscape (anche titoli non salvati). Default OFF. */
  defaultAutoRotateBackdrop?: boolean
  /** Esclude i poster clean TMDB dalla selezione automatica (catena lingua -> originale -> primo). Default OFF. */
  disableCleanPosters?: boolean
  /** Prefer TMDB backdrops with printed titles for automatic landscape artwork. */
  disableCleanBackdrops?: boolean
  /**
   * Automatic portrait base fallback: when a title has no clean TMDB poster
   * but has backdrops, the base is a 2:3 cover-crop of a landscape backdrop.
   * Absent/true = current behavior; false = skip only the automatic branch
   * (explicit saved `portraitBackdropPath` / live `pbase` stay honored).
   * Global only, never per-title or per-shape.
   */
  portraitBackdropFallback?: boolean
  /**
   * Automatic title wordmark (title written as the logo) when a title has no
   * TMDB logo and the base is textless. Absent/true = current behavior;
   * false = never compose the automatic wordmark (saved mappings included).
   * Global only, never per-title or per-shape.
   */
  autoWordmark?: boolean
  /**
   * Badge SOTTO (genere · voto · anno, nomi rating custom) in MAIUSCOLO.
   * Assente/false = resa storica (default OFF, byte-identico). Global only,
   * never per-title or per-shape.
   */
  uppercaseBottom?: boolean
  /** Separatore badge genere/voto/anno (assente = `auto`). */
  genreSeparator?: "auto" | "dot" | "bar" | "slash" | "none"
  genreStarTone?: "auto" | "mono" | "gold"
  /** Colore forzato barra/pill rating separati (auto/white/black; assente = auto). Global only. */
  sepColor?: SeparateBottomColor
  /**
   * Badge SOPRA (extra, ranking/nastro, caption premi) in MAIUSCOLO.
   * Assente/false = resa storica (default OFF, byte-identico). Global only.
   * Il logo testuale NON è coperto: è testo scelto dall'utente.
   */
  uppercaseTop?: boolean
  separateNativeScale?: boolean
  showVoteCounts?: boolean
  separateRatingsMax?: number
  defaultLogoFitEnabled?: boolean
  /** Fit logo per-shape (toggle UI Impostazioni): vince sul legacy qui sopra.
   *  Già accettati dallo schema PUT e persistiti — mancava solo il tipo. */
  defaultPortraitFitEnabled?: boolean
  defaultLandscapeFitEnabled?: boolean
  networkLogo?: boolean
  /** Posizione del logo network ("auto" = specchio dinamico, "top" = angolo alto lato nastro). */
  networkLogoPosition?: import("@/lib/types").NetworkLogoPosition
  networkLogoStyle?: import("@/lib/types").NetworkLogoStyle
  logoAnchor?: import("@/lib/types").LogoAnchor
  qualityAnchor?: import("@/lib/types").QualityAnchor
  separateAnchor?: import("@/lib/types").SeparateAnchor
  topBadgeAnchor?: import("@/lib/types").TopBadgeAnchor
  extraBadgeAnchor?: import("@/lib/types").ExtraBadgeAnchor
  bottomAnchor?: import("@/lib/types").BottomAnchor
  /** Scala % logo film (null = auto-fit per aspect, comportamento storico). */
  logoScale?: number | null
  /** Offset px logo film (null = 0). */
  logoOffsetX?: number | null
  logoOffsetY?: number | null
  /** Il network segue il titolo (default true). False = fisso con nox/noy per-shape. Null/assente = eredita. */
  networkLogoFollowTitle?: boolean | null
  /** Effetto pre-digitale (darken + badge Coming Soon, solo film). Default OFF. */
  preRelease?: boolean
  /** Effetti pre-digitale (`prefx`: sottoinsieme di "bgl" o "0"). Assente = tutti. */
  preEffects?: string
  /** Paese secondario del rilevamento pre-digitale (`pr2`): digitale in uno dei due = già disponibile. */
  preRegion2?: string
  ribbonSide?: "left" | "right"
  /** Nastro stile Netflix all'angolo (false = badge classifica centrato). Default ON. */
  ribbonEnabled?: boolean
  /** Formato canvas globale: "landscape" = 16:9 da backdrop TMDB. Default portrait. */
  posterShape?: import("@/lib/types").PosterShape
  /** Graphical poster layout globale ("standard" = resa storica, "fresh" = opt-in). Default standard. */
  posterLayout?: import("@/lib/types").PosterLayout
  /** Fresh apply scope globale ("ranked" = default: solo con rank; "all" = override esplicito). */
  posterFreshScope?: import("@/lib/types").PosterFreshScope
  posterLayoutOthers?: import("@/lib/types").PosterOtherLayout
  /** Allineamento blocco logo/metadati (null = default di formato: portrait
   *  "center", landscape "left"). Flat portrait E fallback per il profilo
   *  `landscape` assente/nullo. */
  logoAlign?: "left" | "center" | null
  episodeMetadataSource?: "tmdb" | "tvdb"
  /** Fonte della trama del titolo in `/meta` (assente = TMDB). */
  plotSource?: "tmdb" | "tvdb" | "imdb"
  /**
   * Episode thumbnails composed by `/api/thumbnail` (rating pills baked into
   * the still) instead of the raw TMDB w500 stills. Flat/shared (no landscape
   * profile: it is a `/meta` setting, not a poster render parameter).
   * Absent/false = default OFF: the raw stills and the `/meta` bodies stay
   * byte-identical to the pre-feature contract.
   */
  episodeThumbnails?: boolean
  /**
   * Miniature (episode thumbnail) visual choices, persisted so the `/meta`
   * composited URLs match the settings preview exactly (WYSIWYG). All
   * flat/shared and meta-only (they never reach the poster renderer): the
   * defaults below are the renderer's own defaults, so absent storage keeps
   * the historical pill/top-right/no-blur/IMDb look. Bounds are enforced at
   * every read (unknown values fail closed to the defaults).
   */
  /** Vote-badge style (`bstyle`): pill | bordo | vetro | shadow | minimal | ink | colored | tinta | sfumato | split | editoriale | credits | branded | naked | score | circle (lista unica: `THUMBNAIL_BADGE_STYLES`). `circle` is the round variant of `score` (same bucket colour + score, no logo); legacy `dot` is normalized to `circle`. Default `pill`. */
  thumbnailBadgeStyle?: import("./badge-styles").ThumbnailBadgeStyle
  /** Badge-stack corner (`anchor`): tl | tr | bl | br. Default `tr`. */
  thumbnailAnchor?: "tl" | "tr" | "bl" | "br"
  /** Horizontal px offset from the anchor (`ox`, -2000..2000). Default 0. */
  thumbnailOffsetX?: number
  /** Vertical px offset from the anchor (`oy`, -2000..2000). Default 0. */
  thumbnailOffsetY?: number
  /** Badge-stack scale percent (`bscale`, 10..200). Default 100. */
  thumbnailBadgeScale?: number
  /** Spoiler blur (`blur`): default false (no blur, byte-identical still). */
  thumbnailBlur?: boolean
  /** ★ episode vote source (`source`): imdb | tmdb. Default `imdb`. */
  thumbnailVoteSource?: "imdb" | "tmdb" | "both" | "seriesgraph"
  /**
   * Daily episode-thumbnail still rotation (`rotate`). Meta-only flat flag:
   * absent/false = fixed `?still` (byte-identical historical thumbnail), true =
   * /meta emits `rotate=1` and the compositor rotates on the 02:00 UTC day
   * bucket. Flat/shared (no landscape profile, never a poster render param).
   */
  thumbnailRotation?: boolean
  /**
   * Anime filler classification banner (`fill=canon|filler|mixed`) on composed
   * episode thumbnails. Meta-only flat flag: absent/false = no banner param and
   * byte-identical compositor URLs; true = /meta appends the language-neutral
   * code for titles/episodes known to the bundled snapshot and only on standard
   * TMDB ordering. Labels are localized by the display layer, never persisted.
   */
  thumbnailFillerBadge?: boolean
  /**
   * Layout of the anime filler banner (`fillStyle`): `corner` (default compact
   * chip, also the render when the parameter is absent) or `strip` (full-width
   * top plate). Flat/display-only: never a poster render parameter.
   * Unknown values fail closed to `corner` at every read.
   */
  thumbnailFillerStyle?: "corner" | "strip" | "notch"
  /** Whole-thumbnail layout (`tlayout`): absent or `standard` = free badges. */
  thumbnailLayout?: ThumbnailLayout
  /** Cornici miniatura (`x,y,w,h` permille, "0" = nessuna): pila voto/custom e chip filler (corner). */
  thumbnailStackFrame?: string | null
  thumbnailFillerFrame?: string | null
  /** Regione classifiche JustWatch/FlixPatrol + lingua titoli (codice JW, es. "IT"). */
  region?: string
  /** Lingua UI scelta (codice UI, es. "vi"): lingua dei poster/meta nei cataloghi Stremio quando nessuna regione la implica. Sanitizzata in lettura. */
  lang?: string
  /** Language of the title artwork (UI code); absent or `auto` = same as the poster language. Sanitized at read. */
  titleLang?: string
  /** Formato data badge "in uscita" (default `locale` = segue la lingua). */
  dateFormat?: DateFormat
  /**
   * Qualità di compressione per poster verticali, orizzontali e miniature
   * episodio. Lette solo senza multi-user, ignorate sulle istanze
   * private (`effectiveImageQuality`); assente = `medium`.
   */
  imageQualityPortrait?: ImageQuality
  imageQualityLandscape?: ImageQuality
  imageQualityThumbnail?: ThumbnailQuality
  /** Portrait: genere/voto nello slot alto quando non c'è badge superiore (default false). */
  genreTopWhenFree?: boolean
  badgeOverflow?: "move" | "hide"
  /**
   * Tuning di resa specifico per il canvas landscape 16:9 (default globali
   * orizzontali). I campi flat restano i default portrait E il fallback per
   * ogni chiave landscape assente/undefined. Istanze senza `landscape` si
   * comportano esattamente come prima (backward compatible).
   */
  landscape?: LandscapeServerDefaults | null
  customCatalogs?: import("@/lib/types").CustomCatalogConfig[]
  /**
   * Opt-in streaming catalogs selected by service + country (one entry per
   * pair, both media sections unless narrowed). Absent (`undefined`) =
   * legacy behavior: the historical built-in platform catalogs keep serving
   * exactly as before (existing spaces untouched). Explicit `[]` (or a
   * non-empty list) = opt-in mode: only the general JustWatch Top 20 (+
   * anime Top 20, not service-based) plus the enabled selections are
   * exposed. Sanitized at every read (see `streaming-catalogs.ts`); unknown
   * countries never fall back to Italy. Task 3 owns new-space defaults.
   */
  streamingSelections?: import("@/lib/streaming-catalogs").StreamingSelection[]
  /**
   * Top 20 global ranking source per slot: a custom catalog id, an imported
   * Top 10 streaming catalog id, or an imported Stremio-addon catalog id.
   * Absent/empty = JustWatch (retrocompatible default). The resolver
   * (`ranking-source.ts`) validates existence, `enabled !== false`, source
   * compatibility (real remote type / streaming section / movie-series-mixed);
   * deleted or incompatible ids return JustWatch without errors.
   */
  rankingSourceMovie?: string
  rankingSourceSeries?: string
  disabledCatalogIds?: string[]
  homeDisabledCatalogIds?: string[]
  catalogOrder?: string[]
  catalogRenames?: Record<string, string>
  /**
   * Catalog-name emoji visibility (UI/manifest display only, never storage):
   * absent/true = current behavior (emojis shown), false = all emojis hidden
   * in displayed catalog names via the shared pure helper. Stored renames and
   * dynamic source/country defaults are never rewritten.
   */
  catalogShowEmojis?: boolean
  /**
   * Hide movies not yet released digitally (theatrical-only) from catalog
   * responses. Absent/false = unchanged. Catalog-only: applied after the body
   * cache, never part of any poster hash.
   */
  hideUnreleasedMovies?: boolean
  /**
   * Per-catalog card format overrides, keyed by the actual manifest/route
   * catalog id. Persisted values are ONLY `poster`|`landscape`; an
   * absent/deleted key follows the global `posterShape`. See
   * `catalog-shape.ts` for the resolution contract.
   */
  catalogShapes?: Record<string, import("@/lib/types").PosterShape>
  /** Per-catalog poster layout for unsaved titles (see `catalog-layout.ts`). */
  catalogLayouts?: Record<string, import("@/lib/types").PosterLayout>
  /**
   * Space-wide disabled automatic content-tag badges (canonical IDs, see
   * `content-tags.ts`). Shared across shapes: no landscape profile, no
   * per-title fields, no preset recipes. Absent/empty = historical behavior
   * (fail-open to the legacy render). Bounded validation at the PUT boundary;
   * sanitized again at match time.
   */
  disabledContentTags?: string[]
  /**
   * Space-wide disabled canonical network marks (canonical IDs, see
   * `network-keys.ts`). Shared across shapes like the tags above. A disabled
   * mark is skipped before both the local and the TMDB-fallback paths and
   * can never resurrect. Absent/empty = historical behavior.
   */
  disabledNetworks?: string[]
  /** "Dove guardare": fila di icone provider flatrate (default OFF). Query `wp`. */
  watchProviders?: boolean
  /** Paese dei provider (codice REGIONS); assente = paese del poster. Query `wpr`. */
  watchRegion?: string
  /** "Dove guardare" sui landscape, indipendente dal verticale (fallback al flat `watchProviders`). Query `wp`. */
  watchProvidersLandscape?: boolean
  /** Max icone provider 1..6 (default 3), condiviso tra forme. Query `wpm`. */
  watchProvidersMax?: number
  /** Icona tipo (film/serie) sui poster verticali (default OFF). Query `ti`. */
  typeIcon?: boolean
  /** Freccia di movimento JW nel badge rank (`rt=1`). */
  rankTrend?: boolean
  rankTrendLandscape?: boolean
  /** Icona tipo sui landscape, indipendente dal verticale (default OFF). Query `ti`. */
  typeIconLandscape?: boolean
  /**
   * Custom seasonal keywords per theme (user-scoped setting): extra
   * whole-word/phrase matches for the automatic catalog-name recognition
   * (see `seasonal-theme.ts`). Bounded (max 20 entries, max 40 chars each),
   * literal matching (no regex), Halloween precedence kept. Built-in
   * aliases are always retained. Absent = built-ins only (legacy).
   */
  seasonalHalloweenKeywords?: string[]
  /** Custom Christmas keywords (same bounds/semantics as above). */
  seasonalChristmasKeywords?: string[]
}

/**
 * Fields of `ServerDefaults` that never reach the poster renderer. A change to
 * any of them must NOT invalidate already-rendered posters (cache key + ETag),
 * so `pickVisualDefaults` drops them from that hash.
 *
 * Categories (all verified against the poster render path — route.ts +
 * poster-config/poster-service/best-fit-config consumers):
 * - catalog composition / manifest display: custom catalogs, streaming opt-ins,
 *   Top 20 source selection (catalogOrder/Renames/ShowEmojis, disabled catalogs,
 *   per-catalog card shapes). The ranking source only decides WHICH chart a
 *   badge reads; the resolved rank itself already travels in the poster cache
 *   key (`r`/`lr`/`la`), so the selection never changes pixels by itself.
 * - `/meta` + episode previews: episodeMetadataSource (meta-handler carries its
 *   own `:es` fragment; the poster route never reads it) and
 *   episodeThumbnails + the Miniature visual choices (meta-handler carries its
 *   own `:et1` sub-fragment; the poster renderer never reads them).
 * - catalog-name seasonal recognition: seasonal keywords (catalog-handler
 *   match only; the poster route receives the theme as an explicit `theme=` /
 *   mapping value).
 * - retired Badge Lab bindings: `badgePresets` is documented inert (never
 *   rendered, never in `POSTER_CACHE_ALLOWLIST`).
 *
 * A denylist (not an allowlist) is deliberate: every field NOT listed here
 * stays in the hash by construction, so a future visual default can never serve
 * a stale poster. A future catalog-only field would only cost extra
 * invalidations (perf, never correctness) until it is added below.
 */
const CATALOG_ONLY_DEFAULTS = [
  "customCatalogs",
  "streamingSelections",
  "rankingSourceMovie",
  "rankingSourceSeries",
  "disabledCatalogIds",
  "homeDisabledCatalogIds",
  "catalogOrder",
  "catalogRenames",
  "catalogShowEmojis",
  "hideUnreleasedMovies",
  "catalogShapes",
  "catalogLayouts",
  "episodeMetadataSource",
  "plotSource",
  "episodeThumbnails",
  "thumbnailBadgeStyle",
  "thumbnailAnchor",
  "thumbnailOffsetX",
  "thumbnailOffsetY",
  "thumbnailBadgeScale",
  "thumbnailBlur",
  "thumbnailVoteSource",
  "thumbnailRotation",
  "thumbnailFillerBadge",
  "thumbnailFillerStyle",
  "thumbnailLayout",
  "thumbnailStackFrame",
  "thumbnailFillerFrame",
  "seasonalHalloweenKeywords",
  "seasonalChristmasKeywords",
  "badgePresets",
  // Raw choices: the poster/thumbnail keys carry the EFFECTIVE quality (`:q`, env-gated).
  "imageQualityPortrait",
  "imageQualityLandscape",
  "imageQualityThumbnail",
] as const satisfies readonly (keyof ServerDefaults)[]

const CATALOG_ONLY_DEFAULT_KEYS: ReadonlySet<string> = new Set(CATALOG_ONLY_DEFAULTS)

/**
 * Render booleans whose `false` is equivalent to absent (the renderer reads
 * them as `=== true`): keeping an explicit `false` out of the visual hash
 * preserves legacy cache keys for spaces that never enable the feature, while
 * an explicit `true` still invalidates (it changes the render).
 */
const TRUE_ONLY_VISUAL_DEFAULTS: ReadonlySet<string> = new Set([
  "defaultRotationIncludeNonClean",
  "defaultRotationIncludeOriginal",
])

/**
 * Visual/render subset of the effective server defaults, canonical for hashing:
 * sorted keys and `undefined` treated as absent, so object key order (and an
 * explicit `undefined` vs a missing key) never fragments the poster cache.
 *
 * The `landscape` profile is carried whole — `LandscapeServerDefaults` is
 * visual-only by type (same tunables as the flat portrait, per shape).
 */
export function pickVisualDefaults(sd: ServerDefaults): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const keys = Object.keys(sd).sort() as Array<keyof ServerDefaults>
  for (const key of keys) {
    if (CATALOG_ONLY_DEFAULT_KEYS.has(key)) continue
    const value = sd[key]
    if (value === undefined) continue
    if (value === false && TRUE_ONLY_VISUAL_DEFAULTS.has(key)) continue
    // Cornice assente (null) = come non salvata: non altera l hash dei default.
    if (value === null && ([...FRAME_KEYS, ...LAND_FRAME_KEYS, ...VARIANT_FRAME_KEYS] as readonly string[]).includes(key)) continue
    out[key] = value
  }
  return out
}

const FILE = path.join(DATA_DIR, "defaults.json")
// Lettura live (mai a module level): i test mutano le env + resetModules.
// Nome senza prefisso `use`: la regola react-hooks lo scambierebbe per un Hook.
function isKvMode(): boolean {
  return getStorageMode() === "kv"
}
const KV_KEY = "defaults"

// ── Default di stile da env d'istanza (PICTORIUM_*, con fallback alle legacy POSTERIUM_*) ─────────────────────────
// Per istanze personali (es. Vercel senza KV): fissano il default di resa
// (Genere/Anno/Voto, stile badge, blur, network logo, nastro...) anche quando
// defaults.json è vuoto/non persiste. Il file/KV salvato (dall'editor) vince
// SEMPRE su queste env: se l'utente salva i default, quelli contano. Env non
// impostate → nessun override ({} → comportamento attuale).
// Cruciale per i CATALOGHI: i poster dei cataloghi usano getServerDefaults() e
// non il config utente, quindi senza questi default d'istanza i badge escono
// tutti ON indipendentemente dalle preferenze salvate.
function getEnv(suffix: string): string | undefined {
  return envWithFallback(suffix)
}
function envBool(suffix: string): boolean | undefined {
  const raw = getEnv(suffix)?.trim().toLowerCase()
  if (raw === "1" || raw === "true" || raw === "yes" || raw === "on") return true
  if (raw === "0" || raw === "false" || raw === "no" || raw === "off") return false
  return undefined
}
function envNum(suffix: string): number | undefined {
  const raw = getEnv(suffix)?.trim()
  const n = raw ? Number(raw) : NaN
  return Number.isFinite(n) ? n : undefined
}
function defaultsFromEnv(): ServerDefaults {
  const d: ServerDefaults = {}
  const bG = envBool("GLOBAL_BADGES")
  const bR = envBool("RANKING_BADGES")
  const bg = envBool("BADGE_GENRE")
  const by = envBool("BADGE_YEAR")
  const br = envBool("BADGE_RATING")
  const bq = envBool("BADGE_QUALITY")
  const cr = envBool("CUSTOM_RATINGS")
  const blurEn = envBool("BLUR_ENABLED")
  const netLogo = envBool("NETWORK_LOGO")
  const ribbonEn = envBool("RIBBON_ENABLED")
  const preRel = envBool("PRE_RELEASE")
  const autoRotate = envBool("AUTO_ROTATE_CLEAN")
  const disableClean = envBool("DISABLE_CLEAN_POSTERS")
  const disableCleanBackdrops = envBool("DISABLE_CLEAN_BACKDROPS")
  const logoFit = envBool("LOGO_FIT_ENABLED")
  if (bG !== undefined) d.globalBadges = bG
  if (bR !== undefined) d.rankingBadges = bR
  if (bg !== undefined) d.badgeGenre = bg
  if (by !== undefined) d.badgeYear = by
  if (br !== undefined) d.badgeRating = br
  if (bq !== undefined) d.badgeQuality = bq
  const ageB = envBool("AGE_BADGE")
  if (ageB !== undefined) d.ageBadge = ageB
  // Paese età: ISO-2 maiuscolo, GLOBAL esplicitamente escluso (non è un
  // territorio di certification — vedi normalizeCertificationCountry).
  const ageCountryRaw = getEnv("AGE_COUNTRY")?.trim().toUpperCase()
  if (ageCountryRaw && /^[A-Z]{2}$/.test(ageCountryRaw) && ageCountryRaw !== "GLOBAL") d.ageCountry = ageCountryRaw
  if (cr !== undefined) d.customRatings = cr
  const rsrcEnv = getEnv("RATING_SOURCES")?.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
  if (rsrcEnv && rsrcEnv.length > 0) d.ratingSources = rsrcEnv
  const sepR = envBool("SEPARATE_RATINGS")
  if (sepR !== undefined) d.separateRatings = sepR
  // Ordine sash da env (stesso formato della query): token validi, dedup.
  // Vuoto/invalido → ignorato (default). Array salvato via UI non toccato qui.
  const sashEnv = getEnv("SASH_ORDER")?.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
  if (sashEnv && sashEnv.length > 0) {
    const valid = sashEnv.filter((s): s is SashBucket =>
      s === "upcoming" || s === "rank" || s === "new" || s === "award" || s === "extra")
    if (valid.length > 0) d.sashOrder = [...new Set(valid)]
  }
  // Soglia minima qualità (solo type-import da stream-quality: nessun ciclo
  // di dipendenze runtime). Valori non validi → ignorati (default SD).
  const qminRaw = getEnv("QUALITY_MIN")?.trim().toUpperCase()
  if (qminRaw === "SD" || qminRaw === "HD" || qminRaw === "FHD" || qminRaw === "4K") d.minQuality = qminRaw
  if (blurEn !== undefined) d.blurEnabled = blurEn
  if (netLogo !== undefined) d.networkLogo = netLogo
  if (ribbonEn !== undefined) d.ribbonEnabled = ribbonEn
  if (preRel !== undefined) d.preRelease = preRel
  if (autoRotate !== undefined) d.autoRotateClean = autoRotate
  if (disableClean !== undefined) d.disableCleanPosters = disableClean
  if (disableCleanBackdrops !== undefined) d.disableCleanBackdrops = disableCleanBackdrops
  if (logoFit !== undefined) d.defaultLogoFitEnabled = logoFit
  const bs = getEnv("BADGE_STYLE")?.trim()
  const rbs = getEnv("RANKING_BADGE_STYLE")?.trim()
  const qbs = getEnv("QUALITY_BADGE_STYLE")?.trim()
  const awardStyleEnv = getEnv("AWARD_BADGE_STYLE")?.trim().toLowerCase()
  const bfEnv = getEnv("BADGE_FONT")?.trim().toLowerCase()
  const side = getEnv("RIBBON_SIDE")?.trim().toLowerCase()
  const shapeEnv = getEnv("POSTER_SHAPE")?.trim().toLowerCase()
  if (shapeEnv === "poster" || shapeEnv === "landscape") d.posterShape = shapeEnv
  const alignEnv = getEnv("LOGO_ALIGN")?.trim().toLowerCase()
  if (alignEnv === "left" || alignEnv === "center") d.logoAlign = alignEnv
  const blurI = envNum("BLUR_INTENSITY")
  const blurF = envNum("BLUR_FADE")
  const blurD = envNum("BLUR_DARKNESS")
  const tintS = envNum("TINT_STRENGTH")
  const topSh = envNum("TOP_SHADE")
  const topShH = envNum("TOP_SHADE_HEIGHT")
  const gradH = envNum("GRADIENT_HEIGHT")
  const topBadgeScale = envNum("TOP_BADGE_SCALE")
  const topBadgeOX = envNum("TOP_BADGE_OFFSET_X")
  const topBadgeOY = envNum("TOP_BADGE_OFFSET_Y")
  const genreBadgeScale = envNum("GENRE_BADGE_SCALE")
  const genreBadgeOX = envNum("GENRE_BADGE_OFFSET_X")
  const genreBadgeOY = envNum("GENRE_BADGE_OFFSET_Y")
  const qualityBadgeScale = envNum("QUALITY_BADGE_SCALE")
  const qualityBadgeOX = envNum("QUALITY_BADGE_OFFSET_X")
  const qualityBadgeOY = envNum("QUALITY_BADGE_OFFSET_Y")
  const separateBadgeScale = envNum("SEPARATE_BADGE_SCALE")
  const networkLogoScale = envNum("NETWORK_LOGO_SCALE")
  const networkLogoOX = envNum("NETWORK_LOGO_OFFSET_X")
  const networkLogoOY = envNum("NETWORK_LOGO_OFFSET_Y")
  const epSrc = getEnv("EPISODE_METADATA_SOURCE")?.trim().toLowerCase()
  if (epSrc === "tmdb" || epSrc === "tvdb") d.episodeMetadataSource = epSrc
  // Endpoint provider custom rating (non-segreto; chiave solo env). Il valore
  // salvato via UI vince su questo in getServerDefaults (merge sotto).
  const ratingEndpoint = getEnv("CUSTOM_RATING_ENDPOINT")?.trim()
  if (ratingEndpoint) d.customRatingEndpoint = ratingEndpoint
  const ratingKeyHeader = getEnv("CUSTOM_RATING_API_KEY_HEADER")?.trim()
  if (ratingKeyHeader) d.customRatingApiKeyHeader = ratingKeyHeader
  // Regione classifiche: codice canonico, fail-closed su IT se non riconosciuta.
  const regionRaw = getEnv("REGION")?.trim()
  if (regionRaw) d.region = normalizeRegion(regionRaw)
  if (bs && isBadgeStyle(bs)) d.badgeStyle = bs
  if (rbs && isRankingBadgeStyle(rbs)) d.rankingBadgeStyle = rbs
  if (qbs && isQualityBadgeStyle(qbs)) d.qualityBadgeStyle = qbs
  if (awardStyleEnv && isAwardBadgeMode(awardStyleEnv)) d.awardBadgeStyle = awardStyleEnv
  if (bfEnv && isBadgeFont(bfEnv)) d.badgeFont = bfEnv
  if (side === "left" || side === "right") d.ribbonSide = side
  if (blurI !== undefined) d.blurIntensity = blurI
  if (blurF !== undefined) d.blurFade = blurF
  if (blurD !== undefined) d.blurDarkness = blurD
  if (tintS !== undefined) d.tintStrength = tintS
  if (topSh !== undefined) d.topShade = topSh
  if (topShH !== undefined) d.topShadeHeight = topShH
  if (gradH !== undefined) d.gradientHeight = gradH
  if (topBadgeScale !== undefined) d.topBadgeScale = topBadgeScale
  if (topBadgeOX !== undefined) d.topBadgeOffsetX = topBadgeOX
  if (topBadgeOY !== undefined) d.topBadgeOffsetY = topBadgeOY
  if (genreBadgeScale !== undefined) d.genreBadgeScale = genreBadgeScale
  if (genreBadgeOX !== undefined) d.genreBadgeOffsetX = genreBadgeOX
  if (genreBadgeOY !== undefined) d.genreBadgeOffsetY = genreBadgeOY
  if (qualityBadgeScale !== undefined) d.qualityBadgeScale = qualityBadgeScale
  if (qualityBadgeOX !== undefined) d.qualityBadgeOffsetX = qualityBadgeOX
  if (qualityBadgeOY !== undefined) d.qualityBadgeOffsetY = qualityBadgeOY
  if (separateBadgeScale !== undefined) d.separateBadgeScale = separateBadgeScale
  if (networkLogoScale !== undefined) d.networkLogoScale = networkLogoScale
  if (networkLogoOX !== undefined) d.networkLogoOffsetX = networkLogoOX
  if (networkLogoOY !== undefined) d.networkLogoOffsetY = networkLogoOY
  const vfEnv = getEnv("VIDEO_FORMATS")?.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
  if (vfEnv && vfEnv.length > 0) {
    const valid = vfEnv.filter(isQualityMarkId)
    if (valid.length > 0) d.videoFormats = valid
  }
  return d
}
const ENV_DEFAULTS: ServerDefaults = defaultsFromEnv()

/**
 * Instance env defaults (task 3B1): the PUT merge snapshots pre-edit
 * effective values into the landscape profile, and the effective value
 * includes these env defaults — otherwise an env-covered flat would freeze
 * as `undefined` and lose the operator's instance default on first edit.
 * Returns a copy (never the shared object).
 */
export function getInstanceEnvDefaults(): ServerDefaults {
  return { ...ENV_DEFAULTS }
}

let cached: ServerDefaults | null = null
// Revisione epoch vista insieme a `cached`: se l'epoch globale è avanzata,
// i default in memoria sono stantii e vanno ricaricati (multi-istanza).
let cachedEpoch: string | null = null
let globalReload: Promise<ServerDefaults> | null = null
let warmPromise: Promise<void> | null = null
let writeQueue = Promise.resolve()

function logDefaultsError(action: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  log.warn(action, { error: message })
}

// The loaders below throw StorageReadError when the saved value is unreadable.
// Returning `{}` instead would be cached as "nothing saved" and the next
// partial PUT would then overwrite every setting.
async function loadFromDisk(): Promise<ServerDefaults> {
  try {
    const raw = await fs.readFile(FILE, "utf-8")
    return JSON.parse(raw) as ServerDefaults
  } catch (error: unknown) {
    if (error instanceof Error && "code" in error && (error as NodeJS.ErrnoException).code === "ENOENT") {
      return {} // File doesn't exist yet — fine
    }
    logDefaultsError("failed to load defaults", error)
    throw new StorageReadError("settings", error)
  }
}

async function kvLoadDefaults(): Promise<ServerDefaults> {
  try {
    const raw = await getKv().get<ServerDefaults>(KV_KEY)
    return raw ?? {}
  } catch (error) {
    logDefaultsError("failed to load defaults (KV)", error)
    throw new StorageReadError("settings", error)
  }
}

/** Carica i defaults in cache (una sola volta per cold start). */
function warmDefaults(): Promise<void> {
  if (warmPromise) return warmPromise
  warmPromise = (async () => {
    const previous = cached
    const d = isKvMode() ? await kvLoadDefaults() : await loadFromDisk()
    // A checked reload or save may have completed while this cold read waited.
    if (cached === previous) cached = d
  })().catch(() => {})
  return warmPromise
}

export function getServerDefaults(): ServerDefaults {
  // Il risultato fonde gli ENV_DEFAULTS (default d'istanza, opt-in) con i
  // defaults salvati (file/KV): il salvato vince sull'env. Non mutiamo `cached`
  // così setServerDefaults scrive solo i valori dell'utente e l'env continua a
  // coprire solo i campi NON salvati.
  if (cached) return { ...ENV_DEFAULTS, ...cached }
  let loaded: ServerDefaults | null = null
  if (!isKvMode()) {
    try {
      if (existsSync(FILE)) {
        const raw = readFileSync(FILE, "utf-8")
        loaded = JSON.parse(raw) as ServerDefaults
      }
    } catch (error) {
      logDefaultsError("failed to load defaults (cold start)", error)
    }
  }
  cached = loaded ?? {}
  warmDefaults()
  return { ...ENV_DEFAULTS, ...cached }
}
/**
 * Defaults globali con controllo revisione (multi-istanza): prima di riusare
 * `cached` confronta l'epoch persistita; se avanzata, ricarica dal backend.
 * Doppia lettura epoch attorno al load: mai associare default vecchi a una
 * revisione nuova (bump durante il load → secondo load). Letture concorrenti
 * deduplicate; finestra residua = TTL lettura epoch (500ms, 0 nei test).
 *
 * Storage unreadable: serving callers get the last known defaults (nothing is
 * cached, the next call retries); `strict` callers — whoever writes the result
 * back or hands it to the editor — get the StorageReadError.
 */
export async function getServerDefaultsChecked(options?: { strict?: boolean }): Promise<ServerDefaults> {
  try {
    return await loadServerDefaultsChecked()
  } catch (error) {
    if (options?.strict || !(error instanceof StorageReadError)) throw error
    return { ...ENV_DEFAULTS, ...cached }
  }
}

async function loadServerDefaultsChecked(): Promise<ServerDefaults> {
  const e1 = await getCatalogEpoch(null)
  if (cached && cachedEpoch === e1) return { ...ENV_DEFAULTS, ...cached }
  if (globalReload) return globalReload
  globalReload = (async () => {
    const d = isKvMode() ? await kvLoadDefaults() : await loadFromDisk()
    const e2 = await getCatalogEpoch(null)
    if (e2 !== e1) {
      const d2 = isKvMode() ? await kvLoadDefaults() : await loadFromDisk()
      cached = d2
      cachedEpoch = e2
    } else {
      cached = d
      cachedEpoch = e1
    }
    return { ...ENV_DEFAULTS, ...cached }
  })().finally(() => {
    globalReload = null
  })
  return globalReload
}
/**
 * Global defaults (ENV + saved) as the base of a merge that is written back.
 * Unreadable storage throws; a corrupt file is moved aside, so that saving
 * keeps working without destroying what can still be recovered by hand.
 */
export async function getServerDefaultsForWrite(): Promise<ServerDefaults> {
  return withCorruptFileRecovery(FILE, () => getServerDefaultsChecked({ strict: true }))
}

async function withCorruptFileRecovery<T>(file: string, load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    if (isKvMode() || !(error instanceof StorageReadError)) throw error
    await setAsideCorruptFile(file, "settings", error.cause)
    return load()
  }
}

export async function setServerDefaults(d: ServerDefaults): Promise<void> {
  if (isKvMode()) {
    try {
      await getKv().set(KV_KEY, d)
      cached = { ...d }
      cachedEpoch = await getCatalogEpoch(null).catch(() => cachedEpoch)
    } catch (error) {
      logDefaultsError("failed to write defaults (KV)", error)
      throw error
    }
    return
  }
  const existing = writeQueue
  writeQueue = (async () => {
    await existing.catch(() => {})
    try {
      await fs.mkdir(DATA_DIR, { recursive: true })
      await atomicWriteFile(FILE, JSON.stringify(d, null, 2))
      cached = { ...d }
      cachedEpoch = await getCatalogEpoch(null).catch(() => cachedEpoch)
    } catch (error) {
      logDefaultsError("failed to write defaults", error)
      throw error
    }
  })()
  await writeQueue
}

// ── Defaults per-utente (multi-user, slice 1) ─────────────────────────────
// `getServerDefaults()` sopra resta SINCRONA e invariata (hot path poster).
// Il namespace utente vive qui: LRU con cap + TTL, miss = fetch reale con
// attesa (mai fallback inventato). Isolamento stretto: i defaults salvati
// GLOBALI non entrano nell'effettivo utente (solo ENV_DEFAULTS + salvato
// utente) — altrimenti un cambio globale toccherebbe i poster altrui.

function userDefaultsFile(userId: string): string {
  return path.join(DATA_DIR, "users", userId, "defaults.json")
}

function userDefaultsKvKey(userId: string): string {
  return `defaults:${userId}`
}

function assertValidUserId(userId: string): void {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("Invalid user id")
}

const USER_DEFAULTS_TTL_MS = 5 * 60 * 1000
const USER_DEFAULTS_CAP = 500

// La entry porta anche la revisione epoch vista al load: a revisione cambiata
// i default in memoria sono stantii anche dentro il TTL (altra istanza ha salvato).
const userDefaultsCache = new Map<string, { defaults: ServerDefaults; at: number; epoch: string }>()
const userDefaultsQueues = new Map<string, Promise<void>>()
const userDefaultsInflight = new Map<string, Promise<ServerDefaults>>()

function userDefaultsCachePeek(userId: string): { defaults: ServerDefaults; at: number; epoch: string } | null {
  const hit = userDefaultsCache.get(userId)
  if (!hit) return null
  if (Date.now() - hit.at >= USER_DEFAULTS_TTL_MS) {
    userDefaultsCache.delete(userId)
    return null
  }
  return hit
}

function userDefaultsCacheSet(userId: string, defaults: ServerDefaults, epoch: string = "0"): void {
  if (userDefaultsCache.size >= USER_DEFAULTS_CAP) {
    const oldest = userDefaultsCache.keys().next().value
    if (oldest !== undefined) userDefaultsCache.delete(oldest)
  }
  userDefaultsCache.set(userId, { defaults: { ...defaults }, at: Date.now(), epoch })
}

/**
 * Load dei default utente con controllo revisione (multi-istanza): a epoch
 * invariata riusa la memoria (TTL 5min, LRU 500), a epoch cambiata ricarica
 * dal backend. Doppia lettura epoch attorno al load (mai default vecchi con
 * revisione nuova); letture concorrenti deduplicate per namespace; isolamento
 * stretto tra utenti (epoch per-namespace).
 */
async function loadUserDefaultsChecked(userId: string): Promise<ServerDefaults> {
  const e1 = await getCatalogEpoch(userId)
  const hit = userDefaultsCachePeek(userId)
  if (hit && hit.epoch === e1) {
    // Promote LRU.
    userDefaultsCache.delete(userId)
    userDefaultsCache.set(userId, hit)
    return { ...hit.defaults }
  }
  const inflight = userDefaultsInflight.get(userId)
  if (inflight) return inflight
  const run = (async () => {
    const loaded = await loadUserDefaults(userId)
    const e2 = await getCatalogEpoch(userId)
    if (e2 !== e1) {
      const reloaded = await loadUserDefaults(userId)
      userDefaultsCacheSet(userId, reloaded, e2)
      return { ...reloaded }
    }
    userDefaultsCacheSet(userId, loaded, e1)
    return { ...loaded }
  })().finally(() => {
    userDefaultsInflight.delete(userId)
  })
  userDefaultsInflight.set(userId, run)
  return run
}

async function loadUserDefaults(userId: string): Promise<ServerDefaults> {
  if (isKvMode()) {
    try {
      const raw = await getKv().get<ServerDefaults>(userDefaultsKvKey(userId))
      return raw ?? {}
    } catch (error) {
      logDefaultsError("failed to load user defaults (KV)", error)
      throw new StorageReadError("settings", error)
    }
  }
  try {
    const raw = await fs.readFile(userDefaultsFile(userId), "utf-8")
    return JSON.parse(raw) as ServerDefaults
  } catch (error: unknown) {
    if (error instanceof Error && "code" in error && (error as NodeJS.ErrnoException).code === "ENOENT") return {}
    logDefaultsError("failed to load user defaults", error)
    throw new StorageReadError("settings", error)
  }
}

/**
 * Defaults SALVATI del namespace, senza ENV d'istanza. Serve ai merge di PUT:
 * fondere sul merge effettivo (ENV + salvato) cuocerebbe i valori env nel file
 * utente, e un successivo cambio env dell'operatore non avrebbe più effetto
 * per quell'utente (shadowing implicito mai scelto). Lettura effettiva resta
 * getServerDefaultsForUser (ENV + questi). Throws StorageReadError when the
 * saved settings cannot be read: a merge must never start from a guess.
 */
export async function getStoredUserDefaults(userId: string | null | undefined): Promise<ServerDefaults> {
  if (!userId) return {}
  assertValidUserId(userId)
  // Revisionata via epoch: il merge di PUT non deve fondere su uno storato
  // stantio scritto da un'altra istanza. La cache resta raw (mai ENV).
  return withCorruptFileRecovery(userDefaultsFile(userId), () => loadUserDefaultsChecked(userId))
}

/**
 * Defaults effettivi di un namespace: ENV d'istanza + salvato utente.
 * `userId` null = path globale (wrapper di getServerDefaults, per i caller).
 * Same `strict` contract as getServerDefaultsChecked.
 */
export async function getServerDefaultsForUser(
  userId: string | null | undefined,
  options?: { strict?: boolean },
): Promise<ServerDefaults> {
  if (!userId) return getServerDefaultsChecked(options)
  assertValidUserId(userId)
  // Taken before the load: an expired entry is dropped while reading.
  const lastKnown = userDefaultsCache.get(userId)?.defaults
  try {
    return { ...ENV_DEFAULTS, ...(await loadUserDefaultsChecked(userId)) }
  } catch (error) {
    if (options?.strict || !(error instanceof StorageReadError)) throw error
    return { ...ENV_DEFAULTS, ...lastKnown }
  }
}

export async function setServerDefaultsForUser(userId: string, d: ServerDefaults): Promise<void> {
  assertValidUserId(userId)
  // Dopo la scrittura la route fa bump dell'epoch: si registra l'epoch
  // corrente così la prossima lettura revisionata rileva il bump e ricarica
  // (mai default nuovi associati alla revisione vecchia).
  if (isKvMode()) {
    try {
      await getKv().set(userDefaultsKvKey(userId), d)
      userDefaultsCacheSet(userId, d, await getCatalogEpoch(userId).catch(() => "0"))
    } catch (error) {
      logDefaultsError("failed to write user defaults (KV)", error)
      throw error
    }
    return
  }
  const existing = userDefaultsQueues.get(userId) ?? Promise.resolve()
  const run = existing.then(async () => {
    try {
      await fs.mkdir(path.dirname(userDefaultsFile(userId)), { recursive: true })
      await atomicWriteFile(userDefaultsFile(userId), JSON.stringify(d, null, 2))
      userDefaultsCacheSet(userId, d, await getCatalogEpoch(userId).catch(() => "0"))
    } catch (error) {
      logDefaultsError("failed to write user defaults", error)
      throw error
    }
  })
  userDefaultsQueues.set(userId, run.catch(() => {}))
  await run
}

/** Evict della cache defaults del namespace (wipe account). Solo test + user-activity. */
export function __evictUserDefaultsCache(userId: string): void {
  userDefaultsCache.delete(userId)
}
