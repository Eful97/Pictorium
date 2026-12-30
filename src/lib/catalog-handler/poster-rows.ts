import { NextRequest } from "next/server"
import type { ServerDefaults } from "@/lib/server-defaults"
import { getAll, getById, type Mapping } from "@/lib/store"
import type { PictoriumUserConfig } from "@/lib/config-token"
import { posterUrlOriginal } from "@/lib/tmdb"
import { buildStremioPosterUrl, stremioPosterShape } from "@/lib/stremio-poster-url"
import { getOriginFromRequest } from "@/lib/poster-public-url"
import { resolveEffectiveSeasonalTheme, type SeasonalTheme } from "@/lib/seasonal-theme"
import { getExplicitCatalogShape, mappingHasBothShapeBases, normalizeCatalogShapeKeys } from "@/lib/catalog-shape"
import { getCatalogLayout } from "@/lib/catalog-layout"
import { isPosterMapping, type PosterShape } from "@/lib/types"

// La chiave MDBList della richiesta resta SOLO server-side (fetch rank/voti
// al momento del catalogo): non entra mai nel poster URL (M2 — finirebbe nel
// DB Stremio/log/proxy). Il poster risolve il rank via `animerank` incorporato
// o fallback d'istanza/mapping.
/**
 * Per-request poster context (H2): the old per-row helper re-resolved
 * namespace defaults, the config token and one store lookup per row — on a
 * cold 20-row catalog that is 20x defaults/store work plus 20x decodeConfig.
 * This is built ONCE per catalog request (from the already-resolved
 * effectiveDefaults/userConfig plus a single getAll-derived Map) and every
 * row helper below stays synchronous: mapping lookup, explicit-shape
 * resolution and both poster URL builds are pure CPU.
 */
interface PosterRowContext {
  scopedUser: string | null
  defaults: ServerDefaults
  origin: string
  posterLang: string
  posterRegion?: string
  configParam?: string | null
  userParam?: string | null
  catalogId: string
  seasonalTheme: SeasonalTheme | null
  /**
   * Single getAll-derived Map for the request namespace (H2). Null when the
   * store module exposes no getAll (unit-test module mocks that stub only
   * getById): row resolution then falls back to the old per-row getById, so
   * those tests keep exercising their mocked path unchanged.
   */
  mappingByKey: Map<string, Mapping> | null
  /** Explicit per-catalog shape for THIS request id (request-constant). */
  explicitShape: PosterShape | undefined
  catalogLayout?: import("@/lib/types").PosterLayout
}


/**
 * Single getAll-derived Map for the request namespace (H2): `getById` per
 * row re-read the whole store each time (same cached payload, repeated
 * per-row work). Keys mirror `getById` (`movie:<id>` / `tv:<id>`).
 */
function posterMappingKey(type: "movie" | "series", id: number): string {
  return `${type === "series" ? "tv" : "movie"}:${id}`
}


export async function buildPosterRowContext(opts: {
  scopedUser: string | null
  effectiveDefaults: ServerDefaults
  userConfig: Partial<PictoriumUserConfig> | null
  configParam: string | null
  req: NextRequest
  posterLang: string
  posterRegion?: string
  userParam: string | null
  catalogId: string
  seasonalTheme: SeasonalTheme | null
}): Promise<PosterRowContext> {
  // Same merge the old per-row helper computed per row (token wins over the
  // namespace server defaults); without a token the namespace defaults apply
  // verbatim. decodeConfig runs once per request at the call site above — the
  // decoded value arrives here, never re-decoded per row.
  const defaults = opts.configParam && opts.userConfig
    ? { ...opts.effectiveDefaults, ...opts.userConfig }
    : opts.effectiveDefaults
  let mappingByKey: Map<string, Mapping> | null = null
  try {
    // NOTE: merely touching the getAll binding throws under unit-test module
    // mocks that stub only getById — caught here, falling back below. Same
    // for a failing store (fail-open: rows serve with default shape).
    mappingByKey = new Map<string, Mapping>()
    for (const m of await getAll(opts.scopedUser)) {
      if (isPosterMapping(m)) mappingByKey.set(`${m.mediaType}:${m.tmdbId}`, m)
    }
  } catch {
    // Test-mock fallback (no getAll export) or failing store: per-row getById
    // in resolveRowMapping, the same mocked path as before.
    mappingByKey = null
  }
  return {
    scopedUser: opts.scopedUser,
    defaults,
    origin: getOriginFromRequest(opts.req),
    posterLang: opts.posterLang,
    posterRegion: opts.posterRegion,
    configParam: opts.configParam,
    userParam: opts.userParam,
    catalogId: opts.catalogId,
    seasonalTheme: opts.seasonalTheme,
    mappingByKey,
    catalogLayout: getCatalogLayout(opts.catalogId, defaults.catalogLayouts),
    // Per-catalog format (TaskB): an explicit poster|landscape override for
    // THIS catalog id always wins (either direction, mapping ignored);
    // absent keys keep the legacy stremioPosterShape behavior byte-identically.
    // Normalized once per request (legacy posterium-* accepted) — every row
    // inherits it. The stored mapping is never rewritten.
    explicitShape: getExplicitCatalogShape(
      opts.catalogId,
      normalizeCatalogShapeKeys(defaults.catalogShapes),
    ),
  }
}


/**
 * Poster URL + banner landscape + landscapePoster NuvioTV + formato canvas di
 * un item in un'unica risoluzione mapping: UN solo getById per item (il
 * lookup è cachato, ma la doppia chiamata raddoppiava comunque il lavoro per
 * ogni riga del catalogo).
 *
 * The `banner` is the same Pictorium rendering in landscape 16:9 canvas
 * WITHOUT baked-in logo (landscape profile of the mapping): stays for
 * clients that read it. NuvioTV instead ignores `banner` and reads
 * `landscapePoster`: for landscape titles (also forced by the global default)
 * it is the same canvas with baked-in logo (untouchable image, Nuvio must
 * not overlay anything) — emitted only then. `background` stays the raw
 * backdrop for the detail-page hero.
 *
 * Dual-format saved titles (both base families in the mapping, see
 * `mappingHasBothShapeBases`) serve BOTH canvases at once instead of
 * collapsing to the last saved shape: `poster` is the PORTRAIT rendering
 * (portrait profile) and `landscapePoster` the LANDSCAPE rendering
 * (landscape profile, baked-in logo), each from its own saved base. The
 * client picks per view (Stremio poster vs Nuvio horizontal layout) and
 * `posterShape` truthfully describes `poster`. Single-base titles keep the
 * historical resolution byte-identically, global landscape forcing included.
 */
/**
 * Per-row mapping resolution: request Map hit in production, per-row getById
 * only under unit-test module mocks without getAll (same mocked path as
 * before, unchanged behavior there).
 */
async function resolveRowMapping(
  ctx: PosterRowContext,
  type: "movie" | "series",
  id: number,
): Promise<Mapping | null> {
  if (ctx.mappingByKey) return ctx.mappingByKey.get(posterMappingKey(type, id)) ?? null
  try {
    const row = await getById(type === "series" ? "tv" : "movie", id, ctx.scopedUser)
    return isPosterMapping(row) ? row : null
  } catch {
    return null
  }
}


export async function buildPosterRowUrls(
  ctx: PosterRowContext,
  type: "movie" | "series",
  id: number,
  animeRankParam?: number | null,
  rankBusterParam?: number | string | null,
): Promise<{ poster: string; banner: string; landscapePoster?: string; posterShape: PosterShape }> {
  const mapping = await resolveRowMapping(ctx, type, id)
  // Per-catalog layout: unsaved titles only (a saved title keeps its own).
  // `freshScope=all`, otherwise Fresh/Card would skip unranked titles.
  const layout = mapping ? undefined : ctx.catalogLayout
  const layoutDefaults = layout ? { posterLayout: layout, posterFreshScope: "all" as const } : null
  const rowDefaults = layoutDefaults
    ? { ...ctx.defaults, ...layoutDefaults, landscape: { ...ctx.defaults.landscape, ...layoutDefaults } }
    : ctx.defaults
  const base = {
    origin: ctx.origin,
    type,
    id,
    defaults: rowDefaults,
    mapping,
    lang: ctx.posterLang,
    region: ctx.posterRegion,
    config: ctx.configParam || undefined,
    user: ctx.userParam || undefined,
    animerank: animeRankParam ?? undefined,
    rankBuster: rankBusterParam ?? undefined,
    seasonalTheme: ctx.seasonalTheme ?? undefined,
  } as const
  // Dual-format: both bases saved -> serve both canvases, `poster` = portrait.
  // Single-format: historical card-shape resolution untouched.
  const dualBase = mappingHasBothShapeBases(mapping)
  const posterShape: PosterShape = dualBase
    ? "poster"
    : (ctx.explicitShape ?? stremioPosterShape(mapping, ctx.defaults))
  // Portrait SCELTO per contratto (dual-format `poster` field o override
  // esplicito del catalogo): deve viaggiare come `shape=poster` esplicito,
  // altrimenti il renderer risolve la forma dal mapping salvato (ultima forma,
  // es. landscape) e serve byte landscape nel campo `poster`. Il portrait
  // naturale resta senza parametro (URL legacy byte-identici, cache intatta).
  const forcePosterShape = posterShape === "poster" && (dualBase || ctx.explicitShape === "poster")
  // Cornice stagionale (contesto effimero del catalogo di origine): viaggia
  // nel `poster` su entrambi i canvas (ognuno rende il proprio asset
  // 500×750 / 768×432, mai stirato) — il banner pulito resta byte-identico
  // (canvas landscape SENZA tema: il builder lo esclude via hideLogo).
  // La scelta per-titolo salvata vince sul contesto lista (esplicita a tema
  // segue il titolo ovunque, `none` lo sopprime, assente = Automatico segue
  // la lista) — vedi resolveEffectiveSeasonalTheme.
  const effectiveTheme = resolveEffectiveSeasonalTheme(mapping?.seasonalTheme ?? null, ctx.seasonalTheme)
  // Global family default map: pure shape-effective SERVER defaults (the
  // `defaults` above may be merged with a config token, which is a config
  // level, not a global default). Cache-only dependency — never a `bp`
  // override, so mapping/config precedence stays intact.
  const poster = buildStremioPosterUrl({
    ...base,
    forceShape: posterShape,
    forcePosterShape,
    seasonalTheme: effectiveTheme ?? undefined,
  }).toString()
  // Banner pulito: canvas landscape senza logo baked-in (per i client che
  // sovrappongono già il logo da catalogo) + badge genere in basso a destra.
  const banner = buildStremioPosterUrl({
    ...base,
    defaults: ctx.defaults,
    forceShape: "landscape",
    hideLogo: true,
  }).toString()
  // NuvioTV: immagine esattamente come Pictorium (logo baked-in, vedi
  // poster-service). Dual-format: il canvas landscape del suo profilo/base.
  // Single-format landscape: è lo stesso `poster` (nessun secondo render).
  const landscapePoster = dualBase
    ? buildStremioPosterUrl({
      ...base,
      forceShape: "landscape",
      seasonalTheme: effectiveTheme ?? undefined,
    }).toString()
    : posterShape === "landscape" ? poster : undefined
  return { poster, banner, landscapePoster, posterShape }
}


export function catalogBackground(backdropPath: string | null | undefined): string | undefined {
  return backdropPath ? posterUrlOriginal(backdropPath) : undefined
}
