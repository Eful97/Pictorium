"use client"

import { useRef, useState, type ReactNode } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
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
import { usePresetTransfer } from "@/lib/usePresetTransfer"
import { DANGER_LINK, LINK_BUTTON, SOFT_BUTTON } from "@/components/settings/SettingsRows"
import { TILE, TILE_FACE, tileRing, tileText } from "@/components/settings/StyleGallery"

export const READY_BANDS = [
  { id: "natural", labelKey: "ui.gradientPresetNatural", values: NATURAL_GRADIENT_DEFAULTS },
  { id: "color", labelKey: "ui.gradientPresetColor", values: GRADIENT_PRESET_COLOR },
  { id: "black", labelKey: "ui.posterLayoutSkinBlack", values: GRADIENT_PRESET_NERO },
] as const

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

/** Looks of the bottom band, ready and saved ones: shared by the settings and the title editor. */
export function BandStyles({ values, apply, setEnabled, columns, children }: {
  values: GradientPresetValues
  apply: (v: GradientPresetValues) => void
  setEnabled: (on: boolean) => void
  columns: string
  /** Fine controls, between the looks and the preset actions. */
  children?: ReactNode
}) {
  const { t } = useT()
  const customs = useCustomGradientPresets()
  const transfer = usePresetTransfer()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [name, setName] = useState<string | null>(null)
  const on = values.blurEnabled
  const active = (v: GradientPresetValues) => on && matchesGradientPreset(values, v)
  const custom = customs.find((p) => active(p.values))
  return (
    <>
      <div role="group" aria-label={t("ui.settingsBand")} className={`grid gap-3 pb-3 ${columns}`}>
        {READY_BANDS.map((p) => (
          <BandTile key={p.id} id={p.id} active={active(p.values)} values={p.values} onPick={() => apply(p.values)}>{t(p.labelKey)}</BandTile>
        ))}
        {customs.map((p) => (
          <BandTile key={p.id} id={p.id} active={p === custom} values={p.values} onPick={() => apply(p.values)}>{p.name}</BandTile>
        ))}
        <BandTile id="off" active={!on} values={null} onPick={() => setEnabled(false)}>{t("ui.settingsBandOff")}</BandTile>
      </div>
      {children}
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
    </>
  )
}
