import { escSvg, estimateTextWidth, fontFamilyFor } from "./core"
import { TOP_SHADOW_PAD, bareInkShadow } from "./primitives"

/** Name font size on the 380 grid. */
export const LAUREL_BASE_FS = 21
/** Qualifier line ("Winner", "Nominee") relative to the award name. */
export const LAUREL_QUALIFIER_FS_FACTOR = 0.62
/** Widest wreath, so it stays clear of the corner logo and the quality column. */
export const LAUREL_MAX_W_FACTOR = 0.58

const TRACKING_EM = 0.06
const LEAVES = 7

const r2 = (n: number) => Math.round(n * 100) / 100

/** One branch of paired leaves; `side` -1 = left, 1 = right (mirrored). */
function branch(side: 1 | -1, originX: number, cy: number, R: number): string {
  let out = ""
  for (let i = 0; i < LEAVES; i++) {
    const a = ((62 - i * 20) * Math.PI) / 180
    const x = originX + side * R * 0.75 * Math.cos(a)
    const y = cy + R * Math.sin(a)
    const deg = (Math.atan2(-Math.cos(a), side * 0.75 * Math.sin(a)) * 180) / Math.PI
    const len = R * (0.21 - i * 0.011)
    for (const tilt of [-34, 34]) {
      out += `<ellipse cx="${r2(len)}" cy="0" rx="${r2(len)}" ry="${r2(len * 0.38)}" transform="translate(${r2(x)} ${r2(y)}) rotate(${r2(deg + tilt)})"/>`
    }
  }
  return out
}

/**
 * What the localized badge text says besides the award name ("Winner",
 * "Nominee"), or "" when the text is the name alone.
 */
export function awardQualifier(label: string, name: string): string {
  const main = name.trim()
  return main && label.includes(main) ? label.replace(main, "").replace(/\s+/g, " ").trim() : ""
}

/**
 * Award laurel (`awardstyle=laurel`): the award name between two laurel
 * branches, no plate. `label` is the localized badge text and `name` the
 * localized award name inside it: whatever is left ("Winner", "Nominee")
 * becomes the small line above, so a nominee never reads as a winner.
 * Always Oswald (part of the style), Hebrew/Arabic fall back to Rubik.
 */
export function buildAwardLaurelSvg(label: string, name: string, pw: number, topLight = false) {
  const main = name.trim().toLocaleUpperCase()
  const full = label.trim().toLocaleUpperCase()
  const qualifier = awardQualifier(full, main)
  const lineW = (text: string, fs: number) =>
    estimateTextWidth(text, fs, "oswald") + fs * TRACKING_EM * Math.max(0, [...text].length - 1)

  const R = (31 * pw) / 380
  const branchW = R * 0.75
  const gap = R * 0.04
  const maxTextW = pw * LAUREL_MAX_W_FACTOR - (branchW + gap) * 2
  const baseFs = (LAUREL_BASE_FS * pw) / 380
  const fit = (text: string, fs: number) => Math.max(1, r2(Math.min(fs, (fs * maxTextW) / Math.max(1, lineW(text, fs)))))
  const mainFs = fit(main, baseFs)
  const qualFs = qualifier ? fit(qualifier, baseFs * LAUREL_QUALIFIER_FS_FACTOR) : 0
  const textW = Math.max(lineW(main, mainFs), qualifier ? lineW(qualifier, qualFs) : 0)

  const topMargin = Math.round((10 * pw) / 380)
  const bodyW = Math.ceil(textW + (branchW + gap) * 2)
  const bodyH = Math.ceil(topMargin + R * 2.1)
  const w = bodyW + TOP_SHADOW_PAD * 2
  const h = bodyH + TOP_SHADOW_PAD
  const cx = w / 2
  const cy = topMargin + R * 1.05
  const ink = topLight ? "#241C15" : "#F4EFE6"
  const leaf = topLight ? "#6B4F2C" : "#E3D3B8"

  const text = (value: string, fs: number, y: number) =>
    `<text x="${r2(cx)}" y="${r2(y)}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(value, "oswald")}" font-weight="600" font-size="${fs}" textLength="${Math.max(1, Math.round(lineW(value, fs)))}" lengthAdjust="spacing" fill="${ink}">${escSvg(value)}</text>`
  const lines = qualifier
    ? text(qualifier, qualFs, cy - mainFs * 0.58) + text(main, mainFs, cy + qualFs * 0.62)
    : text(main, mainFs, cy)
  // The branch arc bulges outwards: its origin sits on the text side.
  const originDx = textW / 2 + gap
  const branches = branch(-1, cx - originDx, cy, R) + branch(1, cx + originDx, cy, R)

  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${bareInkShadow("als")}</defs><g${topLight ? "" : ` filter="url(#als)"`}><g fill="${leaf}">${branches}</g>${lines}</g></svg>`,
    w,
    h,
    bleed: { x: TOP_SHADOW_PAD, y: 0, w: bodyW, h: bodyH },
  }
}
