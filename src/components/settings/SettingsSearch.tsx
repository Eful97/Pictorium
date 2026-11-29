"use client"

import { useMemo, useState } from "react"
import { Search } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { SETTINGS_SEARCH_INDEX } from "@/lib/settings-search-index"
import type { SettingsTabId } from "@/lib/settings-tab"

const MAX_RESULTS = 8

/** Cerca un controllo per nome e salta alla sua tab. */
export function SettingsSearch({
  onPick,
  tabLabel,
  isTabAvailable,
}: {
  onPick: (tab: SettingsTabId) => void
  tabLabel: (tab: SettingsTabId) => string
  isTabAvailable?: (tab: SettingsTabId) => boolean
}) {
  const { t } = useT()
  const [query, setQuery] = useState("")
  const q = query.trim().toLowerCase()
  const results = useMemo(() => {
    if (!q) return []
    return SETTINGS_SEARCH_INDEX
      .filter((e) => !isTabAvailable || isTabAvailable(e.tab))
      .map((e) => ({ ...e, label: t(e.key) }))
      .filter((e) => e.label.toLowerCase().includes(q))
      .slice(0, MAX_RESULTS)
  }, [q, t, isTabAvailable])

  const pick = (tab: SettingsTabId) => {
    setQuery("")
    onPick(tab)
  }

  return (
    <div className="relative px-3 sm:px-6 py-1.5 border-b border-white/5" data-testid="settings-search">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.stopPropagation()
              setQuery("")
            } else if (e.key === "Enter" && results[0]) {
              pick(results[0].tab)
            }
          }}
          placeholder={t("ui.settingsSearchPlaceholder")}
          aria-label={t("ui.settingsSearchPlaceholder")}
          className="w-full pl-8 pr-3 min-h-[36px] rounded-lg bg-white/5 border border-white/10 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-accent-orange/50"
        />
      </div>
      {q && (
        <ul role="listbox" aria-label={t("ui.settingsSearchPlaceholder")} className="absolute z-20 left-3 right-3 sm:left-6 sm:right-6 mt-1 rounded-xl border border-white/10 bg-zinc-900 shadow-xl overflow-hidden">
          {results.length === 0 ? (
            <li className="px-3 py-2 text-xs text-zinc-400">{t("ui.settingsSearchEmpty")}</li>
          ) : (
            results.map((r) => (
              <li key={r.key} role="option" aria-selected={false}>
                <button
                  type="button"
                  onClick={() => pick(r.tab)}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-white/10 cursor-pointer"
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
