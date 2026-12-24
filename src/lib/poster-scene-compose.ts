import sharp from "sharp"
import { freshMetaRows } from "./fresh-layout"
import { isBottomSeparateRatingsStyle } from "./badge-styles"
import { composeFinalPoster } from "./poster-final-composite"
import type { GenerationInput } from "./poster-generation-input"
import { getPreReleaseDim } from "./poster-overlay-cache"
import { PRE_EFFECTS_DEFAULT } from "./pre-effects"
import { PRE_RELEASE_BLUR_SIGMA } from "./pre-release"
import { renderSceneLayout, type RawImage } from "./scene-layout"
import type { SceneLayout } from "./types"

export interface SceneComposeArgs {
  readonly layout: SceneLayout
  readonly topBadge: { type: "extra"; label: string } | { type: "rank"; rank: number; label: string; ribbonLabel?: string } | null
  readonly showComingSoon: boolean
  readonly comingSoonLabel: string
  readonly genreLabel: string | null
  readonly year: string | undefined
  readonly network: { readonly png: Buffer } | null
  readonly CW: number
  readonly CH: number
}

/** First score as a share of its scale (separate values are stored out of 10). */
function firstScoreShare(input: GenerationInput, kind: string | undefined): number | null {
  if (kind === "separate") return (input.separateRatings?.[0]?.value ?? 0) / 10
  if (kind === "rating") return (input.voteAverage ?? 0) / 10
  const custom = kind === "custom" ? input.ratings?.find((r) => Number.isFinite(r.value)) : undefined
  if (!custom) return null
  return custom.value / (custom.format === "percent" || custom.value > 10 ? 100 : 10)
}

async function greyscaleRaw({ data, info }: RawImage): Promise<RawImage> {
  const out = await sharp(data, { raw: info }).greyscale().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true })
  return { data: out.data, info: { width: out.info.width, height: out.info.height, channels: out.info.channels } }
}

/** Feeds a scene layout from the already resolved render input and encodes the poster. */
export async function composeScenePoster(input: GenerationInput, args: SceneComposeArgs): Promise<Buffer> {
  const { layout, topBadge, showComingSoon, CW, CH } = args
  const landscape = input.shape === "landscape"
  const badges = input.badgesEnabled !== false
  const style = input.separateRatingsStyle ?? "column"
  const rows = freshMetaRows({
    badgesEnabled: badges,
    badgeGenre: input.freshRawBadgeGenre ?? input.badgeGenre,
    badgeYear: input.freshRawBadgeYear ?? input.badgeYear,
    badgeRating: input.freshRawBadgeRating ?? input.badgeRating,
    separateRatingsEnabled: input.freshRawSeparateRatings ?? (input.separateRatings !== undefined),
    separateRatingsStyle: isBottomSeparateRatingsStyle(style) ? style : "column",
    customRatingsEnabled: input.ratings !== undefined,
    genreName: args.genreLabel,
    year: args.year,
    voteAverage: input.voteAverage,
    separateRatings: input.separateRatings,
    customRatings: input.ratings,
  })

  const fx = input.preEffects ?? PRE_EFFECTS_DEFAULT
  let artwork = input.posterBuf
  if (input.preRelease) {
    let img = sharp(artwork)
    if (showComingSoon && fx.gray) img = img.greyscale().toColourspace("srgb")
    if (showComingSoon && fx.blur) img = img.blur(PRE_RELEASE_BLUR_SIGMA)
    artwork = await img.composite([{ input: await getPreReleaseDim(CW, CH), top: 0, left: 0 }]).png({ compressionLevel: 1 }).toBuffer()
  }

  const isRank = topBadge?.type === "rank"
  const rendered = await renderSceneLayout({
    layout,
    artwork,
    width: CW,
    height: CH,
    landscape,
    titleLogo: input.hideLogo ? null : input.logoFetch,
    titleLogoSrc: input.logoSrc,
    network: args.network,
    rank: isRank
      ? {
          value: topBadge.rank,
          label: topBadge.label,
          trend: topBadge.rank === input.finalRank && topBadge.rank !== input.animeRankResult ? input.rankTrend ?? null : null,
        }
      : null,
    tag: topBadge?.type === "extra" ? topBadge.label : showComingSoon ? args.comingSoonLabel : null,
    rows,
    scoreShare: firstScoreShare(input, rows.find((r) => r.kind === "rating" || r.kind === "separate" || r.kind === "custom")?.kind),
    logos: {
      tier: badges && input.badgeQuality !== false ? input.quality?.toUpperCase() ?? null : null,
      formats: badges && input.badgeQuality !== false ? input.videoFormats ?? [] : [],
      age: badges ? input.ageLabel?.trim().toUpperCase() || null : null,
    },
    accent: input.accentOverride?.genreColor ?? null,
  })
  const scene = showComingSoon && fx.gray && fx.logo ? await greyscaleRaw(rendered) : rendered
  input.onNetworkGeometry?.(null)

  return composeFinalPoster({
    composites: [], CW, CH, isLandscape: landscape, isCard: true, cardPng: null, freshBaseBuf: scene.data, baseRaw: scene.info, freshBottomShadeLayer: null,
    seasonalTheme: input.seasonalTheme ?? null, seasonalFrameAfter: null, blurOverlay: null,
    // Already applied to the artwork above, so the text stays sharp.
    showComingSoon: false, comingSoonRibbonLayer: null, preEffects: fx,
    glassLayers: new Set(), glassBlurOverrides: new Map(),
    typeIcon: false, typeIconInlineAux: true, genreTypeIconInline: true, mediaType: input.mediaType, badgePw: CW,
    format: input.format, imageQuality: input.imageQuality,
  })
}
