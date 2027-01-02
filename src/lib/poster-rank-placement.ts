import { resizeBadgePng } from "./badge-redraw"
import type { GenerationInput } from "./poster-generation-input"
import { containScale } from "./badge-frame"
import { anchorRect, isActiveTopBadgeAnchor } from "./badge-anchor"
import { cornerAnchoredLeft, cornerRankTop, isCornerAnchoredStyle, numberSharesComingSoonCorner, topBadgeTopGap } from "./badge-layout"
import { COSTOLA_MARGIN } from "./badge-svg/costola"
import { isRibbonRankingStyle, resolveNumberBadgeBaseOffsetX } from "./badge-styles"
import { type BadgeRender, badgeBody, scaleBadgeBleed } from "./poster-render-helpers"
import type { ComingSoonRibbonLayout } from "./svg-badge"

/**
 * Ranking badge (number, ribbon, pill styles): resolves its side, size and\nposition, including the Netflix-style corner ribbon.
 *
 * Extracted verbatim from generatePosterBuffer (step 6); the render state it
 * reads is passed in, and the locals it reassigns come back in the result.
 */
export type PlaceRankBadgeEditor = Pick<GenerationInput,
  | "rankingBadgeStyle"
  | "ribbonSide"
>

export interface PlaceRankBadgeInputs {
  CH: 432 | 750
  CW: 500 | 768
  combinedTopOX: number
  combinedTopOY: number
  effComingSoonSide: "left" | "right"
  finalRankBadge: BadgeRender | null
  finalRankLeft: number | null
  finalRankTop: number
  isRightRibbon: boolean
  ribbonLayout: ComingSoonRibbonLayout | null
  safeComingSoonResult: { png: Buffer; w: number; h: number; } | { png: Buffer; w: number; h: number; } | null
  safeRankBadgeResult: BadgeRender | null
  showComingSoon: boolean
  topAnchorActive: boolean
  topBadge: { type: "extra"; label: string; } | { type: "rank"; rank: number; label: string; ribbonLabel?: string; } | null
  topBadgeAnchorEff: "auto" | "tl" | "tc" | "tr" | "ml" | "mc" | "mr" | "bl" | "bc" | "br"
  topBadgeStyle: "number" | "pill" | "colored" | "plate-vetro" | "bordo" | "vetro" | "tinta" | "sfumato" | "split" | "editoriale" | "notch-crema" | "notch-vetro" | "notch-inchiostro" | "notch-sfumato" | "credits" | "default" | "netflix" | "netflix-color" | "corner" | "costola" | "gigante" | "misura"
  topFixedActive: boolean
  /** Badge attaccato al bordo basso (sagoma capovolta). */
  rankFlipped?: boolean
}

/**
 * Ridimensiona UNA volta il bitmap di un badge dentro una cornice (contain,
 * tetto `maxUpscale`, misurato sul corpo senza bleed). Chiamato dopo il lookup
 * cache: la cornice non entra mai nella chiave. Pura su `b`.
 */
export async function fitBadgeToFrame(
  b: BadgeRender,
  box: { left: number; top: number; w: number; h: number },
  maxUpscale: number,
): Promise<BadgeRender> {
  const body = badgeBody(b)
  const r = containScale(body.w, body.h, box.w, box.h, maxUpscale)
  if (r === 1) return b
  const w = Math.max(1, Math.round(b.w * r))
  const h = Math.max(1, Math.round(b.h * r))
  const png = await resizeBadgePng(b.png, w, h)
  return { ...b, png, w, h, ...(b.bleed ? { bleed: scaleBadgeBleed(b.bleed, w / b.w, h / b.h) } : {}) }
}

export function placeRankBadge(ed: PlaceRankBadgeEditor, p: PlaceRankBadgeInputs): Pick<PlaceRankBadgeInputs, "finalRankBadge" | "finalRankLeft" | "finalRankTop"> {
  const {
    rankingBadgeStyle,
    ribbonSide,
  } = ed
  const { CH, CW, combinedTopOX, combinedTopOY, effComingSoonSide, isRightRibbon, ribbonLayout, safeComingSoonResult, safeRankBadgeResult, showComingSoon, topAnchorActive, topBadge, topBadgeAnchorEff, topBadgeStyle, topFixedActive } = p
  let { finalRankBadge, finalRankLeft, finalRankTop } = p
  if (safeRankBadgeResult) {
    // Il nastro Netflix è ancorato a sinistra SOLO quando il badge è davvero un
    // ranking "netflix" (type rank). Un badge extra va SEMPRE
    // centrato, anche se lo stile selezionato è "netflix": altrimenti esce
    // decentrato a sinistra.
    const isNetflixRibbon =
      isRibbonRankingStyle(rankingBadgeStyle) && topBadge?.type === "rank"
    // Offset X/Y solo sui centrati: il nastro resta ancorato (per scelta
    // utente esplicita gli offset non lo toccano).
    const isCentered = !isNetflixRibbon
    // Closed shapes float below the top edge, independent of the quality
    // badge; flat-top tabs (default/colored/netflix) and notches stay flush.
    const pillTopGap = topBadgeTopGap(topBadgeStyle)
    const rankBody = badgeBody(safeRankBadgeResult)
    let left: number
    if (isNetflixRibbon && isRightRibbon) {
      left = Math.round(CW - rankBody.w) // nastro a destra (Stremio)
    } else if (isNetflixRibbon) {
      left = 0 // nastro Netflix a sinistra (Nuvio, default)
    } else if (isCornerAnchoredStyle(topBadgeStyle) && topBadge) {
      // Corner style: flat pill anchored to the top-left corner
      // (same box margin as the network logo: netPadX) for every top
      // badge, rank or extra. A colliding network logo stacks below the
      // pill via stackNetworkBelowCornerRank; quality avoids it via
      // shrinkToAvoidRank (generic over the top rect).
      // Number style: same anchor, mirrored to the top-right corner with
      // side="right" (the existing ribbon side switch). Corner keeps its
      // historic left anchor (mirrorRight=false).
      const mirrorRight = topBadgeStyle === "number" && ribbonSide === "right"
      // Rank numerals sit on the style baseline (NUMBER_BADGE_BASE_OFFSET_X):
      // the effective offset stays the user adjustment relative to it
      // (stored values untouched, no new params). Extra badges on the legacy
      // `rs=number` fallback keep the historic anchor (no -20 for extra).
      // The final left below feeds the collision rects (quality/network
      // stacking, Coming Soon), so they follow the shifted numeral with no
      // extra change.
      left = cornerAnchoredLeft({
        canvasW: CW,
        badgeW: rankBody.w,
        mirrorRight,
        offsetX: combinedTopOX + resolveNumberBadgeBaseOffsetX(topBadge?.type, topBadgeStyle, ribbonSide),
      })
    } else if (topAnchorActive) {
      // Ancora attiva (tl/tr): il corpo centrato va all'angolo scelto, con lo
      // stesso margine netPadX dei corner; offset X relativi all'angolo.
      left = cornerAnchoredLeft({
        canvasW: CW,
        badgeW: rankBody.w,
        mirrorRight: topBadgeAnchorEff === "tr",
        offsetX: combinedTopOX,
      })
    } else {
      // Badge grande al centro, dimensione invariata: in caso di sovrapposizione
      // si rimpiccioliscono i badge laterali (network e qualità agli angoli opposti).
      left = Math.round((CW - rankBody.w) / 2) + combinedTopOX
    }
    finalRankBadge = safeRankBadgeResult
    finalRankLeft = left
    // Corner top badge stacked below a left Coming Soon ribbon sharing its
    // corner (the ribbon itself is untouched); otherwise the fixed top gap.
    // Historic corner keeps its left-only rule. Number mirrors with
    // side="right", so the shared corner is whichever side the numeral sits
    // on: overlap is tested against the real boxes (Coming Soon composite
    // rect + numeral rect at its unstacked candidate top), so explicit
    // tox/toy that move the numeral away don't force a useless stack.
    const isCornerTop = isCornerAnchoredStyle(topBadgeStyle) && !!topBadge
    const comingSoonSharesCorner = topBadgeStyle === "number"
      ? numberSharesComingSoonCorner({
          canvasW: CW,
          hasTopBadge: !!topBadge,
          showComingSoon,
          ribbonSide,
          ribbonW: safeComingSoonResult?.w ?? null,
          ribbonOffset: ribbonLayout?.offset ?? null,
          ribbonExtent: ribbonLayout?.extent ?? null,
          numLeft: left,
          numTop: combinedTopOY + pillTopGap,
          numW: rankBody.w,
          numH: rankBody.h,
        })
      : showComingSoon && !!ribbonLayout && !!safeComingSoonResult && effComingSoonSide !== "right"
    const cornerTop = isCornerTop
      ? cornerRankTop({
          comingSoonLeft: comingSoonSharesCorner,
          ribbonExtent: ribbonLayout?.extent ?? 0,
          gap: Math.round(6 * CH / 570),
          pillTopGap,
        })
      : pillTopGap
    // Nastro: incollato all'angolo, in alto o (capovolto) in basso.
    finalRankTop = isCentered ? combinedTopOY + cornerTop : p.rankFlipped ? CH - rankBody.h : 0
    // Ancora fissa (`tanc`/`xanc` manuale, vedi `topFixedActive`): il corpo va
    // alla posizione `anchorRect` (margini: netPadX laterale, pillTopGap in
    // alto e in basso, specchio del margine superiore) + offset relativi alla
    // posizione. Il nastro Netflix non entra qui (`topFixedActive` lo esclude).
    if (topFixedActive && isActiveTopBadgeAnchor(topBadgeAnchorEff) && isCentered) {
      const fixed = anchorRect(topBadgeAnchorEff, {
        canvasW: CW, canvasH: CH, w: rankBody.w, h: rankBody.h,
        marginX: Math.round(18 * CW / 380), marginTop: pillTopGap, marginBottom: pillTopGap,
      })
      finalRankLeft = fixed.left + combinedTopOX
      finalRankTop = fixed.top + combinedTopOY
    }

    // Costola: la classifica parte dal margine della colonna, l'extra è a filo
    // dell'angolo (la barra d'accento tocca i bordi; il testo ha già il margine).
    if (topBadgeStyle === "costola" && !topFixedActive) {
      const home = topBadge?.type === "extra" ? 0 : COSTOLA_MARGIN
      finalRankLeft = home + combinedTopOX
      finalRankTop = home + combinedTopOY
    }

    // Il badge centrale resta invariato — la gestione overlap vive nei blocchi
    // network/qualità qui sotto (shrink dei laterali).
  }
  return { finalRankBadge, finalRankLeft, finalRankTop }
}
