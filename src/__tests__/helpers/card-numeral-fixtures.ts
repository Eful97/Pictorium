import sharp from "sharp"
import { expect } from "vitest"
import type { CardLayoutInput } from "@/lib/card-layout"
import type { CardSkin } from "@/lib/card-layout-skins"
import { LAND_H, LAND_W } from "@/lib/constants"
import { STD_H, STD_W } from "@/lib/image-utils"

// Shared fixtures for the card numeral render suites (poster-card-numeral*.test.ts),
// split across files so Vitest shards can balance the heavy raster scans.

export const SKINS: CardSkin[] = ["provider-glass", "nuvio", "stremio"]
export const SHAPES = [
  { name: "poster" as const, w: STD_W, h: STD_H },
  { name: "landscape" as const, w: LAND_W, h: LAND_H },
] as const
export const ACCENT = "#E50914"
export const FOCUSED = [1, 4, 7, 10, 11, 20] as const

export async function solidPng(w: number, h: number): Promise<Buffer> {
  return sharp({
    create: { width: w, height: h, channels: 4, background: { r: 18, g: 28, b: 46, alpha: 1 } },
  })
    .png()
    .toBuffer()
}

export function baseInput(
  skin: CardSkin,
  shape: "poster" | "landscape",
  artwork: Buffer,
  rank: number | null,
): CardLayoutInput {
  return {
    skin,
    shape,
    width: shape === "poster" ? STD_W : LAND_W,
    height: shape === "poster" ? STD_H : LAND_H,
    artwork,
    displayedRank: rank,
    titleLogo: null,
    providerLogo: null,
    brandAccent: ACCENT,
    genreName: null,
    year: null,
    ratings: null,
  }
}

export async function rawPixels(png: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

export interface DiffBounds {
  count: number
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** Independent full-canvas strong-diff between two final posters (raw RGB, channel delta > 24). */
export function strongDiffBounds(
  a: { data: Buffer; width: number; height: number },
  b: { data: Buffer; width: number; height: number },
): DiffBounds {
  expect(a.width).toBe(b.width)
  expect(a.height).toBe(b.height)
  let count = 0
  let minX = a.width
  let maxX = -1
  let minY = a.height
  let maxY = -1
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const i = (y * a.width + x) * 4
      const hit =
        Math.max(
          Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0)),
          Math.abs((a.data[i + 1] ?? 0) - (b.data[i + 1] ?? 0)),
          Math.abs((a.data[i + 2] ?? 0) - (b.data[i + 2] ?? 0)),
        ) > 24
      if (hit) {
        count++
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  return { count, minX, maxX, minY, maxY }
}
