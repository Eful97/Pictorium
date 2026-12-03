import sharp from "sharp"
import type { GenerationInput } from "./poster-generation-input"
import { type BadgeItemTransform, applyBadgeItemTransform, badgeItemTransform, isNeutralBadgeItemTransform, ratingSlotItemId } from "./badge-item-transforms"
import { type BadgeGeometryBox, type BadgeGeometryFamily, type BadgeGeometryItem, isTopBadgeNumberRightCorner } from "./badge-layout"
import { isRibbonRankingStyle } from "./badge-styles"
import { cacheGet, cacheSet } from "./cache"
import { badgeCacheKey, coalesceBadgeRender } from "./poster-cache-infra"
import { BADGE_CACHE_TTL, type InkSource, PORTRAIT_SEPARATE_SHIFT_Y, scaleBitmapForLayout } from "./poster-layout-helpers"
import { type AnchorPosition, anchorRect } from "./badge-anchor"
import { SEPARATE_SHADOW_PAD } from "./separate-rating-renderer"
import { type BadgeRender, type PosterComposite, fitBadgeToCanvas } from "./poster-render-helpers"
import { MAX_SEPARATE_RATINGS } from "./ratings"
import { type SeparateRatingStack, renderSeparateRatingStack, renderSeparateRatingsSideNotch } from "./separate-rating-renderer"
import type { ComingSoonRibbonLayout } from "./svg-badge"

/**
 * Separate ratings column (one score per provider, pills or rings): one\nbitmap centred on the quality badge axis, never with the custom provider.
 *
 * Extracted verbatim from generatePosterBuffer (step 6); the render state it
 * reads is passed in, and the locals it reassigns come back in the result.
 */
export type PlaceSeparateRatingsEditor = Pick<GenerationInput,
  | "badgeHomeGhosts"
  | "badgesEnabled"
  | "extraBadgeStyle"
  | "rankingBadgeStyle"
  | "ribbonSide"
>

export interface PlaceSeparateRatingsInputs {
  CH: 432 | 750
  CW: 768 | 500
  badgeFont: "inter" | "barlow-condensed" | "oswald"
  badgeGeo: Partial<Record<BadgeGeometryFamily, BadgeGeometryBox>>
  badgeGeoItems: BadgeGeometryItem[]
  badgePw: 768 | 500
  customRowRendered: boolean
  effComingSoonSide: "left" | "right"
  effSepTopLight: boolean
  effectiveItemTransforms: Readonly<Record<string, BadgeItemTransform>>
  finalRankBadge: BadgeRender | null
  genreAtTop: boolean
  genreBadgeRect: { top: number; left: number; w: number; h: number; } | null
  glassLayers: Set<PosterComposite>
  input: GenerationInput
  isBottomStyle: boolean
  isCard: boolean
  isFresh: boolean
  isLandscape: boolean
  itemTransformsForSeparate: Readonly<{ [k: string]: BadgeItemTransform; }>
  notchEdge: "left" | "right"
  pushFam: (fam: "genre" | "quality" | "network" | "separate" | "rating", layer: PosterComposite) => void
  qualityStackAnchor: { top: number; centerX: number; leftCorner: boolean; boxTop: number; bottomRow: boolean; } | null
  ribbonLayout: ComingSoonRibbonLayout | null
  scaledBody: (body: { left: number; top: number; w: number; h: number; } | undefined, k: number) => { left: number; top: number; w: number; h: number; } | undefined
  sepColumnVariant: "pill" | "rings"
  sepOX: number
  sepOY: number
  /** `sepanc` manuale (posizione fissa della colonna), null = auto (segue la qualità). */
  separateManualAnchor: AnchorPosition | null
  sepSideNotch: "vetro" | "sfumato" | "crema" | "inchiostro" | null
  separateBadgeScaleEff: number
  separateInkSource: InkSource | null
  separateItemKey: string
  showComingSoon: boolean
  topBadge: { type: "extra"; label: string; } | { type: "rank"; rank: number; label: string; ribbonLabel?: string; } | null
  topRightAnchored: boolean
}

export async function placeSeparateRatings(ed: PlaceSeparateRatingsEditor, p: PlaceSeparateRatingsInputs): Promise<Pick<PlaceSeparateRatingsInputs, "separateInkSource">> {
  const {
    badgeHomeGhosts,
    badgesEnabled,
    extraBadgeStyle,
    rankingBadgeStyle,
    ribbonSide,
  } = ed
  const { CH, CW, badgeFont, badgeGeo, badgeGeoItems, badgePw, customRowRendered, effComingSoonSide, effSepTopLight, effectiveItemTransforms, finalRankBadge, genreAtTop, genreBadgeRect, glassLayers, input, isBottomStyle, isCard, isFresh, isLandscape, itemTransformsForSeparate, notchEdge, pushFam, qualityStackAnchor, ribbonLayout, scaledBody, sepColumnVariant, sepOX, sepOY, separateManualAnchor, sepSideNotch, separateBadgeScaleEff, separateItemKey, showComingSoon, topBadge, topRightAnchored } = p
  let { separateInkSource } = p
  if (badgesEnabled !== false && !customRowRendered && !isBottomStyle && input.separateRatings?.length && !isFresh && !isCard) {
    const items = input.separateRatings.slice(0, MAX_SEPARATE_RATINGS)
    const netPadX = Math.round(18 * CW / 380)
    const netBaseTop = Math.round(18 * CH / 570)
    // Senza qualità ma con nastro a destra, lo stack segue a sinistra come
    // farebbe la qualità (stessa condizione del blocco sopra). Vale anche
    // per il numerale specchiato a destra (stesso angolo occupato).
    const rightCorner = qualityStackAnchor
      ? qualityStackAnchor.leftCorner
      : ((isRibbonRankingStyle(rankingBadgeStyle) && ribbonSide === "right" && topBadge?.type === "rank" && !!finalRankBadge)
        || (showComingSoon && effComingSoonSide === "right" && !!ribbonLayout)
        || (topRightAnchored && !!finalRankBadge)
        || isTopBadgeNumberRightCorner({ topBadgeType: topBadge?.type, rankingBadgeStyle, extraBadgeStyle, ribbonSide, hasTopBadge: !!finalRankBadge }))
    // `column-notch-*`: UNA linguetta agganciata allo stesso bordo del gruppo
    // qualità, sotto la sua lastra.
    const sideNotch = sepSideNotch
    const stackKey = badgeCacheKey("separate", items.map((i) => `${i.id}${i.value}`).join(","), CW, badgeFont, effSepTopLight, separateBadgeScaleEff, separateItemKey, sepColumnVariant === "rings" ? "rings" : undefined, sideNotch ? `notch-${sideNotch}-${notchEdge}` : undefined)
    const cached = cacheGet<SeparateRatingStack>(stackKey)
    const stack = cached ?? await coalesceBadgeRender(stackKey, () =>
      (sideNotch
        ? renderSeparateRatingsSideNotch(items, badgePw, effSepTopLight, sideNotch, notchEdge, badgeFont, separateBadgeScaleEff)
        : renderSeparateRatingStack(items, badgePw, effSepTopLight, badgeFont, separateBadgeScaleEff, itemTransformsForSeparate, sepColumnVariant))
        .then((r) => { if (r) cacheSet(stackKey, r, ["badge"], BADGE_CACHE_TTL); return r })
    )
    // Linguetta: la LASTRA parte a un gap ottico sotto quella della qualità;
    // raccordo e pad ombra sopra la lastra salgono oltre l'ancora.
    const sideNotchGap = Math.round(8 * CW / 500)
    const sepBodyBottom = stack?.body ? stack.body.top + stack.body.h : (stack?.h ?? 0)
    const stackTop = sideNotch
      ? (qualityStackAnchor ? qualityStackAnchor.top + sideNotchGap : netBaseTop) - (stack?.body?.top ?? 0)
      : (qualityStackAnchor?.bottomRow ? qualityStackAnchor.boxTop - 6 - sepBodyBottom
        : (qualityStackAnchor ? qualityStackAnchor.top + 6 : netBaseTop - 10))
        + (isLandscape ? 0 : PORTRAIT_SEPARATE_SHIFT_Y)
    const fitted = stack ? await fitBadgeToCanvas(stack, CW, CH) : null
    // Contenimento colonna sopra il badge genere (o dentro il canvas senza
    // genere): SOLO shrink sull'overflow reale, mai per conteggio. La misura
    // riusa il placement finale voluto (stackTop + sepOY, clamp dentro il
    // canvas) e il bordo genere effettivo con gap 6px; senza genere il bordo
    // è il fondo canvas col margine genere (20*CH/570). Gruppi 1-5 che
    // entrano restano byte-identici a qualsiasi scala (nessun enlarge mai);
    // solo lo sforamento scala il bitmap in proporzione. Spazio nullo o
    // negativo (offset patologici) resta fuori scope: nessuna promessa di
    // zero overlap universale, si conserva la colonna leggibile.
    let stackFitted = fitted
    // Ancora manuale: nessuno shrink (overlap accettato, posizione fissa).
    if (stackFitted && !separateManualAnchor) {
      const intendedTop = Math.max(0, Math.min(Math.max(0, CH - 1), stackTop + sepOY))
      const bottomEdge = genreBadgeRect && !genreAtTop
        ? genreBadgeRect.top
        : CH - Math.round(20 * CH / 570)
      const maxStackH = bottomEdge - intendedTop - 6
      if (stackFitted.h > maxStackH && maxStackH > 0) {
        stackFitted = await scaleBitmapForLayout(stackFitted, (maxStackH / stackFitted.h) * 100)
      }
    }
    if (stackFitted) {
      // Ancora manuale (`sepanc`, colonna): box fisso via anchorRect con i margini
      // della qualità estesa (laterale netPadX, alto/basso netBaseTop); ignora
      // ancora qualità, lato nastro, Coming Soon e numerale.
      // Ancora sul box VISIBILE (bitmap meno pad ombra; linguetta: corpo della lastra),
      // poi riportato all'origine della bitmap.
      const manualPos = separateManualAnchor ? (() => {
        const k = stack && stack.w > 0 ? stackFitted.w / stack.w : 1
        const padX = Math.round(SEPARATE_SHADOW_PAD * k)
        const vis = (sideNotch && stack ? scaledBody(stack.body, stackFitted.h / stack.h) : undefined)
          ?? { left: padX, top: 0, w: stackFitted.w - 2 * padX, h: stackFitted.h }
        const r = anchorRect(separateManualAnchor, { canvasW: CW, canvasH: CH, w: vis.w, h: vis.h, marginX: netPadX, marginTop: netBaseTop, marginBottom: netBaseTop })
        return { left: r.left - vis.left, top: r.top - vis.top }
      })() : null
      const leftPos = sideNotch
        ? (notchEdge === "right" ? CW - stackFitted.w : 0)
        : manualPos
          ? manualPos.left
        : qualityStackAnchor
          ? Math.round(qualityStackAnchor.centerX - stackFitted.w / 2)
          : (rightCorner ? netPadX : Math.round(CW - netPadX + 10 - stackFitted.w))
      // Clamp dentro il canvas come gli altri badge (a offset 0 identico allo storico).
      // La linguetta resta agganciata al bordo (offset X ignorato, come la
      // qualità notch) e il raccordo superiore può salire oltre il bordo alto.
      const sepLeft = sideNotch ? leftPos : Math.max(0, Math.min(CW - stackFitted.w, leftPos + sepOX))
      const topBase = manualPos ? manualPos.top : stackTop
      const sepTop = sideNotch
        ? Math.min(CH - stackFitted.h, topBase + sepOY)
        : Math.max(0, Math.min(CH - stackFitted.h, topBase + sepOY))
      const sepLayer = { input: stackFitted.png, top: sepTop, left: sepLeft }
      pushFam("separate", sepLayer)
      if (sideNotch === "vetro") glassLayers.add(sepLayer)
      separateInkSource = {
        png: stackFitted.png,
        left: sepLeft,
        top: sepTop,
        body: sideNotch && stack ? scaledBody(stack.body, stackFitted.h / stack.h) : undefined,
      }
      badgeGeo.separate = { top: sepTop, left: sepLeft, w: stackFitted.w, h: stackFitted.h }
      // Per-item corrections of the single pills: the column keeps its
      // automatic anchor/offset/fit (nothing else moves); a corrected pill is
      // composited on its own at the transformed slot, mapped through the
      // final placement + shrink ratio of the stack bitmap.
      const stackItemScale = stack && stack.w > 0 ? stackFitted.w / stack.w : 1
      for (const item of stack?.items ?? []) {
        const slot = {
          top: sepTop + item.top * stackItemScale,
          left: sepLeft + item.left * stackItemScale,
          w: item.w * stackItemScale,
          h: item.h * stackItemScale,
        }
        const itemTransform = badgeItemTransform(effectiveItemTransforms, item.id)
        // A pill also carries the correction of its PAINTED POSITION (the SLOT
        // this renderer already applied), so a slot-tuned pill reads as tuned
        // and an untouched one reads as automatic.
        const slotTransform = badgeItemTransform(effectiveItemTransforms, ratingSlotItemId(item.slot ?? 0) ?? "")
        const placed = applyBadgeItemTransform(slot, itemTransform)
        if (item.png) {
          const png =
            placed.w === item.w && placed.h === item.h
              ? item.png
              : await sharp(item.png).resize(placed.w, placed.h).toBuffer()
          pushFam("separate", { input: png, top: placed.top, left: placed.left })
        }
        badgeGeoItems.push({
          id: item.id,
          family: "separate",
          top: placed.top,
          left: placed.left,
          w: placed.w,
          h: placed.h,
          custom:
            !isNeutralBadgeItemTransform(itemTransform) || !isNeutralBadgeItemTransform(slotTransform),
        })
      }
      // Empty SLOT positions (preview geometry only): box-only handles for the
      // painted-position slots this column does not fill. Same mapping as a
      // painted pill (group space → placed bitmap), no png, never a pixel
      // change; the Stremio render path never asks for them (`?ghosts=1` is a
      // preview diagnostic). The ghost's own stored slot correction is applied
      // here exactly once (the renderer reports the automatic box).
      if (badgeHomeGhosts) {
        for (const ghost of stack?.slotGhosts ?? []) {
          const slotTransform = badgeItemTransform(effectiveItemTransforms, ghost.id)
          const placed = applyBadgeItemTransform(
            {
              top: sepTop + ghost.top * stackItemScale,
              left: sepLeft + ghost.left * stackItemScale,
              w: ghost.w * stackItemScale,
              h: ghost.h * stackItemScale,
            },
            slotTransform,
          )
          badgeGeoItems.push({
            id: ghost.id,
            family: "separate",
            top: placed.top,
            left: placed.left,
            w: placed.w,
            h: placed.h,
            custom: !isNeutralBadgeItemTransform(slotTransform),
            ghost: true,
          })
        }
      }
    }
  }
  return { separateInkSource }
}
