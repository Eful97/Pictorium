"use client"

import { useState, useRef, useEffect, useCallback, useMemo, type Dispatch, type SetStateAction } from "react"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import type { Mapping, TMDBImage } from "@/lib/types"
import { effectiveMappingForShape } from "@/lib/types"
import { isCustomPosterUrl } from "@/lib/utils"
import { isTvdbArtworkUrl } from "@/lib/tvdb-gallery-types"
import { loadCustomTiles, storeCustomTiles, loadCustomLogoTiles, storeCustomLogoTiles, loadCustomBackdropTiles, storeCustomBackdropTiles } from "@/lib/custom-tiles-store"

export type MobileSection = "poster" | "preview" | "customize"

/** Tile custom di sessione (poster, sfondi, loghi) e selezione dalle griglie. */
export function useArtworkTiles({ selectedMapping, setMobileSection }: {
  selectedMapping: Mapping | undefined
  setMobileSection: Dispatch<SetStateAction<MobileSection>>
}) {
  const selected = usePSelector((v) => v.selected)
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const logos = usePSelector((v) => v.logos)
  const posters = usePSelector((v) => v.posters)
  const previewPoster = usePSelector((v) => v.previewPoster)
  const selectPoster = usePSelector((v) => v.selectPoster)
  const selectBackdrop = usePSelector((v) => v.selectBackdrop)
  const removeBackdrop = usePSelector((v) => v.removeBackdrop)
  const selectLogo = usePSelector((v) => v.selectLogo)
  const removeLogo = usePSelector((v) => v.removeLogo)
  const ed = usePosterEditor()

  // Tile custom di sessione (URL esterni aggiunti via box, non ancora salvati):
  // per-titolo, persistiti in localStorage come i draft (sopravvivono al
  // reload); la verità resta il mapping dopo Salva.
  const [customTiles, setCustomTiles] = useState<TMDBImage[]>(() => loadCustomTiles(selected?.id))
  useEffect(() => {
    setCustomTiles(loadCustomTiles(selected?.id))
  }, [selected?.id])
  useEffect(() => {
    storeCustomTiles(selected?.id, customTiles)
  }, [selected?.id, customTiles])
  // Tile effettivi di sessione (= customTiles) + custom salvato nel mapping
  // (deduplicati per URL): il salvato va in griglia senza tasto rimozione.
  const savedCustomUrl = selectedMapping?.customPosterUrl ?? null
  const savedCustomTile = useMemo(() => {
    if (!savedCustomUrl || !isCustomPosterUrl(savedCustomUrl)) return null
    if (customTiles.some((tile) => tile.file_path === savedCustomUrl)) return null
    // Saved TVDB base reuses the stored mapping language (no new schema):
    // with-text reopens honestly non-clean so reselecting the saved tile
    // never reads as clean; legacy-ambiguous (null) and generic custom URLs
    // keep the historical null.
    const savedLang = isTvdbArtworkUrl(savedCustomUrl) ? (selectedMapping?.language ?? null) : null
    return { file_path: savedCustomUrl, iso_639_1: savedLang, vote_average: 0, width: 0, height: 0 } as TMDBImage
  }, [customTiles, savedCustomUrl, selectedMapping])

  // Landscape session tiles (external URLs added via the box, not saved
  // yet): per-title, persisted in localStorage under a dedicated key (never
  // mixed with portrait/logo); the mapping stays the truth after Save. The key
  // includes the media type (`movie:550`), like the logos. The skip flag owns
  // the title switch (same logo contract).
  const backdropTilesKey = selected ? `${selected.media_type}:${selected.id}` : null
  const [customBackdropTiles, setCustomBackdropTiles] = useState<TMDBImage[]>(() => loadCustomBackdropTiles(backdropTilesKey))
  const skipBackdropStoreRef = useRef(false)
  useEffect(() => {
    skipBackdropStoreRef.current = true
    setCustomBackdropTiles(loadCustomBackdropTiles(backdropTilesKey))
  }, [backdropTilesKey])
  useEffect(() => {
    if (skipBackdropStoreRef.current) {
      skipBackdropStoreRef.current = false
      return
    }
    storeCustomBackdropTiles(backdropTilesKey, customBackdropTiles)
  }, [backdropTilesKey, customBackdropTiles])
  // Effective session tiles (= customBackdropTiles) + saved landscape custom
  // in the mapping (deduplicated by URL): the saved one renders in the grid
  // without a remove button, like the portrait one.
  const savedCustomBackdropUrl = selectedMapping?.customBackdropUrl ?? null
  const savedCustomBackdropTile = useMemo(() => {
    if (!savedCustomBackdropUrl || !isCustomPosterUrl(savedCustomBackdropUrl)) return null
    if (customBackdropTiles.some((tile) => tile.file_path === savedCustomBackdropUrl)) return null
    return { file_path: savedCustomBackdropUrl, iso_639_1: null, vote_average: 0, width: 0, height: 0 } as TMDBImage
  }, [customBackdropTiles, savedCustomBackdropUrl])

  // Session custom logo tiles (external URLs added via the import box, not
  // yet saved): same contract as posters — per title, persisted in
  // localStorage under a separate key; the mapping stays the truth after Save.
  // The key includes the media type (`movie:550`): movie and tv share the
  // numeric id space. The skip flag owns the title switch: without it the
  // store effect would run in the same commit with the NEW key and the OLD
  // tiles, overwriting the incoming title's storage before the load commits.
  const logoTilesKey = selected ? `${selected.media_type}:${selected.id}` : null
  const [customLogoTiles, setCustomLogoTiles] = useState<TMDBImage[]>(() => loadCustomLogoTiles(logoTilesKey))
  const skipLogoStoreRef = useRef(false)
  useEffect(() => {
    skipLogoStoreRef.current = true
    setCustomLogoTiles(loadCustomLogoTiles(logoTilesKey))
  }, [logoTilesKey])
  useEffect(() => {
    if (skipLogoStoreRef.current) {
      skipLogoStoreRef.current = false
      return
    }
    storeCustomLogoTiles(logoTilesKey, customLogoTiles)
  }, [logoTilesKey, customLogoTiles])
  // Live refs for the async remove path: the import box awaits PUT +
  // loadMappings, so a captured closure would read a stale selection. Refs
  // always see the current title/selection without widening the callback deps.
  const selectedLogoRef = useRef(selectedLogo)
  selectedLogoRef.current = selectedLogo
  const customLogoTilesRef = useRef(customLogoTiles)
  customLogoTilesRef.current = customLogoTiles
  const logosRef = useRef(logos)
  logosRef.current = logos
  // Saved custom logo in the mapping for the SHAPE in editing (logo identity
  // is per-shape: landscape profile wins over the portrait flat): shown in
  // the grid without a remove button, like the saved custom base.
  const savedCustomLogoUrl = (() => {
    const savedLogoEff = selectedMapping ? effectiveMappingForShape(selectedMapping, ed.posterShape) : null
    if (savedLogoEff?.logoDisabled === true) return null
    return savedLogoEff?.logoPath && isCustomPosterUrl(savedLogoEff.logoPath)
      ? savedLogoEff.logoPath
      : null
  })()
  const savedCustomLogoTile = useMemo(() => {
    if (!savedCustomLogoUrl) return null
    if (customLogoTiles.some((tile) => tile.file_path === savedCustomLogoUrl)) return null
    return { file_path: savedCustomLogoUrl, iso_639_1: null, vote_average: 0, width: 0, height: 0 } as TMDBImage
  }, [customLogoTiles, savedCustomLogoUrl])

  // Mobile: dopo il tap su un poster salta ad "Anteprima" (nella tab Poster
  // non si vedrebbe alcun feedback). Solo sotto lg, dove lo switcher esiste;
  // su desktop resti dove sei per confrontare varianti.
  const handleSelectPoster = useCallback((img: TMDBImage) => {
    void selectPoster(img)
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023.5px)").matches) {
      setMobileSection("preview")
    }
  }, [selectPoster, setMobileSection])

  // Box URL custom (sotto i tab): Aggiungi crea il tile in griglia e lo
  // seleziona subito (la preview live mostra la base custom via queryPoster).
  const handleAddCustomPoster = useCallback((image: { url: string; width: number; height: number }) => {
    const tile: TMDBImage = {
      file_path: image.url,
      iso_639_1: null,
      vote_average: 0,
      width: image.width,
      height: image.height,
    }
    setCustomTiles((prev) => (prev.some((t) => t.file_path === tile.file_path) ? prev : [tile, ...prev]))
    handleSelectPoster(tile)
  }, [handleSelectPoster])

  // Rimozione di un tile di sessione: se era la preview corrente, fallback
  // su un altro tile custom, sul salvato o sul primo poster TMDB.
  const handleDeleteCustomTile = useCallback((filePath: string) => {
    setCustomTiles((prev) => prev.filter((tile) => tile.file_path !== filePath))
    if (previewPoster?.file_path === filePath) {
      const fallback = customTiles.find((tile) => tile.file_path !== filePath)
        ?? savedCustomTile
        ?? posters[0]
        ?? null
      if (fallback) handleSelectPoster(fallback)
    }
  }, [customTiles, handleSelectPoster, previewPoster, posters, savedCustomTile])

  // onRemove del box (custom salvato già azzerato nel mapping): se la preview
  // era sul tile rimosso e non resta alcun tile con quell'URL, fallback.
  const handleRemoveCustomPoster = useCallback(() => {
    const current = previewPoster?.file_path ?? null
    if (!current || !isCustomPosterUrl(current)) return
    const stillPresent =
      customTiles.some((tile) => tile.file_path === current) ||
      selectedMapping?.customPosterUrl === current
    if (!stillPresent) {
      const fallback = customTiles[0] ?? posters[0] ?? null
      if (fallback) handleSelectPoster(fallback)
    }
  }, [customTiles, handleSelectPoster, posters, previewPoster, selectedMapping])

  // Landscape: tap sullo sfondo salta all'anteprima (come i poster).
  const handleSelectBackdrop = useCallback((img: TMDBImage) => {
    void selectBackdrop(img)
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023.5px)").matches) {
      setMobileSection("preview")
    }
  }, [selectBackdrop, setMobileSection])

  // Landscape custom-URL box (below the backdrops): Add creates the grid
  // tile and selects it at once (the live preview shows the custom base via
  // the `backdrop=` query). Portrait mirror, per-shape session state.
  const handleAddCustomBackdrop = useCallback((image: { url: string; width: number; height: number }) => {
    const tile: TMDBImage = {
      file_path: image.url,
      iso_639_1: null,
      vote_average: 0,
      width: image.width,
      height: image.height,
    }
    setCustomBackdropTiles((prev) => (prev.some((t) => t.file_path === tile.file_path) ? prev : [tile, ...prev]))
    handleSelectBackdrop(tile)
  }, [handleSelectBackdrop])

  // Landscape session-tile removal: when it was the current backdrop, fall
  // back to another custom tile, the saved one, or the first TMDB backdrop
  // (none → automatic via removeBackdrop, like the grid X).
  const handleDeleteCustomBackdropTile = useCallback((filePath: string) => {
    setCustomBackdropTiles((prev) => prev.filter((tile) => tile.file_path !== filePath))
    if (ed.selectedBackdrop?.file_path === filePath) {
      const fallback = customBackdropTiles.find((tile) => tile.file_path !== filePath)
        ?? savedCustomBackdropTile
        ?? ed.backdrops[0]
        ?? null
      if (fallback) handleSelectBackdrop(fallback)
      else removeBackdrop()
    }
  }, [customBackdropTiles, handleSelectBackdrop, ed.selectedBackdrop, ed.backdrops, savedCustomBackdropTile, removeBackdrop])

  // Box onRemove for landscape (saved custom already cleared in the mapping):
  // removedUrl arrives explicitly from the box (captured at click) so the
  // decision never depends on the recommitted mapping — loadMappings resolves
  // before the re-render (same staleness documented for logos). Session tiles
  // are left alone (same portrait contract): when the selection lives on a
  // tile it stays; only with no tile does it fall back to TMDB.
  const handleRemoveCustomBackdrop = useCallback((removedUrl: string) => {
    if (!isCustomPosterUrl(removedUrl)) return
    if (ed.selectedBackdrop?.file_path !== removedUrl) return
    const stillPresent = customBackdropTiles.some((tile) => tile.file_path === removedUrl)
    if (stillPresent) return
    const fallback = ed.backdrops[0] ?? null
    if (fallback) handleSelectBackdrop(fallback)
    else removeBackdrop()
  }, [customBackdropTiles, handleSelectBackdrop, ed.selectedBackdrop, ed.backdrops, removeBackdrop])

  // Mobile: tap su un logo salta all'anteprima (come poster e backdrop).
  const handleSelectLogo = useCallback((img: TMDBImage) => {
    void selectLogo(img)
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023.5px)").matches) {
      setMobileSection("preview")
    }
  }, [selectLogo, setMobileSection])

  // Custom logo URL box: Add creates the grid tile and selects it at once
  // (the live preview shows the custom logo via query logo=).
  const handleAddCustomLogo = useCallback((image: { url: string; width: number; height: number }) => {
    const tile: TMDBImage = {
      file_path: image.url,
      iso_639_1: null,
      vote_average: 0,
      width: image.width,
      height: image.height,
    }
    setCustomLogoTiles((prev) => (prev.some((t) => t.file_path === tile.file_path) ? prev : [tile, ...prev]))
    handleSelectLogo(tile)
  }, [handleSelectLogo])

  // Session logo tile removal: when it was the current logo, fall back to
  // another custom tile, the saved one, or the first TMDB logo.
  const handleDeleteCustomLogoTile = useCallback((filePath: string) => {
    setCustomLogoTiles((prev) => prev.filter((tile) => tile.file_path !== filePath))
    if (selectedLogo?.file_path === filePath) {
      const fallback = customLogoTiles.find((tile) => tile.file_path !== filePath)
        ?? savedCustomLogoTile
        ?? logos[0]
        ?? null
      if (fallback) handleSelectLogo(fallback)
      else removeLogo()
    }
  }, [customLogoTiles, handleSelectLogo, logos, removeLogo, savedCustomLogoTile, selectedLogo])

  // Import-box onRemove (the saved custom logo is already cleared in the
  // mapping when this runs): the removed URL arrives explicitly because the
  // closure captured before PUT + loadMappings is stale — the old code read
  // selectedMapping.logoPath === current, which is always true for the logo
  // just removed, so the active custom logo survived and the next Save could
  // resurrect it. Actual removal clears the saved URL from the session tiles
  // and, only when the LIVE selection still points at the removed URL, falls
  // back to a remaining custom tile, the first TMDB logo, or no logo. A
  // different current selection or title is never touched.
  const handleRemoveCustomLogo = useCallback((removedUrl: string) => {
    if (!isCustomPosterUrl(removedUrl)) return
    setCustomLogoTiles((prev) => prev.filter((tile) => tile.file_path !== removedUrl))
    if (selectedLogoRef.current?.file_path !== removedUrl) return
    const remaining = customLogoTilesRef.current.filter((tile) => tile.file_path !== removedUrl)
    const fallback = remaining[0] ?? logosRef.current[0] ?? null
    if (fallback) handleSelectLogo(fallback)
    else removeLogo()
  }, [handleSelectLogo, removeLogo])

  return {
    customTiles, savedCustomTile, handleSelectPoster, handleAddCustomPoster, handleDeleteCustomTile, handleRemoveCustomPoster,
    customBackdropTiles, savedCustomBackdropTile, handleSelectBackdrop, handleAddCustomBackdrop, handleDeleteCustomBackdropTile, handleRemoveCustomBackdrop,
    customLogoTiles, savedCustomLogoTile, handleSelectLogo, handleAddCustomLogo, handleDeleteCustomLogoTile, handleRemoveCustomLogo,
  }
}
