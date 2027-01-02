"use client"

import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { PosterOptions } from "@/components/PosterOptions"
import { BackdropOptions } from "@/components/BackdropOptions"
import { PortraitBaseBackdropPicker } from "@/components/PortraitBaseBackdropPicker"
import { CustomPosterUrl } from "@/components/CustomPosterUrl"
import type { useArtworkTiles } from "./useArtworkTiles"
import { artworkBaseLang, resolveTitleLang } from "@/lib/title-language"

/** Poster or background grid of the open title, with the import box. */
export function ArtworkContent({ artwork, activePosterTab, setActivePosterTab }: {
  artwork: ReturnType<typeof useArtworkTiles>
  activePosterTab: string
  setActivePosterTab: (tab: string) => void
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
          <BackdropOptions backdrops={ed.backdrops} backdropActivePath={ed.selectedBackdrop?.file_path ?? null} selectBackdrop={handleSelectBackdrop} clearBackdrop={removeBackdrop} loading={loadingImages}
            customBackdrops={customBackdropTiles}
            savedCustomBackdrop={savedCustomBackdropTile}
            onRemoveCustomBackdrop={handleDeleteCustomBackdropTile}
            topSlot={<CustomPosterUrl onAdd={handleAddCustomBackdrop} onRemove={handleRemoveCustomBackdrop} />} />
        ) : (
            <>
              <PosterOptions posters={posters} posterActivePath={posterActivePath}
                lang={artworkBaseLang(resolveTitleLang(lang, ed.defaultTitleLang))} selectPoster={handleSelectPoster} activeGroup={activePosterTab} onActiveGroupChange={setActivePosterTab}
                showTabs
                customPosters={customTiles}
                savedCustomPoster={savedCustomTile}
                onRemoveCustomPoster={handleDeleteCustomTile}
                topSlot={<CustomPosterUrl onAdd={handleAddCustomPoster} onRemove={handleRemoveCustomPoster} />} />
              {/* Base verticale quando viene da un backdrop (titolo senza
                  poster clean): scelta del backdrop che la alimenta,
                  stessi tile della griglia sfondi. */}
              <PortraitBaseBackdropPicker />
            </>
        )}
    </>
  )
}
