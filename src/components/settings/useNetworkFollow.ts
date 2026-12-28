"use client"

import { useRef } from "react"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"
import { buildDefaultsPreviewUrlFromEditor } from "@/components/settings/DefaultsPosterPreview"
import type { BadgeShapeTarget } from "@/components/settings/useShapeDefaults"
import { resolveNetworkShapeView } from "@/lib/network-follow"
import { isFollowOffDisabled, neutralFollowOffsets } from "@/lib/network-freeze"
import type { DefaultsPreviewDemoMedia, DefaultsPreviewFamily } from "@/lib/poster-url"
import { useNetworkFreeze } from "@/lib/useNetworkFreeze"
import { useNetworkGeometry } from "@/lib/useNetworkGeometry"

export interface PreviewTarget {
  /** Format on screen. */
  previewShape: BadgeShapeTarget
  /** Same sample title as the displayed preview. */
  demoMedia?: DefaultsPreviewDemoMedia | null
  previewFamily?: DefaultsPreviewFamily | null
}

/**
 * Builder of the exact URL the defaults preview displays (same sample, same
 * device config): geometry read from it always comes from the same render.
 * It reads live values, so a pending request can compare against "now".
 */
export function useDefaultsPreviewBuilder({ previewShape, demoMedia, previewFamily }: PreviewTarget) {
  const { lang } = useT()
  const ed = usePosterEditor()
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const userId = usePSelector((v) => v.currentUserId)
  const localConfigToken = usePSelector((v) => v.localConfigToken)
  const live = { ed, demoMedia: demoMedia ?? null, previewShape, previewFamily: previewFamily ?? null, tmdbKey, userId, localConfigToken, lang }
  const liveRef = useRef(live)
  liveRef.current = live
  return () => {
    const L = liveRef.current
    return buildDefaultsPreviewUrlFromEditor(L.ed, {
      tmdbKey: L.tmdbKey,
      userId: L.userId,
      configToken: L.localConfigToken,
      lang: L.lang,
      demoMedia: L.demoMedia,
      previewShape: L.previewShape,
      previewFamily: L.previewFamily,
    })
  }
}

/**
 * "Follow the title logo" of the network logo, for one format. OFF locks the
 * actual top/left and the effective scale measured on the displayed preview;
 * ON restores the offsets it had, else neutral 0,0 (stored fixed coordinates
 * never come back as relative offsets).
 */
export function useNetworkFollow({ shape, enabled, target }: {
  shape: BadgeShapeTarget
  /** The controls are on screen: only then the preview is measured. */
  enabled: boolean
  target: PreviewTarget
}) {
  const ed = usePosterEditor()
  const isLandscape = shape === "landscape"
  const land = ed.landscape
  const build = useDefaultsPreviewBuilder(target)
  const { freezing, freezeOff, turnOn } = useNetworkFreeze()
  // Server semantics: portrait absolutes never leak into landscape.
  const landView = resolveNetworkShapeView(
    {
      networkLogoFollowTitle: ed.defaultNetworkLogoFollowTitle,
      networkLogoOffsetX: ed.defaultNetworkLogoOffsetX,
      networkLogoOffsetY: ed.defaultNetworkLogoOffsetY,
    },
    land,
    "landscape",
  )
  const followOn = isLandscape ? landView.follow : ed.defaultNetworkLogoFollowTitle !== false
  const networkLogo = isLandscape ? (land.networkLogo ?? ed.defaultNetworkLogo) !== false : ed.defaultNetworkLogo
  const previewUrl = enabled || isLandscape ? build().url : ""
  const { geometry, geometryLoading } = useNetworkGeometry(
    previewUrl,
    enabled && target.previewShape === shape && networkLogo && followOn && !!previewUrl,
  )
  const followOffDisabled = isFollowOffDisabled({
    networkLogo,
    hasPreviewUrl: !!previewUrl,
    hasTitle: true,
    freezing,
    geometryLoading,
    hasGeometry: geometry !== null,
  })
  const write = (v: { follow: boolean; scale?: number; offsetX: number; offsetY: number }) => {
    if (isLandscape) {
      ed.setLandscape({
        networkLogoFollowTitle: v.follow,
        ...(v.scale !== undefined ? { networkLogoScale: v.scale } : null),
        networkLogoOffsetX: v.offsetX,
        networkLogoOffsetY: v.offsetY,
      })
      return
    }
    ed.setDefaultNetworkLogoFollowTitle(v.follow)
    if (v.scale !== undefined) ed.setDefaultNetworkLogoScale(v.scale)
    ed.setDefaultNetworkLogoOffsetX(v.offsetX)
    ed.setDefaultNetworkLogoOffsetY(v.offsetY)
  }
  const posterShape = isLandscape ? "landscape" : "poster"
  const setFollow = (on: boolean) => {
    if (on) {
      const neutral = neutralFollowOffsets({ fixed: true })
      turnOn({ titleKey: "defaults", shape: posterShape, neutralX: neutral.x, neutralY: neutral.y, applyOn: write })
      return
    }
    const built = build()
    if (!built.url || built.shape !== posterShape) return
    void freezeOff({
      titleKey: "defaults",
      shape: posterShape,
      previewUrl: built.url,
      networkLogo,
      currentScale: isLandscape ? land.networkLogoScale ?? ed.defaultNetworkLogoScale : ed.defaultNetworkLogoScale,
      currentOffsetX: isLandscape ? landView.relativeX : ed.defaultNetworkLogoOffsetX,
      currentOffsetY: isLandscape ? landView.relativeY : ed.defaultNetworkLogoOffsetY,
      applyFixed: write,
      getLive: () => {
        const now = build()
        return { titleKey: "defaults", shape: now.shape, previewUrl: now.url }
      },
    })
  }
  return { followOn, followOffDisabled, freezing, setFollow, landView, previewUrl }
}
