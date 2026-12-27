"use client"

import type { ComponentProps } from "react"
import { Fold } from "@/components/Fold"
import { SceneLayoutNote } from "@/components/SceneLayoutNote"
import { BandStyles } from "@/components/settings/BandStyles"
import { LINK_BUTTON } from "@/components/settings/SettingsRows"
import { SliderField } from "@/components/settings/SliderField"
import { Toggle } from "@/components/Toggle"
import { useTitleGradient } from "@/components/useTitleGradient"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import { AssetsContent } from "./AssetsPanel"

const PERCENT = { min: 0, max: 100, boundsMin: 0, boundsMax: 100, unit: "%" }

/** Image page of the title editor: the pictures first, then what is done to them. */
export function ImageTool(props: Omit<ComponentProps<typeof AssetsContent>, "page">) {
  return (
    <>
      <AssetsContent {...props} page />
      <Band />
    </>
  )
}

function Band() {
  const { t } = useT()
  const ed = usePosterEditor()
  const { values: v, set, apply, reset, natural } = useTitleGradient()
  if (isOnlySceneLayouts(ed.posterLayout, ed.posterLayoutOthers)) return <p className="ed-note mt-6">{t("ui.settingsImageFixed")}</p>
  return (
    <section data-testid="editor-band">
      <div className="ed-heading">
        <h3>{t("ui.settingsBand")}</h3>
        <button type="button" className={LINK_BUTTON} onClick={reset}>{t("ui.reset")}</button>
      </div>
      <SceneLayoutNote layout={ed.posterLayout} others={ed.posterLayoutOthers} />
      <BandStyles values={v} apply={apply} setEnabled={(blurEnabled) => set({ blurEnabled })} columns="grid-cols-4">
        {v.blurEnabled && (
          <div className="ed-rows">
            <Fold label={t("ui.settingsAllDetails")} testId="editor-band-details">
              <SliderField {...PERCENT} label={t("ui.height")} min={5} boundsMin={5} value={v.gradientHeight} onChange={(gradientHeight) => set({ gradientHeight })} onReset={() => set({ gradientHeight: natural.gradientHeight })} />
              <SliderField {...PERCENT} label={t("ui.blurSection")} min={1} boundsMin={1} unit="px" value={v.blurIntensity} onChange={(blurIntensity) => set({ blurIntensity })} onReset={() => set({ blurIntensity: natural.blurIntensity })} />
              <SliderField {...PERCENT} label={t("ui.fade")} value={v.blurFade} onChange={(blurFade) => set({ blurFade })} onReset={() => set({ blurFade: natural.blurFade })} />
              <SliderField {...PERCENT} label={t("ui.darkness")} value={v.blurDarkness} onChange={(blurDarkness) => set({ blurDarkness })} onReset={() => set({ blurDarkness: natural.blurDarkness })} />
              <SliderField {...PERCENT} label={t("ui.tintStrength")} value={v.tintStrength} onChange={(tintStrength) => set({ tintStrength })} onReset={() => set({ tintStrength: natural.tintStrength })} />
            </Fold>
          </div>
        )}
      </BandStyles>
      <div className="ed-rows">
        <div className="ed-line">
          <span>{t("ui.topShade")}</span>
          <Toggle value={v.topShade > 0} onChange={(on) => set({ topShade: on ? 50 : 0 })} label={t("ui.topShade")} />
        </div>
        {v.topShade > 0 && (
        <div className="ed-pad">
          <SliderField {...PERCENT} label={t("ui.intensity")} ariaLabel={t("ui.topShade")} value={v.topShade} onChange={(topShade) => set({ topShade })} onReset={() => set({ topShade: 50 })} />
          <SliderField {...PERCENT} label={t("ui.height")} ariaLabel={t("ui.topShadeHeight")} value={v.topShadeHeight} onChange={(topShadeHeight) => set({ topShadeHeight })} onReset={() => set({ topShadeHeight: 25 })} />
        </div>
        )}
      </div>
    </section>
  )
}
