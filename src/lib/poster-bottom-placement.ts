import { resizeBadgePng } from "./badge-redraw"
import type { GenerationInput } from "./poster-generation-input"
import { type AnchorPosition, anchorRow, bottomAnchoredBodyLeft, bottomAnchoredLeft, isActiveBottomAnchor } from "./badge-anchor"
import { type BadgeItemTransform, applyBadgeItemTransform, badgeItemTransform, isNeutralBadgeItemTransform, ratingSlotItemId } from "./badge-item-transforms"
import { type BadgeGeometryItem, landscapeRightAnchorLeft } from "./badge-layout"
import type { SeparateBottomVariant } from "./badge-styles"
import { cacheGet, cacheSet } from "./cache"
import { badgeCacheKey, coalesceBadgeRender } from "./poster-cache-infra"
import { BADGE_CACHE_TTL, LANDSCAPE_BOTTOM_PILLS_SHIFT_X, LANDSCAPE_BOTTOM_PILLS_SHIFT_Y, NOTCH_STEP_GLASS_SIGMA_BOOST, PORTRAIT_SEPARATE_SHIFT_Y, inkRatios } from "./poster-layout-helpers"
import { type PosterComposite, fitBadgeToCanvas } from "./poster-render-helpers"
import { MAX_SEPARATE_RATINGS, separateItemsKey } from "./ratings"
import { type SeparateRatingStack, renderSeparateRatingsBottom, renderSeparateRatingsNotch } from "./separate-rating-renderer"

/**
 * Bottom row (genre / rating / year band, bottom-bar and notch-step\nvariants): renders and positions the bottom badges.
 *
 * Extracted verbatim from generatePosterBuffer (step 6); the render state it
 * reads is passed in, and the locals it reassigns come back in the result.
 */
export type PlaceBottomRowEditor = Pick<GenerationInput,
  | "badgeHomeGhosts"
  | "badgesEnabled"
>

export interface PlaceBottomRowInputs {
  CH: 432 | 750
  CW: 768 | 500
  accentColorGenre: string
  badgeFont: "inter" | "barlow-condensed" | "oswald"
  badgeGeoItems: BadgeGeometryItem[]
  badgePw: 768 | 500
  bandRowTop: (pos: AnchorPosition, h: number) => number
  bottomAnchorEff: "auto" | "tl" | "tc" | "tr" | "ml" | "mc" | "mr" | "bl" | "bc" | "br"
  bottomManual: boolean
  bottomPaints: boolean
  bottomVariant: SeparateBottomVariant | null
  displaced: Set<"genre" | "quality" | "network" | "separate" | "rating">
  effSepBottomLight: boolean
  effectiveItemTransforms: Readonly<Record<string, BadgeItemTransform>>
  genreLabel: string | null
  glassBlurOverrides: Map<PosterComposite, number>
  glassLayers: Set<PosterComposite>
  input: GenerationInput
  isCard: boolean
  isFresh: boolean
  isLandscape: boolean
  itemTransformsForSeparate: Readonly<{ [k: string]: BadgeItemTransform; }>
  logoResult: { readonly input: Buffer<ArrayBufferLike>; readonly top: number; readonly left: number; readonly w: number; readonly h: number; } | null
  notchStepLabel: string
  notchStepMaterial: "crema" | "vetro" | "inchiostro" | "sfumato" | null
  notchStepRawGenre: boolean
  notchStepRawYear: boolean
  pushFam: (fam: "genre" | "quality" | "network" | "separate" | "rating", layer: PosterComposite) => void
  sepOX: number
  sepOY: number
  separateBadgeScaleEff: number
  separateItemKey: string
  /** Variante B/C/D degli anelli in riga (null = storico). */
  ringVoteVariant: "number" | "label" | "capsule" | null
  stepPaintsAccent: boolean
  year: string | undefined
}

export async function placeBottomRow(ed: PlaceBottomRowEditor, p: PlaceBottomRowInputs) {
  const {
    badgeHomeGhosts,
    badgesEnabled,
  } = ed
  const { CH, CW, accentColorGenre, badgeFont, badgeGeoItems, badgePw, bandRowTop, bottomAnchorEff, bottomManual, bottomPaints, bottomVariant, displaced, effSepBottomLight, effectiveItemTransforms, genreLabel, glassBlurOverrides, glassLayers, input, isCard, isFresh, isLandscape, itemTransformsForSeparate, logoResult, notchStepLabel, notchStepMaterial, notchStepRawGenre, notchStepRawYear, pushFam, sepOX, sepOY, separateBadgeScaleEff, separateItemKey, stepPaintsAccent, year, ringVoteVariant } = p
  if (bottomPaints && badgesEnabled && bottomVariant && !isFresh && !isCard) {
    const items = (input.separateRatings ?? []).slice(0, MAX_SEPARATE_RATINGS)
    const isBar = bottomVariant === "bottom-bar"
    const isNotchStep = !!notchStepMaterial
    const isVerdict = bottomVariant === "bottom-verdict"
    // Gradino: ali fino ai bordi in verticale; in orizzontale larghe quanto il notch genere.
    const availW = (isBar || isVerdict || isNotchStep) && !isLandscape ? CW : (isLandscape ? CW - 80 : CW - 36)
    const notchStepAccent = isNotchStep && stepPaintsAccent ? accentColorGenre : null
    const bottomKey = badgeCacheKey("separate-bottom", bottomVariant, separateItemsKey(items), isNotchStep ? notchStepLabel : undefined, isNotchStep ? (notchStepAccent ?? "na") : undefined, CW, badgeFont, separateBadgeScaleEff, availW, effSepBottomLight ? "bl1" : "bl0", separateItemKey, ringVoteVariant ?? undefined)
    const cached = cacheGet<SeparateRatingStack>(bottomKey)
    const bottom = cached ?? await coalesceBadgeRender(bottomKey, () =>
      (isNotchStep
        ? renderSeparateRatingsNotch(items, badgePw, bottomVariant, badgeFont, separateBadgeScaleEff, availW, effSepBottomLight, {
            genre: notchStepRawGenre && genreLabel ? genreLabel : null,
            year: notchStepRawYear && year ? year : null,
          }, notchStepAccent, isLandscape ? badgePw : CW)
        : renderSeparateRatingsBottom(items, badgePw, bottomVariant, badgeFont, separateBadgeScaleEff, availW, effSepBottomLight, itemTransformsForSeparate))
        .then((r) => { if (r) cacheSet(bottomKey, r, ["badge"], BADGE_CACHE_TTL); return r })
    )
    const fitted = bottom ? await fitBadgeToCanvas(bottom, CW, CH) : null
    if (fitted) {
      const margin = Math.round(20 * CH / 570)
      const barFlush = ((isBar || isVerdict) && !isLandscape) || isNotchStep
      // Base righe non-bar in landscape: shift geometrico -20/-10 PRIMA di
      // offset utente (sepox/sepoy additivi dopo) e collision handling logo.
      // Portrait non-bar +5 Y (PORTRAIT_SEPARATE_SHIFT_Y) prima degli offset;
      // colonna portrait coperta dal ramo colonna; bottom-bar portrait a filo
      // invariata (il +5 sarebbe annullato dal clamp); bottom-bar
      // normalizzata a pills coperta dallo stesso ramo (in landscape i bare
      // restano invariati, solo la barra normalizza).
      const isLandscapePills = isLandscape && !isBar && !isNotchStep
      const isPortraitPills = !isLandscape && !isBar && !isNotchStep
      // Gradino: l'ancoraggio segue il CORPO visibile (come la notch genere),
      // non la bitmap con i pad trasparenti dei raccordi — così i raccordi
      // possono sbordare dal canvas e la placca resta a filo del bordo.
      const notchBody = (w: number) => {
        const bodyW = bottom?.body?.w ?? 0
        const inset = bottom?.body?.left ?? 0
        // In orizzontale si ancora la bitmap intera, come il notch genere: ala destra visibile.
        if (isLandscape || !bottom || bottom.w <= 0 || bodyW <= 0) return null
        const k = w / bottom.w
        return { left: inset * k, w: bodyW * k }
      }
      const bottomInk = bottomAnchorEff !== "auto" && !barFlush ? await inkRatios({ png: fitted.png, w: fitted.w, h: fitted.h }) : null
      const pillsBandPos: AnchorPosition | null = isActiveBottomAnchor(bottomAnchorEff) && anchorRow(bottomAnchorEff) !== "b" ? bottomAnchorEff : null
      const topFor = (h: number) => barFlush ? CH - h : pillsBandPos ? bandRowTop(pillsBandPos, h) : CH - h - margin + (isLandscapePills ? LANDSCAPE_BOTTOM_PILLS_SHIFT_Y : 0) + (isPortraitPills ? PORTRAIT_SEPARATE_SHIFT_Y : 0)
      const leftFor = (w: number) => {
        if (barFlush && !isNotchStep) return 0
        if (isNotchStep) {
          const body = notchBody(w)
          if (!body) return bottomAnchorEff !== "auto" ? bottomAnchoredLeft(bottomAnchorEff, w, CW) : isLandscape ? landscapeRightAnchorLeft(w, CW, 0) : Math.round((CW - w) / 2)
          const bodyLeft = bottomAnchorEff !== "auto" ? bottomAnchoredLeft(bottomAnchorEff, body.w, CW) : isLandscape ? landscapeRightAnchorLeft(body.w, CW, 0) : Math.round((CW - body.w) / 2)
          return bodyLeft - body.left
        }
        if (bottomAnchorEff !== "auto") return bottomAnchoredBodyLeft(bottomAnchorEff, w, bottomInk, CW)
        return isLandscape
          ? landscapeRightAnchorLeft(w, CW, 0, 0) + (isLandscapePills ? LANDSCAPE_BOTTOM_PILLS_SHIFT_X : 0)
          : Math.round((CW - w) / 2)
      }
      // Offset sul gruppo intero con clamp dentro il canvas; la barra
      // portrait è full-width a filo: la X è ignorata esplicitamente (la UI
      // disabilita lo slider), la Y resta attiva. A offset 0 identico allo storico.
      // Gradino: `sepox` attivo su entrambi i canvas, `sepoy` ignorato (sagoma
      // incollata al bordo inferiore); il clamp tiene il CORPO dentro il canvas
      // (i pad trasparenti possono sbordare, come i raccordi della notch genere).
      const topForOff = (h: number) => Math.max(0, Math.min(CH - h, topFor(h) + (isNotchStep ? 0 : sepOY)))
      const leftForOff = (w: number) => {
        if (barFlush && !isNotchStep) return 0
        if (isNotchStep) {
          const body = notchBody(w)
          if (body) return Math.max(-body.left, Math.min(CW - body.left - body.w, leftFor(w) + sepOX))
        }
        return Math.max(0, Math.min(CW - w, leftFor(w) + sepOX))
      }
      // Righe non-bar in landscape + logo titolo a sinistra: se la riga copre
      // il logo si rimpicciolisce la riga (stessa regola del badge genere,
      // min 0.7 — mai il logo, scala utente esplicita). Solo non-bar in
      // landscape: portrait byte-identico al passato.
      let rowBox = fitted
      // Ancora manuale in basso: la riga non si riduce per il logo (come il genere).
      if (logoResult && isLandscape && !isBar && !bottomManual) {
        const overlapsLogo = (w: number, h: number, l: number, t: number) =>
          l < logoResult.left + logoResult.w && l + w > logoResult.left &&
          t < logoResult.top + logoResult.h && t + h > logoResult.top
        if (overlapsLogo(rowBox.w, rowBox.h, leftForOff(rowBox.w), topForOff(rowBox.h))) {
          let scale = 1
          const minScale = 0.7
          let curW = rowBox.w
          let curH = rowBox.h
          while (scale > minScale && overlapsLogo(curW, curH, leftForOff(curW), topForOff(curH))) {
            scale -= 0.1
            if (scale < minScale) scale = minScale
            const newW = Math.max(1, Math.round(rowBox.w * scale))
            const newH = Math.max(1, Math.round(rowBox.h * scale))
            if (newW === curW && newH === curH) break
            curW = newW
            curH = newH
            if (scale <= minScale) break
          }
          if (curW !== rowBox.w || curH !== rowBox.h) {
            displaced.add("separate")
            const png = await resizeBadgePng(rowBox.png, curW, curH)
            rowBox = { ...rowBox, png, w: curW, h: curH }
          }
        }
      }
      const top = topForOff(rowBox.h)
      const left = leftForOff(rowBox.w)
      const bottomLayer = { input: rowBox.png, top, left }
      // Vetro reale anche sul gradino (la sagoma alfa è quella della notch):
      // sfocatura più forte del vetro standard (gradino a due livelli, più
      // superficie da leggere).
      if (isNotchStep && notchStepMaterial === "vetro") {
        glassLayers.add(bottomLayer)
        glassBlurOverrides.set(bottomLayer, NOTCH_STEP_GLASS_SIGMA_BOOST)
      }
      pushFam("separate", bottomLayer)
      // Per-item corrections of the single cells: the row keeps its automatic
      // anchor/offset/fit; a corrected cell is composited on its own.
      const rowItemScale = bottom && bottom.w > 0 ? rowBox.w / bottom.w : 1
      for (const item of bottom?.items ?? []) {
        const slot = {
          top: top + item.top * rowItemScale,
          left: left + item.left * rowItemScale,
          w: item.w * rowItemScale,
          h: item.h * rowItemScale,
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
              : await resizeBadgePng(item.png, placed.w, placed.h)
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
      // Empty SLOT positions of the bottom row (same contract as the column:
      // preview-only, box only, never a pixel change).
      if (badgeHomeGhosts) {
        for (const ghost of bottom?.slotGhosts ?? []) {
          const slotTransform = badgeItemTransform(effectiveItemTransforms, ghost.id)
          const placed = applyBadgeItemTransform(
            {
              top: top + ghost.top * rowItemScale,
              left: left + ghost.left * rowItemScale,
              w: ghost.w * rowItemScale,
              h: ghost.h * rowItemScale,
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
}
