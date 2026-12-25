import sharp from "sharp"
import { computeLogoLayout, type LogoAnchor, PORTRAIT_LOGO_MAX_HEIGHT_PCT, PORTRAIT_LOGO_TOP_OFFSET, LANDSCAPE_LOGO_MAX_WIDTH_PCT, LANDSCAPE_LOGO_MAX_HEIGHT_PCT, LANDSCAPE_LOGO_BOTTOM_MARGIN_PCT, LANDSCAPE_LOGO_TOP_OFFSET, LANDSCAPE_LOGO_SHIFT_X, LANDSCAPE_LOGO_SHIFT_Y } from "./logo-layout"
import { logoDefaultScaleFromAspect, FRESH_TITLE_LOGO_DEFAULT_SCALE } from "./logo-selection"
import { BADGE_FRAME_REGISTRY, type BadgeFrame, containScale, frameShapeSpec, frameToPx } from "./badge-frame"
import type { GenerationInput } from "./poster-generation-input"
import { resizeLogoCached } from "./poster-image-cache"


type LogoResolveArgs = {
  logoFetch: Buffer
  logoFrame: BadgeFrame | null
  isFresh: boolean
  shape: GenerationInput["shape"]
  CW: number
  CH: number
  logoScale: GenerationInput["logoScale"]
  logoOffsetX: GenerationInput["logoOffsetX"]
  logoOffsetY: GenerationInput["logoOffsetY"]
  isLandscape: boolean
  logoAnchorEff: LogoAnchor
  logoTopAnchored: boolean
  logoMidAnchored: boolean
  logoHasBadges: boolean
  notchStepLogoMarginPct: number | null
  align: "left" | "center"
  logoSrc: GenerationInput["logoSrc"]
  /** Stile `costola`: riquadro del titolo di fianco/sopra al genere (solo ancora auto). */
  titleArea?: LogoTitleArea | null
}

export interface LogoTitleArea {
  left: number
  w: number
  bottom: number
  maxH: number
  align: "left" | "center"
}

// Estratto da poster-service.ts (corpo dell'IIFE di resize del logo, righe 638-711).
// Restituisce un oggetto nuovo ogni volta (il chiamante ne muta .top).
export async function resolveLogoResult({
  logoFetch, logoFrame, isFresh, shape, CW, CH, logoScale, logoOffsetX, logoOffsetY, isLandscape,
  logoAnchorEff, logoTopAnchored, logoMidAnchored, logoHasBadges, notchStepLogoMarginPct, align, logoSrc, titleArea,
}: LogoResolveArgs) {
          const lMeta = await sharp(logoFetch).metadata()
          const lw = lMeta.width || 200
          const lh = lMeta.height || 100
          // Single source: logoDefaultScaleFromAspect (logo-selection.ts).
          // (lw/lh hanno sempre fallback > 0, niente guardia null.)
          // Fresh EFFETTIVO + scala auto (null) = 100 (task8a: il default
          // Fresh non segue la curva aspect da 75 — impostazione 100, non
          // canvas 100%: il bound resta il title cap fresh + canvas).
          // Espliciti (anche 75) invariati; fallback Standard effettivo
          // (fresh+ranked senza rank valido) resta sulla curva aspect.
          const defScale = isFresh && logoScale == null
            ? FRESH_TITLE_LOGO_DEFAULT_SCALE
            : (logoDefaultScaleFromAspect(lw, lh) ?? 75)
          if (logoFrame) {
            const box = frameToPx(logoFrame, CW, CH)
            const maxUp = frameShapeSpec("logo", shape)?.maxUpscale ?? BADGE_FRAME_REGISTRY.logo.shapes.poster.maxUpscale
            const s = containScale(lw, lh, box.w, box.h, maxUp)
            const fitted = await resizeLogoCached(logoFetch, Math.max(1, Math.round(lw * s)), Math.max(1, Math.round(lh * s)), logoSrc)
            return {
              input: fitted.input,
              // Default (a assente): base ancorata al fondo della cornice, i loghi alti
              // crescono verso l'alto e la linea di base resta uguale tra poster.
              // `a`: 0 = a filo del bordo alto, 1 = centrato verticalmente.
              top: Math.round(logoFrame.a === 0 ? box.top : logoFrame.a === 1 ? box.top + (box.h - fitted.h) / 2 : box.top + box.h - fitted.h),
              left: Math.round(box.left + (box.w - fitted.w) / 2),
              w: fitted.w,
              h: fitted.h,
            } as const
          }
          const uScale = logoScale ?? defScale
          const uOx = logoOffsetX ?? 0
          const uOy = logoOffsetY ?? 0
          const layout = computeLogoLayout({
            posterW: CW, posterH: CH, logoW: lw, logoH: lh,
            logoScale: uScale,
            // Calibrazione geometrica landscape invisibile agli slider (+10 X /
            // -10 Y): si somma agli offset utente espliciti (anche 0), come
            // PORTRAIT_LOGO_TOP_OFFSET in portrait. Gli slider mostrano 0.
            // Con ancora attiva niente calibrazione X (gli offset sono relativi
            // all'angolo); la Y resta solo per le ancore basse (stessa quota
            // storica sopra la zona genere), non per quelle alte.
            logoOffsetX: uOx + (isLandscape && logoAnchorEff === "auto" ? LANDSCAPE_LOGO_SHIFT_X : 0),
            logoOffsetY: uOy + (isLandscape && !logoTopAnchored && !logoMidAnchored ? LANDSCAPE_LOGO_SHIFT_Y : 0),
            anchor: logoAnchorEff,
            hasBadges: logoHasBadges,
            // Fondo logo in linea col badge genere (~10px dal bordo, vedi
            // costanti landscape in logo-layout.ts). In portrait margine
            // maggiorato solo col badge genere (12% vs 10% storico).
            bottomMarginPct: isLandscape ? LANDSCAPE_LOGO_BOTTOM_MARGIN_PCT : (notchStepLogoMarginPct ?? (logoHasBadges ? 12 : undefined)),
            // Vincoli logo per formato (stessi di context.tsx e
            // poster-fit-score.ts): portrait cap solo altezza + calibrazione
            // +10px; landscape contenuto 40% larghezza / 24% altezza.
            // Fresh EFFETTIVO: l'utente comanda fino al canvas — i cap di
            // formato standard cadono SEMPRE (auto e esplicito condividono lo
            // stesso percorso: auto fresh vale 100 come esplicito 100, quindi
            // auto==esplicito100 byte-identici; l'unico bound resta il title
            // cap fresh, ingrandito della stessa % nel blocco 6b, più il
            // canvas). Standard e fallback Standard (ranked senza rank)
            // restano storici, quindi i render neutrali non-fresh sono
            // byte-identici.
            ...(isFresh
              ? {}
              : (isLandscape
                ? { maxWidthPct: LANDSCAPE_LOGO_MAX_WIDTH_PCT, maxHeightPct: LANDSCAPE_LOGO_MAX_HEIGHT_PCT, topOffset: LANDSCAPE_LOGO_TOP_OFFSET }
                : {
                    maxHeightPct: PORTRAIT_LOGO_MAX_HEIGHT_PCT,
                    topOffset: PORTRAIT_LOGO_TOP_OFFSET,
                  })),
            align,
          })
          if (titleArea && logoAnchorEff === "auto") {
            // Solo riduzione: la larghezza non supera mai il riquadro (il genere sta
            // a lato), l'altezza cresce con una scala esplicita oltre 100.
            const maxH = titleArea.maxH * Math.max(1, uScale / 100)
            const k = Math.min(1, titleArea.w / layout.width, maxH / layout.height)
            const fit = await resizeLogoCached(logoFetch, Math.max(1, Math.round(layout.width * k)), Math.max(1, Math.round(layout.height * k)), logoSrc)
            return {
              input: fit.input,
              top: Math.max(0, Math.round(titleArea.bottom - fit.h + uOy)),
              left: Math.round(titleArea.left + (titleArea.align === "center" ? (titleArea.w - fit.w) / 2 : 0) + uOx),
              w: fit.w,
              h: fit.h,
            } as const
          }
          const resized = await resizeLogoCached(logoFetch, layout.width, layout.height, logoSrc)
          const aW = resized.w
          const aH = resized.h
          return { input: resized.input, top: Math.max(0, Math.round(layout.top + (layout.height - aH))), left: Math.round(layout.left + ((layout.width - aW) / 2)), w: aW, h: aH } as const
}

