"use client"

import type { ComponentProps } from "react"
import { SceneLayoutNote } from "@/components/SceneLayoutNote"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { usePerTitleLayout } from "@/components/usePerTitleLayout"
import { useTitlePlacement } from "@/components/useTitlePlacement"
import type { AnchorPosition } from "@/lib/badge-anchor"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import { LogoContent } from "./CustomizePanel"
import { FrameActions } from "./FrameActions"

/** Title page of the title editor: the logos first, then where the chosen one sits. */
export function TitleTool(props: Omit<ComponentProps<typeof LogoContent>, "page">) {
  return (
    <>
      <LogoContent {...props} page />
      <Placement />
    </>
  )
}

function Placement() {
  const { t } = useT()
  const ed = usePosterEditor()
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const bounds = usePSelector((v) => v.logoBounds)
  const { anchorable, framed, range, resetScale } = useTitlePlacement()
  const { stylable } = usePerTitleLayout()
  // Text written by hand is placed exactly like a logo.
  if (ed.logoDisabled || (!selectedLogo && !ed.logoText.trim())) return null
  const note = <SceneLayoutNote layout={ed.posterLayout} others={ed.posterLayoutOthers} />
  if (isOnlySceneLayouts(ed.posterLayout, ed.posterLayoutOthers)) return note
  const center = () => { ed.setLogoOffsetX(0); ed.setLogoOffsetY(0) }
  const track = (min: number, max: number) => ({ min, max, boundsMin: min, boundsMax: max })
  return (
    <div data-testid="editor-title-placement" className="ed-placement">
      {note}
      <PlacementGroup
        anchorLabel={t("ui.logoAnchor")}
        anchor={anchorable ? ed.logoAnchor ?? "auto" : undefined}
        onAnchor={(a) => { ed.setLogoAnchor(a as AnchorPosition | "auto"); center() }}
        autoOnly
        noDrag={framed || !stylable}
        sized
        scale={ed.logoScale}
        scaleRange={range}
        scaleTrack={range}
        scaleNote={ed.logoScaleExplicit ? undefined : t("ui.auto")}
        onScale={ed.setLogoScale}
        x={ed.logoOffsetX}
        y={ed.logoOffsetY}
        rangeX={track(bounds.minX, bounds.maxX)}
        rangeY={track(bounds.minY, bounds.maxY)}
        onX={ed.setLogoOffsetX}
        onY={ed.setLogoOffsetY}
        shape={ed.posterShape === "landscape" ? "landscape" : "portrait"}
        onResetOne={(k) => { if (k === "scale") resetScale(); else if (k === "x") ed.setLogoOffsetX(0); else ed.setLogoOffsetY(0) }}
        onReset={() => { resetScale(); center() }}
        frameActions={framed && <FrameActions family="logo" />}
      />
    </div>
  )
}
