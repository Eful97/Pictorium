"use client"

import { topFrameApplies } from "@/lib/badge-layout"
import { AnchorPositionSelector } from "@/components/AnchorPositionSelector"
import { SceneLayoutNote } from "@/components/SceneLayoutNote"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import { standardAnchorsReachable } from "@/lib/badge-anchor"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { QualityAnchorSelector } from "@/components/QualityAnchorSelector"
import { SeparateAnchorSelector } from "@/components/SeparateAnchorSelector"
import { TopBadgeAnchorSelector } from "@/components/TopBadgeAnchorSelector"
import { BottomAnchorSelector } from "@/components/BottomAnchorSelector"
import { usePSelector } from "@/lib/context"
import { BADGE_FRAME_REGISTRY, frameShapeApplies, resolveBadgeFrameChain, type BadgeFrameFamily } from "@/lib/badge-frame"
import { qualityGroupNotchMaterial } from "@/lib/badge-styles"
import {
  type EffectiveBadgeFlags,
  isBottomActive,
  isCustomRatingsActive,
  isExtraStyleActive,
  isGenreStyleActive,
  isQualityStyleActive,
  isSeparateColumnActive,
  isRankStyleActive,
} from "@/components/settings/SettingsElementAvailability"

export function PositionControls() {
  const { t } = useT()
  const ed = usePosterEditor()
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const anchorsReachable = standardAnchorsReachable(ed.posterLayout, ed.posterFreshScope, ed.posterLayoutOthers)
  // Solo ciò che il poster disegna davvero: un elemento spento non ha posizione.
  const flags: EffectiveBadgeFlags = {
    globalBadges: ed.globalBadges,
    badgeGenre: ed.badgeGenre,
    badgeYear: ed.badgeYear,
    badgeRating: ed.badgeRating,
    separateRatings: ed.separateRatings,
    separateRatingsStyle: ed.separateRatingsStyle,
    rankingBadges: ed.rankingBadges,
    sashOrder: ed.defaultSashOrder,
    badgeQuality: ed.badgeQuality,
    customRatings: ed.customRatings,
    networkLogo: ed.networkLogo,
    preRelease: ed.preRelease,
  }
  const badgesOn = ed.globalBadges !== false
  const show = {
    logo: anchorsReachable && !!selectedLogo,
    rank: ed.posterLayout === "standard" && badgesOn && isRankStyleActive(flags),
    extra: anchorsReachable && badgesOn && isExtraStyleActive(flags),
    network: badgesOn && ed.networkLogo,
    quality: anchorsReachable && badgesOn && isQualityStyleActive(flags),
    separateColumn: anchorsReachable && badgesOn && isSeparateColumnActive(flags),
    bottom: anchorsReachable && (isGenreStyleActive(flags) || isBottomActive(flags) || isCustomRatingsActive(flags)),
  }

  // Cornice qualità risolta (titolo ?? globale): sul server il box governa
  // posizione e ancora, quindi i controlli della famiglia si bloccano. Gate UI:
  // ancore Standard raggiungibili, famiglia con spec per la shape; linguetta solo in Standard.
  // Per shape: il default e' quello della shape aperta (`default*FrameLandscape` in landscape).
  const frameOn = (family: BadgeFrameFamily): boolean => anchorsReachable && frameShapeApplies(family, ed.posterShape)
  const frameDef = (family: BadgeFrameFamily): string | null =>
    ed[ed.posterShape === "landscape" ? BADGE_FRAME_REGISTRY[family].defaultLandKey : BADGE_FRAME_REGISTRY[family].defaultKey] ?? null
  const framedNetwork = frameOn("network") && resolveBadgeFrameChain(ed.networkFrame, frameDef("network")) !== null
  const framedQuality = frameOn("quality")
    && (ed.posterLayout === "standard" || qualityGroupNotchMaterial(ed.qualityBadgeStyle, ed.ageBadgeStyle) === null)
    && resolveBadgeFrameChain(ed.qualityFrame, frameDef("quality")) !== null
  const framedSeparate = frameOn("separate")
    && resolveBadgeFrameChain(ed.separateFrame, frameDef("separate")) !== null
  const framedLogo = frameOn("logo") && resolveBadgeFrameChain(ed.logoFrame, frameDef("logo")) !== null
  const topGate = (type: "rank" | "extra"): boolean =>
    topFrameApplies({ topBadgeType: type, rankingBadgeStyle: ed.rankingBadgeStyle, extraBadgeStyle: ed.extraBadgeStyle, showComingSoon: false, hasTopBadge: true })
  const framedRank = frameOn("rank") && topGate("rank") && resolveBadgeFrameChain(ed.rankFrame, frameDef("rank")) !== null
  const framedExtra = frameOn("extra") && topGate("extra") && resolveBadgeFrameChain(ed.extraFrame, frameDef("extra")) !== null

  const frameActions = (family: BadgeFrameFamily, own: string | null) => (
    <div className="flex flex-wrap gap-1.5">
      <button type="button" data-testid={`badge-frame-${family}-remove-title`}
        onClick={() => ed.setFrame(family, "0")}
        className="rounded bg-surface2/60 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-surface2">
        {t("ui.badgeFrameRemoveForTitle")}
      </button>
      {own !== null && (
        <button type="button" data-testid={`badge-frame-${family}-use-global`}
          onClick={() => ed.setFrame(family, null)}
          className="rounded bg-surface2/60 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-surface2">
          {t("ui.badgeFrameUseGlobal")}
        </button>
      )}
    </div>
  )

  const frameLock = (family: BadgeFrameFamily, framed: boolean, own: string | null, children: React.ReactNode) => (
    <div className="space-y-1.5">
      {framed && <p className="px-1 text-[11px] text-muted italic leading-tight">{t("ui.badgeFrameLockedCaption")}</p>}
      <div
        inert={framed || undefined}
        aria-disabled={framed || undefined}
        className={framed ? "opacity-50 pointer-events-none" : undefined}
      >
        {children}
      </div>
      {framed && frameActions(family, own)}
    </div>
  )

  const card = (key: string, children: React.ReactNode) => (
    <div key={key} className="bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-1.5 shadow-sm animate-fade-in">
      {children}
    </div>
  )

  // Scene layouts are fixed compositions: nothing here would move anything.
  if (isOnlySceneLayouts(ed.posterLayout, ed.posterLayoutOthers)) return <SceneLayoutNote layout={ed.posterLayout} others={ed.posterLayoutOthers} />

  return (
    <div className="space-y-3">
      <h3 className="px-1 font-semibold text-zinc-200">{t("ui.position")}</h3>
      <SceneLayoutNote layout={ed.posterLayout} others={ed.posterLayoutOthers} />
      {!Object.values(show).some(Boolean) && (
        <p className="px-1 text-[11px] text-muted italic leading-tight">{t("ui.positionTabInactive")}</p>
      )}
      {show.logo && card("logo",
        frameLock("logo", framedLogo, ed.logoFrame, <AnchorPositionSelector label="ui.logoAnchor" testId="logo-anchor-group" optionTestPrefix="logo-anchor" value={ed.logoAnchor} onChange={(v) => { ed.setLogoAnchor(v); ed.setLogoOffsetX(0); ed.setLogoOffsetY(0) }} />)
      )}
      {show.rank && card("rank",
        frameLock("rank", framedRank, ed.rankFrame, <TopBadgeAnchorSelector value={ed.topBadgeAnchor} testId="badge-top-badge-anchor-group"
          onChange={(a) => { ed.setTopBadgeAnchor(a); ed.setTopBadgeOffsetX(0); ed.setTopBadgeOffsetY(0) }} />)
      )}
      {show.extra && card("extra",
        frameLock("extra", framedExtra, ed.extraFrame, <TopBadgeAnchorSelector label="ui.extraBadgeAnchor" optionTestPrefix="extra-badge-anchor" testId="badge-extra-badge-anchor-group"
          value={ed.extraBadgeAnchor} onChange={(a) => { ed.setExtraBadgeAnchor(a); ed.setExtraBadgeOffsetX(0); ed.setExtraBadgeOffsetY(0) }} />)
      )}
      {show.network && card("network",
        frameLock("network", framedNetwork, ed.networkFrame, <AnchorPositionSelector logoRelative label="ui.networkLogoPosition" testId="badge-netpos-group" optionTestPrefix="netpos" value={ed.networkLogoPosition} onChange={(v) => ed.setNetworkLogoPosition(v)} />)
      )}
      {show.quality && card("quality",
        frameLock("quality", framedQuality, ed.qualityFrame, <QualityAnchorSelector value={ed.qualityAnchor} onChange={ed.setQualityAnchor} />)
      )}
      {show.separateColumn && card("separate",
        frameLock("separate", framedSeparate, ed.separateFrame, <SeparateAnchorSelector value={ed.separateAnchor} onChange={ed.setSeparateAnchor} />)
      )}
      {show.bottom && card("bottom",
        <BottomAnchorSelector value={ed.bottomAnchor} onChange={ed.setBottomAnchor} />
      )}
    </div>
  )
}
