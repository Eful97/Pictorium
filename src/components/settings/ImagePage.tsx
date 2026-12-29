"use client"

import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import {
  matchesGradientPreset,
  NATURAL_GRADIENT_DEFAULTS,
  useCustomGradientPresets,
  type GradientPresetValues,
} from "@/lib/gradient-presets"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { BandStyles, READY_BANDS } from "@/components/settings/BandStyles"
import { ImageQualitySelector } from "@/components/settings/ImageQualitySelector"
import { Group, Row } from "@/components/settings/SettingsRows"
import { SliderField } from "@/components/settings/SliderField"
import { FixedStyleNote, previewAttrs } from "@/components/settings/StyleGallery"
import { useShapeBadgeDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"

function useBand(shape: BadgeShapeTarget) {
  const ed = usePosterEditor()
  const { scoped } = useShapeBadgeDefaults(shape)
  const [blurEnabled, setEnabled] = scoped("blurEnabled", ed.defaultBlurEnabled, ed.setDefaultBlurEnabled)
  const [gradientHeight, setHeight] = scoped("gradientHeight", ed.defaultGradientHeight, ed.setDefaultGradientHeight)
  const [blurIntensity, setIntensity] = scoped("blurIntensity", ed.defaultBlurIntensity, ed.setDefaultBlurIntensity)
  const [blurFade, setFade] = scoped("blurFade", ed.defaultBlurFade, ed.setDefaultBlurFade)
  const [blurDarkness, setDarkness] = scoped("blurDarkness", ed.defaultBlurDarkness, ed.setDefaultBlurDarkness)
  const [tintStrength, setTint] = scoped("tintStrength", ed.defaultTintStrength, ed.setDefaultTintStrength)
  const values: GradientPresetValues = { gradientHeight, blurIntensity, blurFade, blurDarkness, tintStrength, blurEnabled }
  const apply = (v: GradientPresetValues) => {
    setEnabled(true)
    setHeight(v.gradientHeight)
    setIntensity(v.blurIntensity)
    setFade(v.blurFade)
    setDarkness(v.blurDarkness)
    setTint(v.tintStrength)
  }
  return { values, apply, setEnabled, setHeight, setIntensity, setFade, setDarkness, setTint }
}

/** Value shown under the name of the part. */
export function useImageSummary(shape: BadgeShapeTarget): string {
  const { t } = useT()
  const customs = useCustomGradientPresets()
  const { values } = useBand(shape)
  if (!values.blurEnabled) return t("ui.settingsBandOff")
  const ready = READY_BANDS.find((p) => matchesGradientPreset(values, p.values))
  return ready ? t(ready.labelKey) : customs.find((p) => matchesGradientPreset(values, p.values))?.name ?? t("ui.settingsCustom")
}

export function ImagePage({ shape, onPreviewFamilyChange, onOpenLayout }: {
  shape: BadgeShapeTarget
  onPreviewFamilyChange?: (family: DefaultsPreviewFamily) => void
  onOpenLayout: () => void
}) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { scoped, restore } = useShapeBadgeDefaults(shape)
  const { values, apply, setEnabled, setHeight, setIntensity, setFade, setDarkness, setTint } = useBand(shape)
  const [topShade, setTopShade] = scoped("topShade", ed.defaultTopShade, ed.setDefaultTopShade)
  const [topShadeHeight, setTopShadeHeight] = scoped("topShadeHeight", ed.defaultTopShadeHeight, ed.setDefaultTopShadeHeight)
  const [layout] = scoped("posterLayout", ed.defaultPosterLayout, ed.setDefaultPosterLayout)
  const [layoutOthers] = scoped("posterLayoutOthers", ed.defaultPosterLayoutOthers, ed.setDefaultPosterLayoutOthers)
  const on = values.blurEnabled
  const percent = { min: 0, max: 100, boundsMin: 0, boundsMax: 100, unit: "%" }

  return (
    <div data-testid="image-page" {...previewAttrs("gradient", onPreviewFamilyChange)}>
      {isOnlySceneLayouts(layout, layoutOthers) && <div className="mb-5"><FixedStyleNote text="ui.settingsImageFixed" onOpenLayout={onOpenLayout} /></div>}
      <Group title={t("ui.settingsBand")} note={t("ui.settingsBandHint")}>
        <BandStyles values={values} apply={apply} setEnabled={setEnabled} columns="grid-cols-[repeat(auto-fill,minmax(130px,1fr))] md:grid-cols-4">
          {on && (
            <div>
              <SliderField label={t("ui.height")} {...percent} value={values.gradientHeight} min={5} boundsMin={5} onChange={setHeight} onReset={() => restore("gradientHeight", ed.setDefaultGradientHeight, 30)} />
              <SliderField label={t("ui.blurSection")} {...percent} value={values.blurIntensity} min={1} boundsMin={1} unit="px" onChange={setIntensity} onReset={() => restore("blurIntensity", ed.setDefaultBlurIntensity, NATURAL_GRADIENT_DEFAULTS.blurIntensity)} />
              <SliderField label={t("ui.fade")} {...percent} value={values.blurFade} onChange={setFade} onReset={() => restore("blurFade", ed.setDefaultBlurFade, NATURAL_GRADIENT_DEFAULTS.blurFade)} />
              <SliderField label={t("ui.darkness")} {...percent} value={values.blurDarkness} onChange={setDarkness} onReset={() => restore("blurDarkness", ed.setDefaultBlurDarkness, 30)} />
              <SliderField label={t("ui.tintStrength")} {...percent} value={values.tintStrength} onChange={setTint} onReset={() => restore("tintStrength", ed.setDefaultTintStrength, 20)} />
            </div>
          )}
        </BandStyles>
      </Group>

      <Group title={t("ui.topShade")} note={t("ui.topShadeHint")}>
        <div>
          <SliderField label={t("ui.intensity")} ariaLabel={t("ui.topShade")} {...percent} value={topShade} onChange={setTopShade} onReset={() => restore("topShade", ed.setDefaultTopShade, 50)} />
          <SliderField label={t("ui.height")} ariaLabel={t("ui.topShadeHeight")} {...percent} value={topShadeHeight} onChange={setTopShadeHeight} onReset={() => restore("topShadeHeight", ed.setDefaultTopShadeHeight, 25)} />
        </div>
      </Group>

      <Group title={t("ui.settingsWhichImage")}>
        <Row label={t("ui.settingsOriginalPosters")} hint={t("ui.settingsOriginalPostersHint")}>
          <Toggle
            value={shape === "landscape" ? ed.defaultDisableCleanBackdrops : ed.defaultDisableCleanPosters}
            onChange={shape === "landscape" ? ed.setDefaultDisableCleanBackdrops : ed.setDefaultDisableCleanPosters}
            label={`${t("ui.settingsOriginalPosters")} (${t(shape === "landscape" ? "ui.posterShapeLandscape" : "ui.posterShapePortrait")})`}
          />
        </Row>
        <Row label={t("ui.portraitBackdropFallback")} hint={t("ui.portraitBackdropFallbackHint")}>
          <Toggle value={ed.defaultPortraitBackdropFallback} onChange={ed.setDefaultPortraitBackdropFallback} label={t("ui.portraitBackdropFallback")} />
        </Row>
        <ImageQualitySelector target={shape} />
      </Group>
    </div>
  )
}
