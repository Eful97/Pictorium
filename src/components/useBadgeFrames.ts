import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { standardAnchorsReachable } from "@/lib/badge-anchor"
import { BADGE_FRAME_REGISTRY, defaultFrameKeyFor, frameAppliesFor, resolveBadgeFrameChain } from "@/lib/badge-frame"
import { genreFrameApplies, topFrameApplies } from "@/lib/badge-layout"
import { qualityGroupNotchMaterial } from "@/lib/badge-styles"

/** Which badges of the open title a frame holds: there, moves and size change nothing. */
export function useBadgeFrames() {
  const ed = usePosterEditor()
  // Cornici badge superiore (rank/extra) e genere: il riquadro governa scala e posizione.
  const frameChainOn = (family: "rank" | "extra" | "genre" | "separate" | "quality" | "network"): boolean =>
    standardAnchorsReachable(ed.posterLayout, ed.posterFreshScope, ed.posterLayoutOthers)
    && frameAppliesFor(family, ed.posterShape, "standard")
    && resolveBadgeFrameChain(ed[BADGE_FRAME_REGISTRY[family].key], ed[defaultFrameKeyFor(family, ed.posterShape, "standard")]) !== null
  // Stessi gate del server: dove la cornice è ignorata (nastro, notch, bar, ...) i controlli restano attivi.
  const rank = frameChainOn("rank")
    && topFrameApplies({ topBadgeType: "rank", rankingBadgeStyle: ed.rankingBadgeStyle, extraBadgeStyle: ed.extraBadgeStyle, showComingSoon: false, hasTopBadge: true })
  const extra = frameChainOn("extra")
    && topFrameApplies({ topBadgeType: "extra", rankingBadgeStyle: ed.rankingBadgeStyle, extraBadgeStyle: ed.extraBadgeStyle, showComingSoon: false, hasTopBadge: true })
  const genre = frameChainOn("genre") && genreFrameApplies({ badgeStyle: ed.badgeStyle, posterLayout: "standard" })
  // Quality, separate ratings and network: the frame takes the position (and, for
  // the separate ratings, the sideways move); size stays free.
  const quality = frameChainOn("quality")
    && (ed.posterLayout === "standard" || qualityGroupNotchMaterial(ed.qualityBadgeStyle, ed.ageBadgeStyle) === null)
  const separate = frameChainOn("separate")
  const network = frameChainOn("network")
  return { rank, extra, genre, separate, quality, network }
}
