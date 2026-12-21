import { resolveFrames, resolveVariantFrames, type BadgeFrames } from "./badge-frame"
// ---------------------------------------------------------------------------
// Parsing della configurazione di resa (badge/blur/gradiente/logo) della route
// poster da query string + mapping + config token + server defaults.
// Estratto dalla route `/api/poster/[type]/[id]` per renderlo testabile in
// isolamento. Semantica identica all'originale — nessuna logica di rendering.
// ---------------------------------------------------------------------------

import { resolveLogoAnchor, type LogoAnchor } from "@/lib/logo-layout"
import { resolveQualityAnchor, type QualityAnchor, resolveSeparateAnchor, type SeparateAnchor, resolveBottomAnchor, type BottomAnchor, resolveTopBadgeAnchor, type TopBadgeAnchor, resolveExtraBadgeAnchor, type ExtraBadgeAnchor } from "@/lib/badge-anchor"
import type { PictoriumUserConfig } from "./config-token"
import type { AwardBadgeMode, SeparateBottomColor } from "./badge-styles"
import { isGenreSeparator, isGenreStarTone, type GenreSeparator, type GenreStarTone } from "./badge-svg/genre-basic"
import { isFullWidthGenreStyle, isSeparateBottomColor, normalizeSeparateBottomColor } from "./badge-styles"
import { normalizeSeasonalTheme, resolveEffectiveSeasonalTheme, type SeasonalTheme } from "./seasonal-theme"
import { effectiveMappingForShape, isNetworkLogoPosition, isPosterLayout, isPosterFreshScope, DEFAULT_POSTER_LAYOUT, DEFAULT_POSTER_FRESH_SCOPE, type Mapping, type NetworkLogoPosition, type PosterLayout, type PosterFreshScope, type PosterShape } from "./types"
import type { FanartSections } from "./fanart"
import { effectiveDefaultsForShape } from "./server-defaults-shape"
import type { ServerDefaults } from "./server-defaults"
import { resolveLabelFor } from "./i18n"
import { resolveRatingSources } from "./rating-weights"
import { parseMinQuality, type StreamQuality } from "./quality-tiers"
import { parseSashOrder, normalizeSashOrder, DEFAULT_SASH_ORDER, NEXT_EPISODE_BADGE_KEY, type SashBucket } from "./badge-priority"
import { sanitizeDisabledContentTags } from "./content-tags"
import { sanitizeDisabledNetworks } from "./network-keys"
import { DEFAULT_WATCH_MAX, sanitizeWatchMax, sanitizeWatchRegion } from "./regions"
import { parseBadgeItemTransforms, type BadgeItemTransformMap } from "./badge-item-transforms"
import { GEOMETRY_QUERY_PARAMS, dropTitleOwnedGeometry, parseFallbackGeometry, type FallbackGeometry } from "./fallback-geometry"
import {
  isBadgeStyle,
  isRankingBadgeStyle,
  isExtraBadgeStyle,
  isExtraFollowRank,
  normalizeExtraBadgeStyleForRender,
  isQualityBadgeStyle,
  isQualityGroupLayout,
  isAgeBadgeStyle,
  isAwardBadgeMode,
  isBadgeFont,
  isSeparateRatingsStyle,
  isBottomSeparateRatingsStyle,
  isColumnSeparateRatingsStyle,
  getSeparateBadgeDefaultScale,
  getSeparateRatingsStyleForShape,
  nonRibbonRankingStyle,
  getQualityBadgeOffsetDefault,
  applyRankingBadgeFactoryTuning,
  DEFAULT_BADGE_STYLE,
  DEFAULT_RANKING_BADGE_STYLE,
  DEFAULT_QUALITY_BADGE_STYLE,
  DEFAULT_QUALITY_GROUP_LAYOUT,
  DEFAULT_AGE_BADGE_STYLE,
  DEFAULT_AWARD_BADGE_MODE,
  DEFAULT_BADGE_FONT,
  DEFAULT_SEPARATE_RATINGS_STYLE,
  type BadgeStyle,
  type RankingBadgeStyle,
  type ExtraBadgeStyle,
  type QualityBadgeStyle,
  type QualityGroupLayout,
  type AgeBadgeStyle,
  type BadgeFont,
  type SeparateRatingsStyle,
} from "./badge-styles"
import { NON_CLEAN_BLUR_FADE, NON_CLEAN_GRADIENT_HEIGHT } from "./gradient-defaults"
import { parsePreEffects, type PreEffects } from "./pre-effects"
import { DEFAULT_AGE_COUNTRY, normalizeCertificationCountry } from "./certification"
import {
  resolveEffectiveNetworkFollow,
  resolveLandscapeNetworkOffsets,
  resolveNetworkFixedCoords,
  resolveNetworkFollowTitle,
} from "./network-follow"

export function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max)
}

/**
 * Raw landscape ownership for historic-sentinel style keys. The effective
 * overlay (`effectiveMappingForShape`) loses provenance, so an owned
 * landscape `shadow`/`inter`/`default` would be filtered as absent and lose
 * to token/defaults. Only a concrete owned landscape value (valid enum,
 * including the historic sentinels) wins here; null/absent/invalid inherits
 * (fail-closed, byte-identical legacy). Portrait never has ownership.
 */
function ownedLandscapeEnum<T>(mapping: Mapping | null, shape: PosterShape, key: string, guard: (v: string | null | undefined) => boolean): T | undefined {
  if (shape !== "landscape") return undefined
  const land = mapping?.landscape as Record<string, unknown> | null | undefined
  if (!land || !(key in land)) return undefined
  const raw = land[key]
  if (raw === null || raw === undefined) return undefined
  return guard(raw as string | null | undefined) ? (raw as T) : undefined
}

/**
 * Candidati Fanart per la base landscape (shape=landscape): background e
 * thumbnail sono già 16:9 - 20:9, i poster verticali non lo sono. Ordine
 * deterministico (background prima dei thumb, likes già applicati a monte),
 * dedup per URL, nessun fetch né euristica pixel: la scelta resta esplicita
 * (picker/`backdrop=`). Sezioni assenti = nessun candidato (base TMDB storica
 * invariata).
 */
export function fanartLandscapeBaseCandidates(
  sections: Pick<FanartSections, "backgrounds" | "thumbs"> | null | undefined,
): string[] {
  if (!sections) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const entry of [...(sections.backgrounds ?? []), ...(sections.thumbs ?? [])]) {
    const url = typeof entry?.url === "string" ? entry.url.trim() : ""
    if (!url || seen.has(url)) continue
    seen.add(url)
    out.push(url)
  }
  return out
}

/**
 * Formato canvas — precedenza: query `shape` > mapping salvato >
 * config token > server defaults > "poster". Solo "landscape" attiva il
 * ramo 16:9 (base = backdrop TMDB); "poster" e "square" (fallback esplicito
 * Nuvio: Pictorium non ha un canvas quadrato) selezionano il verticale.
 * Usato dalla route PRIMA del fetch (serve a scegliere la base) e dentro
 * resolvePosterRenderConfig per coerenza.
 */
export function resolvePosterShape(
  searchParams: URLSearchParams,
  mapping: Mapping | null,
  configOverride: PictoriumUserConfig | null,
  sd: ServerDefaults,
): PosterShape {
  const q = (searchParams.get("shape") || "").toLowerCase()
  if (q === "landscape") return "landscape"
  if (q === "poster" || q === "square") return "poster"
  // Placeholder Nuvio `{shape}` ricevuto senza sostituzione (o qualsiasi
  // valore non riconosciuto): nessun errore, vale il fallback sotto.
  if (mapping?.posterShape === "landscape" || mapping?.posterShape === "poster") return mapping.posterShape
  if (configOverride?.posterShape === "landscape" || configOverride?.posterShape === "poster") return configOverride.posterShape
  if (sd.posterShape === "landscape" || sd.posterShape === "poster") return sd.posterShape
  return "poster"
}

/**
 * "Dove guardare" (watch providers) selection — the exact chain used inside
 * resolvePosterRenderConfig, factored out so the poster route can start the
 * upstream fetch in parallel with the render-data block instead of awaiting
 * it in series afterwards. Single source of truth: both call sites use this
 * helper, so precedence can never drift between the early start and the
 * canonical render config.
 */
export function resolveWatchProvidersSelection(input: {
  searchParams: URLSearchParams
  posterShape: PosterShape
  configOverride: PictoriumUserConfig | null
  sd: ServerDefaults
}): { watchProviders: boolean; watchRegion: string | null } {
  const { searchParams: q, posterShape, configOverride, sd } = input
  const rawWp = q.get("wp")
  // Per forma: il landscape ha il proprio default (`watchProvidersLandscape`, fallback al flat
  // storico così chi aveva "Dove guardare" ON non perde nulla); il verticale resta com'era.
  const watchProviders: boolean = rawWp !== null
    ? rawWp !== "0"
    : posterShape === "landscape"
      ? (sd.watchProvidersLandscape ?? sd.watchProviders ?? false)
      : (configOverride?.watchProviders ?? sd.watchProviders ?? false)
  const landWatchRegion = posterShape === "landscape" ? sd.landscape?.watchRegion : undefined
  const watchRegion: string | null = sanitizeWatchRegion(q.get("wpr"))
    ?? (typeof landWatchRegion === "string"
      ? sanitizeWatchRegion(landWatchRegion)
      : (sanitizeWatchRegion(configOverride?.watchRegion) ?? sanitizeWatchRegion(sd.watchRegion)))
  return { watchProviders, watchRegion }
}

/**
 * Paese secondario del rilevamento pre-digitale (`pr2`): query > config token >
 * server defaults. Una query presente ma vuota/invalida = nessun secondo
 * paese (l'anteprima la manda sempre esplicita). Helper condiviso: poster e
 * filtro cataloghi non possono divergere. Mai in cache key senza sanitize.
 */
export function resolvePreRegion2(input: {
  searchParams: URLSearchParams
  configOverride: PictoriumUserConfig | null
  sd: ServerDefaults
}): string | null {
  const { searchParams: q, configOverride, sd } = input
  return q.has("pr2")
    ? sanitizeWatchRegion(q.get("pr2"))
    : (sanitizeWatchRegion(configOverride?.preRegion2) ?? sanitizeWatchRegion(sd.preRegion2))
}

/**
 * Seasonal frame theme — query `theme` ONLY (ephemeral originating-list
 * context from the catalog handler or the client editor). No mapping,
 * config-token, or defaults chain: there is deliberately no selector,
 * global default, or persisted per-title theme. Both canvases frame with
 * their OWN user-supplied asset (portrait `500×750`, landscape `768×432`
 * via `seasonalFrameAssetPath` — the portrait art is never stretched over
 * 16:9). Invalid values behave exactly as absent (unframed) — same render,
 * one cache key.
 */
export function resolveSeasonalTheme(
  searchParams: URLSearchParams,
  shape: PosterShape,
): SeasonalTheme | null {
  void shape
  return normalizeSeasonalTheme(searchParams.get("theme"))
}

// ---------------------------------------------------------------------------
// Rating separati: definizione centralizzata (unico punto di verità per route
// e resolvePosterRenderConfig — mai catene `sep` duplicate che divergono).
// ---------------------------------------------------------------------------

/**
 * Maiuscolo dei badge sotto (`ucaseb`) e sopra (`ucaset`): query "1"/"0"
 * espliciti (ogni altro valore = assente) > config token > server defaults >
 * false. Solo globale (nessun override per-titolo/per-forma).
 */
export function resolveGenreSeparator(
  searchParams: URLSearchParams,
  token: unknown,
  serverDefault: unknown,
): GenreSeparator {
  const q = searchParams.get("gsep")
  if (isGenreSeparator(q)) return q
  if (isGenreSeparator(token)) return token
  return isGenreSeparator(serverDefault) ? serverDefault : "auto"
}

/**
 * Selezione generi mostrati (`gskip`/`g2`): stessa catena di `gs` (query
 * presente = esplicita, `"1"` = ON, qualsiasi altro valore presente = OFF;
 * altrimenti config token > defaults effettivi per forma > flat > false).
 * Helper early per la route: i rami sorgente girano prima del
 * `resolvePosterRenderConfig` completo, che riusa lo stesso helper.
 */
export function resolveGenreSelectionFlags(input: {
  searchParams: URLSearchParams
  tokenSkipAnimation?: boolean
  tokenSecondGenre?: boolean
  effectiveSkipAnimation?: boolean
  effectiveSecondGenre?: boolean
  flatSkipAnimation?: boolean
  flatSecondGenre?: boolean
}): { skipAnimationGenre: boolean; secondGenre: boolean } {
  const qSkip = input.searchParams.get("gskip")
  const skipAnimationGenre = qSkip !== null ? qSkip === "1"
    : (input.tokenSkipAnimation ?? input.effectiveSkipAnimation ?? input.flatSkipAnimation ?? false)
  const qG2 = input.searchParams.get("g2")
  const secondGenre = qG2 !== null ? qG2 === "1"
    : (input.tokenSecondGenre ?? input.effectiveSecondGenre ?? input.flatSecondGenre ?? false)
  return { skipAnimationGenre, secondGenre }
}

export function resolveGenreStarTone(
  searchParams: URLSearchParams,
  token: unknown,
  serverDefault: unknown,
): GenreStarTone {
  const q = searchParams.get("gstar")
  if (isGenreStarTone(q)) return q
  if (isGenreStarTone(token)) return token
  return isGenreStarTone(serverDefault) ? serverDefault : "auto"
}

export function resolveUppercaseFlag(
  searchParams: URLSearchParams,
  key: "ucaseb" | "ucaset" | "sepnat",
  token: boolean | undefined,
  serverDefault: boolean | undefined,
): boolean {
  const q = searchParams.get(key)
  if (q === "1") return true
  if (q === "0") return false
  return token ?? serverDefault ?? false
}

/**
 * Rating separati a scala nativa (`sepnat`): stessa catena di `ucaset`
 * (query "1"/"0" > config token > server defaults > false). Solo globale.
 */
export function resolveSeparateNativeScale(
  searchParams: URLSearchParams,
  token: boolean | undefined,
  serverDefault: boolean | undefined,
): boolean {
  return resolveUppercaseFlag(searchParams, "sepnat", token, serverDefault)
}

/**
 * Colore forzato barra/pill rating separati (`sepcolor`): query valida
 * (auto/white/black) > config token > server defaults > "auto". Una query
 * invalida/vuota conta come assente. Solo globale.
 */
export function resolveSepColor(
  searchParams: URLSearchParams,
  token: SeparateBottomColor | undefined,
  serverDefault: SeparateBottomColor | undefined,
): SeparateBottomColor {
  const q = searchParams.get("sepcolor")
  if (isSeparateBottomColor(q)) return q
  return normalizeSeparateBottomColor(token ?? serverDefault)
}

/**
 * Separate ratings display flag — chain: query `sep` > mapping effettivo per
 * formato (profilo landscape vince sul flat) > config token > effective
 * per-shape defaults > flat > false (same as `cr`).
 * The 5th arg carries flats when `sd` is already shape-effective
 * (shape-aware callers always pass it); the optional 6th arg selects the
 * shape for the mapping overlay (default "poster" = legacy flat read,
 * byte-identical for callers that never pass a shape).
 */
export function resolveSeparateRatingsEnabled(
  searchParams: URLSearchParams,
  mapping: Mapping | null,
  configOverride: PictoriumUserConfig | null,
  sd: ServerDefaults,
  flatSd?: ServerDefaults | null,
  shape?: PosterShape,
): boolean {
  const qSep = searchParams.get("sep")
  if (qSep !== null) return qSep !== "0"
  const eff = shape === "landscape" ? effectiveMappingForShape(mapping, "landscape") : mapping
  return (eff?.separateRatings ?? configOverride?.separateRatings ?? sd.separateRatings ?? flatSd?.separateRatings ?? false)
}

/**
 * Layout dei rating separati — catena: query `sepstyle` > mapping effettivo
 * per formato (profilo landscape vince sul flat) > config token > defaults
 * effettivi per formato > "column".
 *
 * Fail-closed con distinzione dall'assenza (stesso pattern `bfont` in
 * normalizePosterCacheParams): un valore PRESENTE ma non valido (garbage o
 * stringa vuota) rende `column` esplicito e NON eredita mapping/default —
 * altrimenti collasserebbe con la chiave dell'assenza (che può ereditare
 * bottom) avvelenando la cache. La query è case-insensitive (canonical
 * lowercase, come `netPos`); mapping/config/defaults sono già tipizzati.
 */
export function resolveSeparateRatingsStyle(
  searchParams: URLSearchParams,
  mapping: Mapping | null,
  configOverride: PictoriumUserConfig | null,
  sd: ServerDefaults,
  shape: PosterShape,
): SeparateRatingsStyle {
  if (searchParams.has("sepstyle")) {
    const v = (searchParams.get("sepstyle") || "").toLowerCase()
    // Barra disattivata in landscape DOPO la risoluzione (raw salvati intatti).
    return getSeparateRatingsStyleForShape(
      isSeparateRatingsStyle(v) ? v : DEFAULT_SEPARATE_RATINGS_STYLE,
      shape,
    )
  }
  const m = effectiveMappingForShape(mapping, shape)
  const esd = effectiveDefaultsForShape(sd, shape)
  const raw = m?.separateRatingsStyle
    || configOverride?.separateRatingsStyle
    || esd.separateRatingsStyle
  return getSeparateRatingsStyleForShape(
    isSeparateRatingsStyle(raw) ? raw : DEFAULT_SEPARATE_RATINGS_STYLE,
    shape,
  )
}

/**
 * Graphical poster layout — catena: query `layout` > mapping effettivo per
 * formato (profilo landscape vince sul flat) > config token > defaults
 * effettivi per formato > "standard".
 *
 * Fail-closed con distinzione dall'assenza (stesso pattern `sepstyle`/`bfont`
 * in normalizePosterCacheParams): un valore PRESENTE ma non valido (garbage
 * o stringa vuota) rende `standard` esplicito e NON eredita mapping/default —
 * altrimenti collasserebbe con la chiave dell'assenza (che può ereditare
 * fresh) avvelenando la cache. La query è case-insensitive (canonical
 * lowercase); mapping/config/defaults sono già tipizzati. Un `standard`
 * esplicito valido prevale sempre su un fresh ereditato.
 */
export function resolvePosterLayout(
  searchParams: URLSearchParams,
  mapping: Mapping | null,
  configOverride: PictoriumUserConfig | null,
  sd: ServerDefaults,
  shape: PosterShape,
): PosterLayout {
  if (searchParams.has("layout")) {
    const v = (searchParams.get("layout") || "").toLowerCase()
    return isPosterLayout(v) ? v : DEFAULT_POSTER_LAYOUT
  }
  const m = effectiveMappingForShape(mapping, shape)
  const esd = effectiveDefaultsForShape(sd, shape)
  const raw = m?.posterLayout
    || configOverride?.posterLayout
    || esd.posterLayout
  return isPosterLayout(raw) ? raw : DEFAULT_POSTER_LAYOUT
}

/**
 * Fresh apply scope — catena: query `freshScope` > mapping effettivo per
 * formato (profilo landscape vince sul flat) > config token > defaults
 * effettivi per formato > "ranked" (default condiviso).
 *
 * Fail-closed con distinzione dall'assenza (stesso pattern `layout` sopra):
 * un valore PRESENTE ma non valido (garbage o stringa vuota) rende `ranked`
 * esplicito e NON eredita mapping/default — altrimenti collasserebbe con la
 * chiave dell'assenza (che può ereditare all) avvelenando la cache. La
 * query è case-insensitive (canonical lowercase); mapping/config/defaults
 * sono già tipizzati. Un `all` esplicito valido prevale sempre su un ranked
 * ereditato.
 */
export function resolvePosterFreshScope(
  searchParams: URLSearchParams,
  mapping: Mapping | null,
  configOverride: PictoriumUserConfig | null,
  sd: ServerDefaults,
  shape: PosterShape,
): PosterFreshScope {
  if (searchParams.has("freshScope")) {
    const v = (searchParams.get("freshScope") || "").toLowerCase()
    return isPosterFreshScope(v) ? v : DEFAULT_POSTER_FRESH_SCOPE
  }
  const m = effectiveMappingForShape(mapping, shape)
  const esd = effectiveDefaultsForShape(sd, shape)
  const raw = m?.posterFreshScope
    || configOverride?.posterFreshScope
    || esd.posterFreshScope
  return isPosterFreshScope(raw) ? raw : DEFAULT_POSTER_FRESH_SCOPE
}

/**
 * Quality group layout — catena: query `qgl` > mapping effettivo per formato
 * (profilo landscape sopra il flat) > config token > defaults effettivi per
 * formato > "stacked". Fail-closed con distinzione dall'assenza (stesso
 * pattern `freshScope`): un valore PRESENTE ma invalido (garbage o stringa
 * vuota) rende `stacked` esplicito e NON eredita mapping/default. Assenza =
 * `stacked` comunque, quindi le URL/mapping storici restano byte-identici.
 */
export function resolveQualityGroupLayoutConfig(
  searchParams: URLSearchParams,
  mapping: Mapping | null,
  configOverride: PictoriumUserConfig | null,
  sd: ServerDefaults,
  shape: PosterShape,
): QualityGroupLayout {
  if (searchParams.has("qgl")) {
    const v = (searchParams.get("qgl") || "").toLowerCase()
    return isQualityGroupLayout(v) ? v : DEFAULT_QUALITY_GROUP_LAYOUT
  }
  const m = effectiveMappingForShape(mapping, shape)
  const esd = effectiveDefaultsForShape(sd, shape)
  const raw = m?.qualityGroupLayout ?? configOverride?.qualityGroupLayout ?? esd.qualityGroupLayout
  return isQualityGroupLayout(raw) ? raw : DEFAULT_QUALITY_GROUP_LAYOUT
}

export interface BottomSeparateActiveInput {
  badgesEnabled: boolean
  badgeRating: boolean
  separateRatings: boolean
  separateRatingsStyle: SeparateRatingsStyle | string | null | undefined
}

/**
 * Bottom attivo = badgesEnabled && badgeRating && sep && stile bottom —
 * INDIPENDENTE da sepItems.length: con voti temporaneamente assenti nasconde
 * comunque genere+anno+voto medio (mai valori inventati).
 */
export function isBottomSeparateActive(input: BottomSeparateActiveInput): boolean {
  return !!input.badgesEnabled
    && !!input.badgeRating
    && !!input.separateRatings
    && isBottomSeparateRatingsStyle(input.separateRatingsStyle)
}

export interface SeparateDisplayState {
  /** Colonna storica: sostituisce la media ★ (priorità invariata). */
  useSeparate: boolean
  /** Modalità bottom scelta dall'utente (soppressione effettiva, vedi sotto). */
  bottomActive: boolean
  effectiveBadgeGenre: boolean
  effectiveBadgeYear: boolean
  effectiveBadgeRating: boolean
  /** In bottom la riga custom provider non si rende (mai duplicata). */
  suppressCustomRow: boolean
}

/**
 * Stato display dei separati da flag già risolti + n. provider disponibili.
 * La soppressione genere/anno/voto è EFFETTIVA (solo render): i flag salvati
 * (mapping/defaults) non vengono mutati — tornando a column si ripristinano.
 * Il custom provider conserva la priorità storica sulla colonna (invariata:
 * con riga custom renderizzata lo stack si nasconde); in bottom è invece la
 * riga custom a essere esclusa (mai duplicata).
 */
export function resolveSeparateDisplayState(input: {
  badgesEnabled: boolean
  badgeGenre: boolean
  badgeYear: boolean
  badgeRating: boolean
  separateRatings: boolean
  separateRatingsStyle: SeparateRatingsStyle
  sepItemCount: number
}): SeparateDisplayState {
  const bottomActive = isBottomSeparateActive({
    badgesEnabled: input.badgesEnabled,
    badgeRating: input.badgeRating,
    separateRatings: input.separateRatings,
    separateRatingsStyle: input.separateRatingsStyle,
  })
  const useSeparate = !!input.badgesEnabled
    && !!input.badgeRating
    && !!input.separateRatings
    && isColumnSeparateRatingsStyle(input.separateRatingsStyle)
    && input.sepItemCount > 0
  return {
    useSeparate,
    bottomActive,
    effectiveBadgeGenre: input.badgeGenre && !bottomActive,
    effectiveBadgeYear: input.badgeYear && !bottomActive,
    effectiveBadgeRating: input.badgeRating && !useSeparate && !bottomActive,
    suppressCustomRow: bottomActive,
  }
}

/**
 * Risoluzione follow/coords network: definizioni in `network-follow.ts`
 * (modulo browser-safe, importato anche dai builder URL). Qui ri-esportate
 * per i consumer server/test esistenti.
 */
export {
  resolveNetworkFollowTitle,
  resolveNetworkFixedCoords,
  resolveLandscapeNetworkOffsets,
} from "./network-follow"

export interface PosterRenderConfigInput {
  searchParams: URLSearchParams
  mapping: Mapping | null
  configOverride: PictoriumUserConfig | null
  sd: ServerDefaults
  /** true se la richiesta fornisce poster/mapping espliciti (query o mapping salvato) */
  hasQuery: boolean
  showBadges: boolean
  rankingBadges: boolean
  /** segnali di classifica per l'auto-detect default→netflix */
  animeRank: number | null
  rankingResult: number | null
  finalRank: number | null
  /** lingua per la risoluzione delle label prefissate (__badge.*) — fix L32 */
  lang?: string
  /**
   * Effective authorized preview (WYSIWYG editor): the staged `theme=` query
   * value wins over the saved per-title mapping (see `seasonalTheme` below).
   * Absent/false = normal render (saved choice beats ephemeral list context).
   * The route passes its downgrade-aware `isPreview`: a downgraded preview
   * behaves as non-preview, same render as Stremio.
   */
  isPreview?: boolean
}

export interface PosterRenderConfig {
  badgeStyle: BadgeStyle
  rankingBadgeStyle: RankingBadgeStyle
  /**
   * Standalone extra-badge style (`xbs` query > mapping > config token >
   * server defaults). Null = absent everywhere = legacy: the extra badge
   * keeps rendering with `rankingBadgeStyle`. Flat-only (both canvases).
   */
  extraBadgeStyle: ExtraBadgeStyle | null
  /** Font dei testi badge ("inter" = resa storica). */
  badgeFont: BadgeFont
  /** Separatore badge genere/voto/anno (`gsep` > config token > server defaults > `auto` = resa storica per stile). */
  genreSeparator: GenreSeparator
  /** Colore stella badge genere/voto (`gstar` > config token > server defaults > `auto`). */
  genreStarTone: GenreStarTone
  /** Maiuscolo badge sotto (genere · voto · anno, nomi rating custom) (default false = resa storica). */
  uppercaseBottom: boolean
  /** Maiuscolo badge sopra (extra, ranking/nastro, caption premi) (default false = resa storica). */
  uppercaseTop: boolean
  separateNativeScale: boolean
  /** Colore forzato barra/pill rating separati (auto = resa storica). */
  sepColor: SeparateBottomColor
  /** Stile icone del badge qualità (standard = pill testuale). */
  qualityBadgeStyle: QualityBadgeStyle
  blurEnabled: boolean
  /** Ombra portata sotto al logo titolo (`lsh`; il default utente è acceso, URL senza `lsh` e non live = spenta). */
  logoShadow: boolean
  blurHeight: number
  blurIntensity: number
  blurFade: number
  blurDarkness: number
  /** Intensità tinta di scena 0-100 (default 20). */
  tintStrength: number
  /**
   * Ombra lineare superiore 0-100 (default 50). Catena completa come la tinta:
   * query `ts` > mapping per-titolo > config token > server defaults
   * (`PICTORIUM_TOP_SHADE`) > 50. Solo flat (vale per entrambi i canvas).
   */
  topShade: number
  /**
   * Altezza dell'ombra superiore in % del canvas 0-100 (default 25 = look
   * storico). Catena completa come la forza: query `tsh` > mapping
   * per-titolo > config token > server defaults
   * (`PICTORIUM_TOP_SHADE_HEIGHT`) > 25. Solo flat (vale per entrambi i
   * canvas). 0 = ombra disattivata qualunque sia `topShade`.
   */
  topShadeHeight: number
  badgesEnabled: boolean
  rankingEnabled: boolean
  /** Quali componenti del badge genere/rating mostrare (default tutti ON). */
  badgeGenre: boolean
  badgeYear: boolean
  badgeRating: boolean
  badgeQuality: boolean
  genreShort: boolean
  /** Salta Animation (id 16) nella selezione del genere mostrato quando
   *  esistono altri generi (`gskip`; default OFF = resa storica). Solo
   *  globale, applicato alla risoluzione server e alla preview client —
   *  mai al `genreName` salvato nel mapping. */
  skipAnimationGenre: boolean
  /** Mostra un secondo genere nella riga del badge (`g2`; default OFF =
   *  resa storica a genere singolo). Solo globale: il secondo genere è
   *  scelto con la stessa selezione del primo (`genre-select`). */
  secondGenre: boolean
  /** Badge testuale di classificazione per età (default OFF). Per-shape con
   *  per-titolo: query `age` > mapping effettivo per formato > config token >
   *  defaults effettivi per forma > flat > false (come gli altri toggle
   *  per-titolo: un OFF esplicito vince su un default ON). */
  ageBadge: boolean
  /** Paese della classificazione età (default "IT", impostazione
   *  indipendente da lingua UI/regione streaming, mai auto-cambiata).
   *  Per-shape con per-titolo come il toggle: query `agecountry` > mapping
   *  effettivo per formato > config token > defaults effettivi per forma >
   *  flat > "IT" (fail-closed: valori ignoti/GLOBAL/confini cadono sul
   *  livello successivo, mai su fetch arbitrari). */
  ageCountry: string
  /** Stile della pill di classificazione per età (default "standard" = resa
   *  storica). Per-shape con per-titolo come il toggle: query `agebs` >
   *  mapping effettivo per formato > config token > defaults effettivi per
   *  forma > flat > "standard" (query presente-ma-invalida = "standard"
   *  esplicito, fail-closed). */
  ageBadgeStyle: AgeBadgeStyle
  /** Modalità del top-badge premi (default "badge" = resa testuale storica).
   *  Per-shape con per-titolo: query `awardstyle` > mapping effettivo per
   *  formato > config token > defaults effettivi per forma > flat >
   *  "badge" (assente/garbage = badge, zero pixel cambiati). */
  awardBadgeStyle: AwardBadgeMode
  /** Soglia minima tier qualità streaming — catena: query `qmin` > server defaults > "SD". Globale (nessun per-titolo). */
  minQuality: StreamQuality
  /** Ordine/priorità sash — catena: query `sash` > server defaults > default. Globale (nessun per-titolo). */
  sashOrder: SashBucket[]
  /**
   * Tag badge automatici disabilitati space-wide (ID canonici, vedi
   * `content-tags.ts`) — catena: query `dct` > config token > server
   * defaults > [] (storico). Globale, condiviso tra forme (nessun per-titolo,
   * nessun profilo landscape). Sanitized a ogni livello.
   */
  disabledContentTags: string[]
  /**
   * Mark network disabilitati space-wide (ID canonici, vedi
   * `network-keys.ts`) — stessa catena del campo sopra (`dnet` in query).
   * Skippati prima dei path locale e fallback TMDB, mai resurrect.
   */
  disabledNetworks: string[]
  /** "Dove guardare" (`wp`): fila provider flatrate al posto del logo network. */
  watchProviders: boolean
  /** Max icone provider (`wpm`, 1..6, default 3). */
  watchProvidersMax: number
  /** Paese provider (`wpr`, codice REGIONS) o null = paese del poster. */
  watchRegion: string | null
  /** Icona tipo film/serie (`ti`): default per forma (portrait/landscape indipendenti). */
  typeIcon: boolean
  /** Riga rating custom provider (display). Default ON quando il provider è configurato. */
  customRatings: boolean
  ratingSources: string[]
  /** Colonna rating separati a destra (sostituisce la media ★). Default OFF. Solo portrait (il gate è al sito d'uso). */
  separateRatings: boolean
  /** Layout dei rating separati (default "column" = colonna destra storica). */
  separateRatingsStyle: SeparateRatingsStyle
  /** Scala % della colonna rating separati (default 100 = resa storica). */
  separateBadgeScale: number
  /** Offset px del gruppo rating separati, colonna/pills (bar portrait: solo Y). Default 0. */
  separateBadgeOffsetX: number
  /** Per-item corrections by stable identity (empty = automatic layout). */
  badgeItemTransforms: BadgeItemTransformMap
  /** Fallback-layout geometry profile (empty = inherit ranked). */
  fallbackGeometry: FallbackGeometry
  /** Offset px del gruppo rating separati (negativo = su, positivo = giù). Default 0. */
  separateBadgeOffsetY: number
  logoScale: number | null
  logoOffsetX: number | null
  logoOffsetY: number | null
  /** Scala % del badge superiore (default 100). Offset solo stili centrati. */
  topBadgeScale: number
  topBadgeOffsetX: number
  topBadgeOffsetY: number
  /**
   * Tuning EXTRA superiore risolto (null = assente ovunque: il render applica
   * il fallback legacy sul tuning classifica). Catena: query `exscale`/`exox`/
   * `exoy` > mapping per-shape > config token > defaults per-shape > null.
   */
  extraBadgeScale: number | null
  extraBadgeOffsetX: number | null
  extraBadgeOffsetY: number | null
  /** Scala % del badge genere/rating in basso (default 100). */
  genreBadgeScale: number
  /** Offset px del badge genere/rating, solo stili non-bar. */
  genreBadgeOffsetX: number
  genreBadgeOffsetY: number
  /** Scala % del badge qualità streaming (default 100). */
  qualityBadgeScale: number
  /** Offset px del badge qualità. */
  qualityBadgeOffsetX: number
  qualityBadgeOffsetY: number
  /** Scala % del logo network (default 100). */
  networkLogoScale: number
  /** Offset px del logo network. */
  networkLogoOffsetX: number
  networkLogoOffsetY: number
  /**
   * Il network segue il layout storico ancorato al titolo (default true).
   * Catena: query `netFollow` ("0" = false, presente-altro = true) > mapping
   * per-titolo > config token > server defaults effettivi > true.
   * False esplicito prevale sempre (anche su default ereditati true).
   */
  networkLogoFollowTitle: boolean
  /**
   * Coordinate assolute del box network (top-left) in px nel canvas del
   * formato, solo con follow spento. Null = layout storico. Per-shape, mai
   * fallback cross-shape (il portrait non eredita dal landscape e viceversa).
   */
  networkFixedX: number | null
  networkFixedY: number | null
  /**
   * Cornice `qfr` risolta (query > mapping > token > defaults), solo portrait;
   * gate di layout/notch applicato a valle nel placement. Assente = nessuna.
   */
  frames: BadgeFrames
  /** Cornici del layout Fresh / Card (`nfrf`/`qfrf`, `nfrc`/`qfrc`), solo portrait. */
  framesFresh: BadgeFrames
  framesCard: BadgeFrames
  queryExtra: string | null
  qNetLogo: string | null
  networkLogo: boolean
  /**
   * Posizione del logo network — catena: query `netPos` ("top", garbage =
   * auto) > mapping per-titolo > config token > server defaults > "auto"
   * (specchio dinamico odierno, byte-identico).
   */
  networkLogoPosition: NetworkLogoPosition
  logoAnchor: LogoAnchor
  qualityAnchor: QualityAnchor
  /** `sepanc`: ancora manuale della colonna rating separati (`auto` = segue la qualità). */
  separateAnchor: SeparateAnchor
  topBadgeAnchor: TopBadgeAnchor
  extraBadgeAnchor: ExtraBadgeAnchor
  bottomAnchor: BottomAnchor
  ribbonSide: "left" | "right"
  /**
   * Nastro stile Netflix all'angolo — catena: query `ribbon` > mapping
   * per-titolo > config token > server defaults > true. Su false gli stili
   * nastro degradano all'equivalente centrato (mai nascosti).
   */
  ribbonEnabled: boolean
  /**
   * Tinta accent sul badge classifica centrato: true quando il nastro è OFF
   * e lo stile pre-degrado era "colored" (senza nastro deve colorare il
   * badge default come riempimento piatto). Col nastro ON è ininfluente
   * (lo stile "colored" colora già da sé).
   */
  rankingBadgeAccent: boolean
  /** Stato pre-digitale (darken + badge Coming Soon, solo film). Default OFF. */
  preRelease: boolean
  /** Effetti del trattamento pre-digitale (blur / grigio / logo nel grigio). */
  preEffects: PreEffects
  /** Formato canvas (query `shape` > mapping > config > defaults > "poster"). */
  posterShape: PosterShape
  /**
   * Graphical poster layout (query `layout` > mapping effettivo per formato
   * > config token > defaults effettivi per formato > "standard").
   * "fresh" compone il layout alternativo nel renderer unico (fresh-layout).
   */
  posterLayout: PosterLayout
  /**
   * Fresh apply scope (query `freshScope` > mapping effettivo per formato
   * > config token > defaults effettivi per formato > "ranked"). Il renderer
   * decide il layout EFFETTIVO: con "ranked" e senza rank valido mostrato
   * rende Standard byte-identico.
   */
  posterFreshScope: PosterFreshScope
  /**
   * Layout del gruppo qualità (query `qgl` > mapping effettivo per formato >
   * config token > defaults effettivi per formato > "stacked"). `row` dispone
   * i marchi in orizzontale (max 2 per riga); `stacked` = colonna storica.
   */
  qualityGroupLayout: QualityGroupLayout
  /**
   * Seasonal frame theme. Effective preview (`isPreview`): staged `theme=`
   * query wins, saved mapping ignored (WYSIWYG, no resurrect before save).
   * Otherwise the saved per-title choice wins over the ephemeral list
   * context (see `resolveSeasonalTheme`). Null = unframed (default,
   * byte-identical).
   */
  seasonalTheme: SeasonalTheme | null
  /**
   * Nasconde il logo film dal composite (solo query `hideLogo`, default false).
   * Veicolo del banner pulito (i client che lo leggono sovrappongono già il
   * logo da catalogo: il baked-in creerebbe un doppione). Il fetch resta per
   * i colori accent.
   */
  hideLogo: boolean
  /**
   * Allineamento blocco logo/metadati — precedenza: query `align` >
   * landscape profile override (concreto vince, null/assente = flat) >
   * server defaults > default di formato (landscape "left", poster "center").
   * Globale rispetto al per-titolo (il mapping non ha il campo); per-shape
   * rispetto ai default (il profilo Orizzontale può divergere).
   */
  logoAlign: "left" | "center"
}

/**
 * Age-badge request flags — UNICO punto di verità per route (early gating
 * del fetch) e resolvePosterRenderConfig (valori finali): mai catene `age`
 * duplicate che divergono. Query `age`/`agecountry`/`agebs` > mapping
 * effettivo per formato > config token > effective per-shape defaults > flat
 * > OFF/"IT"/"standard". Il token resta trasporto condiviso (flat): un
 * override esplicito del mapping o del profilo della forma selezionata
 * viaggia in query e vince sul token (stesso contratto degli altri visual
 * scoped). Mapping null/assente/invalido = eredita (mai migrazione in
 * lettura dei mapping vecchi senza chiavi età).
 */
export interface AgeBadgeRequest {
  ageBadge: boolean
  ageCountry: string
  ageBadgeStyle: AgeBadgeStyle
}

/**
 * Award top-badge mode — same per-shape + per-title chain as the age style
 * (`agebs`): query `awardstyle` > effective per-shape mapping > config token
 * > effective per-shape defaults > flat > "badge". A present-but-invalid
 * query value is an explicit "badge" (fail-closed, never inherit `logo`),
 * and absent everywhere is the historic textual badge (byte-identical).
 */
export function resolveAwardBadgeStyle(
  searchParams: URLSearchParams,
  configOverride: PictoriumUserConfig | null,
  sd: ServerDefaults,
  flatSd?: ServerDefaults | null,
  mapping?: Pick<Mapping, "awardBadgeStyle"> | null,
): AwardBadgeMode {
  const qAward = searchParams.get("awardstyle")
  const mappingAward = typeof mapping?.awardBadgeStyle === "string" && isAwardBadgeMode(mapping.awardBadgeStyle)
    ? mapping.awardBadgeStyle
    : undefined
  const sdAward = sd.awardBadgeStyle ?? flatSd?.awardBadgeStyle
  return qAward !== null
    ? (isAwardBadgeMode(qAward) ? qAward : DEFAULT_AWARD_BADGE_MODE)
    : (mappingAward
      ?? (isAwardBadgeMode(configOverride?.awardBadgeStyle)
        ? configOverride.awardBadgeStyle
        : (isAwardBadgeMode(sdAward) ? sdAward : DEFAULT_AWARD_BADGE_MODE)))
}

export function resolveAgeBadgeRequest(
  searchParams: URLSearchParams,
  configOverride: PictoriumUserConfig | null,
  sd: ServerDefaults,
  flatSd?: ServerDefaults | null,
  mapping?: Pick<Mapping, "ageBadge" | "ageCountry" | "ageBadgeStyle"> | null,
): AgeBadgeRequest {
  const qAge = searchParams.get("age")
  const mappingAge = typeof mapping?.ageBadge === "boolean" ? mapping.ageBadge : undefined
  const ageBadge = qAge !== null
    ? qAge !== "0"
    : (mappingAge ?? configOverride?.ageBadge ?? sd.ageBadge ?? flatSd?.ageBadge ?? false)
  const ageCountry = normalizeCertificationCountry(searchParams.get("agecountry"))
    ?? normalizeCertificationCountry(mapping?.ageCountry)
    ?? normalizeCertificationCountry(configOverride?.ageCountry)
    ?? normalizeCertificationCountry(sd.ageCountry ?? flatSd?.ageCountry)
    ?? DEFAULT_AGE_COUNTRY
  // Stile pill età — stessa catena per-shape con per-titolo: query `agebs`
  // presente-ma-invalida = "standard" esplicito (fail-closed, mai ereditare
  // un knockout da mapping/token/defaults con la stessa chiave — come
  // `bfont` invalido = Inter); assente = mapping (se valido) > token >
  // defaults effettivi per forma > "standard".
  const qAgeStyle = searchParams.get("agebs")
  const mappingAgeStyle = typeof mapping?.ageBadgeStyle === "string" && isAgeBadgeStyle(mapping.ageBadgeStyle)
    ? mapping.ageBadgeStyle
    : undefined
  const sdAgeStyle = sd.ageBadgeStyle ?? flatSd?.ageBadgeStyle
  const ageBadgeStyle: AgeBadgeStyle = qAgeStyle !== null
    ? (isAgeBadgeStyle(qAgeStyle) ? qAgeStyle : DEFAULT_AGE_BADGE_STYLE)
    : (mappingAgeStyle
      ?? (isAgeBadgeStyle(configOverride?.ageBadgeStyle)
        ? configOverride.ageBadgeStyle
        : (isAgeBadgeStyle(sdAgeStyle) ? sdAgeStyle : DEFAULT_AGE_BADGE_STYLE)))
  return { ageBadge, ageCountry, ageBadgeStyle }
}

export interface LogoFitGeometryInput {
  readonly searchParams: URLSearchParams
  readonly mapping: Mapping | null
  readonly configOverride: PictoriumUserConfig | null
  readonly sd: ServerDefaults
  readonly hasQuery: boolean
  readonly showBadges: boolean
}

/** Geometria del logo + master badge, risolta con la catena canonica del render. */
export interface LogoFitGeometry {
  readonly logoScale: number | null
  readonly logoOffsetX: number | null
  readonly logoOffsetY: number | null
  readonly logoAnchor: LogoAnchor
  readonly badgesEnabled: boolean
}

/**
 * Catena canonica di scala/offset/ancora del logo e del master badge, in un
 * unico posto: il render (`resolvePosterRenderConfig`) e il best-fit
 * (`resolve-sources`) devono misurare lo stesso punto del poster — input
 * diversi producevano selezioni diverse dalla resa (desync WYSIWYG).
 */
export function resolveLogoFitGeometry(input: LogoFitGeometryInput): LogoFitGeometry {
  const { searchParams: q, mapping, configOverride, sd, hasQuery, showBadges } = input
  const posterShape = resolvePosterShape(q, mapping, configOverride, sd)
  const m = effectiveMappingForShape(mapping, posterShape)
  const esd = effectiveDefaultsForShape(sd, posterShape)
  const isLiveFollow = q.get("live") === "1"

  // OFF/ON espliciti in query vincono sempre (anche su titolo non salvato
  // senza token): senza, badges=0/ranking=0 venivano ignorati (hasQuery false).
  // Percorso live (`live=1`, Segui-spazio): il parametro assente segue lo
  // spazio (mapping > config > sd), non il default ON — altrimenti un `false`
  // salvato diventerebbe `true`. Fuori dal live, comportamento invariato.
  const qBadges = q.get("badges")
  const badgesEnabled = qBadges !== null
    ? qBadges !== "0"
    : (isLiveFollow
      ? (m?.showBadges ?? configOverride?.globalBadges ?? esd.globalBadges ?? sd.globalBadges ?? showBadges)
      : (hasQuery
        ? (configOverride !== null
          ? configOverride.globalBadges
          : (m?.showBadges ?? showBadges))
        : true))

  const qScale = q.get("scale")
  const qOx = q.get("ox")
  const qOy = q.get("oy")
  // Bound anti-DoS (R1): scale fuori 10..200 arrivava a resizeLogoCached con
  // dimensioni assurde (sharp OOM); scale negativa addirittura crashava il
  // resize → 500 permanente. `scale=0`/non-numerico resta null come prima.
  const qScaleNum = qScale ? Number(qScale) : NaN
  // Catena: query esplicita > mapping salvato > default globali (Orizzontale
  // in landscape) > auto-fit per aspect (null). I default globali null
  // equivalgono ad assenti (auto-fit preserved).
  const logoScale = qScale
    ? (Number.isFinite(qScaleNum) && qScaleNum !== 0 ? clamp(Math.round(qScaleNum), 10, 200) : null)
    : (m?.logoScale ?? esd.logoScale ?? null)
  // Offset: clamp ±2000px (oltre è comunque fuori canvas). A differenza di
  // prima, `ox=0` esplicito vince sul mapping (0 reale invece di null).
  // Offset logo: query esplicita > mapping salvato > default globali
  // (Orizzontale nel formato). Null = nessun nudge utente: la calibrazione
  // geometrica (+10/-10 in landscape) vive nel renderer, invisibile ai param.
  const qOxNum = qOx ? Number(qOx) : NaN
  const logoOffsetX = qOx
    ? (Number.isFinite(qOxNum) ? clamp(Math.round(qOxNum), -2000, 2000) : null)
    : (m?.logoOffsetX ?? esd.logoOffsetX ?? null)
  const qOyNum = qOy ? Number(qOy) : NaN
  const logoOffsetY = qOy
    ? (Number.isFinite(qOyNum) ? clamp(Math.round(qOyNum), -2000, 2000) : null)
    : (m?.logoOffsetY ?? esd.logoOffsetY ?? null)

  // logoAnchor (`lanc`): query valida vince; poi mapping effettivo per formato,
  // config token, defaults effettivi per formato, "auto". Garbage cade al
  // livello successivo.
  const logoAnchor: LogoAnchor = resolveLogoAnchor({
    query: q.get("lanc"),
    mapping: m?.logoAnchor,
    config: configOverride?.logoAnchor,
    defaults: esd.logoAnchor ?? sd.logoAnchor,
  })

  return { logoScale, logoOffsetX, logoOffsetY, logoAnchor, badgesEnabled }
}

export function resolvePosterRenderConfig(input: PosterRenderConfigInput): PosterRenderConfig {
  const { searchParams: q, mapping, configOverride, sd, hasQuery, showBadges, rankingBadges, isPreview = false } = input

  // Canvas shape first: feeds the per-shape defaults below (20% gradient in
  // landscape, landscape profiles). Same chain as the other params — see
  // resolvePosterShape.
  const posterShape = resolvePosterShape(q, mapping, configOverride, sd)
  // Per-shape profiles (dual format My Posters): in landscape the saved
  // `mapping.landscape` wins per key over flats. The query > mapping >
  // config > defaults chain below is unchanged.
  const m = effectiveMappingForShape(mapping, posterShape)
  // Effective per-shape defaults (Settings · Landscape): in landscape the
  // server profile wins per key over flats (gradient/blur, scales/offsets
  // AND shared visuals with overrides); absent keys follow flats,
  // explicit `false`/`[]`/`0` win.
  const esd = effectiveDefaultsForShape(sd, posterShape)

  // Ranking style — precedenza: query `rs` > mapping effettivo per formato
  // (profilo landscape vince sul flat) > config token > server defaults > default.
  // (Coerente con `badgeStyle` sotto: la query vince sul mapping — M6 WYSIWYG.
  // Il sentinel "default" del mapping è trattato come "nessun override", identico
  // a come "shadow" lo è per badgeStyle — ECCETTO un `default` landscape-owned
  // esplicito, che vince su token/defaults diversi pur restando auto-detect.)
  const ownedLandscapeRs = ownedLandscapeEnum<RankingBadgeStyle>(mapping, posterShape, "rankingBadgeStyle", isRankingBadgeStyle)
  // Query `rs` is usable ONLY when it is a valid RankingBadgeStyle: an
  // invalid/non-empty value must not block the mapping/config/default fallback
  // (render falls through the chain, identical to an absent query) — otherwise
  // the cache key (which drops invalid rs) would collide with a different render.
  const qRsValid = isRankingBadgeStyle(q.get("rs") ?? undefined) ? (q.get("rs") as string) : undefined
  const rawRs =
    qRsValid ||
    ownedLandscapeRs ||
    (m?.rankingBadgeStyle && m.rankingBadgeStyle !== "default" ? m.rankingBadgeStyle : undefined) ||
    configOverride?.rankingBadgeStyle ||
    esd.rankingBadgeStyle ||
    sd.rankingBadgeStyle
  let rankingBadgeStyle: RankingBadgeStyle = isRankingBadgeStyle(rawRs) ? rawRs : DEFAULT_RANKING_BADGE_STYLE

  const qRankParam = q.get("rank")
  const hasRank = !!(input.animeRank || input.rankingResult || mapping?.badgeRank || mapping?.trendRank || qRankParam || input.finalRank)
  // Nastro stile Netflix — catena: query `ribbon=0/1` > mapping effettivo
  // per formato > config token > server defaults > true (ON storico). Su false gli stili
  // nastro degradano all'equivalente centrato (mai nascosti, WYSIWYG).
  const qRibbon = q.get("ribbon")
  const ribbonEnabled = qRibbon !== null
    ? qRibbon !== "0"
    : (m?.ribbonEnabled ?? configOverride?.ribbonEnabled ?? esd.ribbonEnabled ?? sd.ribbonEnabled ?? true)
  // "default" = auto-detect: mostra il badge stile Netflix se c'è un rank,
  // altrimenti badge standard. Se il sorgente (mapping/query/config) specifica
  // un valore esplicito (pill/colored/bordo/vetro/netflix), viene rispettato
  // senza override ("bar" rimosso: degrada a "default" via isRankingBadgeStyle).
  if (hasRank && rankingBadgeStyle === "default" && ribbonEnabled) {
    rankingBadgeStyle = "netflix"
  } else if (!hasRank && rankingBadgeStyle === "netflix") {
    rankingBadgeStyle = "default"
  }
  // Senza nastro il "colored" deve colorare il badge default (tinta accent
  // come riempimento piatto): il flag viaggia fino al builder, che colora
  // solo questo caso (i default scelti dall'utente restano satinati).
  let rankingBadgeAccent = false
  if (!ribbonEnabled) {
    rankingBadgeAccent = rankingBadgeStyle === "colored"
    rankingBadgeStyle = nonRibbonRankingStyle(rankingBadgeStyle)
  }

  // Extra style — precedence: query `xbs` > saved mapping > config token >
  // server defaults > absent (null = legacy `rs` fallback, byte-identical).
  // A present-but-invalid query value behaves as absent (falls through the
  // chain) so it stays consistent with the cache normalization, which drops
  // it from the key. Stored values are re-validated (legacy garbage passes
  // through to the `rs` fallback instead of breaking the render).
  // Explicit "follow-rank" transport sentinel (user-authorized additive
  // contract): each layer parses to "follow" (explicit own-rank, resolves
  // `null` downstream) | concrete style | undefined (absent/invalid/null =
  // fall through). Old landscape `null` ALWAYS inherits (never shadows);
  // only "follow-rank" shadows the flat. Mapping/token follow obey the same
  // precedence independently; query follow beats everything per contract.
  const parseExtraLayer = (raw: unknown): "follow" | ExtraBadgeStyle | undefined => {
    if (isExtraFollowRank(raw)) return "follow"
    return isExtraBadgeStyle(typeof raw === "string" ? raw : null) ? (raw as ExtraBadgeStyle) : undefined
  }
  const qXbsRaw = q.get("xbs")
  const qXbs = qXbsRaw !== null ? parseExtraLayer(qXbsRaw) : undefined
  const mXbsRaw = m?.extraBadgeStyle as unknown
  const mXbs = mXbsRaw !== undefined ? parseExtraLayer(mXbsRaw) : undefined
  const cXbsRaw = configOverride?.extraBadgeStyle as unknown
  const cXbs = cXbsRaw !== undefined ? parseExtraLayer(cXbsRaw) : undefined
  const landProfile = posterShape === "landscape" ? sd.landscape : null
  let sXbs: "follow" | ExtraBadgeStyle | undefined
  if (landProfile != null && "extraBadgeStyle" in landProfile) {
    const v = (landProfile as { extraBadgeStyle?: unknown }).extraBadgeStyle
    if (isExtraFollowRank(v) || isExtraBadgeStyle(typeof v === "string" ? v : null)) {
      sXbs = parseExtraLayer(v)
    } else {
      // Legacy landscape null/absent/invalid = inherit the flat (byte-identical).
      sXbs = parseExtraLayer(esd.extraBadgeStyle ?? sd.extraBadgeStyle)
    }
  } else {
    sXbs = parseExtraLayer(esd.extraBadgeStyle ?? sd.extraBadgeStyle)
  }
  const resolveExtraWin = (v: "follow" | ExtraBadgeStyle | undefined): ExtraBadgeStyle | "follow" | undefined =>
    v === "follow" ? "follow" : v
  const extraWin = resolveExtraWin(qXbs) ?? resolveExtraWin(mXbs) ?? resolveExtraWin(cXbs) ?? resolveExtraWin(sXbs)
  const extraBadgeStyle: ExtraBadgeStyle | null = extraWin === "follow"
    ? null
    : (normalizeExtraBadgeStyleForRender(extraWin) ?? null)

  // Allineamento Cinematic: vale SOLO in landscape (i portrait restano
  // rigorosamente centrati per contratto — nessun parametro query o default
  // globale deve mai spostarli a sinistra).
  // In landscape: query `align=left|center` > landscape profile override
  // (concrete wins; null/absent = follow the flat) > flat server defaults >
  // "left" (landscape auto). Un flat "center" con profilo assente resta
  // "center" (mai "left" inventato); un flat null (auto) resta "left".
  // Entrambi i rami portrait invariati byte-identici.
  const qAlign = (q.get("align") || "").toLowerCase()
  const rawLandAlign = landProfile != null && "logoAlign" in landProfile
    ? landProfile.logoAlign
    : undefined
  const flatAlign = sd.logoAlign === "left" || sd.logoAlign === "center" ? sd.logoAlign : undefined
  const effAlign = rawLandAlign ?? flatAlign ?? "left"
  const logoAlign: "left" | "center" = posterShape === "landscape"
    ? (qAlign === "left" || qAlign === "center" ? qAlign : effAlign)
    : "center"

  // Fix M3: includere i campi blur salvati nel mapping nella catena di fallback
  // (query > mapping > configOverride > default), come già fatto per badgeGenre/badgeStyle.
  // Prima il mapping salvato con blur custom non veniva mai applicato.
  // Percorso live (`live=1`, Segui-spazio): i parametri assenti seguono lo
  // spazio salvato (vedi badges/blur sotto). Dichiarata qui perché il primo
  // uso (blurEnabled) precede il blocco badges.
  const isLiveFollow = q.get("live") === "1"
  const blurEnabled = q.get("be") !== null
    ? q.get("be") !== "0"
    : (m?.blurEnabled != null ? m.blurEnabled : (configOverride !== null ? configOverride.blurEnabled : (isLiveFollow ? (esd.blurEnabled ?? true) : true)))
  // Clamp espliciti: impediscono a valori estremi (query o config) di arrivare a
  // sharp.blur con sigma enormi o gradienti fuori scala (potenziale DoS CPU).
  // Mapping non-clean senza valori congelati: default per tipo poster (come
  // l'editor all'apertura e gli URL Stremio), non i default globali. Vale solo
  // a language esplicita: i mapping storici senza campo restano sul globale.
  const mappingNonClean = m?.language != null
  const rawGradHeight = q.get("gradHeight") ? Number(q.get("gradHeight")) : NaN
  const blurHeight = Number.isFinite(rawGradHeight)
    ? clamp(rawGradHeight, 5, 100)
    : (m?.gradientHeight != null && Number.isFinite(m.gradientHeight)
        ? clamp(m.gradientHeight, 5, 100)
        : (configOverride !== null ? clamp(configOverride.gradientHeight, 5, 100) : (esd.gradientHeight != null && Number.isFinite(esd.gradientHeight) ? clamp(esd.gradientHeight, 5, 100) : (posterShape === "landscape" ? 20 : (mappingNonClean ? NON_CLEAN_GRADIENT_HEIGHT : 30)))))
  const rawBlur = q.get("blur") ? Number(q.get("blur")) : NaN
  const blurIntensity = Number.isFinite(rawBlur)
    ? clamp(rawBlur, 1, 100)
    : (m?.blurIntensity != null && Number.isFinite(m.blurIntensity)
        ? clamp(m.blurIntensity, 1, 100)
        : (configOverride !== null ? clamp(configOverride.blurIntensity, 1, 100) : (esd.blurIntensity != null && Number.isFinite(esd.blurIntensity) ? clamp(esd.blurIntensity, 1, 100) : 20)))
  // Fade di default: 70 in landscape, 50 nel portrait (look Naturale), 80
  // per i mapping non-clean senza valori congelati (profilo per tipo, come
  // l'altezza 20 — sync con stremio-poster-url e ramo Stremio unmapped).
  const rawBf = q.get("bf") ? Number(q.get("bf")) : NaN
  const blurFade = Number.isFinite(rawBf)
    ? clamp(rawBf, 0, 100)
    : (m?.blurFade != null && Number.isFinite(m.blurFade)
        ? clamp(m.blurFade, 0, 100)
        : (configOverride !== null ? clamp(configOverride.blurFade, 0, 100) : (esd.blurFade != null && Number.isFinite(esd.blurFade) ? clamp(esd.blurFade, 0, 100) : (posterShape === "landscape" ? 70 : (mappingNonClean ? NON_CLEAN_BLUR_FADE : 50)))))
  const rawBd = q.get("bd") ? Number(q.get("bd")) : NaN
  const blurDarkness = Number.isFinite(rawBd)
    ? clamp(rawBd, 0, 100)
    : (m?.blurDarkness != null && Number.isFinite(m.blurDarkness)
        ? clamp(m.blurDarkness, 0, 100)
        : (configOverride !== null ? clamp(configOverride.blurDarkness, 0, 100) : (esd.blurDarkness != null && Number.isFinite(esd.blurDarkness) ? clamp(esd.blurDarkness, 0, 100) : 30)))

  // Intensità tinta 0-100 — stessa catena (query > mapping.landscape >
  // mapping flat > config > defaults(.landscape) > 20). Vale per formato.
  const rawTint = q.get("tint") ? Number(q.get("tint")) : NaN
  const tintStrength = q.get("tint") !== null
    ? (Number.isFinite(rawTint) ? clamp(Math.round(rawTint), 0, 100) : 20)
    : (m?.tintStrength != null && Number.isFinite(m.tintStrength)
        ? clamp(Math.round(m.tintStrength), 0, 100)
        : (configOverride?.tintStrength != null && Number.isFinite(configOverride.tintStrength)
            ? clamp(Math.round(configOverride.tintStrength), 0, 100)
            : (esd.tintStrength != null && Number.isFinite(esd.tintStrength)
                ? clamp(Math.round(esd.tintStrength), 0, 100)
                : 20)))

  // Ombra superiore 0-100 — catena completa (query > mapping.landscape >
  // mapping flat > config > defaults(.landscape) > 50). Stessi clamp anti-DoS.
  const rawTs = q.get("ts") ? Number(q.get("ts")) : NaN
  const topShade = q.get("ts") !== null
    ? (Number.isFinite(rawTs) ? clamp(Math.round(rawTs), 0, 100) : 50)
    : (m?.topShade != null && Number.isFinite(m.topShade)
        ? clamp(Math.round(m.topShade), 0, 100)
        : (configOverride?.topShade != null && Number.isFinite(configOverride.topShade)
            ? clamp(Math.round(configOverride.topShade), 0, 100)
            : (esd.topShade != null && Number.isFinite(esd.topShade)
                ? clamp(Math.round(esd.topShade), 0, 100)
                : 50)))
  // Altezza ombra superiore 0-100 (% canvas) — catena completa (query >
  // mapping.landscape > mapping flat > config > defaults(.landscape) > 25).
  // Stessi clamp anti-DoS. 0 = ombra disattivata (il renderer salta il
  // composite come con forza 0).
  const rawTsh = q.get("tsh") ? Number(q.get("tsh")) : NaN
  const topShadeHeight = q.get("tsh") !== null
    ? (Number.isFinite(rawTsh) ? clamp(Math.round(rawTsh), 0, 100) : 25)
    : (m?.topShadeHeight != null && Number.isFinite(m.topShadeHeight)
        ? clamp(Math.round(m.topShadeHeight), 0, 100)
        : (configOverride?.topShadeHeight != null && Number.isFinite(configOverride.topShadeHeight)
            ? clamp(Math.round(configOverride.topShadeHeight), 0, 100)
            : (esd.topShadeHeight != null && Number.isFinite(esd.topShadeHeight)
                ? clamp(Math.round(esd.topShadeHeight), 0, 100)
                : 25)))

  // Master badge e geometria logo: stessa catena canonica condivisa col
  // best-fit (`resolveLogoFitGeometry`), mai una copia che diverge.
  const { logoScale, logoOffsetX, logoOffsetY, logoAnchor, badgesEnabled } = resolveLogoFitGeometry({
    searchParams: q, mapping, configOverride, sd, hasQuery, showBadges,
  })
  // Ombra portata del logo titolo: query `lsh` > default salvato > spenta.
  const logoShadow = q.get("lsh") !== null ? q.get("lsh") !== "0" : (isLiveFollow && esd.logoShadow !== false)
  const rankingEnabled = q.get("ranking") !== null
    ? q.get("ranking") !== "0"
    : (isLiveFollow
      ? (m?.rankingBadges ?? configOverride?.rankingBadges ?? esd.rankingBadges ?? sd.rankingBadges ?? rankingBadges)
      : (hasQuery
      ? (configOverride !== null
        ? configOverride.rankingBadges
        : (m?.rankingBadges ?? rankingBadges))
      : true))

  // Componenti badge genere/rating — precedenza: query `bg/by/br` > mapping
  // effettivo per formato > config token/profilo > server defaults > true (tutti ON di default).
  const qBg = q.get("bg")
  const qBy = q.get("by")
  const qBr = q.get("br")
  const qBq = q.get("bq")
  const badgeGenre = qBg !== null ? qBg !== "0" : (m?.badgeGenre ?? configOverride?.badgeGenre ?? esd.badgeGenre ?? sd.badgeGenre ?? true)
  const badgeYear = qBy !== null ? qBy !== "0" : (m?.badgeYear ?? configOverride?.badgeYear ?? esd.badgeYear ?? sd.badgeYear ?? true)
  const badgeRating = qBr !== null ? qBr !== "0" : (m?.badgeRating ?? configOverride?.badgeRating ?? esd.badgeRating ?? sd.badgeRating ?? true)
  const badgeQuality = qBq !== null ? qBq !== "0" : (m?.badgeQuality ?? configOverride?.badgeQuality ?? esd.badgeQuality ?? sd.badgeQuality ?? true)
  // Abbreviazione generi (Sci-Fi, Docu, ...): query `gs=1` > config token > server defaults > off.
  const qGs = q.get("gs")
  const genreShort = qGs !== null ? qGs === "1" : (configOverride?.badgeGenreShort ?? esd.badgeGenreShort ?? sd.badgeGenreShort ?? false)
  // Selezione generi mostrati: `gskip=1` salta Animation (id 16) se esistono
  // altri generi; `g2=1` aggiunge il secondo genere della stessa selezione.
  // Solo globali, stessa catena di `gs` (query esplicita vince su tutto,
  // incluso un OFF staged che deve prevalere sul default salvato).
  const { skipAnimationGenre, secondGenre } = resolveGenreSelectionFlags({
    searchParams: q,
    tokenSkipAnimation: configOverride?.badgeSkipAnimationGenre,
    tokenSecondGenre: configOverride?.badgeSecondGenre,
    effectiveSkipAnimation: esd.badgeSkipAnimationGenre,
    effectiveSecondGenre: esd.badgeSecondGenre,
    flatSkipAnimation: sd.badgeSkipAnimationGenre,
    flatSecondGenre: sd.badgeSecondGenre,
  })

  // Badge età (classificazione regionale testuale) — per-shape con
  // per-titolo via resolveAgeBadgeRequest (unico punto di verità con la
  // route, che lo riusa per il gating del fetch): default OFF = nessun
  // fetch TMDB extra e nessun cambio di resa finché non abilitato.
  const { ageBadge, ageCountry, ageBadgeStyle } = resolveAgeBadgeRequest(q, configOverride, esd, sd, m)

  // Modalità del top-badge premi (`awardstyle`) — stessa catena per-shape con
  // per-titolo dello stile età: query > mapping effettivo per formato > config
  // token > defaults effettivi per forma > flat > "badge".
  const awardBadgeStyle = resolveAwardBadgeStyle(q, configOverride, esd, sd, m)

  // Minimum streaming quality tier — chain: query `qmin` > effective
  // per-shape defaults > "SD" (show all). Invalid values → default. No
  // per-title/config override (mappings lack the field).
  const minQuality: StreamQuality = parseMinQuality(q.get("qmin")) ?? parseMinQuality(esd.minQuality ?? sd.minQuality ?? null) ?? "SD"

  // Sash order — chain: query `sash` (ordered subset, unlisted = off) >
  // effective per-shape defaults > default. Invalid tokens ignored, never
  // garbage. Explicit `[]` = all off (valid state).
  const sashOrder: SashBucket[] = parseSashOrder(q.get("sash"))
    ?? normalizeSashOrder(esd.sashOrder ?? sd.sashOrder) ?? [...DEFAULT_SASH_ORDER]

  // Space-wide automatic exclusions — chain: query `dct`/`dnet`
  // (comma-separated allowlist IDs, unlisted = enabled) > config token >
  // server defaults (flat, shared across shapes) > [] (historical).
  // Sanitized at every level: unknown IDs never reach the render.
  const rawDct = q.get("dct")
  const disabledContentTags: string[] = rawDct !== null
    ? sanitizeDisabledContentTags(rawDct.split(","))
    : sanitizeDisabledContentTags(configOverride?.disabledContentTags ?? sd.disabledContentTags ?? [])
  const rawDnet = q.get("dnet")
  const disabledNetworks: string[] = rawDnet !== null
    ? sanitizeDisabledNetworks(rawDnet.split(","))
    : sanitizeDisabledNetworks(configOverride?.disabledNetworks ?? sd.disabledNetworks ?? [])
  // "Dove guardare" — catena: query `wp`/`wpr` > config token > server defaults > OFF / paese
  // del poster. Regione sanitizzata a ogni livello (garbage cade al successivo).
  // Shared helper: the poster route starts this fetch early (parallel to
  // fetchRenderData); both call sites must resolve identically.
  const { watchProviders, watchRegion } = resolveWatchProvidersSelection({
    searchParams: q, posterShape, configOverride, sd,
  })
  // Numero icone — query `wpm` (1..6) > server defaults > 3.
  // Per forma: il profilo landscape (esd) vince sul flat; il paese landscape
  // esplicito ("" = paese del poster) batte anche il config token (flat).
  const watchProvidersMax: number = sanitizeWatchMax(q.get("wpm")) ?? sanitizeWatchMax(esd.watchProvidersMax) ?? sanitizeWatchMax(sd.watchProvidersMax) ?? DEFAULT_WATCH_MAX
  // Icona tipo — query `ti` > default per forma (`typeIcon` portrait / `typeIconLandscape`) > OFF.
  const rawTi = q.get("ti")
  const typeIcon: boolean = rawTi !== null
    ? rawTi !== "0"
    : ((posterShape === "landscape" ? sd.typeIconLandscape : sd.typeIcon) ?? false)

  // Custom rating provider row (display) — precedence: query `cr` > mapping
  // effettivo per formato > config token/profile > effective per-shape defaults > true
  // (ON by default). Rendering still requires a configured provider (env).
  const qCr = q.get("cr")
  const customRatings = qCr !== null ? qCr !== "0" : (m?.customRatings ?? configOverride?.customRatings ?? esd.customRatings ?? sd.customRatings ?? true)

  // Fonti voto medio ★ — catena canonica: query `rsrc` > mapping per-titolo >
  // config token > server defaults > IMDb-only. Stessa dell'URL Stremio.
  const ratingSources: string[] = resolveRatingSources(
    q.get("rsrc"),
    mapping?.ratingSources,
    configOverride?.ratingSources,
    sd.ratingSources,
  )

  // Separate ratings column — same chain (query `sep` > mapping effettivo per
  // formato > config > effective per-shape defaults > false, see resolveSeparateRatingsEnabled).
  // Both canvases: the column follows the quality badge in landscape too.
  const separateRatings = resolveSeparateRatingsEnabled(q, mapping, configOverride, esd, sd, posterShape)

  // Layout dei rating separati — catena query > mapping effettivo per formato
  // > config > defaults effettivi > "column" (vedi resolveSeparateRatingsStyle).
  const separateRatingsStyle = resolveSeparateRatingsStyle(q, mapping, configOverride, sd, posterShape)

  // Graphical poster layout — catena query > mapping effettivo per formato
  // > config > defaults effettivi > "standard" (vedi resolvePosterLayout).
  const posterLayout = resolvePosterLayout(q, mapping, configOverride, sd, posterShape)

  // Fresh apply scope — stessa catena (vedi resolvePosterFreshScope).
  const posterFreshScope = resolvePosterFreshScope(q, mapping, configOverride, sd, posterShape)

  // Layout del gruppo qualità — stessa catena di freshScope (vedi
  // resolveQualityGroupLayoutConfig). Default "stacked" = colonna storica.
  const qualityGroupLayout = resolveQualityGroupLayoutConfig(q, mapping, configOverride, sd, posterShape)

  // Badge style — confinamento della query string al union type: valori non validi
  // cadono sul default (il renderer in passato li trattava come "shadow" nel ramo else).
  // Catena: query `bs` > mapping effettivo per formato > config token >
  // server defaults (i default per-formato scelgono lo stile landscape).
  // Un `shadow` landscape-owned esplicito vince su token/defaults diversi
  // (resta la resa storica, non un fallback); il flat `shadow` resta assente.
  const ownedLandscapeBs = ownedLandscapeEnum<BadgeStyle>(mapping, posterShape, "badgeStyle", isBadgeStyle)
  // Query `bs` is usable ONLY when it is a valid BadgeStyle: an invalid/non-empty
  // value must not block the mapping/config/default fallback (render falls
  // through the chain, identical to an absent query) — otherwise the cache key
  // (which drops invalid bs) would collide with a different render.
  const qBsValid = isBadgeStyle(q.get("bs") ?? undefined) ? (q.get("bs") as string) : undefined
  const rawBs = qBsValid
    || ownedLandscapeBs
    || (m?.badgeStyle && m.badgeStyle !== "shadow" ? m.badgeStyle : undefined)
    || configOverride?.badgeStyle
    || esd.badgeStyle
    || sd.badgeStyle
  let badgeStyle: BadgeStyle = isBadgeStyle(rawBs) ? rawBs : DEFAULT_BADGE_STYLE
  // Stile "bar" non disponibile in landscape (full-width incoerente con
  // l'ancoraggio basso-destra 16:9): degrada a shadow come il ranking bar
  // degrada a default. Vale per preview e Stremio (stesso endpoint).
  if (posterShape === "landscape" && (isFullWidthGenreStyle(badgeStyle) || badgeStyle === "stacked")) badgeStyle = DEFAULT_BADGE_STYLE

  // Stile icone qualità — catena: query `qbs` > mapping effettivo per formato >
  // config token > server defaults > "standard". Valori non validi → standard.
  // La query usa `??` e non `||` (come `bfont`): `?qbs=` (stringa vuota) è un
  // valore presente ma invalido → standard esplicito, cioè lo stesso contratto
  // fail-closed della chiave cache (`normalizePosterCacheParams` e hardening:
  // presente-invalido → "standard"). Con `||` cadrebbe sui livelli successivi
  // (es. mapping `mono`) con la stessa chiave di `qbs=standard` ma byte
  // diversi (cache poisoning). I livelli non-query sono enum/null validati,
  // quindi `??` è equivalente a `||` per loro.
  const rawQbs = q.get("qbs")
    ?? m?.qualityBadgeStyle
    ?? configOverride?.qualityBadgeStyle
    ?? esd.qualityBadgeStyle
    ?? sd.qualityBadgeStyle
  const qualityBadgeStyle: QualityBadgeStyle = isQualityBadgeStyle(rawQbs) ? rawQbs : DEFAULT_QUALITY_BADGE_STYLE

  // Font dei testi badge — stessa catena degli stili: query `bfont` >
  // mapping effettivo per formato (non-"inter" = override, come "shadow" per badgeStyle) >
  // config token > server defaults > "inter". Un `inter` landscape-owned
  // esplicito vince su token/defaults diversi (resta Inter storico);
  // il flat `inter` resta assente. Valori non validi → inter
  // (resa storica, URL esistenti invariati). La query usa `??` e non `||`:
  // `?bfont=` (stringa vuota) è un valore presente ma invalido → inter, come
  // lo normalizza la chiave cache; con `||` cadrebbe sui default (es. Oswald)
  // con la stessa chiave di `bfont=inter` ma byte diversi.
  const ownedLandscapeBfont = ownedLandscapeEnum<BadgeFont>(mapping, posterShape, "badgeFont", isBadgeFont)
  const rawBfont =
    q.get("bfont") ??
    ownedLandscapeBfont ??
    (m?.badgeFont && m.badgeFont !== "inter" ? m.badgeFont : undefined) ??
    configOverride?.badgeFont ??
    esd.badgeFont ??
    sd.badgeFont
  const badgeFont: BadgeFont = isBadgeFont(rawBfont) ? rawBfont : DEFAULT_BADGE_FONT

  // Maiuscolo badge sotto/sopra: query `ucaseb`/`ucaset` ("1"/"0" espliciti;
  // altro = assente) > config token > server defaults > false. Solo globale:
  // nessun override per-titolo/per-forma (come `autoWordmark`).
  const uppercaseBottom = resolveUppercaseFlag(q, "ucaseb", configOverride?.uppercaseBottom, sd.uppercaseBottom)
  const genreSeparator = resolveGenreSeparator(q, configOverride?.genreSeparator, sd.genreSeparator)
  const genreStarTone = resolveGenreStarTone(q, configOverride?.genreStarTone, sd.genreStarTone)
  const uppercaseTop = resolveUppercaseFlag(q, "ucaset", configOverride?.uppercaseTop, sd.uppercaseTop)
  const separateNativeScale = resolveSeparateNativeScale(q, configOverride?.separateNativeScale, sd.separateNativeScale)
  const sepColor = resolveSepColor(q, configOverride?.sepColor, sd.sepColor)

  // Badge superiore — stessa catena di blur/gradient (query > mapping > config
  // > server defaults > default), stessi bound del logo (scala %, offset px).
  const qTScaleNum = q.get("tscale") ? Number(q.get("tscale")) : NaN
  const resolvedTopBadgeScale = q.get("tscale") !== null
    ? (Number.isFinite(qTScaleNum) && qTScaleNum !== 0 ? clamp(Math.round(qTScaleNum), 10, 200) : 100)
    : (m?.topBadgeScale != null && Number.isFinite(m.topBadgeScale)
        ? clamp(Math.round(m.topBadgeScale), 10, 200)
        : (configOverride?.topBadgeScale != null && Number.isFinite(configOverride.topBadgeScale)
            ? clamp(Math.round(configOverride.topBadgeScale), 10, 200)
            : (esd.topBadgeScale != null && Number.isFinite(esd.topBadgeScale)
                ? clamp(Math.round(esd.topBadgeScale), 10, 200)
                : 100)))
  const qToxNum = q.get("tox") ? Number(q.get("tox")) : NaN
  const resolvedTopBadgeOffsetX = q.get("tox") !== null
    ? (Number.isFinite(qToxNum) ? clamp(Math.round(qToxNum), -2000, 2000) : 0)
    : (m?.topBadgeOffsetX ?? configOverride?.topBadgeOffsetX ?? esd.topBadgeOffsetX ?? 0)
  const qToyNum = q.get("toy") ? Number(q.get("toy")) : NaN
  const resolvedTopBadgeOffsetY = q.get("toy") !== null
    ? (Number.isFinite(qToyNum) ? clamp(Math.round(qToyNum), -2000, 2000) : 0)
    : (m?.topBadgeOffsetY ?? configOverride?.topBadgeOffsetY ?? esd.topBadgeOffsetY ?? 0)
  // Factory tuning per stile di CLASSIFICA (additivo, solo `split` ne ha una
  // diversa): applicato DOPO la catena, asse per asse, sui soli valori ancora
  // NEUTRALI (100/0/0) — che sono l'unico marcatore osservabile di "tuning mai
  // scritto" (l'editor emette sempre i tre param e ogni save persiste il trio
  // live, vedi `applyRankingBadgeFactoryTuning`). Ogni valore non-neutro
  // scritto in query/mapping/token/defaults vince intatto; gli altri stili
  // restano 100/0/0 byte-identici. Il fallback legacy dell'extra superiore
  // (tuning EXTRA assente) usa gli stessi valori: con `split` l'intero slot
  // superiore segue la posizione factory, senza un secondo default.
  const {
    scale: topBadgeScale,
    offsetX: topBadgeOffsetX,
    offsetY: topBadgeOffsetY,
  } = applyRankingBadgeFactoryTuning(rankingBadgeStyle, {
    scale: resolvedTopBadgeScale,
    offsetX: resolvedTopBadgeOffsetX,
    offsetY: resolvedTopBadgeOffsetY,
  })

  // Badge extra superiore — stessa catena (query > mapping per-shape > config
  // token > defaults per-shape), ma NULLABLE con fallback legacy: assente
  // ovunque (o query invalida) = null e il render usa il tuning classifica.
  // Mai default 100/0 baked qui: il fallback vive al sito d'uso per kind.
  const qExScaleNum = q.get("exscale") ? Number(q.get("exscale")) : NaN
  const extraBadgeScale = q.get("exscale") !== null
    ? (Number.isFinite(qExScaleNum) && qExScaleNum !== 0 ? clamp(Math.round(qExScaleNum), 10, 200) : null)
    : (m?.extraBadgeScale != null && Number.isFinite(m.extraBadgeScale)
        ? clamp(Math.round(m.extraBadgeScale), 10, 200)
        : (configOverride?.extraBadgeScale != null && Number.isFinite(configOverride.extraBadgeScale)
            ? clamp(Math.round(configOverride.extraBadgeScale), 10, 200)
            : (esd.extraBadgeScale != null && Number.isFinite(esd.extraBadgeScale)
                ? clamp(Math.round(esd.extraBadgeScale), 10, 200)
                : null)))
  const qExoxNum = q.get("exox") ? Number(q.get("exox")) : NaN
  const extraBadgeOffsetX = q.get("exox") !== null
    ? (Number.isFinite(qExoxNum) ? clamp(Math.round(qExoxNum), -2000, 2000) : null)
    : (m?.extraBadgeOffsetX ?? configOverride?.extraBadgeOffsetX ?? esd.extraBadgeOffsetX ?? null)
  const qExoyNum = q.get("exoy") ? Number(q.get("exoy")) : NaN
  const extraBadgeOffsetY = q.get("exoy") !== null
    ? (Number.isFinite(qExoyNum) ? clamp(Math.round(qExoyNum), -2000, 2000) : null)
    : (m?.extraBadgeOffsetY ?? configOverride?.extraBadgeOffsetY ?? esd.extraBadgeOffsetY ?? null)

  // Badge genere/rating in basso — stessa catena (query > mapping > config >
  // server defaults > default), stessi bound della scala (%, 10..200).
  const qGScaleNum = q.get("gscale") ? Number(q.get("gscale")) : NaN
  const genreBadgeScale = q.get("gscale") !== null
    ? (Number.isFinite(qGScaleNum) && qGScaleNum !== 0 ? clamp(Math.round(qGScaleNum), 10, 200) : 100)
    : (m?.genreBadgeScale != null && Number.isFinite(m.genreBadgeScale)
        ? clamp(Math.round(m.genreBadgeScale), 10, 200)
        : (configOverride?.genreBadgeScale != null && Number.isFinite(configOverride.genreBadgeScale)
            ? clamp(Math.round(configOverride.genreBadgeScale), 10, 200)
            : (esd.genreBadgeScale != null && Number.isFinite(esd.genreBadgeScale)
                ? clamp(Math.round(esd.genreBadgeScale), 10, 200)
                : 100)))

  // Offset badge genere — stessa catena, clamp px come il logo.
  const qGoxNum = q.get("gox") ? Number(q.get("gox")) : NaN
  const genreBadgeOffsetX = q.get("gox") !== null
    ? (Number.isFinite(qGoxNum) ? clamp(Math.round(qGoxNum), -2000, 2000) : 0)
    : (m?.genreBadgeOffsetX ?? configOverride?.genreBadgeOffsetX ?? esd.genreBadgeOffsetX ?? 0)
  const qGoyNum = q.get("goy") ? Number(q.get("goy")) : NaN
  const genreBadgeOffsetY = q.get("goy") !== null
    ? (Number.isFinite(qGoyNum) ? clamp(Math.round(qGoyNum), -2000, 2000) : 0)
    : (m?.genreBadgeOffsetY ?? configOverride?.genreBadgeOffsetY ?? esd.genreBadgeOffsetY ?? 0)

  // Badge qualità streaming — stessa catena, stessi bound (%, 10..200).
  const qQScaleNum = q.get("qscale") ? Number(q.get("qscale")) : NaN
  const qualityBadgeScale = q.get("qscale") !== null
    ? (Number.isFinite(qQScaleNum) && qQScaleNum !== 0 ? clamp(Math.round(qQScaleNum), 10, 200) : 100)
    : (m?.qualityBadgeScale != null && Number.isFinite(m.qualityBadgeScale)
        ? clamp(Math.round(m.qualityBadgeScale), 10, 200)
        : (configOverride?.qualityBadgeScale != null && Number.isFinite(configOverride.qualityBadgeScale)
            ? clamp(Math.round(configOverride.qualityBadgeScale), 10, 200)
            : (esd.qualityBadgeScale != null && Number.isFinite(esd.qualityBadgeScale)
                ? clamp(Math.round(esd.qualityBadgeScale), 10, 200)
                : 100)))

  // Offset badge qualità — stessa catena, clamp px come il logo. Fallback di
  // formato: portrait (Verticale) -10/+10, landscape (Orizzontale) 0/0 — gli
  // espliciti (query/mapping/config/defaults, incluso 0) vincono sempre.
  const qQoxNum = q.get("qox") ? Number(q.get("qox")) : NaN
  const qualityBadgeOffsetX = q.get("qox") !== null
    ? (Number.isFinite(qQoxNum) ? clamp(Math.round(qQoxNum), -2000, 2000) : 0)
    : (m?.qualityBadgeOffsetX ?? configOverride?.qualityBadgeOffsetX ?? esd.qualityBadgeOffsetX ?? getQualityBadgeOffsetDefault(posterShape, "x"))
  const qQoyNum = q.get("qoy") ? Number(q.get("qoy")) : NaN
  const qualityBadgeOffsetY = q.get("qoy") !== null
    ? (Number.isFinite(qQoyNum) ? clamp(Math.round(qQoyNum), -2000, 2000) : 0)
    : (m?.qualityBadgeOffsetY ?? configOverride?.qualityBadgeOffsetY ?? esd.qualityBadgeOffsetY ?? getQualityBadgeOffsetDefault(posterShape, "y"))

  // Colonna rating separati — stessa catena, stessi bound (%, 10..200).
  // Default unico 130 per tutti gli stili (solo fallthrough "tutto assente").
  // Query presente ma invalida → 130 (coerente col nuovo default; range/clamp
  // invariati). Esplicito (incluso 100) da query/mapping/token/defaults vince.
  const qSepScaleNum = q.get("sepscale") ? Number(q.get("sepscale")) : NaN
  const separateBadgeScale = q.get("sepscale") !== null
    ? (Number.isFinite(qSepScaleNum) && qSepScaleNum !== 0 ? clamp(Math.round(qSepScaleNum), 10, 200) : getSeparateBadgeDefaultScale(separateRatingsStyle))
    : (m?.separateBadgeScale != null && Number.isFinite(m.separateBadgeScale)
        ? clamp(Math.round(m.separateBadgeScale), 10, 200)
        : (configOverride?.separateBadgeScale != null && Number.isFinite(configOverride.separateBadgeScale)
            ? clamp(Math.round(configOverride.separateBadgeScale), 10, 200)
            : (esd.separateBadgeScale != null && Number.isFinite(esd.separateBadgeScale)
                ? clamp(Math.round(esd.separateBadgeScale), 10, 200)
                : getSeparateBadgeDefaultScale(separateRatingsStyle))))

  // Offset gruppo rating separati — stessa catena (query > mapping effettivo
  // per formato > config token > defaults effettivi > 0), clamp px come gli
  // altri offset. Muovono l'intero gruppo (mai i singoli provider).
  const qSepoxNum = q.get("sepox") ? Number(q.get("sepox")) : NaN
  const separateBadgeOffsetX = q.get("sepox") !== null
    ? (Number.isFinite(qSepoxNum) ? clamp(Math.round(qSepoxNum), -2000, 2000) : 0)
    : (m?.separateBadgeOffsetX ?? configOverride?.separateBadgeOffsetX ?? esd.separateBadgeOffsetX ?? 0)
  const qSepoyNum = q.get("sepoy") ? Number(q.get("sepoy")) : NaN
  const separateBadgeOffsetY = q.get("sepoy") !== null
    ? (Number.isFinite(qSepoyNum) ? clamp(Math.round(qSepoyNum), -2000, 2000) : 0)
    : (m?.separateBadgeOffsetY ?? configOverride?.separateBadgeOffsetY ?? esd.separateBadgeOffsetY ?? 0)

  // Per-ITEM corrections (single rating pill / single quality-AV mark) — same
  // chain as the group geometry: query `bit` > mapping effettivo per formato >
  // config token > effective per-shape defaults > none. The stored form is the
  // canonical string (`badge-item-transforms`): every level is parsed with the
  // same lenient schema, so garbage/unknown identities collapse onto "no
  // correction" instead of reaching the render. Absent everywhere = automatic
  // layout (existing URLs and posters stay byte-identical).
  // `esd` is ALREADY shape-effective (the flat values, overlaid by the owned
  // landscape profile keys — including an explicit `null`), exactly like the
  // other geometry keys above: an owned `null` is the preset-owned "automatic"
  // marker and MUST win. A `?? sd.badgeItemTransforms` tail would resurrect the
  // portrait flat corrections over it, so the rendered poster would keep nudges
  // the WYSIWYG preview (and every preset-apply consumer) already cleared.
  const qBit = q.get("bit")
  const badgeItemTransformsRaw = qBit !== null
    ? qBit
    : (m?.badgeItemTransforms ?? configOverride?.badgeItemTransforms ?? esd.badgeItemTransforms ?? null)
  const badgeItemTransforms = parseBadgeItemTransforms(badgeItemTransformsRaw)

  // Fallback-layout geometry (`fbg`): query > config token > effective
  // per-shape defaults > none. Global only (per-title geometry stays shared by
  // both layouts); absent = fallback layout inherits the ranked geometry.
  const qFbg = q.get("fbg")
  // The title's own geometry beats the global profile. With an explicit `fbg=`
  // only the title values the query does not override still count (URL
  // templates omit the logo triple, so the mapping's logo must survive).
  const titleGeometry = m && qFbg !== null
    ? Object.fromEntries(Object.entries(m).filter(([key]) => {
        const param = GEOMETRY_QUERY_PARAMS[key]
        return !param || !q.get(param)
      }))
    : m
  // Same precedence as the render chains: the token wins where defined, except
  // for the logo triple, which never reads it.
  const globalGeometry = {
    ...esd,
    ...Object.fromEntries(Object.entries(configOverride ?? {}).filter(([key, v]) => v != null && !key.startsWith("logo"))),
  }
  const fallbackGeometry = dropTitleOwnedGeometry(
    parseFallbackGeometry(qFbg !== null ? qFbg : (configOverride?.fallbackGeometry ?? esd.fallbackGeometry ?? null)),
    titleGeometry,
    globalGeometry,
    posterShape,
  )

  // Logo network — stessa catena, stessi bound (%, 10..200).
  const qNScaleNum = q.get("netscale") ? Number(q.get("netscale")) : NaN
  const networkLogoScale = q.get("netscale") !== null
    ? (Number.isFinite(qNScaleNum) && qNScaleNum !== 0 ? clamp(Math.round(qNScaleNum), 10, 200) : 100)
    : (m?.networkLogoScale != null && Number.isFinite(m.networkLogoScale)
        ? clamp(Math.round(m.networkLogoScale), 10, 200)
        : (configOverride?.networkLogoScale != null && Number.isFinite(configOverride.networkLogoScale)
            ? clamp(Math.round(configOverride.networkLogoScale), 10, 200)
            : (esd.networkLogoScale != null && Number.isFinite(esd.networkLogoScale)
                ? clamp(Math.round(esd.networkLogoScale), 10, 200)
                : 100)))

  // Offset logo network — stessa catena, clamp px come il logo. In landscape
  // la risoluzione esclude i flat di un layer fixed (follow===false): sono
  // assoluti di un'altra shape e non devono rientrare come relativi
  // (vedi network-follow.ts); il portrait resta sul ramo storico byte-identico.
  const landNetOffsets = posterShape === "landscape"
    ? resolveLandscapeNetworkOffsets(q, mapping, configOverride, sd)
    : null
  const qNoxNum = q.get("nox") ? Number(q.get("nox")) : NaN
  // Flat di un layer fixed (follow===false) esclusi anche qui: sono assoluti
  // della loro shape, mai offset relativi (mode switch/reset a 0,0).
  const mNoxOff = mapping?.networkLogoFollowTitle === false ? undefined : m?.networkLogoOffsetX
  const cNoxOff = configOverride?.networkLogoFollowTitle === false
    ? undefined
    : configOverride?.networkLogoOffsetX
  const sNoxOff = sd.networkLogoFollowTitle === false ? undefined : esd.networkLogoOffsetX
  const networkLogoOffsetX = landNetOffsets
    ? landNetOffsets.x
    : (q.get("nox") !== null
      ? (Number.isFinite(qNoxNum) ? clamp(Math.round(qNoxNum), -2000, 2000) : 0)
      : (mNoxOff ?? cNoxOff ?? sNoxOff ?? 0))
  const qNoyNum = q.get("noy") ? Number(q.get("noy")) : NaN
  const mNoyOff = mapping?.networkLogoFollowTitle === false ? undefined : m?.networkLogoOffsetY
  const cNoyOff = configOverride?.networkLogoFollowTitle === false
    ? undefined
    : configOverride?.networkLogoOffsetY
  const sNoyOff = sd.networkLogoFollowTitle === false ? undefined : esd.networkLogoOffsetY
  const networkLogoOffsetY = landNetOffsets
    ? landNetOffsets.y
    : (q.get("noy") !== null
      ? (Number.isFinite(qNoyNum) ? clamp(Math.round(qNoyNum), -2000, 2000) : 0)
      : (mNoyOff ?? cNoyOff ?? sNoyOff ?? 0))

  // Prefixed labels (`__badge.*`) resolve in the request language — a
  // `__badge.anime` customBadge from a config token used to reach the
  // renderer literally (preview desync). The canonical next-episode identity
  // passes through verbatim: the renderer resolves it to the CURRENT dated
  // label (or nothing when elapsed), never to a `{date}` placeholder.
  const rawExtra = q.get("extra") || configOverride?.customBadge || null
  const queryExtra = rawExtra === NEXT_EPISODE_BADGE_KEY
    ? rawExtra
    : rawExtra ? resolveLabelFor(rawExtra, input.lang || "it") : null
  const rawNetLogo = q.get("netLogo")
  const networkLogo: boolean = rawNetLogo !== null
    ? rawNetLogo !== "0"
    : (m?.networkLogo ?? (configOverride !== null ? configOverride.networkLogo : undefined) ?? esd.networkLogo ?? sd.networkLogo ?? true)
  const qNetLogo = networkLogo ? (rawNetLogo ?? (configOverride !== null ? (configOverride.networkLogo ? "1" : null) : null)) : "0"
  // Posizione logo network: query esplicita (auto/top/tl/tr) vince sempre;
  // poi il valore effettivo per formato (profilo landscape vince sul flat),
  // poi config token, poi server defaults. Assente o garbage cade al livello successivo della catena.
  const qNetPosRaw = q.get("netPos")
  const qNetPosNorm = (qNetPosRaw || "").toLowerCase()
  const savedNetPos = isNetworkLogoPosition(m?.networkLogoPosition) ? (m?.networkLogoPosition ?? null) : null
  const configNetPos = isNetworkLogoPosition(configOverride?.networkLogoPosition) ? (configOverride?.networkLogoPosition ?? null) : null
  const defaultsNetPos = esd.networkLogoPosition ?? sd.networkLogoPosition
  const networkLogoPosition: NetworkLogoPosition = isNetworkLogoPosition(qNetPosNorm)
    ? qNetPosNorm
    : (savedNetPos ?? configNetPos ?? (isNetworkLogoPosition(defaultsNetPos) ? defaultsNetPos : "auto"))
  // logoAnchor arriva da `resolveLogoFitGeometry` (catena unica con il
  // best-fit): qui restano solo le altre ancore.
  const qualityAnchor: QualityAnchor = resolveQualityAnchor({
    query: q.get("qanc"),
    mapping: m?.qualityAnchor,
    config: configOverride?.qualityAnchor,
    defaults: esd.qualityAnchor ?? sd.qualityAnchor,
  })
  // separateAnchor (`sepanc`): stessa catena di qanc, senza above/below.
  const separateAnchor: SeparateAnchor = resolveSeparateAnchor({
    query: q.get("sepanc"),
    mapping: m?.separateAnchor,
    config: configOverride?.separateAnchor,
    defaults: esd.separateAnchor ?? sd.separateAnchor,
  })
  const topBadgeAnchor: TopBadgeAnchor = resolveTopBadgeAnchor({
    query: q.get("tanc"),
    mapping: m?.topBadgeAnchor,
    config: configOverride?.topBadgeAnchor,
    defaults: esd.topBadgeAnchor ?? sd.topBadgeAnchor,
  })
  const extraBadgeAnchor: ExtraBadgeAnchor = resolveExtraBadgeAnchor({
    query: q.get("xanc"),
    mapping: m?.extraBadgeAnchor,
    config: configOverride?.extraBadgeAnchor,
    defaults: esd.extraBadgeAnchor ?? sd.extraBadgeAnchor,
  })
  const bottomAnchor: BottomAnchor = resolveBottomAnchor({
    query: q.get("banc"),
    mapping: m?.bottomAnchor,
    config: configOverride?.bottomAnchor,
    defaults: esd.bottomAnchor ?? sd.bottomAnchor,
  })
  // Ribbon side: explicit query wins, then config token, then live spaces
  // follow effective defaults. Otherwise portrait keeps the legacy behavior
  // (saved flat side ignored). Landscape follows the documented per-shape
  // profile contract (`sd.landscape` wins per key, absent/null inherits the
  // flat — `.agents/render-params.md`, "Badge per formato"): both the preview
  // URL builder and the Stremio URL builder already inherit the flat side in
  // landscape, so ignoring it here made a query-less landscape render left
  // while the delivered URL said right. Fail-closed: anything but the literal
  // "right" stays left.
  const qSide = q.get("side")
  const landscapeRibbonSide = posterShape === "landscape"
    ? (sd.landscape?.ribbonSide ?? sd.ribbonSide)
    : undefined
  const ribbonSide: "left" | "right" = qSide === "right"
    ? "right"
    : qSide === "left"
      ? "left"
      : ((configOverride?.ribbonSide ?? (isLiveFollow ? (esd.ribbonSide ?? sd.ribbonSide) : landscapeRibbonSide)) === "right" ? "right" : "left")

  // Pre-release pre-digital (movies only): query `pre` > config token >
  // effective per-shape defaults > false. No per-title override.
  const qPre = q.get("pre")
  const preRelease = qPre !== null ? qPre !== "0" : (configOverride?.preRelease ?? esd.preRelease ?? sd.preRelease ?? false)

  // Effetti pre-digitale: query `prefx` > config token > defaults > tutti ON.
  const preEffects = parsePreEffects(q.get("prefx") ?? configOverride?.preEffects ?? esd.preEffects ?? sd.preEffects)

  // Nascondi logo film: solo query `hideLogo=1` (banner Nuvio), default false.
  // Nessuna catena mapping/config: non esiste il concetto per-titolo/globale.
  const qHideLogo = q.get("hideLogo")
  const hideLogo = qHideLogo !== null ? qHideLogo !== "0" : false

  // Cornice stagionale — nessuna catena config/defaults. Solo il banner
  // pulito (canvas landscape + `hideLogo`, senza logo per i client che lo
  // sovrappongono da catalogo) resta sempre senza cornice anche con `theme=`
  // esplicito: nessun asset viene stirato e i byte restano quelli storici. Un
  // portrait con `hideLogo` conserva invece la cornice (`hideLogo` nasconde
  // solo il logo, mai il frame).
  // Precedenza effettiva (vedi resolveSeasonalTheme +
  // resolveEffectiveSeasonalTheme):
  // - preview effettiva autorizzata (`isPreview`, mai declassata): vince il
  //   `theme=` staged (valore effettivo gia risolto dal builder via
  //   resolveEffectiveSeasonalTheme: esplicita a tema, `none` = assente,
  //   Automatica = lista di origine); il mapping salvato e ignorato cosi lo
  //   staged non resuscita mai il salvato prima del save — WYSIWYG;
  // - resto (Stremio, preview declassata, URL bookmark): la scelta per-titolo
  //   salvata vince sul `theme` effimero di lista (`none` sopprime,
  //   assente = Automatica segue la lista).
  const seasonalTheme = hideLogo && posterShape === "landscape"
    ? null
    : isPreview
      ? resolveSeasonalTheme(q, posterShape)
      : resolveEffectiveSeasonalTheme(
        mapping?.seasonalTheme ?? null,
        resolveSeasonalTheme(q, posterShape),
      )

  // Follow network: toggle semplice + coordinate assolute riusate da
  // nox/noy (interpretazione condizionata al follow, vedi sopra). Il follow
  // è effettivo solo con coordinate fisse configurate per la shape:
  // spento-senza-coords rende follow, mai una modalità falsa incoerente.
  const networkFollowRaw = resolveNetworkFollowTitle(q, mapping, configOverride, sd, posterShape)
  const networkFixed = resolveNetworkFixedCoords(q, mapping, configOverride, sd, posterShape)
  const networkLogoFollowTitle = resolveEffectiveNetworkFollow(networkFollowRaw, networkFixed)
  // Cornice qualità (`qfr`): "0" = none esplicito (ferma la catena); garbage =
  // assente. Solo portrait (landscape: nessuna cornice).
  // Landscape: SOLO le chiavi `*FrameLandscape` (mai le portrait).
  const frames = posterShape === "landscape"
    ? resolveFrames({
      network: [q.get("nfr"), m?.networkFrameLandscape, configOverride?.networkFrameLandscape, esd.networkFrameLandscape ?? sd.networkFrameLandscape],
      quality: [q.get("qfr"), m?.qualityFrameLandscape, configOverride?.qualityFrameLandscape, esd.qualityFrameLandscape ?? sd.qualityFrameLandscape],
      separate: [q.get("sfr"), m?.separateFrameLandscape, configOverride?.separateFrameLandscape, esd.separateFrameLandscape ?? sd.separateFrameLandscape],
      logo: [q.get("lfr"), m?.logoFrameLandscape, configOverride?.logoFrameLandscape, esd.logoFrameLandscape ?? sd.logoFrameLandscape],
      rank: [q.get("rfr"), m?.rankFrameLandscape, configOverride?.rankFrameLandscape, esd.rankFrameLandscape ?? sd.rankFrameLandscape],
      extra: [q.get("xfr"), m?.extraFrameLandscape, configOverride?.extraFrameLandscape, esd.extraFrameLandscape ?? sd.extraFrameLandscape],
      genre: [q.get("gfr"), m?.genreFrameLandscape, configOverride?.genreFrameLandscape, esd.genreFrameLandscape ?? sd.genreFrameLandscape],
    })
    : resolveFrames({
      network: [q.get("nfr"), m?.networkFrame, configOverride?.networkFrame, esd.networkFrame ?? sd.networkFrame],
      quality: [q.get("qfr"), m?.qualityFrame, configOverride?.qualityFrame, esd.qualityFrame ?? sd.qualityFrame],
      separate: [q.get("sfr"), m?.separateFrame, configOverride?.separateFrame, esd.separateFrame ?? sd.separateFrame],
      logo: [q.get("lfr"), m?.logoFrame, configOverride?.logoFrame, esd.logoFrame ?? sd.logoFrame],
      rank: [q.get("rfr"), m?.rankFrame, configOverride?.rankFrame, esd.rankFrame ?? sd.rankFrame],
      extra: [q.get("xfr"), m?.extraFrame, configOverride?.extraFrame, esd.extraFrame ?? sd.extraFrame],
      genre: [q.get("gfr"), m?.genreFrame, configOverride?.genreFrame, esd.genreFrame ?? sd.genreFrame],
    })
  // Cornici per layout (Fresh/Card, solo portrait): stessa catena, chiavi proprie.
  // Il service sceglie il set dal layout EFFETTIVAMENTE renderizzato.
  const frameLevels = [m, configOverride, esd, sd] as unknown as ReadonlyArray<Partial<Record<string, unknown>> | null | undefined>
  const framesFresh = resolveVariantFrames("fresh", posterShape === "landscape", q, frameLevels)
  const framesCard = resolveVariantFrames("card", posterShape === "landscape", q, frameLevels)

  return {
    badgeStyle,
    rankingBadgeStyle,
    extraBadgeStyle,
    badgeFont,
    uppercaseBottom,
    genreSeparator,
    genreStarTone,
    uppercaseTop,
    separateNativeScale,
    sepColor,
    qualityBadgeStyle,
    blurEnabled,
    logoShadow,
    blurHeight,
    blurIntensity,
    blurFade,
    blurDarkness,
    tintStrength,
    topShade,
    topShadeHeight,
    badgesEnabled,
    rankingEnabled,
    badgeGenre,
    badgeYear,
    genreShort,
    skipAnimationGenre,
    secondGenre,
    badgeRating,
    badgeQuality,
    ageBadge,
    ageCountry,
    ageBadgeStyle,
    awardBadgeStyle,
    minQuality,
    sashOrder,
    disabledContentTags,
    disabledNetworks,
    watchProviders,
    watchProvidersMax,
    watchRegion,
    typeIcon,
    customRatings,
    ratingSources,
    separateRatings,
    separateRatingsStyle,
    separateBadgeScale,
    separateBadgeOffsetX,
    separateBadgeOffsetY,
    badgeItemTransforms,
    fallbackGeometry,
    logoScale,
    logoOffsetX,
    logoOffsetY,
    topBadgeScale,
    topBadgeOffsetX,
    topBadgeOffsetY,
    extraBadgeScale,
    extraBadgeOffsetX,
    extraBadgeOffsetY,
    genreBadgeScale,
    qualityBadgeScale,
    genreBadgeOffsetX,
    genreBadgeOffsetY,
    qualityBadgeOffsetX,
    qualityBadgeOffsetY,
    networkLogoScale,
    networkLogoOffsetX,
    networkLogoOffsetY,
    networkLogoFollowTitle,
    networkFixedX: networkFixed.x,
    networkFixedY: networkFixed.y,
    frames,
    framesFresh,
    framesCard,
    queryExtra,
    qNetLogo,
    networkLogo,
    networkLogoPosition,
    logoAnchor,
    qualityAnchor,
    separateAnchor,
    topBadgeAnchor,
    extraBadgeAnchor,
    bottomAnchor,
    ribbonSide,
    ribbonEnabled,
    rankingBadgeAccent,
    preRelease,
    preEffects,
    posterShape,
    posterLayout,
    posterFreshScope,
    qualityGroupLayout,
    logoAlign,
    seasonalTheme,
    hideLogo,
  }
}
