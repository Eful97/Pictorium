import { resizeBadgePng } from "./badge-redraw"
import sharp from "sharp"
import type { GenerationInput } from "./poster-generation-input"
import { anchorRect, isAnchorPosition } from "./badge-anchor"
import { type BadgeFrame, containScale, frameShapeSpec, frameToPx } from "./badge-frame"
import { type CornerRankRect, NETWORK_ABOVE_LOGO_LIFT, NETWORK_LOGO_SHIFT_Y, type NetworkGeometry, cornerNetworkAboveTitle, isCornerAnchoredStyle, stackNetworkBelowCornerRank } from "./badge-layout"
import { isRibbonRankingStyle } from "./badge-styles"
import { rectsOverlap } from "./poster-layout-helpers"
import { BadgeRender, type PosterComposite, badgeBody, fitBadgeToCanvas, scaleBadgeBleed } from "./poster-render-helpers"
import type { ComingSoonRibbonLayout } from "./svg-badge"

/**
 * Network / studio logo (or where-to-watch providers): resolves the anchor,\nthe collision with the ranking ribbon and the quality column, and places it.
 *
 * Extracted verbatim from generatePosterBuffer (step 6); the render state it
 * reads is passed in, and the locals it reassigns come back in the result.
 */
export type PlaceNetworkLogoEditor = Pick<GenerationInput,
  | "networkFixedX"
  | "networkFixedY"
  | "networkLogoOffsetX"
  | "networkLogoOffsetY"
  | "rankingBadgeStyle"
  | "ribbonSide"
>

export interface PlaceNetworkLogoInputs {
  CH: 432 | 750
  CW: 500 | 768
  displaced: Set<"genre" | "quality" | "network" | "separate" | "rating">
  effComingSoonSide: "left" | "right"
  finalRankBadge: BadgeRender | null
  finalRankLeft: number | null
  finalRankTop: number
  genreOnTop: boolean
  isCard: boolean
  isFixedNetwork: boolean
  isFresh: boolean
  isLandscape: boolean
  isLandscapeLeft: boolean
  landscapeSharedTopLine: boolean
  logoResult: { readonly input: Buffer<ArrayBufferLike>; readonly top: number; readonly left: number; readonly w: number; readonly h: number; } | null
  logoTopAnchored: boolean
  netAnchoredRight: boolean
  netForceTop: boolean
  netGeo: NetworkGeometry | null
  netShadowPad: number
  netTopLeftBottom: number | null
  networkLogoForLayout: { png: Buffer; w: number; h: number; networkKey: string; matchedName: string; } | null
  networkFrame: BadgeFrame | null
  networkLogoPosition: "auto" | "tl" | "tc" | "tr" | "ml" | "mc" | "mr" | "bl" | "bc" | "br" | "above" | "below" | "top"
  networkManual: boolean
  pushFam: (fam: "genre" | "quality" | "network" | "separate" | "rating", layer: PosterComposite) => void
  ribbonLayout: ComingSoonRibbonLayout | null
  safeComingSoonResult: { png: Buffer; w: number; h: number; } | { png: Buffer; w: number; h: number; } | null
  showComingSoon: boolean
  topAnchorRankRect: { left: number; top: number; w: number; h: number; } | null
  topBadge: { type: "extra"; label: string; } | { type: "rank"; rank: number; label: string; ribbonLabel?: string; } | null
  topBadgeStyle: "number" | "pill" | "colored" | "bordo" | "vetro" | "tinta" | "sfumato" | "split" | "editoriale" | "notch-crema" | "notch-vetro" | "notch-inchiostro" | "notch-sfumato" | "credits" | "default" | "netflix" | "netflix-color" | "corner" | "costola" | "gigante" | "misura"
  topCenterRect: { left: number; top: number; w: number; h: number; } | null
}

export async function placeNetworkLogo(ed: PlaceNetworkLogoEditor, p: PlaceNetworkLogoInputs): Promise<Pick<PlaceNetworkLogoInputs, "netAnchoredRight" | "netGeo" | "netTopLeftBottom">> {
  const {
    networkFixedX,
    networkFixedY,
    networkLogoOffsetX,
    networkLogoOffsetY,
    rankingBadgeStyle,
    ribbonSide,
  } = ed
  const { CH, CW, displaced, effComingSoonSide, finalRankBadge, finalRankLeft, finalRankTop, genreOnTop, isCard, isFixedNetwork, isFresh, isLandscape, isLandscapeLeft, landscapeSharedTopLine, logoResult, logoTopAnchored, netForceTop, netShadowPad, networkFrame, networkLogoForLayout, networkLogoPosition, networkManual, pushFam, ribbonLayout, safeComingSoonResult, showComingSoon, topAnchorRankRect, topBadge, topBadgeStyle, topCenterRect } = p
  let { netAnchoredRight, netGeo, netTopLeftBottom } = p
  if (networkLogoForLayout && !isFresh && !isCard) {
    const gap = Math.round(6 * CH / 570)
    let fittedRaw = await fitBadgeToCanvas(networkLogoForLayout, CW, CH)
    if (fittedRaw) {
      let top: number
      let left: number
      const isNetflixRibbon = isRibbonRankingStyle(rankingBadgeStyle) && topBadge?.type === "rank"
      const hasComingSoonCorner = showComingSoon && !!ribbonLayout && !!safeComingSoonResult
      const netPadX = Math.round(18 * CW / 380)
      // A2: in landscape con entrambi disegnati l'anchor scende del pad ombra
      // network (vedi `landscapeSharedTopLine`): l'inchiostro finisce sulla
      // linea condivisa, allineato al box visibile della qualità.
      const netPadY = Math.round(18 * CH / 570) - (landscapeSharedTopLine ? netShadowPad : 0)
      // Corner rank rect for the below-pill network stacking (null unless a
      // corner rank badge was rendered). Corner-style only. Visible body:
      // the bleed never participates in collisions.
      const finalRankBody = finalRankBadge ? badgeBody(finalRankBadge) : null
      const cornerRankRect: CornerRankRect | null =
        finalRankBadge && finalRankLeft !== null && finalRankBody
          ? { left: finalRankLeft, top: finalRankTop, w: finalRankBody.w, h: finalRankBody.h }
          : null
      // Anchored network size for the collision check (insertions run before
      // any shrink, so this is the full-size box).
      const netRawW = fittedRaw.w
      const netRawH = fittedRaw.h
      const stackBelowCornerRank = (top: number, left: number): { top: number; left: number } => {
        const stacked = stackNetworkBelowCornerRank({
          rankingBadgeStyle: topBadgeStyle,
          hasTopBadge: !!topBadge,
          rank: cornerRankRect,
          netLeft: left,
          netTop: top,
          netW: netRawW,
          netH: netRawH,
          gap,
        })
        if (stacked !== null) displaced.add("network")
        return stacked !== null ? { top: stacked, left: netPadX } : { top, left }
      }

      // Vista Stremio: il logo network specchia a destra quando l'angolo
      // destro è occupato — di fianco al nastro rank (come a sinistra in
      // vista Nuvio), sotto il Coming Soon (come a sinistra). La qualità va
      // già a sinistra in quei casi. Senza occupante destro resta a sinistra
      // (coesistenza pacifica con la qualità top-right).
      const rightRankRibbonOccupied =
        (isRibbonRankingStyle(rankingBadgeStyle) && topBadge?.type === "rank" &&
          ribbonSide === "right" &&
          !!finalRankBadge)
      const comingSoonRightOccupied = showComingSoon && !!ribbonLayout && !!safeComingSoonResult && effComingSoonSide === "right"
      const rightRankRibbonLeft = rightRankRibbonOccupied && finalRankBadge && finalRankLeft !== null ? finalRankLeft : null
      const mirrorNetworkBeside = rightRankRibbonLeft !== null
      const mirrorNetworkBelow = !mirrorNetworkBeside && comingSoonRightOccupied
      const comingSoonRightBottom = (comingSoonRightOccupied && ribbonLayout) ? ribbonLayout.extent : 0
      const rightAnchoredLeft = Math.max(0, CW - fittedRaw.w - netPadX)

      // Il badge centrale resta invariato: se si sovrappone al network,
      // rimpicciolisce il network (fino a 0.55x). B2: la scala finale è
      // calcolata aritmeticamente (l'overlap dipende solo da w/h, funzioni
      // deterministiche della scala) + UN solo resize — prima ogni step
      // intermedio faceva un resize sharp poi scartato (fino a ~7).
      const shrinkToAvoidRank = async <T extends BadgeRender>(box: T, top: number, left: number): Promise<T> => {
        if (topCenterRect) {
          const rankL = topCenterRect.left
          const rankR = topCenterRect.left + topCenterRect.w
          const rankB = topCenterRect.top + topCenterRect.h
          const overlapsAt = (w: number, h: number) =>
            left < rankR + 6 && left + w > rankL - 6 && top < rankB + 4 && top + h > netPadY - 4
          let scale = 1
          const minScale = 0.55
          let curW = box.w
          let curH = box.h
          while (scale > minScale && overlapsAt(curW, curH)) {
            scale -= 0.07
            if (scale < minScale) scale = minScale
            const newW = Math.max(1, Math.round(box.w * scale))
            const newH = Math.max(1, Math.round(box.h * scale))
            if (newW === curW && newH === curH) break
            curW = newW
            curH = newH
            if (scale <= minScale) break
          }
          if (curW !== box.w || curH !== box.h) {
            displaced.add("network")
            const png = await resizeBadgePng(box.png, curW, curH)
            const bleed = box.bleed ? scaleBadgeBleed(box.bleed, curW / box.w, curH / box.h) : undefined
            return { ...box, png, w: curW, h: curH, ...(bleed ? { bleed } : {}) }
          }
        }
        return box
      }

      if (networkFrame) {
        // Cornice `nfr` (vince su coordinate fisse/ancora/offset/shift): il
        // contenuto riempie la cornice (anche ingrandendo, tetto maxUpscale della
        // shape rispetto al fitted) e viene centrato nel box.
        const box = frameToPx(networkFrame, CW, CH)
        const maxUp = frameShapeSpec("network", isLandscape ? "landscape" : "poster")?.maxUpscale ?? 1
        const s = containScale(fittedRaw.w, fittedRaw.h, box.w, box.h, maxUp)
        if (s !== 1) {
          const newW = Math.max(1, Math.round(fittedRaw.w * s))
          const newH = Math.max(1, Math.round(fittedRaw.h * s))
          // Sorgente ORIGINALE (non il fitted): stesse dimensioni finali, più nitido.
          const png = await resizeBadgePng(networkLogoForLayout.png, newW, newH)
          const priorBleed = (fittedRaw as { bleed?: Parameters<typeof scaleBadgeBleed>[0] }).bleed
          const bleed = priorBleed ? scaleBadgeBleed(priorBleed, newW / fittedRaw.w, newH / fittedRaw.h) : undefined
          fittedRaw = { ...fittedRaw, png, w: newW, h: newH, ...(bleed ? { bleed } : {}) }
        }
        left = box.left + Math.round((box.w - fittedRaw.w) / 2)
        top = box.top + Math.round((box.h - fittedRaw.h) / 2)
        netAnchoredRight = box.left + box.w / 2 > CW / 2
      } else if (isFixedNetwork) {
        // OFF: coordinate assolute, nessun reposition/shrink. La scala resta
        // ancorata top-left (fittedRaw invariato qui).
        top = networkFixedY as number
        left = networkFixedX as number
      } else if (netForceTop) {
        // Angolo superiore, lato del nastro EFFETTIVO (reso, non impostato):
        // solo con nastro rank/preset o Coming Soon a destra va a destra,
        // con tutti gli altri badge (o senza) resta a sinistra — anche in
        // vista Stremio. Restano: stacking sotto il Coming Soon del lato,
        // shift a fianco del nastro sullo stesso lato (stessa matematica dei
        // rami storici) e shrink vs badge centrale. Il ramo "sopra il logo
        // film" non vale in "top": l'angolo è l'angolo.
        // tl/tr forzano il lato (sinistro/destro) a prescindere dal nastro;
        // "top" lo deriva dall'occupante effettivo dell'angolo (storico).
        const sideRight = networkLogoPosition === "tl" ? false : networkLogoPosition === "tr" ? true : (rightRankRibbonOccupied || comingSoonRightOccupied)
        const csExtent = ribbonLayout ? ribbonLayout.extent : 0
        const csOnSide = showComingSoon && !!ribbonLayout && !!safeComingSoonResult &&
          (sideRight ? effComingSoonSide === "right" : effComingSoonSide !== "right")
        if (networkManual) {
          // Ancora manuale: angolo + offset, nessuno scalino/shrink/cambio lato
          // (ribbon, Coming Soon, rank e logo non lo spostano). Il fondo finale
          // alimenta la qualità auto più sotto.
          top = netPadY
          left = sideRight ? rightAnchoredLeft : netPadX
        } else if (sideRight && rightRankRibbonLeft !== null) {
          // Stessa riga a fianco del nastro destro (specchio Nuvio).
          top = netPadY
          left = Math.max(0, rightRankRibbonLeft - 10 - fittedRaw.w)
        } else if (csOnSide) {
          top = csExtent + gap
          left = sideRight ? rightAnchoredLeft : netPadX
        } else {
          top = netPadY
          left = sideRight ? rightAnchoredLeft : netPadX
          if (!sideRight) {
            const leftRibbon =
              isRibbonRankingStyle(rankingBadgeStyle) && topBadge?.type === "rank" &&
              ribbonSide !== "right"
            if (leftRibbon && finalRankBadge && finalRankLeft !== null && finalRankBody) {
              const ribbonRight = finalRankLeft + finalRankBody.w
              const netRight = left + fittedRaw.w
              const netBottom = top + fittedRaw.h
              const overlapX = left < ribbonRight + 6 && netRight > finalRankLeft - 6
              const overlapY = top < finalRankTop + finalRankBody.h + 4 && netBottom > finalRankTop - 4
              if (overlapX && overlapY) {
                displaced.add("network")
                left = Math.round(ribbonRight + 10)
                const maxLeft = CW - fittedRaw.w - netPadX
                if (left > maxLeft) left = maxLeft
              }
            }
          }
        }
        if (!networkManual) {
          // Corner rank at the same corner: stack below the pill instead of
          // shrinking in place (corner-style only, no-op otherwise).
          const cornerStackedTop = stackBelowCornerRank(top, left)
          top = cornerStackedTop.top
          left = cornerStackedTop.left
          fittedRaw = await shrinkToAvoidRank(fittedRaw, top, left)
          // Solo a sinistra alimenta lo stacking qualità (a destra la qualità
          // ha già traslocato a sinistra, niente da impilare).
          if (!sideRight) netTopLeftBottom = top + NETWORK_LOGO_SHIFT_Y + fittedRaw.h
          else netAnchoredRight = true
        } else if (sideRight) netAnchoredRight = true
      } else if (isLandscape && logoResult) {
        // Landscape with a title logo: never above the logo (bottom zone) —
        // always on top: beside the ribbon when it takes the left corner
        // (Netflix style), below Coming Soon when it takes that corner,
        // otherwise top-left (with shrink vs the centered badge), EXCEPT the
        // `corner` style (rank or extra): by default the network pill sits
        // above the title logo as in portrait (same formula, centered on the
        // title box). Portrait keeps the historic branch below.
        // Explicit netPos=top lives in the branch above and is unchanged.
        let cornerAboveTitlePlaced = false
        const leftRibbon =
          isRibbonRankingStyle(rankingBadgeStyle) && topBadge?.type === "rank" &&
          ribbonSide !== "right"
        if (leftRibbon && finalRankBadge && finalRankLeft !== null && finalRankBody) {
          top = netPadY
          left = netPadX
          const ribbonRight = finalRankLeft + finalRankBody.w
          const netRight = left + fittedRaw.w
          const netBottom = top + fittedRaw.h
          const overlapX = left < ribbonRight + 6 && netRight > finalRankLeft - 6
          const overlapY = top < finalRankTop + finalRankBody.h + 4 && netBottom > finalRankTop - 4
          if (overlapX && overlapY) {
            left = Math.round(ribbonRight + 10)
            const maxLeft = CW - fittedRaw.w - netPadX
            if (left > maxLeft) left = maxLeft
          }
        } else if (rightRankRibbonLeft !== null) {
          // Di fianco al nastro a destra, stessa riga (specchio Nuvio).
          top = netPadY
          left = Math.max(0, rightRankRibbonLeft - 10 - fittedRaw.w)
          fittedRaw = await shrinkToAvoidRank(fittedRaw, top, left)
        } else if (mirrorNetworkBelow) {
          // Sotto il Coming Soon a destra, ancorato a destra.
          top = comingSoonRightBottom + gap
          left = rightAnchoredLeft
          fittedRaw = await shrinkToAvoidRank(fittedRaw, top, left)
        } else if (showComingSoon && ribbonLayout && effComingSoonSide !== "right") {
          top = ribbonLayout.extent + gap
          left = netPadX
        } else {
          // Corner style with a title logo: try above the title first (same
          // anchor as portrait, shift-corrected and centered on the title
          // box). The corner pill itself never moves: on collision the
          // network only shrinks in place, and when it still collides (or
          // there is no room above the title) the historic top-left anchor
          // below applies.
          let aboveTitle: { top: number; left: number } | null = null
          if (isCornerAnchoredStyle(topBadgeStyle) && topBadge && cornerRankRect && !logoTopAnchored) {
            const anchor = cornerNetworkAboveTitle({
              logoTop: logoResult.top,
              logoLeft: logoResult.left,
              logoW: logoResult.w,
              netW: netRawW,
              netH: netRawH,
              gap,
            })
            if (anchor) {
              const shrunk = await shrinkToAvoidRank(fittedRaw, anchor.top, anchor.left)
              // Recompute the anchor on the final (possibly shrunk) size so
              // the title centering and the visible gap hold exactly; a
              // smaller box can only move down, never above y=0.
              const finalAnchor = cornerNetworkAboveTitle({
                logoTop: logoResult.top,
                logoLeft: logoResult.left,
                logoW: logoResult.w,
                netW: shrunk.w,
                netH: shrunk.h,
                gap,
              }) ?? anchor
              const clash = stackNetworkBelowCornerRank({
                rankingBadgeStyle: topBadgeStyle,
                hasTopBadge: !!topBadge,
                rank: cornerRankRect,
                netLeft: finalAnchor.left,
                netTop: finalAnchor.top,
                netW: shrunk.w,
                netH: shrunk.h,
                gap,
              })
              // Keep the above-title placement only once the collision is
              // resolved: never moved back over the corner pill.
              if (clash === null) {
                aboveTitle = finalAnchor
                fittedRaw = shrunk
              }
            }
          }
          if (aboveTitle) {
            top = aboveTitle.top
            left = aboveTitle.left
            cornerAboveTitlePlaced = true
          } else {
            top = netPadY
            left = netPadX
            const cornerStackedLandscape = stackBelowCornerRank(top, left)
            top = cornerStackedLandscape.top
            left = cornerStackedLandscape.left
            fittedRaw = await shrinkToAvoidRank(fittedRaw, top, left)
          }
        }
        // Above the title the network does not take the top-left corner:
        // quality keeps its corner anchor (netTopLeftBottom stays null).
        if (rightRankRibbonLeft === null && !mirrorNetworkBelow && !cornerAboveTitlePlaced) netTopLeftBottom = top + NETWORK_LOGO_SHIFT_Y + fittedRaw.h
      } else if (logoResult && !logoTopAnchored && (finalRankBadge || hasComingSoonCorner || genreOnTop)) {
        // Con logo film + badge alto (nastro Netflix, badge centrale
        // rank/extra, o Coming Soon): subito sopra il logo film
        // (in Cinematic Left allineato a sinistra come sopratitolo, non centrato).
        top = Math.max(0, logoResult.top - fittedRaw.h - gap - NETWORK_ABOVE_LOGO_LIFT)
        left = isLandscapeLeft ? logoResult.left : Math.round((CW - fittedRaw.w) / 2)
        const cornerStackedLogoTop = stackBelowCornerRank(top, left)
        top = cornerStackedLogoTop.top
        left = cornerStackedLogoTop.left
      } else if (!isNetflixRibbon && !logoResult) {
        // Senza logo film e senza nastro Netflix: in alto a sinistra;
        // con il nastro Coming Soon impilato sotto di esso (stesso angolo).
        // Specchio Stremio: sotto il Coming Soon destro, ancorato a destra.
        if (mirrorNetworkBelow) {
          top = comingSoonRightBottom + gap
          left = rightAnchoredLeft
        } else {
          top = (showComingSoon && ribbonLayout && ribbonSide !== "right") ? ribbonLayout.extent + gap : netPadY
          left = netPadX
        }
        const cornerStackedPlain = stackBelowCornerRank(top, left)
        top = cornerStackedPlain.top
        left = cornerStackedPlain.left
        fittedRaw = await shrinkToAvoidRank(fittedRaw, top, left)
        if (!mirrorNetworkBelow) netTopLeftBottom = top + NETWORK_LOGO_SHIFT_Y + fittedRaw.h
      } else if (logoResult) {
        // Con logo film ma SENZA alcun badge alto (né nastro Netflix, né
        // Coming Soon, né badge centrale): angolo in alto (sotto il Coming
        // Soon destro in vista Stremio, altrimenti a sinistra).
        if (mirrorNetworkBelow) {
          top = comingSoonRightBottom + gap
          left = rightAnchoredLeft
        } else {
          top = netPadY
          left = netPadX
        }
        const cornerStackedLogo = stackBelowCornerRank(top, left)
        top = cornerStackedLogo.top
        left = cornerStackedLogo.left
        fittedRaw = await shrinkToAvoidRank(fittedRaw, top, left)
        if (!mirrorNetworkBelow) netTopLeftBottom = top + NETWORK_LOGO_SHIFT_Y + fittedRaw.h
      } else {
        // Con nastro Netflix senza logo film: top-left o a fianco del nastro;
        // specchio Stremio: sotto l'occupante destro, ancorato a destra.
        top = netPadY
        left = netPadX
        const isNetflixLeftRibbon = ribbonSide !== "right" && finalRankBadge && finalRankLeft !== null
        if (isNetflixLeftRibbon) {
          const leftBody = badgeBody(finalRankBadge!)
          const ribbonRight = finalRankLeft! + leftBody.w
          const netRight = left + fittedRaw.w
          const netBottom = top + fittedRaw.h
          const overlapX = left < ribbonRight + 6 && netRight > finalRankLeft! - 6
          const overlapY = top < finalRankTop + leftBody.h + 4 && netBottom > finalRankTop - 4
          if (overlapX && overlapY) {
            left = Math.round(ribbonRight + 10)
            const maxLeft = CW - fittedRaw.w - netPadX
            if (left > maxLeft) left = maxLeft
          }
        } else if (rightRankRibbonLeft !== null) {
          // Di fianco al nastro a destra, stessa riga (specchio Nuvio).
          top = netPadY
          left = Math.max(0, rightRankRibbonLeft - 10 - fittedRaw.w)
          fittedRaw = await shrinkToAvoidRank(fittedRaw, top, left)
        } else if (mirrorNetworkBelow) {
          // Sotto il Coming Soon a destra, ancorato a destra.
          top = comingSoonRightBottom + gap
          left = rightAnchoredLeft
          fittedRaw = await shrinkToAvoidRank(fittedRaw, top, left)
        }
        if (rightRankRibbonLeft === null && !mirrorNetworkBelow) netTopLeftBottom = top + NETWORK_LOGO_SHIFT_Y + fittedRaw.h
      }
      // Logo ancorato sul bordo alto: se la pill network (nella sua posizione
      // finale) lo copre, scende SOTTO il logo — il logo non si muove mai.
      // Mai in modalità fissa (coordinate assolute volute dall'utente) e mai
      // senza ancora (percorso storico invariato).
      if (logoTopAnchored && logoResult && !isFixedNetwork && !networkManual) {
        const netL = left + networkLogoOffsetX
        const netT = top + networkLogoOffsetY + NETWORK_LOGO_SHIFT_Y
        if (rectsOverlap({ left: netL, top: netT, w: fittedRaw.w, h: fittedRaw.h }, logoResult, 6)) {
          displaced.add("network")
          top = logoResult.top + logoResult.h + gap - NETWORK_LOGO_SHIFT_Y - networkLogoOffsetY
          // Alimenta lo stacking qualità solo quando il network occupava il
          // top-left (stessa formula dei rami storici).
          if (netTopLeftBottom !== null) netTopLeftBottom = top + NETWORK_LOGO_SHIFT_Y + fittedRaw.h
        }
      }
      // Ancora attiva (tl/tr): il network che copre il corpo rank scende sotto
      // di lui; il rank non si muove mai, mai in modalità fissa. Se copre anche
      // il logo titolo, scende sotto il logo (due passate: le discese sono solo
      // verso il basso). Il fondo alimenta lo stacking qualità come gli altri rami.
      if (topAnchorRankRect && !isFixedNetwork && !networkManual) {
        const dropBlockers = [topAnchorRankRect, ...(logoResult ? [logoResult] : [])]
        let droppedBelowRank = false
        for (let pass = 0; pass < 2; pass++) {
          let moved = false
          for (const b of dropBlockers) {
            const netBox = { left: left + networkLogoOffsetX, top: top + networkLogoOffsetY + NETWORK_LOGO_SHIFT_Y, w: fittedRaw.w, h: fittedRaw.h }
            if (rectsOverlap(netBox, b, 6)) {
              top = b.top + b.h + gap - NETWORK_LOGO_SHIFT_Y - networkLogoOffsetY
              moved = true
            }
          }
          if (!moved) break
          droppedBelowRank = true
          displaced.add("network")
        }
        if (droppedBelowRank && netTopLeftBottom !== null) netTopLeftBottom = top + NETWORK_LOGO_SHIFT_Y + fittedRaw.h
      }
      // In fissa le coordinate sono già gli actual finali (shift e offset
      // inclusi al freeze): composite esatto. In storica restano gli offset
      // post-ancoraggio + shift editoriale.
      // Posizione fissa estesa (7 nuove; tl/tr restano sul ramo storico): il
      // bitmap network È il box visibile, quindi `anchorRect` lo posiziona
      // direttamente (margine laterale netPadX, margine alto/basso = quota
      // storica del network `netBaseTop + NETWORK_LOGO_SHIFT_Y`).
      if (networkManual && !networkFrame && isAnchorPosition(networkLogoPosition) && networkLogoPosition !== "tl" && networkLogoPosition !== "tr") {
        const netY = Math.round(18 * CH / 570) + NETWORK_LOGO_SHIFT_Y
        const fixedNet = anchorRect(networkLogoPosition, {
          canvasW: CW, canvasH: CH, w: fittedRaw.w, h: fittedRaw.h,
          marginX: Math.round(18 * CW / 380), marginTop: netY, marginBottom: netY,
        })
        top = fixedNet.top - networkLogoOffsetY - NETWORK_LOGO_SHIFT_Y
        left = fixedNet.left - networkLogoOffsetX
      }
      // Cornice: top/left sono già il box finale (nessun offset/shift).
      const finalNetTop = isFixedNetwork || networkFrame ? top : top + networkLogoOffsetY + NETWORK_LOGO_SHIFT_Y
      const finalNetLeft = isFixedNetwork || networkFrame ? left : left + networkLogoOffsetX
      if (isFixedNetwork) {
        // Il fondo effettivo alimenta lo stacking qualità (che resta); la
        // qualità non sposta mai il network.
        netTopLeftBottom = finalNetTop + fittedRaw.h
      }
      if (networkManual) {
        // Ancora manuale: il fondo FINALE (offset inclusi) alimenta lo stacking
        // della qualità auto a sinistra; a destra non c'è nulla da impilare.
        netTopLeftBottom = networkLogoPosition === "tl" ? finalNetTop + fittedRaw.h : null
      }
      // Cornice: nessuno stacking qualità sotto il network.
      if (networkFrame) netTopLeftBottom = null
      netGeo = { top: finalNetTop, left: finalNetLeft, w: fittedRaw.w, h: fittedRaw.h, nominalW: netRawW, nominalH: netRawH, followTitle: !isFixedNetwork && !networkFrame }
      pushFam("network", {
        input: fittedRaw.png,
        // Offset applicati DOPO il posizionamento automatico (come il badge
        // qualità): la logica overlap/shrink ragiona sulla posizione ancorata.
        // NETWORK_LOGO_SHIFT_Y è default globale (tuning editoriale), non
        // offset utente: sposta anche l'ancora netTopLeftBottom sotto.
        top: finalNetTop,
        left: finalNetLeft,
      })
    }
  }
  return { netAnchoredRight, netGeo, netTopLeftBottom }
}
