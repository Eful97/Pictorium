import sharp from "sharp"
import type { PosterFitResult } from "@/lib/poster-fit-score"
// Batch B: import shared utilities from image-utils.ts (single source of truth)
import { STD_W, STD_H, LAND_W, LAND_H, clamp, luma, type RgbData, sliceRgb } from "@/lib/image-utils"
import type { PosterShape } from "@/lib/types"

export interface PosterBufferEntry {
  readonly posterPath: string
  readonly posterBuffer: Buffer
  readonly voteAverage: number
  readonly width: number
  readonly height: number
}

export interface RankedFitResult {
  readonly posterPath: string
  readonly score: number
  adjustedScore: number
  readonly textPenalty: number
  readonly logoZoneScore: number
  readonly colorConflictPenalty: number
  readonly qualityScore: number
  readonly metrics: {
    readonly cleanliness: number
    readonly contrast: number
    readonly detailPenalty: number
    readonly badgeReadability: number
  }
  readonly reasons: readonly string[]
}

interface FitAdjustmentInput {
  readonly ranked: readonly PosterFitResult[]
  readonly posterEntries: readonly PosterBufferEntry[]
  readonly shape?: PosterShape
}

const TEXT_PENALTY_CANDIDATES = 6
export const MIN_ACCEPTED_FIT_SCORE = 0.45

function posterQualityScore(voteAverage: number, width: number, height: number, shape?: PosterShape): number {
  const tmdbVote = clamp((voteAverage - 2) / 8, 0, 1)
  const idealAspect = shape === "landscape" ? LAND_W / LAND_H : 2 / 3
  const aspect = width > 0 && height > 0 ? width / height : idealAspect
  const aspectDiff = Math.abs(aspect - idealAspect)
  const aspectRatioScore = clamp(1 - aspectDiff / 0.3, 0, 1)
  const pixels = width * height
  const resolutionScore = pixels >= 500_000 ? 1 : pixels >= 200_000 ? 0.7 : pixels >= 100_000 ? 0.4 : 0.15
  return tmdbVote * 0.50 + aspectRatioScore * 0.30 + resolutionScore * 0.20
}

function computeTextPenaltyRgb(rgb: RgbData): number {
  const { data, width: w, height: h } = rgb
  const totalPixels = w * h
  if (totalPixels === 0) return 0

  let sum = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 3
      sum += luma(data[idx], data[idx + 1], data[idx + 2])
    }
  }
  const mean = sum / totalPixels

  let sqSum = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 3
      const d = luma(data[idx], data[idx + 1], data[idx + 2]) - mean
      sqSum += d * d
    }
  }
  const stdDev = Math.sqrt(sqSum / totalPixels)

  let edgeSum = 0
  let edgeCount = 0
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const idx = (y * w + x) * 3
      const cur = luma(data[idx], data[idx + 1], data[idx + 2])
      const right = luma(data[idx + 3], data[idx + 4], data[idx + 5])
      const bottomIdx = ((y + 1) * w + x) * 3
      const bottom = luma(data[bottomIdx], data[bottomIdx + 1], data[bottomIdx + 2])
      edgeSum += Math.abs(cur - right) + Math.abs(cur - bottom)
      edgeCount += 2
    }
  }
  const edgeAvg = edgeCount > 0 ? edgeSum / edgeCount : 0

  let hPatternSum = 0
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 2; x++) {
      const idx1 = (y * w + x) * 3
      const idx2 = (y * w + x + 1) * 3
      const idx3 = (y * w + x + 2) * 3
      const d1 = Math.abs(luma(data[idx1], data[idx1 + 1], data[idx1 + 2]) - luma(data[idx2], data[idx2 + 1], data[idx2 + 2]))
      const d2 = Math.abs(luma(data[idx2], data[idx2 + 1], data[idx2 + 2]) - luma(data[idx3], data[idx3 + 1], data[idx3 + 2]))
      if (d1 < 5 && d2 < 5) hPatternSum++
    }
  }
  const hPatternRatio = hPatternSum / Math.max(1, h * (w - 2))

  // Alternating bright/dark lines detection for credits
  let alternatingLines = 0
  let totalLines = 0
  const sampleStep = 4

  for (let y = 0; y < h - 4; y += sampleStep) {
    totalLines++
    let brightCount = 0
    let darkCount = 0
    let sampled = 0
    for (let x = 0; x < w; x += 4) {
      const idx = y * w * 3 + x * 3
      const lum = luma(data[idx], data[idx + 1], data[idx + 2])
      if (lum > 180) brightCount++
      if (lum < 60) darkCount++
      sampled++
    }
    const nextY = y + sampleStep
    if (nextY < h) {
      let nextBright = 0
      let nextDark = 0
      for (let x = 0; x < w; x += 4) {
        const idx = nextY * w * 3 + x * 3
        const lum = luma(data[idx], data[idx + 1], data[idx + 2])
        if (lum > 180) nextBright++
        if (lum < 60) nextDark++
      }
      // La soglia è rapportata ai CAMPIONI (un pixel ogni 4), non a `w`:
      // confrontata con `w * 0.3` una riga campionata a 1/4 non poteva mai
      // superarla (~0.25w al massimo), quindi questo rilevatore non scattava.
      const minCount = sampled * 0.3
      if ((brightCount > minCount && nextDark > minCount) || (darkCount > minCount && nextBright > minCount)) {
        alternatingLines++
      }
    }
  }

  const alternationRatio = alternatingLines / Math.max(1, totalLines)
  const textLineScore = clamp((alternationRatio - 0.1) * 3, 0, 1)

  const densityScore = clamp(stdDev / 70, 0, 1)
  const edgeScore = clamp(edgeAvg / 50, 0, 1)
  const patternScore = clamp(hPatternRatio * 3, 0, 1)

  const textPenalty = clamp(
    densityScore * 0.25 +
    edgeScore * 0.25 +
    patternScore * 0.20 +
    textLineScore * 0.30,
    0, 1,
  )
  if (textPenalty < 0.35) return 0
  return clamp((textPenalty - 0.35) / 0.65, 0, 1)
}

/** Fallback decode-and-slice, usato solo quando il poster raw non è disponibile
 *  (es. path di timeout del best-fit). Dimensioni e striscia seguono il formato. */
async function computeTextPenalty(posterBuffer: Buffer, shape?: PosterShape): Promise<number> {
  const canvasW = shape === "landscape" ? LAND_W : STD_W
  const canvasH = shape === "landscape" ? LAND_H : STD_H
  const cropY = Math.round(canvasH * 0.55)
  const cropH = Math.round(canvasH * 0.33)
  const cropX = Math.round(canvasW * 0.10)
  const cropW = Math.round(canvasW * 0.80)

  if (cropW <= 0 || cropH <= 0) return 0

  const { data, info } = await sharp(posterBuffer)
    .resize(canvasW, canvasH, { fit: "fill" })
    .extract({ left: cropX, top: cropY, width: cropW, height: cropH })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  return computeTextPenaltyRgb({ data, width: info.width, height: info.height })
}

/** Text penalty sulla zona logo, calcolata dal poster raw già decodificato
 *  (decode-once): nessun ri-decode sharp. La regione è il box logo ± pad:
 *  il testo che collide con il logo è quello che conta, non una striscia
 *  globale fissa. Senza `zone` (path timeout senza context) ripiega sulla
 *  striscia titolo storica, dimensionata sul formato. */
const TEXT_PENALTY_PAD = 24

function computeTextPenaltyFromRaw(raw: RgbData, zone?: { left: number; top: number; width: number; height: number }, shape?: PosterShape): number {
  if (zone) {
    const region = sliceRgb(
      raw,
      zone.left - TEXT_PENALTY_PAD,
      zone.top - TEXT_PENALTY_PAD,
      zone.width + TEXT_PENALTY_PAD * 2,
      zone.height + TEXT_PENALTY_PAD * 2,
    )
    return region ? computeTextPenaltyRgb(region) : 0
  }
  const canvasW = shape === "landscape" ? LAND_W : STD_W
  const canvasH = shape === "landscape" ? LAND_H : STD_H
  const cropX = Math.round(canvasW * 0.10)
  const cropY = Math.round(canvasH * 0.55)
  const cropW = Math.round(canvasW * 0.80)
  const cropH = Math.round(canvasH * 0.33)
  const region = sliceRgb(raw, cropX, cropY, cropW, cropH)
  return region ? computeTextPenaltyRgb(region) : 0
}

function toRankedFitResult(
  result: PosterFitResult,
  adjustedScore: number,
  textPenalty: number,
  logoZoneScore: number,
  colorConflictPenalty: number,
  qualityScore: number,
): RankedFitResult {
  return {
    posterPath: result.posterPath ?? "",
    score: result.score,
    adjustedScore,
    textPenalty,
    logoZoneScore,
    colorConflictPenalty,
    qualityScore,
    metrics: result.metrics,
    reasons: result.reasons,
  }
}

function computeLogoZoneScore(result: PosterFitResult): number {
  const lowDetailScore = 1 - result.metrics.detailPenalty
  return clamp(
    result.metrics.contrast * 0.45 +
    result.metrics.cleanliness * 0.30 +
    lowDetailScore * 0.25,
    0,
    1,
  )
}

function computeColorConflictPenalty(result: PosterFitResult): number {
  return result.reasons.includes("Colore logo simile allo sfondo") ? 0.12 : 0
}

export function selectAcceptedPosterPath(ranked: readonly RankedFitResult[], fallbackPath: string | null): string | null {
  const best = ranked[0]
  if (!best?.posterPath) return fallbackPath
  if (best.adjustedScore < MIN_ACCEPTED_FIT_SCORE) return fallbackPath
  return best.posterPath
}

export async function adjustFitResults(input: FitAdjustmentInput): Promise<RankedFitResult[]> {
  if (input.ranked.length === 0) return []
  const shape = input.shape

  const topCandidates = input.ranked.slice(0, TEXT_PENALTY_CANDIDATES)
  const withPenalty: RankedFitResult[] = await Promise.all(
    topCandidates.map(async (result) => {
      const posterEntry = input.posterEntries.find((p) => p.posterPath === result.posterPath)
      const logoZoneScore = computeLogoZoneScore(result)
      const colorConflictPenalty = computeColorConflictPenalty(result)
      if (!posterEntry) {
        const adjustedScore = result.score + logoZoneScore * 0.08 - colorConflictPenalty
        return toRankedFitResult(result, adjustedScore, 0, logoZoneScore, colorConflictPenalty, 0)
      }
      const textPenalty = result.posterRaw
        ? computeTextPenaltyFromRaw(result.posterRaw, result.logoZone, shape)
        : await computeTextPenalty(posterEntry.posterBuffer, shape).catch(() => 0)
      const tmdbQualityBonus = clamp((posterEntry.voteAverage - 4) / 6, 0, 1) * 0.04
      const qualityScore = posterQualityScore(posterEntry.voteAverage, posterEntry.width, posterEntry.height, shape)
      const adjustedScore =
        result.score * (1 - textPenalty * 0.38) +
        logoZoneScore * 0.08 +
        tmdbQualityBonus +
        qualityScore * 0.06 -
        colorConflictPenalty
      return toRankedFitResult(result, adjustedScore, textPenalty, logoZoneScore, colorConflictPenalty, qualityScore)
    }),
  )

  const remaining = input.ranked.slice(TEXT_PENALTY_CANDIDATES).map((result) => {
    const logoZoneScore = computeLogoZoneScore(result)
    const colorConflictPenalty = computeColorConflictPenalty(result)
    const adjustedScore = result.score + logoZoneScore * 0.08 - colorConflictPenalty
    return toRankedFitResult(result, adjustedScore, 0, logoZoneScore, colorConflictPenalty, 0)
  })

  const allResults = [...withPenalty, ...remaining]
  allResults.sort((a, b) => b.adjustedScore - a.adjustedScore)

  if (allResults.length >= 2) {
    const diff = allResults[0].adjustedScore - allResults[1].adjustedScore
    if (diff < 0.08) {
      for (const entry of allResults) {
        const posterEntry = input.posterEntries.find((p) => p.posterPath === entry.posterPath)
        if (!posterEntry) continue
        const extraBonus = clamp((posterEntry.voteAverage - 4) / 6, 0, 1) * 0.06
        const textBoost = entry.textPenalty * 0.10
        entry.adjustedScore = entry.adjustedScore + extraBonus - textBoost
      }
      allResults.sort((a, b) => b.adjustedScore - a.adjustedScore)
    }
  }

  return allResults
}
