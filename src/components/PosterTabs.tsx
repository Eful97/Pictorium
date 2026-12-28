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
}: {
  tabs: PosterTab[]
  activeGroup: string
  onSelect: (key: string) => void
}) {
  if (tabs.length <= 1) return null
  return (
    <div className="ed-chips" role="group">
      {tabs.map((tab) => (
        <button key={tab.key} type="button" aria-pressed={activeGroup === tab.key} onClick={() => onSelect(tab.key)}>{tab.label} <small>{tab.count}</small></button>
      ))}
    </div>
  )}
