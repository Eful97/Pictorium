import sharp from "sharp"
import { containScale } from "./badge-frame"

/** Cornice in px del canvas + tetto di upscale del layout. */
export interface ProviderFramePx {
  readonly left: number
  readonly top: number
  readonly w: number
  readonly h: number
  readonly maxUpscale: number
}

/**
 * Contain-fit del bitmap provider dentro la cornice utente (Fresh/Card):
 * proporzioni preservate, ingrandimento fino a `maxUpscale`, centrato nel box.
 * La cornice vince su offset/scala/coordinate fisse. Null = bitmap invalido.
 */
export async function fitProviderIntoFrame(
  buf: Buffer | null | undefined,
  frame: ProviderFramePx,
): Promise<{ png: Buffer; w: number; h: number; left: number; top: number } | null> {
  if (!buf || buf.length === 0 || !(frame.w >= 1) || !(frame.h >= 1)) return null
  try {
    const meta = await sharp(buf).metadata()
    const w = meta.width ?? 0
    const h = meta.height ?? 0
    if (w <= 0 || h <= 0) return null
    const s = containScale(w, h, frame.w, frame.h, frame.maxUpscale)
    const outW = Math.max(1, Math.round(w * s))
    const outH = Math.max(1, Math.round(h * s))
    const png = outW === w && outH === h
      ? await sharp(buf).png().toBuffer()
      : await sharp(buf).resize(outW, outH).png().toBuffer()
    return {
      png,
      w: outW,
      h: outH,
      left: frame.left + Math.round((frame.w - outW) / 2),
      top: frame.top + Math.round((frame.h - outH) / 2),
    }
  } catch {
    return null
  }
}
