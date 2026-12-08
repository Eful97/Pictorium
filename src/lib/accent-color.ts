import { GENRE_FALLBACK } from "./badges"
import { TOP_LIGHT_LUMINANCE } from "./constants"

export interface AccentResult { r: number; g: number; b: number }

/** sRGB linearization per componente [0,255] → [0,1] */
function linearize(c: number): number {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
}

/** Luminanza relativa sRGB (WCAG) */
export function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b)
}

/** Rapporto di contrasto WCAG tra due luminanze */
export function contrastRatio(l1: number, l2: number): number {
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

function apcaY(r: number, g: number, b: number): number {
  const y = 0.2126729 * (r / 255) ** 2.4 + 0.7151522 * (g / 255) ** 2.4 + 0.072175 * (b / 255) ** 2.4
  return y < 0.022 ? y + (0.022 - y) ** 1.414 : y
}
/** |Lc| APCA 0.0.98G-4g del testo su fondo (valore assoluto, 0..~108). */
export function apcaLc(txt: [number, number, number], bg: [number, number, number]): number {
  const t = apcaY(...txt), bb = apcaY(...bg)
  if (Math.abs(bb - t) < 0.0005) return 0
  if (bb > t) { const s = (bb ** 0.56 - t ** 0.57) * 1.14; return s < 0.1 ? 0 : (s - 0.027) * 100 }
  const s = (bb ** 0.65 - t ** 0.62) * 1.14; return s > -0.1 ? 0 : -(s + 0.027) * 100
}

/** Vantaggio in punti Lc concesso al primo candidato (testo chiaro):
 * preferenza visiva, non un claim di leggibilità. 0 = APCA puro. */
export const COLORED_BADGE_LIGHT_TEXT_LC_BIAS = 5

/**
 * Picks the text color for a flat accent background (colored genre,
 * ranking, extra and corner badges, Netflix ribbon tint, style swatches).
 * Prefers the light-text candidate (`dark`, default white — legacy param
 * name: the text color meant for dark backgrounds) using APCA (WCAG 3
 * draft, 0.0.98G-4g): the first candidate wins when its |Lc| plus a small
 * bias (COLORED_BADGE_LIGHT_TEXT_LC_BIAS) is >= the second candidate's
 * |Lc|; otherwise the higher-|Lc| candidate wins. The bias is a visual
 * preference for light text on colored fills, not a readability claim.
 * APCA uses its own linearization (exponent 2.4), NOT WCAG relative
 * luminance — do not reuse relativeLuminance here.
 * Param order and semantics are unchanged: the first candidate is always
 * the preferred one when readable, whichever custom colors callers pass.
 * Effective (alpha-blended on the background) contrast decides, never the
 * raw candidate values. Empty `hex` (unresolved accent) keeps the
 * historical `light` fallback. The former `#555555` special case is gone:
 * that gray is measured like any real background.
 * Background, tint and shadow treatment are untouched.
 */
export function textColorForBg(hex: string, dark: string = "#ffffff", light: string = "rgba(0,0,0,0.80)"): string {
  if (!hex) return light
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)

  const scored = [dark, light]
    .map((textColor) => {
      const [tr, tg, tb, ta] = parseColor(textColor)
      const effectiveR = ta < 1 ? Math.round(tr * ta + r * (1 - ta)) : tr
      const effectiveG = ta < 1 ? Math.round(tg * ta + g * (1 - ta)) : tg
      const effectiveB = ta < 1 ? Math.round(tb * ta + b * (1 - ta)) : tb
      const lc = apcaLc([effectiveR, effectiveG, effectiveB], [r, g, b])
      return { color: textColor, lc }
    })

  return scored[0].lc + COLORED_BADGE_LIGHT_TEXT_LC_BIAS >= scored[1].lc ? scored[0].color : scored[1].color
}

/**
 * True se l'hex è un giallo/ambra/arancio saturo che uccide la stella oro del
 * badge (gradiente #FCD34D → #F59E0B, hue ~40°): in quel caso la stella va
 * resa nel colore del testo invece che in oro. Zona hue [20, 70] con
 * saturazione HSL > 0.35 — sotto soglia (freddi, grigi, pastelli spenti)
 * l'oro resta.
 */
export function isWarmGoldAccent(hex: string | null | undefined): boolean {
  if (!hex || !hex.startsWith("#")) return false
  const [r, g, b] = parseColor(hex)
  const rn = r / 255, gn = g / 255, bn = b / 255
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn)
  const l = (max + min) / 2, d = max - min
  if (d === 0) return false
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  if (s < 0.35) return false
  const hue = fastHue(rn, gn, bn, d, max)
  return hue >= 20 && hue <= 70
}

/** Parsea "#rrggbb" o "rgba(r,g,b,a)" restituendo [r,g,b,alpha]. Hex: alpha=1 */
function parseColor(color: string): [number, number, number, number] {
  if (color.startsWith("#")) {
    const hex = color.slice(1)
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
        1,
      ]
    }
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
      1,
    ]
  }
  const match = color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/)
  if (match) {
    return [
      parseInt(match[1]),
      parseInt(match[2]),
      parseInt(match[3]),
      match[4] !== undefined ? parseFloat(match[4]) : 1,
    ]
  }
  return [0, 0, 0, 1]
}

/** Approssimazione hue veloce da RGB normalizzati [0,1], risultato [0, 360) */
function fastHue(r: number, g: number, b: number, d: number, max: number): number {
  if (d === 0) return 0
  let h: number
  if (max === r) h = 60 * ((g - b) / d)
  else if (max === g) h = 60 * (2 + (b - r) / d)
  else h = 60 * (4 + (r - g) / d)
  return h < 0 ? h + 360 : h
}

/** Convert RGB [0,255] to HSL (H: 0-360, S: 0-1, L: 0-1), inverse of hslToRgb. */
function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255, gn = g / 255, bn = b / 255
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn)
  const l = (max + min) / 2, d = max - min
  if (d === 0) return { h: 0, s: 0, l }
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === rn) h = ((gn - bn) / d) % 6
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  h *= 60
  if (h < 0) h += 360
  return { h, s, l }
}

/**
 * Fixed lightness of the AUTOMATIC badge accent: 100/240 of the Windows
 * dialog = 5/12 HSL (~0.4167), hue-independent. Hue and saturation of the
 * detected tint stay intact; only L is brought back to the target. MANUAL
 * overrides (`ac=`, `accentOverride`) never pass through here: they stay
 * byte-identical.
 */
export const AUTO_BADGE_ACCENT_LIGHTNESS = 5 / 12

/**
 * Normalize an automatic accent to 5/12 HSL lightness, preserving hue and
 * saturation (pure: no I/O, no genre fallback). Achromatic grays (s = 0)
 * become neutral gray at L = 5/12 (#6a6a6a).
 */
export function normalizeAutomaticAccent(color: AccentResult): AccentResult {
  const { h, s } = rgbToHsl(color.r, color.g, color.b)
  const hue = ((h % 360) + 360) % 360
  const out = hslToRgb(hue, s, AUTO_BADGE_ACCENT_LIGHTNESS)
  return {
    r: Math.max(0, Math.min(255, out.r)),
    g: Math.max(0, Math.min(255, out.g)),
    b: Math.max(0, Math.min(255, out.b)),
  }
}

/**
 * Hex variant of normalizeAutomaticAccent for paths working in "#rrggbb"
 * (sceneTintHex, genre fallback). Non-hex or malformed input = returned
 * intact (never an invented color).
 */
export function normalizeAutomaticAccentHex(hex: string): string {
  if (typeof hex !== "string" || !hex.startsWith("#")) return hex
  const [r, g, b, a] = parseColor(hex)
  if (a !== 1 || ![r, g, b].every(Number.isFinite)) return hex
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return hex
  const out = normalizeAutomaticAccent({ r, g, b })
  const to2 = (n: number) => n.toString(16).padStart(2, "0")
  return `#${to2(out.r)}${to2(out.g)}${to2(out.b)}`
}

/** Convert HSL to RGB (H: 0-360, S: 0-1, L: 0-1) */
function hslToRgb(H: number, S: number, L: number): AccentResult {
  const c = (1 - Math.abs(2 * L - 1)) * S
  const x = c * (1 - Math.abs((H / 60) % 2 - 1))
  const m = L - c / 2
  let r1 = 0, g1 = 0, b1 = 0
  if (H < 60) { r1 = c; g1 = x }
  else if (H < 120) { r1 = x; g1 = c }
  else if (H < 180) { r1 = 0; g1 = c; b1 = x }
  else if (H < 240) { r1 = 0; g1 = x; b1 = c }
  else if (H < 300) { r1 = x; g1 = 0; b1 = c }
  else { r1 = c; g1 = 0; b1 = x }
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  }
}

/**
 * Contrast-derived bounds for the adaptive automatic-accent solver below,
 * which IS wired into the render path (`adaptiveAccentHexForBand` in
 * poster-render-helpers.ts -> the per-band badge accents in poster-service).
 * Readability (4.5:1 normal-text bar) wins over the audit's 3:1 large-text
 * proposal; hue and saturation are always preserved.
 */
export const AUTO_BADGE_ACCENT_L_MIN = 0.24
export const AUTO_BADGE_ACCENT_L_MAX = 0.6
export const AUTO_BADGE_ACCENT_TEXT_CONTRAST = 4.5
export const AUTO_BADGE_ACCENT_SEPARATION = 3
export const AUTO_BADGE_ACCENT_L_STEP = 0.01

/** Optional local badge-background context (WCAG linear luminance 0..1). */
export interface AdaptiveAccentOptions {
  readonly backgroundLuminance?: number | null
}

/** Diagnostics for the chosen adaptive candidate (see solveAdaptiveAccent). */
export interface AdaptiveAccentDiagnostics {
  /** Chosen lightness (HSL, exact value passed to hslToRgb). */
  readonly l: number
  /** Legacy anchor (AUTO_BADGE_ACCENT_LIGHTNESS), kept for stability. */
  readonly anchorL: number
  /** Renderer text choice for the chosen fill (textColorForBg rule). */
  readonly textColor: string
  /** Effective contrast of textColor on the chosen 8-bit fill. */
  readonly textContrast: number
  /** Contrast of the chosen fill vs backgroundLuminance (null without context). */
  readonly separation: number | null
  /** True when some bounded candidate reaches the 4.5 text target. */
  readonly feasibleText: boolean
  /** True when some text-safe candidate also reaches the 3:1 separation target. */
  readonly feasibleSeparation: boolean
  /** Number of bounded candidates evaluated (constant CPU cap). */
  readonly evaluations: number
}

/** Effective text choice for an 8-bit fill, replicating textColorForBg. */
function chosenTextForFill(r: number, g: number, b: number): { color: string; ratio: number } {
  const hex = `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`
  const color = textColorForBg(hex)
  const bgLum = relativeLuminance(r, g, b)
  const [tr, tg, tb, ta] = parseColor(color)
  const effectiveR = ta < 1 ? Math.round(tr * ta + r * (1 - ta)) : tr
  const effectiveG = ta < 1 ? Math.round(tg * ta + g * (1 - ta)) : tg
  const effectiveB = ta < 1 ? Math.round(tb * ta + b * (1 - ta)) : tb
  const textLum = relativeLuminance(effectiveR, effectiveG, effectiveB)
  const ratio = contrastRatio(textLum, bgLum)
  return { color, ratio }
}

function clampChannel(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.max(0, Math.min(255, Math.round(v)))
}

function clampLum(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.max(0, Math.min(1, v))
}

/**
 * Pure adaptive automatic accent (wired into the render path through
 * `adaptiveAccentHexForBand`; the editor picker reads the painted hex from
 * the `X-Pictorium-Accent` header). Preserves hue/saturation and
 * searches a bounded deterministic L grid for the candidate closest to the
 * legacy anchor whose ACTUAL renderer text choice (textColorForBg rule,
 * measured on the final 8-bit fill) reaches 4.5:1. With an optional local
 * background luminance, separation (>= 3:1) is a second priority among
 * text-safe candidates; when both are unreachable, text stays first and
 * separation is maximized, then the smallest anchor move wins. When no
 * bounded candidate reaches 4.5, the deterministic best-text-contrast
 * candidate is returned with feasibleText=false (no guarantee is pretended).
 * No I/O, no randomness, no time/date/locale, no mutable external state.
 */
export function solveAdaptiveAccent(
  color: AccentResult,
  options?: AdaptiveAccentOptions,
): { color: AccentResult; diagnostics: AdaptiveAccentDiagnostics } {
  const cr = clampChannel(color.r)
  const cg = clampChannel(color.g)
  const cb = clampChannel(color.b)
  const { h, s } = rgbToHsl(cr, cg, cb)
  const hue = ((h % 360) + 360) % 360
  const sat = Math.max(0, Math.min(1, s))
  const anchorL = AUTO_BADGE_ACCENT_LIGHTNESS
  const rawBg = options?.backgroundLuminance
  const bgLum = rawBg === undefined || rawBg === null || !Number.isFinite(rawBg)
    ? null
    : clampLum(rawBg)

  const steps = Math.round((AUTO_BADGE_ACCENT_L_MAX - AUTO_BADGE_ACCENT_L_MIN) / AUTO_BADGE_ACCENT_L_STEP)
  const levels: number[] = []
  for (let i = 0; i <= steps; i++) {
    levels.push(AUTO_BADGE_ACCENT_L_MIN + i * AUTO_BADGE_ACCENT_L_STEP)
  }
  if (!levels.some((l) => Math.abs(l - anchorL) < 1e-12)) levels.push(anchorL)

  interface Candidate {
    l: number
    fill: AccentResult
    textColor: string
    textContrast: number
    separation: number | null
  }
  const candidates: Candidate[] = levels.map((l) => {
    const raw = hslToRgb(hue, sat, l)
    const fill = {
      r: clampChannel(raw.r),
      g: clampChannel(raw.g),
      b: clampChannel(raw.b),
    }
    const chosen = chosenTextForFill(fill.r, fill.g, fill.b)
    const fillLum = relativeLuminance(fill.r, fill.g, fill.b)
    return {
      l,
      fill,
      textColor: chosen.color,
      textContrast: chosen.ratio,
      separation: bgLum === null ? null : contrastRatio(fillLum, bgLum),
    }
  })

  const feasibleText = candidates.some((c) => c.textContrast >= AUTO_BADGE_ACCENT_TEXT_CONTRAST)
  const pool = feasibleText
    ? candidates.filter((c) => c.textContrast >= AUTO_BADGE_ACCENT_TEXT_CONTRAST)
    : candidates
  const feasibleSeparation = bgLum !== null &&
    pool.some((c) => (c.separation ?? 0) >= AUTO_BADGE_ACCENT_SEPARATION)

  const distAnchor = (l: number): number => Math.abs(l - anchorL)
  let best: Candidate = pool[0]
  if (!feasibleText) {
    // Best-effort fallback: deterministic best text contrast, then best
    // separation (when context exists), then smallest anchor move.
    for (const c of pool) {
      if (c.textContrast > best.textContrast + 1e-9) { best = c; continue }
      if (Math.abs(c.textContrast - best.textContrast) > 1e-9) continue
      if (bgLum !== null && (c.separation ?? 0) > (best.separation ?? 0) + 1e-9) { best = c; continue }
      if (bgLum !== null && Math.abs((c.separation ?? 0) - (best.separation ?? 0)) > 1e-9) continue
      if (distAnchor(c.l) < distAnchor(best.l) - 1e-12) best = c
      else if (Math.abs(distAnchor(c.l) - distAnchor(best.l)) <= 1e-12 && c.l < best.l) best = c
    }
  } else if (bgLum !== null && !feasibleSeparation) {
    // Text-first: maximize separation among text-safe candidates, then
    // smallest anchor move (predictable policy, documented).
    for (const c of pool) {
      if ((c.separation ?? 0) > (best.separation ?? 0) + 1e-9) { best = c; continue }
      if (Math.abs((c.separation ?? 0) - (best.separation ?? 0)) > 1e-9) continue
      if (distAnchor(c.l) < distAnchor(best.l) - 1e-12) best = c
      else if (Math.abs(distAnchor(c.l) - distAnchor(best.l)) <= 1e-12 && c.l < best.l) best = c
    }
  } else if (bgLum !== null && feasibleSeparation) {
    // Both reachable: closest to anchor among candidates passing both bars.
    const both = pool.filter((c) => (c.separation ?? 0) >= AUTO_BADGE_ACCENT_SEPARATION)
    best = both[0]
    for (const c of both) {
      if (distAnchor(c.l) < distAnchor(best.l) - 1e-12) best = c
      else if (Math.abs(distAnchor(c.l) - distAnchor(best.l)) <= 1e-12 && c.l < best.l) best = c
    }
  } else {
    // No background: closest to anchor among text-safe candidates.
    for (const c of pool) {
      if (distAnchor(c.l) < distAnchor(best.l) - 1e-12) best = c
      else if (Math.abs(distAnchor(c.l) - distAnchor(best.l)) <= 1e-12 && c.l < best.l) best = c
    }
  }

  return {
    color: best.fill,
    diagnostics: {
      l: best.l,
      anchorL,
      textColor: best.textColor,
      textContrast: best.textContrast,
      separation: best.separation,
      feasibleText,
      feasibleSeparation: bgLum === null ? false : feasibleSeparation,
      evaluations: candidates.length,
    },
  }
}

/**
 * RGB-only adaptive automatic accent (wired through
 * `adaptiveAccentHexForBand`). See solveAdaptiveAccent for the policy and
 * diagnostics.
 */
export function adaptiveAutomaticAccent(
  color: AccentResult,
  options?: AdaptiveAccentOptions,
): AccentResult {
  return solveAdaptiveAccent(color, options).color
}

/**
 * Hex variant of adaptiveAutomaticAccent (used by the render path via
 * `adaptiveAccentHexForBand`).
 * Non-hex or malformed input is returned intact, like
 * normalizeAutomaticAccentHex (never an invented color).
 */
export function adaptiveAutomaticAccentHex(hex: string, options?: AdaptiveAccentOptions): string {
  if (typeof hex !== "string" || !hex.startsWith("#")) return hex
  const [r, g, b, a] = parseColor(hex)
  if (a !== 1 || ![r, g, b].every(Number.isFinite)) return hex
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return hex
  const out = adaptiveAutomaticAccent({ r, g, b }, options)
  const to2 = (n: number) => n.toString(16).padStart(2, "0")
  return `#${to2(out.r)}${to2(out.g)}${to2(out.b)}`
}

export interface BucketAnalysis {
  readonly hue: number
  readonly avgSat: number
  readonly vibrantWeight: number
  /** Pixels actually considered for voting (alpha >= 128, frame-filtered). */
  readonly countLuma: number
  /** Index of the winning hue bucket (-1 on the monochrome fallback). */
  readonly winnerBucket: number
}

/**
 * Minimum share of the considered samples that must carry real chroma before
 * the extraction is trusted (the rest falls back to the genre color). Relative
 * to the sampled pixel count, so a tiny saturated patch never wins on a poster
 * that is essentially monochrome/black — at 200×300 the bar is ~0.5% of the
 * frame samples. `max(1, …)` keeps the historic absolute floor for degenerate
 * buffers, where the share would round below one sample.
 *
 * NOTE: black-and-white posters therefore fall back to their GENRE color
 * (unchanged behavior); the alternative — a neutral #555555 — is a product
 * decision, not an algorithm one.
 */
const VIBRANT_SHARE_MIN = 0.005
function vibrantWeightThreshold(samples: number): number {
  return Math.max(1, samples * VIBRANT_SHARE_MIN)
}

/**
 * Channel-spread floor (max−min, normalized 0..1, ≈15 of 255 levels). Pixels
 * this neutral are sensor/compression noise (typically on near-black scrims):
 * they would vote for a hue that does not visually exist, so they are dropped
 * before bucketing. Applied identically in every sampler (analyzeBuckets, the
 * findSceneTint second pass, analyzeRootColors) so editor and server agree.
 */
const CHROMA_SPREAD_MIN = 0.06

/**
 * Winner selection over the 12 hue buckets. The score of a zone is the sum of
 * that bucket and its two circular neighbours, so a hue family straddling a
 * 30° boundary is not outvoted by a contiguous, individually lighter family
 * (the old per-bucket max). The heaviest ZONE wins; inside it the heaviest
 * bucket is returned, which is the one the median runs over — so the RGB
 * median is unchanged, only the winner choice is boundary-aware. Ties resolve
 * to the lowest index (deterministic, stable ETags).
 */
function pickWinnerBucket(buckets: ReadonlyArray<{ readonly count: number }>): number {
  const n = buckets.length
  let bestZoneIdx = 0
  let bestZoneWeight = -Infinity
  for (let i = 0; i < n; i++) {
    const w = buckets[(i + n - 1) % n].count + buckets[i].count + buckets[(i + 1) % n].count
    if (w > bestZoneWeight) { bestZoneWeight = w; bestZoneIdx = i }
  }
  let bestIdx = bestZoneIdx
  for (const j of [(bestZoneIdx + n - 1) % n, bestZoneIdx, (bestZoneIdx + 1) % n]) {
    if (buckets[j].count > buckets[bestIdx].count) bestIdx = j
  }
  return bestIdx
}

export function analyzeBuckets(
  pixels: Uint8ClampedArray | Buffer,
  width: number,
  height: number,
  tintMode: "badge" | "scene" = "badge",
): BucketAnalysis {
  const step = 2
  let countLuma = 0

  // 12 hue buckets (30° each)
  const buckets = Array.from({ length: 12 }, () => ({
    count: 0,
    totalSat: 0,
    hueSin: 0,
    hueCos: 0,
  }))
  let totalVibrantWeight = 0

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      // Modalità scena: campiona SOLO la cornice esterna (stile Ambilight).
      // Facce/loghi/titoli stanno al centro e hijackerebbero il voto (pelle
      // arancione su Silo); i bordi vedono quasi sempre lo sfondo/atmosfera.
      if (tintMode === "scene") {
        const bx = Math.max(8, Math.floor(width * 0.15))
        const by = Math.max(8, Math.floor(height * 0.15))
        if (x >= bx && x < width - bx && y >= by && y < height - by) continue
      }
      const i = (y * width + x) * 4
      const pr = pixels[i], pg = pixels[i + 1], pb = pixels[i + 2]
      const alpha = pixels[i + 3]
      if (alpha < 128) continue

      countLuma++

      const r = pr / 255, g = pg / 255, b = pb / 255
      const max = Math.max(r, g, b), min = Math.min(r, g, b)
      const l = (max + min) / 2, d = max - min
      if (d < CHROMA_SPREAD_MIN) continue
      const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
      if (s < 0.12 || l < 0.08 || l > 0.94) continue

      const hue = fastHue(r, g, b, d, max)
      const bucketIdx = Math.floor(hue / 30) % 12
      const bkt = buckets[bucketIdx]
      // Badge: penalità per scuro/chiaro (serve contrasto per il testo).
      // Scena: vince l'area satura e SCURA (lo scrim vive nel fondo scuro;
      // pelli e cieli chiari non devono hijackare la tinta).
      const weight = tintMode === "scene"
        ? Math.pow(s, 1.5) * (1 - l)
        : Math.pow(s, 1.5) * (1 - Math.abs(l - 0.5) * 1.5)
      bkt.count += weight
      bkt.totalSat += s * weight
      bkt.hueSin += Math.sin(hue * Math.PI / 180) * weight
      bkt.hueCos += Math.cos(hue * Math.PI / 180) * weight
      totalVibrantWeight += weight
    }
  }

  if (totalVibrantWeight < vibrantWeightThreshold(countLuma)) {
    return {
      hue: 0,
      avgSat: 0,
      vibrantWeight: totalVibrantWeight,
      countLuma,
      winnerBucket: -1,
    }
  }

  const winnerBucket = pickWinnerBucket(buckets)
  const bestBucket = buckets[winnerBucket]

  // Dominant hue of the poster
  const posterHue = ((Math.atan2(bestBucket.hueSin, bestBucket.hueCos) * 180 / Math.PI) % 360 + 360) % 360
  const avgSat = bestBucket.count > 0 ? bestBucket.totalSat / bestBucket.count : 0

  return {
    hue: posterHue,
    avgSat,
    vibrantWeight: totalVibrantWeight,
    countLuma,
    winnerBucket,
  }
}

/**
 * Computes the natural same-hue scene tint for the background blur.
 *
 * - NO hue rotation: preserves the scene's native hue family.
 * - NO fixed-lightness HSL synthesis: returns the unweighted RGB medians of
 *   the winning bucket's valid samples (same sampling, filters and scoring
 *   as analyzeBuckets, just a dedicated second pass). The tint stays
 *   representative of the observed background (light backgrounds → light
 *   tints, dark backgrounds → dark tints) instead of always collapsing to a
 *   fixed depth; scenic darkening stays the renderer's job (blur
 *   shade/blurDarkness, which blends toward this tint along the ramp).
 * - NO saturation/lightness clamping: it must blend harmoniously into the
 *   artwork.
 * - Monochrome fallback: pure GENRE_FALLBACK.
 */
export function findSceneTint(
  pixels: Uint8ClampedArray | Buffer,
  width: number,
  height: number,
  genre: string,
): AccentResult {
  const analysis = analyzeBuckets(pixels, width, height, "scene")
  if (analysis.vibrantWeight < vibrantWeightThreshold(analysis.countLuma)) {
    const fb = GENRE_FALLBACK[genre] || "#555555"
    const [r, g, b] = parseColor(fb)
    return { r, g, b }
  }

  // Take the index as is: re-deriving it from the mean hue lands one bucket
  // short when every sample sits on a 30° boundary (119.999… for hue 120),
  // leaving no samples and silently falling back to the genre color.
  const { winnerBucket } = analysis

  // Second pass over the winner's samples only, using the SAME criteria as
  // the analyzeBuckets "scene" branch (frame, step, alpha, chroma-spread and
  // s/l thresholds): no arrays for every bucket/mode, cost confined to the
  // scene branch. These criteria must stay in sync with analyzeBuckets.
  const step = 2
  const bx = Math.max(8, Math.floor(width * 0.15))
  const by = Math.max(8, Math.floor(height * 0.15))
  const rs: number[] = []
  const gs: number[] = []
  const bs: number[] = []
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (x >= bx && x < width - bx && y >= by && y < height - by) continue
      const i = (y * width + x) * 4
      const pr = pixels[i], pg = pixels[i + 1], pb = pixels[i + 2]
      const alpha = pixels[i + 3]
      if (alpha < 128) continue

      const r = pr / 255, g = pg / 255, b = pb / 255
      const max = Math.max(r, g, b), min = Math.min(r, g, b)
      const l = (max + min) / 2, d = max - min
      if (d < CHROMA_SPREAD_MIN) continue
      const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
      if (s < 0.12 || l < 0.08 || l > 0.94) continue

      const hue = fastHue(r, g, b, d, max)
      if (Math.floor(hue / 30) % 12 !== winnerBucket) continue
      rs.push(pr)
      gs.push(pg)
      bs.push(pb)
    }
  }

  // Guard: with identical criteria the winner always has ≥1 sample, but a
  // degenerate buffer must never produce NaN — genre fallback.
  if (rs.length === 0) {
    const fb = GENRE_FALLBACK[genre] || "#555555"
    const [r, g, b] = parseColor(fb)
    return { r, g, b }
  }

  return {
    r: Math.max(0, Math.min(255, Math.round(medianSorted(rs)))),
    g: Math.max(0, Math.min(255, Math.round(medianSorted(gs)))),
    b: Math.max(0, Math.min(255, Math.round(medianSorted(bs)))),
  }
}

/**
 * Deterministic median: for even counts, the average of the two middle
 * values (no randomness, same input → same output, stable ETags/snapshots).
 */
function medianSorted(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * Single-pass client root-color sampling (M3 frontend perf).
 *
 * Fuses `findSceneTint` (scene branch) + `topEdgeAverage` + `bottomEdgeAverage`
 * into ONE loop over the pixel buffer. Output is bit-identical to calling the
 * three functions on the same buffer: tint samples are processed on the same
 * step-2 lattice in the same y-outer/x-inner relative order (so every float
 * accumulation matches exactly), edge strips see every pixel in the same
 * order (integer sums, order-independent), and the winner-bucket median runs
 * over the same multiset in the same insertion order through the same
 * `medianSorted`. The per-bucket RGB aggregates that the old dedicated second
 * pass in `findSceneTint` re-collected are carried through this single pass
 * instead — no second loop over the buffer.
 *
 * The per-sample transcendentals (`Math.pow`, `Math.sin`/`Math.cos`) are kept
 * verbatim for bit-exactness: the win is computing them once per sampled
 * pixel instead of twice (the old path ran the full HSL/weight/hue scoring in
 * both `analyzeBuckets` and the `findSceneTint` second pass).
 *
 * The three fused functions are left untouched: the server render path
 * (`poster-render-helpers.ts`, `custom-colors.ts`) and their pinned unit
 * tests keep reading them.
 */
export interface RootColorSample {
  readonly tint: AccentResult
  readonly top: AccentResult
  readonly bottom: AccentResult
}

export function analyzeRootColors(
  pixels: Uint8ClampedArray | Buffer,
  width: number,
  height: number,
  genre: string,
): RootColorSample {
  const step = 2
  // Edge strips: identical geometry to topEdgeAverage/bottomEdgeAverage.
  const rowCount = Math.max(Math.round(height * 0.08), 3)
  let topR = 0, topG = 0, topB = 0, topN = 0
  let botR = 0, botG = 0, botB = 0, botN = 0
  // Tint buckets: same shape as analyzeBuckets, plus the carried per-bucket
  // RGB aggregates that replace the old second pass (winner median below).
  const buckets = Array.from({ length: 12 }, () => ({
    count: 0,
    totalSat: 0,
    hueSin: 0,
    hueCos: 0,
    rs: [] as number[],
    gs: [] as number[],
    bs: [] as number[],
  }))
  // (The scene branch never uses the global luma sums — like findSceneTint,
  // only hue/vibrant stats and the winner bucket feed the tint.)
  let totalVibrantWeight = 0
  // Pixels considered for voting (alpha >= 128, frame-filtered): the relative
  // threshold below uses the SAME base as the analyzeBuckets pass, so the
  // editor and server agree on when the extraction is trusted.
  let countLuma = 0
  // Scene branch samples the frame only (same exclusion as analyzeBuckets).
  const bx = Math.max(8, Math.floor(width * 0.15))
  const by = Math.max(8, Math.floor(height * 0.15))
  for (let y = 0; y < height; y++) {
    const inTop = y < rowCount
    const inBottom = y >= height - rowCount
    const tintRow = y % step === 0
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      // Edge strips see every pixel (step 1), in the same order as the
      // dedicated functions.
      if (inTop) {
        topR += pixels[i]; topG += pixels[i + 1]; topB += pixels[i + 2]
        topN++
      }
      if (inBottom) {
        botR += pixels[i]; botG += pixels[i + 1]; botB += pixels[i + 2]
        botN++
      }
      // Tint samples see the step-2 lattice only, in the same relative
      // order as the analyzeBuckets scene branch.
      if (!tintRow || x % step !== 0) continue
      if (x >= bx && x < width - bx && y >= by && y < height - by) continue
      const pr = pixels[i], pg = pixels[i + 1], pb = pixels[i + 2]
      const alpha = pixels[i + 3]
      if (alpha < 128) continue

      countLuma++

      const r = pr / 255, g = pg / 255, b = pb / 255
      const max = Math.max(r, g, b), min = Math.min(r, g, b)
      const l = (max + min) / 2, d = max - min
      if (d < CHROMA_SPREAD_MIN) continue
      const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
      if (s < 0.12 || l < 0.08 || l > 0.94) continue

      const hue = fastHue(r, g, b, d, max)
      const bucketIdx = Math.floor(hue / 30) % 12
      const bkt = buckets[bucketIdx]
      const weight = Math.pow(s, 1.5) * (1 - l)
      bkt.count += weight
      bkt.totalSat += s * weight
      bkt.hueSin += Math.sin(hue * Math.PI / 180) * weight
      bkt.hueCos += Math.cos(hue * Math.PI / 180) * weight
      totalVibrantWeight += weight
      bkt.rs.push(pr)
      bkt.gs.push(pg)
      bkt.bs.push(pb)
    }
  }

  const top = { r: Math.round(topR / topN), g: Math.round(topG / topN), b: Math.round(topB / topN) }
  const bottom = { r: Math.round(botR / botN), g: Math.round(botG / botN), b: Math.round(botB / botN) }

  if (totalVibrantWeight < vibrantWeightThreshold(countLuma)) {
    const fb = GENRE_FALLBACK[genre] || "#555555"
    const [r, g, b] = parseColor(fb)
    return { tint: { r, g, b }, top, bottom }
  }

  // Same boundary-aware winner choice as analyzeBuckets/pickWinnerBucket
  // (zone = bucket + two circular neighbours, then the heaviest bucket inside
  // it) so the editor tint cannot drift from the server tint.
  const winnerBucket = buckets[pickWinnerBucket(buckets)]
  if (winnerBucket.rs.length === 0) {
    const fb = GENRE_FALLBACK[genre] || "#555555"
    const [r, g, b] = parseColor(fb)
    return { tint: { r, g, b }, top, bottom }
  }
  const tint = {
    r: Math.max(0, Math.min(255, Math.round(medianSorted(winnerBucket.rs)))),
    g: Math.max(0, Math.min(255, Math.round(medianSorted(winnerBucket.gs)))),
    b: Math.max(0, Math.min(255, Math.round(medianSorted(winnerBucket.bs)))),
  }
  return { tint, top, bottom }
}

export function topEdgeAverage(pixels: Uint8ClampedArray | Buffer, width: number, height: number): { r: number; g: number; b: number } {
  const rowCount = Math.max(Math.round(height * 0.08), 3)
  let r = 0, g = 0, b = 0, n = 0
  for (let y = 0; y < rowCount; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      r += pixels[i]; g += pixels[i + 1]; b += pixels[i + 2]
      n++
    }
  }
  return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) }
}

/** Media del bordo inferiore (ultimo 8% delle righe): speculare a topEdgeAverage. */
export function bottomEdgeAverage(pixels: Uint8ClampedArray | Buffer, width: number, height: number): { r: number; g: number; b: number } {
  const rowCount = Math.max(Math.round(height * 0.08), 3)
  let r = 0, g = 0, b = 0, n = 0
  for (let y = height - rowCount; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      r += pixels[i]; g += pixels[i + 1]; b += pixels[i + 2]
      n++
    }
  }
  return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) }
}

/**
 * Luminanza Rec.709 di un hex "#rrggbb", null se assente/malformato.
 * Stessi coefficienti di computeTopLight (poster-url.ts) e soglia condivisa
 * TOP_LIGHT_LUMINANCE: il client deve accordarsi col server.
 */
export function hexLuminance(hexColor: string | null | undefined): number | null {
  if (!hexColor || hexColor.length < 7) return null
  const r = parseInt(hexColor.slice(1, 3), 16) / 255
  const g = parseInt(hexColor.slice(3, 5), 16) / 255
  const b = parseInt(hexColor.slice(5, 7), 16) / 255
  if (![r, g, b].every(Number.isFinite)) return null
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * Polarità del badge inferiore (true = fondo chiaro → pill scura).
 * Come topLight ma corretta per la banda blur: la banda scurisce il fondo in
 * proporzione a blurDarkness, quindi una striscia chiara con blur intenso conta
 * come scura. Approssimazione documentata: la banda è un blend non uniforme,
 * qui modellato come velo nero uniforme (stima conservativa: preferisce la
 * pill chiara, sempre leggibile sullo scuro).
 */
export function computeBottomLight(lum: number | null, blurDarkness: number, blurEnabled: boolean): boolean | null {
  if (lum === null || !Number.isFinite(lum)) return null
  const d = Math.max(0, Math.min(100, blurDarkness)) / 100
  const effective = blurEnabled ? lum * (1 - d) : lum
  return effective > TOP_LIGHT_LUMINANCE
}

/**
 * Vero solo quando l'utente ha scelto un colore diverso da quello
 * auto-rilevato: l'auto-rilevamento scrive lo stesso valore in entrambi gli
 * stati a ogni cambio poster, quindi un `ac=` emesso sempre scavalcerebbe il
 * calcolo server anche quando l'utente non ha toccato nulla (preview e
 * mapping salvato congelerebbero il thumb client invece della tinta di scena).
 */
export function isManualAccent(
  accentColor: string | null | undefined,
  autoAccentColor: string | null | undefined,
): boolean {
  if (!accentColor) return false
  if (!autoAccentColor) return true
  return accentColor.toLowerCase() !== autoAccentColor.toLowerCase()
}
