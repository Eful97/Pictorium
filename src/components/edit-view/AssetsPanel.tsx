"use client"

import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { PosterOptions } from "@/components/PosterOptions"
import { BackdropOptions } from "@/components/BackdropOptions"
import { PortraitBaseBackdropPicker } from "@/components/PortraitBaseBackdropPicker"
import { CustomPosterUrl } from "@/components/CustomPosterUrl"
import { EditorPanel } from "@/components/EditorPanel"
import type { useArtworkTiles, MobileSection } from "./useArtworkTiles"
import { resolveTitleLang } from "@/lib/title-language"

/** Poster or background grid of the open title, with the import box. */
export function AssetsContent({ artwork, activePosterTab, setActivePosterTab, page }: {
  artwork: ReturnType<typeof useArtworkTiles>
  activePosterTab: string
  setActivePosterTab: (tab: string) => void
  /** New title editor: grid first, the rest in rows. */
  page?: boolean
}) {
  const posters = usePSelector((v) => v.posters)
  const posterActivePath = usePSelector((v) => v.posterActivePath)
  const loadingImages = usePSelector((v) => v.loadingImages)
  const removeBackdrop = usePSelector((v) => v.removeBackdrop)
  const { lang } = useT()
  const ed = usePosterEditor()
  const isLandscape = ed.posterShape === "landscape"
  const {
    customTiles, savedCustomTile, handleSelectPoster, handleAddCustomPoster, handleDeleteCustomTile, handleRemoveCustomPoster,
    customBackdropTiles, savedCustomBackdropTile, handleSelectBackdrop, handleAddCustomBackdrop, handleDeleteCustomBackdropTile, handleRemoveCustomBackdrop,
  } = artwork
  return (
    <>
        {loadingImages ? (
          <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-8 rounded-lg skeleton-shimmer" />)}</div>
        ) : isLandscape ? (
          <BackdropOptions page={page} backdrops={ed.backdrops} backdropActivePath={ed.selectedBackdrop?.file_path ?? null} selectBackdrop={handleSelectBackdrop} clearBackdrop={removeBackdrop} loading={loadingImages}
            customBackdrops={customBackdropTiles}
            savedCustomBackdrop={savedCustomBackdropTile}
            onRemoveCustomBackdrop={handleDeleteCustomBackdropTile}
            topSlot={<CustomPosterUrl onAdd={handleAddCustomBackdrop} onRemove={handleRemoveCustomBackdrop} collapsible={!page} bare={page} />} />
        ) : (
            <>
              <PosterOptions page={page} posters={posters} posterActivePath={posterActivePath}
                lang={resolveTitleLang(lang, ed.defaultTitleLang)} selectPoster={handleSelectPoster} activeGroup={activePosterTab} onActiveGroupChange={setActivePosterTab}
                showTabs
                customPosters={customTiles}
                savedCustomPoster={savedCustomTile}
                onRemoveCustomPoster={handleDeleteCustomTile}
                topSlot={<CustomPosterUrl onAdd={handleAddCustomPoster} onRemove={handleRemoveCustomPoster} collapsible={!page} bare={page} />} />
              {/* Base verticale quando viene da un backdrop (titolo senza
                  poster clean): scelta del backdrop che la alimenta,
                  stessi tile della griglia sfondi. */}
              <PortraitBaseBackdropPicker />
            </>
        )}
    </>
  )
}

export function AssetsPanel({ artwork, mobileSection, activePosterTab, setActivePosterTab }: {
  artwork: ReturnType<typeof useArtworkTiles>
  mobileSection: MobileSection
  activePosterTab: string
  setActivePosterTab: (tab: string) => void
}) {
  const selected = usePSelector((v) => v.selected)
  const posters = usePSelector((v) => v.posters)
  const { t } = useT()
  const ed = usePosterEditor()
  const isLandscape = ed.posterShape === "landscape"
  return (
    <div className={mobileSection === "poster" ? "block w-full" : "hidden lg:block h-full min-w-0"}>
      <EditorPanel className="animate-fade-scale-in-panel-left h-full" aria-label={`${selected?.title || ""} — Poster selection`} title={isLandscape ? t("ui.backdropAvailable") : t("ui.posterAvailable")} headerRight={<span className="text-[10px] font-mono text-muted px-1.5 py-0.5 rounded-md bg-white/[0.05] border border-white/10 tabular-nums">{isLandscape ? ed.backdrops.length : posters.length}</span>}>
        <AssetsContent artwork={artwork} activePosterTab={activePosterTab} setActivePosterTab={setActivePosterTab} />
      </EditorPanel>
    </div>
  )
}
