import type { useNavigation } from "../useNavigation"
import type { PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { isSavedOriginalPoster } from "../rotation-language"
import { isTvdbArtworkUrl } from "../tvdb-gallery-types"
import type { Mapping } from "../types"
import { isCustomPosterUrl } from "../utils"

/**
 * Save the chosen poster/logo only (cover-only save): snapshots the other
 * format from the saved mapping, resets rotation state and posts the
 * cover-only payload.
 *
 * Extracted verbatim from usePictorium (`saveCoverOnly`): same body, with the hook
 * state it reads passed in explicitly.
 */
export type SaveCoverOnlyImplEditor = Pick<PosterEditorCtx,
  | "posterShape"
  | "selectedBackdrop"
  | "setAutoRotateBackdropState"
  | "setAutoRotateCleanState"
  | "setExcludedBackdrops"
  | "setExcludedPosters"
  | "setRotationBackdrops"
  | "setRotationIncludeNonClean"
  | "setRotationIncludeOriginal"
  | "setRotationPosters"
  | "setSelectedBackdrop"
>

export interface SaveCoverOnlyImplInputs {
  editorCtx: PosterEditorCtx
  mappingsMap: Map<string, Mapping>
  navigation: ReturnType<typeof useNavigation>
  saveCoverOnlyPost: () => Promise<boolean | undefined>
  setAccentColor: React.Dispatch<React.SetStateAction<string | null>>
  setAccentColorTop: React.Dispatch<React.SetStateAction<string | null>>
}

export async function saveCoverOnlyImpl(ed: SaveCoverOnlyImplEditor, p: SaveCoverOnlyImplInputs) {
  const {
    posterShape,
    selectedBackdrop,
    setAutoRotateBackdropState,
    setAutoRotateCleanState,
    setExcludedBackdrops,
    setExcludedPosters,
    setRotationBackdrops,
    setRotationIncludeNonClean,
    setRotationIncludeOriginal,
    setRotationPosters,
    setSelectedBackdrop,
  } = ed
  const { editorCtx, mappingsMap, navigation, saveCoverOnlyPost, setAccentColor } = p
  // Snapshot pre-save: il payload cover-only preserva l'altro formato dal
  // mapping salvato (mai dal live unsaved) e azzera la rotazione del
  // formato selezionato — a successo il live va riconciliato al salvato,
  // altrimenti la UI claimerebbe rotazioni/backdrop mai persistiti.
  const key = navigation.selected ? `${navigation.selected.media_type}:${navigation.selected.id}` : null
  const prev = key ? (mappingsMap.get(key) ?? null) : null
  const shapeAtSave = posterShape
  const ok = await saveCoverOnlyPost()
  if (ok === true) {
    // Il mapping salvato congela solo cover + logo: riconcilia l'editor ai
    // default globali così la preview (sempre esplicita) corrisponde al
    // poster salvato — inclusi preset applicati in precedenza. Logo
    // selezionato e disabled intenzionale restano (congelati dal save e
    // ripassati per l'auto-fit della scala); shape ed episodeGroupId sono
    // preservati da resetPerTitleVisuals. Rotazioni/esclusioni/artwork
    // sotto: formato selezionato azzerato (pinned, come il payload che
    // omette le liste), altro formato riallineato al salvato (mai live
    // unsaved). Il reload del mapping è già completato dentro
    // saveCoverOnlyPost. Fallimento = edit conservati.
    if (shapeAtSave === "landscape") {
      setRotationBackdrops([])
      setAutoRotateBackdropState(false, false)
      // Portrait preservato dal salvato: riallinea pool + opt-in non-clean
      // alla stessa verità del mapping (mai il live unsaved). Un mapping
      // opt-out può avere metadata non-clean residue: fuori dal pool.
      {
        const prevIncludeNonClean = prev?.rotationIncludeNonClean === true
        const prevNonClean = new Set([
          ...(prev?.rotationNonCleanPosters || []),
          ...Object.keys(prev?.rotationPosterLanguages || {}),
        ])
        setRotationPosters(
          (prev?.cleanPosters ?? []).filter((path) => prevIncludeNonClean || !prevNonClean.has(path) || (!!prev && isSavedOriginalPoster(prev, path))),
        )
        setRotationIncludeNonClean(prevIncludeNonClean)
        setRotationIncludeOriginal(prev?.rotationIncludeOriginal === true)
      }
      // Portrait preservato dal salvato: null = eredita (mai un false
      // congelato), un booleano salvato resta esplicito.
      setAutoRotateCleanState(
        prev?.autoRotateClean ?? false,
        prev?.autoRotateClean != null,
      )
      setExcludedPosters(prev?.excludedPosters ?? [])
      setExcludedBackdrops(prev?.excludedBackdrops ?? [])
      // Portrait preservato dal salvato (mai preview unsaved): riallinea la
      // preview all'identità salvata quando esiste.
      if (prev) {
        const savedCustom = prev.customPosterUrl && isCustomPosterUrl(prev.customPosterUrl)
          ? prev.customPosterUrl
          : null
        const savedFile = savedCustom ?? prev.posterPath
        if (savedFile && savedFile !== navigation.previewPoster?.file_path) {
          // Saved TVDB base reuses the stored mapping language (same rule
          // as the open-title reload above; generic custom stays null).
          const savedLang = savedCustom
            ? (isTvdbArtworkUrl(savedCustom) ? (prev.language ?? null) : null)
            : (prev.language ?? null)
          navigation.setPreviewPoster({
            file_path: savedFile,
            iso_639_1: savedLang,
            vote_average: 0,
            width: 0,
            height: 0,
          })
        }
      }
    } else {
      setRotationPosters([])
      setRotationIncludeNonClean(false)
      setRotationIncludeOriginal(false)
      // Cover-only portrait: rotazione del formato azzerata (pool omesso dal
      // payload), quindi nessun override esplicito da conservare in live.
      setAutoRotateCleanState(false, false)
      setRotationBackdrops(prev?.cleanBackdrops ?? [])
      // null/assente = titolo salvato fermo (nessun false esplicito scritto).
      setAutoRotateBackdropState(
        prev?.autoRotateBackdrop ?? false,
        prev?.autoRotateBackdrop != null,
      )
      setExcludedPosters(prev?.excludedPosters ?? [])
      setExcludedBackdrops(prev?.excludedBackdrops ?? [])
      // Backdrop preservato dal salvato in portrait (il payload ignora il
      // live unsaved): riallinea la selezione al salvato.
      if (prev?.backdropPath) {
        if (selectedBackdrop?.file_path !== prev.backdropPath) {
          setSelectedBackdrop({ file_path: prev.backdropPath, iso_639_1: null, vote_average: 0, width: 0, height: 0 })
        }
      } else if (selectedBackdrop && !prev?.backdropPath) {
        // Nessun backdrop salvato: la preview teneva un unsaved che il save
        // portrait non ha persistito — azzera per corrispondere al salvato.
        // (In portrait lo sfondo non è editabile: ogni valore live è unsaved.)
        setSelectedBackdrop(null)
      }
    }
    editorCtx.resetPerTitleVisuals(navigation.selectedLogo)
    setAccentColor(null)
    p.setAccentColorTop(null)
  }
  return ok
}
