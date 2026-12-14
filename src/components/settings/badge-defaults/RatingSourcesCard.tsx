import type { ReactNode } from "react"
import { Star } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import { UI_RATING_SOURCES } from "@/lib/rating-weights"

export function RatingSourcesCard({ hidden, ed, t, customRatings, setCustomRatings, crTestBusy, customTestBlocked, runCustomRatingTest, customRatingTestResult }: {
  hidden: boolean | undefined
  ed: ReturnType<typeof usePosterEditor>
  t: ReturnType<typeof useT>["t"]
  customRatings: boolean
  setCustomRatings: (v: boolean) => void
  crTestBusy: boolean
  customTestBlocked: boolean
  runCustomRatingTest: () => void
  customRatingTestResult: ReactNode
}) {
  return (
      <div data-testid="badge-sources-card" hidden={hidden} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-3 shadow-sm">
        <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
          <Star className="w-3.5 h-3.5 text-amber-400" />
          {t("ui.ratingSources")}
        </span>
        <p className="text-[11px] text-zinc-400 italic -mt-1">{t("ui.ratingSourcesHint")}</p>
        <div className="flex items-center gap-1.5 text-[10px]">
          <button type="button" onClick={() => ed.setDefaultRatingSources(UI_RATING_SOURCES.map((s) => s.id))} className="text-accent-orange hover:underline font-semibold cursor-pointer">{t("ui.enableAll")}</button>
          <span className="text-zinc-600">·</span>
          <button type="button" onClick={() => ed.setDefaultRatingSources(["imdb"])} className="text-muted hover:text-zinc-200 cursor-pointer">{t("ui.sourcesImdbOnly")}</button>
        </div>
        <div className="grid grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-0.5">
          {UI_RATING_SOURCES.map((s) => {
            const current = ed.defaultRatingSources ?? ["imdb", "tmdb"]
            const isSelected = current.includes(s.id)
            return (
              <button key={s.id} type="button" onClick={() => {
                if (isSelected) { if (current.length > 1) ed.setDefaultRatingSources(current.filter((x) => x !== s.id)) }
                else ed.setDefaultRatingSources([...current, s.id])
              }} className={`flex items-center justify-between px-2 py-1.5 rounded-lg text-[10.5px] border cursor-pointer ${isSelected ? "bg-accent-orange/[0.12] border-accent-orange/35 text-zinc-100" : "bg-white/[0.03] border-white/[0.04] text-zinc-400"}` }>
                <span className="flex items-center gap-1.5 truncate"><RatingSourceIcon id={s.id} className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{t(s.labelKey)}</span></span>
                <span className={`w-2 h-2 rounded-full shrink-0 ml-1 ${isSelected ? "bg-accent-orange" : "bg-zinc-700"}`} />
              </button>
            )
          })}
        </div>
        <div className="pt-1 border-t border-surface2/50">
          <div className="flex items-center justify-between" title={t("ui.customRatingsHint")}>
            <span className="text-zinc-300 font-medium flex items-center gap-1.5"><Star className="w-3.5 h-3.5 text-teal-400" />{t("ui.customRatings")}</span>
            <Toggle value={customRatings} onChange={(v) => setCustomRatings(v)} label={t("ui.customRatings")} />
          </div>
          {customRatings && (
            <div className="pl-3 py-1 space-y-2 border-l-2 border-surface2 ml-1 mt-1.5">
              <label className="text-[11px] text-muted block mb-1">{t("ui.customRatingEndpoint")}</label>
              <input type="url" value={ed.defaultCustomRatingEndpoint ?? ""} onChange={(e) => ed.setDefaultCustomRatingEndpoint(e.target.value)} placeholder="https://example.com/ratings/{imdbId}" maxLength={500} dir="ltr" className="w-full text-xs font-mono py-1.5 px-2.5 rounded-lg bg-black/40 border border-white/10 text-foreground placeholder-zinc-600 focus:outline-none focus:border-teal-500/50" />
              <p className="text-[11px] text-zinc-400 italic">{t("ui.customRatingKeyHint")}</p>
              <button type="button" disabled={crTestBusy || customTestBlocked} title={customTestBlocked ? t("ui.customRatingSaveFirstHint") : undefined} onClick={runCustomRatingTest} className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/30 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed">{crTestBusy ? t("ui.customRatingTesting") : t("ui.customRatingTest")}</button>
              {customTestBlocked && (
                <p className="text-[10px] text-zinc-500 italic leading-tight pt-1">{t("ui.customRatingSaveFirstHint")}</p>
              )}
              {customRatingTestResult}
            </div>
          )}
        </div>
      </div>
  )
}
