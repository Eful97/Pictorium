"use client"

import { useId, useMemo, useRef, useState } from "react"
import { Search } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { SETTINGS_SEARCH_INDEX } from "@/lib/settings-search-index"
import type { SettingsTabId } from "@/lib/settings-tab"

const MAX_RESULTS = 8

/**
 * Cerca un controllo per nome e salta alla sua tab.
 *
 * Combobox pattern (una sola casella attiva): l'input possiede
 * `aria-activedescendant`, le frecce muovono la voce evidenziata e Enter la
 * apre — nessun listbox fasullo con `aria-selected` fisso.
 */
export function SettingsSearch({
  onPick,
  tabLabel,
  isTabAvailable,
}: {
  /** `label` = testo visibile del controllo, per portarlo in vista. */
  onPick: (tab: SettingsTabId, label: string) => void
  tabLabel: (tab: SettingsTabId) => string
  isTabAvailable?: (tab: SettingsTabId) => boolean
}) {
  const { t } = useT()
  const listId = useId()
  const [query, setQuery] = useState("")
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const q = query.trim().toLowerCase()

  const results = useMemo(() => {
    if (!q) return []
    const matches = SETTINGS_SEARCH_INDEX
      .filter((e) => !isTabAvailable || isTabAvailable(e.tab))
      .map((e) => ({ ...e, label: t(e.key) }))
      .filter((e) => e.label.toLowerCase().includes(q))
    // Prefix matches first (typing "pos" should surface "Posizione" before a
    // control that merely contains the substring), original order otherwise.
    const scored = matches.map((e, index) => {
      const label = e.label.toLowerCase()
      const rank = label.startsWith(q) ? 0 : label.split(/\s+/).some((w) => w.startsWith(q)) ? 1 : 2
      return { ...e, rank, index }
    })
    scored.sort((a, b) => a.rank - b.rank || a.index - b.index)
    return scored.slice(0, MAX_RESULTS)
  }, [q, t, isTabAvailable])

  const pick = (tab: SettingsTabId, label: string) => {
    setQuery("")
    setActiveIndex(0)
    onPick(tab, label)
  }

  const showList = q.length > 0
  const optionId = (index: number) => `${listId}-option-${index}`
  // Never point aria-activedescendant at a node that is not rendered.
  const activeOptionId = results.length > 0 ? optionId(Math.min(activeIndex, results.length - 1)) : undefined

  return (
    <div className="relative px-3 sm:px-6 lg:px-2 py-1.5 md:[@media(max-height:900px)]:py-0.5 border-b border-white/5" data-testid="settings-search">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={showList ? activeOptionId : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.stopPropagation()
              setQuery("")
              return
            }
            if (!showList || results.length === 0) return
            if (e.key === "ArrowDown") {
              e.preventDefault()
              setActiveIndex((i) => (i + 1) % results.length)
              return
            }
            if (e.key === "ArrowUp") {
              e.preventDefault()
              setActiveIndex((i) => (i - 1 + results.length) % results.length)
              return
            }
            if (e.key === "Enter") {
              e.preventDefault()
              const target = results[Math.min(activeIndex, results.length - 1)]
              if (target) pick(target.tab, target.label)
            }
          }}
          placeholder={t("ui.settingsSearchPlaceholder")}
          aria-label={t("ui.settingsSearchPlaceholder")}
          className="w-full pl-8 pr-3 min-h-[36px] md:[@media(max-height:900px)]:min-h-[28px] rounded-lg bg-white/5 border border-white/10 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-accent-orange/50"
        />
      </div>
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t("ui.settingsSearchPlaceholder")}
          className="absolute z-20 left-3 right-3 sm:left-6 sm:right-6 lg:left-2 lg:right-2 mt-1 rounded-xl border border-white/10 bg-zinc-900 shadow-xl overflow-hidden"
        >
          {results.length === 0 ? (
            <li role="presentation" className="px-3 py-2 text-xs text-zinc-400">{t("ui.settingsSearchEmpty")}</li>
          ) : (
            results.map((r, index) => (
              <li key={r.key} role="presentation" id={optionId(index)}>
                <button
                  type="button"
                  role="option"
                  aria-selected={index === Math.min(activeIndex, results.length - 1)}
                  tabIndex={-1}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => pick(r.tab, r.label)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-xs cursor-pointer ${
                    index === Math.min(activeIndex, results.length - 1) ? "bg-white/10" : "hover:bg-white/10"
                  }`}
                >
                  <span className="text-zinc-100 font-medium truncate">{r.label}</span>
                  <span className="text-zinc-400 shrink-0">{tabLabel(r.tab)}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}
