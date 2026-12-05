import { useMemo } from "react"
import type { PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import type { useNavigation } from "../useNavigation"
import { computeLogoOffsetBounds, PORTRAIT_LOGO_MAX_HEIGHT_PCT, PORTRAIT_LOGO_TOP_OFFSET, LANDSCAPE_LOGO_MAX_WIDTH_PCT, LANDSCAPE_LOGO_MAX_HEIGHT_PCT, LANDSCAPE_LOGO_BOTTOM_MARGIN_PCT, LANDSCAPE_LOGO_TOP_OFFSET } from "../logo-layout"
import { LAND_W, LAND_H } from "../constants"

/** Logo offset slider bounds for the open title (same limits as the server). */
export function useLogoBounds({ previewPoster, selectedLogo, logoScale, hasBadges, posterShape, logoAlign, logoAnchor }: {
  previewPoster: ReturnType<typeof useNavigation>["previewPoster"]
  selectedLogo: ReturnType<typeof useNavigation>["selectedLogo"]
  logoScale: number
  hasBadges: boolean
  posterShape: PosterEditorCtx["posterShape"]
  logoAlign: PosterEditorCtx["logoAlign"]
  logoAnchor: PosterEditorCtx["logoAnchor"]
}) {
  const logoBounds = useMemo(() => {
    if (!previewPoster || !selectedLogo) return { minX: -500, maxX: 500, minY: -500, maxY: 500 }
    // Stessi vincoli del server (poster-service): in landscape il canvas è
    // 16:9 col fondo logo in linea col badge genere (vedi costanti in
    // logo-layout.ts), con l'allineamento corrente.
    const isLandscapeShape = posterShape === "landscape"
    return computeLogoOffsetBounds({
      posterW: isLandscapeShape ? LAND_W : (previewPoster.width || 1000),
      posterH: isLandscapeShape ? LAND_H : (previewPoster.height || 1500),
      logoW: selectedLogo.width || 1,
      logoH: selectedLogo.height || 1,
      logoScale,
      hasBadges,
      align: isLandscapeShape ? logoAlign : "center",
      anchor: logoAnchor,
      // Stessi vincoli del server: margine 12% col badge genere (0.10 storico
      // senza), altrimenti i bound degli slider mentono sul render finale.
      ...(hasBadges ? { bottomMarginPct: 12 } : {}),
      ...(isLandscapeShape
        ? { maxWidthPct: LANDSCAPE_LOGO_MAX_WIDTH_PCT, maxHeightPct: LANDSCAPE_LOGO_MAX_HEIGHT_PCT, bottomMarginPct: LANDSCAPE_LOGO_BOTTOM_MARGIN_PCT, topOffset: LANDSCAPE_LOGO_TOP_OFFSET }
        : { maxHeightPct: PORTRAIT_LOGO_MAX_HEIGHT_PCT, topOffset: PORTRAIT_LOGO_TOP_OFFSET }),
    })
  }, [previewPoster, selectedLogo, logoScale, hasBadges, posterShape, logoAlign, logoAnchor])
  return logoBounds
}
