"use client"

import { useId } from "react"
import { Row, useSettingsRows } from "@/components/settings/SettingsRows"
import { Toggle } from "@/components/Toggle"
import { PRE_STYLES, parsePreEffects, serializePreEffects, type PreStyle } from "@/lib/pre-effects"
import type { useT } from "@/lib/contexts/TranslationContext"

type T = ReturnType<typeof useT>["t"]

const STYLE_LABEL = {
  nastro: "ui.preStyleRibbon",
  vetro: "ui.preStyleGlass",
  filo: "ui.preStyleLine",
  accende: "ui.preStyleFade",
} as const satisfies Record<PreStyle, string>

/** Miniatura decorativa dello stile (il nome sotto porta il significato). */
function StyleMini({ style }: { style: PreStyle }) {
  // The old card may be mounted and hidden: a shared id would resolve there.
  const fade = useId()
  const diagonal = style === "nastro" || style === "vetro"
  return (
    <svg viewBox="0 0 40 60" aria-hidden="true" className="h-14 w-auto rounded">
      <defs>
        <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.28" stopColor="#71717a" />
          <stop offset="0.72" stopColor="#d97706" />
        </linearGradient>
      </defs>
      <rect width="40" height="60" fill={style === "accende" ? `url(#${fade})` : "#71717a"} />
      {diagonal && <path d="M0 21V12L12 0H21Z" fill="#e50914" fillOpacity={style === "vetro" ? 0.55 : 1} stroke={style === "vetro" ? "#fff" : "none"} strokeOpacity="0.5" strokeWidth="0.6" />}
      {style === "filo" && <rect width="40" height="2" fill="#e50914" />}
      {style === "accende" && <rect x="4" y="5" width="1.5" height="5" fill="#e50914" />}
      {!diagonal && <rect x={style === "filo" ? 4 : 7.5} y="6" width="16" height="3" rx="0.5" fill="#fff" />}
      <rect x="9" y="50" width="22" height="4" rx="1" fill="#fff" fillOpacity="0.7" />
    </svg>
  )
}

/** Stile ed effetti del trattamento pre-digitale: visibili solo quando è attivo. */
export function PreEffectsOptions({ value, onChange, t }: { value: string | undefined; onChange: (v: string) => void; t: T }) {
  const fx = parsePreEffects(value)
  const rows = useSettingsRows()
  const effects = [
    { key: "blur", label: "ui.preFxBlur", off: false },
    { key: "gray", label: "ui.preFxGray", off: false },
    // Il logo è un modificatore del grigio: senza grigio non fa nulla.
    { key: "logo", label: "ui.preFxLogo", off: !fx.gray },
  ] as const
  const effectToggle = (o: (typeof effects)[number]) => (
    <Toggle value={fx[o.key]} disabled={o.off} label={t(o.label)} onChange={(v) => onChange(serializePreEffects({ ...fx, [o.key]: v }))} />
  )
  if (rows) {
    return (
      <>
        <Row label={t("ui.preStyle")} below={
          <div role="group" aria-label={t("ui.preStyle")} data-testid="pre-style" className="flex flex-wrap items-start gap-4">
            {PRE_STYLES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={fx.style === s}
                data-testid={`pre-style-${s}`}
                onClick={() => onChange(serializePreEffects({ ...fx, style: s }))}
                className={`group w-[88px] cursor-pointer text-center text-[13px] focus-visible:outline-none ${fx.style === s ? "font-semibold text-foreground" : "text-muted hover:text-foreground"}`}
              >
                <span className={`mx-auto mb-1.5 block w-fit rounded ring-offset-2 ring-offset-surface group-focus-visible:outline-2 group-focus-visible:outline-offset-4 group-focus-visible:outline-accent-orange ${fx.style === s ? "ring-2 ring-accent-orange" : ""}`}>
                  <StyleMini style={s} />
                </span>
                {t(STYLE_LABEL[s])}
              </button>
            ))}
          </div>
        } />
        {effects.map((o) => <Row key={o.key} label={t(o.label)}>{effectToggle(o)}</Row>)}
      </>
    )
  }
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={t("ui.preStyle")} data-testid="pre-style">
        {PRE_STYLES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={fx.style === s}
            data-testid={`pre-style-${s}`}
            onClick={() => onChange(serializePreEffects({ ...fx, style: s }))}
            className={`flex flex-col items-center gap-1 rounded-lg border p-1.5 transition cursor-pointer touch-manipulation ${
              fx.style === s ? "border-accent-orange bg-accent-orange/15 text-accent-orange" : "border-white/10 text-zinc-300 hover:bg-white/10"
            }`}
          >
            <StyleMini style={s} />
            <span className="text-[11px] font-semibold leading-tight text-center">{t(STYLE_LABEL[s])}</span>
          </button>
        ))}
      </div>
      {effects.map((o) => (
        <div key={o.key} className={`flex items-center justify-between ${o.off ? "opacity-50" : ""}`}>
          <span className="text-zinc-300 text-xs">{t(o.label)}</span>
          {effectToggle(o)}
        </div>
      ))}
    </div>
  )
}
