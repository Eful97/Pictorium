import sharp, { type Raw } from "sharp"
import { fadeEffectDown, fitCompositeToCanvas, insertFrostedGlassUnderlays, type PosterComposite } from "./poster-render-helpers"
import { renderTypeIcon } from "./type-icon-render"
import { PRE_RELEASE_BLUR_SIGMA } from "./pre-release"
import type { PreEffects } from "./pre-effects"
import type { PosterImageFormat } from "@/lib/poster-runtime-cache"
import { DEFAULT_IMAGE_QUALITY, POSTER_ENCODE_QUALITY, type ImageQuality } from "@/lib/image-quality"

/**
 * Passo 7 della pipeline poster: ordina i layer (blur grezzo, Fresh), compone con sharp e codifica nel formato richiesto.
 * Estratto da generatePosterBuffer senza cambiare logica né ordine dei layer.
 */
export interface FinalCompositeArgs {
  readonly composites: PosterComposite[]
  readonly CW: number
  readonly CH: number
  readonly isLandscape: boolean
  readonly isCard: boolean
  readonly cardPng: Buffer | null
  readonly freshBaseBuf: Buffer
  /** Layout scena: `freshBaseBuf` è già il poster finito in pixel grezzi, effetti del velo compresi. */
  readonly baseRaw?: Raw
  readonly freshBottomShadeLayer: PosterComposite | null
  readonly blurOverlay: { readonly overlay: Buffer; readonly top: number; readonly height: number } | null
  readonly showComingSoon: boolean
  /** Nastro rosso: resta a colori sopra il resto, che con `showComingSoon` va in grigio. */
  readonly comingSoonRibbonLayer: PosterComposite | null
  /** Effetti del velo (`prefx`): blur artwork, grigio, grigio esteso a logo/badge. */
  readonly preEffects: PreEffects
  readonly glassLayers: ReadonlySet<PosterComposite>
  readonly glassBlurOverrides: ReadonlyMap<PosterComposite, number>
  readonly typeIcon: boolean | undefined
  readonly typeIconInlineAux: boolean
  /** true quando l'icona tipo è già resa inline dal badge genere standard. */
  readonly genreTypeIconInline: boolean
  readonly mediaType: "movie" | "tv"
  readonly badgePw: number
  readonly format?: PosterImageFormat
  readonly imageQuality?: ImageQuality
}

export async function composeFinalPoster(args: FinalCompositeArgs): Promise<Buffer> {
  const {
    composites, CW, CH, isLandscape, isCard, cardPng, freshBaseBuf, freshBottomShadeLayer,
    blurOverlay, showComingSoon, comingSoonRibbonLayer, preEffects, glassLayers, glassBlurOverrides,
    typeIcon, typeIconInlineAux, genreTypeIconInline, mediaType, badgePw,
  } = args
  // Icona tipo film/serie, fallback senza badge genere standard: solo glifo in
  // basso a sinistra, sopra il resto del chrome (fail-open: poster storico).
  if (typeIcon && !typeIconInlineAux && !genreTypeIconInline) {
    const icon = await renderTypeIcon(mediaType, Math.round(badgePw * 0.04))
    if (icon) {
      const margin = Math.round(badgePw * (isLandscape ? 0.03 : 0.015))
      composites.push({ input: icon.png, top: CH - icon.h - margin, left: margin })
    }
  }

  // Nastro isolato: sharp ritaglia nativamente il suo anchor negativo (niente
  // fit) e va composto per ultimo, a colori, sopra il resto desaturato.
  const grayRest = showComingSoon && preEffects.gray && preEffects.logo && comingSoonRibbonLayer !== null && composites.includes(comingSoonRibbonLayer)
  const ribbonOnTop = grayRest ? comingSoonRibbonLayer : null
  const baseComposites = ribbonOnTop ? composites.filter((layer) => layer !== ribbonOnTop) : composites

  const safeComposites = (await Promise.all(baseComposites.map((layer) => fitCompositeToCanvas(layer, CW, CH))))
    .filter((layer): layer is PosterComposite => layer !== null)

  // Il blur è un overlay RGBA grezzo (nessun PNG intermedio): entra come primo
  // layer, sotto backdrop/vignetta/badge — stesso ordine del vecchio blur "cotto"
  // nella base. La base non subisce ritocchi colore: niente modulate,
  // l'artwork TMDB passa invariato nel composite finale (task16: la base è il
  // background ricostruito solo in Fresh-ranked, originale altrove; P5: con
  // Card effettiva la base è il poster completo della card e il chrome
  // conservato vi si compone sopra come per Fresh). ECCEZIONE Card: la fascia
  // blur è già cotta nell'artwork a monte (blocco 6c) e qui resta FUORI dai
  // layer — coprirebbe la card finita (metadata, titolo, provider, bordi).
  // Il blur esplicito pre-release sotto resta invece full-canvas per contratto.
  const cardBlurBaked = isCard && cardPng !== null && blurOverlay !== null
  // Root cause of the Fresh bottom-left blackout: the raw bottom blur/tint
  // overlay used to composite FIRST (below everything), so the Fresh lateral
  // black shade painted OVER the accent tint wherever they overlap
  // (bottom-left), hiding it. The tinted bottom band now interleaves between
  // the lateral shade (below) and the bottom legibility shade + content
  // (above): accent visible bottom-left AND bottom-right, upper-left lateral
  // shade untouched (the bottom overlay has no coverage there), and no color
  // intensities changed anywhere. Standard/Card never take this branch
  // (freshBottomShadeLayer stays null there).
  const blurRawLayer = blurOverlay && !cardBlurBaked
    ? { input: blurOverlay.overlay, raw: { width: CW, height: blurOverlay.height, channels: 4 }, top: blurOverlay.top, left: 0 }
    : null
  const freshBlurAt = blurRawLayer && freshBottomShadeLayer ? safeComposites.indexOf(freshBottomShadeLayer) : -1
  const layers: Array<PosterComposite | { input: Buffer; raw: { width: number; height: number; channels: 4 }; top: number; left: number }> = !blurRawLayer
    ? safeComposites
    : freshBlurAt >= 0
      ? [...safeComposites.slice(0, freshBlurAt), blurRawLayer, ...safeComposites.slice(freshBlurAt)]
      : [blurRawLayer, ...safeComposites]

  // Grigio solo sull'artwork (logo e badge restano a colori): la base si
  // desatura prima dei composite, che non la toccano più.
  const baseInput = isCard && cardPng ? cardPng : freshBaseBuf
  const grayBase = showComingSoon && preEffects.gray && !preEffects.logo
  const fade = showComingSoon && preEffects.style === "accende"
  const grey = (img: ReturnType<typeof sharp>) => img.greyscale().toColourspace("srgb")
  let pipeline: ReturnType<typeof sharp>
  if (fade && (grayBase || preEffects.blur)) {
    pipeline = sharp(await fadeEffectDown(baseInput, (img) => {
      const toned = grayBase ? grey(img) : img
      return preEffects.blur ? toned.blur(PRE_RELEASE_BLUR_SIGMA) : toned
    }, CW, CH))
  } else {
    pipeline = args.baseRaw
      ? sharp(freshBaseBuf, { raw: args.baseRaw })
      : sharp(grayBase ? await grey(sharp(baseInput)).toBuffer() : baseInput)
    if (showComingSoon && preEffects.blur) pipeline = pipeline.blur(PRE_RELEASE_BLUR_SIGMA)
  }

  if (glassLayers.size > 0) await insertFrostedGlassUnderlays(pipeline, layers, glassLayers, CW, CH, glassBlurOverrides)

  pipeline = pipeline.composite(layers)

  if (ribbonOnTop) {
    // Secondo passo: tutto (base sfocata, logo, badge) in scala di grigio,
    // poi il nastro rosso a colori. PNG a compressione minima: intermedio.
    const flat = await pipeline.png({ compressionLevel: 0 }).toBuffer()
    const toned = fade ? sharp(await fadeEffectDown(flat, grey, CW, CH)) : grey(sharp(flat))
    const top = [ribbonOnTop]
    if (glassLayers.has(ribbonOnTop)) await insertFrostedGlassUnderlays(toned, top, glassLayers, CW, CH, glassBlurOverrides)
    pipeline = toned.composite(top)
  }

  const q = POSTER_ENCODE_QUALITY[args.imageQuality ?? DEFAULT_IMAGE_QUALITY]
  if (args.format === "avif") {
    return await pipeline.avif({ quality: q.avif, effort: 2 }).toBuffer()
  }
  if (args.format === "webp") {
    return await pipeline.webp({ quality: q.webp, effort: 2 }).toBuffer()
  }
  // JPEG non è il default: il canonico è webp (DEFAULT_IMAGE_FORMAT). Qui si
  // arriva solo con PICTORIUM_IMAGE_FORMAT=jpeg.
  return await pipeline.jpeg({ quality: q.jpeg, mozjpeg: true }).toBuffer()
}
