"use client"

import { useCallback } from "react"
import type { TMDBImage } from "./types"
import { titleOf, isCustomPosterUrl, splitCustomPosterSave } from "./utils"
import { isTvdbArtworkUrl } from "./tvdb-gallery-types"
import { buildCoverOnlyPayload } from "./cover-only-save"
import { adjustGradientForPosterChange } from "./gradient-presets"
import { logoEffectiveAutoScale, resolveLogoDisplayedRank } from "./logo-selection"
import { t } from "./i18n"
import { TEXT_LOGO_DEFAULT_FONT } from "./text-logo"
import { normalizeGenreName } from "./genre-normalize"
import { http, ApiError } from "./http"
import type { PosterSaveDeps, ThumbnailSettingsWrite } from "./poster-save/deps-types"
export type { SaveConfigOverrides, ThumbnailSettingsWrite } from "./poster-save/deps-types"
import { saveSuccessToastPosition, toastTimer } from "./poster-save/toast-position"
import { useSaveConfig } from "./poster-save/use-save-config"

export function usePosterSave(deps: PosterSaveDeps) {
  const {
    selected, previewPoster, selectedLogo, setSelectedLogo, setLogoAutoSelected, logoAutoSelected, setPreviewPoster, setPreviewId,
    posters, metaInfo, trendRank, mdblistAnimeList, mappingsMap, loadMappings, logoScale, logoOffsetX,
    logoOffsetY, selectedBackdrop, setSelectedBackdrop, setBackdropScale, setBackdropOffsetX, setBackdropOffsetY, rankingBadges, blurFade,
    landscapeBlur, setLandscapeBlur, defaultLogoScale, defaultLogoOffsetX, defaultLogoOffsetY, landscapeDefaults, gradientHeight, setGradientHeight,
    setBlurFade, logoDisabled, setLogoDisabled, logoText, logoFont, setLogoText, setLogoFont, setLogoScale,
    setLogoOffsetX, setLogoOffsetY, lang, episodeGroupId, posterShape, posterLayout, posterFreshScope, posterLayoutOthers
  } = deps

  const selectPoster = useCallback(async (image: TMDBImage) => {
    if (!selected) return
    // Il cambio artwork ricalibra altezza/fade solo da stato pristine
    // (default di tipo del poster precedente): preset Colore e tweak manuali
    // sopravvivono alla scelta di un altro poster. In landscape si ricalibra
    // il profilo Orizzontale (quello visibile in preview), in portrait i flat.
    const isLand = posterShape === "landscape"
    // Logo manuale su non-clean: scegliendo un DIVERSO poster non-clean in
    // portrait si azzera il logo in stato (solo locale, mai PUT, mai
    // logoDisabled) così non si trascina l'auto dal clean; l'utente può poi
    // applicarlo manualmente. Stesso poster ricliccato = nessun reset.
    // Landscape invariato (auto-effect dedicato).
    if (!isLand && image.file_path !== previewPoster?.file_path && image.iso_639_1 !== null) {
      setSelectedLogo(null)
      setLogoAutoSelected?.(false)
    }
    const adj = adjustGradientForPosterChange(
      isLand ? { gradientHeight: landscapeBlur.gradientHeight, blurFade: landscapeBlur.blurFade } : { gradientHeight, blurFade },
      previewPoster,
      image,
    )
    setPreviewPoster(image)
    if (adj) {
      if (isLand) setLandscapeBlur({ gradientHeight: adj.gradientHeight, blurFade: adj.blurFade })
      else {
        setGradientHeight(adj.gradientHeight)
        setBlurFade(adj.blurFade)
      }
    }
    setPreviewId(`${selected.media_type}:${selected.id}`)
  }, [selected, previewPoster, gradientHeight, blurFade, posterShape, landscapeBlur, setLandscapeBlur, setSelectedLogo]) // eslint-disable-line react-hooks/exhaustive-deps -- setter refs are stable

  const selectLogo = useCallback(async (logo: TMDBImage, opts?: { auto?: boolean }) => {
    setSelectedLogo(logo)
    setLogoDisabled(false)
    // Provenienza: i rami automatici passano `auto` per essere distinguibili
    // da una scelta manuale (il cambio formato ritira solo gli auto quando la
    // base verticale ha già il titolo cotto).
    setLogoAutoSelected?.(opts?.auto === true)
    // Scala/offset logo: default globali per formato (espliciti, anche 75) >
    // auto EFFETTIVO (correzione c1: Fresh effettivo = 100, fallback Standard
    // = aspect — mai 100 baked sui no-rank). Default → esplicito; puro auto →
    // provenance auto (preview sentinel, save null, rank-effect lo riallinea).
    // Senza default si resta sullo storico (auto + 0), mai regressioni;
    // espliciti salvati altrove invariati.
    const landLogo = posterShape === "landscape" ? landscapeDefaults : undefined
    const shapeDefault = landLogo?.logoScale ?? defaultLogoScale ?? null
    if (shapeDefault != null) {
      setLogoScale(shapeDefault)
    } else {
      const animeRank = mdblistAnimeList?.find((a) => a.id === selected?.id)?.rank ?? null
      const displayed = resolveLogoDisplayedRank({ trendRank, animeRank, rankingEnabled: rankingBadges })
      setLogoScale(
        logoEffectiveAutoScale(logo, { posterLayout, posterFreshScope, posterLayoutOthers, displayedRank: displayed }),
        { auto: true },
      )
    }
    setLogoOffsetX(landLogo?.logoOffsetX ?? defaultLogoOffsetX ?? 0)
    setLogoOffsetY(landLogo?.logoOffsetY ?? defaultLogoOffsetY ?? 0)
    if (!previewPoster && selected) {
      const existing = mappingsMap.get(`${selected.media_type}:${selected.id}`)
      if (existing) {
        // Base custom salvata: la preview deve partire dal tile custom (non
        // dal riferimento TMDB), altrimenti highlight e preview divergono.
        const customFile = existing.customPosterUrl && isCustomPosterUrl(existing.customPosterUrl)
          ? existing.customPosterUrl
          : null
        const filePath = customFile ?? existing.posterPath
        // Saved TVDB base reuses the stored mapping language (no new schema):
        // a with-text portrait restages honestly non-clean so save/reopen
        // never overlay an auto logo on baked-in text. Legacy-ambiguous
        // (null) and generic custom URLs keep the historical null.
        const stagedLang = customFile
          ? (isTvdbArtworkUrl(customFile) ? (existing.language ?? null) : null)
          : existing.language
        setPreviewPoster({ file_path: filePath, iso_639_1: stagedLang, vote_average: 0, width: 0, height: 0 })
      } else if (posters.length > 0) {
        setPreviewPoster(posters[0])
      }
    }
    if (selected) setPreviewId(`${selected.media_type}:${selected.id}`)
  }, [selected, previewPoster, mappingsMap, posters, posterShape, posterLayout, posterFreshScope, posterLayoutOthers, landscapeDefaults, defaultLogoScale, defaultLogoOffsetX, defaultLogoOffsetY, trendRank, mdblistAnimeList, rankingBadges]) // eslint-disable-line react-hooks/exhaustive-deps -- setter refs are stable

  const removeLogo = useCallback(async () => {
    if (!selected) return
    const key = `${selected.media_type}:${selected.id}`
    const existing = mappingsMap.get(key)
    if (!existing) {
      // Nessun mapping salvato: rimozione solo locale (niente PUT).
      setSelectedLogo(null)
      setLogoAutoSelected?.(false)
      setLogoDisabled(true)
      // Anche il wordmark è un logo: rimuoverlo lo svuota (nessuna traccia
      // nascosta che rispunti riattivando i loghi).
      setLogoText?.("")
      setLogoFont?.(TEXT_LOGO_DEFAULT_FONT)
      if (selected) setPreviewId(`${selected.media_type}:${selected.id}`)
      return
    }
    const logoPrecedente = selectedLogo
    // Stesso split del save: mai un URL custom dentro posterPath (il render lo
    // usa come fallback TMDB). Il custom salvato resta intatto (non nel body).
    const logoSplit = splitCustomPosterSave(
      previewPoster?.file_path || selected.poster_path || "",
      selected.poster_path,
    )
    try {
      await http(`/api/mappings/${key}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tmdbId: selected.id, mediaType: selected.media_type, title: titleOf(selected),
          // Portrait flat logo identity: cleared only when the removal happens
          // in the portrait shape. In landscape the flat belongs to the other
          // shape and must stay verbatim (PUT merge: absent = preserved).
          posterPath: logoSplit.posterPath,
          ...(posterShape === "landscape" ? {} : { logoPath: null }),
          originalPosterPath: selected.poster_path, language: previewPoster?.iso_639_1 || null,
          logoScale, logoOffsetX, logoOffsetY,
          genreName: normalizeGenreName(metaInfo.genres[0]?.name, lang) || null,
          voteAverage: metaInfo.voteAverage || null,
          trendRank: trendRank ?? null,
          ...(posterShape === "landscape" ? {} : {
            logoDisabled: true,
            // Il wordmark salvato è logo: "rimuovi logo" lo azzera davvero
            // (PUT merge: presente-null = clear esplicito).
            logoText: null,
            logoFont: null,
          }),
          // Logo identity per-shape: removing in the landscape shape clears
          // the landscape profile too. PUT is a shallow merge, so the whole
          // existing profile travels back verbatim with only the logo keys
          // cleared.
          ...(posterShape === "landscape"
            ? { landscape: { ...(existing.landscape ?? {}), logoDisabled: true, logoPath: null, logoText: null, logoFont: null } }
            : {}),
        }),
      })
      setSelectedLogo(null)
      setLogoAutoSelected?.(false)
      setLogoText?.("")
      setLogoFont?.(TEXT_LOGO_DEFAULT_FONT)
      import("sonner").then(({ toast }) => toast(t("ui.logoRemoved")))
      loadMappings()
      if (selected) setPreviewId(`${selected.media_type}:${selected.id}`)
    } catch (e) {
      console.error("[pictorium] Remove logo failed:", e)
      // M17: rollback dello stato se il PUT non va a buon fine
      if (logoPrecedente) setSelectedLogo(logoPrecedente)
      import("sonner").then(({ toast }) => toast(t("ui.saveError")))
    }
  }, [selected, selectedLogo, previewPoster, logoScale, logoOffsetX, logoOffsetY, metaInfo, trendRank, mappingsMap, loadMappings, posterShape]) // eslint-disable-line react-hooks/exhaustive-deps -- setter refs are stable

  const selectBackdrop = useCallback((img: TMDBImage) => {
    setSelectedBackdrop(img)
    setBackdropScale(100)
    setBackdropOffsetX(0)
    setBackdropOffsetY(0)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- setter refs are stable

  const removeBackdrop = useCallback(() => {
    setSelectedBackdrop(null)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- setter refs are stable

  const saveConfig = useSaveConfig(deps)

  /**
   * Cover-only save ("Salva solo poster" / "Save poster only"): persists
   * the cover image + logo identity plus non-visual title metadata
   * (see buildCoverOnlyPayload — genreName/voteAverage deliberately carried
   * as legacy mapped metadata so the mapped render branch keeps Genre/Rating
   * badges) via
   * full-replace POST — never PUT, whose merge would preserve previously
   * frozen styling instead of clearing it. Everything else follows the
   * global defaults after save. Exclusion autosaves keep using saveConfig
   * (full-save, unchanged).
   */
  const saveCoverOnly = useCallback(async () => {
    if (!selected) return
    const key = `${selected.media_type}:${selected.id}`
    const body = buildCoverOnlyPayload({
      selected,
      previewPoster,
      selectedBackdrop,
      selectedLogo,
      logoDisabled,
      logoAutoSelected,
      logoText,
      logoFont,
      prevMapping: mappingsMap.get(key) ?? null,
      metaInfo,
      lang,
      episodeGroupId,
      posterShape,
    })
    if (!body) return
    try {
      await http("/api/mappings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      setPreviewId(`${selected.media_type}:${selected.id}`)
      // Same desktop override as the full save; top-center inherited below lg. Errors unchanged.
      const coverSuccessPosition = saveSuccessToastPosition()
      import("sonner").then(({ toast }) => toast.success(t("ui.saveSuccess"), {
        ...toastTimer(2500),
        ...(coverSuccessPosition ? { position: coverSuccessPosition } : {}),
      }))
      await loadMappings()
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        import("sonner").then(({ toast }) => toast.error(t("ui.clearCacheUnauthorized")))
      } else {
        import("sonner").then(({ toast }) => toast.error(t("ui.saveError")))
      }
      return false
    }
  }, [selected, previewPoster, selectedLogo, logoDisabled, logoAutoSelected, logoText, logoFont, selectedBackdrop, mappingsMap, metaInfo, lang, episodeGroupId, posterShape, loadMappings]) // eslint-disable-line react-hooks/exhaustive-deps -- setter refs are stable

  /**
   * Thumbnail-only save ("Save thumbnails" in the episode studio / rotation
   * toggle in the Miniature zone): PATCHes just `episodeThumbnailStills` and
   * `thumbnailRotation`. Never touches poster fields, `updatedAt`/`mv`, clean
   * rotation state or poster caches. A missing mapping (new title) creates a
   * settings-only record (`posterPath: ""`), never a full save.
   */
  const saveThumbnailSettings = useCallback(async (settings: ThumbnailSettingsWrite): Promise<boolean> => {
    if (!selected) return false
    const body: Record<string, unknown> = {}
    if (settings.episodeThumbnailStills !== undefined) body.episodeThumbnailStills = settings.episodeThumbnailStills
    if (settings.thumbnailRotation !== undefined) body.thumbnailRotation = settings.thumbnailRotation
    if (Object.keys(body).length === 0) return true
    try {
      await http(`/api/mappings/${selected.media_type}:${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      await loadMappings()
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        // No record yet: create a settings-only one. A full save here would
        // freeze an auto poster the user never chose.
        const stills = settings.episodeThumbnailStills
        const rotation = settings.thumbnailRotation
        if (!Object.keys(stills ?? {}).length && typeof rotation !== "boolean") return true
        try {
          await http("/api/mappings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tmdbId: selected.id,
              mediaType: selected.media_type,
              title: selected.name || selected.title || String(selected.id),
              posterPath: "",
              episodeThumbnailStills: stills ?? undefined,
              thumbnailRotation: rotation ?? undefined,
            }),
          })
          await loadMappings()
          return true
        } catch {
          import("sonner").then(({ toast }) => toast.error(t("ui.saveError")))
          return false
        }
      }
      import("sonner").then(({ toast }) => toast.error(t("ui.saveError")))
      return false
    }
  }, [selected, loadMappings])

  return { selectPoster, selectLogo, removeLogo, selectBackdrop, removeBackdrop, saveConfig, saveCoverOnly, saveThumbnailSettings }
}
