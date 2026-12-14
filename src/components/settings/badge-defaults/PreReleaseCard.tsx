import type { HTMLAttributes } from "react"
import { Flame } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { parsePreEffects, serializePreEffects } from "@/lib/pre-effects"

export function PreReleaseCard({ previewAttrs, hidden, t, ed, preRelease, setPreRelease, preFx }: {
  previewAttrs: HTMLAttributes<HTMLDivElement>
  hidden: boolean | undefined
  t: ReturnType<typeof useT>["t"]
  ed: ReturnType<typeof usePosterEditor>
  preRelease: boolean
  setPreRelease: (v: boolean) => void
  preFx: ReturnType<typeof parsePreEffects>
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
        <div className="space-y-1.5 pt-1.5 border-t border-surface2/60">
          {([
            { key: "blur", label: t("ui.preFxBlur"), off: !preRelease },
            { key: "gray", label: t("ui.preFxGray"), off: !preRelease },
            // Il logo è un modificatore del grigio: senza grigio non fa nulla.
            { key: "logo", label: t("ui.preFxLogo"), off: !preRelease || !preFx.gray },
          ] as const).map((o) => (
            <div key={o.key} className={`flex items-center justify-between pl-5 ${o.off ? "opacity-50" : ""}`}>
              <span className="text-zinc-300 text-xs">{o.label}</span>
              <Toggle
                value={preFx[o.key]}
                disabled={o.off}
                label={o.label}
                onChange={(v) => ed.setDefaultPreEffects(serializePreEffects({ ...preFx, [o.key]: v }))}
              />
            </div>
          ))}
        </div>
      </div>
  )
}
