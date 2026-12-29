"use client"

import { useRef, useState } from "react"
import { flushSync } from "react-dom"
import { Check, ChevronUp, X } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"

const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-orange"

interface Props<T extends string> {
  items: ReadonlyArray<{ id: T; label: string; value?: string }>
  current: T
  onSelect: (id: T) => void
}

/** Phone only: the current section, in the Save bar; a tap opens all of them from the bottom. */
export function SettingsSectionPicker<T extends string>({ items, current, onSelect }: Props<T>) {
  const { t } = useT()
  const sheet = useRef<HTMLDialogElement>(null)
  // Items from the first opening on: they stay while the list slides away.
  const [shown, setShown] = useState(false)
  const open = () => {
    flushSync(() => setShown(true))
    sheet.current?.showModal()
    sheet.current?.querySelector<HTMLElement>("[aria-current]")?.focus()
  }
  const close = () => sheet.current?.close()

  return (
    <div className="settings-page-picker min-w-0 md:hidden">
      <button
        type="button"
        data-testid="settings-page-picker"
        data-value={current}
        data-pages={items.map((item) => item.id).join(" ")}
        aria-haspopup="dialog"
        onClick={open}
        className={`flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-xl bg-surface2 ps-3.5 pe-3 text-[15px] font-semibold text-foreground ${FOCUS_RING}`}
      >
        <span className="sr-only">{t("ui.posterElementNav")}: </span>
        <span className="truncate">{items.find((item) => item.id === current)?.label}</span>
        <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
      </button>
      <dialog
        ref={sheet}
        aria-label={t("ui.posterElementNav")}
        data-testid="settings-page-sheet"
        // Escape closes the list only, not the settings underneath.
        onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation() }}
        // A tap on the dimmed area lands on the dialog itself.
        onClick={(event) => { if (event.target === event.currentTarget) close() }}
        className="settings-sheet m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl bg-surface text-foreground"
      >
        {shown && <div className="px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="sticky top-0 flex items-center justify-between gap-3 bg-surface py-2 ps-2">
            <p className="text-base font-semibold">{t("ui.posterElementNav")}</p>
            <button type="button" aria-label={t("ui.close")} onClick={close} className={`flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-surface2 ${FOCUS_RING}`}>
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`settings-sheet-${item.id}`}
              aria-current={item.id === current ? "page" : undefined}
              onClick={() => { close(); onSelect(item.id) }}
              className={`flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 text-start ${item.id === current ? "bg-surface2" : ""} ${FOCUS_RING} -outline-offset-2`}
            >
              <span className="min-w-0 flex-1">
                <span className={`block text-[15px] font-semibold ${item.id === current ? "text-accent-orange" : ""}`}>{item.label}</span>
                {item.value && <span className="block truncate text-[13px] text-muted">{item.value}</span>}
              </span>
              {item.id === current && <Check className="h-4 w-4 shrink-0 text-accent-orange" aria-hidden="true" />}
            </button>
          ))}
        </div>}
      </dialog>
    </div>
  )
}
