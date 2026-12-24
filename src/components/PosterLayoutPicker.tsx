"use client"

import { useState, type ReactNode } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { isCardSkin, type CardSkin } from "@/lib/card-layout-skins"
import { SCENE_LAYOUTS, isPosterLayout, isPosterOtherLayout, type PosterLayout, type PosterOtherLayout } from "@/lib/types"
import { SceneLayoutNote } from "@/components/SceneLayoutNote"

type Choice = "standard" | "fresh" | "card" | (typeof SCENE_LAYOUTS)[number]
const CHOICES: readonly Choice[] = ["standard", "fresh", "card", ...SCENE_LAYOUTS]

const LABELS: Record<Choice, string> = {
  standard: "ui.posterLayoutStandard",
  fresh: "ui.posterLayoutFresh",
  card: "ui.posterLayoutGroupedCard",
  player: "ui.posterLayoutPlayer",
  museo: "ui.posterLayoutMuseo",
  trittico: "ui.posterLayoutTrittico",
  arco: "ui.posterLayoutArco",
  manifesto: "ui.posterLayoutManifesto",
  pellicola: "ui.posterLayoutPellicola",
}

const CARD_SKINS = ["provider-glass", "nuvio", "stremio"] as const satisfies readonly CardSkin[]
const SKIN_LABELS: Record<CardSkin, string> = {
  "provider-glass": "ui.posterLayoutSkinProvider",
  nuvio: "ui.posterLayoutSkinBlack",
  stremio: "ui.posterLayoutSkinViolet",
}
const SKIN_BG: Record<CardSkin, string> = { "provider-glass": "#4b7fa8", nuvio: "#050505", stremio: "#4c3a9e" }

const choiceOf = (l: PosterLayout): Choice => (isCardSkin(l) ? "card" : l)
/** Translation key of a layout name (the Card skins share one). */
export const layoutLabelKey = (l: PosterLayout): string => LABELS[choiceOf(l)]

const ART = "#7c8ba1"
const num = (x: number, y: number, size: number, fill = "#fff", s = "1") => (
  <text x={x} y={y} fontSize={size} fontWeight={800} fill={fill}>{s}</text>
)
const line = (x: number, y: number, w: number, fill = "#fff", h = 2.5) => <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={fill} />

function miniBody(choice: Choice, skin: CardSkin): ReactNode {
  switch (choice) {
    case "standard":
      return <><rect width="48" height="72" fill={ART} />{line(14, 4, 20, "#fff", 5)}{line(10, 50, 28, "#fff", 6)}{line(13, 62, 22, "#fcd34d", 4)}</>
    case "fresh":
      return <><rect width="48" height="72" fill={ART} /><rect y="38" width="48" height="34" fill="#000" fillOpacity=".55" />{num(3, 68, 32)}{line(26, 49, 18)}{line(26, 56, 14)}{line(26, 63, 10, "#fcd34d")}</>
    case "card":
      return <><rect width="48" height="72" fill={SKIN_BG[skin]} />{num(2, 44, 24)}<rect x="17" y="8" width="27" height="44" rx="3" fill={ART} />{line(17, 57, 27)}{line(17, 63, 16)}</>
    case "player":
      return <><rect width="48" height="72" fill="#2f3a4d" /><rect x="6" y="5" width="36" height="42" rx="4" fill={ART} />{line(6, 52, 20, "#fff", 4)}{line(6, 61, 36, "#94a3b8", 2)}{line(6, 61, 24, "#fff", 2)}<circle cx="30" cy="62" r="2.4" fill="#fff" />{line(6, 66, 14)}</>
    case "museo":
      return <><rect width="48" height="72" fill="#f1eadc" /><rect x="4" y="4" width="40" height="51" fill="#fff" /><rect x="6" y="6" width="36" height="47" fill={ART} />{line(6, 60, 18, "#1d1812")}{line(6, 65, 12, "#8a7f6c")}{num(37, 69, 12, "#1d1812")}</>
    case "trittico":
      return <><rect width="48" height="72" fill="#1d2430" /><rect x="2" y="6" width="13.5" height="50" rx="2" fill={ART} /><rect x="17.2" y="2" width="13.5" height="54" rx="2" fill={ART} /><rect x="32.4" y="9" width="13.5" height="47" rx="2" fill={ART} />{line(11, 58, 26, "#fff", 5)}{line(14, 66, 20, "#94a3b8")}</>
    case "arco":
      return <><rect width="48" height="72" fill="#1d2430" /><path d="M5 54V24a19 19 0 0 1 38 0v30Z" fill="none" stroke="#c4cfdf" /><path d="M8 52V24a16 16 0 0 1 32 0v28Z" fill={ART} />{line(12, 58, 24, "#fff", 4)}{line(15, 66, 18, "#94a3b8")}</>
    case "manifesto":
      return <><rect width="48" height="72" fill="#d9c49a" /><rect x="3" y="20" width="45" height="52" fill={ART} />{num(2, 17, 18, "#15120e", "8.2")}{line(35, 4, 10, "#15120e")}{line(38, 9, 7, "#15120e")}{line(12, 62, 26, "#fff", 5)}</>
    case "pellicola":
      return <><rect width="48" height="72" fill="#14110d" />{Array.from({ length: 9 }, (_, i) => <g key={i} fill="#f3ead8"><rect x="1.5" y={2 + i * 8} width="3" height="4.5" rx="1" /><rect x="43.5" y={2 + i * 8} width="3" height="4.5" rx="1" /></g>)}<rect x="7" y="7" width="34" height="50" rx="1.5" fill={ART} />{line(13, 48, 22, "#fff", 4)}{line(16, 61, 16)}{line(18, 66, 12, "#f2a33a")}</>
  }
}

function LayoutMini({ choice, skin }: { choice: Choice; skin: CardSkin }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 72" className="block h-[72px] w-12 mx-auto rounded-md overflow-hidden">
      {miniBody(choice, skin)}
    </svg>
  )
}

const optionClass = (checked: boolean) =>
  `flex flex-col items-center gap-1 p-1.5 rounded-lg transition duration-150 cursor-pointer min-w-0 ${
    checked ? "bg-white/20 text-white shadow-sm ring-1 ring-white/30" : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"
  }`

export interface LayoutPair { layout: PosterLayout; others: PosterOtherLayout }

/**
 * The layout choice. Two buttons pick WHICH titles are being set: those with a
 * chart position, or all the others (fallback). Card only exists for ranked
 * titles, so the fallback list does not offer it.
 * `perTitle`: no buttons, the pick covers the title with and without a rank.
 */
export function PosterLayoutPicker({ layout: rawLayout, others: rawOthers, onChange, target: shownTarget, onTarget, perTitle, fallbackOnly }: {
  layout: string | null | undefined
  others: string | null | undefined
  onChange: (next: LayoutPair) => void
  /** Owned by the caller when it needs it too. */
  target?: "ranked" | "others" | null
  /** Which titles the user is looking at, so the preview can follow. */
  onTarget?: (target: "ranked" | "others") => void
  perTitle?: boolean
  /** No title shows a rank: only the fallback layout matters, so no buttons either. */
  fallbackOnly?: boolean
}) {
  const { t } = useT()
  const layout: PosterLayout = isPosterLayout(rawLayout) ? rawLayout : "standard"
  const others: PosterOtherLayout = isPosterOtherLayout(rawOthers) ? rawOthers : "standard"
  const [tab, setTab] = useState<"ranked" | "others">("ranked")
  const [lastSkin, setLastSkin] = useState<CardSkin>("provider-glass")
  const skin = isCardSkin(layout) ? layout : lastSkin
  const target = fallbackOnly ? "others" : shownTarget ?? tab
  const value: Choice = choiceOf(target === "others" ? others : layout)

  const goTo = (next: "ranked" | "others") => { setTab(next); onTarget?.(next) }
  const pickSkin = (s: CardSkin) => {
    setLastSkin(s)
    goTo("ranked")
    onChange({ layout: s, others: perTitle ? "standard" : others })
  }
  const pick = (c: Choice) => {
    if (c === "card") return pickSkin(skin)
    if (perTitle) return onChange({ layout: c, others: c })
    goTo(target)
    onChange(target === "others" ? { layout, others: c } : { layout: c, others })
  }

  return (
    <div className="space-y-2.5" data-testid="layout-picker">
      {!perTitle && !fallbackOnly && (
        <div className="grid grid-cols-2 gap-2" role="group" aria-label={t("ui.layoutSection")}>
          {(["ranked", "others"] as const).map((k) => {
            const current = choiceOf(k === "ranked" ? layout : others)
            return (
              <button
                key={k}
                type="button"
                aria-pressed={target === k}
                data-testid={`layout-target-${k}`}
                onClick={() => goTo(k)}
                className={`min-w-0 px-3 py-2.5 rounded-xl border text-left cursor-pointer transition duration-150 ${
                  target === k ? "bg-white/20 border-white/40 text-white shadow-sm" : "bg-white/5 border-white/10 text-muted hover:bg-white/10 hover:text-zinc-200"
                }`}
              >
                <span className="block text-xs font-semibold leading-tight">{t(k === "ranked" ? "ui.badgeDragRanked" : "ui.badgeDragFallback")}</span>
                <span className="block mt-1 text-[11px] leading-tight text-zinc-400">{t(LABELS[current])}</span>
              </button>
            )
          })}
        </div>
      )}
      <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={t("ui.layoutSection")} data-testid="layout-grid">
        {(target === "others" ? CHOICES.filter((c) => c !== "card") : CHOICES).map((c) => (
          <button key={c} type="button" role="radio" aria-checked={value === c} data-testid={`layout-option-${c}`} onClick={() => pick(c)} className={optionClass(value === c)}>
            <LayoutMini choice={c} skin={skin} />
            <span className="text-[11px] font-semibold leading-tight truncate max-w-full">{t(LABELS[c])}</span>
            {c === "card" && <span className="text-[10px] leading-tight text-center text-zinc-400">{t("ui.layoutRankedOnly")}</span>}
          </button>
        ))}
      </div>
      {value === "card" && (
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={t("ui.posterLayoutGroupedCard")} data-testid="layout-card-skins">
          {CARD_SKINS.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={skin === s} data-testid={`layout-skin-${s}`} onClick={() => pickSkin(s)} className={optionClass(skin === s)}>
              <span aria-hidden="true" className="block h-4 w-full rounded border border-white/20" style={{ background: SKIN_BG[s] }} />
              <span className="text-[11px] font-semibold leading-tight text-center">{t(SKIN_LABELS[s])}</span>
            </button>
          ))}
        </div>
      )}
      {perTitle && layout !== others && (
        <p className="text-[11px] text-zinc-400 leading-snug" data-testid="layout-others-now">
          {t("ui.badgeDragFallback")}: {t(LABELS[others])}
        </p>
      )}
      <SceneLayoutNote layout={target === "others" ? others : layout} others={target === "others" ? others : layout} />
    </div>
  )
}
