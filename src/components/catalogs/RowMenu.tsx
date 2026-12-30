"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { MoreHorizontal, Check, ChevronLeft, ChevronRight, Minus } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { useOutsideDismiss } from "@/lib/useOutsideDismiss"

export interface RowMenuItem {
  label: string
  onSelect?: () => void
  /** Sotto-elenco: la voce lo apre nello stesso menu. */
  sub?: RowMenuSection
  /** Scelta attuale, a destra di una voce con sotto-elenco. */
  value?: string
  /** Voce con stato: casella (`check`) o scelta unica (`radio`). */
  kind?: "check" | "radio"
  checked?: boolean | "mixed"
  danger?: boolean
  /** Il primo clic chiede conferma con questo testo, il secondo esegue. */
  confirm?: string
  className?: string
}

export interface RowMenuSection {
  title?: string
  note?: React.ReactNode
  items: RowMenuItem[]
}

const ITEM = "flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] hover:bg-surface2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-orange"

interface RowMenuProps {
  label: string
  sections: RowMenuSection[]
  /** Contenuto e stile del pulsante, se diversi dai tre punti della riga. */
  icon?: React.ReactNode
  buttonClassName?: string
}

/** Pulsante "…" con il suo menu: frecce, Home/End, Escape, ritorno del focus. */
export function RowMenu({ label, sections, icon, buttonClassName }: RowMenuProps) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [armed, setArmed] = useState<string | null>(null)
  const [drill, setDrill] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const close = useCallback(() => { setOpen(false); setArmed(null); setDrill(null) }, [])
  const sub = sections.flatMap((s) => s.items).find((i) => i.label === drill)?.sub
  const shown = sub
    ? [{ items: [{ label: t("ui.back"), onSelect: () => setDrill(null), kind: undefined, back: true }] }, sub]
    : sections
  const closeToButton = () => { close(); buttonRef.current?.focus() }
  useOutsideDismiss({ active: open, ref: rootRef, onDismiss: close })

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? [])
  useEffect(() => {
    if (!open) return
    // Telefono: foglio dal basso, sopra a tutto (top layer del browser).
    const menu = menuRef.current
    if (menu?.showPopover && window.matchMedia?.("(max-width: 759px)").matches) {
      menu.popover = "manual"
      menu.showPopover()
    }
  }, [open])

  useEffect(() => { if (open) items()[0]?.focus() }, [open, drill])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return
    if (e.key === "Escape") { e.preventDefault(); closeToButton(); return }
    if (e.key === "Tab") { close(); return }
    const list = items()
    const at = list.indexOf(document.activeElement as HTMLElement)
    const to = e.key === "ArrowDown" ? (at + 1) % list.length
      : e.key === "ArrowUp" ? (at - 1 + list.length) % list.length
      : e.key === "Home" ? 0
      : e.key === "End" ? list.length - 1
      : null
    if (to === null) return
    e.preventDefault()
    list[to]?.focus()
  }

  const select = (item: RowMenuItem) => {
    if (item.sub) { setDrill(item.label); return }
    if ((item as { back?: boolean }).back) { setDrill(null); return }
    if (item.confirm && armed !== item.label) { setArmed(item.label); return }
    // Le voci con stato lasciano il menu aperto: si vede il cambio.
    if (!item.kind) closeToButton()
    item.onSelect?.()
  }

  return (
    <div ref={rootRef} className="relative shrink-0" onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t("ui.moreActions")}: ${label}`}
        onClick={() => (open ? close() : setOpen(true))}
        className={buttonClassName ?? "flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-surface2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-accent-orange"}
      >
        {icon ?? <MoreHorizontal className="h-5 w-5" aria-hidden="true" />}
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          // Il tocco sullo sfondo del foglio arriva al menu stesso, fuori dal suo riquadro.
          onClick={(e) => { if (e.target === e.currentTarget && e.clientY < e.currentTarget.getBoundingClientRect().top) close() }}
          aria-label={label}
          className="row-menu absolute top-full end-0 z-50 max-h-[70dvh] w-64 overflow-y-auto rounded-xl border border-border bg-surface p-1.5 text-foreground shadow-2xl"
        >
          {shown.map((section: RowMenuSection, index) => (
            <div key={section.title ?? index} role="group" aria-label={section.title} className="border-border not-first:mt-1 not-first:border-t not-first:pt-1">
              {section.title && <div className="px-2.5 py-1 text-[11px] font-medium text-muted">{section.title}</div>}
              {section.items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role={item.kind === "check" ? "menuitemcheckbox" : item.kind === "radio" ? "menuitemradio" : "menuitem"}
                  aria-checked={item.kind ? item.checked : undefined}
                  aria-haspopup={item.sub ? "menu" : undefined}
                  tabIndex={-1}
                  onClick={() => select(item)}
                  className={`${ITEM} ${item.danger ? "text-danger" : ""} ${armed === item.label ? "bg-danger/15 font-semibold" : ""} ${item.className ?? ""}`}
                >
                  {item.kind && (
                    <span aria-hidden="true" className="flex h-4 w-4 shrink-0 items-center justify-center">
                      {item.checked === "mixed" ? <Minus className="h-4 w-4" /> : item.checked ? <Check className="h-4 w-4 text-accent-orange" /> : null}
                    </span>
                  )}
                  {(item as { back?: boolean }).back && <ChevronLeft aria-hidden="true" className="h-4 w-4 shrink-0" />}
                  <span className="min-w-0 flex-1">{armed === item.label ? item.confirm : item.label}</span>
                  {item.value && <span className="truncate text-muted">{item.value}</span>}
                  {item.sub && <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted" />}
                </button>
              ))}
              {section.note && <div className="px-2.5 py-1.5 text-xs leading-relaxed text-muted">{section.note}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
