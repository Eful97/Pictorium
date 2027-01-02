"use client"

import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { LogoOptions } from "@/components/LogoOptions"
import { CustomLogoUrl } from "@/components/CustomLogoUrl"
import { artworkBaseLang, resolveTitleLang } from "@/lib/title-language"
import type { useArtworkTiles } from "./useArtworkTiles"

/** Title logos of the open title, with the import box. */
export function LogoContent({ artwork }: { artwork: ReturnType<typeof useArtworkTiles> }) {
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const logos = usePSelector((v) => v.logos)
  const removeLogo = usePSelector((v) => v.removeLogo)
  const { lang } = useT()
  const ed = usePosterEditor()
  const {
    customLogoTiles, savedCustomLogoTile, handleSelectLogo, handleAddCustomLogo, handleDeleteCustomLogoTile, handleRemoveCustomLogo,
  } = artwork
  return (
    <>
      <LogoOptions
        logos={logos}
        selectedLogo={selectedLogo}
        lang={artworkBaseLang(resolveTitleLang(lang, ed.defaultTitleLang))}
        selectLogo={handleSelectLogo}
        removeLogo={removeLogo}
        disabled={false}
        customLogos={customLogoTiles}
        savedCustomLogo={savedCustomLogoTile}
        onRemoveCustomLogo={handleDeleteCustomLogoTile}
        // The import box mirrors the grid disabled state (same
        // value): a disabled grid must never stay importable.
        topSlot={<CustomLogoUrl onAdd={handleAddCustomLogo} onRemove={handleRemoveCustomLogo} disabled={false} posterShape={ed.posterShape} />}
      />
    </>
  )
}
