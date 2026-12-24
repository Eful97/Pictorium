"use client"

import { useCallback, useRef, useState } from "react"
import { FamilyChevron, StyleVariantsPopover, useDismissOnOutside } from "@/components/ui/StyleVariantsPopover"
import { buildAwardLaurelSvg } from "@/lib/badge-svg-shared"
import type { AwardBadgeMode } from "@/lib/badge-styles"

/**
 * Award mode selector (text badge, bundled logo, laurel), same
 * button chrome as `BadgeStyleSelector`: preview on top, label below.
 * Previews are honest miniatures — the badge button shows the historic
 * light satin pill, the logo button the real bundled Oscar mark
 * (`public/awards/oscar.svg`), the laurel button the same SVG builder as the
 * poster. The logo tile is a family: it opens its two variants (with and
 * without plate) in the same dropdown as the other badge selectors.
 */
const laurel = buildAwardLaurelSvg("Oscar", "Oscar", 380)
// Cropped to the visible body: the shadow margins would shrink the thumbnail.
const LAUREL_PREVIEW = laurel.svg.replace(/viewBox="[^"]*"/, `viewBox="${laurel.bleed.x} 8 ${laurel.bleed.w} ${laurel.bleed.h - 8}"`)
  .replace('font-family="Oswald"', 'font-family="Oswald, Arial Narrow, sans-serif"')
  .replace(/width="\d+" height="\d+"/, `width="${laurel.bleed.w}" height="${laurel.bleed.h - 8}"`)

const buttonClass = (active: boolean) =>
  `flex flex-col items-center justify-center gap-0.5 w-full py-1.5 px-1 rounded-lg border transition duration-150 ${
    active
      ? "bg-accent-orange/15 text-accent-orange border-accent-orange/25"
      : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200 border-transparent"
  }`

function LogoPreview({ bare }: { bare: boolean }) {
  return (
    <span
      className={`inline-flex items-center justify-center h-5 select-none ${bare ? "flex-col" : "gap-1 px-1.5 rounded-md"}`}
      style={bare ? undefined : { background: "rgba(20,21,25,0.9)", border: "1px solid rgba(255,255,255,0.16)" }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- bundled award mark, same asset the poster renders */}
      <img src="/awards/oscar.svg" alt="" className="w-3 h-3 object-contain" />
      <span className={`font-bold leading-none text-white/95 ${bare ? "text-[5px] tracking-widest uppercase" : "text-[7px]"}`}>Oscar</span>
    </span>
  )
}

export function AwardBadgeModeSelector({
  value,
  onChange,
  t,
}: {
  value: AwardBadgeMode
  onChange: (v: AwardBadgeMode) => void
  t: (k: string) => string
}) {
  const isLogo = value === "logo" || value === "logo-bare"
  const [open, setOpen] = useState(false)
  // Last variant used, restored when coming back from another mode.
  const [lastLogo, setLastLogo] = useState<"logo" | "logo-bare">("logo")
  const logoVariant = isLogo ? value : lastLogo
  const rootRef = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismissOnOutside(rootRef, open, close)
  const pickLogo = (v: "logo" | "logo-bare") => {
    setLastLogo(v)
    onChange(v)
  }
  return (
    <div ref={rootRef} className="relative w-full">
    <div className="grid grid-cols-3 gap-1.5 w-full">
      {([
        { id: "badge", label: t("ui.awardModeBadge") },
        { id: "logo", label: t("ui.awardModeLogo") },
        { id: "laurel", label: t("ui.awardModeLaurel") },
      ] as const).map((opt) => {
        const isActive = opt.id === "logo" ? isLogo : value === opt.id
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={isActive}
            {...(opt.id === "logo" ? { "aria-haspopup": "true" as const, "aria-expanded": open } : {})}
            onClick={() => {
              if (opt.id !== "logo") { close(); onChange(opt.id); return }
              setOpen(!open)
              if (!open) pickLogo(logoVariant)
            }}
            className={`${buttonClass(isActive)}${opt.id === "logo" ? " relative pr-4" : ""}`}
          >
            {opt.id === "badge" ? (
              <span
                className="inline-flex items-center justify-center h-4 px-1.5 rounded-full text-[7px] font-bold leading-none text-black select-none"
                style={{
                  background:
                    "linear-gradient(180deg, rgba(255,255,255,0.96) 0%, rgba(255,255,255,0.86) 100%)",
                  boxShadow:
                    "inset 0 1px 0 rgba(255,255,255,0.35), 0 2px 3px rgba(0,0,0,0.6), 0 4px 8px rgba(0,0,0,0.35)",
                }}
              >
                Oscar
              </span>
            ) : opt.id === "laurel" ? (
              // eslint-disable-next-line @next/next/no-img-element -- inline SVG from the poster builder
              <img src={`data:image/svg+xml,${encodeURIComponent(LAUREL_PREVIEW)}`} alt="" className="h-5 -my-0.5 w-auto object-contain select-none" />
            ) : (
              <LogoPreview bare={logoVariant === "logo-bare"} />
            )}
            <span className="text-[10px] font-semibold leading-tight truncate max-w-full">
              {opt.label}
            </span>
            {opt.id === "logo" && <FamilyChevron open={open} />}
          </button>
        )
      })}
    </div>
    {open && (
      <StyleVariantsPopover label={t("ui.styleVariants")}>
        {([
          { id: "logo", label: t("ui.awardLogoPlate") },
          { id: "logo-bare", label: t("ui.awardLogoBare") },
        ] as const).map((opt) => (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={value === opt.id}
            onClick={() => pickLogo(opt.id)}
            className={`flex items-center gap-1 py-1 px-1.5 rounded-lg border text-[10px] font-semibold transition duration-150 ${
              value === opt.id
                ? "bg-accent-orange/15 text-accent-orange border-accent-orange/25"
                : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200 border-transparent"
            }`}
          >
            <LogoPreview bare={opt.id === "logo-bare"} />
            <span className="leading-tight truncate">{opt.label}</span>
          </button>
        ))}
      </StyleVariantsPopover>
    )}
    </div>
  )
}
