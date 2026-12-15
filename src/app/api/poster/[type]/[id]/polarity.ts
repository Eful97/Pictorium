import { computeBottomLight } from "@/lib/accent-color"
import { badgeSampleWindow, topBadgeSampleAnchor } from "@/lib/badge-layout"
import { TOP_LIGHT_LUMINANCE } from "@/lib/constants"
import type { resolvePosterRenderConfig } from "@/lib/poster-config"
import { STD_W, bottomLuminance, topLuminance } from "@/lib/poster-render-helpers"

interface PolarityInput {
  renderConfig: ReturnType<typeof resolvePosterRenderConfig>
  hardenedParams: URLSearchParams
  posterBuf: Parameters<typeof topLuminance>[0]
  analysisKey: Parameters<typeof topLuminance>[1]
  qBottomLight: string | null
  bottomLum: Parameters<typeof computeBottomLight>[0]
  topLight: boolean
  isLandscape: boolean
}

/** Polarità chiaro/scuro dei badge: override query, altrimenti misura sulla finestra del badge. */
export async function resolveBadgePolarity(input: PolarityInput) {
  const { renderConfig, hardenedParams, posterBuf, analysisKey, qBottomLight, bottomLum, topLight, isLandscape } = input
  const {
    blurDarkness, blurEnabled, rankingEnabled, posterLayout, preRelease, extraBadgeAnchor, topBadgeAnchor,
    rankingBadgeStyle, extraBadgeStyle, ribbonSide, logoAlign,
  } = renderConfig
  // Polarità del badge genere in basso: speculare a topLight, ma corretta per
  // la banda blur (che scurisce il fondo) — vedi computeBottomLight. `bl`
  // esplicito vince (preview WYSIWYG), altrimenti decide il server.
  const bottomLight = (qBottomLight === "1" || qBottomLight === "true") ? true : (qBottomLight === "0" || qBottomLight === "false") ? false : (computeBottomLight(bottomLum, blurDarkness, blurEnabled) ?? topLight)

  // Polarità misurata sulla finestra del badge (badgeSampleWindow) invece
  // della striscia intera. tl=/bl= espliciti vincono su tutto.
  // La misura avviene sempre sulla tela 500×750 (computeRegionStats senza
  // canvas): le proporzioni restano le stesse anche in landscape, quindi la
  // finestra si calcola sempre su STD_W (mai LAND_W).
  const badgeCanvasWidth = STD_W
  const topBadgeType: "rank" | "extra" = rankingEnabled ? "rank" : "extra"
  // `tanc` sposta il corpo rank, `xanc` il badge extra (tipo scelto come nel
  // render: rank → tanc, extra → xanc). Solo Standard senza Coming Soon (il
  // nastro occupa lo slot alto): la finestra di polarità segue la stessa gate.
  const sampleTopAnchor = (!posterLayout || posterLayout === "standard") && !preRelease
    ? (topBadgeType === "extra" ? extraBadgeAnchor : topBadgeAnchor) : "auto"
  const topBadgeSampleSide = topBadgeSampleAnchor({ topBadgeType, rankingBadgeStyle, extraBadgeStyle, ribbonSide, topBadgeAnchor: sampleTopAnchor })
  const topBadgeWindow = badgeSampleWindow(topBadgeSampleSide, badgeCanvasWidth)
  const qTopLightRaw = hardenedParams.get("tl")
  const qTopLightExplicit = qTopLightRaw === "1" || qTopLightRaw === "true" ? true : qTopLightRaw === "0" || qTopLightRaw === "false" ? false : null
  let topBadgeLight: boolean
  if (qTopLightExplicit !== null) {
    topBadgeLight = qTopLightExplicit
  } else {
    const lum = await topLuminance(posterBuf, analysisKey, topBadgeWindow)
    topBadgeLight = (lum ?? 0.5) > TOP_LIGHT_LUMINANCE
  }
  // genre badge anchor
  let genreBadgeAnchor: "center" | "left" | "right" = "center"
  if (isLandscape && logoAlign === "left") genreBadgeAnchor = "left"
  const genreBadgeWindow = badgeSampleWindow(genreBadgeAnchor, badgeCanvasWidth)
  const qBottomLightExplicit = qBottomLight === "1" || qBottomLight === "true" ? true : qBottomLight === "0" || qBottomLight === "false" ? false : null
  let genreBadgeLight: boolean
  if (qBottomLightExplicit !== null) {
    genreBadgeLight = qBottomLightExplicit
  } else {
    const lum = await bottomLuminance(posterBuf, analysisKey, genreBadgeWindow)
    const computed = computeBottomLight(lum, blurDarkness, blurEnabled)
    genreBadgeLight = computed ?? topBadgeLight
  }
  return { bottomLight, topBadgeLight, genreBadgeLight }
}
