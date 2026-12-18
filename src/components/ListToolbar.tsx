"use client"

import React, { useEffect, useRef, type ReactNode } from "react"
import { CheckSquare, Search, Square, X } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"

/**
 * Shared search + selection chrome for the list zones (My posters, Thumbnails,
 * Orderings): one search field (same width, placeholder, clear button and "/"
 * shortcut), one Select toggle and one selection bar, so the three views
 * look and behave the same.
 */

export function ListSearch({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const { t } = useT()
  const inputRef = useRef<HTMLInputElement>(null)

  // "/" focuses the search unless the user is already typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return
      const el = document.activeElement as HTMLElement | null
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)
      if (typing) return
      e.preventDefault()
      inputRef.current?.focus()
    }
    addEventListener("keydown", onKey)
    return () => removeEventListener("keydown", onKey)
  }, [])

  return (
    <div role="search" className="search-shell flex items-center h-10 rounded-xl transition duration-300 group w-full sm:w-72 shrink-0">
      <span className="shrink-0 pl-3 text-zinc-500 group-focus-within:text-zinc-300 transition-colors">
        <Search size={14} />
      </span>
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("ui.filterPlaceholder")}
        aria-label={t("ui.filterPlaceholder")}
        className="flex-1 min-w-0 bg-transparent text-xs outline-none placeholder:text-muted px-2 h-full"
      />
      {value.length === 0 ? (
        <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 mr-1.5 text-[10px] font-mono font-medium text-zinc-500 bg-white/[0.06] border border-white/10 rounded-md pointer-events-none select-none">
          /
        </kbd>
      ) : (
        <button
          type="button"
          aria-label={t("ui.thumbnailsZoneClear")}
          onClick={() => { onChange(""); inputRef.current?.focus() }}
          className="shrink-0 w-6 h-6 mr-1.5 flex items-center justify-center bg-zinc-700/60 text-zinc-300 rounded-full hover:bg-zinc-600 active:scale-90 transition duration-200"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  )
}

export function SelectModeButton({
  active,
  onToggle,
  disabled,
  testId,
}: {
  active: boolean
  onToggle: () => void
  disabled?: boolean
  testId?: string
}) {
  const { t } = useT()
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onToggle}
      disabled={disabled}
      data-testid={testId}
      className={`h-10 px-3 rounded-xl text-xs font-medium transition duration-150 active:scale-95 flex items-center justify-center gap-1.5 border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
        active
          ? "bg-blue-500/20 text-blue-400 border-blue-500/40 shadow-sm"
          : "bg-surface border-surface2/60 text-muted hover:bg-surface2 hover:text-zinc-200"
      }`}
    >
      {active ? <CheckSquare className="w-3.5 h-3.5 text-blue-400" /> : <Square className="w-3.5 h-3.5" />}
      <span>{active ? t("ui.cancel") : t("ui.select")}</span>
    </button>
  )
}

/** Bar shown while select mode is on: count, select-all (acts on what the
 *  filter shows) and the view's own bulk actions as children. */
export function SelectionBar({
  count,
  allSelected,
  someSelected,
  onToggleAll,
  selectAllDisabled,
  countTestId,
  testId,
  children,
}: {
  count: number
  allSelected: boolean
  someSelected: boolean
  onToggleAll: () => void
  selectAllDisabled?: boolean
  countTestId?: string
  testId?: string
  children?: ReactNode
}) {
  const { t } = useT()
  return (
    <div
      data-testid={testId}
      className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 mb-4 rounded-2xl border border-surface2/80 bg-surface/80 p-2.5 animate-fade-scale-in"
    >
      <div className="flex items-center gap-4 px-1.5">
        <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer select-none">
          <input
            type="checkbox"
            aria-label={t("ui.selectAll")}
            checked={allSelected}
            ref={(el) => { if (el) el.indeterminate = someSelected }}
            onChange={onToggleAll}
            disabled={selectAllDisabled}
            className="h-3.5 w-3.5 accent-accent-orange"
          />
          {t("ui.selectAll")}
        </label>
        <span className="text-xs font-semibold text-zinc-200 tabular-nums" data-testid={countTestId} data-count={count}>
          {t("ui.selectedCount", { count })}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 justify-end">{children}</div>
    </div>
  )
}
