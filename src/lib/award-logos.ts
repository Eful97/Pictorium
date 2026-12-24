/**
 * Award logo badge: the bundled mark of a canonical award with its localized
 * text, on a dark plate (`awardstyle=logo`) or straight on the poster
 * (`awardstyle=logo-bare`).
 *
 * Server-only (fs/sharp). The artwork is rasterized on a transparent
 * background and embedded as PNG, like the network marks. Missing/unreadable
 * asset → `null`, so the caller falls back to the textual extra badge (never
 * a 500).
 */
import fs from "fs"
import path from "path"
import { createLogger } from "@/lib/logger"
import { AWARD_LOGO_FILES } from "./award-logo-files"
import {
  TOP_SHADOW_FILTER,
  TOP_SHADOW_PAD,
  awardQualifier,
  bareInkShadow,
  buildAwardLaurelSvg,
  escSvg,
  estimateTextWidth,
  fontFamilyFor,
  normalizeBadgeFont,
} from "./badge-svg-shared"
import type { BadgeFont } from "./badge-styles"
import type { AwardBadgeKey } from "./badge-labels"
import { renderSVG } from "./svg-badge"

const log = createLogger("award-logos")

const AWARDS_DIR = path.join(process.cwd(), "public", "awards")

/** Plate: flat dark, polarity independent, so its inks never change. */
const AWARD_PLATE_BG = "rgba(20,21,25,0.90)"
const AWARD_PLATE_STROKE = "rgba(255,255,255,0.16)"
const AWARD_GOLD = "#D9B65C"
/** Without a plate the mark follows the band: bright gold or dark bronze. */
const AWARD_BARE_GOLD = "#E6C46A"
const AWARD_BARE_GOLD_LIGHT_BAND = "#7A5A1E"

/** Visible body height at pw = 500. */
export const AWARD_PLATE_H = 60
/** Widest body, so it stays clear of the corner logo and the quality column. */
export const AWARD_LOGO_MAX_W_FACTOR = 0.58
/** Floor of the scale (small canvases): keeps the text readable. */
const AWARD_MIN_SCALE = 0.6

const iconMemo = new Map<string, Promise<{ png: Buffer; w: number; h: number } | null>>()
const ICON_MEMO_MAX = 64

/**
 * Rasterized icon (transparent PNG, original gold or `tint`) memoized per
 * (award, target pixel size, tint). Assets are static: no TTL needed.
 */
function loadAwardIcon(key: AwardBadgeKey, maxW: number, maxH: number, tint?: string): Promise<{ png: Buffer; w: number; h: number } | null> {
  const memoKey = `${key}:${maxW}:${maxH}:${tint ?? ""}`
  const memo = iconMemo.get(memoKey)
  if (memo) return memo
  const p = loadAwardIconUncached(key, maxW, maxH, tint)
  p.catch(() => { if (iconMemo.get(memoKey) === p) iconMemo.delete(memoKey) })
  if (iconMemo.size >= ICON_MEMO_MAX) iconMemo.delete(iconMemo.keys().next().value!)
  iconMemo.set(memoKey, p)
  return p
}

async function loadAwardIconUncached(key: AwardBadgeKey, maxW: number, maxH: number, tint?: string): Promise<{ png: Buffer; w: number; h: number } | null> {
  const filename = AWARD_LOGO_FILES[key]
  if (!filename) return null
  const filePath = path.join(AWARDS_DIR, filename)
  if (!fs.existsSync(filePath)) return null
  try {
    const sharp = (await import("sharp")).default
    const svgBuffer = await fs.promises.readFile(filePath)
    // Render upscaled first (high density) so small marks stay sharp at the
    // target size; `inside` preserves the original aspect ratio.
    const { data, info } = await sharp(svgBuffer, { density: 600 })
      .resize(maxW * 3, maxH * 3, { fit: "inside", withoutEnlargement: false })
      .resize(maxW, maxH, { fit: "inside" })
      .png()
      .toBuffer({ resolveWithObject: true })
    if (!tint) return { png: data, w: info.width, h: info.height }
    const png = await sharp({ create: { width: info.width, height: info.height, channels: 4, background: tint } })
      .composite([{ input: data, blend: "dest-in" }])
      .png()
      .toBuffer()
    return { png, w: info.width, h: info.height }
  } catch (e) {
    log.warn("Award icon unavailable", { key, file: filename, error: String(e) })
    return null
  }
}

/** Laurel wreath around the award name (`awardstyle=laurel`). */
export async function renderAwardLaurelBadge(label: string, name: string, pw: number, topLight: boolean) {
  const { svg, w, h, bleed } = buildAwardLaurelSvg(label, name, pw, topLight)
  return { png: await renderSVG(svg, w), w, h, bleed }
}

export interface AwardLogoBadgeOptions {
  /**
   * Localized badge text ("Candidato Oscar"): whatever surrounds `caption`
   * tells a winner from a nominee. Absent = the award name alone.
   */
  readonly label?: string
  /**
   * Short LOCALIZED award name ("Oscar", "Venezia", …), same `awardShortName`
   * the textual badge uses — never an English literal here. Absent/empty falls
   * back to the canonical key.
   */
  readonly caption?: string
  /** Effective top-badge font (default `inter`). The bare variant is always Oswald. */
  readonly font?: BadgeFont
  /** `logo-bare`: no plate, mark above the text. */
  readonly bare?: boolean
  /** Light top band (bare variant only: the plate never polarizes). */
  readonly topLight?: boolean
}

/** One pinned line, shrunk to `maxW`. */
function awardLine(value: string, baseFs: number, font: BadgeFont, trackingEm: number, maxW: number) {
  const natural = estimateTextWidth(value, baseFs, font) + baseFs * trackingEm * Math.max(0, [...value].length - 1)
  const ratio = Math.min(1, maxW / Math.max(1, natural))
  const fs = Math.round(baseFs * ratio * 100) / 100
  const w = Math.max(1, Math.round(natural * ratio))
  return {
    fs,
    w,
    svg: (x: number, y: number, fill: string, weight: number) =>
      `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-family="${fontFamilyFor(value, font)}" font-weight="${weight}" font-size="${fs}" textLength="${w}" lengthAdjust="spacing" fill="${fill}">${escSvg(value)}</text>`,
  }
}

/**
 * Renders the award logo badge at `pw` (same reference width as the other
 * top badges). Plate: mark on the left, qualifier above the award name on the
 * right. Bare: larger mark with the whole text on one line below. The bitmap
 * carries `TOP_SHADOW_PAD` on every side, like the pill. Returns null when the
 * asset is missing so the caller keeps the textual extra badge.
 *
 * Every option is a render input the caller folds into its bitmap cache key.
 */
export async function renderAwardLogoBadge(
  key: AwardBadgeKey,
  pw: number,
  opts?: AwardLogoBadgeOptions,
): Promise<{ png: Buffer; w: number; h: number } | null> {
  const k = Math.max(pw / 500, AWARD_MIN_SCALE)
  const px = (n: number) => Math.round(n * k)
  const o = TOP_SHADOW_PAD
  const maxW = pw * AWARD_LOGO_MAX_W_FACTOR
  const name = (opts?.caption ?? "").trim() || key
  const label = (opts?.label ?? "").trim() || name
  const image = (icon: { png: Buffer; w: number; h: number }, x: number, y: number) =>
    `<image href="data:image/png;base64,${icon.png.toString("base64")}" x="${x}" y="${y}" width="${icon.w}" height="${icon.h}"/>`
  const finish = async (bodyW: number, bodyH: number, defs: string, body: string) => {
    const w = bodyW + o * 2
    const h = bodyH + o * 2
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${body}</svg>`
    return { png: await renderSVG(svg, w), w, h }
  }

  if (opts?.bare) {
    const light = !!opts.topLight
    const markH = px(64)
    const icon = await loadAwardIcon(key, px(96), markH, light ? AWARD_BARE_GOLD_LIGHT_BAND : AWARD_BARE_GOLD)
    if (!icon) return null
    const line = awardLine(label.toLocaleUpperCase(), 17 * k, "oswald", 0.15, maxW)
    const w = Math.max(icon.w, line.w)
    const textY = o + markH + px(17)
    const body = image(icon, o + Math.round((w - icon.w) / 2), o + Math.round((markH - icon.h) / 2)) +
      line.svg(o + w / 2, textY, light ? "#1D1710" : "#FFFFFF", 600)
    return finish(w, markH + px(28), bareInkShadow("alb"), light ? body : `<g filter="url(#alb)">${body}</g>`)
  }

  const font = normalizeBadgeFont(opts?.font)
  const h = px(AWARD_PLATE_H)
  const icon = await loadAwardIcon(key, px(62), px(44))
  if (!icon) return null
  const padL = px(18)
  const gap = px(13)
  const padR = px(22)
  const textMaxW = maxW - padL - icon.w - gap - padR
  const qualifier = awardQualifier(label, name)
  const nameLine = awardLine(name, (qualifier ? 24 : 26) * k, font, 0, textMaxW)
  const qualLine = qualifier ? awardLine(qualifier.toLocaleUpperCase(), 12.5 * k, font, 0.11, textMaxW) : null
  const textW = Math.max(nameLine.w, qualLine?.w ?? 0)
  const w = padL + icon.w + gap + textW + padR
  // Left-aligned lines, drawn from their centre (pinned width, any script).
  const textX = o + padL + icon.w + gap
  const body =
    `<rect x="${o}" y="${o}" width="${w}" height="${h}" rx="${px(18)}" fill="${AWARD_PLATE_BG}" stroke="${AWARD_PLATE_STROKE}" stroke-width="1.5" filter="url(#tds)"/>` +
    image(icon, o + padL, o + Math.round((h - icon.h) / 2)) +
    (qualLine ? qualLine.svg(textX + qualLine.w / 2, o + h * 0.3, AWARD_GOLD, 700) : "") +
    nameLine.svg(textX + nameLine.w / 2, o + h * (qualLine ? 0.64 : 0.5), "#FFFFFF", 700)
  return finish(w, h, TOP_SHADOW_FILTER, body)
}
