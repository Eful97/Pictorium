"use client"

import { useRef, useState, type ReactNode } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import {
  addCustomGradientPreset,
  deleteCustomGradientPreset,
  GRADIENT_PRESET_COLOR,
  GRADIENT_PRESET_NERO,
  matchesGradientPreset,
  MAX_CUSTOM_GRADIENT_PRESETS,
  NATURAL_GRADIENT_DEFAULTS,
  useCustomGradientPresets,
  type GradientPresetValues,
} from "@/lib/gradient-presets"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { usePresetTransfer } from "@/lib/usePresetTransfer"
import { ImageQualitySelector } from "@/components/settings/ImageQualitySelector"
import { DANGER_LINK, Group, LINK_BUTTON, Row, SOFT_BUTTON } from "@/components/settings/SettingsRows"
import { SliderField } from "@/components/settings/SliderField"
import { FixedStyleNote, previewAttrs, TILE, TILE_FACE, tileRing, tileText } from "@/components/settings/StyleGallery"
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

const READY = [
  { id: "natural", labelKey: "ui.gradientPresetNatural", values: NATURAL_GRADIENT_DEFAULTS },
  { id: "color", labelKey: "ui.gradientPresetColor", values: GRADIENT_PRESET_COLOR },
  { id: "black", labelKey: "ui.posterLayoutSkinBlack", values: GRADIENT_PRESET_NERO },
] as const

/** Value shown under the name of the part. */
export function useImageSummary(shape: BadgeShapeTarget): string {
  const { t } = useT()
  const customs = useCustomGradientPresets()
  const { values } = useBand(shape)
  if (!values.blurEnabled) return t("ui.settingsBandOff")
  const ready = READY.find((p) => matchesGradientPreset(values, p.values))
  return ready ? t(ready.labelKey) : customs.find((p) => matchesGradientPreset(values, p.values))?.name ?? t("ui.settingsCustom")
}

/** Bottom half of a drawn poster with one band on it: the numbers of the preset, no real poster to generate. */
function BandMini({ values }: { values: GradientPresetValues | null }) {
  const fade = values ? `linear-gradient(to top, #000 ${100 - values.blurFade}%, transparent)` : ""
  const tint = values ? `color-mix(in srgb, #b4541f ${values.tintStrength}%, transparent)` : ""
  return (
    <span className="relative block h-[70px] w-full overflow-hidden bg-linear-to-b from-[#f0b465] to-[#c9793a]">
      <svg viewBox="0 0 120 70" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <circle cx="84" cy="16" r="11" fill="#ffe3a8" />
        <path d="M0 40 28 18 50 38 74 22 120 48V70H0Z" fill="#8d4f2b" />
        <path d="M0 54 34 38 70 54 96 44 120 56V70H0Z" fill="#5d3420" />
      </svg>
      {values && (
        <span
          className="absolute inset-x-0 bottom-0"
          style={{
            // The tile is the lower half: the band takes twice its height here.
            height: `${Math.min(100, values.gradientHeight * 2)}%`,
            background: `linear-gradient(${tint}, ${tint}), rgb(0 0 0 / ${values.blurDarkness}%)`,
            backdropFilter: `blur(${values.blurIntensity / 5}px)`,
            maskImage: fade,
            WebkitMaskImage: fade,
          }}
        />
      )}
      <span className="absolute inset-x-[24%] bottom-[23px] h-2 rounded-full bg-white" />
      <span className="absolute inset-x-[32%] bottom-[11px] h-1.5 rounded-full bg-[#fcd34d]" />
    </span>
  )
}

function BandTile({ id, active, values, children, onPick }: {
  id: string
  active: boolean
  values: GradientPresetValues | null
  children: ReactNode
  onPick: () => void
}) {
  return (
    <button type="button" data-testid={`band-${id}`} aria-pressed={active} onClick={onPick} className={`${TILE} ${tileText(active)}`}>
      <span aria-hidden="true" dir="ltr" className={`${TILE_FACE} ${tileRing(active)}`}><BandMini values={values} /></span>
      <span className="line-clamp-2 leading-snug wrap-anywhere">{children}</span>
    </button>
  )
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
  const customs = useCustomGradientPresets()
  const transfer = usePresetTransfer()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [name, setName] = useState<string | null>(null)
  const on = values.blurEnabled
  const active = (v: GradientPresetValues) => on && matchesGradientPreset(values, v)
  const custom = customs.find((p) => active(p.values))
  const percent = { min: 0, max: 100, boundsMin: 0, boundsMax: 100, unit: "%" }

  return (
    <div data-testid="image-page" {...previewAttrs("gradient", onPreviewFamilyChange)}>
      {isOnlySceneLayouts(layout, layoutOthers) && <div className="mb-5"><FixedStyleNote text="ui.settingsImageFixed" onOpenLayout={onOpenLayout} /></div>}
      <Group title={t("ui.settingsBand")} note={t("ui.settingsBandHint")}>
        <div role="group" aria-label={t("ui.settingsBand")} className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3 pb-3 md:grid-cols-4">
          {READY.map((p) => (
            <BandTile key={p.id} id={p.id} active={active(p.values)} values={p.values} onPick={() => apply(p.values)}>{t(p.labelKey)}</BandTile>
          ))}
          {customs.map((p) => (
            <BandTile key={p.id} id={p.id} active={p === custom} values={p.values} onPick={() => apply(p.values)}>{p.name}</BandTile>
          ))}
          <BandTile id="off" active={!on} values={null} onPick={() => setEnabled(false)}>{t("ui.settingsBandOff")}</BandTile>
        </div>
        {on && (
          <div>
            <SliderField label={t("ui.height")} {...percent} value={values.gradientHeight} min={5} boundsMin={5} onChange={setHeight} onReset={() => restore("gradientHeight", ed.setDefaultGradientHeight, 30)} />
            <SliderField label={t("ui.blurSection")} {...percent} value={values.blurIntensity} min={1} boundsMin={1} unit="px" onChange={setIntensity} onReset={() => restore("blurIntensity", ed.setDefaultBlurIntensity, NATURAL_GRADIENT_DEFAULTS.blurIntensity)} />
            <SliderField label={t("ui.fade")} {...percent} value={values.blurFade} onChange={setFade} onReset={() => restore("blurFade", ed.setDefaultBlurFade, NATURAL_GRADIENT_DEFAULTS.blurFade)} />
            <SliderField label={t("ui.darkness")} {...percent} value={values.blurDarkness} onChange={setDarkness} onReset={() => restore("blurDarkness", ed.setDefaultBlurDarkness, 30)} />
            <SliderField label={t("ui.tintStrength")} {...percent} value={values.tintStrength} onChange={setTint} onReset={() => restore("tintStrength", ed.setDefaultTintStrength, 20)} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-5 py-1">
          {on && customs.length < MAX_CUSTOM_GRADIENT_PRESETS && name === null && !custom && (
            <button type="button" className={LINK_BUTTON} disabled={transfer.busy} onClick={() => setName("")}>{t("ui.gradientPresetAdd")}</button>
          )}
          {name !== null && (
            <form
              className="flex w-full flex-wrap gap-2 py-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (name.trim() && addCustomGradientPreset(name, values)) setName(null)
              }}
            >
              <input autoFocus value={name} maxLength={24} aria-label={t("ui.gradientPresetName")} placeholder={t("ui.gradientPresetName")} onChange={(e) => setName(e.target.value)} className="min-h-10 min-w-0 flex-1 basis-40 rounded-xl bg-surface2 px-3.5 text-sm text-foreground" />
              <button type="submit" disabled={!name.trim()} className={SOFT_BUTTON}>{t("ui.save")}</button>
              <button type="button" className={LINK_BUTTON} onClick={() => setName(null)}>{t("ui.cancel")}</button>
            </form>
          )}
          {custom && (
            <>
              <button type="button" className={LINK_BUTTON} disabled={transfer.busy} onClick={() => transfer.exportGradient(custom)}>{t("ui.presetFileExportOne")}</button>
              <button type="button" className={DANGER_LINK} disabled={transfer.busy} onClick={() => deleteCustomGradientPreset(custom.id)}>{t("ui.gradientPresetDelete")}</button>
            </>
          )}
          <button type="button" className={LINK_BUTTON} disabled={transfer.busy} onClick={() => fileRef.current?.click()}>{t("ui.presetFileImport")}</button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (file && !transfer.busy) void transfer.importFile(file)
            }}
          />
        </div>
      </Group>

      <Group title={t("ui.topShade")} note={t("ui.topShadeHint")}>
        <div>
          <SliderField label={t("ui.intensity")} ariaLabel={t("ui.topShade")} {...percent} value={topShade} onChange={setTopShade} onReset={() => restore("topShade", ed.setDefaultTopShade, 50)} />
          <SliderField label={t("ui.height")} ariaLabel={t("ui.topShadeHeight")} {...percent} value={topShadeHeight} onChange={setTopShadeHeight} onReset={() => restore("topShadeHeight", ed.setDefaultTopShadeHeight, 25)} />
        </div>
      </Group>

      <Group title={t("ui.settingsWhichImage")}>
        <Row label={t("ui.settingsOriginalPosters")} hint={t("ui.settingsOriginalPostersHint")}>
          <Toggle value={ed.defaultDisableCleanPosters} onChange={ed.setDefaultDisableCleanPosters} label={t("ui.disableCleanPosters")} />
        </Row>
        <Row label={t("ui.portraitBackdropFallback")} hint={t("ui.portraitBackdropFallbackHint")}>
          <Toggle value={ed.defaultPortraitBackdropFallback} onChange={ed.setDefaultPortraitBackdropFallback} label={t("ui.portraitBackdropFallback")} />
        </Row>
        <ImageQualitySelector target={shape} />
      </Group>
    </div>
  )
}
