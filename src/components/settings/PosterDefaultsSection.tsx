"use client"

import type { ReactNode } from "react"
import { Palette, RectangleHorizontal, RectangleVertical, Sparkles, Type } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { RequiresSaveBadge } from "@/components/settings/RequiresSaveBadge"

/**
 * Default poster (staged, stesso Save): tutte e tre le card vivono in
 * Preferenze, lì dove l'utente cerca le basi globali dell'aspetto.
 */

function Card({ id, title, desc, icon, active, requiresSave, children }: { id: string; title: string; desc?: string; icon: ReactNode; active: boolean; requiresSave?: boolean; children: ReactNode }) {
  const { t } = useT()
  return (
    <section
      aria-labelledby={id}
      hidden={!active}
      className={`bg-surface/50 border border-surface2/60 rounded-xl p-4 space-y-3.5 shadow-sm ${active ? "block" : "hidden"}`}
    >
      <h3 id={id} className="font-semibold text-zinc-100 text-sm flex items-center gap-2">
        {icon}
        <span>{title}</span>
        {requiresSave && <RequiresSaveBadge />}
      </h3>
      {desc && <p className="text-[11px] text-zinc-400 leading-relaxed -mt-1.5">{desc}</p>}
      <fieldset className="min-w-0 border-0 p-0 m-0">
        <legend className="sr-only">{title}</legend>
        <div className="space-y-1 divide-y divide-white/[0.04]">{children}</div>
      </fieldset>
    </section>
  )
}

function ToggleRow({ label, hint, icon, value, onChange }: { label: string; hint?: string; icon: ReactNode; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="py-1.5 space-y-1">
      <div className="flex items-center justify-between gap-3">
        <span className="text-zinc-200 text-xs sm:text-sm font-medium flex items-center gap-2">
          {icon}
          <span>{label}</span>
        </span>
        <Toggle value={value} onChange={onChange} label={label} />
      </div>
      {hint && <p className="text-xs text-zinc-400 leading-relaxed pl-6">{hint}</p>}
    </div>
  )
}

const dim = "w-4 h-4 text-zinc-400 shrink-0"

/** Preset: formato di consegna e basi automatiche. */
export function PosterBaseDefaults({ active }: { active: boolean }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const shapeBtn = (shape: "poster" | "landscape", label: string, pressed: boolean) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={() => ed.setDefaultPosterShape(shape)}
      className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition duration-150 cursor-pointer flex items-center gap-1.5 touch-manipulation ${
        pressed ? "bg-white/20 text-white shadow-sm" : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"
      }`}
    >
      {shape === "landscape" ? <RectangleHorizontal className="w-4 h-4" /> : <RectangleVertical className="w-4 h-4" />}
      <span>{label}</span>
    </button>
  )
  return (
    <Card id="poster-base-defaults-title" title={t("ui.settingsTabStyle")} desc={t("ui.prefsPosterStyleDesc")} icon={<Palette className="w-4 h-4 text-purple-400" />} active={active} requiresSave>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-1.5">
        <span className="text-zinc-200 text-xs sm:text-sm font-medium flex items-center gap-2">
          <RectangleHorizontal className="w-4 h-4 text-accent-orange shrink-0" />
          <span>{t("ui.posterShape")} ({t("ui.posterLayoutStremio")})</span>
        </span>
        <div className="flex gap-2 max-w-full">
          {shapeBtn("poster", t("ui.posterShapePortrait"), ed.defaultPosterShape !== "landscape")}
          {shapeBtn("landscape", t("ui.posterShapeLandscape"), ed.defaultPosterShape === "landscape")}
        </div>
      </div>
      <ToggleRow
        label={t("ui.disableCleanPosters")}
        hint={t("ui.disableCleanPostersHint")}
        icon={<RectangleVertical className={dim} />}
        value={ed.defaultDisableCleanPosters}
        onChange={ed.setDefaultDisableCleanPosters}
      />
      <ToggleRow
        label={t("ui.portraitBackdropFallback")}
        hint={t("ui.portraitBackdropFallbackHint")}
        icon={<RectangleHorizontal className={dim} />}
        value={ed.defaultPortraitBackdropFallback}
        onChange={ed.setDefaultPortraitBackdropFallback}
      />
    </Card>
  )
}

/** Informazioni: maiuscolo dei testi badge. */
export function PosterTextDefaults({ active }: { active: boolean }) {
  const { t } = useT()
  const ed = usePosterEditor()
  return (
    <Card id="poster-text-defaults-title" title={t("ui.uppercaseSection")} icon={<Type className="w-4 h-4 text-purple-400" />} active={active}>
      <ToggleRow
        label={t("ui.uppercaseBottom")}
        hint={t("ui.uppercaseBottomHint")}
        icon={<Type className={dim} />}
        value={ed.defaultUppercaseBottom}
        onChange={ed.setDefaultUppercaseBottom}
      />
      <ToggleRow
        label={t("ui.uppercaseTop")}
        hint={t("ui.uppercaseTopHint")}
        icon={<Type className={dim} />}
        value={ed.defaultUppercaseTop}
        onChange={ed.setDefaultUppercaseTop}
      />
    </Card>
  )
}

/** Trasforma: wordmark automatico e adattamento logo. */
export function PosterLogoDefaults({ active }: { active: boolean }) {
  const { t } = useT()
  const ed = usePosterEditor()
  return (
    <Card id="poster-logo-defaults-title" title={t("ui.logoSection")} desc={t("ui.prefsLogosDesc")} icon={<Sparkles className="w-4 h-4 text-amber-400" />} active={active} requiresSave>
      <ToggleRow
        label={t("ui.logoShadow")}
        hint={t("ui.logoShadowHint")}
        icon={<Sparkles className={dim} />}
        value={ed.defaultLogoShadow}
        onChange={ed.setDefaultLogoShadow}
      />
      <ToggleRow
        label={t("ui.autoWordmark")}
        hint={t("ui.autoWordmarkHint")}
        icon={<Type className={dim} />}
        value={ed.defaultAutoWordmark}
        onChange={ed.setDefaultAutoWordmark}
      />
      <ToggleRow
        label={t("ui.logoFitPortrait")}
        hint={t("ui.logoFitHint")}
        icon={<Sparkles className="w-4 h-4 text-amber-400 shrink-0" />}
        value={ed.defaultPortraitFitEnabled}
        onChange={ed.setDefaultPortraitFitEnabled}
      />
      <ToggleRow
        label={t("ui.logoFitLandscape")}
        hint={t("ui.logoFitHint")}
        icon={<Sparkles className="w-4 h-4 text-amber-400 shrink-0" />}
        value={ed.defaultLandscapeFitEnabled}
        onChange={ed.setDefaultLandscapeFitEnabled}
      />
    </Card>
  )
}
