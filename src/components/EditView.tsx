"use client"

import { useState, useEffect, useCallback } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import type { Mapping } from "@/lib/types"
import { PosterCarousel } from "@/components/PosterCarousel"
import { HomeHero } from "@/components/HomeHero"
import { HomeRanking } from "@/components/HomeRanking"
import { ConfirmDialog } from "@/components/ConfirmDialog"
import { usePosterPreview } from "@/lib/usePosterPreview"
import { AssetsPanel, CustomizePanel, EditorShell, PerTitleBadgeEditor, PreviewPanel, preloadEditorPanels } from "@/components/edit-view/lazy-panels"
import { MobileHeader } from "@/components/edit-view/MobileHeader"
import { ProfileGate } from "@/components/edit-view/ProfileGate"
import { StremioTestModal, useCopiedFlag } from "@/components/edit-view/StremioTestModal"
import { WelcomePanel } from "@/components/edit-view/WelcomePanel"
import { useArtworkTiles, type MobileSection } from "@/components/edit-view/useArtworkTiles"
import { useEditorPreview } from "@/components/edit-view/useEditorPreview"
import { useMappingDirty } from "@/components/edit-view/useMappingDirty"
import { usePosterSaveActions } from "@/components/edit-view/usePosterSaveActions"
import { useProfileGate } from "@/components/edit-view/useProfileGate"
import { useRecentSearchBar } from "@/components/edit-view/useRecentSearchBar"
import { useRightTabs } from "@/components/edit-view/useRightTabs"
import { useShapeAutoSelect } from "@/components/edit-view/useShapeAutoSelect"
import { useShapeSwitch } from "@/components/edit-view/useShapeSwitch"
import { useTvdbId } from "@/components/edit-view/useTvdbId"

// L'ordine di chiamata degli hook qui sotto è l'ordine di esecuzione dei loro
// effetti: reset per titolo → tile custom → auto-selezioni → salvataggio.
export default function EditView() {
  const goHome = usePSelector((v) => v.goHome)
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
  const { t } = useT()
  const ed = usePosterEditor()
  const [mobileSection, setMobileSection] = useState<MobileSection>("preview")
  const { profileGate, multiUserOn } = useProfileGate()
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
  const { imgSrc, previewLoading } = preview
  // Exact URL the preview displays: the fullscreen badge editor hit-tests the
  // boxes the shared renderer reported for THIS URL (no client layout).
  const previewUrl = usePSelector((v) => v.previewUrl)
  // Fullscreen direct editing of the OPEN title (draft-only: the Save button
  // remains the only persistence boundary). The surface remembers the title it
  // was opened on, so it is derived-closed the moment another title is opened —
  // without an effect and without a frame where the next title would already be
  // editable.
  const [badgeEditorFor, setBadgeEditorFor] = useState<string | null>(null)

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

  const { selectedStashKey, getShapeStash, handleShapeChange, resetShapeStash } = useShapeSwitch({ selectedMapping, setPendingRemove })
  const artwork = useArtworkTiles({ selectedMapping, setMobileSection })
  const { cleanPoster, resetBackdropInit } = useShapeAutoSelect({ selectedMapping, selectedMappingKey, hasMapping })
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
  const tabs = useRightTabs()
  const [newEditor, setNewEditor] = useEditorPreview()

  return (
    <>
    <div>
      {selected && !profileGate && newEditor && (
        <EditorShell
          preview={preview}
          artwork={artwork}
          tabs={tabs}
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
          leavePreview={() => setNewEditor(false)}
        />
      )}
      {/* Way into the trial: development only, so a release never shows it. */}
      {process.env.NODE_ENV === "development" && selected && !profileGate && !newEditor && (
        <button type="button" onClick={() => setNewEditor(true)} className="block mx-auto mb-3 btn-primary rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-lg cursor-pointer">Prova il nuovo editor</button>
      )}
      {selected && !profileGate && !newEditor && (
        <div className="flex flex-col items-center w-full">
          {/* Desktop Header con logo grande e centrato */}
          <header className="hidden lg:flex w-full px-4 md:px-6 -mt-1 md:-mt-4 mb-2 flex-col items-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- logo locale */}
            <img
              onClick={goHome}
              src="/pictorium.svg"
              alt="Pictorium"
              decoding="async"
              className="header-logo header-logo-dark h-10 w-auto cursor-pointer hover:brightness-110 active:scale-95 transition duration-150 mb-1"
              title="Pictorium"
            />
            {/* eslint-disable-next-line @next/next/no-img-element -- local SVG asset */}
            <img
              onClick={goHome}
              src="/pictorium-light.svg"
              alt="Pictorium"
              decoding="async"
              className="header-logo header-logo-light h-10 w-auto cursor-pointer hover:brightness-110 active:scale-95 transition duration-150 mb-1"
              title="Pictorium"
            />
          </header>

          {/* Mobile Sticky Controls Header (Top Bar + Segmented Switcher) */}
          <MobileHeader
            exitEditor={exitEditor}
            saveState={saveState}
            handleSave={handleSave}
            handleSaveCoverOnly={handleSaveCoverOnly}
            hasMapping={hasMapping}
            mappingDirty={mappingDirty}
            mobileSection={mobileSection}
            setMobileSection={setMobileSection}
          />

          <div className="editor-workspace w-full px-2 sm:px-4 md:px-6 lg:h-[clamp(600px,calc(100dvh-120px),880px)] lg:min-h-0">

            {/* LEFT: Poster (verticale) o Sfondi (orizzontale) */}
            <AssetsPanel artwork={artwork} mobileSection={mobileSection} activePosterTab={activePosterTab} setActivePosterTab={setActivePosterTab} />

            {/* CENTER: Preview */}
            <PreviewPanel
              preview={preview}
              mobileSection={mobileSection}
              setMobileSection={setMobileSection}
              selectedStashKey={selectedStashKey}
              badgeEditorFor={badgeEditorFor}
              setBadgeEditorFor={setBadgeEditorFor}
              handleShapeChange={handleShapeChange}
              saveState={saveState}
              saveFlash={saveFlash}
              handleSave={handleSave}
              handleSaveCoverOnly={handleSaveCoverOnly}
              hasMapping={hasMapping}
              mappingDirty={mappingDirty}
              setPendingRemove={setPendingRemove}
              setStremioModalOpen={setStremioModalOpen}
            />

            {/* RIGHT: Edit */}
            <CustomizePanel
              artwork={artwork}
              tabs={tabs}
              mobileSection={mobileSection}
              setMobileSection={setMobileSection}
              selectedMappingKey={selectedMappingKey}
              tvdbId={tvdbId}
              cleanPoster={cleanPoster}
              mappingDirty={mappingDirty}
              previewLoading={previewLoading}
              imgSrc={imgSrc}
            />

          </div>
        </div>
      )}
      {profileGate && <ProfileGate />}
      {!selected && !profileGate && !hasTmdbKey && <WelcomePanel searchBar={searchBar} multiUserOn={multiUserOn} />}
      {!selected && !profileGate && hasTmdbKey && (
        <div className="home-stage">
          <PosterCarousel />
          <HomeHero search={searchBar} />
          <HomeRanking />
        </div>
      )}

      {selected && !newEditor && badgeEditorFor === selectedStashKey && (
        <PerTitleBadgeEditor
          // Title + shape identity: a change remounts the surface, so the
          // reported boxes, the selection and any optimistic overlay of the
          // previous target can never be drawn over (or written to) the next.
          key={`${selectedStashKey}:${ed.posterShape}`}
          isOpen
          onClose={() => setBadgeEditorFor(null)}
          previewUrl={previewUrl}
          imgSrc={imgSrc}
          shape={ed.posterShape === "landscape" ? "landscape" : "poster"}
          identity={selectedStashKey}
        />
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
