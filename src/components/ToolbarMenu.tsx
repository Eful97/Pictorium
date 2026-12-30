"use client"

import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { ThemeToggle } from "@/components/ThemeToggle"
import { useT } from "@/lib/contexts/TranslationContext"

export interface ToolbarMenuItem {
  readonly key: string
  readonly label: string
  readonly icon: ReactNode
  readonly onSelect: () => void
  readonly testId?: string
  /** The dialog opened by this item grows from it (see modal-origin). */
  readonly modalOrigin?: boolean
  readonly active?: boolean
}

interface ToolbarMenuProps {
  readonly items: readonly ToolbarMenuItem[]
  /** Locked toolbar: the menu still opens (theme stays reachable), items don't. */
  readonly disabled?: boolean
  readonly openUp?: boolean
  readonly className?: string
  readonly triggerClassName: string
  readonly testId?: string
  readonly children: ReactNode
}

/** "More" menu: secondary actions plus the theme choice. */
export function ToolbarMenu({ items, disabled = false, openUp = false, className = "", triggerClassName, testId, children }: ToolbarMenuProps) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()

  useEffect(() => {
    if (!open) return
    const panel = root.current?.querySelector<HTMLElement>("[data-menu-panel]")
    ;(panel?.querySelector<HTMLElement>("[data-menu-item]:not(:disabled)") ?? panel?.querySelector<HTMLElement>('[aria-checked="true"]'))?.focus()
    const dismiss = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); trigger.current?.focus() }
    }
    document.addEventListener("pointerdown", dismiss)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("pointerdown", dismiss)
      document.removeEventListener("keydown", escape)
    }
  }, [open])

  // Focus goes back to the trigger BEFORE the action runs: dialogs remember the
  // focused element and restore it on close, and the item is about to unmount.
  const choose = (action: () => void) => {
    setOpen(false)
    trigger.current?.focus()
    action()
  }

  return (
    <div ref={root} className={`relative ${className}`} onBlur={(e) => {
      if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false)
    }}>
      <button
        ref={trigger}
        type="button"
        aria-label={t("ui.moreMenu")}
        title={t("ui.moreMenu")}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-testid={testId}
        onClick={() => setOpen((v) => !v)}
        className={triggerClassName}
      >
        {children}
      </button>
      {open && (
        <div
          id={id}
          data-menu-panel
          onKeyDown={(e) => {
            if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return
            if ((e.target as HTMLElement).closest('[role="radiogroup"]')) return
            e.preventDefault()
            const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-menu-item]:not(:disabled)"))
            if (all.length === 0) return
            const at = all.indexOf(e.target as HTMLElement)
            const next = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (at + (e.key === "ArrowUp" ? all.length - 1 : 1)) % all.length
            all[next]?.focus()
          }}
          className={`toolbar-menu absolute z-50 end-0 ${openUp ? "bottom-full mb-3" : "top-full mt-2"} w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-border bg-surface p-1.5 shadow-2xl`}
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              data-menu-item
              data-testid={item.testId}
              data-modal-origin={item.modalOrigin || undefined}
              aria-current={item.active ? "page" : undefined}
              disabled={disabled}
              aria-disabled={disabled || undefined}
              onClick={() => choose(item.onSelect)}
              className={`flex w-full min-h-11 items-center gap-3 rounded-xl px-3 text-start text-sm font-medium cursor-pointer hover:bg-surface2 focus-visible:outline-2 focus-visible:outline-accent-orange disabled:opacity-40 disabled:cursor-not-allowed [&>svg]:size-4 [&>svg]:shrink-0 ${item.active ? "text-accent-orange" : "text-foreground"}`}
            >
              {item.icon}
              <span className="min-w-0">{item.label}</span>
            </button>
          ))}
          <div
            className="mt-1 border-t border-border pt-1.5 [&_[role=radiogroup]]:flex [&_[role=radiogroup]]:w-full [&_[role=radio]]:flex-1 [&_[role=radio]]:min-h-9"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('[role="radio"]')) { setOpen(false); trigger.current?.focus() }
            }}
          >
            <ThemeToggle showLabels />
          </div>
        </div>
      )}
    </div>
  )
}
