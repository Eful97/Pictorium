"use client"

import { useState, useEffect, useCallback } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import type { Mapping } from "@/lib/types"
import { PosterCarousel } from "@/components/PosterCarousel"
import { HomeHero } from "@/components/HomeHero"
import { HomeRanking } from "@/components/HomeRanking"
import { ConfirmDialog } from "@/components/ConfirmDialog"
import { usePosterPreview } from "@/lib/usePosterPreview"
import { EditorShell, preloadEditorPanels } from "@/components/edit-view/lazy-panels"
import { ProfileGate } from "@/components/edit-view/ProfileGate"
import { StremioTestModal, useCopiedFlag } from "@/components/edit-view/StremioTestModal"
import { WelcomePanel } from "@/components/edit-view/WelcomePanel"
import { useArtworkTiles } from "@/components/edit-view/useArtworkTiles"
import { useMappingDirty } from "@/components/edit-view/useMappingDirty"
import { usePosterSaveActions } from "@/components/edit-view/usePosterSaveActions"
import { useProfileGate } from "@/components/edit-view/useProfileGate"
import { useRecentSearchBar } from "@/components/edit-view/useRecentSearchBar"
import { useEditorLanding } from "@/components/edit-view/useEditorLanding"
import { useShapeAutoSelect } from "@/components/edit-view/useShapeAutoSelect"
import { useShapeSwitch } from "@/components/edit-view/useShapeSwitch"
import { useTvdbId } from "@/components/edit-view/useTvdbId"

// L'ordine di chiamata degli hook qui sotto è l'ordine di esecuzione dei loro
// effetti: reset per titolo → tile custom → auto-selezioni → salvataggio.
export default function EditView() {
  const mappingsMap = usePSelector((v) => v.mappingsMap)
  const removeMapping = usePSelector((v) => v.removeMapping)
  const reopenTitle = usePSelector((v) => v.reopenTitle)
  const selected = usePSelector((v) => v.selected)
  const setPreviewId = usePSelector((v) => v.setPreviewId)
  const setPreviewPoster = usePSelector((v) => v.setPreviewPoster)
  const setSelected = usePSelector((v) => v.setSelected)
  const setSelectedLogo = usePSelector((v) => v.setSelectedLogo)
  const setStremioPreview = usePSelector((v) => v.setStremioPreview)
  const stremioPreview = usePSelector((v) => v.stremioPreview)
  const titleOf = usePSelector((v) => v.titleOf)
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const serverHasTmdbKey = usePSelector((v) => v.serverHasTmdbKey)
  // Chiave disponibile = browser oppure env d'istanza (fallback server):
  // solo quando mancano entrambe si mostra il pannello di benvenuto.
  const hasTmdbKey = !!tmdbKey || serverHasTmdbKey
  const keyStateReady = usePSelector((v) => v.keyStateReady)
  const { t } = useT()
  const { profileGate, multiUserOn, gateKnown } = useProfileGate()
  const [activePosterTab, setActivePosterTab] = useState("clean")
  const stremioPreviewUrl = usePSelector((v) => v.stremioPreviewUrl)
  const [stremioModalOpen, setStremioModalOpen] = useState(false)

  const closeStremioModal = useCallback(() => {
    setStremioModalOpen(false)
    setStremioPreview(false)
  }, [setStremioPreview])

  // Quando si seleziona un nuovo titolo, mostra sempre prima i clean (iso_639_1 === null)
  useEffect(() => {
    if (selected?.id) setActivePosterTab("clean")
  }, [selected?.id])

  const preview = usePosterPreview()

  const selectedMappingKey = selected ? `${selected.media_type}:${selected.id}` : null
  const selectedMapping = selectedMappingKey ? mappingsMap.get(selectedMappingKey) : undefined
  const hasMapping = !!selectedMapping

  const { gradientDirty, artworkDirty, mappingDirty } = useMappingDirty(selectedMapping)

  // Leave the editor immediately: entering/exiting must stay fast, so the
  // Back/header affordances clear the open title with no prompt. `mappingDirty`
  // still drives the header "unsaved" banner and the saved/emerald state.
  // Destructive delete: the Remove button asks first and only clears the
  // selection on explicit confirm (cancel keeps title + mapping untouched).
  const [pendingRemove, setPendingRemove] = useState<Mapping | null>(null)
  const exitEditor = useCallback(() => {
    setSelected(null)
    setPreviewPoster(null)
    setSelectedLogo(null)
    setPreviewId(null)
  }, [setSelected, setPreviewPoster, setSelectedLogo, setPreviewId])

  const { getShapeStash, handleShapeChange, resetShapeStash } = useShapeSwitch({ selectedMapping, setPendingRemove })
  const { cleanPoster, resetBackdropInit, recordBackdropPick } = useShapeAutoSelect({ selectedMapping, selectedMappingKey, hasMapping })
  const artwork = useArtworkTiles({ selectedMapping, recordBackdropPick })
  const { saveState, saveFlash, handleSave, handleSaveCoverOnly } = usePosterSaveActions(getShapeStash)

  // Destructive remove: explicit confirm only. Cancel keeps the open title and
  // the saved mapping untouched (the delete here is the F10 path).
  const confirmRemoveMapping = useCallback(() => {
    const mapping = pendingRemove
    setPendingRemove(null)
    if (!mapping) return
    removeMapping(mapping).catch((e) => console.error("[pictorium] Remove mapping failed:", e))
    setSelected(null)
    setPreviewPoster(null)
    setSelectedLogo(null)
    setPreviewId(null)
  }, [pendingRemove, removeMapping, setSelected, setPreviewPoster, setSelectedLogo, setPreviewId])

  // Start over: back to the last save, for both shapes.
  const startOver = useCallback(() => {
    resetShapeStash()
    resetBackdropInit()
    reopenTitle()
  }, [resetShapeStash, resetBackdropInit, reopenTitle])

  // Once the home page has settled, fetch the editor so the first title opens
  // without a wait.
  useEffect(() => {
    const timer = setTimeout(preloadEditorPanels, 3000)
    return () => clearTimeout(timer)
  }, [])

  const searchBar = useRecentSearchBar()
  const { copied, copy } = useCopiedFlag()
  const tvdbId = useTvdbId()
  const landing = useEditorLanding()

  return (
    <>
    <div>
      {selected && !profileGate && (
        <EditorShell
          key={`${selected.media_type}:${selected.id}`}
          preview={preview}
          artwork={artwork}
          landing={landing}
          tvdbId={tvdbId}
          cleanPoster={cleanPoster}
          selectedMappingKey={selectedMappingKey}
          selectedMapping={selectedMapping}
          mappingDirty={mappingDirty}
          activePosterTab={activePosterTab}
          setActivePosterTab={setActivePosterTab}
          exitEditor={exitEditor}
          handleShapeChange={handleShapeChange}
          saveState={saveState}
          saveFlash={saveFlash}
          handleSave={handleSave}
          handleSaveCoverOnly={handleSaveCoverOnly}
          setPendingRemove={setPendingRemove}
          startOver={startOver}
          openStremioTest={() => { setStremioPreview(true); setStremioModalOpen(true) }}
        />
      )}
      {profileGate && <ProfileGate />}
      {/* Segnaposto alto quanto la finestra: il footer resta sotto la piega finché non si sa quale home mostrare. */}
      {!selected && !profileGate && (!gateKnown || (!hasTmdbKey && !keyStateReady)) && <div className="home-stage" aria-busy="true" />}
      {!selected && !profileGate && gateKnown && keyStateReady && !hasTmdbKey && <WelcomePanel searchBar={searchBar} multiUserOn={multiUserOn} />}
      {!selected && !profileGate && gateKnown && hasTmdbKey && (
        <div className="home-stage">
          <PosterCarousel />
          <HomeHero search={searchBar} />
          <HomeRanking />
        </div>
      )}

      {stremioModalOpen && stremioPreview && stremioPreviewUrl && (
        <StremioTestModal
          stremioPreviewUrl={stremioPreviewUrl}
          closeStremioModal={closeStremioModal}
          dirty={gradientDirty || artworkDirty || mappingDirty}
          saveState={saveState}
          handleSave={handleSave}
          handleSaveCoverOnly={handleSaveCoverOnly}
          copied={copied}
          copy={copy}
        />
      )}

      {/* Destructive remove: explicit confirmation, cancel keeps selection. */}
      <ConfirmDialog
        open={pendingRemove !== null}
        title={t("ui.confirmDelete")}
        message={t("ui.confirmDeleteMsg", { title: selected ? titleOf(selected) : "" })}
        confirmLabel={t("ui.delete")}
        onCancel={() => setPendingRemove(null)}
        onConfirm={confirmRemoveMapping}
      />
    </div>
    </>
  )
}
