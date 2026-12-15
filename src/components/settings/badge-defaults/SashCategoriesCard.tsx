import type { HTMLAttributes } from "react"
import { useT } from "@/lib/contexts/TranslationContext"
import { Toggle } from "@/components/Toggle"
import type { SashBucket } from "@/lib/badge-priority"

export function SashCategoriesCard({ previewAttrs, hidden, t, sashOrder, toggleBucket }: {
  previewAttrs: HTMLAttributes<HTMLDivElement>
  hidden: boolean | undefined
  t: ReturnType<typeof useT>["t"]
  sashOrder: SashBucket[]
  toggleBucket: (bucket: SashBucket, on: boolean) => void
}) {
  return (
      <div {...previewAttrs} hidden={hidden} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-1.5 shadow-sm">
        <span className="text-[11px] text-muted font-medium block">{t("ui.sashTitle")}</span>
        <div className="space-y-1.5">
          {(["upcoming", "new"] as const).map((b) => (
            <div key={b} className="flex items-center justify-between">
              <span className="text-muted">{t(`ui.sash_${b}`)}</span>
              <Toggle
                value={sashOrder.includes(b)}
                onChange={(v) => toggleBucket(b, v)}
                label={t(`ui.sash_${b}`)}
              />
            </div>
          ))}
        </div>
      </div>
  )
}
