import type { HTMLAttributes } from "react"
import { Flame } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { PreEffectsOptions } from "@/components/PreEffectsOptions"

export function PreReleaseCard({ previewAttrs, hidden, t, ed, preRelease, setPreRelease }: {
  previewAttrs: HTMLAttributes<HTMLDivElement>
  hidden: boolean | undefined
  t: ReturnType<typeof useT>["t"]
  ed: ReturnType<typeof usePosterEditor>
  preRelease: boolean
  setPreRelease: (v: boolean) => void
}) {
  return (
      <div {...previewAttrs} hidden={hidden} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-1.5 shadow-sm" title={t("ui.preReleaseHint")}>
        <div className="flex items-center justify-between">
          <span className="text-zinc-300 font-medium flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-orange-400" />
            {t("ui.preRelease")}
          </span>
          <Toggle
            value={preRelease}
            onChange={(v) => {
              setPreRelease(v)
            }}
            label={t("ui.preRelease")}
          />
        </div>
        <p className="text-[11px] text-zinc-400 leading-snug">{t("ui.preReleaseHint")}</p>
        {preRelease && (
          <div className="pt-2 border-t border-surface2/60">
            <PreEffectsOptions value={ed.defaultPreEffects} onChange={ed.setDefaultPreEffects} t={t} />
          </div>
        )}
      </div>
  )
}
