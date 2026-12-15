import { GENRE_FALLBACK } from "./badges"
import { extractSceneTint, topBandMeanRGB, bottomBandMeanRGB, effectiveTopBackgroundLuminance, effectiveBottomBackgroundLuminance, adaptiveAccentHexForBand } from "./poster-render-helpers"
import { normalizeAutomaticAccentHex } from "./accent-color"
import { isNotchSeparateRatingsStyle, type SeparateBottomVariant } from "./badge-styles"
import { genreBadgeConsumesAccent, topBadgeConsumesAccent } from "./badge-layout"
import type { GenerationInput } from "./poster-generation-input"
import type { TopBadge } from "./poster-top-badge-select"


type BadgeAccentsArgs = {
  hasGenreBadge: GenerationInput["badgesEnabled"]
  isFresh: boolean
  isCard: boolean
  badgeStyle: GenerationInput["badgeStyle"]
  badgesEnabled: GenerationInput["badgesEnabled"]
  bottomVariant: SeparateBottomVariant | null
  rankingBadgeStyle: GenerationInput["rankingBadgeStyle"]
  extraBadgeStyle: GenerationInput["extraBadgeStyle"]
  rankingBadgeAccent: boolean
  topBadge: TopBadge | null
  showComingSoon: boolean
  accentOverride: GenerationInput["accentOverride"]
  posterBuf: Buffer
  genreName: GenerationInput["genreName"]
  analysisKey: GenerationInput["analysisKey"]
  blurEnabled: GenerationInput["blurEnabled"]
  topShade: number
  topShadeHeight: number
  blurDarkness: GenerationInput["blurDarkness"]
  CW: number
  CH: number
}

// Estratto da poster-service.ts (righe 496-574): accent/tinta di scena. Sequenza invariata:
// extractSceneTint, poi Promise.all delle due bande, poi gli accenti derivati.
export async function resolveBadgeAccents({
  hasGenreBadge, isFresh, isCard, badgeStyle, badgesEnabled, bottomVariant, rankingBadgeStyle, extraBadgeStyle,
  rankingBadgeAccent, topBadge, showComingSoon, accentOverride, posterBuf, genreName, analysisKey, blurEnabled,
  topShade, topShadeHeight, blurDarkness, CW, CH,
}: BadgeAccentsArgs) {
  const genrePaintsAccent = hasGenreBadge && !isFresh && !isCard && genreBadgeConsumesAccent(badgeStyle)
  const cardGenrePaints = isCard && badgesEnabled !== false && genreBadgeConsumesAccent(badgeStyle)
  // Gradino dei rating separati: crema/inchiostro/sfumato si tingono con la
  // scena come la notch genere (vetro no) — stessa banda bassa adattiva.
  const stepPaintsAccent = !!bottomVariant && !isFresh && !isCard && isNotchSeparateRatingsStyle(bottomVariant) && genreBadgeConsumesAccent(bottomVariant)
  const topPaintsAccent = topBadgeConsumesAccent({
    topBadgeType: topBadge?.type ?? null,
    rankingBadgeStyle,
    extraBadgeStyle,
    rankingBadgeAccent,
  })
  const needsSceneTint =
    (blurEnabled && !accentOverride?.genreColor) ||
    (genrePaintsAccent && !accentOverride?.genreColor) ||
    (stepPaintsAccent && !accentOverride?.genreColor) ||
    (cardGenrePaints && !accentOverride?.genreColor) ||
    (!!topBadge && !showComingSoon && topPaintsAccent && !accentOverride?.rankColor)
  const sceneTintHex = needsSceneTint
    ? await extractSceneTint(posterBuf, genreName, analysisKey ? `${analysisKey}:${genreName ?? "x"}` : null)
    : null

  // Automatic badge accent: per-band adaptive on the extracted scene tint
  // (same hue/saturation, L in [0.24, 0.60], renderer text 4.5:1 first, 3:1
  // background separation second, deterministic best-effort when infeasible).
  // Each band samples the EFFECTIVE canvas the route already fitted
  // (portrait STD_W × STD_H, landscape LAND_W × LAND_H — near-identity
  // resize, no new fetch, at most one small cached crop decode per band per
  // title): top 8% strip veiled by the black top-shade edge alpha
  // (0.75·topShade/100; topShade = 0 or topShadeHeight = 0 = no veil) for rank/extra, bottom 8%
  // strip veiled by blurDarkness ONLY when the bottom blur is actually
  // enabled for genre. Two-band approximation, NOT per-badge pixel-exact:
  // explicit offsets can move a badge outside its band (anchor-nearest still
  // applies); vignette/pre-release/side scrims are not modeled
  // (conservative). Manual `ac=` overrides bypass adaptation byte-identically;
  // without extraction the genre/gray fallbacks keep the legacy fixed 5/12
  // normalization byte-identically (every GENRE_FALLBACK entry, Comedy
  // included); without a band sample the extracted tint does too. Blur keeps
  // the natural tint (never the adapted badge). Fresh/Card chrome is
  // suppressed below (`!isFresh && !isCard` gates) so their fixed looks are
  // untouched — only a standard automatic colored extra reused inside
  // Fresh/Card adapts through this shared path. Provider-glass/neutral fixed
  // palettes never pass through here.
  const needsTopAdaptive = !!topBadge && !showComingSoon && topPaintsAccent && !accentOverride?.rankColor && !!sceneTintHex
  const needsBottomAdaptive = (genrePaintsAccent || stepPaintsAccent) && !accentOverride?.genreColor && !!sceneTintHex
  const [topBand, bottomBand] = await Promise.all([
    needsTopAdaptive
      ? topBandMeanRGB(posterBuf, {
          cacheKey: analysisKey ? `accent:${analysisKey}` : null,
          canvasW: CW,
          canvasH: CH,
        }).catch(() => null)
      : Promise.resolve(null),
    needsBottomAdaptive
      ? bottomBandMeanRGB(posterBuf, {
          cacheKey: analysisKey ? `accent:${analysisKey}` : null,
          canvasW: CW,
          canvasH: CH,
        }).catch(() => null)
      : Promise.resolve(null),
  ])
  const topBgLum = topBand ? effectiveTopBackgroundLuminance(topBand, topShade, topShadeHeight) : null
  const bottomBgLum = bottomBand ? effectiveBottomBackgroundLuminance(bottomBand, blurDarkness, blurEnabled) : null
  const accentColorGenre = accentOverride?.genreColor ?? adaptiveAccentHexForBand(sceneTintHex, GENRE_FALLBACK[genreName || ""] || "#555555", bottomBgLum)
  const accentColorRank = accentOverride?.rankColor ?? adaptiveAccentHexForBand(sceneTintHex, "#555555", topBgLum)
  // Styles that ignore the accent keep the legacy stable value in the
  // STANDARD badge cache keys/renders below: no per-title tint means no new
  // cache color and no key churn when an extraction ran for another consumer
  // (e.g. the blur overlay). The rendered bitmaps are identical either way
  // (the builders ignore the accent for these styles). Presets, the Card
  // main badge and consuming styles keep the adaptive values above.
  const genreStdAccent = genrePaintsAccent
    ? accentColorGenre
    : (accentOverride?.genreColor ?? normalizeAutomaticAccentHex(GENRE_FALLBACK[genreName || ""] || "#555555"))
  const rankStdAccent = (!!topBadge && !showComingSoon && topPaintsAccent)
    ? accentColorRank
    : (accentOverride?.rankColor ?? normalizeAutomaticAccentHex("#555555"))

  // Override esplicito `ac=` vince sempre; poi tinta di scena; rete di sicurezza: fallback genere
  const blurTintHex = accentOverride?.genreColor ?? sceneTintHex ?? (GENRE_FALLBACK[genreName || ""] || "#555555")

  return {
    genrePaintsAccent, cardGenrePaints, stepPaintsAccent, topPaintsAccent, sceneTintHex, topBand, bottomBand,
    accentColorGenre, genreStdAccent, rankStdAccent, blurTintHex,
  }
}

