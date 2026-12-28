import sharp from "sharp"
import type { GenerationInput } from "./poster-generation-input"
import { anchorCol, anchorRect, anchorRow, isActiveQualityAnchor } from "./badge-anchor"
import { type BadgeFrame, BADGE_FRAME_REGISTRY, containScale, frameToPx } from "./badge-frame"
import { type BadgeItemTransform, applyBadgeItemTransform, badgeItemTransform, homeIdForPainted, isNeutralBadgeItemTransform } from "./badge-item-transforms"
import { type BadgeGeometryBox, type BadgeGeometryFamily, type BadgeGeometryItem, NETWORK_LOGO_SHIFT_Y, isTopBadgeNumberRightCorner } from "./badge-layout"
import { isMergedQualityStrip, isRibbonRankingStyle } from "./badge-styles"
import { TOP_SHADOW_PAD } from "./badge-svg-shared"
import { type InkSource, rectsOverlap } from "./poster-layout-helpers"
import { type BadgeRender, PosterComposite } from "./poster-render-helpers"
import type { QualityBadgeGroupResult } from "./quality-badges"
import type { ComingSoonRibbonLayout } from "./svg-badge"

/**
 * Quality / age / A-V formats column: renders the stack, resolves its\nanchor and records its ink geometry.
 *
 * Extracted verbatim from generatePosterBuffer (step 6); the render state it
 * reads is passed in, and the locals it reassigns come back in the result.
 */
export type PlaceQualityStackEditor = Pick<GenerationInput,
  | "badgeHomeGhosts"
  | "extraBadgeStyle"
  | "qualityBadgeOffsetX"
  | "qualityBadgeOffsetY"
  | "rankingBadgeStyle"
  | "ribbonSide"
>

export interface PlaceQualityStackInputs {
  CH: 432 | 750
  CW: 500 | 768
  badgeGeo: Partial<Record<BadgeGeometryFamily, BadgeGeometryBox>>
  badgeGeoItems: BadgeGeometryItem[]
  displaced: Set<"genre" | "quality" | "network" | "separate" | "rating">
  effComingSoonSide: "left" | "right"
  effQualityBadgeStyle: "editoriale" | "gerarchia" | "filetto" | "notch-crema" | "notch-vetro" | "notch-inchiostro" | "notch-sfumato" | "standard" | "mono" | "color" | "knockout" | "premium" | "nova" | "gradient" | "outline" | "strip" | "naked" | "artwork" | "cinema" | null | undefined
  effQualityGroupLayout: "stacked" | "row"
  effectiveItemTransforms: Readonly<Record<string, BadgeItemTransform>>
  finalRankBadge: BadgeRender | null
  glassLayers: Set<PosterComposite>
  groupNotch: "vetro" | "sfumato" | "crema" | "inchiostro" | null
  landscapeSharedTopLine: boolean
  logoResult: { readonly input: Buffer<ArrayBufferLike>; readonly top: number; readonly left: number; readonly w: number; readonly h: number; } | null
  logoTopAnchored: boolean
  netAnchoredRight: boolean
  netTopLeftBottom: number | null
  networkLogoForLayout: { png: Buffer; w: number; h: number; networkKey: string; matchedName: string; } | null
  notchEdge: "left" | "right"
  /** Edge the tab would take without its frame: what the separate column follows. */
  notchEdgeAuto: "left" | "right"
  pushFam: (fam: "genre" | "quality" | "network" | "separate" | "rating", layer: PosterComposite) => void
  qualityAnchorEff: "auto" | "tl" | "tc" | "tr" | "ml" | "mc" | "mr" | "bl" | "bc" | "br"
  qualityBadgeResult: QualityBadgeGroupResult | null
  qualityFrame: BadgeFrame | null
  qualityDetachedInk: Map<string, InkSource>
  qualityInkSource: InkSource | null
  qualityManual: boolean
  qualityStackAnchor: { top: number; centerX: number; leftCorner: boolean; boxTop: number; bottomRow: boolean; } | null
  ribbonLayout: ComingSoonRibbonLayout | null
  safeQualityBadgeResult: QualityBadgeGroupResult | null
  scaledBody: (body: { left: number; top: number; w: number; h: number; } | undefined, k: number) => { left: number; top: number; w: number; h: number; } | undefined
  showComingSoon: boolean
  topAnchorRankRect: { left: number; top: number; w: number; h: number; } | null
  topBadge: { type: "extra"; label: string; } | { type: "rank"; rank: number; label: string; ribbonLabel?: string; } | null
  topCenterRect: { left: number; top: number; w: number; h: number; } | null
  topRightAnchored: boolean
}

export async function placeQualityStack(ed: PlaceQualityStackEditor, p: PlaceQualityStackInputs): Promise<Pick<PlaceQualityStackInputs, "qualityInkSource" | "qualityStackAnchor">> {
  const {
    badgeHomeGhosts,
    extraBadgeStyle,
    qualityBadgeOffsetX,
    qualityBadgeOffsetY,
    rankingBadgeStyle,
    ribbonSide,
  } = ed
  const { CH, CW, badgeGeo, badgeGeoItems, displaced, effComingSoonSide, effQualityBadgeStyle, effQualityGroupLayout, effectiveItemTransforms, finalRankBadge, glassLayers, groupNotch, landscapeSharedTopLine, logoResult, logoTopAnchored, netAnchoredRight, netTopLeftBottom, networkLogoForLayout, notchEdge, notchEdgeAuto, pushFam, qualityAnchorEff, qualityBadgeResult, qualityDetachedInk, qualityFrame, qualityManual, ribbonLayout, safeQualityBadgeResult, scaledBody, showComingSoon, topAnchorRankRect, topBadge, topCenterRect, topRightAnchored } = p
  let { qualityInkSource, qualityStackAnchor } = p
  if (safeQualityBadgeResult) {
    const netBaseTop = Math.round(18 * CH / 570)
    const netPadX = Math.round(18 * CW / 380)
    const isNetflixRight = isRibbonRankingStyle(rankingBadgeStyle) && ribbonSide === "right" && topBadge?.type === "rank"
    const isComingSoonRight = showComingSoon && effComingSoonSide === "right" && !!ribbonLayout
    // Number mirrored right occupies the top-right corner exactly like a
    // right ribbon: the quality pill moves left instead of overlapping the
    // bare digits (shrink-in-place bottoms out at 0.55x and still collides).
    // Follows the effective top-badge style (same source as the separate
    // stack below): an explicit extra style never mirrors, so quality and
    // stack stay on the same corner.
    const isNumberRight = (topRightAnchored && !!finalRankBadge) || isTopBadgeNumberRightCorner({
      topBadgeType: topBadge?.type,
      rankingBadgeStyle,
      extraBadgeStyle,
      ribbonSide,
      hasTopBadge: !!finalRankBadge,
    })
    // Network "in alto" finito a destra: la qualità trasloca a sinistra
    // come col nastro a destra (stesso branch, niente overlap sull'angolo).
    // Ancora attiva: "tl" = angolo sinistro (ramo storico "nastro a destra":
    // sotto il network se a sinistra), "tr" = angolo destro. Auto = storico.
    // Colonna dell'ancora: `l` = lato sinistro (ramo "nastro a destra"), `r` = destro,
    // `c` = centrale (fisso, nessun lato). Auto = storico.
    const qualityCol = isActiveQualityAnchor(qualityAnchorEff) ? anchorCol(qualityAnchorEff) : null
    const isRightRibbonCorner = qualityCol === "l" ? true : qualityCol === "r" || qualityCol === "c" ? false : ((isNetflixRight && !!finalRankBadge) || isComingSoonRight || (!!networkLogoForLayout && netAnchoredRight) || isNumberRight)

    // Ancoraggio base portrait: top = netBaseTop - 10 + 5 (storia editoriale:
    // era -20); con i default di fabbrica (qoy +6) il box visibile cade a 39px
    // = inchiostro network (griglia superiore unica).
    // A2 landscape (network + qualità entrambi disegnati): il box visibile va
    // SULLA linea condivisa `netBaseTop + NETWORK_LOGO_SHIFT_Y` (24px @768×432)
    // — il network sottrae il proprio pad ombra dall'anchor, la qualità assorbe
    // qui il proprio TOP_SHADOW_PAD. Stessa riga del network, mai più invertita.
    // Griglia laterale a box: il respiro del box qualità è uguale a quello del
    // network (netPadX) su entrambi i lati. Il bitmap include il padding ombra
    // simmetrico: il pad scala col rapporto w finale/w render.
    // Lo stacking sotto il logo network resta invariato (lì conta non
    // sovrapporsi, non la misura).
    let qPad = qualityBadgeResult?.w
      ? Math.round(TOP_SHADOW_PAD * safeQualityBadgeResult.w / qualityBadgeResult.w)
      : TOP_SHADOW_PAD
    const sharedTopLineTop = netBaseTop + NETWORK_LOGO_SHIFT_Y - TOP_SHADOW_PAD
    let top = landscapeSharedTopLine ? sharedTopLineTop : netBaseTop - 10 + 5
    // Linguette: il lato dritto coincide con l'ultima colonna (right) o con
    // la prima (left) del bitmap di gruppo — niente margine netPadX e niente
    // pad ombra sull'asse di aggancio.
    let left = groupNotch
      ? (notchEdgeAuto === "right" ? CW - safeQualityBadgeResult.w : 0)
      : isRightRibbonCorner
        ? netPadX - qPad
        : CW - netPadX - (safeQualityBadgeResult.w - qPad)
    let finalQualityBadge = safeQualityBadgeResult

    // Ancora manuale: nessuno stacking sotto il network (la qualità resta
    // nell'angolo scelto + offset; il network può coprirla).
    if (isRightRibbonCorner && !qualityManual) {
      // Nastro a destra (Netflix o Coming Soon): qualità a sinistra, speculare
      // all'angolo destro standard — impilata sotto il logo network se presente.
      if (netTopLeftBottom !== null) {
        top = netTopLeftBottom + Math.round(6 * CH / 570)
      }
    }

    // Logo ancorato sul bordo alto: se il box visibile della qualità (bitmap
    // senza il padding ombra) lo copre, scende SOTTO il logo — il logo non si
    // muove mai. Senza ancora attiva il ramo non esiste (percorso storico).
    // Ancora manuale della qualità: nessuno scalino, sovrapposizione accettata.
    if (logoTopAnchored && logoResult && !qualityManual) {
      const qVisible = {
        left: left + qualityBadgeOffsetX + qPad,
        top: top + qualityBadgeOffsetY + qPad,
        w: finalQualityBadge.w - 2 * qPad,
        h: finalQualityBadge.h - 2 * qPad,
      }
      if (rectsOverlap(qVisible, logoResult, 6)) {
        displaced.add("quality")
        top = logoResult.top + logoResult.h + Math.round(6 * CH / 570) - qPad - qualityBadgeOffsetY
      }
    }
    // Ancora attiva: la qualità che copre il corpo rank scende sotto di lui
    // (stessa asse del logo ancorato; il rank non si muove mai).
    if (topAnchorRankRect && !qualityManual) {
      const dropBlockers = [topAnchorRankRect, ...(logoResult ? [logoResult] : [])]
      for (let pass = 0; pass < 2; pass++) {
        let moved = false
        for (const b of dropBlockers) {
          const qBox = {
            left: left + qualityBadgeOffsetX + qPad,
            top: top + qualityBadgeOffsetY + qPad,
            w: finalQualityBadge.w - 2 * qPad,
            h: finalQualityBadge.h - 2 * qPad,
          }
          if (rectsOverlap(qBox, b, 6)) {
            displaced.add("quality")
            top = b.top + b.h + Math.round(6 * CH / 570) - qPad - qualityBadgeOffsetY
            moved = true
          }
        }
        if (!moved) break
      }
    }

    // Ancora manuale: la qualità non si rimpicciolisce per il badge centrale.
    if (topCenterRect && !qualityManual) {
      const rankL = topCenterRect.left
      const rankR = topCenterRect.left + topCenterRect.w
      const rankB = topCenterRect.top + topCenterRect.h
      let curW = finalQualityBadge.w
      let curH = finalQualityBadge.h
      let curPng = finalQualityBadge.png
      let curLeft = left
      const overlapsRank = () =>
        curLeft < rankR + 6 && curLeft + curW > rankL - 6 && top < rankB + 4 && top + curH > netBaseTop - 4
      if (overlapsRank()) {
        displaced.add("quality")
        let scale = 1
        const minScale = 0.55
        while (scale > minScale && overlapsRank()) {
          scale -= 0.07
          if (scale < minScale) scale = minScale
          const newW = Math.max(1, Math.round(safeQualityBadgeResult.w * scale))
          const newH = Math.max(1, Math.round(safeQualityBadgeResult.h * scale))
          if (newW === curW && newH === curH) break
          curW = newW
          curH = newH
          curPng = await sharp(safeQualityBadgeResult.png).resize(newW, newH).toBuffer()
          // Lo shrink scala anche il pad: l'ancora resta a box.
          const curPad = Math.round(qPad * scale)
          curLeft = groupNotch
            ? (notchEdgeAuto === "right" ? CW - curW : 0)
            : isRightRibbonCorner ? netPadX - curPad : CW - netPadX - (curW - curPad)
          if (scale <= minScale) break
        }
        finalQualityBadge = { ...finalQualityBadge, png: curPng, w: curW, h: curH }
        left = curLeft
      }
    }

    // Ancora qualità a posizione fissa esteso (tc/ml/mc/mr/bl/bc/br): il box
    // VISIBILE (bitmap meno pad ombra) va a `anchorRect` con margine laterale
    // netPadX e margine alto/basso = quota storica del box qualità (top line).
    // tl/tr restano sul percorso storico sopra (byte-identico).
    if (isActiveQualityAnchor(qualityAnchorEff) && qualityAnchorEff !== "tl" && qualityAnchorEff !== "tr") {
      const qTopMargin = (landscapeSharedTopLine ? netBaseTop + NETWORK_LOGO_SHIFT_Y : netBaseTop - 10 + 5) + qPad
      const visW = finalQualityBadge.w - 2 * qPad
      const visH = finalQualityBadge.h - 2 * qPad
      const fixed = anchorRect(qualityAnchorEff, {
        canvasW: CW, canvasH: CH, w: visW, h: visH,
        marginX: netPadX, marginTop: qTopMargin, marginBottom: qTopMargin,
      })
      left = fixed.left - qPad
      top = fixed.top - qPad
    }

    // Cornice `qfr` (portrait, Standard, senza linguetta): il box VISIBILE
    // (bitmap meno pad ombra) è contenuto nella cornice e centrato (ingrandito
    // fino al tetto `maxUpscale` del registry). Il bitmap scala con lo stesso
    // fattore (pad incluso). Gli offset X/Y non si applicano: la cornice è la posizione.
    let effOX = qualityBadgeOffsetX
    let effOY = qualityBadgeOffsetY
    let qualityFramedLeftCorner: boolean | null = null
    // Framed tab: the separate column keeps stacking on the UNFRAMED placement,
    // so dragging the tab never drags the column.
    const unframedTab = qualityFrame && groupNotch
      ? { badge: finalQualityBadge, pad: qPad, top: top + qualityBadgeOffsetY, left: notchEdgeAuto === "right" ? CW - finalQualityBadge.w : 0 }
      : null
    if (qualityFrame) {
      const box = frameToPx(qualityFrame, CW, CH)
      // A tab is sized on its visible plate (the box the editor frames), not on
      // the bitmap with its empty flares and column canvas.
      const plate = () => groupNotch && qualityBadgeResult?.body
        ? scaledBody(qualityBadgeResult.body, finalQualityBadge.w / qualityBadgeResult.w)
        : undefined
      const natural = plate()
      const s = containScale(natural?.w ?? finalQualityBadge.w - 2 * qPad, natural?.h ?? finalQualityBadge.h - 2 * qPad, box.w, box.h, BADGE_FRAME_REGISTRY.quality.shapes.poster.maxUpscale)
      if (s !== 1) {
        const newW = Math.max(1, Math.round(finalQualityBadge.w * s))
        const newH = Math.max(1, Math.round(finalQualityBadge.h * s))
        const png = await sharp(finalQualityBadge.png).resize(newW, newH).png({ compressionLevel: 1 }).toBuffer()
        finalQualityBadge = { ...finalQualityBadge, png, w: newW, h: newH }
        qPad = Math.round(qPad * s)
      }
      const visLeft = box.left + Math.round((box.w - (finalQualityBadge.w - 2 * qPad)) / 2)
      const visTop = box.top + Math.round((box.h - (finalQualityBadge.h - 2 * qPad)) / 2)
      left = visLeft - qPad
      top = visTop - qPad
      // Linguetta: la cornice sceglie lato (notchEdge, già risolto) e altezza;
      // il lato dritto resta incollato al bordo del poster.
      if (groupNotch) left = notchEdge === "right" ? CW - finalQualityBadge.w : 0
      const tab = plate()
      if (tab) top = box.top + Math.round((box.h - tab.h) / 2) - tab.top
      effOX = 0
      effOY = 0
      qualityFramedLeftCorner = groupNotch ? notchEdge === "left" : box.left + box.w / 2 < CW / 2
    }

    // Offset applicato DOPO lo shrink anti-overlap (che ragiona sulla
    // posizione ancorata). Sulle linguette l'offset X è ignorato: il raccordo
    // resta agganciato al bordo, come il genere notch ignora l'offset Y.
    const qualityLeftFinal = left + (groupNotch ? 0 : effOX)
    const qualityLayer: PosterComposite = {
      input: finalQualityBadge.png,
      top: top + effOY,
      left: qualityLeftFinal,
    }
    pushFam("quality", qualityLayer)
    // Vetro reale sotto la linguetta: il solo velo SVG non sfoca l'artwork.
    if (groupNotch === "vetro") glassLayers.add(qualityLayer)
    const qualityGroupTop = top + effOY
    const qualityGroupLeft = qualityLeftFinal
    // Per-item corrections: the group keeps its automatic anchor/offset/scale
    // (nothing else ever moves); a corrected element is composited on its own
    // at the transformed box. The ratio maps the group bitmap's own space
    // (where the item boxes live) onto the placed bitmap.
    const qualityItemScale = qualityBadgeResult && qualityBadgeResult.w > 0 ? finalQualityBadge.w / qualityBadgeResult.w : 1
    // `strip` + `row` is ONE merged plate: a single slice can never detach, so
    // this report publishes only the GROUP box — no `quality:*` per-item handle
    // and no home ghost (a merged plate has no empty homes). Every other
    // combination (any style stacked, strip stacked included) is a per-mark
    // stack: items and empty-home ghosts are published normally.
    const qualityGroupIsStrip = isMergedQualityStrip(effQualityBadgeStyle, effQualityGroupLayout)
    const qualityReportedItems = qualityGroupIsStrip ? [] : safeQualityBadgeResult.items
    for (const item of qualityReportedItems) {
      const reported = {
        top: qualityGroupTop + item.top * qualityItemScale,
        left: qualityGroupLeft + item.left * qualityItemScale,
        w: item.w * qualityItemScale,
        h: item.h * qualityItemScale,
      }
      // Cornice qualità esplicita: vince sulle correzioni per-item (neutro).
      const itemTransform = qualityFrame ? null : badgeItemTransform(effectiveItemTransforms, item.id)
      const placed = applyBadgeItemTransform(reported, itemTransform)
      if (item.png) {
        const png =
          placed.w === item.w && placed.h === item.h
            ? item.png
            : await sharp(item.png).resize(placed.w, placed.h).toBuffer()
        pushFam("quality", { input: png, top: placed.top, left: placed.left })
        qualityDetachedInk.set(item.id, { png, left: placed.left, top: placed.top })
      }
      badgeGeoItems.push({
        id: item.id,
        family: "quality",
        top: placed.top,
        left: placed.left,
        w: placed.w,
        h: placed.h,
        ...(item.homeBase
          ? { homeShift: { x: (item.homeBase.left - item.left) * qualityItemScale, y: (item.homeBase.top - item.top) * qualityItemScale } }
          : {}),
        // A home correction moves the badge on BOTH surfaces, so a tuned home
        // must read as tuned here too (the editor marks custom handles).
        custom:
          !isNeutralBadgeItemTransform(itemTransform) ||
          !isNeutralBadgeItemTransform(badgeItemTransform(effectiveItemTransforms, homeIdForPainted(item.id) ?? "")),
      })
    }
    // Empty HOMES (preview geometry only): box-only handles for the content
    // groups this render does not paint. Same mapping as a painted element
    // (group space → placed bitmap), no png, never a pixel change. The Stremio
    // render path never asks for them (`?ghosts=1` is a preview diagnostic).
    if (badgeHomeGhosts) {
      for (const ghost of safeQualityBadgeResult.homeGhosts ?? []) {
        const homeTransform = qualityFrame ? null : badgeItemTransform(effectiveItemTransforms, ghost.id)
        const box = {
          top: qualityGroupTop + ghost.top * qualityItemScale,
          left: qualityGroupLeft + ghost.left * qualityItemScale,
          w: ghost.w * qualityItemScale,
          h: ghost.h * qualityItemScale,
        }
        const placed = applyBadgeItemTransform(box, homeTransform)
        badgeGeoItems.push({
          id: ghost.id,
          family: "quality",
          top: placed.top,
          left: placed.left,
          w: placed.w,
          h: placed.h,
          custom: !isNeutralBadgeItemTransform(homeTransform),
          ghost: true,
        })
      }
    }
    badgeGeo.quality = {
      top: top + effOY,
      left: qualityLeftFinal,
      w: finalQualityBadge.w,
      h: finalQualityBadge.h,
    }
    qualityInkSource = {
      png: finalQualityBadge.png,
      left: qualityLeftFinal,
      top: top + effOY,
      body: groupNotch && qualityBadgeResult ? scaledBody(qualityBadgeResult.body, finalQualityBadge.h / qualityBadgeResult.h) : undefined,
      // Stesso rettangolo visibile usato dal contenimento cornice (bitmap - qPad).
      frameBox: { left: qualityLeftFinal + qPad, top: top + effOY + qPad, w: finalQualityBadge.w - 2 * qPad, h: finalQualityBadge.h - 2 * qPad },
    }
    // Ancoraggio della colonna separati: sotto il box visibile del badge
    // qualita (asse centrale allineato) con gap ottico 6px. L'ancora sottrae
    // il padding ombra inferiore (in scala): prima lo stack partiva dal fondo
    // bitmap + 5, cioe ~19px di vuoto sotto la capsula.
    // Senza qualita lo stack sale al top (vedi sotto).
    const anchorBadge = unframedTab?.badge ?? finalQualityBadge
    const anchorPad = unframedTab?.pad ?? qPad
    const anchorTop = unframedTab?.top ?? top + effOY
    const qBottomPad = qualityBadgeResult?.h
      ? Math.round(TOP_SHADOW_PAD * anchorBadge.h / qualityBadgeResult.h)
      : TOP_SHADOW_PAD
    // Gruppo notch: l'ancora è il fondo della LASTRA (sotto ci sono raccordo
    // e pad ombra), scalato con la bitmap finale.
    const qNotchBody = groupNotch && qualityBadgeResult?.body ? qualityBadgeResult.body : null
    qualityStackAnchor = {
      top: qNotchBody && qualityBadgeResult
        ? anchorTop + Math.round((qNotchBody.top + qNotchBody.h) * anchorBadge.h / qualityBadgeResult.h)
        : anchorTop + anchorBadge.h - qBottomPad,
      centerX: (unframedTab?.left ?? qualityLeftFinal) + anchorBadge.w / 2,
      leftCorner: unframedTab ? isRightRibbonCorner : qualityFramedLeftCorner ?? isRightRibbonCorner,
      boxTop: anchorTop + anchorPad,
      bottomRow: isActiveQualityAnchor(qualityAnchorEff) && anchorRow(qualityAnchorEff) === "b",
    }
  }
  return { qualityInkSource, qualityStackAnchor }
}
