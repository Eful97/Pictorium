"use client"

import { useCallback, useRef, useEffect } from "react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import type { Mapping, TMDBImage } from "@/lib/types"
import { selectBestLogo } from "@/lib/logo-selection"
import { resolveTitleLang, selectLandscapeBackdrop } from "@/lib/title-language"
import { isCustomPosterUrl } from "@/lib/utils"

/** Selezioni automatiche al cambio formato: sfondo in orizzontale, logo su base pulita. */
export function useShapeAutoSelect({ selectedMapping, selectedMappingKey, hasMapping }: {
  selectedMapping: Mapping | undefined
  selectedMappingKey: string | null
  hasMapping: boolean
}) {
  const previewPoster = usePSelector((v) => v.previewPoster)
  // Base portrait composta dal server (backdrop + logo): unica base verticale
  // senza titolo cotto oltre al clean. Guida l'auto-logo in portrait.
  const portraitBaseBackdropPath = usePSelector((v) => v.portraitBaseBackdropPath)
  const selectedLogo = usePSelector((v) => v.selectedLogo)
  const logos = usePSelector((v) => v.logos)
  const titleOrigLang = usePSelector((v) => v.titleOrigLang)
  const selectLogo = usePSelector((v) => v.selectLogo)
  const setSelectedLogo = usePSelector((v) => v.setSelectedLogo)
  const selectBackdrop = usePSelector((v) => v.selectBackdrop)
  const { lang } = useT()
  const ed = usePosterEditor()

  const titleLang = resolveTitleLang(lang, ed.defaultTitleLang)
  const backdropInitKeyRef = useRef<string | null>(null)
  const automaticBackdropRef = useRef<TMDBImage | null>(null)
  const recordBackdropPick = useCallback((img: TMDBImage, automatic = false) => {
    automaticBackdropRef.current = automatic ? img : null
  }, [])
  useEffect(() => {
    if (!selectedMappingKey) {
      backdropInitKeyRef.current = null
      return
    }
    if (ed.posterShape !== "landscape") {
      backdropInitKeyRef.current = null
      return
    }
    const initialized = backdropInitKeyRef.current === selectedMappingKey
    const canRefresh = !hasMapping && ed.selectedBackdrop !== null
      && ed.selectedBackdrop === automaticBackdropRef.current
    if (initialized && !canRefresh) return
    if (ed.selectedBackdrop && !canRefresh) {
      backdropInitKeyRef.current = selectedMappingKey
      return
    }
    // Saved landscape custom base: direct restore of the custom tile (never
    // the TMDB auto-pick, never the fallback backdropPath — the custom is the
    // effective base, like the renderer). Direct, not selectBackdrop (it would
    // reset the mapping/profile scale and offsets).
    const savedCustomBackdrop = selectedMapping?.customBackdropUrl && isCustomPosterUrl(selectedMapping.customBackdropUrl)
      ? selectedMapping.customBackdropUrl
      : null
    if (savedCustomBackdrop) {
      ed.setSelectedBackdrop({ file_path: savedCustomBackdrop, iso_639_1: null, vote_average: 0, width: 0, height: 0 })
      backdropInitKeyRef.current = selectedMappingKey
      return
    }
    // Mai riselezionare uno sfondo escluso: dopo l'esclusione dell'unico
    // sfondo l'autosave invia backdropPath:null e la selezione resta nulla.
    const excluded = new Set(ed.excludedBackdrops ?? [])
    if (selectedMapping?.backdropPath) {
      if (excluded.has(selectedMapping.backdropPath)) {
        backdropInitKeyRef.current = selectedMappingKey
        return
      }
      // Ripristino diretto (NON selectBackdrop: quello azzererebbe
      // backdropScale/offset già caricati dal mapping).
      const saved = ed.backdrops.find((b) => b.file_path === selectedMapping.backdropPath)
      ed.setSelectedBackdrop(saved ?? { file_path: selectedMapping.backdropPath, iso_639_1: selectedMapping.backdropLanguage ?? null, vote_average: 0, width: 0, height: 0 })
      backdropInitKeyRef.current = selectedMappingKey
      return
    }
    // A mapping saved explicitly in landscape without a backdrop is an
    // intentional "automatic TMDB backdrop" choice (see saveConfig:
    // landscape saves write null on clear, portrait saves preserve the
    // previous value). Keep it empty; legacy portrait/shapeless mappings
    // without a backdrop fall through to the first-visible auto-pick below.
    if (hasMapping && (selectedMapping?.posterShape ?? null) === "landscape") {
      backdropInitKeyRef.current = selectedMappingKey
      return
    }
    const next = selectLandscapeBackdrop(ed.backdrops.filter((b) => !excluded.has(b.file_path)), titleLang, titleOrigLang, ed.defaultDisableCleanBackdrops)
    if (canRefresh) backdropInitKeyRef.current = selectedMappingKey
    if (!next || next.file_path === ed.selectedBackdrop?.file_path) return
    // Keep a clean best-fit pick when the language changes. A printed title
    // follows the new language or source preference until picked by hand.
    if (canRefresh && next.iso_639_1 === null && ed.selectedBackdrop?.iso_639_1 === null) return
    recordBackdropPick(next, true)
    void selectBackdrop(next)
    backdropInitKeyRef.current = selectedMappingKey
  }, [ed.posterShape, ed.selectedBackdrop, hasMapping, selectedMapping, selectedMappingKey, ed.backdrops, ed.excludedBackdrops, ed.defaultDisableCleanBackdrops, titleLang, titleOrigLang, recordBackdropPick, selectBackdrop]) // eslint-disable-line react-hooks/exhaustive-deps -- dipendenze granulari intenzionali: `ed` intero rifarebbe scattare l'effetto a ogni tick editor

  const cleanPoster = previewPoster?.iso_639_1 === null
  const effectiveBackdrop = ed.selectedBackdrop ?? selectLandscapeBackdrop(ed.backdrops, titleLang, titleOrigLang, ed.defaultDisableCleanBackdrops)
  const backdropHasTitle = !!effectiveBackdrop?.iso_639_1

  // Landscape: senza logo seleziona in automatico il best logo (la base è
  // il backdrop, senza testo) — parità con l'apertura diretta in Orizzontale
  // (applyLoadedSelection, ramo defaultPosterShape landscape: stesso
  // selectBestLogo con lang + original_language). Il cambio formato
  // (handleShapeChange) non toccava mai il logo: da portrait senza clean
  // si restava senza logo fino a selezione manuale. Mai quando l'utente ha
  // rimosso il logo a mano (logoDisabled, con o senza mapping salvato) o
  // ne ha già uno.
  // Portrait: auto-selezione SOLO su una base pulita, cioè senza titolo già
  // cotto nell'immagine. Due basi lo sono: un poster clean (iso_639_1 null,
  // con clean abilitati) e la base automatica del server composta da backdrop
  // 2:3 + logo (ramo `previewBaseAuto`, esposto da `portraitBaseBackdropPath`).
  // Su un poster in lingua il titolo è nell'immagine: un logo sopra sarebbe un
  // doppio titolo, ed è il motivo per cui in verticale non c'è mai stata
  // auto-selezione. La scelta manuale resta sovrana: un logo già selezionato
  // (o una rimozione a mano) non viene mai scavalcato, e la rimozione manuale
  // non viene reintrodotta dopo (logoDisabled). Passando a un poster in lingua
  // `selectPoster` azzera già il logo in stato: qui non c'è nulla da togliere.
  useEffect(() => {
    const cleanBase = cleanPoster && !ed.defaultDisableCleanPosters
    const backdropBaseAuto = portraitBaseBackdropPath !== null
    const canAutoLogo = ed.posterShape === "landscape" ? !backdropHasTitle : cleanBase || backdropBaseAuto
    if (selectedLogo) {
      // Ritorno in Verticale su una base col titolo già cotto (poster in
      // lingua): il logo auto-installato per l'Orizzontale (dove la base è il
      // backdrop senza testo) non va ereditato, altrimenti è un doppio titolo
      // — lo stesso invariante del ramo auto sotto e del renderer. Solo gli
      // auto: una scelta manuale o un override salvato (provenienza false)
      // restano sovrani. Su una base verticale textless (poster clean, base
      // auto da backdrop) il logo auto resta: è legittimo anche in verticale.
      // Il ritiro è SOLO live: la provenienza auto resta marcata (true) così il
      // save non scambia questo ritiro per un "no logo" esplicito e conserva il
      // `logoPath` salvato (il salvataggio non vive qui).
      if (ed.logoAutoSelected && !canAutoLogo) {
        setSelectedLogo(null)
      }
      return
    }
    if (ed.logoDisabled) return
    if (logos.length === 0) return
    if (!canAutoLogo) return
    const autoLogo = selectBestLogo(logos, titleLang, titleOrigLang ?? undefined)
    if (!autoLogo) return
    void selectLogo(autoLogo, { auto: true })
  }, [ed.posterShape, ed.logoDisabled, ed.defaultDisableCleanPosters, ed.logoAutoSelected, cleanPoster, portraitBaseBackdropPath, selectedLogo, logos, backdropHasTitle, titleLang, titleOrigLang, selectLogo, setSelectedLogo])

  /** The title is opened again: its landscape image is chosen anew. */
  const resetBackdropInit = useCallback(() => {
    backdropInitKeyRef.current = null
    automaticBackdropRef.current = null
  }, [])

  return { cleanPoster, resetBackdropInit, recordBackdropPick }
}
