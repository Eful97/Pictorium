"use client"

export interface PosterTab {
  key: string
  label: string
  count: number
}

/**
 * Tab di selezione del gruppo poster (Clean / lingua). Estrazione da
 * PosterOptions per riuso e leggibilità: puro render, nessuna logica.
 */
export function PosterTabs({
  tabs,
  activeGroup,
  onSelect,
  page,
}: {
  tabs: PosterTab[]
  activeGroup: string
  onSelect: (key: string) => void
  /** Chips of the new title editor. */
  page?: boolean
}) {
  if (tabs.length <= 1) return null
  if (page) return (
    <div className="ed-chips" role="group">
      {tabs.map((tab) => (
        <button key={tab.key} type="button" aria-pressed={activeGroup === tab.key} onClick={() => onSelect(tab.key)}>{tab.label} <small>{tab.count}</small></button>
      ))}
    </div>
  )
  return (
    <div className="flex gap-1 mb-3 overflow-x-auto scrollbar-none lg:flex-wrap lg:overflow-visible">
      {tabs.map((tab) => (
        <button
          type="button"
          key={tab.key}
          onClick={() => onSelect(tab.key)}
          className={`tab-chip h-7 px-2.5 rounded-lg text-[11px] font-semibold border transition shrink-0 ${activeGroup === tab.key ? "tab-chip-active bg-accent-orange/15 text-accent-orange border-accent-orange/35" : "bg-white/5 text-muted border-white/10 hover:text-zinc-200 hover:bg-white/10"}`}
        >
          {tab.label}
          <span className="ml-1 text-[10px] opacity-60">{tab.count}</span>
        </button>
      ))}
    </div>
  )
}
