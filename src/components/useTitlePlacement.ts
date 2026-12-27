import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { standardAnchorsReachable } from "@/lib/badge-anchor"
import { defaultFrameKeyFor, frameAppliesFor, resolveBadgeFrameChain } from "@/lib/badge-frame"
import { FRESH_TITLE_LOGO_MAX_SCALE, logoEffectiveAutoScale, resolveLogoDisplayedRank, STANDARD_TITLE_LOGO_MAX_SCALE } from "@/lib/logo-selection"

/** Size and position rules of the title logo of the open title, shared by both editors. */
export function useTitlePlacement() {
  const ed = usePosterEditor()
  const selected = usePSelector((v) => v.selected)
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const trendRank = usePSelector((v) => v.trendRank)
  const mdblistAnime = usePSelector((v) => v.mdblistAnimeList)

  const resetScale = () => {
    // Reset = torna AUTO (correzione c1): Fresh effettivo = 100, fallback
    // Standard = aspect — mai 75/100 baked come esplicito. Il rank-effect in
    // context riallinea al rank noto. Soppressione extra/Coming Soon (c2):
    // custom o pre-release (nastro attivo) = nessun rank mostrato.
    const animeRank = selected ? (mdblistAnime?.find((a) => a.id === selected.id)?.rank ?? null) : null
    const hasCustomExtra = typeof ed.customBadge === "string" && ed.customBadge.trim().length > 0
    const displayed = resolveLogoDisplayedRank({ trendRank, animeRank, rankingEnabled: ed.rankingBadges, hasCustomExtra, showComingSoon: ed.preRelease && !hasCustomExtra })
    ed.setLogoScale(
      logoEffectiveAutoScale(selectedLogo, { posterLayout: ed.posterLayout, posterFreshScope: ed.posterFreshScope, displayedRank: displayed }),
      { auto: true },
    )
  }

  // A layout made of a drawn scene, or Fresh, decides the position by itself.
  const anchorable = standardAnchorsReachable(ed.posterLayout, ed.posterFreshScope, ed.posterLayoutOthers)
  // Cornice logo titolo (solo Standard): il riquadro governa scala e posizione.
  const framed = anchorable
    && frameAppliesFor("logo", ed.posterShape, "standard")
    && resolveBadgeFrameChain(ed.logoFrame, ed[defaultFrameKeyFor("logo", ed.posterShape, "standard")]) !== null
  // Titolo Fresh selezionato: scala 10..200 (richiesta utente); Standard invariato 10..100.
  // Con Fresh selezionato ma fallback Standard effettivo il controllo 200 resta disponibile come
  // preferenza, ma finché la scala è auto lo Standard non si muove.
  const range = [10, ed.posterLayout === "fresh" ? FRESH_TITLE_LOGO_MAX_SCALE : STANDARD_TITLE_LOGO_MAX_SCALE] as const

  return { anchorable, framed, range, resetScale }
}
