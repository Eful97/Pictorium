import { createHash } from "node:crypto"
import sharp from "sharp"
import { THUMBNAIL_BASE_WIDTH } from "./image-quality"
import { renderGenreBadge, renderSVG } from "@/lib/svg-badge"
import { renderMultiRatings } from "@/lib/multi-rating-renderer"
import { loadSeparateRatingLogo, renderSeparateRatingsBottom, renderSeparateRatingsNotch, renderSeparateRatingsSideNotch } from "@/lib/separate-rating-renderer"
import { TOP_SHADOW_FILTER, TOP_SHADOW_PAD, escSvg, estimateTextWidth, fontFamilyFor, notchPathD } from "@/lib/badge-svg-shared"
import { formatSeparateValue } from "@/lib/ratings"
import { adaptiveAccentHexForBand, badgeBody, badgeCanvasForBody, extractSceneTint, fitBadgeToCanvas, insertFrostedGlassUnderlays, scaleBadgeBleed } from "@/lib/poster-render-helpers"
import type { PosterComposite } from "@/lib/poster-render-helpers"
import { computeRegionStats } from "@/lib/image-utils"
import { TOP_LIGHT_LUMINANCE } from "@/lib/constants"
import { THUMBNAIL_BADGE_STYLES, THUMBNAIL_NEUTRAL_EXTRA_STYLES, notchMaterialOf, type ThumbnailBadgeStyle, type ThumbnailLayout } from "@/lib/badge-styles"
import { renderThumbnailLayout } from "@/lib/thumbnail-layout"
import type { BadgeStyle, NotchEdge } from "@/lib/badge-styles"
import { genreBadgeConsumesAccent } from "@/lib/badge-layout"
import { RENDER_VERSION } from "@/lib/render-version"
import { containScale, frameToPx, serializeBadgeFrame, type BadgeFrame } from "@/lib/badge-frame"
import type { BadgeBleed } from "@/lib/poster-render-helpers"
import { readResponseBodyCapped } from "@/lib/outbound-stats"
import { isTmdbImageCdnUrl } from "@/lib/resolve-image"
import {
  DYNAMIC_ROTATION_CUT_HOUR_UTC,
  dynamicRotationBucket,
  rotationIndexFor,
} from "@/lib/poster-rotation"
import type { RatingItem } from "@/lib/custom-rating"
import type { EpisodeRatingsProviderId } from "@/lib/episode-ratings-provider"

/**
 * Thumbnail compositor for a single TV episode still.
 *
 * Read-only by design: the still is fetched from the public TMDB image CDN,
 * the rating pills are rendered by the EXISTING badge renderers
 * (`renderGenreBadge` for the neutral ★, `renderSeparateRatingsBottom` for a
 * genuinely episode-scoped branded pill, `renderMultiRatings` as the text
 * fallback) and the result is composited with sharp. There is no second
 * poster renderer here: the pills use the same shared recipes as the poster
 * pipeline, only the placement is local.
 */

/**
 * Allowlisted thumbnail widths (16:9 canvas: h = round(w * 9 / 16)).
 *
 * 1280 is the largest sanctioned size (TOP 720p = 1280x720); 1080/Max stay
 * out until they are measured.
 */
export const THUMBNAIL_WIDTHS = [160, 320, 480, 640, 768, 1280] as const
export type ThumbnailWidth = (typeof THUMBNAIL_WIDTHS)[number]
export const DEFAULT_THUMBNAIL_WIDTH: ThumbnailWidth = 320

export const THUMBNAIL_BADGE_MODES = ["both", "vote", "custom"] as const
export type ThumbnailBadgeMode = (typeof THUMBNAIL_BADGE_MODES)[number]
export const DEFAULT_THUMBNAIL_BADGE_MODE: ThumbnailBadgeMode = "both"

/**
 * Visual style of the neutral vote pill, reusing the EXISTING poster badge
 * recipes (`renderGenreBadge` `bs` values) with no second renderer:
 * - `pill`     → historical satin pill (default, byte-identical);
 * - `bordo`    → rect + border + protective bg;
 * - `vetro`    → liquid glass, same box model;
 * - `branded`  → the separate branded renderer path (its own material; the
 *                bordo/vetro/pill style is ignored there);
 * - `naked`    → no container at all: the vote source's own brand mark
 *                (IMDb/TMDB, unchanged asset) + a WHITE score with a soft dark
 *                halo and a small radial scrim, so it stays readable on light
 *                and dark stills (`bordo`/`vetro`/pill materials are ignored).
 *                A missing brand asset falls back to the neutral pill, never
 *                an error;
 * - `score`    → "Absolute Cinema" grid: a rounded rect filled with the vote
 *                bucket colour + the big score, NO provider logo. The vote
 *                source still selects which score feeds the bucket (default
 *                IMDb). Missing/zero vote = no badge at all (never a fake
 *                purple bucket). Text ink is white/black by luminance and the
 *                rect carries a dark shadow for light stills.
 * - `circle`   → same data/colour contract as `score` (bucket colour + big
 *                score, no provider logo, same bucket/ink and shadow), but the
 *                container is a ROUND circle instead of the rounded rect tile.
 *                Missing/zero vote = no badge at all, exactly like `score`
 *                (never a pill fallback).
 * These are the only values accepted by `?bstyle`; absent = `pill`. The legacy
 * `dot` id is accepted by `parseThumbnailBadgeStyle` and normalized to
 * `circle` (never a separate value, so there is only one cache identity).
 */
export { THUMBNAIL_BADGE_STYLES }
export type { ThumbnailBadgeStyle }
export const DEFAULT_THUMBNAIL_BADGE_STYLE: ThumbnailBadgeStyle = "pill"

/**
 * Corner anchor of the badge stack (the compositor's safe margins are applied
 * around it; see `THUMBNAIL_BADGE_SAFE_MARGIN_X/Y`).
 * Default `tr` = top-right, matching the TOP poster convention. `ox`/`oy`
 * are user offsets from that corner in canvas px; non-zero values are the
 * "custom" state after a manual slider/drag.
 */
export const THUMBNAIL_BADGE_ANCHORS = ["tl", "tr", "bl", "br"] as const
export type ThumbnailBadgeAnchor = (typeof THUMBNAIL_BADGE_ANCHORS)[number]
export const DEFAULT_THUMBNAIL_BADGE_ANCHOR: ThumbnailBadgeAnchor = "tr"
export const THUMBNAIL_BADGE_OFFSET_MIN = -2000
export const THUMBNAIL_BADGE_OFFSET_MAX = 2000

export function parseThumbnailBadgeAnchor(raw: string | null | undefined): ThumbnailBadgeAnchor | null {
  if (raw === null || raw === undefined) return DEFAULT_THUMBNAIL_BADGE_ANCHOR
  const value = raw.trim().toLowerCase()
  return (THUMBNAIL_BADGE_ANCHORS as readonly string[]).includes(value)
    ? (value as ThumbnailBadgeAnchor)
    : null
}

/** Integer px offset from the anchor; absent = 0, invalid/out-of-range = null. */
export function parseThumbnailBadgeOffset(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return 0
  if (!/^-?\d{1,5}$/.test(raw.trim())) return null
  const n = Number(raw.trim())
  if (!Number.isInteger(n) || n < THUMBNAIL_BADGE_OFFSET_MIN || n > THUMBNAIL_BADGE_OFFSET_MAX) return null
  return n
}

/**
 * Badge-stack scale (`bscale`), percent of the standard render.
 *
 * 100 is the historical fixed size and stays byte-identical: the scale is
 * applied to the composed pill bitmap only when it differs from 100. Bounds
 * mirror the poster badge contract (10..200); absent = 100, invalid or
 * out-of-range = `null` so the route can reject it with 400.
 */
export const THUMBNAIL_BADGE_SCALE_MIN = 10
export const THUMBNAIL_BADGE_SCALE_MAX = 200
export const DEFAULT_THUMBNAIL_BADGE_SCALE = 100

export function parseThumbnailBadgeScale(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return DEFAULT_THUMBNAIL_BADGE_SCALE
  const value = raw.trim()
  if (!/^\d{1,3}$/.test(value)) return null
  const n = Number(value)
  if (!Number.isInteger(n) || n < THUMBNAIL_BADGE_SCALE_MIN || n > THUMBNAIL_BADGE_SCALE_MAX) return null
  return n
}

/**
 * Source of the ★ episode vote.
 *
 * `imdb` (default) is the per-episode IMDb poll resolved by the route through
 * the episode-ratings provider (Trakt, then the IMDb dataset); `tmdb` is the episode `vote_average`. The value itself is always
 * resolved by the caller and passed as `voteAverage`: this renderer only knows
 * the provenance (it is part of the render/cache identity), never a second
 * upstream. The neutral ★ is used for both sources because it represents the
 * EPISODE vote; a branded IMDb pill is reserved for an explicitly
 * episode-scoped custom rating.
 *
 * `seriesgraph` is the Series Graph community rating: it always draws its own
 * attributed badge (`renderSeriesGraphVoteBadge`), whatever the badge style.
 */
export const THUMBNAIL_VOTE_SOURCES = ["tmdb", "imdb", "both", "seriesgraph"] as const
/** Requested source (`both` = IMDb + TMDB; honoured only by the brand-mark styles `rings`/`branded`, every other style draws the first available one). */
export type ThumbnailVoteSource = (typeof THUMBNAIL_VOTE_SOURCES)[number]
/** A concrete vote provider: what a drawn value actually comes from. */
export type ThumbnailVoteProvider = Exclude<ThumbnailVoteSource, "both">
export const DEFAULT_THUMBNAIL_VOTE_SOURCE: ThumbnailVoteProvider = "imdb"

/**
 * `?source` parser: `imdb`/`tmdb`/`both`/`seriesgraph` (case-insensitive). Absent means `imdb`
 * (IMDb is the default episode-vote source); `tmdb` explicitly forces the
 * TMDB episode vote. Any other value is invalid (`null`) so the route can
 * reject it with 400.
 */
export function parseThumbnailVoteSource(raw: string | null | undefined): ThumbnailVoteSource | null {
  if (raw === null || raw === undefined) return DEFAULT_THUMBNAIL_VOTE_SOURCE
  const value = raw.trim().toLowerCase()
  return (THUMBNAIL_VOTE_SOURCES as readonly string[]).includes(value)
    ? (value as ThumbnailVoteSource)
    : null
}

/**
 * WHERE the episode still base comes from.
 *
 * `tmdb` (default) is the historical behavior: the caller supplies a
 * sanitized single-segment TMDB image path. `tvdb` prefers the episode image
 * resolved from TheTVDB (artworks.thetvdb.com) and FAILS OPEN to the same
 * TMDB path when the TVDB leg misses or fails, so a thumbnail never regresses
 * to a 500 because of a third-party lookup. The choice is part of the render
 * identity (cache key/ETag) and is the only thing the URL carries: API keys
 * stay server-side.
 */
export const THUMBNAIL_STILL_SOURCES = ["tmdb", "tvdb"] as const
export type ThumbnailStillSource = (typeof THUMBNAIL_STILL_SOURCES)[number]
export const DEFAULT_THUMBNAIL_STILL_SOURCE: ThumbnailStillSource = "tmdb"

/** `?stills` parser: `tmdb`/`tvdb`, case-insensitive; absent = `tmdb`. */
export function parseThumbnailStillSource(raw: string | null | undefined): ThumbnailStillSource | null {
  if (raw === null || raw === undefined) return DEFAULT_THUMBNAIL_STILL_SOURCE
  const value = raw.trim().toLowerCase()
  return (THUMBNAIL_STILL_SOURCES as readonly string[]).includes(value)
    ? (value as ThumbnailStillSource)
    : null
}

/**
 * Gaussian blur sigma (sharp `.blur()`) applied to the still when spoiler
 * protection is requested (`?blur=1`). Scaled with the canvas width so the
 * effect is comparable at every allowlisted width: 160 → 8, 320 → 16,
 * 768 → 38, 1280 → 64. Only the still is blurred; the rating pills are composited
 * afterwards and therefore stay pixel-crisp.
 */
export const THUMBNAIL_BLUR_SIGMA_RATIO = 0.05

export function thumbnailBlurSigma(width: ThumbnailWidth): number {
  return Math.max(6, Math.round(width * THUMBNAIL_BLUR_SIGMA_RATIO))
}

/**
 * `?blur` parser: `0`/`false` = no blur, `1`/`true` = blur the still. Absent
 * means no blur (default `0`, byte-identical to the plain thumbnail); any
 * other value is invalid (`null`) so the route can reject it with 400.
 */
export function parseThumbnailBlur(raw: string | null | undefined): boolean | null {
  if (raw === null || raw === undefined) return false
  const value = raw.trim().toLowerCase()
  if (value === "1" || value === "true") return true
  if (value === "0" || value === "false") return false
  return null
}

/**
 * `?rotate` parser: daily still rotation.
 *
 * `1`/`true` enables it, `0`/`false` disables it; ABSENT means OFF, so the
 * historical fixed `?still` thumbnail stays byte-identical and the opt-in is
 * explicit (the space flag / `/meta` emits the param only when enabled). Any
 * other value is invalid (`null`) so the route can reject it with 400.
 */
export function parseThumbnailRotation(raw: string | null | undefined): boolean | null {
  if (raw === null || raw === undefined) return false
  const value = raw.trim().toLowerCase()
  if (value === "1" || value === "true") return true
  if (value === "0" || value === "false") return false
  return null
}

// ---------------------------------------------------------------------------
// Anime filler classification chip (`?fill=manga|anime|filler|mixed`).
//
// The `/meta` resolver classifies each episode against the bundled anime
// snapshot (`resolveFillerStatus`) and emits the language-NEUTRAL code; this
// compositor only draws it. The codes are the resolver's own vocabulary, never
// a display label: localized labels live in the i18n dictionaries and are
// passed in by the caller (`fillerLabel`), exactly like `ribbonLabel` on the
// poster path. There is no second renderer: the chip is a local top-left
// corner plate built with the shared SVG primitives below.
//
// Legacy compatibility: `canon` is accepted on input as an alias of `manga`
// (the historical v1 code). It normalizes before the cache key, so an old URL
// and a new one share the `manga` entry and render identical bytes.
// ---------------------------------------------------------------------------

/** Classification codes accepted by `?fill` (same vocabulary as the resolver). */
export const THUMBNAIL_FILLER_STATUSES = ["manga", "anime", "filler", "mixed", "recap", "lightnovel", "manhwa"] as const
export type ThumbnailFillerStatus = (typeof THUMBNAIL_FILLER_STATUSES)[number]

/**
 * Layout of the classification banner (`?fillStyle`). `corner` is the
 * historical compact chip (default, and the exact pre-style render when the
 * parameter is absent); `strip` is the full-width top banner; `notch` is the
 * shared notch pill hanging from the top edge, centred horizontally.
 */
export const THUMBNAIL_FILLER_STYLES = ["corner", "strip", "notch"] as const
export type ThumbnailFillerStyle = (typeof THUMBNAIL_FILLER_STYLES)[number]
export const DEFAULT_THUMBNAIL_FILLER_STYLE: ThumbnailFillerStyle = "corner"

/**
 * `?fillStyle` parser. Absent/blank (or unusable) = null; the route treats a
 * blank value like an absent one and rejects an explicitly invalid value, the
 * same contract as every other enum parameter.
 */
export function parseThumbnailFillerStyle(raw: string | null | undefined): ThumbnailFillerStyle | null {
  const value = (raw ?? "").trim().toLowerCase()
  if (!value) return null
  return (THUMBNAIL_FILLER_STYLES as readonly string[]).includes(value)
    ? (value as ThumbnailFillerStyle)
    : null
}

/**
 * `?fill` parser.
 *
 * Returns the canonical code for `manga`/`anime`/`filler`/`mixed`
 * (case-insensitive) and `null` for an ABSENT or unusable value. The legacy
 * `canon` code is accepted as an alias of `manga` (same green bytes, same
 * `:flmanga` cache entry). Absent and invalid are the same render (no banner);
 * the route distinguishes them from the raw parameter presence and rejects an
 * explicit invalid value with 400, mirroring `?still`. A blank value counts as
 * absent (no banner), like a blank still does.
 */
export function parseThumbnailFillerStatus(raw: string | null | undefined): ThumbnailFillerStatus | null {
  const value = (raw ?? "").trim().toLowerCase()
  if (!value) return null
  if (value === "canon") return "manga"
  return (THUMBNAIL_FILLER_STATUSES as readonly string[]).includes(value)
    ? (value as ThumbnailFillerStatus)
    : null
}

/**
 * Corner chip height as a fraction of the canvas width: 24px on the 320px
 * reference (the width `/meta` emits), scaled with the canvas like every other
 * local badge dimension. The chip is a top-left corner plate, NOT a full-width
 * strip, so only its height uses this ratio.
 */
export const THUMBNAIL_FILLER_BANNER_RATIO = 0.075

/** Corner chip height for a canvas width (px). */
export function thumbnailFillerBannerHeight(width: number): number {
  return Math.max(1, Math.round(width * THUMBNAIL_FILLER_BANNER_RATIO))
}

/**
 * Status accent of the corner chip. Pictorium design choices (never a claim of
 * official colours): green = manga canon (same hex as the historical canon),
 * violet = anime canon, amber = filler, sky = mixed, slate = recap,
 * pink = light novel canon, red = manhwa canon. The flat plate carries the
 * status colour and the label is drawn in dark ink on top of it.
 */
const FILLER_BANNER_ACCENTS: Record<ThumbnailFillerStatus, string> = {
  manga: "#22C55E",
  anime: "#A78BFA",
  filler: "#F59E0B",
  mixed: "#38BDF8",
  recap: "#94A3B8",
  lightnovel: "#F472B6",
  manhwa: "#EF4444",
}

/** Dark ink used on the flat accent plate (same ink as the `rs=corner` chip). */
const FILLER_BANNER_INK = "rgba(0,0,0,0.88)"

/**
 * English labels used only when the caller supplies no localized label (direct
 * renderer callers/tests). The route always passes the dictionary string, so a
 * rendered chip never falls back to a raw key and never has empty text.
 */
const FILLER_BANNER_FALLBACK_LABELS: Record<ThumbnailFillerStatus, string> = {
  manga: "Manga Canon",
  anime: "Anime Canon",
  filler: "Filler",
  mixed: "Mixed",
  recap: "Recap",
  lightnovel: "Light Novel",
  manhwa: "Manhwa",
}

/** Letter-spacing of the chip label, as a fraction of the font size. */
const FILLER_BANNER_LABEL_TRACKING = 0.08
/** Inset of the chip from the top-left canvas edge (px). */
const FILLER_CHIP_MARGIN = 10
/** Transparent margin around the plate that keeps the drop shadow visible. */
const FILLER_BANNER_SHADOW_PAD = 10
const FILLER_BANNER_MIN_FONT = 8
/** Horizontal padding of the chip, as a fraction of the chip height. */
const FILLER_CHIP_PAD_X_FACTOR = 0.55
/** Corner radius of the chip, as a fraction of the chip height (~10px @320). */
const FILLER_CHIP_RADIUS_FACTOR = 0.45
/** Cap the chip width so a long localized label never turns it into a strip. */
const FILLER_CHIP_MAX_WIDTH_FACTOR = 0.6

/**
 * Top-left corner chip for the filler classification.
 *
 * One local plate on the shared primitives: a flat status accent rectangle
 * (`FILLER_BANNER_ACCENTS`) with the shared 3D shadow (`TOP_SHADOW_FILTER`) and
 * the caller's localized label in dark uppercase ink, mirroring the `rs=corner`
 * ranking chip family. Text metrics use `estimateTextWidth`/`fontFamilyFor`
 * (Rubik for Hebrew/Arabic) and `textLength` + `lengthAdjust` stabilization, so
 * Win/Linux rasterizers agree.
 *
 * The returned bitmap is inset by `FILLER_CHIP_MARGIN` (the chip sits 10px from
 * the top-left edge when composited at 0,0) and includes a transparent shadow
 * pad; `w`/`h` are the VISIBLE plate dimensions, used for the collision check
 * against a top-right stack.
 */
async function renderFillerBanner(
  status: ThumbnailFillerStatus,
  width: ThumbnailWidth,
  label?: string | null,
): Promise<ThumbnailBadge> {
  const chipH = thumbnailFillerBannerHeight(width)
  const text = ((label ?? "").trim() || FILLER_BANNER_FALLBACK_LABELS[status]).toUpperCase()
  const padX = Math.max(6, Math.round(chipH * FILLER_CHIP_PAD_X_FACTOR))
  const maxChipW = Math.max(padX * 2 + 1, Math.round(width * FILLER_CHIP_MAX_WIDTH_FACTOR))
  const maxTextW = Math.max(1, maxChipW - padX * 2)
  let fs = Math.max(FILLER_BANNER_MIN_FONT, Math.round(chipH * 0.52))
  const glyphs = [...text].length
  const measure = (candidateFs: number): number => {
    const tracking = candidateFs * FILLER_BANNER_LABEL_TRACKING
    return Math.max(
      1,
      Math.round(estimateTextWidth(text, candidateFs, "inter") + tracking * Math.max(0, glyphs - 1)),
    )
  }
  let textW = measure(fs)
  // Long localized labels shrink the FONT instead of widening the chip past its
  // cap (same intent as the shared badge fit loops); a short label keeps base.
  for (let i = 0; i < 3 && textW > maxTextW && fs > FILLER_BANNER_MIN_FONT; i++) {
    fs = Math.max(FILLER_BANNER_MIN_FONT, Math.floor((fs * maxTextW) / textW))
    textW = measure(fs)
  }
  textW = Math.min(textW, maxTextW)
  const boxW = padX * 2 + textW
  const tracking = fs * FILLER_BANNER_LABEL_TRACKING
  const rx = Math.round(chipH * FILLER_CHIP_RADIUS_FACTOR)
  const bitmapW = FILLER_CHIP_MARGIN + boxW + FILLER_BANNER_SHADOW_PAD
  const bitmapH = FILLER_CHIP_MARGIN + chipH + FILLER_BANNER_SHADOW_PAD
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${bitmapW}" height="${bitmapH}">` +
    `<defs>${TOP_SHADOW_FILTER}</defs>` +
    // Flat accent plate with the shared 3D shadow: the chip separates from a
    // bright or a dark still without a second material.
    `<g filter="url(#tds)">` +
    `<rect x="${FILLER_CHIP_MARGIN}" y="${FILLER_CHIP_MARGIN}" width="${boxW}" height="${chipH}" rx="${rx}" fill="${FILLER_BANNER_ACCENTS[status]}"/>` +
    `</g>` +
    `<text x="${FILLER_CHIP_MARGIN + boxW / 2}" y="${FILLER_CHIP_MARGIN + chipH / 2}" text-anchor="middle" dominant-baseline="central" ` +
    `font-family="${fontFamilyFor(text, "inter")}" font-weight="700" font-size="${fs}" fill="${FILLER_BANNER_INK}" ` +
    `letter-spacing="${tracking.toFixed(1)}" textLength="${textW}" lengthAdjust="spacingAndGlyphs">${escSvg(text)}</text>` +
    `</svg>`
  const png = await renderSVG(svg, bitmapW)
  return { png, w: boxW, h: chipH }
}

/**
 * Full-width top strip for the filler classification (`?fillStyle=strip`).
 *
 * Same material/label rules as the corner chip (status accent, dark ink,
 * `estimateTextWidth`/`fontFamilyFor`, `textLength` stabilization), but the
 * plate spans the whole canvas top edge and the label is centred. A one-pixel
 * darker bottom rule separates the strip from the still without a second
 * material or a shadow that the canvas edge would clip.
 *
 * The returned width is the full canvas width, so a top-anchored badge stack
 * can move below the real plate.
 */
async function renderFillerStrip(
  status: ThumbnailFillerStatus,
  width: ThumbnailWidth,
  label?: string | null,
): Promise<ThumbnailBadge> {
  const stripH = thumbnailFillerBannerHeight(width)
  const text = ((label ?? "").trim() || FILLER_BANNER_FALLBACK_LABELS[status]).toUpperCase()
  const padX = Math.max(6, Math.round(stripH * FILLER_CHIP_PAD_X_FACTOR))
  const maxTextW = Math.max(1, width - padX * 2)
  let fs = Math.max(FILLER_BANNER_MIN_FONT, Math.round(stripH * 0.52))
  const glyphs = [...text].length
  const measure = (candidateFs: number): number => {
    const tracking = candidateFs * FILLER_BANNER_LABEL_TRACKING
    return Math.max(
      1,
      Math.round(estimateTextWidth(text, candidateFs, "inter") + tracking * Math.max(0, glyphs - 1)),
    )
  }
  let textW = measure(fs)
  for (let i = 0; i < 3 && textW > maxTextW && fs > FILLER_BANNER_MIN_FONT; i++) {
    fs = Math.max(FILLER_BANNER_MIN_FONT, Math.floor((fs * maxTextW) / textW))
    textW = measure(fs)
  }
  textW = Math.min(textW, maxTextW)
  const tracking = fs * FILLER_BANNER_LABEL_TRACKING
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${stripH}">` +
    `<rect x="0" y="0" width="${width}" height="${stripH}" fill="${FILLER_BANNER_ACCENTS[status]}"/>` +
    `<rect x="0" y="${Math.max(0, stripH - 1)}" width="${width}" height="1" fill="rgba(0,0,0,0.22)"/>` +
    `<text x="${width / 2}" y="${stripH / 2}" text-anchor="middle" dominant-baseline="central" ` +
    `font-family="${fontFamilyFor(text, "inter")}" font-weight="700" font-size="${fs}" fill="${FILLER_BANNER_INK}" ` +
    `letter-spacing="${tracking.toFixed(1)}" textLength="${textW}" lengthAdjust="spacingAndGlyphs">${escSvg(text)}</text>` +
    `</svg>`
  const png = await renderSVG(svg, width)
  return { png, w: width, h: stripH }
}

/**
 * Notch filler (`?fillStyle=notch`): the corner chip's label rules, fit loop,
 * ink, tracking and accent, drawn as the shared notch pill hanging from the top
 * edge (`notchPathD`, edge "top") and centred horizontally. `w`/`h` are the
 * VISIBLE body (fillets included) and `left` its canvas x, so a top-anchored
 * stack can move below it when their spans meet. The bitmap carries
 * TOP_SHADOW_PAD on the sides and bottom (the flush edge is at y=0).
 */
async function renderFillerNotch(
  status: ThumbnailFillerStatus,
  width: ThumbnailWidth,
  label?: string | null,
): Promise<ThumbnailBadge & { readonly left: number }> {
  const boxH = thumbnailFillerBannerHeight(width)
  const text = ((label ?? "").trim() || FILLER_BANNER_FALLBACK_LABELS[status]).toUpperCase()
  const R = boxH / 2
  const fr = Math.round(boxH * 0.8)
  const padX = Math.max(6, Math.round(boxH * FILLER_CHIP_PAD_X_FACTOR), Math.round(R * 0.9))
  const maxChipW = Math.max(padX * 2 + 1, Math.round(width * FILLER_CHIP_MAX_WIDTH_FACTOR))
  const maxTextW = Math.max(1, maxChipW - padX * 2)
  let fs = Math.max(FILLER_BANNER_MIN_FONT, Math.round(boxH * 0.52))
  const glyphs = [...text].length
  const measure = (candidateFs: number): number => {
    const tracking = candidateFs * FILLER_BANNER_LABEL_TRACKING
    return Math.max(
      1,
      Math.round(estimateTextWidth(text, candidateFs, "inter") + tracking * Math.max(0, glyphs - 1)),
    )
  }
  let textW = measure(fs)
  for (let i = 0; i < 3 && textW > maxTextW && fs > FILLER_BANNER_MIN_FONT; i++) {
    fs = Math.max(FILLER_BANNER_MIN_FONT, Math.floor((fs * maxTextW) / textW))
    textW = measure(fs)
  }
  textW = Math.min(textW, maxTextW)
  const boxW = padX * 2 + textW
  const tracking = fs * FILLER_BANNER_LABEL_TRACKING
  const P = TOP_SHADOW_PAD
  const renderW = boxW + fr * 2 + P * 2
  const renderH = boxH + P
  const x = P + fr
  const visibleLeft = Math.round((width - (boxW + fr * 2)) / 2)
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${renderW}" height="${renderH}" viewBox="0 0 ${renderW} ${renderH}">` +
    `<defs>${TOP_SHADOW_FILTER}</defs>` +
    `<path d="${notchPathD({ x, boxW, boxH, fr, renderH, edge: "top" })}" fill="${FILLER_BANNER_ACCENTS[status]}" filter="url(#tds)"/>` +
    `<text x="${x + boxW / 2}" y="${boxH / 2}" text-anchor="middle" dominant-baseline="central" ` +
    `font-family="${fontFamilyFor(text, "inter")}" font-weight="700" font-size="${fs}" fill="${FILLER_BANNER_INK}" ` +
    `letter-spacing="${tracking.toFixed(1)}" textLength="${textW}" lengthAdjust="spacingAndGlyphs">${escSvg(text)}</text>` +
    `</svg>`
  const png = await renderSVG(svg, renderW)
  return { png, w: boxW + fr * 2, h: boxH, left: visibleLeft }
}

/**
 * TMDB still paths are a single raster file name under the image CDN. The
 * leading slash is required, the extension is limited to the raster formats
 * TMDB actually serves for stills, and traversal / empty segments are
 * rejected so a caller can never steer the fetch outside the allowlisted
 * TMDB image sizes.
 */
const STILL_PATH_RE = /^\/[A-Za-z0-9_./-]+\.(?:jpg|jpeg|png)$/
const MAX_STILL_PATH_LENGTH = 512
const TMDB_STILL_BASE_W780 = "https://image.tmdb.org/t/p/w780"
/** Real high-res source for the 1280 tier: never a w780 upscale. */
const TMDB_STILL_BASE_W1280 = "https://image.tmdb.org/t/p/w1280"
/**
 * TVDB episode stills are absolute URLs on the exact artworks host (the same
 * origin already allowlisted in `resolve-image.ts`). They are nested raster
 * paths (`/banners/v4/episode/<id>/screencap/<file>.jpg`), so unlike TMDB the
 * path is not single-segment — but it is still pinned to this exact host and
 * to a raster extension, with no credentials, port, query or traversal.
 */
const TVDB_STILL_HOST = "artworks.thetvdb.com"
const TVDB_STILL_PATH_RE = /^\/[A-Za-z0-9_./-]+\.(?:jpg|jpeg|png|webp)$/
const MAX_TVDB_STILL_URL_LENGTH = 1024
const MAX_STILL_BYTES = 10 * 1024 * 1024
/**
 * A complete TMDB image URL is accepted as an ALTERNATIVE spelling of the
 * still path (AIO's Episode Thumbnail URL Pattern passes the episode
 * thumbnail, e.g. `https://image.tmdb.org/t/p/w500/<file>.jpg`, in the
 * `{thumbnail}` placeholder). Only the file name is used: the fetch URL is
 * rebuilt with the existing size policy, so an URL and its path form are the
 * SAME cache entry and the SAME bytes.
 */
const MAX_STILL_URL_LENGTH = 1024
/**
 * Safe margins of the badge stack from the thumbnail edges, in px on the
 * 320px reference canvas (the width `/meta` always emits).
 *
 * The asset stays 16:9 (the Stremio SDK asks for "the video's aspect ratio",
 * and episode stills are 16:9). Clients do NOT paint it in a 16:9 box:
 *
 * - Stremio Web (`src/components/Video/styles.less`) paints the episode
 *   thumbnail at `8rem x 5rem` (aspect 1.6) with `object-fit: cover`, which
 *   crops ~16 source px per side of a 320x180 render;
 * - Nuvio horizontal episode cards (Compose `ContentScale.Crop`, clipped) use
 *   1.52..1.64 aspect boxes (Nuvio TV 280x179..400x263, Nuvio Mobile
 *   296x184..420x256), which crop ~12..23.1 source px per side;
 * - Continue Watching cards are 1.77 (16:9) and crop nothing.
 *
 * So the horizontal margin must clear the widest measured crop (Nuvio TV
 * 400x263 -> 23.12px); 26px leaves ~2.9px of raster/rounding headroom and
 * keeps the visible body inside at every anchor/style/scale. Vertical crop
 * does not happen on those cards (the image height always fits), so 4px only
 * keeps the body off the very edge (the 26px horizontal margin already clears the rounded corners; Nuvio radius presets are
 * 0..16dp).
 *
 * Margins scale with the canvas width so the same fraction survives at every
 * allowlisted width (320 is the reference and the `/meta` size). They change
 * bytes, so they are part of the cache identity (`:mx26:my12` in
 * `thumbnailCacheKey`).
 */
export const THUMBNAIL_BADGE_SAFE_MARGIN_X = 26
export const THUMBNAIL_BADGE_SAFE_MARGIN_Y = 12
const THUMBNAIL_BADGE_MARGIN_REFERENCE_WIDTH = 320

/** Horizontal safe margin for a canvas width (proportional to the reference). */
export function thumbnailBadgeSafeMarginX(width: number): number {
  return Math.max(1, Math.round((THUMBNAIL_BADGE_SAFE_MARGIN_X * width) / THUMBNAIL_BADGE_MARGIN_REFERENCE_WIDTH))
}

/** Vertical safe margin for a canvas width (proportional to the reference). */
export function thumbnailBadgeSafeMarginY(width: number): number {
  return Math.max(1, Math.round((THUMBNAIL_BADGE_SAFE_MARGIN_Y * width) / THUMBNAIL_BADGE_MARGIN_REFERENCE_WIDTH))
}

const THUMBNAIL_BADGE_GAP = 6
/** Upscale caps for frames (the frame is a box the user draws; content is never stretched past these). */
const STACK_FRAME_MAX_UPSCALE = 2
const FILLER_FRAME_MAX_UPSCALE = 1.5

/**
 * Frame box (canvas px) clamped to the given margins (callers pass 0: an explicit
 * frame may use the whole still). A frame entirely outside falls back to that area.
 */
function clampThumbnailFrameBox(
  box: { left: number; top: number; w: number; h: number },
  width: number,
  height: number,
  marginX: number,
  marginY: number,
): { left: number; top: number; w: number; h: number } {
  const left = Math.max(marginX, box.left)
  const top = Math.max(marginY, box.top)
  const right = Math.min(width - marginX, box.left + box.w)
  const bottom = Math.min(height - marginY, box.top + box.h)
  if (right - left < 1 || bottom - top < 1) {
    return { left: marginX, top: marginY, w: Math.max(1, width - marginX * 2), h: Math.max(1, height - marginY * 2) }
  }
  return { left, top, w: right - left, h: bottom - top }
}

/**
 * Source size of the still fetch for an allowlisted canvas width.
 *
 * Every existing tier keeps `w780` (byte-identical behavior); only 1280 pulls
 * a genuine higher-res still. The path stays a single TMDB image size, so the
 * `isTmdbImageCdnUrl` gate remains the defense-in-depth check.
 */
function stillSourceBase(width: ThumbnailWidth): string {
  return width >= 1280 ? TMDB_STILL_BASE_W1280 : TMDB_STILL_BASE_W780
}

/** Sanitized still path (never a full URL) or null when not acceptable. */
export function sanitizeStillPath(raw: string | null | undefined): string | null {
  if (!raw) return null
  const value = raw.trim()
  if (!value || value.length > MAX_STILL_PATH_LENGTH) return null
  if (!STILL_PATH_RE.test(value)) return null
  if (value.includes("..") || value.includes("//") || value.includes("\\")) return null
  // TMDB stills are a single file segment (`/abc123.jpg`). Nested paths are
  // not part of the contract and are rejected fail-closed.
  if (value.slice(1).split("/").length !== 1) return null
  return value
}

/**
 * Sanitized TMDB image URL, or null when not acceptable.
 *
 * Same trust bar as the TVDB still URL (`sanitizeTvdbStillUrl`): https only,
 * exact `image.tmdb.org` host (no subdomains/lookalikes), no userinfo, port,
 * query or hash, and the documented `/t/p/<size>/<raster-file>` shape with a
 * single file segment. `isTmdbImageCdnUrl` is the shared gate; the extra
 * segment check keeps the extraction of the file name unambiguous.
 */
export function sanitizeStillUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const value = raw.trim()
  if (!value || value.length > MAX_STILL_URL_LENGTH) return null
  // Reject traversal/backslash BEFORE URL normalization: `new URL` collapses
  // `..` segments, so a raw check keeps the contract explicit and testable.
  if (value.includes("..") || value.includes("\\")) return null
  let u: URL
  try {
    u = new URL(value)
  } catch {
    return null
  }
  if (u.protocol !== "https:") return null
  if (u.username || u.password) return null
  if (u.port) return null
  if (u.search || u.hash) return null
  // Exact host + `/t/p/<documented-size>/<raster-file>` (shared allowlist).
  if (!isTmdbImageCdnUrl(value)) return null
  // `["", "t", "p", <size>, <file>]`: nested paths never pass.
  if (u.pathname.split("/").length !== 5) return null
  // The shared gate above is raster-wide (webp/gif/avif included); the still
  // contract is jpg/jpeg/png only, so the extracted file is re-validated with
  // the SAME path sanitizer used by the historical form.
  if (!sanitizeStillPath(`/${u.pathname.split("/")[4]}`)) return null
  return u.toString()
}

/**
 * Still input for the episode thumbnail route.
 *
 * Three accepted spellings, in this order:
 * 1. the historical single-segment TMDB path (byte-identical behavior,
 *    including the cache key);
 * 2. a complete TMDB image URL, reduced to its file name so the existing size
 *    policy (`w780`/`w1280`) and every downstream contract stay unchanged;
 * 3. a complete TVDB still URL (`https://artworks.thetvdb.com/...`), returned
 *    CANONICALIZED as the absolute URL: it is a directly fetchable, public
 *    artwork file, so no TVDB API lookup (and no TVDB key) is involved. The
 *    raw URL is what enters the cache key, so TVDB-based renders can never
 *    collide with a TMDB path entry.
 *
 * Anything else (other hosts, non-raster paths, credentials, query/fragment,
 * traversal) is rejected (`null`) before any fetch.
 */
export function resolveThumbnailStill(raw: string | null | undefined): string | null {
  const path = sanitizeStillPath(raw)
  if (path) return path
  const url = sanitizeStillUrl(raw)
  if (url) return sanitizeStillPath(`/${new URL(url).pathname.split("/")[4]}`)
  return sanitizeTvdbStillUrl(raw)
}

/**
 * Sanitized absolute TVDB episode-still URL, or null when not acceptable.
 *
 * Same bar as the shared image gate (`resolve-image.ts` allowlists the exact
 * `artworks.thetvdb.com` host): https only, exact hostname, no userinfo/port/
 * query/hash, raster-only nested path with no traversal. The renderer never
 * builds a TVDB URL from untrusted input beyond this validated absolute form.
 */
export function sanitizeTvdbStillUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const value = raw.trim()
  if (!value || value.length > MAX_TVDB_STILL_URL_LENGTH) return null
  // Reject traversal/backslash BEFORE URL normalization: `new URL` collapses
  // `..` segments, so a raw check keeps the contract explicit and testable.
  if (value.includes("..") || value.includes("\\")) return null
  let u: URL
  try {
    u = new URL(value)
  } catch {
    return null
  }
  if (u.protocol !== "https:") return null
  if (u.username || u.password) return null
  if (u.port) return null
  if (u.hostname.toLowerCase() !== TVDB_STILL_HOST) return null
  if (u.search || u.hash) return null
  if (!TVDB_STILL_PATH_RE.test(u.pathname)) return null
  if (u.pathname.includes("..") || u.pathname.includes("//") || u.pathname.includes("\\")) return null
  return u.toString()
}

export function parseThumbnailWidth(raw: string | null | undefined): ThumbnailWidth | null {
  if (raw === null || raw === undefined) return DEFAULT_THUMBNAIL_WIDTH
  const n = Number(raw)
  return (THUMBNAIL_WIDTHS as readonly number[]).includes(n) ? (n as ThumbnailWidth) : null
}

export function parseThumbnailBadgeMode(raw: string | null | undefined): ThumbnailBadgeMode | null {
  if (raw === null || raw === undefined) return DEFAULT_THUMBNAIL_BADGE_MODE
  return (THUMBNAIL_BADGE_MODES as readonly string[]).includes(raw) ? (raw as ThumbnailBadgeMode) : null
}

export function parseThumbnailBadgeStyle(raw: string | null | undefined): ThumbnailBadgeStyle | null {
  if (raw === null || raw === undefined) return DEFAULT_THUMBNAIL_BADGE_STYLE
  const value = raw.trim().toLowerCase()
  // Backward-compatible alias: the former `dot` id (round score badge) is
  // normalized to the canonical `circle`, so stored defaults/config tokens and
  // old `?bstyle=dot` URLs keep rendering the same badge without a second
  // style value or cache identity. Invalid values still fail closed to `null`.
  const canonical = value === "dot" ? "circle" : value
  return (THUMBNAIL_BADGE_STYLES as readonly string[]).includes(canonical)
    ? (canonical as ThumbnailBadgeStyle)
    : null
}

/** 16:9 output height for an allowlisted width (all values are exact integers). */
export function thumbnailHeight(width: ThumbnailWidth): number {
  return Math.round((width * 9) / 16)
}

export function stillPathHash(still: string): string {
  return createHash("sha256").update(still).digest("hex").slice(0, 16)
}

// ---------------------------------------------------------------------------
// Daily still rotation (episode thumbnail).
//
// The day bucket is the SAME used by the dynamic poster rotation: whole days
// from the most recent 02:00 UTC cut (`DYNAMIC_ROTATION_CUT_HOUR_UTC`). This is
// deliberate and not a second time policy: a title's poster and its episode
// thumbnails move to the next candidate at the same instant, on every instance,
// without any store/write. Rotation is OPT-IN at the caller (`?rotate=1`
// emitted by `/meta` when the space enables Miniature rotation): absent = the
// fixed `?still` path, byte-identical to the historical thumbnail.
//
// The renderer still receives a single still. The CALLER resolves the episode
// still list (TMDB `/images`, already cached by its own route) and passes it
// here; the helpers below are pure and fail open to the fixed still, so a
// provider miss/outage can never turn a thumbnail into a 500.
// ---------------------------------------------------------------------------

/** Daily cut of the thumbnail rotation: the poster rotation cut (02:00 UTC). */
export const THUMBNAIL_ROTATION_CUT_HOUR_UTC = DYNAMIC_ROTATION_CUT_HOUR_UTC

/**
 * Day bucket for thumbnail rotation, aligned with the dynamic poster rotation:
 * two timestamps inside the same 02:00→02:00 UTC window share a bucket, and
 * the bucket advances by one at the cut.
 */
export function thumbnailRotationBucket(nowMs: number = Date.now()): number {
  return dynamicRotationBucket(nowMs)
}

/**
 * Sanitized, de-duplicated candidate stills (fail-closed per entry).
 *
 * Only paths the compositor can actually fetch survive: malformed values,
 * traversal attempts and TVDB-style absolute URLs are dropped, and repeated
 * paths keep their first position so the bucket→index mapping is stable.
 */
function rotationCandidates(candidates: readonly (string | null | undefined)[] | null | undefined): string[] {
  const valid: string[] = []
  const seen = new Set<string>()
  for (const raw of Array.isArray(candidates) ? candidates : []) {
    const still = sanitizeStillPath(typeof raw === "string" ? raw : null)
    if (!still || seen.has(still)) continue
    seen.add(still)
    valid.push(still)
  }
  return valid
}

/** Coerce a possibly non-finite bucket to a stable integer (never NaN). */
function safeRotationBucket(bucket: number): number {
  return Number.isFinite(bucket) ? Math.trunc(bucket) : 0
}

/**
 * Deterministic still for a day bucket: `bucket % validCandidates.length`,
 * advancing by one position every day and wrapping at the end. `fallback`
 * (the fixed `?still`) is returned when the list has no usable candidate, so
 * a miss is the historical thumbnail, never an empty/500.
 */
export function selectRotatedThumbnailStill(
  candidates: readonly (string | null | undefined)[] | null | undefined,
  fallback: string,
  bucket: number,
): string {
  const valid = rotationCandidates(candidates)
  if (valid.length === 0) return fallback
  return valid[rotationIndexFor(safeRotationBucket(bucket), valid.length)]!
}

export interface RotatedThumbnailStillResult {
  /** The still to compose. */
  readonly still: string
  /**
   * Day bucket to include in the cache key when rotation is actually applied;
   * `null` = fixed still (no valid list, or the loader failed), so the
   * historical key/entries stay reusable and failures do not fragment cache.
   */
  readonly rotationBucket: number | null
}

/**
 * Resolve the day's still from an async candidate loader (the caller wraps its
 * cached TMDB `/images` fetch here).
 *
 * Fail-open by contract: a rejected loader, a malformed payload or an empty
 * usable list returns the fixed `fallback` with `rotationBucket: null`. This
 * function NEVER rejects, so rotation can never be the cause of a 500.
 */
export async function resolveRotatedThumbnailStill(input: {
  readonly fallback: string
  readonly bucket: number
  readonly loadCandidates: () => Promise<readonly (string | null | undefined)[] | null | undefined>
}): Promise<RotatedThumbnailStillResult> {
  try {
    const valid = rotationCandidates(await input.loadCandidates())
    if (valid.length === 0) return { still: input.fallback, rotationBucket: null }
    const bucket = safeRotationBucket(input.bucket)
    return {
      still: valid[rotationIndexFor(bucket, valid.length)]!,
      rotationBucket: bucket,
    }
  } catch {
    return { still: input.fallback, rotationBucket: null }
  }
}

export interface ThumbnailCacheKeyInput {
  readonly seriesId: number
  readonly seasonNumber: number
  readonly episodeNumber: number
  readonly still: string
  readonly width: ThumbnailWidth
  readonly badges: ThumbnailBadgeMode
  /** Vote pill style; absent = `pill` (legacy key). */
  readonly badgeStyle?: ThumbnailBadgeStyle
  /** Corner anchor; absent = `tr`. */
  readonly anchor?: ThumbnailBadgeAnchor
  /** Offset from the anchor; absent = 0. */
  readonly offsetX?: number
  readonly offsetY?: number
  /** Badge-stack scale percent (10..200); absent = 100 (historical bytes). */
  readonly badgeScale?: number
  readonly languages: string
  readonly blur: boolean
  /** ★ vote provenance; absent = `imdb` (default episode-vote source). */
  readonly voteSource?: ThumbnailVoteSource
  /**
   * Effective episode-ratings provider id; absent = the default. The
   * same still can be served from different providers (different bytes/ETags),
   * and one provider must never reuse another provider's entry.
   */
  readonly provider?: EpisodeRatingsProviderId
  /**
   * Stills provider for the base image; absent = `tmdb` (legacy). A TVDB-based
   * thumbnail is a different representation of the same episode and must
   * never share an entry with the TMDB path. Only the enum travels here — no
   * TVDB URL and no API key ever enter the key.
   */
  readonly stills?: ThumbnailStillSource
  /**
   * Active day bucket when daily still rotation applies (aligned to the
   * `02:00` UTC poster cut). Absent = fixed still / rotation off: the key is
   * byte-identical to the historical one. Present = a day-specific
   * representation whose key must never be reused across buckets, even in the
   * unlikely case two buckets resolve to the same still list index.
   */
  readonly rotationBucket?: number
  /**
   * Catalog epoch of the namespace (bumped on every defaults/mapping save).
   * Absent = legacy key (byte-identical). Present = any save invalidates the
   * cached thumbnail even when the resolved Miniature settings happen to be
   * unchanged, so a style/source/corner change can never be served stale.
   */
  readonly epoch?: string
  /**
   * Anime filler classification drawn as a top-left corner chip; absent = no
   * banner (byte-identical historical thumbnail). Present = a different image,
   * so the entry can never be reused across statuses.
   */
  readonly filler?: ThumbnailFillerStatus
  /**
   * Banner layout (`?fillStyle`). Only meaningful with `filler`; absent or
   * `corner` keeps the historical key (the chip is the pre-style render), while
   * `strip` is a different image (full-width top plate) with its own entry.
   */
  readonly fillerStyle?: ThumbnailFillerStyle
  /**
   * Locale of the chip label (only meaningful with `filler`). The chip TEXT
   * is localized, so two locales are different images and must never share an
   * entry; absent = `en`. Canonicalized to a short language tag before hashing
   * so a garbage value can never fragment the cache.
   */
  readonly fillerLang?: string
  /** Stack frame (`vfr`); absent = historical placement and key. */
  readonly stackFrame?: BadgeFrame | null
  /** Filler chip frame (`ffr`); only part of the key when a `corner` chip is drawn. */
  readonly fillerFrame?: BadgeFrame | null
  /** Whole-thumbnail layout; absent or `standard` = historical key. */
  readonly layout?: ThumbnailLayout
}

/**
 * Canonical short language tag for the banner label (`it`, `pt-br`, `es-419`).
 * Anything else collapses to `en`: the cache identity only has to distinguish
 * the shipped dictionaries, never arbitrary client strings.
 */
function fillerLanguageTag(raw: string | null | undefined): string {
  const value = (raw ?? "").trim().toLowerCase()
  return /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/.test(value) ? value : "en"
}

/**
 * Single cache-key shape shared by the route and its tests.
 *
 * The episode rating is deliberately NOT part of the key: TMDB episode votes
 * change rarely, and the key already pins the full identity (series/season/
 * episode) plus the exact still, width, badge mode and language set. A changed
 * rating is picked up at the next 12-hour thumbnail TTL (TMDB upstream cache
 * is 5 minutes), so no separate invalidation marker is needed.
 */
export function thumbnailCacheKey(input: ThumbnailCacheKeyInput): string {
  // The blur flag is part of the identity: a spoiler-protected still and the
  // plain still are different representations of the same episode and must
  // never share an entry. `b0`/`b1` keeps the segment unambiguous.
  //
  // The ★ source is part of the identity too: the same episode still may be
  // requested with the TMDB vote or the IMDb per-episode poll, and those are
  // different images (and ETags). `src<tmdb|imdb>` never carries an id or a
  // secret.
  const voteSource = input.voteSource ?? DEFAULT_THUMBNAIL_VOTE_SOURCE
  // The provider is part of the identity: a value pinned from one provider must
  // never satisfy a request configured for another provider (and vice versa).
  const provider = input.provider ?? "default"
  // The vote-pill style is part of the identity: pill/bordo/vetro/branded/
  // naked/score/circle are different images (and ETags) of the same still.
  // Absent = pill. `score` therefore produces `:bsscore:` and `circle` (the
  // round variant of score) its own `:bscircle:` identity (legacy `dot`
  // normalizes to the same key).
  const badgeStyle = input.badgeStyle ?? DEFAULT_THUMBNAIL_BADGE_STYLE
  const anchor = input.anchor ?? DEFAULT_THUMBNAIL_BADGE_ANCHOR
  const ox = input.offsetX ?? 0
  const oy = input.offsetY ?? 0
  // The badge-stack scale is part of the identity: the same still rendered at
  // 100 and at 150 is a different image (and ETag). Absent = 100 (legacy size).
  const scale = input.badgeScale ?? DEFAULT_THUMBNAIL_BADGE_SCALE
  // The stills provider is part of the identity (`si`): a TVDB-based render
  // never satisfies a TMDB request (or vice versa). Only the enum is used; the
  // resolved TVDB URL and the API key never enter the key.
  const stills = input.stills ?? DEFAULT_THUMBNAIL_STILL_SOURCE
  // The safe margins are part of the identity: a stack drawn 26px/12px from
  // the edges is a different image than the historical 8px one, so a margin
  // change must never be served from a pre-change entry. The fragments are
  // derived from the constants (no hand-maintained literal); the per-width
  // scaling is deterministic from `width`, which is already in the key.
  //
  // Daily rotation adds the day bucket (`:rb<bucket>`) so a rotated thumbnail
  // is a day-specific representation and a bucket change can never be served
  // from the previous day's entry. Absent/failed rotation emits no fragment,
  // keeping the historical key (and its entries) byte-identical.
  const rotationFragment = typeof input.rotationBucket === "number" && Number.isFinite(input.rotationBucket)
    ? `:rb${Math.trunc(input.rotationBucket)}`
    : ""
  const epochFragment = typeof input.epoch === "string" && input.epoch && input.epoch !== "0" ? `:e${input.epoch}` : ""
  // Filler chip (`?fill=`): the status + the label locale are part of the
  // identity because the chip carries localized TEXT (a different locale is a
  // different image). Absent = no fragment, so the historical key — and every
  // entry already cached under it — stays byte-identical. The locale is
  // canonicalized to a short tag so only real dialects can fragment.
  //
  // Layout (`?fillStyle`) is ALSO part of the identity and is emitted for BOTH
  // layouts (`:flscorner` / `:flsstrip`). This is deliberately not "corner =
  // absent": pre-layout entries cached under the old `:fl<status>:fln<locale>`
  // key could be full-width strip PNGs from the earlier renderer, and a corner
  // request must never be served those stale pixels. Keeping an explicit
  // fragment rotates every filler entry once when the layout became explicit.
  const fillerFragment = input.filler
    ? `:fl${input.filler}:fln${fillerLanguageTag(input.fillerLang)}:fls${input.fillerStyle ?? "corner"}`
    : ""
  // Frames: an explicit frame is a different image. Absent = no fragment (byte-identical
  // key). The filler frame only counts when a `corner` chip is actually drawn.
  const stackFrameFragment = input.stackFrame ? `:vfr${serializeBadgeFrame(input.stackFrame)}` : ""
  const fillerFrameFragment = input.filler && (input.fillerStyle ?? "corner") === "corner" && input.fillerFrame
    ? `:ffr${serializeBadgeFrame(input.fillerFrame)}`
    : ""
  const layoutFragment = input.layout && input.layout !== "standard" ? `:tl${input.layout}` : ""
  // RENDER_VERSION namespaces the entry like the poster key: a renderer change
  // can never be served from a pre-change PNG.
  return `thumbnail:v${RENDER_VERSION}:episode:${input.seriesId}:${input.seasonNumber}:${input.episodeNumber}:${stillPathHash(input.still)}:${input.width}:${input.badges}:bs${badgeStyle}:a${anchor}:x${ox}:y${oy}:sc${scale}:mx${THUMBNAIL_BADGE_SAFE_MARGIN_X}:my${THUMBNAIL_BADGE_SAFE_MARGIN_Y}:pr${provider}:src${voteSource}:si${stills}:b${input.blur ? 1 : 0}:${input.languages}${rotationFragment}${epochFragment}${fillerFragment}${stackFrameFragment}${fillerFrameFragment}${layoutFragment}`
}

export class ThumbnailRenderError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Shared, bounded image fetch used by both still providers (10MB cap). */
async function fetchImageBuffer(url: string, signal?: AbortSignal): Promise<Buffer> {
  const timeoutSignal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
    ? AbortSignal.timeout(8000)
    : undefined
  const combined = signal && timeoutSignal && typeof (AbortSignal as unknown as { any?: unknown }).any === "function"
    ? (AbortSignal as unknown as { any: (s: AbortSignal[]) => AbortSignal }).any([signal, timeoutSignal])
    : timeoutSignal ?? signal
  let res: Response
  try {
    res = await fetch(url, { signal: combined, headers: { accept: "image/*" } })
  } catch {
    throw new ThumbnailRenderError(502, "Episode still unavailable")
  }
  if (!res.ok) throw new ThumbnailRenderError(502, "Episode still unavailable")
  const contentType = (res.headers.get("content-type") || "").toLowerCase()
  if (contentType && !contentType.startsWith("image/")) {
    throw new ThumbnailRenderError(502, "Episode still unavailable")
  }
  try {
    const body = await readResponseBodyCapped(res, MAX_STILL_BYTES, () => new Error("still too large"))
    return Buffer.from(body)
  } catch {
    throw new ThumbnailRenderError(502, "Episode still unavailable")
  }
}

async function fetchStillBuffer(still: string, width: ThumbnailWidth, signal?: AbortSignal): Promise<Buffer> {
  // Exact TMDB image CDN + sanitized single-segment path: the caller never
  // supplies a host, so this cannot become an arbitrary fetch.
  const url = `${stillSourceBase(width)}${still}`
  // Defense in depth with the shared TMDB image allowlist: exact host +
  // documented `/t/p/<size>/<raster-file>` path. The sanitized path already
  // guarantees this, the gate makes the invariant explicit and reviewable.
  if (!isTmdbImageCdnUrl(url)) throw new ThumbnailRenderError(502, "Episode still unavailable")
  return fetchImageBuffer(url, signal)
}

/**
 * Fetch a TVDB episode still. The URL is validated against the exact
 * `artworks.thetvdb.com` host and a raster nested path (same bar as the
 * shared image allowlist), and it is the ONLY external input of this leg:
 * the TVDB API key is never part of the URL or the cache key.
 */
async function fetchTvdbStillBuffer(rawUrl: string, signal?: AbortSignal): Promise<Buffer> {
  const url = sanitizeTvdbStillUrl(rawUrl)
  if (!url) throw new ThumbnailRenderError(502, "Episode still unavailable")
  return fetchImageBuffer(url, signal)
}

/**
 * Fetch the base still from whichever trusted source the caller supplied: a
 * canonical `artworks.thetvdb.com` URL (AIO's direct TVDB `{thumbnail}`) or the
 * sanitized single-segment TMDB path. Each leg keeps its own sanitizer; the
 * TVDB one has no size policy because the URL is the complete artwork file.
 */
async function fetchStillBufferForInput(
  still: string,
  width: ThumbnailWidth,
  signal?: AbortSignal,
): Promise<Buffer> {
  const tvdbUrl = sanitizeTvdbStillUrl(still)
  if (tvdbUrl) return fetchTvdbStillBuffer(tvdbUrl, signal)
  return fetchStillBuffer(still, width, signal)
}

type ThumbnailBadge = { png: Buffer; w: number; h: number; bleed?: BadgeBleed }

/**
 * Scale a composed badge bitmap by the requested `bscale` percent.
 *
 * 100 returns the EXACT input object (no `sharp` pass), so the historical
 * thumbnail stays byte-identical. Other scales resize the pill bitmap
 * proportionally (bleed rect included); the caller's existing
 * `fitBadgeToCanvas` still caps it to the thumbnail canvas.
 */
async function scaleThumbnailBadge<T extends ThumbnailBadge>(badge: T, scalePct: number): Promise<T> {
  if (scalePct === DEFAULT_THUMBNAIL_BADGE_SCALE) return badge
  const k = scalePct / DEFAULT_THUMBNAIL_BADGE_SCALE
  const w = Math.max(1, Math.round(badge.w * k))
  const h = Math.max(1, Math.round(badge.h * k))
  const png = await sharp(badge.png)
    .resize(w, h, { fit: "fill" })
    .png({ compressionLevel: 1 })
    .toBuffer()
  const bleed = badge.bleed ? scaleBadgeBleed(badge.bleed, w / badge.w, h / badge.h) : undefined
  return { ...badge, png, w, h, ...(bleed ? { bleed } : {}) }
}

/**
 * Transparent padding (px per side, `[x, y]`) that some badge bitmaps keep
 * FIXED whatever the canvas width (shadow tail, minimum ring inset). Measured
 * on the 320 reference; styles not listed already scale with the canvas.
 */
const THUMBNAIL_FIXED_BADGE_PAD: Readonly<Record<string, readonly [number, number]>> = {
  pill: [14, 14],
  colored: [14, 14],
  tinta: [14, 7],
  sfumato: [14, 7],
  shadow: [9, 3],
  rings: [10, 10],
  "ring-number": [10, 10],
  "ring-label": [7, 7],
  "ring-capsule": [11.5, 10],
  branded: [2, 1],
  /** Text pill of a title-level custom rating (`renderMultiRatings`). */
  custom: [18, 15],
}

/**
 * Makes the fixed padding behave as if it scaled with the canvas, so every
 * width places the visible badge exactly like the 320 preview: the layout body
 * grows (shrinks below 320) by what the padding failed to scale.
 */
function withScaledBadgePad<T extends ThumbnailBadge>(badge: T, padKey: string, width: number): T {
  const pad = THUMBNAIL_FIXED_BADGE_PAD[padKey]
  if (!pad || width === THUMBNAIL_BASE_WIDTH) return badge
  const extra = width / THUMBNAIL_BASE_WIDTH - 1
  const dx = Math.round(pad[0] * extra)
  const dy = Math.round(pad[1] * extra)
  const body = badgeBody(badge)
  return { ...badge, bleed: { x: body.x - dx, y: body.y - dy, w: body.w + 2 * dx, h: body.h + 2 * dy } }
}

/**
 * Providers that own a brand logo asset usable on the horizontal rating pill.
 *
 * The pill itself is NOT drawn here: `renderSeparateRatingsBottom` (the same
 * branded renderer used by the poster pipeline) owns logo + inline score and
 * its own fit-to-width safety net. Unknown brands keep the text-only
 * `renderMultiRatings` pill.
 */
export const THUMBNAIL_BRANDED_RATING_IDS = ["imdb", "mal", "trakt", "tmdb"] as const

/** True when the provider id has a known brand mark for the horizontal pill. */
export function isThumbnailBrandedRatingId(id: string): boolean {
  return (THUMBNAIL_BRANDED_RATING_IDS as readonly string[]).includes(id.trim().toLowerCase())
}

/**
 * Scope of the `customRatings` supplied by a caller.
 *
 * ONLY `"episode"` (a genuinely per-episode score source) may be branded. The
 * default is `"title"` fail-closed: a series-level score rendered next to an
 * episode still would read as the episode's IMDb/MAL rating, which is exactly
 * the mislabel this renderer must never produce.
 */
export type ThumbnailCustomRatingScope = "episode" | "title"

/**
 * First branding-eligible item of a custom rating list, or `null` when the
 * list is title-level (fail-closed), has no known brand, or the value is not a
 * drawable positive number. Pure: no I/O, used by the renderer and its tests.
 */
export function pickBrandedThumbnailRating(
  items: readonly RatingItem[],
  scope: ThumbnailCustomRatingScope = "title",
): { readonly id: string; readonly value: number } | null {
  if (scope !== "episode") return null
  for (const item of items) {
    if (!isThumbnailBrandedRatingId(item.id)) continue
    if (!Number.isFinite(item.value) || item.value <= 0) continue
    return { id: item.id.trim().toLowerCase(), value: item.value }
  }
  return null
}

export interface RenderEpisodeThumbnailInput {
  /**
   * Base still: a sanitized TMDB still path OR a canonical TVDB still URL
   * (`artworks.thetvdb.com`, accepted directly with no API lookup). In
   * `stills: "tvdb"` it is still the fail-open fallback.
   */
  readonly still: string
  /**
   * Preferred base provider; absent = `tmdb` (historical). `tvdb` only changes
   * the base image: `still` is still required as the fallback and all badge
   * compositing stays identical.
   */
  readonly stills?: ThumbnailStillSource
  /**
   * Absolute TVDB episode still URL resolved by the caller when
   * `stills === "tvdb"`. Invalid/missing values fail open to `still`.
   */
  readonly tvdbStill?: string | null
  readonly width: ThumbnailWidth
  readonly badgeMode: ThumbnailBadgeMode
  /** Vote-badge style (`pill`/`bordo`/`vetro`; `branded` selects the branded
   *  separate-renderer path; `naked` draws the source brand mark + score with
   *  no container; `score` draws the bucket-coloured big-score tile with no
   *  brand mark; `circle` is the round (circle) variant of `score`, also
   *  reachable through the legacy `dot` alias). Absent = `pill`. */
  readonly badgeStyle?: ThumbnailBadgeStyle
  /** Corner anchor; absent = `tr` (top-right, TOP convention). */
  readonly anchor?: ThumbnailBadgeAnchor
  /** User offset from the anchor in canvas px; absent = 0. */
  readonly offsetX?: number
  readonly offsetY?: number
  /** Badge-stack scale percent (10..200); absent = 100 (historical size). */
  readonly badgeScale?: number
  readonly voteAverage: number
  readonly customRatings: readonly RatingItem[]
  /**
   * Where `customRatings` come from. Absent = `"title"` (never branded). Only a
   * per-episode source may opt into the branded pill via `"episode"`.
   */
  readonly customRatingsScope?: ThumbnailCustomRatingScope
  /** Provenance of `voteAverage`; absent = `imdb`. Does not change the ★ recipe. */
  readonly voteSource?: ThumbnailVoteProvider
  /**
   * Second provider vote (`?source=both`). Drawn next to `voteAverage` only by
   * the brand-mark styles (`rings`, `branded`); every other style ignores it.
   */
  readonly secondVote?: { readonly source: ThumbnailVoteProvider; readonly value: number } | null
  /** Blur the still (spoiler protection); badges are always composited after. */
  readonly blur: boolean
  /**
   * Anime filler classification to draw as a top-left corner chip; absent =
   * no banner (historical bytes). The status is a language-neutral code: the
   * caller passes the localized label in `fillerLabel`.
   */
  readonly filler?: ThumbnailFillerStatus | null
  /**
   * Banner layout (`?fillStyle`): `corner` (default compact chip) or `strip`
   * (full-width top plate). Only meaningful with `filler`; absent renders the
   * historical chip so pre-style URLs keep byte-identical output.
   */
  readonly fillerStyle?: ThumbnailFillerStyle | null
  /**
   * Localized chip label (dictionary string supplied by the route). Empty or
   * absent falls back to the built-in English label, so a technically
   * classified episode never renders an unlabeled or raw-key chip.
   */
  readonly fillerLabel?: string | null
  /**
   * Frame (`x,y,w,h` permille of the thumbnail canvas) of the vote/custom badge
   * stack. When set it replaces anchor/offset/scale: the stack is scaled as one
   * unit (contain, centred) into the frame. Absent = historical placement.
   */
  readonly stackFrame?: BadgeFrame | null
  /**
   * Frame of the filler chip (`corner` style only; strip/notch ignore it).
   * The chip is contained and centred in the frame; the auto stack avoids it.
   */
  readonly fillerFrame?: BadgeFrame | null
  /**
   * Whole-thumbnail layout (`?tlayout`). Anything but `standard` draws the
   * episode votes and the filler label as one fixed composition: badge style,
   * placement, scale, frames, banner style and title-level custom ratings do
   * not apply. Ignored with `badgeMode: "custom"`, which has no episode vote.
   */
  readonly layout?: ThumbnailLayout
  readonly signal?: AbortSignal
}

export interface RenderEpisodeThumbnailResult {
  readonly png: Buffer
  readonly w: number
  readonly h: number
  /**
   * Whether each pill was actually drawn (used by tests and diagnostics).
   * `filler` is an ADDITIVE presence flag: it is `true` only when the filler
   * chip was drawn at least once, so the historical `{vote, custom}` shape
   * of every no-banner render stays byte-identical for existing assertions.
   */
  readonly rendered: { readonly vote: boolean; readonly custom: boolean; readonly filler?: true }
  /** Provenance of the drawn ★ value, echoed for diagnostics/tests. */
  readonly voteSource: ThumbnailVoteProvider
  /** Base actually used (TVDB can fail open to the TMDB path). */
  readonly stillSource: ThumbnailStillSource
  /** Visible stack box on the thumbnail canvas (drag/debug geometry). */
  readonly geometry: { readonly left: number; readonly top: number; readonly w: number; readonly h: number }
  /** Visible body of the `corner` filler chip (canvas px); absent when no corner chip is drawn. */
  readonly fillerGeometry?: { readonly left: number; readonly top: number; readonly w: number; readonly h: number }
  /** True when an explicit frame placed the vote/custom stack / the corner chip. */
  readonly stackFramed?: boolean
  readonly fillerFramed?: boolean
  /** True when a fixed layout was drawn: nothing on it can be moved. */
  readonly locked?: true
}

/** `badges` diagnostics payload the shared enlarged-preview drag layer parses. */
export interface ThumbnailBadgeGeometryReport {
  readonly badges: {
    readonly canvasW: number
    readonly canvasH: number
    /** `extra` = the corner filler chip is drawn (its frame family); otherwise no top slot. */
    readonly kind: "extra" | null
    readonly layout: "ranked"
    /** The badge stack is the single movable family (`genre`). */
    readonly families: {
      readonly genre: RenderEpisodeThumbnailResult["geometry"]
      /** Corner filler chip body (frame family `extra` of the shared drag layer). */
      readonly extra?: RenderEpisodeThumbnailResult["geometry"]
    }
    /** Server truth for the frame locks: stack = `genre`, chip = `extra`. */
    readonly framed: Record<"network" | "quality" | "separate" | "logo" | "rank" | "extra" | "genre", boolean>
    /** The stack X offset is always applied: no locked axis. */
    readonly fixedX: Record<string, boolean>
    /** Every pill moves with the stack: no per-item or ghost targets. */
    readonly items: readonly never[]
    /** Fixed layout: the drag layer offers no handles. */
    readonly locked?: true
  }
}

/**
 * Diagnostics payload of `?debug=1&netgeo=1` for the episode thumbnail.
 *
 * The enlarged-preview drag overlay is the SAME implementation used by the
 * poster editor, so the thumbnail must speak the SAME `badges` contract
 * (`parseBadgeDragGeometry`: `families`, `fixedX`, `items`). Reporting the box
 * under any other key makes the parser bail, the overlay never mounts and the
 * drag looks broken. There is exactly one movable family (the rating pill
 * stack, `genre`); `ox`/`oy` move every pill together, so there are no
 * per-item/ghost targets.
 */
export function thumbnailBadgeGeometryReport(
  result: Pick<RenderEpisodeThumbnailResult, "w" | "h" | "geometry" | "fillerGeometry" | "stackFramed" | "fillerFramed" | "locked">,
): ThumbnailBadgeGeometryReport {
  return {
    badges: {
      canvasW: result.w,
      canvasH: result.h,
      kind: result.fillerGeometry ? "extra" : null,
      layout: "ranked",
      families: { genre: result.geometry, ...(result.fillerGeometry ? { extra: result.fillerGeometry } : {}) },
      framed: {
        network: false, quality: false, separate: false, logo: false, rank: false,
        extra: result.fillerFramed === true, genre: result.stackFramed === true,
      },
      fixedX: {},
      items: [],
      ...(result.locked ? { locked: true as const } : {}),
    },
  }
}

/**
 * Base font of the naked vote badge on the reference 380px canvas (the same
 * scale family used by the shared horizontal rating renderers). The real font
 * follows the canvas width and the user `bscale`.
 */
const NAKED_BADGE_BASE_FONT = 23
const NAKED_BADGE_SCALE = 130
/** Minimum shadow/scrim padding around the naked cluster (never clipped). */
const NAKED_BADGE_SHADOW_PAD = 8

// ---------------------------------------------------------------------------
// Score badge ("Absolute Cinema" grid).
//
// A rounded rect with the big episode score; the fill encodes the vote bucket
// and NO provider logo is drawn. The chosen vote source still selects WHICH
// score feeds the bucket (the route already resolved `voteAverage`), it is
// only hidden visually. Buckets are half-open on purpose: 9.6 is still the
// dark-green "Awesome" band, 9.7 and above are blue "Absolute Cinema".
// ---------------------------------------------------------------------------

/** sRGB linearisation used only by the score-tile ink choice (WCAG). */
function scoreSrgbLuminance(hex: string): number {
  const channel = (offset: number): number => {
    const s = parseInt(hex.slice(offset, offset + 2), 16) / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

/**
 * Ink for a score-tile background: white or near-black, whichever has the
 * higher WCAG contrast. Derived from the colour itself, so a palette tweak can
 * never leave an unreadable label behind.
 */
export function thumbnailScoreInk(color: string): "#ffffff" | "#111111" {
  const lum = scoreSrgbLuminance(color)
  const white = 1.05 / (lum + 0.05)
  const black = (lum + 0.05) / 0.05
  return white >= black ? "#ffffff" : "#111111"
}

export const THUMBNAIL_SCORE_BUCKETS = [
  { id: "garbage", label: "Garbage", color: "#6D28D9", ink: thumbnailScoreInk("#6D28D9"), min: 0, max: 5 },
  { id: "bad", label: "Bad", color: "#DC2626", ink: thumbnailScoreInk("#DC2626"), min: 5, max: 6 },
  { id: "average", label: "Average", color: "#EA580C", ink: thumbnailScoreInk("#EA580C"), min: 6, max: 7 },
  { id: "good", label: "Good", color: "#EAB308", ink: thumbnailScoreInk("#EAB308"), min: 7, max: 8 },
  { id: "great", label: "Great", color: "#15803D", ink: thumbnailScoreInk("#15803D"), min: 8, max: 9 },
  { id: "awesome", label: "Awesome", color: "#14532D", ink: thumbnailScoreInk("#14532D"), min: 9, max: 9.7 },
  { id: "absolute-cinema", label: "Absolute Cinema", color: "#2563EB", ink: thumbnailScoreInk("#2563EB"), min: 9.7, max: Number.POSITIVE_INFINITY },
] as const

export type ThumbnailScoreBucket = (typeof THUMBNAIL_SCORE_BUCKETS)[number]

/**
 * Bucket for a vote, or `null` when there is no real score to paint.
 *
 * `0`, negative, `NaN`/`Infinity` and anything that is not a finite positive
 * number return `null`: the caller skips the badge entirely instead of
 * inventing a purple "Garbage" tile for a missing rating.
 */
export function thumbnailScoreBucket(value: number): ThumbnailScoreBucket | null {
  if (!Number.isFinite(value) || value <= 0) return null
  for (const bucket of THUMBNAIL_SCORE_BUCKETS) {
    if (value >= bucket.min && value < bucket.max) return bucket
  }
  // Values above the last upper bound (e.g. an upstream 10.2) stay blue.
  return THUMBNAIL_SCORE_BUCKETS[THUMBNAIL_SCORE_BUCKETS.length - 1]!
}

const SCORE_BADGE_BASE_FONT = 36
/** Smaller than the plain score tile: the plate also carries the icon. */
const SERIESGRAPH_BADGE_BASE_FONT = 28
/** Shadow padding around the score tile (same family as the naked badge). */
const SCORE_BADGE_SHADOW_PAD = 8

/**
 * Naked vote badge: provider brand mark (IMDb/TMDB) + WHITE score, with a soft
 * dark drop-shadow on the text and a small radial scrim behind the cluster.
 *
 * Why a local builder instead of `bottom-color`: the shared container-free
 * layout paints DARK score ink and has no shadow, which disappears on a light
 * still and cannot be overridden without changing the poster renderer. This
 * builder reuses the SAME brand assets (`loadSeparateRatingLogo`),
 * value formatter and font metrics, and draws only what the naked contract
 * needs: no pill/band/border, logo untouched, white score + dark halo/scrim so
 * it stays readable on both light and dark stills. Returns `null` when the
 * brand asset is missing so the caller can fail open to the neutral pill.
 */
async function renderNakedVoteBadge(
  voteSource: ThumbnailVoteSource,
  value: number,
  canvasWidth: ThumbnailWidth,
): Promise<ThumbnailBadge | null> {
  // Same base sizing family as the shared bottom renderers (font scales with
  // the canvas), then the historical 130% scale.
  const baseFs = Math.round(Math.max((NAKED_BADGE_BASE_FONT * canvasWidth) / 380, 11))
  const fs = Math.max(1, Math.round((baseFs * NAKED_BADGE_SCALE) / 100))
  const logoH = Math.round(fs * 1.05)
  const logo = await loadSeparateRatingLogo(voteSource, logoH, value)
  if (!logo) return null
  const display = formatSeparateValue(voteSource, value)
  const textW = Math.max(1, Math.round(estimateTextWidth(display, fs, "inter")))
  const gap = Math.max(3, Math.round(fs * 0.35))
  const contentW = Math.round(logo.w + gap + textW)
  const contentH = Math.round(Math.max(logo.h, fs))
  const pad = Math.max(NAKED_BADGE_SHADOW_PAD, Math.round(fs * 0.5))
  const canvasW = contentW + pad * 2
  const canvasH = contentH + pad * 2
  const logoX = pad
  const logoY = pad + Math.round((contentH - logo.h) / 2)
  const textX = pad + logo.w + gap
  const textY = pad + contentH / 2
  const scrimRx = Math.round(contentW / 2 + pad * 0.7)
  const scrimRy = Math.round(contentH / 2 + pad * 0.7)
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}">` +
    // Small radial scrim: dark in the centre, fully transparent at the edge.
    // It backs the whole cluster (not a pill shape) and never leaves the
    // transparent canvas, so the still around it is untouched.
    `<defs><radialGradient id="nakedScrim" cx="50%" cy="50%" r="50%">` +
    `<stop offset="0%" stop-color="#000000" stop-opacity="0.58"/>` +
    `<stop offset="62%" stop-color="#000000" stop-opacity="0.38"/>` +
    `<stop offset="100%" stop-color="#000000" stop-opacity="0"/>` +
    `</radialGradient>` +
    // Soft dark halo under the score: white text stays readable on light stills.
    `<filter id="nakedTextShadow" x="-40%" y="-40%" width="180%" height="180%">` +
    `<feDropShadow dx="0" dy="1.5" stdDeviation="2" flood-color="#000000" flood-opacity="0.9"/>` +
    `</filter></defs>` +
    `<ellipse cx="${canvasW / 2}" cy="${canvasH / 2}" rx="${scrimRx}" ry="${scrimRy}" fill="url(#nakedScrim)"/>` +
    // Logo asset unchanged (same PNG the branded renderers use).
    `<image href="data:image/png;base64,${logo.png.toString("base64")}" x="${logoX}" y="${logoY}" width="${logo.w}" height="${logo.h}"/>` +
    `<g filter="url(#nakedTextShadow)">` +
    `<text x="${textX}" y="${textY}" text-anchor="start" dominant-baseline="central" ` +
    `font-family="${fontFamilyFor(display, "inter")}" font-weight="700" font-size="${fs}" fill="#ffffff" ` +
    `textLength="${textW}" lengthAdjust="spacingAndGlyphs">${escSvg(display)}</text>` +
    `</g></svg>`
  const png = await renderSVG(svg, canvasW)
  // `bleed` = the visible cluster (not the transparent shadow canvas), so the
  // existing anchor/offset math positions the BODY exactly like every other
  // badge style and the shadow never eats the safe margin.
  return {
    png,
    w: canvasW,
    h: canvasH,
    bleed: { x: pad, y: pad, w: contentW, h: contentH },
  }
}

/**
 * Score tile: rounded rect filled with the vote bucket colour + the big score.
 *
 * Deliberately draws NO provider logo — the vote source only chose which score
 * feeds the bucket (the route already resolved it). The rect carries a subtle
 * dark drop shadow so it keeps its edge on a light still; the number uses the
 * bucket's WCAG-derived white/black ink. Returns `null` when there is no real
 * score (0/missing/non-finite), so the caller skips the badge instead of
 * faking a bucket.
 */
async function renderScoreVoteBadge(
  voteSource: ThumbnailVoteSource,
  value: number,
  canvasWidth: ThumbnailWidth,
): Promise<ThumbnailBadge | null> {
  const bucket = thumbnailScoreBucket(value)
  if (!bucket) return null
  // Scale with the canvas like every other local badge family, then render
  // the big score (one decimal, same value formatter as the rating rows).
  const fs = Math.max(12, Math.round((SCORE_BADGE_BASE_FONT * canvasWidth) / 380))
  const display = formatSeparateValue(voteSource, value)
  const textW = Math.max(1, Math.round(estimateTextWidth(display, fs, "inter")))
  const padX = Math.max(6, Math.round(fs * 0.42))
  const padY = Math.max(4, Math.round(fs * 0.24))
  const boxW = textW + padX * 2
  const boxH = fs + padY * 2
  const radius = Math.max(3, Math.round(boxH * 0.26))
  const pad = SCORE_BADGE_SHADOW_PAD
  const canvasW = boxW + pad * 2
  const canvasH = boxH + pad * 2
  const textX = pad + boxW / 2
  const textY = pad + boxH / 2
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}">` +
    // Subtle dark halo around the tile: keeps the coloured rect separated from
    // a bright still without adding a second container or background layer.
    `<defs><filter id="scoreShadow" x="-50%" y="-50%" width="200%" height="200%">` +
    `<feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.55"/>` +
    `</filter></defs>` +
    `<g filter="url(#scoreShadow)">` +
    `<rect x="${pad}" y="${pad}" width="${boxW}" height="${boxH}" rx="${radius}" fill="${bucket.color}"/>` +
    `</g>` +
    `<text x="${textX}" y="${textY}" text-anchor="middle" dominant-baseline="central" ` +
    `font-family="${fontFamilyFor(display, "inter")}" font-weight="900" font-size="${fs}" fill="${bucket.ink}" ` +
    `textLength="${textW}" lengthAdjust="spacingAndGlyphs">${escSvg(display)}</text>` +
    `</svg>`
  const png = await renderSVG(svg, canvasW)
  // Placement anchors the visible rect, never the transparent shadow canvas.
  return {
    png,
    w: canvasW,
    h: canvasH,
    bleed: { x: pad, y: pad, w: boxW, h: boxH },
  }
}

/**
 * Series Graph badge: dark plate with the unaltered official icon and the score
 * on its bucket colour. A missing icon or score returns `null` (no badge)
 * instead of an unattributed one. The API terms also ask for the name next to
 * the icon: icon-only here is a deliberate project choice, the name is in the
 * settings note and in the Stremio `links` entry.
 */
async function renderSeriesGraphVoteBadge(value: number, canvasWidth: ThumbnailWidth): Promise<ThumbnailBadge | null> {
  const bucket = thumbnailScoreBucket(value)
  if (!bucket) return null
  const fs = Math.max(12, Math.round((SERIESGRAPH_BADGE_BASE_FONT * canvasWidth) / 380))
  const inset = Math.max(2, Math.round(fs * 0.16))
  const tileH = Math.round(fs * 1.4)
  const boxH = tileH + inset * 2
  const icon = await loadSeparateRatingLogo("seriesgraph", Math.round(boxH * 0.64))
  if (!icon) return null
  const display = formatSeparateValue("seriesgraph", value)
  const textW = Math.max(1, Math.round(estimateTextWidth(display, fs, "inter")))
  const tileW = textW + Math.round(fs * 0.7)
  const gap = Math.max(4, Math.round(fs * 0.28))
  const pad = SCORE_BADGE_SHADOW_PAD
  const iconX = pad + gap
  const iconY = pad + Math.round((boxH - icon.h) / 2)
  const tileX = iconX + icon.w + gap
  const boxW = tileX + tileW + inset - pad
  const midY = pad + boxH / 2
  const radius = Math.round(boxH * 0.26)
  const canvasW = boxW + pad * 2
  const canvasH = boxH + pad * 2
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}">` +
    `<defs><filter id="sgShadow" x="-50%" y="-50%" width="200%" height="200%">` +
    `<feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.55"/></filter>` +
    // Same rounded crop as Series Graph's own ready-made badge (6/24).
    `<clipPath id="sgIcon"><rect x="${iconX}" y="${iconY}" width="${icon.w}" height="${icon.h}" rx="${icon.h / 4}"/></clipPath></defs>` +
    `<rect x="${pad}" y="${pad}" width="${boxW}" height="${boxH}" rx="${radius}" fill="#18171c" filter="url(#sgShadow)"/>` +
    `<image href="data:image/png;base64,${icon.png.toString("base64")}" x="${iconX}" y="${iconY}" width="${icon.w}" height="${icon.h}" clip-path="url(#sgIcon)"/>` +
    `<rect x="${tileX}" y="${pad + inset}" width="${tileW}" height="${tileH}" rx="${Math.max(2, radius - inset)}" fill="${bucket.color}"/>` +
    `<text x="${tileX + tileW / 2}" y="${midY}" text-anchor="middle" dominant-baseline="central" ` +
    `font-family="${fontFamilyFor(display, "inter")}" font-weight="900" font-size="${fs}" fill="${bucket.ink}" ` +
    `textLength="${textW}" lengthAdjust="spacingAndGlyphs">${escSvg(display)}</text>` +
    `</svg>`
  return {
    png: await renderSVG(svg, canvasW),
    w: canvasW,
    h: canvasH,
    bleed: { x: pad, y: pad, w: boxW, h: boxH },
  }
}

/**
 * Score circle: the ROUND variant of the score tile — same data/colour contract
 * (bucket colour fill, same white/black ink, same big score, NO provider logo,
 * same shadow), but the container is a filled circle instead of the rounded
 * rect. The circle diameter is the larger of the score tile's box width/height,
 * so the score keeps the exact same font/display/metrics inside a round canvas.
 *
 * Returns `null` when there is no real score (0/missing/non-finite), exactly
 * like `renderScoreVoteBadge`: the caller skips the badge and never falls back
 * to a neutral pill or an invented bucket.
 */
async function renderScoreCircleVoteBadge(
  voteSource: ThumbnailVoteSource,
  value: number,
  canvasWidth: ThumbnailWidth,
): Promise<ThumbnailBadge | null> {
  const bucket = thumbnailScoreBucket(value)
  if (!bucket) return null
  // Same sizing family as the score tile: canvas-scaled font + value formatter.
  const fs = Math.max(12, Math.round((SCORE_BADGE_BASE_FONT * canvasWidth) / 380))
  const display = formatSeparateValue(voteSource, value)
  const textW = Math.max(1, Math.round(estimateTextWidth(display, fs, "inter")))
  const padX = Math.max(6, Math.round(fs * 0.42))
  const padY = Math.max(4, Math.round(fs * 0.24))
  const boxW = textW + padX * 2
  const boxH = fs + padY * 2
  // Round container: the diameter is the score tile's larger dimension, so the
  // score keeps the same metrics and the badge is a true circle.
  const diameter = Math.max(boxW, boxH)
  const radius = diameter / 2
  const pad = SCORE_BADGE_SHADOW_PAD
  const canvasSize = diameter + pad * 2
  const center = pad + radius
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasSize}" height="${canvasSize}">` +
    // Same dark halo as the score tile: keeps the coloured circle separated
    // from a bright still without adding a second container.
    `<defs><filter id="scoreCircleShadow" x="-50%" y="-50%" width="200%" height="200%">` +
    `<feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.55"/>` +
    `</filter></defs>` +
    `<g filter="url(#scoreCircleShadow)">` +
    `<circle cx="${center}" cy="${center}" r="${radius}" fill="${bucket.color}"/>` +
    `</g>` +
    `<text x="${center}" y="${center}" text-anchor="middle" dominant-baseline="central" ` +
    `font-family="${fontFamilyFor(display, "inter")}" font-weight="900" font-size="${fs}" fill="${bucket.ink}" ` +
    `textLength="${textW}" lengthAdjust="spacingAndGlyphs">${escSvg(display)}</text>` +
    `</svg>`
  const png = await renderSVG(svg, canvasSize)
  // Placement anchors the visible circle, never the transparent shadow canvas.
  return {
    png,
    w: canvasSize,
    h: canvasSize,
    bleed: { x: pad, y: pad, w: diameter, h: diameter },
  }
}

/**
 * Fetch the chosen still, resize it to the 16:9 thumbnail canvas and draw the
 * requested rating pills bottom-right. Missing vote / unavailable custom
 * ratings simply skip the corresponding pill (never a placeholder).
 */
export async function renderEpisodeThumbnail(input: RenderEpisodeThumbnailInput): Promise<RenderEpisodeThumbnailResult> {
  const width = input.width
  const height = thumbnailHeight(width)
  const voteSource = input.voteSource ?? DEFAULT_THUMBNAIL_VOTE_SOURCE
  // Series Graph has one badge for every style (attribution is mandatory): it
  // goes through the `score` path, so rings/notch/glass never apply to it.
  const isSeriesGraph = voteSource === "seriesgraph"
  const badgeStyle = isSeriesGraph ? "score" : (input.badgeStyle ?? DEFAULT_THUMBNAIL_BADGE_STYLE)
  // Badge-stack scale (percent of the standard render). 100 = historical size
  // and the exact old pipeline (the bitmap is never touched).
  // With a stack frame the frame owns the size: badges are built at 100 and scaled once, as a unit, below.
  const stackFrame = input.stackFrame ?? null
  const badgeScale = stackFrame ? DEFAULT_THUMBNAIL_BADGE_SCALE : (input.badgeScale ?? DEFAULT_THUMBNAIL_BADGE_SCALE)
  // The branded path is its own material: only an explicit `branded` choice
  // selects it, and then bordo/vetro/pill are ignored. Other styles ignore
  // brand entirely (custom ratings fall back to the neutral text pill).
  const useBranded = badgeStyle === "branded"
  // `naked` is the container-free vote badge: the source's brand mark + WHITE
  // score with a dark halo/scrim (no pill/band/border). It reuses the SAME
  // brand assets, score font/metrics and value formatter the poster pipeline
  // uses, only the local composition differs.
  const useNaked = badgeStyle === "naked"
  // `score` is its own local material (bucket-coloured rounded tile, no logo).
  const useScore = badgeStyle === "score"
  // `circle` is the ROUND variant of the score material: same bucket/ink/score
  // and the same "no badge on missing/zero vote" contract, only the shape
  // differs. Legacy `dot` is normalized to `circle` by the parser.
  const useCircle = badgeStyle === "circle"
  // `rings` reuses the poster `bottom-rings` renderer: one round brand ring per
  // source (vote + genuine per-episode custom rating) in a single row.
  const useRings = badgeStyle === "rings" || badgeStyle === "ring-number" || badgeStyle === "ring-label" || badgeStyle === "ring-capsule"
  // Poster bottom-row id of the ring variant (`rings` = classic arc, `ring-*` = with the vote).
  const ringsVariant = (badgeStyle === "rings" ? "bottom-rings" : `bottom-${badgeStyle}`) as "bottom-rings" | "bottom-ring-number" | "bottom-ring-label" | "bottom-ring-capsule"
  // Neutral vote pill recipe: `pill`/`bordo`/`vetro` plus the poster genre
  // styles added for thumbnails. Everything else (branded/naked/score/circle)
  // has its own path and uses the satin pill as its neutral fallback.
  // `notch-*` is a flush-to-bottom-edge plate with its own placement (below).
  const voteIsNotch = notchMaterialOf(badgeStyle) !== null
  const voteBadgeStyle: BadgeStyle = badgeStyle === "bordo" || badgeStyle === "vetro" || voteIsNotch
    || (THUMBNAIL_NEUTRAL_EXTRA_STYLES as readonly string[]).includes(badgeStyle)
    ? (badgeStyle as BadgeStyle)
    : "pill"
  // Extra styles re-measure the still under the plate (like `vetro`) so white
  // text stays readable on light stills. `pill`/`bordo` keep the historical
  // single render, byte-identical.
  const votePolarityAware = !voteIsNotch && (voteBadgeStyle === "vetro"
    || (THUMBNAIL_NEUTRAL_EXTRA_STYLES as readonly string[]).includes(voteBadgeStyle))
  // Base image: the TVDB leg is strictly best-effort. Any miss (no URL, invalid
  // host/path, transport error, non-image body) fails open to the supplied
  // still, so a third-party lookup can never turn a thumbnail into a 500. The
  // badges are composited identically afterwards; only the base bytes change.
  // The supplied `still` itself may already be a canonical TVDB URL (AIO's
  // direct `{thumbnail}`): that leg is fetched as-is, with no TVDB API lookup.
  const preferredStillSource = input.stills ?? DEFAULT_THUMBNAIL_STILL_SOURCE
  const directTvdbStill = sanitizeTvdbStillUrl(input.still)
  let stillBuffer: Buffer
  let stillSource: ThumbnailStillSource = directTvdbStill ? "tvdb" : "tmdb"
  if (preferredStillSource === "tvdb" && input.tvdbStill) {
    try {
      stillBuffer = await fetchTvdbStillBuffer(input.tvdbStill, input.signal)
      stillSource = "tvdb"
    } catch (e) {
      if (!(e instanceof ThumbnailRenderError)) throw e
      stillBuffer = await fetchStillBufferForInput(input.still, width, input.signal)
      stillSource = directTvdbStill ? "tvdb" : "tmdb"
    }
  } else {
    stillBuffer = await fetchStillBufferForInput(input.still, width, input.signal)
  }

  let base: Buffer
  try {
    let pipeline = sharp(stillBuffer).resize(width, height, { fit: "cover", position: "centre" })
    // Spoiler protection blurs the STILL only, before any composite: the
    // badges are drawn afterwards and stay crisp. `blur = false` leaves the
    // pipeline byte-identical to the plain thumbnail.
    if (input.blur) pipeline = pipeline.blur(thumbnailBlurSigma(width))
    base = await pipeline.png().toBuffer()
  } catch {
    throw new ThumbnailRenderError(502, "Episode still unavailable")
  }

  const wantsVote = input.badgeMode !== "custom" && Number.isFinite(input.voteAverage) && input.voteAverage > 0
  const wantsCustom = input.badgeMode !== "vote" && input.customRatings.length > 0
  if (input.layout && input.layout !== "standard" && input.badgeMode !== "custom") {
    const overlay = await renderThumbnailLayout({
      layout: input.layout,
      artwork: base,
      width,
      votes: wantsVote ? [{ source: voteSource, value: input.voteAverage }, ...(input.secondVote ? [input.secondVote] : [])] : [],
      filler: input.filler
        ? { label: (input.fillerLabel ?? "").trim() || FILLER_BANNER_FALLBACK_LABELS[input.filler], color: FILLER_BANNER_ACCENTS[input.filler] }
        : null,
    })
    return {
      png: overlay ? await sharp(base).composite([{ input: overlay.png, left: 0, top: 0 }]).png().toBuffer() : base,
      w: width,
      h: height,
      rendered: { vote: (overlay?.votes ?? 0) > 0, custom: false, ...(input.filler ? { filler: true as const } : {}) },
      voteSource,
      stillSource,
      geometry: { left: 0, top: 0, w: 0, h: 0 },
      locked: true,
    }
  }
  // Branded pill ONLY for a genuine per-episode score: a title-level rating
  // (series IMDb/Trakt fetched by series id) must never be presented as the
  // episode's IMDb value next to the still. `pickBrandedThumbnailRating`
  // returns null for the default/`"title"` scope, so the text pill stays.
  const brandedRating = wantsCustom && (useBranded || useRings)
    ? pickBrandedThumbnailRating(input.customRatings, input.customRatingsScope)
    : null

  const safeMarginX = thumbnailBadgeSafeMarginX(width)
  const safeMarginY = thumbnailBadgeSafeMarginY(width)
  const maxW = Math.max(1, width - safeMarginX * 2)
  const availableH = Math.max(1, height - safeMarginY * 2)
  const count = (wantsVote ? 1 : 0) + (wantsCustom ? 1 : 0)
  const perMaxH = count > 0
    ? Math.max(1, Math.floor((availableH - THUMBNAIL_BADGE_GAP * (count - 1)) / count))
    : availableH

  let voteBadge: ThumbnailBadge | null = null
  let customBadge: ThumbnailBadge | null = null
  // Notch vote: flush to the bottom edge, NOT part of the corner stack.
  let notchBadge: ThumbnailBadge | null = null
  // Neutral vote pill through the shared genre-badge recipe. `light` = the
  // still behind the badge is light (same polarity rule as the poster bands).
  // Accent from the still itself (same extraction + per-band normalization as
  // the poster) only for styles that actually paint it; others skip the work.
  // Deterministic on the still bytes, so the cache key needs no new term.
  const voteAccent = wantsVote && genreBadgeConsumesAccent(voteBadgeStyle)
    ? adaptiveAccentHexForBand(await extractSceneTint(base, null, null), "#555555", null)
    : undefined
  const renderNeutralVote = (light: boolean, notchEdge?: NotchEdge) => renderGenreBadge(
    "",
    input.voteAverage,
    width,
    undefined,
    voteBadgeStyle,
    voteAccent,
    light,
    { showGenre: false, showYear: false, showRating: true },
    100,
    "inter",
    notchEdge,
  )
  let votePadKey: string = voteBadgeStyle
  const fitVote = async (b: ThumbnailBadge) =>
    fitBadgeToCanvas(await scaleThumbnailBadge(withScaledBadgePad(b, votePadKey, width), badgeScale), maxW, perMaxH)
  // `vetro` = the same glass as poster ranking/extra: real frosted still under
  // the plate + light/dark polarity measured under the plate itself.
  const voteIsGlass = badgeStyle === "vetro"
  const glassLayers = new Set<PosterComposite>()
  let ringsMergedCustom = false
  // `both`: the second provider vote joins the brand-mark styles (rings,
  // branded, notch).
  const voteItems: { id: string; value: number }[] = wantsVote ? [{ id: voteSource, value: input.voteAverage }] : []
  const second = input.secondVote
  if (wantsVote && second && second.source !== voteSource && Number.isFinite(second.value) && second.value > 0) {
    voteItems.push({ id: second.source, value: second.value })
  }
  // Notch + two votes: the poster separate-ratings notch (logo + score rows,
  // side plate on right/left, step on the bottom) instead of the neutral ★.
  // A single vote keeps the historical ★ notch.
  const brandNotchVote = voteIsNotch && voteItems.length > 1
    ? async (light: boolean, edge: NotchEdge): Promise<ThumbnailBadge | null> => {
        const stack = edge === "bottom"
          ? await renderSeparateRatingsNotch(voteItems, width, badgeStyle as "notch-crema" | "notch-vetro" | "notch-inchiostro" | "notch-sfumato", "inter", 130, maxW, light)
          : await renderSeparateRatingsSideNotch(voteItems, width, light, notchMaterialOf(badgeStyle)!, edge === "left" ? "left" : "right", "inter", 130)
        if (!stack) return null
        return { png: stack.png, w: stack.w, h: stack.h, ...(stack.body ? { bleed: { x: stack.body.left, y: stack.body.top, w: stack.body.w, h: stack.body.h } } : {}) }
      }
    : null
  if (wantsVote) {
    // Branded style: the vote source's own logo + inline score through the
    // SHARED separate-rating renderer (same `public/rating/*.svg` brand map).
    // The custom branded item (when present) already represents the brand, so
    // the vote pill then keeps the neutral recipe. Missing logo asset → null
    // → neutral text pill fallback below (never a broken image).
    const brandedVote = badgeStyle === "branded" && !brandedRating
      ? await renderSeparateRatingsBottom(
          voteItems,
          width,
          "bottom-pills",
          "inter",
          130,
          maxW,
        )
      : null
    // Naked vote: the source brand mark (IMDb/TMDB) + WHITE score with NO
    // container, a soft dark halo on the text and a small radial scrim behind
    // the cluster (readable on light and dark stills). A missing/unrasterizable
    // asset returns null and falls back to the neutral pill below, never a 500
    // or an empty badge.
    const nakedVote = useNaked
      ? await renderNakedVoteBadge(voteSource, input.voteAverage, width)
      : null
    // Score tile: bucket colour + big score, NO brand mark. `null` (missing /
    // zero vote) stays null: score style never falls back to a fake pill or an
    // invented bucket.
    const scoreVote = isSeriesGraph
      ? await renderSeriesGraphVoteBadge(input.voteAverage, width)
      : useScore
        ? await renderScoreVoteBadge(voteSource, input.voteAverage, width)
        : null
    // Score circle: same bucket colour + score as `score`, round container.
    // `null` (missing / zero vote) stays null: circle never falls back to a
    // pill either.
    const circleVote = useCircle
      ? await renderScoreCircleVoteBadge(voteSource, input.voteAverage, width)
      : null
    // Rings: vote source + (when genuinely per-episode) the custom rating, as
    // one row of brand rings. The custom item is consumed here, so the separate
    // custom badge below is skipped. Null (missing logo) → neutral pill.
    const ringsVote = useRings
      ? await renderSeparateRatingsBottom(
          [...voteItems, ...(brandedRating && !voteItems.some((i) => i.id === brandedRating.id) ? [brandedRating] : [])],
          width,
          ringsVariant,
          "inter",
          130,
          maxW,
        )
      : null
    if (ringsVote && brandedRating) ringsMergedCustom = true
    const voteSourceBadge = useCircle
      ? circleVote
      : ringsVote
        ? ringsVote
      : useScore
        ? scoreVote
        : brandedVote ?? nakedVote ?? (brandNotchVote ? await brandNotchVote(false, "bottom") : null) ?? await renderNeutralVote(false, voteIsNotch ? "bottom" : undefined)
    if (voteSourceBadge) {
      if (voteSourceBadge === brandedVote) votePadKey = "branded"
      else if (voteSourceBadge === ringsVote) votePadKey = badgeStyle
      // These scale fully: without this they would inherit the neutral pill padding.
      else if (voteSourceBadge === nakedVote || voteSourceBadge === scoreVote || voteSourceBadge === circleVote) votePadKey = ""
      const fitted = await fitVote(voteSourceBadge)
      if (voteIsNotch) notchBadge = fitted
      else voteBadge = fitted
    }
  }
  if (wantsCustom && brandedRating && !ringsMergedCustom) {
    // Branded single pill: reused shared renderer (logo + inline score), not a
    // second implementation. `bottom-pills` is the horizontal TOP-parity
    // layout; the renderer's own fit keeps the row inside `maxW` and the
    // canvas fit below bounds the height. `rings` (custom without a vote)
    // draws the same item as a ring.
    const branded = await renderSeparateRatingsBottom(
      [brandedRating],
      width,
      useRings ? ringsVariant : "bottom-pills",
      "inter",
      130,
      maxW,
    )
    if (branded) customBadge = await fitBadgeToCanvas(await scaleThumbnailBadge(withScaledBadgePad(branded, useRings ? badgeStyle : "branded", width), badgeScale), maxW, perMaxH)
  }
  if (wantsCustom && !customBadge && !ringsMergedCustom) {
    // Fallback (unknown brand, non-positive value, or missing logo asset):
    // the shared text pill. The thumbnail still caps it to one item.
    const custom = await renderMultiRatings([input.customRatings[0]], maxW, false, "inter")
    if (custom) customBadge = await fitBadgeToCanvas(await scaleThumbnailBadge(withScaledBadgePad(custom, "custom", width), badgeScale), maxW, perMaxH)
  }

  let notchRect: { left: number; top: number; w: number; h: number } | null = null
  const composites: { input: Buffer; left: number; top: number }[] = []
  const rendered: { vote: boolean; custom: boolean; filler?: true } = { vote: false, custom: false }
  // Filler banner: composed FIRST (so the badge stack draws above it) and only
  // when the classification travels on the URL. Absent = zero extra pixels and
  // the historical render byte-identical. `corner` is the compact chip (the
  // pre-style default); `strip` is the full-width top plate.
  const fillerStyle: ThumbnailFillerStyle = input.fillerStyle === "strip" || input.fillerStyle === "notch" ? input.fillerStyle : "corner"
  // The notch is centred (not a corner plate), so it has its own return shape:
  // `left` is the visible body x used by the collision check below.
  const fillerNotch = input.filler && fillerStyle === "notch"
    ? await renderFillerNotch(input.filler, width, input.fillerLabel ?? FILLER_BANNER_FALLBACK_LABELS[input.filler])
    : null
  const fillerBanner = input.filler && fillerStyle !== "notch"
    ? fillerStyle === "strip"
      ? await renderFillerStrip(
          input.filler,
          width,
          input.fillerLabel ?? FILLER_BANNER_FALLBACK_LABELS[input.filler],
        )
      : await renderFillerBanner(
          input.filler,
          width,
          input.fillerLabel ?? FILLER_BANNER_FALLBACK_LABELS[input.filler],
        )
    : null
  if (fillerNotch) {
    // The bitmap starts TOP_SHADOW_PAD left of the visible body.
    composites.push({ input: fillerNotch.png, left: fillerNotch.left - TOP_SHADOW_PAD, top: 0 })
    rendered.filler = true
  }
  // Frame of the corner chip: contained + centred in the (safe-clamped) frame.
  let fillerRect: { left: number; top: number; w: number; h: number } | null = null
  let fillerFramed = false
  if (fillerBanner) {
    const fillerBox = fillerStyle === "corner" && input.fillerFrame
      ? clampThumbnailFrameBox(frameToPx(input.fillerFrame, width, height), width, height, 0, 0)
      : null
    if (fillerBox) {
      const k = containScale(fillerBanner.w, fillerBanner.h, fillerBox.w, fillerBox.h, FILLER_FRAME_MAX_UPSCALE)
      const bmpW = FILLER_CHIP_MARGIN + fillerBanner.w + FILLER_BANNER_SHADOW_PAD
      const bmpH = FILLER_CHIP_MARGIN + fillerBanner.h + FILLER_BANNER_SHADOW_PAD
      const scaled = k === 1
        ? fillerBanner.png
        : await sharp(fillerBanner.png).resize(Math.max(1, Math.round(bmpW * k)), Math.max(1, Math.round(bmpH * k)), { fit: "fill" }).png().toBuffer()
      const bodyW = Math.max(1, Math.round(fillerBanner.w * k))
      const bodyH = Math.max(1, Math.round(fillerBanner.h * k))
      const bodyLeft = Math.round(fillerBox.left + (fillerBox.w - bodyW) / 2)
      const bodyTop = Math.round(fillerBox.top + (fillerBox.h - bodyH) / 2)
      composites.push({ input: scaled, left: bodyLeft - Math.round(FILLER_CHIP_MARGIN * k), top: bodyTop - Math.round(FILLER_CHIP_MARGIN * k) })
      fillerRect = { left: bodyLeft, top: bodyTop, w: bodyW, h: bodyH }
      fillerFramed = true
    } else {
      composites.push({ input: fillerBanner.png, left: 0, top: 0 })
      if (fillerStyle === "corner") fillerRect = { left: FILLER_CHIP_MARGIN, top: FILLER_CHIP_MARGIN, w: fillerBanner.w, h: fillerBanner.h }
    }
    rendered.filler = true
  }
  // Corner-anchored stack (default top-right = TOP convention). `badgeBody`
  // anchors the visible body, so the transparent shadow padding is kept
  // inside the safe margin. `ox`/`oy` are user offsets from that corner;
  // non-zero values are the manual "custom" state after presets.
  //
  // Unlike the poster sliders, offsets are CONTAINED here: clients paint the
  // thumbnail inside a rounded, overflow-hidden, cover-cropped card, so a badge
  // moved past the edge would be cut. The offset is clamped once for the whole
  // stack (widest body / full stack height), which keeps the badges' relative
  // alignment and the visible body inside the safe margins at every anchor and
  // scale. In-bounds offsets (the normal case, including 0) are unchanged.
  const anchor = input.anchor ?? DEFAULT_THUMBNAIL_BADGE_ANCHOR
  const rawOffsetX = input.offsetX ?? 0
  const rawOffsetY = input.offsetY ?? 0
  const anchorRight = anchor === "tr" || anchor === "br"
  const anchorBottom = anchor === "bl" || anchor === "br"
  // Stack frame: one contain factor on the union box of the (100%) badges, applied to each badge
  // separately (the frosted-glass underlay is per layer) and to the gap; centred in the frame.
  const stackFrameBox = stackFrame
    ? clampThumbnailFrameBox(frameToPx(stackFrame, width, height), width, height, 0, 0)
    : null
  let stackScalePct = 100
  const baseGap = Math.round((THUMBNAIL_BADGE_GAP * width) / THUMBNAIL_BASE_WIDTH)
  let stackGap = baseGap
  if (stackFrameBox && (voteBadge || customBadge)) {
    const raw = [voteBadge, customBadge].filter((b): b is ThumbnailBadge => b !== null).map((b) => badgeBody(b))
    const rawH = raw.reduce((sum, body) => sum + body.h, 0) + baseGap * Math.max(0, raw.length - 1)
    const rawW = raw.reduce((max, body) => Math.max(max, body.w), 0)
    const k = containScale(rawW, rawH, stackFrameBox.w, stackFrameBox.h, STACK_FRAME_MAX_UPSCALE)
    stackScalePct = k * 100
    if (k !== 1) {
      stackGap = Math.max(1, Math.round(baseGap * k))
      if (voteBadge) voteBadge = await scaleThumbnailBadge(voteBadge, k * 100)
      if (customBadge) customBadge = await scaleThumbnailBadge(customBadge, k * 100)
    }
  }
  const stack = [voteBadge, customBadge].filter((b): b is ThumbnailBadge => b !== null)
  const stackBodies = stack.map((badge) => badgeBody(badge))
  const stackH = stackBodies.reduce((sum, body) => sum + body.h, 0)
    + stackGap * Math.max(0, stackBodies.length - 1)
  const widestBody = stackBodies.reduce((max, body) => Math.max(max, body.w), 0)
  // The corner chip occupies the top-left. A `tl` stack always starts below it;
  // a `tr` stack moves ONLY when the chip actually reaches its box (long label),
  // and bottom anchors never move. `fillerBanner.w` is the visible plate width.
  // A full-width strip covers the whole top edge, so both top anchors move
  // below it; bottom anchors keep their historical placement.
  const cornerChipWidth = fillerBanner && fillerStyle === "corner" && !fillerFramed ? FILLER_CHIP_MARGIN + fillerBanner.w : 0
  const topStackBody = stackBodies[0]
  const trCollides =
    fillerStyle === "corner" && !fillerFramed && anchor === "tr" && topStackBody
      ? cornerChipWidth + THUMBNAIL_BADGE_GAP > width - safeMarginX - topStackBody.w
      : false
  const maxOffsetX = Math.max(0, width - safeMarginX * 2 - widestBody)
  // Clients crop the sides of the 16:9 still (see the safe-margin doc), so a
  // manual drag never pushes the stack past the horizontal safe margin.
  const offsetX = anchorRight
    ? Math.max(-maxOffsetX, Math.min(0, rawOffsetX))
    : Math.max(0, Math.min(maxOffsetX, rawOffsetX))
  // Notch filler: a top stack moves below it only when the two horizontal spans
  // (fillets included, plus the gap) meet. Bottom anchors never move.
  const stackLeftX = (anchorRight ? width - safeMarginX - widestBody : safeMarginX) + offsetX
  const notchFillerHit = fillerNotch !== null && !anchorBottom
    && stackLeftX < fillerNotch.left + fillerNotch.w + THUMBNAIL_BADGE_GAP
    && stackLeftX + widestBody > fillerNotch.left - THUMBNAIL_BADGE_GAP
  const notchShift = fillerNotch && notchFillerHit ? fillerNotch.h + THUMBNAIL_BADGE_GAP : 0
  // Framed chip: the chip is wherever the user put it, so the historical top-left rules do not apply.
  // An auto (unframed) top stack moves below the chip only when their boxes actually meet.
  const offsetYForHit = Math.max(0, rawOffsetY)
  const framedChipHit = fillerFramed && fillerRect !== null && !stackFrameBox && !anchorBottom
    && stackLeftX < fillerRect.left + fillerRect.w + THUMBNAIL_BADGE_GAP
    && stackLeftX + widestBody > fillerRect.left - THUMBNAIL_BADGE_GAP
    && safeMarginY + offsetYForHit < fillerRect.top + fillerRect.h + THUMBNAIL_BADGE_GAP
    && safeMarginY + offsetYForHit + stackH > fillerRect.top - THUMBNAIL_BADGE_GAP
  const framedChipShift = framedChipHit && fillerRect ? Math.max(0, fillerRect.top + fillerRect.h + THUMBNAIL_BADGE_GAP - safeMarginY) : 0
  const bannerShift = stackFrameBox ? 0 : fillerFramed ? framedChipShift : fillerBanner && !anchorBottom
    ? fillerStyle === "strip"
      ? fillerBanner.h + THUMBNAIL_BADGE_GAP
      : anchor === "tl" || trCollides
        ? thumbnailFillerBannerHeight(width) + THUMBNAIL_BADGE_GAP
        : 0
    : notchShift
  // A shifted top stack starts below the chip, so its downward range loses
  // exactly that inset; every other anchor keeps the historical range.
  const maxOffsetY = Math.max(0, height - safeMarginY * 2 - stackH - bannerShift)
  const offsetY = anchorBottom
    ? Math.max(-(maxOffsetY + safeMarginY), Math.min(safeMarginY, rawOffsetY))
    : Math.max(-safeMarginY, Math.min(maxOffsetY + safeMarginY, rawOffsetY))
  let cursorTop = stackFrameBox
    ? Math.round(stackFrameBox.top + (stackFrameBox.h - stackH) / 2)
    : (anchorBottom ? height - safeMarginY - stackH : safeMarginY + bannerShift) + offsetY
  // An explicit frame owns the position: it may reach the canvas edges (no safe margin).
  const stackFrameLeft = stackFrameBox
    ? Math.max(0, Math.min(width - widestBody, Math.round(stackFrameBox.left + (stackFrameBox.w - widestBody) / 2)))
    : 0
  let unionLeft = Number.POSITIVE_INFINITY
  let unionTop = Number.POSITIVE_INFINITY
  let unionRight = 0
  let unionBottom = 0
  for (let i = 0; i < stack.length; i++) {
    const badge = stack[i]!
    const body = stackBodies[i]!
    const bodyLeft = stackFrameBox
      ? Math.round(stackFrameLeft + (widestBody - body.w) / 2)
      : (anchorRight ? width - safeMarginX - body.w : safeMarginX) + offsetX
    const canvas = badgeCanvasForBody(bodyLeft, cursorTop, badge)
    let layerPng = badge.png
    if (votePolarityAware && badge === voteBadge) {
      // The light re-render must keep this canvas/position: it is only used
      // when its bitmap has exactly the same size as the dark one (glass dims
      // never depend on polarity; the other styles are checked here).
      const stats = await computeRegionStats(base, bodyLeft, cursorTop, body.w, body.h, { width, height })
      if (stats && stats.mean / 255 > TOP_LIGHT_LUMINANCE) {
        const light0 = await fitVote(await renderNeutralVote(true))
        const light = light0 && stackScalePct !== 100 ? await scaleThumbnailBadge(light0, stackScalePct) : light0
        if (light && (voteIsGlass || (light.w === badge.w && light.h === badge.h))) layerPng = light.png
      }
    }
    const layer = { input: layerPng, left: Math.round(canvas.left), top: Math.round(canvas.top) }
    if (voteIsGlass && badge === voteBadge) glassLayers.add(layer)
    composites.push(layer)
    unionLeft = Math.min(unionLeft, bodyLeft)
    unionTop = Math.min(unionTop, cursorTop)
    unionRight = Math.max(unionRight, bodyLeft + body.w)
    unionBottom = Math.max(unionBottom, cursorTop + body.h)
    cursorTop += body.h + stackGap
  }
  if (notchBadge) {
    // Notch vote: snaps to the NEAREST of bottom / right / left edge, judged on
    // where the corner anchor + manual offsets would put the plain plate (ties
    // prefer bottom, then right). Body is flush with that edge; the concave
    // fillets (`reach`) stay inside the canvas; the free axis is clamped so the
    // tips never leave it. tl/tr by default land on a side edge, bl/br on the
    // bottom.
    const body0 = badgeBody(notchBadge)
    // Violet frame (stack frame): the frame owns size and position, as for the
    // corner stack: the plate is contained into the frame box and its CENTRE
    // is what picks the edge and slides along it.
    // The RAW frame box is used (not the safe-margin clamp of the corner stack):
    // clamping crops a frame that hugs an edge, which is exactly where a notch
    // lives, and would shrink the plate while dragging.
    const nFrame = stackFrame ? frameToPx(stackFrame, width, height) : null
    const frameK = nFrame
      ? containScale(body0.w, body0.h, nFrame.w, nFrame.h, STACK_FRAME_MAX_UPSCALE)
      : 1
    const bw0 = body0.w * frameK
    const bh0 = body0.h * frameK
    const vx = nFrame
      ? nFrame.left + (nFrame.w - bw0) / 2
      : (anchorRight ? width - safeMarginX - bw0 : safeMarginX) + rawOffsetX
    const vy = nFrame
      ? nFrame.top + (nFrame.h - bh0) / 2
      : (anchorBottom ? height - safeMarginY - bh0 : safeMarginY) + rawOffsetY
    const dBottom = height - (vy + bh0)
    const dRight = width - (vx + bw0)
    const dLeft = vx
    const edge: NotchEdge = dBottom <= dRight && dBottom <= dLeft ? "bottom" : dRight <= dLeft ? "right" : "left"
    const buildNotch = async (light: boolean): Promise<ThumbnailBadge> => {
      const b = !light && edge === "bottom" ? notchBadge! : await fitVote((brandNotchVote ? await brandNotchVote(light, edge) : null) ?? await renderNeutralVote(light, edge))
      // Contained scale can overshoot the canvas (fillets add height on the sides): fit again.
      return frameK !== 1 ? fitBadgeToCanvas(await scaleThumbnailBadge(b, frameK * 100), width, height) : b
    }
    const nb = await buildNotch(false)
    const body = badgeBody(nb)
    // Shadow pad (scaled): bottom → bleed.y, side → canvas.w - body.w.
    const padS = edge === "bottom" ? body.y : nb.w - body.w
    const reach = edge === "bottom" ? Math.max(0, body.x - padS) : Math.max(0, body.y - padS)
    let nbLeft: number
    let nbTop: number
    if (edge === "bottom") {
      nbTop = height - body.h
      nbLeft = Math.max(reach, Math.min(width - reach - body.w, nFrame ? vx : vx + (anchorRight ? -reach : reach)))
    } else {
      nbLeft = edge === "right" ? width - body.w : 0
      nbTop = Math.max(reach, Math.min(height - reach - body.h, vy))
    }
    let nbPng = nb.png
    const stats = await computeRegionStats(base, nbLeft, nbTop, body.w, body.h, { width, height })
    if (stats && stats.mean / 255 > TOP_LIGHT_LUMINANCE) {
      const light = await buildNotch(true)
      if (light.w === nb.w && light.h === nb.h) nbPng = light.png
    }
    const canvas = badgeCanvasForBody(nbLeft, nbTop, nb)
    composites.push({ input: nbPng, left: Math.round(canvas.left), top: Math.round(canvas.top) })
    notchRect = { left: nbLeft, top: nbTop, w: body.w, h: body.h }
  }
  const geometry = stack.length > 0
    ? { left: unionLeft, top: unionTop, w: unionRight - unionLeft, h: unionBottom - unionTop }
    : notchRect ?? { left: 0, top: 0, w: 0, h: 0 }
  if (voteBadge || notchBadge) rendered.vote = true
  if (customBadge) rendered.custom = true

  let png = base
  if (composites.length) {
    const pipeline = sharp(base)
    if (glassLayers.size > 0) await insertFrostedGlassUnderlays(pipeline, composites, glassLayers, width, height)
    png = await pipeline.composite(composites).png().toBuffer()
  }
  return { png, w: width, h: height, rendered, voteSource, stillSource, geometry, ...(fillerRect ? { fillerGeometry: fillerRect } : {}), stackFramed: stackFrameBox !== null && (stack.length > 0 || notchBadge !== null), fillerFramed }
}
