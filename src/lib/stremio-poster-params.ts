import { frameParamEntries, type VariantFrameParam } from "@/lib/badge-frame"
import { PRE_EFFECTS_ALL, canonicalPreEffects, preEffectsParam } from "./pre-effects"
import type { GenreSeparator } from "./badge-svg/genre-basic"
import type { GenreStarTone } from "./badge-svg/genre-basic"
import { POSTER_URL_VERSION } from "@/lib/render-version"
import type { BadgeStyle, RankingBadgeStyle, QualityBadgeStyle, BadgeFont, SeparateRatingsStyle, ExtraBadgeStyle, ExtraBadgeFollowRank, AwardBadgeMode } from "@/lib/badge-styles"
import { getSeparateBadgeDefaultScale, getSeparateRatingsStyleForShape, isAgeBadgeStyle, isAwardBadgeMode, isBottomSeparateRatingsStyle, isColumnSeparateRatingsStyle, isQualityBadgeStyle, DEFAULT_QUALITY_BADGE_STYLE, DEFAULT_AWARD_BADGE_MODE } from "@/lib/badge-styles"
import { canonicalizeBadgeItemTransforms } from "@/lib/badge-item-transforms"
import { canonicalFallbackGeometry } from "@/lib/fallback-geometry"
import { sanitizeDisabledContentTags } from "@/lib/content-tags"
import { sanitizeDisabledNetworks } from "@/lib/network-keys"
import { DEFAULT_WATCH_MAX, sanitizeWatchMax, sanitizeWatchRegion } from "@/lib/regions"
import type { AgeBadgeStyle } from "@/lib/badge-styles"
import type { QualityMarkId } from "@/lib/quality-badge-pack"
import { parseMinQuality, type StreamQuality } from "@/lib/quality-tiers"
import { normalizeSeasonalTheme } from "./seasonal-theme"
import { parseSashOrder, isDefaultSashOrder, type SashBucket } from "@/lib/badge-priority"
import type { PosterShape, PosterLayout, PosterFreshScope, PosterOtherLayout } from "@/lib/types"
import type { QualityGroupLayout } from "@/lib/badge-styles"
import { isPosterLayout, isPosterOtherLayout } from "@/lib/types"
import type { DateFormat } from "@/lib/release-badge"
import { TITLE_LANG_AUTO, parseTitleLang } from "@/lib/title-language"

export interface StremioPosterParamsInput {
  // NOTA SICUREZZA (M2): niente chiavi qui. Questo builder serve URL poster
  // che finiscono nel DB di Stremio, log CDN/proxy e link condivisi: api_key
  // e mdblist_key non devono mai comparirvi. Il server le legge dalla
  // richiesta catalogo/meta (query) o dall'env d'istanza al momento del
  // render. Unico caso con chiavi in URL: `buildUrlPattern` (template che
  // l'utente copia per sé, come la manifest URL) le accoda da solo.
  readonly animerank?: number
  /**
   * Token di cache-busting per il ranking: varia l'URL del poster per il
   * client/dispositivo quando cambia la posizione in classifica, senza
   * influenzare il render del server (che calcola autonomamente i rank effettivi).
   */
  readonly rankBuster?: number | string | null
  readonly lang?: string | null
  /** Title artwork language; emitted only when chosen (`auto`/absent = same as `lang`). */
  readonly titleLang?: string | null
  readonly globalBadges?: boolean
  readonly rankingBadges?: boolean
  /** Componenti del badge genere/rating: `false` disabilita quel componente. */
  readonly badgeGenre?: boolean
  readonly badgeYear?: boolean
  readonly badgeGenreShort?: boolean
  /** Salta Animation nella selezione del genere mostrato (`gskip=1` solo ON). */
  readonly badgeSkipAnimationGenre?: boolean
  /** Secondo genere nella riga del badge (`g2=1` solo ON). */
  readonly badgeSecondGenre?: boolean
  readonly badgeRating?: boolean
  readonly badgeQuality?: boolean
  /** Badge testuale di classificazione per età: emesso come `age=1` solo
   *  quando attivo (default OFF, cache stabile — con `config` sempre
   *  esplicito come badges/ranking). */
  readonly ageBadge?: boolean
  /** Paese della classificazione età: emesso come `agecountry=XX` solo con
   *  badge attivo (il server risolve query > config > defaults > "IT"). */
  readonly ageCountry?: string | null
  /** Stile della pill età: emesso come `agebs` normalizzato solo con badge
   *  attivo (invalido/assente = "standard", resa storica). Viaggia esplicito
   *  anche con `config` (come `age` sopra): altrimenti il token vincerebbe in
   *  silenzio sull'impostazione corrente (divergenza d'eredità). */
  readonly ageBadgeStyle?: AgeBadgeStyle | null
  /** Modalità del top-badge premi: emessa come `awardstyle` solo quando non è
   *  `badge` (default storico = URL esistenti byte-identici, cache stabile). */
  readonly awardBadgeStyle?: AwardBadgeMode | null
  /** Soglia minima tier qualità (emessa come `qmin` solo quando non-SD per non invalidare la cache). */
  readonly minQuality?: StreamQuality | null
  /** Riga rating custom provider (display). `false` emette `cr=0`. */
  readonly customRatings?: boolean
  readonly ratingSources?: string[]
  /** Colonna rating separati: emessa come `sep=1` solo quando attiva (default OFF, cache stabile). */
  readonly separateRatings?: boolean
  /**
   * Layout dei rating separati: emesso come `sepstyle` solo quando bottom
   * (default "column", cache stabile — gli URL esistenti non cambiano).
   * Enum a bassa cardinalità come bs/rs/bfont: resta esplicito anche in
   * compact (mai dentro `dv`, che copre solo i 25 numerici).
   */
  readonly separateRatingsStyle?: SeparateRatingsStyle | null
  /** Ordine sash (emesso come `sash` solo quando non-default). */
  readonly sashOrder?: readonly SashBucket[] | null
  /**
   * Tag badge automatici disabilitati space-wide (ID canonici): emessi come
   * `dct` solo quando non-vuoti (URL legacy invariati). Bassa cardinalità
   * come sash/sepstyle: restano espliciti anche in compact, mai in `dv`.
   */
  readonly disabledContentTags?: readonly string[] | null
  /**
   * Mark network disabilitati space-wide (ID canonici): emessi come `dnet`
   * solo quando non-vuoti (stesso contratto di `dct` sopra).
   */
  readonly disabledNetworks?: readonly string[] | null
  /** "Dove guardare": emesso come `wp=1` (+ `wpr`) solo quando ON. */
  readonly watchProviders?: boolean | null
  readonly watchRegion?: string | null
  readonly watchProvidersMax?: number | null
  /** Icona tipo film/serie: emesso come `ti=1` solo quando ON. */
  readonly typeIcon?: boolean | null
  readonly rankTrend?: boolean | null
  readonly badgeStyle?: BadgeStyle
  readonly rankingBadgeStyle?: RankingBadgeStyle
  /** Standalone extra-badge style: emitted as `xbs` only when defined (incl. "follow-rank" sentinel). */
  readonly extraBadgeStyle?: ExtraBadgeStyle | ExtraBadgeFollowRank | null
  /** Font dei testi badge ("inter" = resa storica). */
  readonly badgeFont?: BadgeFont
  /** Maiuscolo badge sotto (genere · voto · anno, nomi rating custom): emesso come `ucaseb=1` solo se true (URL esistenti invariati). */
  readonly uppercaseBottom?: boolean
  /** Separatore badge: emesso come `gsep=<valore>` solo se diverso da `auto` (URL esistenti invariati). */
  /** Separatore badge: emesso come `gstar=<valore>` solo se diverso da `auto` (URL esistenti invariati). */
  readonly genreSeparator?: GenreSeparator
  readonly genreStarTone?: GenreStarTone
  /** Maiuscolo badge sopra (extra, ranking/nastro, caption premi): emesso come `ucaset=1` solo se true (URL esistenti invariati). */
  /** Rating separati a scala nativa: emesso come `sepnat=1` solo se true (URL esistenti invariati). */
  readonly separateNativeScale?: boolean
  /** Limite dei rating separati: emesso come `sepmax` solo se sotto il default 5. */
  readonly separateRatingsMax?: number
  readonly showVoteCounts?: boolean
  readonly uppercaseTop?: boolean
  /** Colore forzato barra/pill rating separati: emesso come `sepcolor=white|black` solo se forzato (URL esistenti invariati). */
  readonly sepColor?: "white" | "black"
  /** Quality style: emitted as `qbs` only when non-standard (stable cache). */
  readonly qualityBadgeStyle?: QualityBadgeStyle | null
  /** Formati A/V abilitati: emessi come `formats` solo se specificati. */
  readonly videoFormats?: readonly QualityMarkId[] | null
  readonly gradientHeight?: number
  readonly blurIntensity?: number
  readonly blurFade?: number
  readonly blurDarkness?: number
  readonly blurEnabled?: boolean
  /** Intensità tinta di scena 0-100 (default 20). Emessa sempre esplicita. */
  readonly tintStrength?: number
  /**
   * Ombra lineare superiore 0-100 (default 50). Emessa solo quando diversa
   * dal default (come qmin/sash): gli URL esistenti non cambiano e la cache
   * non si invalida in massa. Sotto compactTuning la risolve il server dal
   * mapping (stessa catena, stesso render).
   */
  readonly topShade?: number
  /**
   * Altezza dell'ombra superiore in % del canvas 0-100 (default 25 = look
   * storico). Emessa solo quando diversa dal default (come `ts` sopra):
   * gli URL esistenti non cambiano e la cache non si invalida in massa.
   * Sotto compactTuning entra in `dv` (stessa catena, stesso render).
   */
  readonly topShadeHeight?: number
  /** Ombra portata sotto al logo titolo: `lsh=1` solo se acceso. */
  readonly logoShadow?: boolean
  readonly networkLogo?: boolean
  /**
   * Posizione del logo network ("auto" = specchio dinamico).
   * Emesso come `netPos` solo in modo "top" (cache stabile: gli URL
   * esistenti non cambiano e il server risolve `auto` da solo).
   */
  readonly networkLogoPosition?: import("@/lib/types").NetworkLogoPosition
  readonly networkLogoStyle?: import("@/lib/types").NetworkLogoStyle
  readonly logoAnchor?: import("@/lib/logo-layout").LogoAnchor
  readonly qualityAnchor?: import("@/lib/badge-anchor").QualityAnchor
  /** `nfr`/`qfr` (cornici permille, per shape): emessi solo quando impostati. */
  readonly frames?: import("@/lib/badge-frame").BadgeFrameParamValues
  /** `nfrf`/`qfrf`/`nfrc`/`qfrc` (cornici per layout Fresh/Card, portrait): coppie già risolte. */
  readonly variantFrames?: ReadonlyArray<readonly [VariantFrameParam, string]>
  /** `sepanc` (colonna rating separati): emesso solo se diverso da `auto`. */
  readonly separateAnchor?: import("@/lib/badge-anchor").SeparateAnchor
  readonly topBadgeAnchor?: import("@/lib/badge-anchor").TopBadgeAnchor
  readonly extraBadgeAnchor?: import("@/lib/badge-anchor").ExtraBadgeAnchor
  readonly bottomAnchor?: import("@/lib/badge-anchor").BottomAnchor
  /** Scala % del badge CLASSIFICA superiore (default 100). */
  readonly topBadgeScale?: number
  /** Offset px del badge CLASSIFICA superiore, solo stili centrati (default 0). */
  readonly topBadgeOffsetX?: number
  readonly topBadgeOffsetY?: number
  /**
   * Tuning EXTRA superiore (`exscale`/`exox`/`exoy`). Emesso esplicito solo
   * quando definito (come `xbs` opt-in); in compact entra in `dv` solo in
   * quel caso. Assente = fallback legacy classifica, URL e firma invariati.
   */
  readonly extraBadgeScale?: number | null
  readonly extraBadgeOffsetX?: number | null
  readonly extraBadgeOffsetY?: number | null
  /** Scala % del badge genere/rating in basso (default 100). */
  readonly genreBadgeScale?: number
  /** Offset px del badge genere/rating, solo stili non-bar (default 0). */
  readonly genreBadgeOffsetX?: number
  readonly genreBadgeOffsetY?: number
  /** Scala % del badge qualità streaming (default 100). */
  readonly qualityBadgeScale?: number
  /** Scala % dei rating separati (default unico 130 per tutti gli stili). */
  readonly separateBadgeScale?: number
  /** Offset px del gruppo rating separati, colonna/pills (bar portrait: solo Y). Default 0. */
  readonly separateBadgeOffsetX?: number
  /**
   * Per-ITEM badge corrections (single rating pill / single quality-AV mark),
   * canonical wire form. Opt-in: absent = automatic layout (legacy URLs and
   * their signature stay byte-identical).
   */
  readonly badgeItemTransforms?: string | null
  readonly fallbackGeometry?: string | null
  /** Offset px del gruppo rating separati (negativo = su, positivo = giù). Default 0. */
  readonly separateBadgeOffsetY?: number
  /** Offset px del badge qualità (default 0). */
  readonly qualityBadgeOffsetX?: number
  readonly qualityBadgeOffsetY?: number
  /** Scala % del logo network (default 100). */
  readonly networkLogoScale?: number
  /** Offset px del logo network (default 0). */
  readonly networkLogoOffsetX?: number
  readonly networkLogoOffsetY?: number
  /**
   * Il network segue il titolo. Emesso come `netFollow=0` solo quando spento
   * (default ON, cache stabile); mai in `dv` (bassa cardinalità come
   * ribbon/netPos). Assente = legacy invariato.
   */
  readonly networkLogoFollowTitle?: boolean | null
  /** Scala % logo film (null = auto-fit per aspect). In compact coperta da `dv`. */
  readonly logoScale?: number | null
  /** Offset px logo film (null = 0). In compact coperti da `dv`. */
  readonly logoOffsetX?: number | null
  readonly logoOffsetY?: number | null
  /** Effetto pre-digitale (darken + Coming Soon, solo film). Default OFF. */
  readonly preRelease?: boolean
  /** Effetti del velo pre-digitale (`prefx`). Assente = tutti. */
  readonly preEffects?: string
  /** Paese secondario pre-digitale (`pr2`): emesso solo se valido, così gli URL senza restano identici. */
  readonly preRegion2?: string | null
  /** Nasconde il logo film dal composite (banner pulito per i client che
   *  sovrappongono già il logo da catalogo). Default OFF. */
  readonly hideLogo?: boolean
  readonly ribbonSide?: "left" | "right"
  /** Nastro stile Netflix all'angolo: emesso come `ribbon=0` solo quando OFF (default ON, cache stabile). */
  readonly ribbonEnabled?: boolean
  /** Formato canvas: emesso come `shape=landscape` solo quando landscape
   *  (il portrait è il default e resta omesso per non invalidare la cache). */
  readonly posterShape?: PosterShape
  /**
   * Forza l'emissione esplicita di `shape=poster` (solo con
   * `posterShape: "poster"`) quando il chiamante ha SCELTO il portrait per
   * contratto (dual-format `poster` field o override `catalogShapes: poster`):
   * senza il parametro il renderer risolverebbe la forma dal mapping/default
   * (ultima forma salvata) e servirebbe byte landscape. Assente = portrait
   * naturale, nessun parametro (URL legacy byte-identici).
   */
  readonly forcePosterShape?: boolean
  /**
   * Seasonal theme: emitted as `theme=<canonical>` only when set
   * (`halloween`/`christmas` — ephemeral originating-catalog context; each
   * shape renders its OWN asset, so themed portrait and landscape URLs each
   * carry it while the clean banner never receives it from the caller).
   * Absent = unframed (legacy URLs unchanged). Low cardinality like
   * sepstyle/xbs: stays explicit in compact mode, never inside `dv`.
   */
  readonly seasonalTheme?: import("./seasonal-theme").SeasonalTheme | null
  /**
   * Graphical poster layout: emitted as `layout=<id>` when explicit
   * (standard, fresh, provider-glass, nuvio, stremio) — the explicit standard
   * overrides a fresh inherited from config/defaults for unsaved/template
   * consumers (an absent param would inherit fresh server-side, so dropping
   * it would lose the override). Absent (undefined/null) stays absent:
   * legacy unspecified URLs keep no param and stay byte-identical.
   * Enum a bassa cardinalità come sepstyle/xbs: resta esplicito anche in
   * compact (mai dentro `dv`).
   */
  readonly posterLayout?: PosterLayout | null
  /**
   * Fresh apply scope: emitted as `freshScope=all|ranked` when EXPLICIT
   * (like `layout` above: an explicit `all` overrides a ranked inherited
   * from config/defaults for unsaved/template consumers — an absent param
   * would inherit ranked server-side, so dropping it would lose the
   * override). Absent (undefined/null) stays absent: legacy unspecified
   * URLs keep no param and stay byte-identical. Strict enum: garbage never
   * travels (fail-closed, like the resolver). Low cardinality: stays
   * explicit in compact mode, never inside `dv`.
   */
  readonly posterFreshScope?: PosterFreshScope | null
  readonly posterLayoutOthers?: PosterOtherLayout | null
  /** Quality group layout ("stacked" = historic column, "row" = horizontal). */
  readonly qualityGroupLayout?: QualityGroupLayout | null
  /**
   * Formato ignoto a build-time (template Nuvio `shape={shape}`): lo stile
   * si emette raw e la normalizzazione bar→pills resta dinamica server-side
   * (il portrait di quegli URL resta barra, invariato).
   */
  readonly shapeUnknown?: boolean
  /**
   * Allineamento blocco logo/metadati. Emesso solo quando diverso dal
   * default di formato (landscape "left", poster "center"): i default
   * non invalidano la cache e il server li risolve da solo.
   */
  readonly logoAlign?: "left" | "center"
  /** Badge extra testuale per-titolo (dal mapping): emesso come `extra`. */
  readonly customBadge?: string | null
  /** Titolo per-titolo (dal mapping): match JustWatch per rilevamento
   *  pre-digitale e qualità. Senza, il server ripiega su valori generici. */
  readonly title?: string | null
  /**
   * Formato data badge "in uscita": emesso come `df` solo quando esplicito
   * (non-`locale`) — gli URL esistenti restano identici e la cache non si
   * invalida (il server risolve `locale` da solo).
   */
  readonly dateFormat?: DateFormat | null
  /** Genere in alto con slot libero: emesso `gtop=1` solo quando acceso (URL esistenti invariati). */
  readonly genreTopWhenFree?: boolean | null
  readonly badgeOverflow?: "move" | "hide" | null
  readonly config?: string | null
  readonly user?: string | null
  readonly region?: string | null
  /**
   * URL compatti (v1.23.0): omette i 25 tuning numerici ad alta cardinalità
   * (gradiente/blur/tinta/ombra-alta + scale/offset badge + scala/offset logo). Il server li risolve da
   * mapping salvato > defaults (stessa catena, stesso render, chiave più
   * corta e convergente). Mai con `config` (il token perderebbe contro il
   * mapping). Toggle/enum/restano espliciti (bassa cardinalità + fallback
   * server incompleti per alcuni).
   */
  readonly compactTuning?: boolean
  /**
   * Template "Segui il mio spazio": omette TUTTI i valori visuali
   * (toggle, stili, tuning) così il server li risolve dallo spazio salvato
   * (override esplicito > mapping > config > spazio > default). Restano solo
   * identità (`u`), `live=1` e `rv`. Lingua e shape fisso sono omessi: li
   * risolve il server (mapping > config > spazio); la variante Nuvio aggiunge
   * `shape={shape}` fuori da questo builder. Mai con valori visuali.
   */
  readonly followSpace?: boolean
  /**
   * Politica di rivalidazione (`live=1`): il client/proxy rivalida sempre via
   * ETag. Non bypassa la cache interna né forza il render. Con `followSpace`
   * è implicito; da solo si combina con override espliciti.
   */
  readonly live?: boolean
}

const DEFAULT_STREMIO_POSTER_PARAMS = {
  globalBadges: true,
  rankingBadges: true,
  badgeStyle: "shadow",
  rankingBadgeStyle: "default",
  gradientHeight: 30,
  blurIntensity: 20,
  blurFade: 50,
  blurDarkness: 30,
  tintStrength: 20,
  topShade: 50,
  topShadeHeight: 25,
  blurEnabled: true,
  networkLogo: true,
  topBadgeScale: 100,
  topBadgeOffsetX: 0,
  topBadgeOffsetY: 0,
  genreBadgeScale: 100,
  genreBadgeOffsetX: 0,
  genreBadgeOffsetY: 0,
  qualityBadgeScale: 100,
  separateBadgeScale: 130,
  separateBadgeOffsetX: 0,
  separateBadgeOffsetY: 0,
  qualityBadgeOffsetX: 0,
  qualityBadgeOffsetY: 0,
  networkLogoScale: 100,
  networkLogoOffsetX: 0,
  networkLogoOffsetY: 0,
  logoScale: null,
  logoOffsetX: null,
  logoOffsetY: null,
} as const

/**
 * Firma del tuning omesso negli URL compatti (`compactTuning`): i 25 numerici
 * ad alta cardinalità non viaggiano nell'URL ma guidano il render server-side
 * (mapping > defaults). Senza firma, un cambio default lascerebbe URL identici
 * e browser/edge/Stremio servirebbero i byte vecchi all'infinito. FNV-1a 32bit
 * (8 hex): cache-buster, non sicurezza — niente import, funziona anche client.
 * Copre ESATTAMENTE i campi omessi in compact, con gli stessi fallback
 * dell'emissione esplicita qui sotto, più il tuning extra SOLO quando è
 * esplicito da qualche parte (assente = fallback legacy classifica e firma
 * storica invariata).
 */
function tuningSignature(input: StremioPosterParamsInput): string {
  const D = DEFAULT_STREMIO_POSTER_PARAMS
  const parts = [
    input.gradientHeight ?? D.gradientHeight,
    input.blurIntensity ?? D.blurIntensity,
    input.tintStrength ?? D.tintStrength,
    input.blurFade ?? D.blurFade,
    input.blurDarkness ?? D.blurDarkness,
    input.topShade ?? D.topShade,
    input.topShadeHeight ?? D.topShadeHeight,
    input.topBadgeScale ?? D.topBadgeScale,
    input.topBadgeOffsetX ?? D.topBadgeOffsetX,
    input.topBadgeOffsetY ?? D.topBadgeOffsetY,
    // Extra tuning: appended ONLY when explicitly set anywhere — absent
    // (legacy classifica fallback) keeps the historic signature bytes, so
    // existing compact URLs and cache entries stay valid.
    ...(input.extraBadgeScale != null || input.extraBadgeOffsetX != null || input.extraBadgeOffsetY != null
      ? [
        input.extraBadgeScale ?? D.topBadgeScale,
        input.extraBadgeOffsetX ?? D.topBadgeOffsetX,
        input.extraBadgeOffsetY ?? D.topBadgeOffsetY,
      ]
      : []),
    input.genreBadgeScale ?? D.genreBadgeScale,
    input.genreBadgeOffsetX ?? D.genreBadgeOffsetX,
    input.genreBadgeOffsetY ?? D.genreBadgeOffsetY,
    input.qualityBadgeScale ?? D.qualityBadgeScale,
    input.separateBadgeScale ?? getSeparateBadgeDefaultScale(input.separateRatingsStyle),
    input.separateBadgeOffsetX ?? D.separateBadgeOffsetX,
    input.separateBadgeOffsetY ?? D.separateBadgeOffsetY,
    input.qualityBadgeOffsetX ?? D.qualityBadgeOffsetX,
    input.qualityBadgeOffsetY ?? D.qualityBadgeOffsetY,
    input.networkLogoScale ?? D.networkLogoScale,
    input.networkLogoOffsetX ?? D.networkLogoOffsetX,
    input.networkLogoOffsetY ?? D.networkLogoOffsetY,
    input.logoScale ?? D.logoScale,
    input.logoOffsetX ?? D.logoOffsetX,
    input.logoOffsetY ?? D.logoOffsetY,
    // Per-item corrections change real pixels: when configured they must move
    // the signature, otherwise compact URLs would serve stale bytes. Appended
    // ONLY when present, so the legacy signature stays byte-identical.
    ...(canonicalizeBadgeItemTransforms(input.badgeItemTransforms)
      ? [canonicalizeBadgeItemTransforms(input.badgeItemTransforms) as string]
      : []),
    // Fallback-layout geometry also moves real pixels: same appended-when-
    // present rule (legacy signature byte-identical).
    ...(canonicalFallbackGeometry(input.fallbackGeometry)
      ? ["fbg:" + (canonicalFallbackGeometry(input.fallbackGeometry) as string)]
      : []),
  ]
  let h = 0x811c9dc5
  const s = parts.join(",")
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, "0")
}

export function buildStremioPosterSearchParams(input: StremioPosterParamsInput): URLSearchParams {
  const params = new URLSearchParams()
  // Segui-spazio: solo identità + live + versione. Niente visuali, niente
  // lingua/shape fissi (li risolve il server), niente firma dv (nulla da
  // invalidare: l'URL è stabile, aggiorna la rivalidazione HTTP).
  if (input.followSpace) {
    if (input.config) params.set("config", input.config)
    if (input.user) params.set("u", input.user)
    params.set("live", "1")
    params.set("rv", String(POSTER_URL_VERSION))
    return params
  }
  const live = input.live ?? false
  const globalBadges = input.globalBadges ?? DEFAULT_STREMIO_POSTER_PARAMS.globalBadges
  const rankingBadges = input.rankingBadges ?? DEFAULT_STREMIO_POSTER_PARAMS.rankingBadges
  const blurEnabled = input.blurEnabled ?? DEFAULT_STREMIO_POSTER_PARAMS.blurEnabled
  const networkLogo = input.networkLogo ?? DEFAULT_STREMIO_POSTER_PARAMS.networkLogo

  if (input.config) params.set("config", input.config)
  if (input.user) params.set("u", input.user)
  if (input.region) params.set("region", input.region)
  // Rank anime noto al catalogo (posizione in lista): rende il badge Anime
  // deterministico su Stremio, indipendentemente dalle chiavi lato server.
  if (input.animerank) params.set("animerank", String(input.animerank))
  // Token deterministico di cache-busting per il ranking (rk): varia l'identità
  // dell'URL per il client/dispositivo quando cambia la posizione in classifica.
  // Emesso solo quando i badge di classifica sono abilitati per evitare
  // invalidazioni superflue; non costituisce override per il renderer.
  if (globalBadges && rankingBadges && input.rankBuster !== undefined && input.rankBuster !== null) {
    params.set("rk", String(input.rankBuster))
  }
  if (input.config) {
    // Con token stateless il server applica query > mapping > config: un ON
    // per-titolo omesso perderebbe contro un master OFF del token mentre la
    // preview manda ON esplicito — emetti sempre esplicito (ON e OFF).
    params.set("badges", globalBadges ? "1" : "0")
    params.set("ranking", rankingBadges ? "1" : "0")
    // Effetto pre-digitale sempre esplicito con token (come badges/ranking
    // sopra): un OFF omesso erediterebbe un master ON del token invece del
    // default effettivo passato qui — e la preview esplicita divergerebbe.
    params.set("pre", input.preRelease ? "1" : "0")
    params.set("prefx", canonicalPreEffects(input.preEffects) ?? PRE_EFFECTS_ALL)
  } else {
    if (!globalBadges) params.set("badges", "0")
    if (!rankingBadges) params.set("ranking", "0")
  }
  if (input.badgeGenre === false) params.set("bg", "0")
  if (input.badgeYear === false) params.set("by", "0")
  if (input.badgeGenreShort === true) params.set("gs", "1")
  if (input.badgeSkipAnimationGenre === true) params.set("gskip", "1")
  if (input.badgeSecondGenre === true) params.set("g2", "1")
  if (input.badgeRating === false) params.set("br", "0")
  if (input.badgeQuality === false) params.set("bq", "0")
  // Badge età (default OFF): con token stateless sempre esplicito (come
  // badges/ranking sopra — altrimenti un master OFF del token vincerebbe su
  // un default ON dello spazio); senza token solo `age=1` quando attivo così
  // gli URL esistenti restano byte-identici. Il paese viaggia solo col badge
  // attivo (canonico maiuscolo, validato di nuovo server-side).
  const ageCountry = (input.ageCountry || "").trim().toUpperCase()
  if (input.config) {
    params.set("age", input.ageBadge ? "1" : "0")
    if (input.ageBadge && /^[A-Z]{2}$/.test(ageCountry) && ageCountry !== "GLOBAL") {
      params.set("agecountry", ageCountry)
    }
  } else if (input.ageBadge) {
    params.set("age", "1")
    if (/^[A-Z]{2}$/.test(ageCountry) && ageCountry !== "GLOBAL") {
      params.set("agecountry", ageCountry)
    }
  }
  // Stile pill età (default "standard" = resa storica): solo a badge attivo,
  // normalizzato fail-closed (mai garbage in URL). Esplicito anche con token
  // (come `age` sopra): la query vince sul config e l'impostazione corrente
  // non perde contro il token (stesso contratto config/age, niente divergenza
  // d'eredità tra preview e Stremio).
  if (input.ageBadge) {
    params.set("agebs", isAgeBadgeStyle(input.ageBadgeStyle) ? input.ageBadgeStyle : "standard")
  }
  const mq = parseMinQuality(input.minQuality ?? null)
  if (mq && mq !== "SD") params.set("qmin", mq)
  if (input.customRatings === false) params.set("cr", "0")
  if (input.separateRatings) params.set("sep", "1")
  // Stile normalizzato per formato noto (bar landscape → pills, come il
  // server); a formato ignoto (template Nuvio) si emette raw e normalizza il
  // server per formato effettivo. Raw salvati sempre intatti.
  const effSepStyle = input.shapeUnknown || input.posterShape !== "landscape"
    ? input.separateRatingsStyle
    : getSeparateRatingsStyleForShape(input.separateRatingsStyle ?? "column", "landscape")
  // `rings`/`column-notch-*` sono varianti COLONNA ma non il default: vanno
  // emesse anch'esse, altrimenti Stremio renderebbe la colonna a pill.
  if (effSepStyle && effSepStyle !== "column" && (isBottomSeparateRatingsStyle(effSepStyle) || isColumnSeparateRatingsStyle(effSepStyle))) {
    params.set("sepstyle", effSepStyle)
  }
  if (input.ratingSources && input.ratingSources.length > 0) params.set("rsrc", input.ratingSources.join(","))
  if (input.sashOrder && !isDefaultSashOrder(input.sashOrder)) {
    const parsed = parseSashOrder(input.sashOrder.join(","))
    if (parsed) params.set("sash", parsed.join(","))
  }
  // Esclusioni automatiche space-wide: emesse (canonical sorted, dedup) solo
  // quando non-vuote — gli URL esistenti restano byte-identici e la cache non
  // si invalida in massa. Sanitized qui (difesa in profondità: il server
  // risanitize comunque) così solo ID allowlist viaggiano.
  if (input.disabledContentTags && input.disabledContentTags.length > 0) {
    const ids = [...new Set(sanitizeDisabledContentTags(input.disabledContentTags))].sort()
    if (ids.length > 0) params.set("dct", ids.join(","))
  }
  if (input.disabledNetworks && input.disabledNetworks.length > 0) {
    const ids = [...new Set(sanitizeDisabledNetworks(input.disabledNetworks))].sort()
    if (ids.length > 0) params.set("dnet", ids.join(","))
  }
  if (input.watchProviders === true) {
    params.set("wp", "1")
    const wpr = sanitizeWatchRegion(input.watchRegion)
    if (wpr) params.set("wpr", wpr)
    const wpm = sanitizeWatchMax(input.watchProvidersMax)
    if (wpm !== null && wpm !== DEFAULT_WATCH_MAX) params.set("wpm", String(wpm))
  }
  if (input.typeIcon === true) params.set("ti", "1")
  if (input.rankTrend === true) params.set("rt", "1")
  if (input.customBadge) params.set("extra", input.customBadge)
  if (input.dateFormat && input.dateFormat !== "locale") {
    params.set("df", input.dateFormat)
  }
  if (input.genreTopWhenFree === true) params.set("gtop", "1")
  if (input.badgeOverflow === "hide") params.set("bov", "hide")
  if (input.title) params.set("title", input.title)
  if (!networkLogo) params.set("netLogo", "0")
  if (input.networkLogoFollowTitle === false) params.set("netFollow", "0")
  if (input.logoAnchor && input.logoAnchor !== "auto") params.set("lanc", input.logoAnchor)
  if (input.qualityAnchor && input.qualityAnchor !== "auto") params.set("qanc", input.qualityAnchor)
  // Emissione esplicita (perf invariant 8): null = none effettivo -> "0".
  for (const [param, value] of frameParamEntries(input.frames ?? {})) params.set(param, value)
  for (const [param, value] of input.variantFrames ?? []) params.set(param, value)
  if (input.separateAnchor && input.separateAnchor !== "auto") params.set("sepanc", input.separateAnchor)
  if (input.topBadgeAnchor && input.topBadgeAnchor !== "auto") params.set("tanc", input.topBadgeAnchor)
  if (input.extraBadgeAnchor && input.extraBadgeAnchor !== "auto") params.set("xanc", input.extraBadgeAnchor)
  if (input.bottomAnchor && input.bottomAnchor !== "auto") params.set("banc", input.bottomAnchor)
  if (input.networkLogoPosition && input.networkLogoPosition !== "auto") {
    params.set("netPos", input.networkLogoPosition)
  }
  if (input.networkLogoStyle === "icon") params.set("netStyle", "icon")
  if (input.preRelease) params.set("pre", "1")
  const preFx = preEffectsParam(input.preEffects)
  if (preFx) params.set("prefx", preFx)
  const pr2 = sanitizeWatchRegion(input.preRegion2)
  if (pr2) params.set("pr2", pr2)
  if (input.hideLogo) params.set("hideLogo", "1")
  if (input.ribbonSide === "right") params.set("side", "right")
  else if (input.ribbonSide === "left") params.set("side", "left")
  if (input.ribbonEnabled === false) params.set("ribbon", "0")
  if (input.posterShape === "landscape") {
    params.set("shape", "landscape")
    if (input.logoAlign === "center") params.set("align", "center")
  } else if (input.posterShape === "poster" && input.forcePosterShape) {
    // Portrait FORZATO per contratto (dual-format / override catalogo): deve
    // viaggiare esplicito, altrimenti il renderer cadrebbe sul mapping
    // landscape (ultima forma salvata) servendo byte landscape nel campo
    // `poster`. Il portrait naturale resta senza parametro (legacy/cache).
    params.set("shape", "poster")
  }
  // Seasonal theme (per-shape, catalog-context): explicit opt-in, absent
  // stays absent (legacy URLs byte-identical, no mass cache invalidation).
  // Any canonical theme travels (`halloween`, `christmas`); invalid
  // normalizes to absent (unframed) via the shared leaf.
  const normalizedTheme = normalizeSeasonalTheme(input.seasonalTheme ?? null)
  if (normalizedTheme) {
    params.set("theme", normalizedTheme)
  }
  // Layout grafico: emesso quando ESPLICITO (standard, fresh o cover layout
  // provider-glass/nuvio/stremio). Lo standard
  // esplicito deve viaggiare (`layout=standard`): ometterlo collasserebbe
  // sull'assenza e il server erediterebbe fresh da config/defaults per i
  // consumer senza mapping salvato (template/unsaved) — override perso.
  // L'assenza (undefined/null) resta senza parametro: gli URL legacy non
  // specificati restano byte-identici e la cache non si invalida. Strict
  // enum: garbage non tipizzato non viaggia mai (fail-closed, come il
  // resolver).
  if (isPosterLayout(input.posterLayout)) {
    params.set("layout", input.posterLayout)
  }
  // Fresh apply scope: same explicit/absent contract as `layout` above.
  if (input.posterFreshScope === "ranked") {
    params.set("freshScope", "ranked")
  } else if (input.posterFreshScope === "all") {
    params.set("freshScope", "all")
  }
  if (isPosterOtherLayout(input.posterLayoutOthers)) params.set("layoutOthers", input.posterLayoutOthers)
  // Quality group layout: low-cardinality enum, emitted only when explicit
  // ("row"); absent = stacked keeps legacy URLs byte-identical.
  if (input.qualityGroupLayout === "row") params.set("qgl", "row")
  params.set("lang", input.lang || "it")
  const titleLang = parseTitleLang(input.titleLang)
  if (titleLang && titleLang !== TITLE_LANG_AUTO) params.set("tlang", titleLang)
  if (!blurEnabled) params.set("be", "0")
  if (input.logoShadow) params.set("lsh", "1")
  // compactTuning: solo stile ad alta cardinalità omesso (vedi sopra) — il
  // resto resta esplicito per fedeltà ai default e ai token.
  if (!input.compactTuning) {
    params.set("gradHeight", String(input.gradientHeight ?? DEFAULT_STREMIO_POSTER_PARAMS.gradientHeight))
    params.set("blur", String(input.blurIntensity ?? DEFAULT_STREMIO_POSTER_PARAMS.blurIntensity))
    params.set("tint", String(input.tintStrength ?? DEFAULT_STREMIO_POSTER_PARAMS.tintStrength))
    params.set("bf", String(input.blurFade ?? DEFAULT_STREMIO_POSTER_PARAMS.blurFade))
    params.set("bd", String(input.blurDarkness ?? DEFAULT_STREMIO_POSTER_PARAMS.blurDarkness))
    // Ombra superiore solo quando diversa dal default: a 50 l'URL resta
    // identico al passato (la risolve il server). Stessa regola per
    // l'altezza (25 = look storico): gli URL esistenti non cambiano.
    const ts = input.topShade ?? DEFAULT_STREMIO_POSTER_PARAMS.topShade
    if (ts !== DEFAULT_STREMIO_POSTER_PARAMS.topShade) params.set("ts", String(ts))
    const tsh = input.topShadeHeight ?? DEFAULT_STREMIO_POSTER_PARAMS.topShadeHeight
    if (tsh !== DEFAULT_STREMIO_POSTER_PARAMS.topShadeHeight) params.set("tsh", String(tsh))
  }
  // dv: firma del tuning quando è omesso (compact) — senza, un cambio default
  // lascerebbe URL identici e cache stantie ovunque (browser/edge/Stremio).
  // Con tuning esplicito (template, ?config=) i valori invalidano da soli.
  if (input.compactTuning) {
    params.set("dv", tuningSignature(input))
  }
  params.set("bs", input.badgeStyle || DEFAULT_STREMIO_POSTER_PARAMS.badgeStyle)
  params.set("rs", input.rankingBadgeStyle || DEFAULT_STREMIO_POSTER_PARAMS.rankingBadgeStyle)
  // Standalone extra style: opt-in only (absent = legacy `rs` fallback,
  // existing Stremio URLs stay byte-identical). Low cardinality like bs/rs:
  // stays explicit in compact mode, never inside `dv`.
  if (input.extraBadgeStyle) params.set("xbs", input.extraBadgeStyle)
  // Font badge sempre esplicito (come bs/rs): assente ≠ default nella catena
  // query > mapping > config > defaults (un mapping salvato non-"inter"
  // vincerebbe sul default dello spazio senza il parametro).
  params.set("bfont", input.badgeFont || "inter")
  // Maiuscolo badge sotto/sopra: solo ON (OFF = assente → URL e cache
  // esistenti byte-identici; il server risolve OFF da solo).
  if (input.uppercaseBottom === true) params.set("ucaseb", "1")
  if (input.genreSeparator && input.genreSeparator !== "auto") params.set("gsep", input.genreSeparator)
  if (input.genreStarTone && input.genreStarTone !== "auto") params.set("gstar", input.genreStarTone)
  if (input.uppercaseTop === true) params.set("ucaset", "1")
  if (input.separateNativeScale === true) params.set("sepnat", "1")
  if (input.separateRatingsMax && input.separateRatingsMax < 5) params.set("sepmax", String(input.separateRatingsMax))
  if (input.showVoteCounts === true) params.set("votes", "1")
  if (input.sepColor === "white" || input.sepColor === "black") params.set("sepcolor", input.sepColor)
  // Quality style only when non-standard: existing URLs stay identical
  // and the cache is not invalidated (the server resolves standard alone).
  if (isQualityBadgeStyle(input.qualityBadgeStyle) && input.qualityBadgeStyle !== DEFAULT_QUALITY_BADGE_STYLE) {
    params.set("qbs", input.qualityBadgeStyle)
  }
  // Award top-badge mode only when non-historic: existing URLs stay
  // byte-identical and the server resolves `badge` alone.
  if (isAwardBadgeMode(input.awardBadgeStyle) && input.awardBadgeStyle !== DEFAULT_AWARD_BADGE_MODE) {
    params.set("awardstyle", input.awardBadgeStyle)
  }
  if (input.videoFormats !== undefined && input.videoFormats !== null) {
    params.set("formats", input.videoFormats.length === 0 ? "none" : input.videoFormats.join(","))
  }
  if (!input.compactTuning) {
    params.set("tscale", String(input.topBadgeScale ?? DEFAULT_STREMIO_POSTER_PARAMS.topBadgeScale))
    params.set("tox", String(input.topBadgeOffsetX ?? DEFAULT_STREMIO_POSTER_PARAMS.topBadgeOffsetX))
    params.set("toy", String(input.topBadgeOffsetY ?? DEFAULT_STREMIO_POSTER_PARAMS.topBadgeOffsetY))
    // Extra tuning: opt-in only (absent = legacy classifica fallback,
    // existing explicit URLs stay byte-identical).
    if (input.extraBadgeScale != null) params.set("exscale", String(input.extraBadgeScale))
    if (input.extraBadgeOffsetX != null) params.set("exox", String(input.extraBadgeOffsetX))
    if (input.extraBadgeOffsetY != null) params.set("exoy", String(input.extraBadgeOffsetY))
    params.set("gscale", String(input.genreBadgeScale ?? DEFAULT_STREMIO_POSTER_PARAMS.genreBadgeScale))
    params.set("gox", String(input.genreBadgeOffsetX ?? DEFAULT_STREMIO_POSTER_PARAMS.genreBadgeOffsetX))
    params.set("goy", String(input.genreBadgeOffsetY ?? DEFAULT_STREMIO_POSTER_PARAMS.genreBadgeOffsetY))
    params.set("qscale", String(input.qualityBadgeScale ?? DEFAULT_STREMIO_POSTER_PARAMS.qualityBadgeScale))
    params.set("sepscale", String(input.separateBadgeScale ?? getSeparateBadgeDefaultScale(input.separateRatingsStyle)))
    params.set("sepox", String(input.separateBadgeOffsetX ?? DEFAULT_STREMIO_POSTER_PARAMS.separateBadgeOffsetX))
    params.set("sepoy", String(input.separateBadgeOffsetY ?? DEFAULT_STREMIO_POSTER_PARAMS.separateBadgeOffsetY))
    params.set("qox", String(input.qualityBadgeOffsetX ?? DEFAULT_STREMIO_POSTER_PARAMS.qualityBadgeOffsetX))
    params.set("qoy", String(input.qualityBadgeOffsetY ?? DEFAULT_STREMIO_POSTER_PARAMS.qualityBadgeOffsetY))
    params.set("netscale", String(input.networkLogoScale ?? DEFAULT_STREMIO_POSTER_PARAMS.networkLogoScale))
    params.set("nox", String(input.networkLogoOffsetX ?? DEFAULT_STREMIO_POSTER_PARAMS.networkLogoOffsetX))
    params.set("noy", String(input.networkLogoOffsetY ?? DEFAULT_STREMIO_POSTER_PARAMS.networkLogoOffsetY))
    // Logo film scale/offset: emessi solo quando non-default (null = auto/inherit)
    // così gli URL legacy restano byte-identici e la cache non si invalida in
    // massa; in compact coperti da `dv` (firma), vedi tuningSignature sopra.
    if (input.logoScale != null) params.set("scale", String(input.logoScale))
    if (input.logoOffsetX != null) params.set("ox", String(input.logoOffsetX))
    if (input.logoOffsetY != null) params.set("oy", String(input.logoOffsetY))
    // Per-item corrections: same explicit/absent contract as the group offsets
    // (absent = automatic layout, legacy URLs byte-identical).
    const bit = canonicalizeBadgeItemTransforms(input.badgeItemTransforms)
    if (bit) params.set("bit", bit)
    const fbg = canonicalFallbackGeometry(input.fallbackGeometry)
    if (fbg) params.set("fbg", fbg)
  }
  params.set("rv", String(POSTER_URL_VERSION))
  if (live) params.set("live", "1")
  return params
}
