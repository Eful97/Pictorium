"use client"

import { useState, type ReactNode } from "react"
import { X, Trophy, Link2, BarChart3, Puzzle } from "lucide-react"
import { Modal } from "@/components/ui/Modal"
import { useT } from "@/lib/contexts/TranslationContext"

export type StudioTab = "top10" | "custom" | "jw" | "addon"

const TABS: { id: StudioTab; labelKey: string; icon: ReactNode }[] = [
  { id: "top10", labelKey: "ui.streamAddTop10", icon: <Trophy className="w-4 h-4 shrink-0" /> },
  { id: "custom", labelKey: "ui.customCatalogs", icon: <Link2 className="w-4 h-4 shrink-0" /> },
  { id: "jw", labelKey: "ui.jwDynAdd", icon: <BarChart3 className="w-4 h-4 shrink-0" /> },
  { id: "addon", labelKey: "ui.addonMode", icon: <Puzzle className="w-4 h-4 shrink-0" /> },
]

interface AddCatalogStudioProps {
  onClose: () => void
  initialTab?: StudioTab
  renderPanel: (tab: StudioTab) => ReactNode
}

/**
 * One large dialog for every way of adding a catalog. Mounted only while open,
 * so each opening starts clean. A panel mounts on its first visit and then
 * stays (hidden), so switching tabs never discards what was typed.
 */
export function AddCatalogStudio({ onClose, initialTab = "top10", renderPanel }: AddCatalogStudioProps) {
  const { t } = useT()
  const [tab, setTab] = useState<StudioTab>(initialTab)
  const [visited, setVisited] = useState<Set<StudioTab>>(() => new Set([initialTab]))

  const open = (next: StudioTab) => {
    setTab(next)
    setVisited((prev) => new Set(prev).add(next))
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      labelledBy="add-catalog-studio-title"
      testId="add-catalog-studio"
      className="!max-w-6xl h-[92dvh] !p-0 !space-y-0 flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-5 py-3 border-b border-white/10">
        <h2 id="add-catalog-studio-title" className="text-base font-bold text-foreground">{t("ui.addCatalog")}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("ui.close")}
          className="p-2 rounded-xl text-muted hover:text-white hover:bg-white/5 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
        <nav
          data-testid="add-catalog-menu"
          className="flex sm:flex-col gap-1.5 p-3 overflow-x-auto shrink-0 sm:w-52 border-b sm:border-b-0 sm:border-e border-white/10"
        >
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-current={tab === entry.id ? "page" : undefined}
              onClick={() => open(entry.id)}
              className={`shrink-0 flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-sm font-semibold text-start transition-colors ${
                tab === entry.id
                  ? "bg-accent-orange/15 border-accent-orange/40 text-foreground"
                  : "border-transparent text-muted hover:text-white hover:bg-white/5"
              }`}
            >
              {entry.icon}
              <span>{t(entry.labelKey)}</span>
            </button>
          ))}
        </nav>
        <div className="flex-1 min-w-0 min-h-0 overflow-y-auto scrollbar-thin">
          {TABS.filter((entry) => visited.has(entry.id)).map((entry) => (
            <div key={entry.id} hidden={entry.id !== tab} className="p-5">
              {renderPanel(entry.id)}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  )
}
