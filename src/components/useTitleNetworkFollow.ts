"use client"

/** "Follow the title logo" and reset of the network logo of the open title. */
import { useRef } from "react"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { isFollowOffDisabled, neutralFollowOffsets } from "@/lib/network-freeze"
import { useNetworkFreeze } from "@/lib/useNetworkFreeze"
import { useNetworkGeometry } from "@/lib/useNetworkGeometry"
import { resolveNetworkShapeView } from "@/lib/network-follow"
import { defaultFrameKeyFor, frameAppliesFor, frameLayoutOfPosterLayout, resolveBadgeFrameChain } from "@/lib/badge-frame"
import { standardAnchorsReachable } from "@/lib/badge-anchor"

/** `measure` reads where the logo is painted, needed only to turn follow off. */
export function useTitleNetworkFollow({ measure = true }: { measure?: boolean } = {}) {
  const previewUrl = usePSelector((v) => v.previewUrl)
  const selected = usePSelector((v) => v.selected)
  const ed = usePosterEditor()
  const { freezing, freezeOff, turnOn } = useNetworkFreeze()
  const isLandShape = ed.posterShape === "landscape"
  // Live snapshot for the freeze stale guard (title/shape/URL at response
  // time, never the click-time ones).
  const liveRef = useRef({ titleKey: "", shape: "poster", previewUrl: "" })
  const titleKey = selected ? `${selected.media_type}:${selected.id}` : ""
  liveRef.current = {
    titleKey,
    shape: ed.posterShape,
    previewUrl: previewUrl || "",
  }
  // Cornice network risolta (titolo ?? globale, default della shape aperta): il server
  // ignora follow-title e coordinate/offset del network (il box governa), quindi
  // follow e X/Y si bloccano; la scala resta.
  // Fresh/Card: cornice globale PROPRIA del layout (nessuna bozza per-title).
  // Con scope `ranked` il titolo può ricadere su Standard: blocca se una delle
  // due cornici possibili (Standard o del layout) è attiva.
  const networkVariantLayout = frameLayoutOfPosterLayout(ed.posterLayout)
  const networkFramed = (standardAnchorsReachable(ed.posterLayout, ed.posterFreshScope, ed.posterLayoutOthers)
    && frameAppliesFor("network", ed.posterShape, "standard")
    && resolveBadgeFrameChain(ed.networkFrame, ed[defaultFrameKeyFor("network", ed.posterShape, "standard")]) !== null)
    || (networkVariantLayout !== "standard"
      && frameAppliesFor("network", ed.posterShape, networkVariantLayout)
      && resolveBadgeFrameChain(ed[defaultFrameKeyFor("network", ed.posterShape, networkVariantLayout)]) !== null)
  // Follow network ("Follow the title logo", default ON): OFF freezes the
  // actually composed geometry (debug fetch on the exact preview URL, never
  // a client recompute) and writes actual top/left + effective post-shrink
  // scale into the sliders; ON restores the priors or neutral offsets.
  // Title+shape key + live-URL guard against stale responses. OFF stays
  // disabled until the shared geometry prefetch proves the network box is
  // actually rendered (same URL the freeze reads, debounced).
  const geoEnabled = measure && ed.networkLogo && ed.networkLogoFollowTitle && !!previewUrl && !!selected
  const { geometry: netGeometry, geometryLoading: netGeometryLoading } = useNetworkGeometry(previewUrl || "", geoEnabled)
  const followOffDisabled = isFollowOffDisabled({
    networkLogo: ed.networkLogo,
    hasPreviewUrl: !!previewUrl,
    hasTitle: !!selected,
    freezing,
    geometryLoading: netGeometryLoading,
    hasGeometry: netGeometry !== null,
  })
  const handleFollowChange = (v: boolean) => {
    if (v) {
      // Stash miss (e.g. reload with fixed absolutes stored): neutral 0,0 —
      // stored fixed coords must never re-enter as relative offsets.
      const neutral = neutralFollowOffsets({
        fixed: !ed.networkLogoFollowTitle || ed.defaultNetworkLogoFollowTitle === false,
        relativeX: ed.defaultNetworkLogoOffsetX,
        relativeY: ed.defaultNetworkLogoOffsetY,
      })
      turnOn({
        titleKey,
        shape: isLandShape ? "landscape" : "poster",
        neutralX: neutral.x,
        neutralY: neutral.y,
        applyOn: ({ follow, offsetX, offsetY }) => {
          ed.setNetworkLogoFollowTitle(follow)
          ed.setNetworkLogoOffsetX(offsetX)
          ed.setNetworkLogoOffsetY(offsetY)
        },
      })
      return
    }
    if (!titleKey) return
    void freezeOff({
      titleKey,
      shape: isLandShape ? "landscape" : "poster",
      previewUrl,
      networkLogo: ed.networkLogo,
      currentScale: ed.networkLogoScale,
      currentOffsetX: ed.networkLogoOffsetX,
      currentOffsetY: ed.networkLogoOffsetY,
      applyFixed: ({ follow, scale, offsetX, offsetY }) => {
        ed.setNetworkLogoFollowTitle(follow)
        ed.setNetworkLogoScale(scale)
        ed.setNetworkLogoOffsetX(offsetX)
        ed.setNetworkLogoOffsetY(offsetY)
      },
      getLive: () => ({ ...liveRef.current }),
    })
  }
  const reset = () => { const land = ed.landscape; const netView = resolveNetworkShapeView({ networkLogoFollowTitle: ed.defaultNetworkLogoFollowTitle, networkLogoOffsetX: ed.defaultNetworkLogoOffsetX, networkLogoOffsetY: ed.defaultNetworkLogoOffsetY }, land, isLandShape ? "landscape" : "poster"); ed.setNetworkLogoScale(isLandShape ? (land.networkLogoScale ?? ed.defaultNetworkLogoScale) : ed.defaultNetworkLogoScale); ed.setNetworkLogoOffsetX(netView.follow ? netView.relativeX : (netView.fixedX ?? 0)); ed.setNetworkLogoOffsetY(netView.follow ? netView.relativeY : (netView.fixedY ?? 0)); ed.setNetworkLogoFollowTitle(netView.follow) }
  // A frame (Standard, or the one of the layout) holds follow and moves; size stays free.
  return {
    framed: networkFramed,
    toggleDisabled: networkFramed || freezing || (ed.networkLogoFollowTitle && followOffDisabled),
    change: handleFollowChange,
    reset,
  }
}
