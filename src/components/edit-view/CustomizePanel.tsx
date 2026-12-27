"use client"

import type { Dispatch, SetStateAction } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { EditorPanel } from "@/components/EditorPanel"
import { PerTitlePresetChooser } from "@/components/PerTitlePresetChooser"
import { LogoOptions } from "@/components/LogoOptions"
import { CustomLogoUrl } from "@/components/CustomLogoUrl"
import { BadgeControls } from "@/components/BadgeControls"
import { TransformControls } from "@/components/TransformControls"
import { PositionControls } from "@/components/PositionControls"
import { EpisodeGroupControls } from "@/components/EpisodeGroupControls"
import { PlotControls } from "@/components/PlotControls"
import { resolveTitleLang } from "@/lib/title-language"
import { TitleDetails } from "./TitleDetails"
import type { useArtworkTiles, MobileSection } from "./useArtworkTiles"
import type { useRightTabs } from "./useRightTabs"
import type { useTvdbId } from "./useTvdbId"

/** Title logos of the open title, with the import box. */
export function LogoContent({ artwork, cleanPoster, page }: { artwork: ReturnType<typeof useArtworkTiles>; cleanPoster: boolean; page?: boolean }) {
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const logos = usePSelector((v) => v.logos)
  const removeLogo = usePSelector((v) => v.removeLogo)
  const { t, lang } = useT()
  const ed = usePosterEditor()
  const {
    customLogoTiles, savedCustomLogoTile, handleSelectLogo, handleAddCustomLogo, handleDeleteCustomLogoTile, handleRemoveCustomLogo,
  } = artwork
  return (
    <>
      <LogoOptions
        page={page}
        logos={logos}
        selectedLogo={selectedLogo}
        lang={resolveTitleLang(lang, ed.defaultTitleLang)}
        selectLogo={handleSelectLogo}
        removeLogo={removeLogo}
        disabled={false}
        customLogos={customLogoTiles}
        savedCustomLogo={savedCustomLogoTile}
        onRemoveCustomLogo={handleDeleteCustomLogoTile}
        // The import box mirrors the grid disabled state (same
        // value): a disabled grid must never stay importable.
        topSlot={<CustomLogoUrl onAdd={handleAddCustomLogo} onRemove={handleRemoveCustomLogo} collapsible={!page} bare={page} disabled={false} posterShape={ed.posterShape} />}
      />
      {!page && !cleanPoster && ed.posterShape !== "landscape" && <p className="text-xs text-zinc-400 text-center mt-2 px-1">{t("ui.logoHint")}</p>}
    </>
  )
}

export function CustomizePanel({ artwork, tabs, mobileSection, setMobileSection, selectedMappingKey, tvdbId, cleanPoster, mappingDirty, previewLoading, imgSrc }: {
  artwork: ReturnType<typeof useArtworkTiles>
  tabs: ReturnType<typeof useRightTabs>
  mobileSection: MobileSection
  setMobileSection: Dispatch<SetStateAction<MobileSection>>
  selectedMappingKey: string | null
  tvdbId: ReturnType<typeof useTvdbId>
  cleanPoster: boolean
  mappingDirty: boolean
  previewLoading: boolean
  imgSrc: string | null
}) {
  const selected = usePSelector((v) => v.selected)
  const { t } = useT()
  const ed = usePosterEditor()
  const { rightTabs, activeRightTab, setActiveRightTab, autoOpenThumbnailStudio, setAutoOpenThumbnailStudio } = tabs
  return (
    <div className={mobileSection === "customize" ? "block w-full" : "hidden lg:block h-full min-w-0"}>
      <EditorPanel className="animate-fade-scale-in-panel-right h-full" title={t("ui.customize")} tabs={rightTabs} activeTab={activeRightTab} onTabChange={(k) => setActiveRightTab(k as typeof activeRightTab)}>
        {selected && (
          <TitleDetails tvdbId={tvdbId} cleanPoster={cleanPoster} mappingDirty={mappingDirty} previewLoading={previewLoading} imgSrc={imgSrc} setMobileSection={setMobileSection} />
        )}
        <PerTitlePresetChooser
          key={selectedMappingKey}
          shape={ed.posterShape === "landscape" ? "landscape" : "portrait"}
        />
        <div key={activeRightTab} className="animate-tab-fade-in space-y-3">
        {activeRightTab === "logo" && <LogoContent artwork={artwork} cleanPoster={cleanPoster} />}
        {activeRightTab === "badge" && <BadgeControls />}
        {activeRightTab === "transform" && <TransformControls />}
        {activeRightTab === "position" && <PositionControls />}
        {activeRightTab === "trama" && <PlotControls />}
        {activeRightTab === "stagioni" && (
          <EpisodeGroupControls
            autoOpenThumbnailStudio={autoOpenThumbnailStudio}
            onAutoOpenThumbnailStudio={() => setAutoOpenThumbnailStudio(false)}
          />
        )}
        </div>

      </EditorPanel>
    </div>
  )
}
