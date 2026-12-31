// ---------------------------------------------------------------------------
// Hardening anti cache-busting dell'endpoint poster (v1.23.0).
//
// Su istanze pubbliche ogni URL deve mappare su un set piccolo e finito di
// render, così la CDN assorbe quasi tutto e i pod rendono solo i veri miss:
//  1. allowlist rigida dei parametri in cache key (junk ?x=1 collassa);
//  2. quantizzazione dei numerici liberi su step grossolani (non-preview);
//     esente sui titoli con mapping curato (il deliverable Stremio deve
//     rendere gli stessi valori esatti della preview, vedi I1 sotto);
//  3. `ac` solo palette nota, `extra`/`label` solo da mapping curato;
//  4. niente override poster/logo/backdrop keyless su pubbliche anonime.
//  5. without a poster override, derivable hints (title, genreName, year,
//     rd, fad, voteAverage, imdbId, wikidata_id) are dropped; rank 0-100,
//     animerank past the anime cap on one sentinel, rsrc known sources only.
//
// La preview (`preview=1`, WYSIWYG editor) è SEMPRE esente: gli slider live
// devono rendere i valori esatti prima del save. I valori salvati
// (mapping/defaults utente) non vengono mai toccati: solo la query.
// ---------------------------------------------------------------------------

import { BADGE_GEOMETRY_OFFSET_QUERY, BADGE_GEOMETRY_QUERY, BADGE_GEOMETRY_SCALE_QUERY } from "./badge-geometry-params"
import { isBadgeOverflow } from "@/lib/badge-overflow"
import { isLogoAnchor } from "@/lib/logo-layout"
import { isQualityAnchor, isSeparateAnchor, isTopBadgeAnchor, isExtraBadgeAnchor, isBottomAnchor } from "@/lib/badge-anchor"
import { envWithFallback } from "./env-compat"
import { GENRE_FALLBACK } from "./badges"
import { isRankKey } from "./i18n"
import { CHART_REGIONS, SUPPORTED_UI_LANGS } from "./regions"
import { parseRatingSources } from "./ratings"
import { isSeparateRatingsStyle, isQualityGroupLayout, DEFAULT_QUALITY_GROUP_LAYOUT, isQualityBadgeStyle, isBadgeStyle, isRankingBadgeStyle } from "./badge-styles"
import { parseRegion } from "./regions"
import { isPosterLayout, isPosterFreshScope, isPosterOtherLayout, isNetworkLogoPosition, isNetworkLogoStyle, DEFAULT_POSTER_FRESH_SCOPE } from "./types"
import { ANIME_RANK_MAX, parseSashOrder } from "./badge-priority"
import { MAX_QUALITY_MARKS, isQualityMarkId } from "./quality-badge-pack"
import { normalizeLogoFont, sanitizeLogoText } from "./text-logo"
import { canonicalizeBadgeItemTransforms } from "./badge-item-transforms"
import { canonicalFallbackGeometry } from "./fallback-geometry"
import { canonicalPreEffects } from "./pre-effects"
import { FRAME_PARAMS, VARIANT_FRAME_PARAMS, canonicalizeFrameParams } from "./badge-frame"
import { DEFAULT_IMAGE_QUALITY, THUMBNAIL_MULTI_USER_WIDTH, THUMBNAIL_QUALITY_WIDTH, isImageQuality, isThumbnailQuality, type ImageQuality, type ThumbnailQuality } from "./image-quality"

// Env a module level (convenzione del repo: un cambio richiede restart).
const POSTER_PARAMS_MODE = (envWithFallback("POSTER_PARAMS") || "").toLowerCase().trim()
const HOSTED_BY = (envWithFallback("HOSTED_BY") || "").toLowerCase().trim()
// Preview blindata (v1.23.0): sui deploy condivisi le preview anonime vengono
// declassate e cachate come normali (niente bypass bot). Restano live per gli
// spazi utente reali (?u=<uuid>) e sessioni PIN/admin.
// Auto-on sui deploy condivisi; `PICTORIUM_PREVIEW_AUTH=0` permette di disattivarla.
const PREVIEW_AUTH_RAW = (envWithFallback("PREVIEW_AUTH") || "").toLowerCase().trim()

const MULTI_USER = envWithFallback("MULTI_USER") === "1"

// La vecchia `PICTORIUM_PUBLIC_INSTANCE` (e la variante senza prefisso) è
// stata rimossa: non cambia più alcun comportamento. Un deploy esistente che
// la porta ancora non deve crederla attiva in silenzio → warning una volta a
// module load (server-side; il valore viene comunque ignorato).
if (
  typeof process !== "undefined" &&
  ((process.env.PICTORIUM_PUBLIC_INSTANCE ?? "").trim() !== "" ||
    (process.env.PUBLIC_INSTANCE ?? "").trim() !== "")
) {
  console.warn(
    "[pictorium] PICTORIUM_PUBLIC_INSTANCE is removed and ignored; use PICTORIUM_HOSTED_BY=elfhosted or PICTORIUM_MULTI_USER=1 for shared-instance hardening",
  )
}

/**
 * Hardening dei poster attivo per hosting condiviso: multi-utente (es. VPS)
 * oppure sponsor pubblico (ElfHosted). La vecchia `PICTORIUM_PUBLIC_INSTANCE`
 * è stata rimossa e NON è più letta: se presente viene ignorata come se non
 * esistesse (nessun bypass, nessun comportamento diverso).
 */
export function isPublicPosterInstance(): boolean {
  return HOSTED_BY === "elfhosted" || MULTI_USER
}

/**
 * Scelta qualità immagini nelle Preferenze: sempre disponibile senza
 * multi-user; con PICTORIUM_MULTI_USER=1 sparisce e la qualità resta media.
 */
export function isImageQualityOptionEnabled(): boolean {
  return !MULTI_USER
}

/** Qualità effettiva: il valore salvato solo se l'opzione è abilitata. */
export function effectiveImageQuality(saved: unknown): ImageQuality {
  return isImageQualityOptionEnabled() && isImageQuality(saved) ? saved : DEFAULT_IMAGE_QUALITY
}

/** Come `effectiveImageQuality`, con il gradino in più delle miniature. */
export function effectiveThumbnailQuality(saved: unknown): ThumbnailQuality {
  return isImageQualityOptionEnabled() && isThumbnailQuality(saved) ? saved : DEFAULT_IMAGE_QUALITY
}

/**
 * Larghezza delle miniature in `/meta`: 480 con il multi-user attivo (sotto
 * carico il render a 640 affama i poster), altrimenti 640 (low/reduced/high = 320/480/1280
 * con l'opzione qualità).
 */
export function thumbnailDeliveryWidth(saved: unknown): number {
  return isImageQualityOptionEnabled() ? THUMBNAIL_QUALITY_WIDTH[effectiveThumbnailQuality(saved)] : THUMBNAIL_MULTI_USER_WIDTH
}

/**
 * Modalità presets: le richieste non-preview collassano su un set finito di
 * render. `PICTORIUM_POSTER_PARAMS=presets|free` esplicito vince sempre;
 * senza, auto-on sui deploy condivisi (ElfHosted, MULTI_USER=1).
 */
export function isPresetsPosterMode(): boolean {
  if (POSTER_PARAMS_MODE === "presets") return true
  if (POSTER_PARAMS_MODE === "free") return false
  return isPublicPosterInstance()
}

/**
 * Preview blindata attiva: auto-on sui deploy condivisi (ElfHosted,
 * MULTI_USER=1). Override esplicito: PREVIEW_AUTH=1/0.
 */
export function isPreviewAuthRequired(): boolean {
  if (PREVIEW_AUTH_RAW === "1" || PREVIEW_AUTH_RAW === "true") return true
  if (PREVIEW_AUTH_RAW === "0" || PREVIEW_AUTH_RAW === "false") return false
  return isPublicPosterInstance()
}

export interface PreviewDowngradeInput {
  /** Presets attivi (isPresetsPosterMode). */
  readonly presets: boolean
  /** Istanza pubblica (isPublicPosterInstance). */
  readonly publicInstance: boolean
  /** Blindatura preview richiesta (isPreviewAuthRequired). */
  readonly previewAuth: boolean
  /** La richiesta porta uno spazio esistente (editor del proprietario: resta live). */
  readonly hasScopedUser: boolean
  /** Sessione sbloccata (cookie PIN/admin) o admin token: resta live. */
  readonly unlocked: boolean
}

/**
 * True quando una preview anonima va declassata a richiesta normale
 * (hardenata + cachabile): solo con blindatura opt-in attiva sull'hosting
 * condiviso, senza spazio e senza sessione. Default (flag OFF): mai.
 */
export function isPreviewDowngraded(input: PreviewDowngradeInput): boolean {
  if (!(input.presets && input.publicInstance && input.previewAuth)) return false
  if (input.hasScopedUser || input.unlocked) return false
  return true
}

// Allowlist esplicita dei parametri noti dell'endpoint poster: tutto il resto
// viene ignorato prima della cache key (?x=$RANDOM non crea più un miss).
// Chiavi schema (validation.ts:posterQuerySchema) + funzionali letti dalla
// route ma fuori schema (toggles, identità, token, debug).
export const POSTER_CACHE_ALLOWLIST: ReadonlySet<string> = new Set([
  // Schema query (bound R1).
  "extra", "label", "title", "genreName", "genreName2", "poster", "logo", "backdrop",
  "quality", "formats", "qmin", "lang", "tlang", "rsrc", "rw", "sash", "dct", "dnet", "imdbId", "wikidata_id",
  "rank", "animerank", "scale", "ox", "oy",
  ...Object.values(BADGE_GEOMETRY_QUERY),
  // Per-ITEM badge transforms (single rating pill / single quality-AV mark,
  // canonical wire form). Canonicalized below: an invalid value collapses onto
  // absent, so garbage can never fragment the cache with identical pixels.
  "bit",
  // Fallback-layout geometry profile (genre/quality/separate/network/logo),
  // canonicalized + quantized below; dropped for anonymous keyless requests.
  "fbg",
  "bscale", "box", "boy", "gradHeight", "blur", "bf", "bd", "voteAverage",
  "year", "rd", "fad", "mv", "fmt", "format", "shape", "layout", "freshScope", "layoutOthers", "qgl", "align", "ac", "act",
  "tl", "bl", "bs", "rs", "xbs", "bfont", "ucaseb", "gsep", "gstar", "ucaset", "sepnat", "sepmax", "votes", "sepcolor", "sepstyle", "ts", "tsh", "dv",
  // Text-as-logo (titoli senza logo TMDB): `ltext` è testo libero ma con
  // bound stretto (60) e canonicalizzato sul valore del mapping in presets
  // mode (come `extra`), così un ?ltext=$RANDOM non frammenta la cache;
  // `lfont` è l'enum finita dei font badge (ignoto → "inter").
  "ltext", "lfont",
  // Wordmark automatico (`lauto=1`, solo preview): il testo NON viaggia, si
  // deriva dal `title` sul server (stessa funzione del render Stremio), così
  // il save non eredita mai un testo automatico. Flag a bassa cardinalità:
  // presente solo quando la preview mostra una base senza titolo cotto.
  "lauto",
  // Base portrait scelta live dall'editor (`pbase`): path TMDB di un backdrop
  // della galleria. Canonicalizzato (solo path TMDB raster, vedi
  // sanitizePortraitBaseBackdropPath) e, come gli altri override immagine,
  // ignorato per gli anonimi sulle pubbliche in presets mode.
  "pbase",
  // Seasonal theme (ephemeral catalog context, both canvases with their own
  // asset): low cardinality enum like sepstyle/xbs — stays explicit in
  // compact mode, never inside `dv`. Valid value = own key; anything else
  // collapses onto absent (same unframed render, no poisoning — see
  // seasonal-theme.ts).
  "theme",
  // Funzionali (letti dalla route / poster-config, mai stile libero).
  "badges", "ranking", "rt", "bg", "by", "gs", "br", "bq", "qbs", "awardstyle", "ribbon", "cr", "sep", "netLogo", "netPos", "netStyle", "lanc", "qanc", "sepanc", "tanc", "xanc", "banc", "netFollow", "wp", "wpr", "wpm", "ti", "pr2",
  "age", "agecountry", "agebs", ...FRAME_PARAMS, ...VARIANT_FRAME_PARAMS,
  "pre", "prefx", "side", "hideLogo", "tint", "be", "lsh", "preview", "u", "user",
  "config", "c", "api_key", "mdblist_key", "simkl_key", "tvdb_key", "omdb_key",
  "region", "country", "logoFit", "debug", "netgeo", "df", "gtop", "bov",
  // Segui-spazio: politica di rivalidazione (entra in chiave/ETag via serializzazione).
  "live",
  // Effective-accent display sync (server-only, Stage 1): read-only JSON
  // branch `?accentmeta=1`. Allowlisted so it reaches the route; the route
  // strips it before the canonical key (same key as the image). No render
  // input — never changes poster bytes.
  "accentmeta",
  // Demo samples (Settings defaults preview only): separa le chiavi con/senza
  // campioni; il valore è fail-closed in normalizePosterCacheParams.
  "demosamples",
  // Pre-digital sample (`presample=1`, preview + demosamples): senza, la chiave
  // cache collide col render senza effetto e l'anteprima non cambia mai.
  "presample",
  // Sample award (`awardsample=1`, preview + demosamples): same contract.
  "awardsample",
  // Selezione generi (`gskip` salta Animation, `g2` secondo genere): cambiano il
  // badge, quindi devono entrare in chiave.
  "gskip", "g2",
  // Neutral style sample (preset thumbnails): preview + demosamples only,
  // fail-closed in normalizePosterCacheParams and dropped on non-preview.
  "sample",
  // Cache-busting del ranking client-side: allowlisted per transitare all'handler,
  // rimosso da normalizePosterCacheParams per non frammentare la cache interna del server.
  "rk",
])

// Numerici 0-100 (gradienti/blur/tinta/fade/ombra-alta/altezza-ombra) e offset px: step 5.
const STEP_5_PARAMS: ReadonlySet<string> = new Set([
  "gradHeight", "blur", "bf", "bd", "tint", "ts", "tsh",
  ...BADGE_GEOMETRY_OFFSET_QUERY,
  "ox", "oy", "box", "boy",
])

// Scale percentuali: step 10.
const STEP_10_PARAMS: ReadonlySet<string> = new Set([
  ...BADGE_GEOMETRY_SCALE_QUERY, "scale", "bscale",
])

// Metadata hints the route derives server-side (TMDB details / saved mapping)
// whenever the request carries no image override. Without an override they
// never change the render, so in presets mode they only fragment the cache.
const DERIVED_HINT_PARAMS: ReadonlySet<string> = new Set([
  "title", "genreName", "genreName2", "voteAverage", "year", "rd", "fad", "imdbId", "wikidata_id",
])

// rank: explicit rank override, kept as a canonical integer in [0, RANK_MAX]
// (0 = suppress the rank badge); larger values are dropped.
export const RANK_MAX = 100

/**
 * Path TMDB di un backdrop (`/abc123.jpg`), unica forma accettata da `pbase`:
 * la base portrait viene da un backdrop della galleria del titolo, non da una
 * base custom (quelle hanno già `poster=`/`backdrop=` e la loro allowlist
 * SSRF). Niente schemi, niente host, niente traversal: solo il nome file TMDB.
 */
const TMDB_BACKDROP_PATH_RE = /^\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/i

/**
 * Canonicalizza `pbase`: path TMDB raster oppure null (assente = base
 * automatica). Un valore malformato non arriva mai al fetch/render.
 */
export function sanitizePortraitBaseBackdropPath(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return TMDB_BACKDROP_PATH_RE.test(trimmed) ? trimmed : null
}

/**
 * Strict bounded parse for the ephemeral list-rank context `rk` (shared by
 * cache key, render preflight and tests — single point of truth, no drift).
 * Valid: integer 0..RANK_MAX (0 = explicit unranked). Anything else (null,
 * empty, non-int, out of bounds) = absent (legacy inert, no fetch skip).
 */
export function parseListRankParam(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 && n <= RANK_MAX ? n : null
}

/**
 * Final-rank precedence (shared by the poster route render + tests):
 * explicit `rank=` (manual override, preserved verbatim incl. >100 legacy)
 * wins; invalid/absent `rank=` falls through to valid `rk=` (list context,
 * decisione A); else the live `rankingRank` (null on miss — never resurrect).
 */
export function resolveFinalRankWithListContext(
  qRankRaw: string | null,
  qRkRaw: string | null,
  rankingRank: number | null,
): number | null {
  if (qRankRaw !== null && qRankRaw.trim() !== "") {
    const q = parseInt(qRankRaw, 10)
    if (q >= 0) return q
  }
  const lr = parseListRankParam(qRkRaw)
  if (lr !== null) return lr
  return rankingRank
}

function canonicalizeRank(params: URLSearchParams): void {
  const raw = params.get("rank")
  if (raw === null) return
  const n = Number(raw)
  if (Number.isInteger(n) && n >= 0 && n <= RANK_MAX) params.set("rank", String(n))
  else params.delete("rank")
}

// animerank: catalogs pass list positions (up to 500). Anything past the badge
// cap renders the same (no anime badge, no live MDBList fetch), so collapse it
// to one sentinel instead of dropping it, which would re-enable the fetch.
function canonicalizeAnimeRank(params: URLSearchParams): void {
  const raw = params.get("animerank")
  if (raw === null) return
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 0) params.delete("animerank")
  else params.set("animerank", String(Math.min(n, ANIME_RANK_MAX + 1)))
}

// rk: ephemeral list-rank context (position in the originating selected list).
// Same bounds as `rank` (0 = explicit unranked suppresses the badge, 1..100 =
// list rank wins over live trend/anime). Invalid (non-int, <0, >100) collapses
// onto absent (legacy inert buster behavior, no poisoning, no fetch skip).
function canonicalizeListRank(params: URLSearchParams): void {
  const raw = params.get("rk")
  if (raw === null) return
  const n = parseListRankParam(raw)
  if (n !== null) params.set("rk", String(n))
  else params.delete("rk")
}

/**
 * `sash`: enum-list dei bucket di priorità. Il parser del renderer
 * (`parseSashOrder`) è già canonico — token validi, dedup, ordine dato, solo
 * garbage → null (= catena defaults), vuoto esplicito → [] (= tutto spento).
 * Ri-serializzarlo è render-identico e collassa le grafie duplicate/garbage su
 * una sola entry. Presente-ma-garbage → assente (il renderer la tratta come i
 * default, quindi la chiave non perde informazione).
 */
function canonicalizeSash(params: URLSearchParams): void {
  const raw = params.get("sash")
  if (raw === null) return
  const parsed = parseSashOrder(raw)
  if (parsed === null) params.delete("sash")
  else params.set("sash", parsed.join(","))
}

/**
 * `formats`: lista di marchi qualità (formati A/V built-in + marchi del pack)
 * o sentinel `none`. Il renderer filtra già i token sconosciuti e tratta
 * `none`/vuoto/zero-token come "nessun marchio": canonicalizzare a quella
 * stessa semantica è render-identico e impedisce che
 * `formats=garbage1`/`formats=garbage2` creino due chiavi per lo stesso render
 * vuoto. Il cap è lo stesso del renderer (`MAX_QUALITY_MARKS`).
 */
function canonicalizeFormats(params: URLSearchParams): void {
  const raw = params.get("formats")
  if (raw === null) return
  const trimmed = raw.trim()
  if (trimmed === "" || trimmed.toLowerCase() === "none") {
    params.set("formats", "none")
    return
  }
  const valid = [...new Set(trimmed.split(",").map((t) => t.trim().toLowerCase()).filter(isQualityMarkId))]
    .slice(0, MAX_QUALITY_MARKS)
  params.set("formats", valid.length > 0 ? valid.join(",") : "none")
}

/**
 * `fmt`/`format`: enum finita del formato immagine servito. Il resolver
 * (`resolveImageFormat`) accetta solo webp/avif/jpeg/jpg (case-insensitive) e
 * per ogni altro valore ricade su Accept/default: canonicalizzare è
 * render-identico. `fmt` vuoto è falsy nel renderer (cade su `format`), e un
 * `fmt` presente-ma-ignoto SHADOWA `format` (letto come `fmt || format`):
 * in quel caso si eliminano entrambi, altrimenti il garbage resterebbe in
 * chiave senza cambiare un pixel.
 */
function canonicalImageFormat(raw: string): string | null {
  const v = raw.trim().toLowerCase()
  if (v === "jpeg" || v === "jpg") return "jpeg"
  if (v === "webp" || v === "avif") return v
  return null
}

function canonicalizeImageFormats(params: URLSearchParams): void {
  if (params.has("fmt")) {
    const raw = (params.get("fmt") ?? "").trim()
    if (!raw) {
      params.delete("fmt")
    } else {
      const v = canonicalImageFormat(raw)
      if (v) params.set("fmt", v)
      else {
        params.delete("fmt")
        params.delete("format")
      }
    }
  }
  if (params.has("format")) {
    const v = canonicalImageFormat(params.get("format") ?? "")
    if (v) params.set("format", v)
    else params.delete("format")
  }
}

// ---------------------------------------------------------------------------
// `quality` / `lang`: canonical values shared by the cache key AND the render.
//
// These two are the only render inputs the poster route used to read from the
// RAW request while the cache key came from the hardened copy. Rewriting them
// in one place only would desynchronize key and bytes: a garbage value would
// either mint a distinct entry for identical pixels or, worse, store its own
// pixels under the canonical key (cross-request poisoning). They are therefore
// canonicalized here and the route reads the canonical value back from the
// hardened copy — key and render can never diverge.
// ---------------------------------------------------------------------------

// Streaming tiers the quality badge and the `qmin` filter actually understand
// (`quality-tiers.ts`): the only labels the renderer can paint meaningfully.
const CANONICAL_POSTER_QUALITIES: ReadonlySet<string> = new Set(["4K", "FHD", "HD", "SD"])

/**
 * `quality`: manual streaming tier. Case-insensitive canonical uppercase for
 * the four known tiers (so `4k` and `4K` share one entry and `qmin` can
 * compare them); anything else is absent = auto-detected tier, i.e. the exact
 * render of a request without `quality=`.
 */
export function canonicalPosterQuality(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim().toUpperCase()
  return CANONICAL_POSTER_QUALITIES.has(v) ? v : null
}

// Language tags the poster endpoint genuinely localizes with: the UI languages
// the editor/meta forward (`SUPPORTED_UI_LANGS`, including the UI-only
// `es-419`/`pt-br`) plus the TMDB locales of the chart regions (`it-IT`,
// `es-MX`, … — explicit manual URLs; logo tiering handles those aliases).
const POSTER_LANG_SPELLINGS: ReadonlySet<string> = new Set([
  ...SUPPORTED_UI_LANGS,
  ...CHART_REGIONS.map((r) => r.lang),
])
// Case-insensitive fallback. UI spelling wins on a case-only clash
// (`pt-br`/`pt-BR`): it is the one the app itself emits, and every downstream
// consumer (dictionary lookup, logo tiers) lowercases it anyway.
const POSTER_LANG_BY_LOWER: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>()
  for (const code of SUPPORTED_UI_LANGS) {
    const key = code.toLowerCase()
    if (!map.has(key)) map.set(key, code)
  }
  for (const region of CHART_REGIONS) {
    const key = region.lang.toLowerCase()
    if (!map.has(key)) map.set(key, region.lang)
  }
  return map
})()

/**
 * `lang`: canonical language tag (exact spelling first, then a unique
 * case-insensitive match). An unknown tag collapses onto absent: the render
 * falls back to the saved UI language > region language (the same fallback as no
 * `lang=` at all), so a garbage tag can neither fragment the cache nor repaint
 * another request's entry.
 */
export function canonicalPosterLang(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim()
  if (!trimmed) return null
  if (POSTER_LANG_SPELLINGS.has(trimmed)) return trimmed
  return POSTER_LANG_BY_LOWER.get(trimmed.toLowerCase()) ?? null
}

function canonicalizeQuality(params: URLSearchParams): void {
  if (!params.has("quality")) return
  const quality = canonicalPosterQuality(params.get("quality"))
  if (quality) params.set("quality", quality)
  else params.delete("quality")
}

function canonicalizeLang(params: URLSearchParams): void {
  if (!params.has("lang")) return
  const lang = canonicalPosterLang(params.get("lang"))
  if (lang) params.set("lang", lang)
  else params.delete("lang")
}

function quantizeInPlace(params: URLSearchParams, key: string, step: number): void {
  const raw = params.get(key)
  if (raw === null || raw === "") return
  const n = Number(raw)
  if (!Number.isFinite(n)) return // clamp/400 downstream invariati
  params.set(key, String(Math.round(n / step) * step))
}

// Palette accent ammessa per le query: i fallback di genere (badges.ts) —
// riuso esistente, 18 colori, set finito per la chiave di cache.
const ACCENT_PALETTE: ReadonlySet<string> = new Set(
  Object.values(GENRE_FALLBACK).map((c) => c.toLowerCase()),
)

function canonicalizeAccent(raw: string | null): string | null {
  if (raw === null) return null
  const v = raw.trim().toLowerCase()
  if (!/^#([0-9a-f]{3}){1,2}$/.test(v)) return null
  const full = v.length === 4
    ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`
    : v
  return ACCENT_PALETTE.has(full) ? full : null
}

export interface HardenPosterQueryInput {
  /** Modalità presets attiva (isPresetsPosterMode). */
  readonly presets: boolean
  /** Richiesta preview WYSIWYG: sempre esente. */
  readonly preview: boolean
  /** Senza user space (né ?u= né namespace): override immagini bloccati. */
  readonly anonymous: boolean
  /** Hosting condiviso (isPublicPosterInstance: ElfHosted o multi-utente). */
  readonly publicInstance: boolean
  /** Mapping salvato esistente per questo titolo+namespace. */
  readonly hasMapping: boolean
  /** customBadge grezzo del mapping (solo se hasMapping). */
  readonly mappingCustomBadge?: string | null
  /**
   * Text-as-logo salvato nel mapping (solo se hasMapping): in presets mode il
   * testo libero della query viene canonicalizzato su questo valore (stessa
   * chiave degli URL Stremio), come già avviene per `extra`. Assente = la
   * query non può introdurre un wordmark nuovo.
   */
  readonly mappingLogoText?: string | null
  /** Font del wordmark salvato (enum badge; normalizzato al sito d'uso). */
  readonly mappingLogoFont?: string | null
  /** Shape effettiva del render (resolvePosterShape). Assente = solo `shape=` della query. */
  readonly landscape?: boolean
}

/**
 * Restituisce una COPIA dei parametri con l'hardening applicato (mai mutata
 * la request): quantizzazione + palette ac + canonicalizzazione extra +
 * strip override immagini. Con presets OFF o preview=1 ritorna copia intatta.
 * I numerici liberi sono quantizzati solo senza mapping curato (I1: il poster
 * Stremio di un titolo salvato deve rendere i valori esatti della preview).
 */
export function hardenPosterSearchParams(
  source: URLSearchParams,
  input: HardenPosterQueryInput,
): URLSearchParams {
  const params = new URLSearchParams(source)
  if (!input.presets || input.preview) return params

  // I1 (WYSIWYG parity): numeric tuning on a CURATED per-title mapping is
  // exempt from quantization. The editor preview shows the exact staged
  // values and the save stores them verbatim; the delivered Stremio URL
  // carries those same values, so quantizing only the delivered request
  // rounded the poster within one step (e.g. tox 3 → 5) on presets
  // instances. Anonymous keyless requests (no saved mapping) keep the coarse
  // steps and the anti cache-busting behavior. Trade-off (documented): a
  // request for a title that HAS a mapping is trusted as curated, so its
  // explicit numerics are not collapsed; this is the only signal available
  // to the hardening layer (mapping existence), and it is fail-closed for
  // every unmapped title.
  const quantizeNumerics = !input.hasMapping
  if (quantizeNumerics) {
    for (const key of STEP_5_PARAMS) quantizeInPlace(params, key, 5)
    for (const key of STEP_10_PARAMS) quantizeInPlace(params, key, 10)
  }

  // Per-ITEM badge corrections (`bit`): the canonical wire form carries free
  // numerics (scale 10..200, offsets ±2000), so unquantized it lets any
  // request mint a near-infinite set of cache entries over pixel-identical
  // renders (P6). Re-serialize it with the same coarse steps as the group
  // transforms (scale step 10, offsets step 5). PRESENCE is preserved: a
  // payload that quantizes to neutral stays an explicit `bit=` clear (absent
  // would inherit the saved mapping instead — a different render), and
  // garbage fails closed onto that same explicit clear, exactly like
  // normalizePosterCacheParams.
  if (params.has("bit")) {
    params.set("bit", canonicalizeBadgeItemTransforms(params.get("bit"), { quantize: quantizeNumerics }) ?? "")
  }
  // `fbg`: same presence rule as `bit` (an explicit empty value clears the
  // saved profile, absent inherits it), quantized like the group transforms.
  if (params.has("fbg")) {
    params.set("fbg", canonicalFallbackGeometry(params.get("fbg"), { quantize: quantizeNumerics }) ?? "")
  }
  // Cornice qualità (`qfr`): forma "x,y,w,h" in permille, clamp deterministico.
  // Vuoto/`0` = none esplicito (presenza preservata, così un override può
  // azzerare un valore ereditato); invalido = parametro rimosso. Niente
  // quantizzazione: l'editor deve restare identico.
  // Landscape: famiglie senza spec landscape eliminate. Shape EFFETTIVA (input.landscape).
  canonicalizeFrameParams(params, input.landscape ?? (params.get("shape") ?? "").toLowerCase() === "landscape")

  if (params.has("ac")) {
    const ac = canonicalizeAccent(params.get("ac"))
    if (ac) params.set("ac", ac)
    else params.delete("ac")
  }
  if (params.has("act")) {
    const act = params.get("act") === "auto" ? "auto" : canonicalizeAccent(params.get("act"))
    if (act) params.set("act", act)
    else params.delete("act")
  }

  // Free-text solo da mapping curato: la query viene canonicalizzata sul
  // valore salvato (stessa chiave degli URL Stremio legacy), altrimenti drop.
  // Le rank-key non viaggiano mai come extra (il server le riproduce dal rank).
  params.delete("extra")
  params.delete("label")
  const cb = input.mappingCustomBadge
  if (input.hasMapping && cb && !isRankKey(cb)) params.set("extra", cb)

  // Text-as-logo: stesso contratto del free-text `extra`. Il wordmark della
  // query non può mintare un render nuovo in presets mode: si canonicalizza
  // sul valore salvato nel mapping (assente = nessun logo, cioè la resa
  // storica). Il font è un enum finita, normalizzato sempre.
  params.delete("ltext")
  params.delete("lfont")
  // Wordmark automatico: il render Stremio (non-preview) non può mintare un
  // wordmark via query su istanze pubbliche in presets mode (il testo deriva
  // dal titolo, ma il flag abiliterebbe la composizione su qualunque URL).
  // La preview bypassa l'hardening (preview=1) e resta WYSIWYG.
  params.delete("lauto")
  if (input.hasMapping) {
    const savedText = sanitizeLogoText(input.mappingLogoText)
    if (savedText) {
      params.set("ltext", savedText)
      params.set("lfont", normalizeLogoFont(input.mappingLogoFont))
    }
  }

  canonicalizeRank(params)
  canonicalizeAnimeRank(params)
  canonicalizeListRank(params)
  canonicalizeSash(params)
  canonicalizeFormats(params)
  canonicalizeImageFormats(params)

  // `mv`: versione del mapping lato client, letta SOLO dal path immutable
  // header sulla request RAW (la route usa `req.nextUrl.searchParams`), mai dal
  // render (la versione autorevole è già `mapVersion` nella chiave). Non deve
  // quindi mintare una entry di cache: la sua eventuale canonicalizzazione qui
  // non tocca né pixel né header.
  // `rw`: parametro ritirato/inerte — nessun consumer lo legge; nessuna chiave.
  params.delete("mv")
  params.delete("rw")

  // `quality` e `lang`: canonicalizzati QUI e letti dalla route dalla copia
  // hardenata (unico valore per chiave e render, vedi canonicalPosterQuality/
  // canonicalPosterLang). Garbage → assente (stessa resa dell'assenza), mai una
  // entry distinta a pixel identici e mai byte estranei sotto la chiave pulita.
  canonicalizeQuality(params)
  canonicalizeLang(params)

  // Rating sources: supported ids only, deduplicated (order kept).
  if (params.has("rsrc")) {
    const parsed = parseRatingSources(params.get("rsrc"))
    const unique = parsed ? [...new Set(parsed)] : []
    if (unique.length > 0) params.set("rsrc", unique.join(","))
    else params.delete("rsrc")
  }

  // Override sorgente immagine senza user space su pubblica: ignorati (`pbase`
  // è un override immagine come gli altri: il path scelto mintava una entry
  // per richiesta anonima).
  if (input.publicInstance && input.anonymous) {
    params.delete("poster")
    params.delete("logo")
    params.delete("backdrop")
    params.delete("pbase")
    // Per-item badge corrections are CURATED data (mapping del titolo, config
    // token, defaults dello spazio): una URL anonima keyless non può inventarle
    // (P6). Il drop è equivalente al render curato quando il valore era quello
    // salvato, perché `bit` assente eredita la catena mapping > token >
    // defaults; diversamente era solo un mint di chiavi.
    params.delete("bit")
    params.delete("fbg")
  }
  // Without an image override the route reads these from TMDB / the mapping:
  // drop them so they neither split the cache nor steer the JustWatch match.
  // Truthiness, not presence: the route treats an empty poster= as no override.
  if (!params.get("poster")) {
    for (const key of DERIVED_HINT_PARAMS) params.delete(key)
  }

  // Removed Badge Lab params (`badgePreset`/`prv`/`pt`/`bp`/`bpf`/`bpt`):
  // the custom badge library is retired — legacy query values are inert and
  // collapse onto the native key, never a separate render or cache entry.
  params.delete("badgePreset")
  params.delete("prv")
  params.delete("pt")
  params.delete("bp")
  params.delete("bpf")
  params.delete("bpt")
  // lanc: enum finita (LOGO_ANCHORS) — garbage collassato come netPos.
  if (params.has("lanc")) {
    const v = (params.get("lanc") || "").toLowerCase()
    if (isLogoAnchor(v)) params.set("lanc", v)
    else params.delete("lanc")
  }
  // qanc: enum finita (QUALITY_ANCHORS) — garbage collassato come netPos.
  if (params.has("qanc")) {
    const v = (params.get("qanc") || "").toLowerCase()
    if (isQualityAnchor(v)) params.set("qanc", v)
    else params.delete("qanc")
  }
  // sepanc: enum finita SENZA above/below (SEPARATE_ANCHORS) — garbage collassato come qanc.
  if (params.has("sepanc")) {
    const v = (params.get("sepanc") || "").toLowerCase()
    if (isSeparateAnchor(v)) params.set("sepanc", v)
    else params.delete("sepanc")
  }
  // tanc: enum finita (TOP_BADGE_ANCHORS) — stesso collasso di qanc.
  if (params.has("tanc")) {
    const v = (params.get("tanc") || "").toLowerCase()
    if (isTopBadgeAnchor(v)) params.set("tanc", v)
    else params.delete("tanc")
  }
  // xanc: stessa enum finita (EXTRA_BADGE_ANCHORS) — collasso identico a tanc.
  if (params.has("xanc")) {
    const v = (params.get("xanc") || "").toLowerCase()
    if (isExtraBadgeAnchor(v)) params.set("xanc", v)
    else params.delete("xanc")
  }
  // banc: enum finita (BOTTOM_ANCHORS) — garbage collassato come netPos.
  if (params.has("banc")) {
    const v = (params.get("banc") || "").toLowerCase()
    if (isBottomAnchor(v)) params.set("banc", v)
    else params.delete("banc")
  }
  // netPos: enum finita (auto/top/tl/tr) — garbage collassato (stesso render
  // di auto, che il server risolve da solo).
  // bov: enum finita (move|hide). "move" è il default; garbage = param rimosso.
  if (params.has("bov")) {
    const v = (params.get("bov") || "").toLowerCase()
    if (isBadgeOverflow(v)) params.set("bov", v)
    else params.delete("bov")
  }
  if (params.has("netPos")) {
    const v = (params.get("netPos") || "").toLowerCase()
    if (isNetworkLogoPosition(v)) params.set("netPos", v)
    else params.delete("netPos")
  }
  // netStyle: enum finita (logo/icon) — garbage collassato come netPos.
  if (params.has("netStyle")) {
    const v = (params.get("netStyle") || "").toLowerCase()
    if (isNetworkLogoStyle(v)) params.set("netStyle", v)
    else params.delete("netStyle")
  }
  // agecountry: territorio ISO-2 maiuscolo, GLOBAL esplicitamente escluso
  // (non è un territorio di certification). Presente-ma-invalido → delete:
  // il resolver cade sul default di spazio come con l'assenza (stesso
  // render, un'unica chiave — mai avvelenamento). Solo in presets mode
  // (preview WYSIWYG e istanze private passano intatte; la normalizzazione
  // chiave in normalizePosterCacheParams copre tutti i modi).
  if (params.has("agecountry")) {
    const v = (params.get("agecountry") || "").trim().toUpperCase()
    if (/^[A-Z]{2}$/.test(v) && v !== "GLOBAL") params.set("agecountry", v)
    else params.delete("agecountry")
  }
  // sepstyle: enum finita ("column"/"bottom-bar"/"bottom-pills"), query
  // case-insensitive con canonical lowercase (stessa policy di
  // resolveSeparateRatingsStyle e normalizePosterCacheParams). Valore
  // presente ma non valido (garbage o vuoto) → "column" esplicito, MAI
  // delete: cancellarlo cambierebbe semantica (l'assenza eredita
  // mapping/default, il garbage rende column).
  if (params.has("sepstyle")) {
    const v = (params.get("sepstyle") || "").toLowerCase()
    params.set("sepstyle", isSeparateRatingsStyle(v) ? v : "column")
  }
  // layout: enum finita ("standard"/"fresh"), query case-insensitive con
  // canonical lowercase (stessa policy di resolvePosterLayout e
  // normalizePosterCacheParams). Valore presente ma non valido (garbage o
  // vuoto) → "standard" esplicito, MAI delete: cancellarlo cambierebbe
  // semantica (l'assenza eredita mapping/default, il garbage rende standard).
  if (params.has("layout")) {
    const v = (params.get("layout") || "").toLowerCase()
    params.set("layout", isPosterLayout(v) ? v : "standard")
  }
  // freshScope: enum finita ("all"/"ranked"), query case-insensitive con
  // canonical lowercase (stessa policy di resolvePosterFreshScope e
  // normalizePosterCacheParams). Valore presente ma non valido (garbage o
  // vuoto) → "ranked" esplicito (default condiviso, fail-closed: restringe
  // Fresh invece di allargarlo), MAI delete: cancellarlo cambierebbe
  // semantica (l'assenza eredita mapping/default, il garbage rende ranked).
  if (params.has("freshScope")) {
    const v = (params.get("freshScope") || "").toLowerCase()
    params.set("freshScope", isPosterFreshScope(v) ? v : DEFAULT_POSTER_FRESH_SCOPE)
  }
  // layoutOthers: enum finita, stessa policy di layout (invalido = standard esplicito).
  if (params.has("layoutOthers")) {
    const v = (params.get("layoutOthers") || "").toLowerCase()
    params.set("layoutOthers", isPosterOtherLayout(v) ? v : "standard")
  }
  // qgl: enum finita ("stacked"/"row") del layout del gruppo qualità, stessa
  // policy di freshScope: presente ma non valido → "stacked" esplicito
  // (fail-closed, mai delete: l'assenza eredita mapping/default).
  if (params.has("qgl")) {
    const v = (params.get("qgl") || "").toLowerCase()
    params.set("qgl", isQualityGroupLayout(v) ? v : DEFAULT_QUALITY_GROUP_LAYOUT)
  }

  // F2 mirror: canonicalize allowlisted params in presets mode too, so the
  // hardened path and the normalize path agree (identical renders one key).
  // dv: valid compact hash only.
  if (params.has("dv")) {
    const v = (params.get("dv") || "").trim().toLowerCase()
    if (/^[0-9a-f]{8}$/.test(v)) params.set("dv", v)
    else params.delete("dv")
  }
  // region / country
  for (const key of ["region", "country"]) {
    if (!params.has(key)) continue
    const code = parseRegion(params.get(key))
    if (code) params.set(key, code)
    else params.delete(key)
  }
  // logoFit: render treats anything !== "0" as enabled; canonicalize present
  // values to "0"/"1" (exact "0" only is OFF), never delete a present value.
  if (params.has("logoFit")) {
    const v = params.get("logoFit") || ""
    params.set("logoFit", v === "0" ? "0" : "1")
  }
  // debug / netgeo
  for (const key of ["debug", "netgeo"]) {
    if (!params.has(key)) continue
    if (params.get(key) === "1") params.set(key, "1")
    else params.delete(key)
  }
  // prefx: sottoinsieme canonico di "bgl" o "0"; non valido = assente.
  // "bgl" resta esplicito: la preview deve poter scavalcare un default salvato.
  if (params.has("prefx")) {
    const v = canonicalPreEffects(params.get("prefx"))
    if (v === null) params.delete("prefx")
    else params.set("prefx", v)
  }
  // side
  if (params.has("side")) {
    const v = (params.get("side") || "").trim().toLowerCase()
    if (v === "left" || v === "right") params.set("side", v)
    else params.delete("side")
  }
  // age: render treats anything !== "0" as enabled; canonicalize present
  // values to "0"/"1" (exact "0" only is OFF), never delete a present value.
  if (params.has("age")) {
    const v = params.get("age") || ""
    params.set("age", v === "0" ? "0" : "1")
  }
  // qbs: present-invalid -> "standard" explicit
  if (params.has("qbs")) {
    const v = params.get("qbs") || ""
    params.set("qbs", isQualityBadgeStyle(v) ? v : "standard")
  }
  // bs / rs: drop invalid (render falls through)
  for (const [key, guard] of [["bs", isBadgeStyle], ["rs", isRankingBadgeStyle]] as const) {
    if (!params.has(key)) continue
    const v = params.get(key) || ""
    if (!guard(v)) params.delete(key)
  }
  // malformed numerics
  const NUMERIC_POSTER_PARAMS: ReadonlySet<string> = new Set([
    ...Object.values(BADGE_GEOMETRY_QUERY),
    "rank", "animerank", "rk", "scale", "ox", "oy", "bscale", "box",
    "boy", "gradHeight", "blur", "bf", "bd", "tint", "ts", "tsh", "mv",
    "year", "voteAverage",
  ])
  for (const key of NUMERIC_POSTER_PARAMS) {
    if (!params.has(key)) continue
    const v = params.get(key) || ""
    const n = Number(v)
    if (!Number.isFinite(n)) params.delete(key)
  }

  return params
}
