import sharp from "sharp"

/** Ridisegna un bitmap badge alla misura richiesta, partendo dalla sua sorgente. */
export type Redraw = (w: number, h: number) => Promise<Buffer>
/** Larghezza e sorgente dei bitmap ridisegnabili: serve a ingrandirli senza sgranare. */
const redraws = new WeakMap<Buffer, { w: number; redraw: Redraw }>()

/** Per i bitmap non nati da `renderSVG` (composti o da immagine). */
export function registerRedraw(png: Buffer, w: number, redraw: Redraw): void {
  redraws.set(png, { w, redraw })
}

/**
 * Ridimensiona un bitmap badge a `w`×`h`. In ingrandimento, se il bitmap ha una
 * sorgente, lo ridisegna alla misura finale; altrimenti ricampiona con sharp.
 */
export async function resizeBadgePng(png: Buffer, w: number, h: number): Promise<Buffer> {
  const source = redraws.get(png)
  if (!source) return sharp(png).resize(w, h).toBuffer()
  const out = w > source.w ? await source.redraw(w, h) : await sharp(png).resize(w, h).toBuffer()
  registerRedraw(out, w, source.redraw)
  return out
}
