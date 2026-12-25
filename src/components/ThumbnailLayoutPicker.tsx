"use client"

import type { ReactNode } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { THUMBNAIL_LAYOUTS, type ThumbnailLayout } from "@/lib/badge-styles"

const LABELS: Record<ThumbnailLayout, string> = {
  standard: "ui.posterLayoutStandard",
  voto: "ui.thumbnailLayoutVoto",
  segnalibro: "ui.thumbnailLayoutSegnalibro",
  filo: "ui.thumbnailLayoutFilo",
  angolo: "ui.thumbnailLayoutAngolo",
  tacche: "ui.thumbnailLayoutTacche",
}

const ART = "#7c8ba1"
const TONE = "#1d2430"
const GOLD = "#fcd34d"
const num = (x: number, y: number, size: number) => (
  <text x={x} y={y} fontSize={size} fontWeight={800} fill="#fff">9.1</text>
)

const BODY: Record<ThumbnailLayout, ReactNode> = {
  standard: <><rect x="50" y="4" width="25" height="11" rx="5.5" fill="#000" fillOpacity=".7" /><circle cx="56" cy="9.5" r="2" fill={GOLD} /><rect x="60" y="8" width="11" height="3" rx="1.5" fill="#fff" /></>,
  voto: <>{num(6, 20, 20)}<circle cx="40" cy="8" r="2.8" fill={GOLD} /></>,
  segnalibro: <><path d="M8 0H26V22L17 18L8 22Z" fill={TONE} /><circle cx="17" cy="5" r="2.4" fill={GOLD} />{num(11, 15, 7.5)}</>,
  filo: <><circle cx="9" cy="10" r="2.6" fill={GOLD} />{num(14, 13.5, 10)}<rect x="33" y="9.5" width="32" height="1.2" fill="#fff" /></>,
  tacche: <>{num(6, 14, 10)}{Array.from({ length: 10 }, (_, i) => <rect key={i} x={25 + i * 4} y="6" width="2.8" height="8" rx=".7" fill={i < 9 ? "#22c55e" : "#fff"} fillOpacity={i < 9 ? 1 : 0.35} />)}</>,
  angolo: <><circle r="29" fill={TONE} /><circle r="31.5" fill="none" stroke="#c4cfdf" />{num(5, 13, 9.5)}<circle cx="9" cy="19" r="2.4" fill={GOLD} /></>,
}

/** Whole-thumbnail layout choice (`tlayout`), same tiles as the poster layouts. */
export function ThumbnailLayoutPicker({ value, onChange }: { value: ThumbnailLayout; onChange: (next: ThumbnailLayout) => void }) {
  const { t } = useT()
  return (
    <div className="space-y-2" data-testid="thumbnail-layout-picker">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5" role="radiogroup" aria-label={t("ui.layoutSection")}>
        {THUMBNAIL_LAYOUTS.map((layout) => (
          <button
            key={layout}
            type="button"
            role="radio"
            aria-checked={value === layout}
            data-testid={`thumbnail-layout-${layout}`}
            onClick={() => onChange(layout)}
            className={`flex flex-col items-center gap-1 p-1.5 rounded-lg transition duration-150 cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60 ${
              value === layout ? "bg-white/20 text-white shadow-sm ring-1 ring-white/30" : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"
            }`}
          >
            <svg aria-hidden="true" viewBox="0 0 80 45" className="block h-[45px] w-20 rounded-md overflow-hidden">
              <rect width="80" height="45" fill={ART} />
              {BODY[layout]}
            </svg>
            <span className="text-[11px] font-semibold leading-tight truncate max-w-full">{t(LABELS[layout])}</span>
          </button>
        ))}
      </div>
      {value !== "standard" && (
        <p className="px-0.5 text-[11px] text-muted leading-relaxed" data-testid="thumbnail-layout-hint">{t("ui.thumbnailLayoutHint")}</p>
      )}
    </div>
  )
}
