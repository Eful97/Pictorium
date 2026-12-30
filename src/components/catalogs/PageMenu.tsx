"use client"

import { useState } from "react"
import { MoreHorizontal, RefreshCw, X } from "lucide-react"
import { Modal } from "@/components/ui/Modal"
import { SeasonalKeywordsSection } from "@/components/SeasonalKeywordsSection"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { areDefaultListsDirty } from "@/lib/default-lists-reset"
import { RowMenu, type RowMenuItem } from "./RowMenu"

interface PageMenuProps {
  refreshing: boolean
  onRefresh: () => void
  /** Voce "Riordina": solo sul telefono, dove il pulsante non c'è. */
  onReorder?: () => void
}

const BUTTON = "flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-surface2 text-zinc-200 shadow-sm transition hover:border-white/20 hover:text-white active:scale-95 focus-visible:outline-2 focus-visible:outline-accent-orange md:h-9 md:w-9"

/** Menu "…" della pagina Cataloghi: aggiornamento, nomi, stagioni e ripristini. */
export function PageMenu({ refreshing, onRefresh, onReorder }: PageMenuProps) {
  const { t } = useT()
  const [seasonalOpen, setSeasonalOpen] = useState(false)
  const showEmojis = usePSelector((v) => v.catalogShowEmojis)
  const setShowEmojis = usePSelector((v) => v.setCatalogShowEmojis)
  const catalogOrder = usePSelector((v) => v.catalogOrder)
  const catalogRenames = usePSelector((v) => v.catalogRenames)
  const catalogLayouts = usePSelector((v) => v.catalogLayouts)
  const resetCatalogLayouts = usePSelector((v) => v.resetCatalogLayouts)
  const disabledCatalogIds = usePSelector((v) => v.disabledCatalogIds)
  const homeDisabledCatalogIds = usePSelector((v) => v.homeDisabledCatalogIds)
  const rankingSourceMovie = usePSelector((v) => v.rankingSourceMovie)
  const rankingSourceSeries = usePSelector((v) => v.rankingSourceSeries)
  const resetCatalogOrder = usePSelector((v) => v.resetCatalogOrder)
  const resetCatalogNames = usePSelector((v) => v.resetCatalogNames)
  const resetDefaultLists = usePSelector((v) => v.resetDefaultLists)

  const reset = (label: string, run: () => void): RowMenuItem => ({ label: t(label), confirm: t("ui.confirmRestoreDefaults"), onSelect: run })
  const resets = [
    ...(catalogOrder.length > 0 ? [reset("ui.resetOrder", resetCatalogOrder)] : []),
    ...(Object.keys(catalogRenames).length > 0 ? [reset("ui.resetNames", resetCatalogNames)] : []),
    ...(Object.keys(catalogLayouts ?? {}).length > 0 ? [reset("ui.resetLayouts", resetCatalogLayouts)] : []),
    ...(areDefaultListsDirty({ disabledCatalogIds, homeDisabledCatalogIds, catalogRenames, rankingSourceMovie, rankingSourceSeries })
      ? [reset("ui.restoreDefaults", () => { void resetDefaultLists() })]
      : []),
  ]

  return (
    <>
      <RowMenu
        label={t("ui.catalogsTitle")}
        buttonClassName={BUTTON}
        icon={refreshing
          ? <RefreshCw className="h-4 w-4 animate-spin text-accent-orange" aria-hidden="true" />
          : <MoreHorizontal className="h-5 w-5" aria-hidden="true" />}
        sections={[
          {
            items: [
              { label: t("ui.refreshLists"), onSelect: () => { if (!refreshing) onRefresh() } },
              ...(onReorder ? [{ label: t("ui.reorder"), onSelect: onReorder, className: "md:hidden" }] : []),
              { label: t("ui.catalogEmojis"), kind: "check" as const, checked: showEmojis, onSelect: () => setShowEmojis(!showEmojis) },
              { label: t("ui.seasonalKeywordsTitle"), onSelect: () => setSeasonalOpen(true) },
            ],
          },
          ...(resets.length > 0 ? [{ items: resets }] : []),
        ]}
      />
      {/* Il riquadro è quello della Modal: qui solo il contenuto, niente seconda cornice. */}
      <Modal isOpen={seasonalOpen} onClose={() => setSeasonalOpen(false)} labelledBy="seasonal-title" className="settings-panel max-h-[85dvh] overflow-y-auto text-foreground">
          <div className="flex items-center justify-between gap-3">
            <h2 id="seasonal-title" className="text-base font-bold">{t("ui.seasonalKeywordsTitle")}</h2>
            <button type="button" aria-label={t("ui.close")} onClick={() => setSeasonalOpen(false)} className="flex h-11 w-11 items-center justify-center rounded-lg text-muted hover:text-foreground">
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <SeasonalKeywordsSection />
      </Modal>
    </>
  )
}
