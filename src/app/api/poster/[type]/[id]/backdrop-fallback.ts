import { cropBackdropToPortrait, landscapeBackdropUrl } from "@/lib/image-utils"
import { fetchImg } from "@/lib/poster-render-helpers"
import { recordBackdropCropRescue } from "@/lib/poster-runtime-cache"
import { getDetails, getImages } from "@/lib/tmdb"
import { posterImageLanguages, selectLandscapeBackdrop } from "@/lib/title-language"
import { resolveAutoWordmark } from "@/lib/text-logo"
import { effectiveMappingForShape } from "@/lib/types"
import { getTMDBSessionCache, setTMDBSessionCache } from "@/lib/tmdb-session-cache"
import { POSTER_TMDB_TIMEOUT_MS } from "./constants"
import type { PosterArtwork } from "./sources"
import type { SourceResolutionContext } from "./resolve-sources"

type Ctx = Pick<SourceResolutionContext, "mediaType" | "tmdbId" | "mapping" | "effTmdbKey" | "canonicalLang" | "posterRegion" | "isLandscape" | "renderAbort" | "queryBackdrop" | "sd" | "configOverride" | "titleLang" | "autoWordmarkEnabled" | "queryPoster">

export async function resolveLandscapeBackdropFallback(ctx: Ctx, neutralSample: boolean, artwork: PosterArtwork): Promise<void> {
  const { mediaType, tmdbId, mapping, effTmdbKey, canonicalLang, posterRegion, isLandscape, renderAbort, queryBackdrop } = ctx
  // Landscape senza backdrop esplicito (query `backdrop` o mapping): i rami
  // query/mapping non toccano TMDB, ma la base 16:9 richiede uno sfondo —
  // scegli la stessa base clean/in lingua del ramo automatico.
  // Solo ramo landscape: il portrait non ne ha bisogno. Su errore resta null
  // e il blocco landscape sotto risponde 404 onesto.
  if (isLandscape && !neutralSample && !queryBackdrop && !mapping?.backdropPath && !artwork.autoBackdropPath) {
    try {
      const fbApiKey = effTmdbKey
      const fbLang = canonicalLang || posterRegion.lang2
      const cached = getTMDBSessionCache(mediaType, tmdbId, fbLang)
      let fbDetails = cached?.details
      if (!fbDetails) {
        fbDetails = await getDetails(mediaType, tmdbId, fbLang, fbApiKey, renderAbort.signal, POSTER_TMDB_TIMEOUT_MS)
        const prev = getTMDBSessionCache(mediaType, tmdbId, fbLang)
        setTMDBSessionCache(mediaType, tmdbId, fbLang, { ...prev ?? undefined, details: fbDetails })
      }
      const preferPrinted = ctx.configOverride?.disableCleanBackdrops ?? ctx.sd.disableCleanBackdrops ?? false
      const languages = new Set(posterImageLanguages(fbLang, ctx.titleLang).split(","))
      const originalLang = fbDetails?.original_language
      if (originalLang) languages.add(originalLang)
      const fbImages = cached?.images && cached.titleLang === ctx.titleLang
        && (!originalLang || originalLang === fbLang || originalLang === ctx.titleLang || originalLang === "en" || cached.includesOriginalLang)
        ? cached.images
        : await getImages(mediaType, tmdbId, [...languages].join(","), fbApiKey, renderAbort.signal, POSTER_TMDB_TIMEOUT_MS).catch(() => null)
      const backdrop = selectLandscapeBackdrop(fbImages?.backdrops ?? [], ctx.titleLang, originalLang, preferPrinted)
      artwork.autoBackdropPath = backdrop?.file_path ?? fbDetails?.backdrop_path ?? null
      if (artwork.autoBackdropPath && !backdrop?.iso_639_1 && mapping && !ctx.queryPoster
        && !mapping.customBackdropUrl && !artwork.logoPath && !artwork.textLogo) {
        const wordmark = resolveAutoWordmark({
          enabled: ctx.autoWordmarkEnabled,
          title: mapping.title,
          hasImageLogo: false,
          hasTypedText: false,
          logoDisabled: effectiveMappingForShape(mapping, "landscape")?.logoDisabled ?? false,
          baseIsTextless: true,
        })
        if (wordmark) {
          artwork.textLogo = wordmark
          artwork.textLogoAuto = true
        }
      }
    } catch {
      artwork.autoBackdropPath = null
    }
  }
}

// Due funzioni separate di proposito: `deadlineFired` va letto DOPO gli await
// del fallback landscape, quindi il chiamante lo passa a questa seconda chiamata.
export async function rescuePosterFromBackdrop(ctx: Ctx, deadlineFired: boolean, artwork: PosterArtwork): Promise<void> {
  const { mapping, renderAbort, queryBackdrop } = ctx
  // B2: fallback backdrop-crop — SOLO sostituzione del 404, mai su poster
  // esistenti. Senza poster TMDB utilizzabile ma con un backdrop (query >
  // mapping > automatico), la base diventa il cover-crop 2:3 del backdrop
  // invece di 404. Vale per entrambi i canvas (in landscape la base coperta
  // dal backdrop full-bleed alimenta comunque pillarbox e cache image-level,
  // namespaced per path come le altre sorgenti). Deadline/fetch falliti
  // restano 503/404: niente crop su dati degradati.
  if (!artwork.posterPath && !deadlineFired && !artwork.autoFetchFailed) {
    const cropSrc = queryBackdrop || mapping?.backdropPath || artwork.autoBackdropPath || artwork.backdropPath
    if (cropSrc) {
      try {
        const cropBase = await fetchImg(landscapeBackdropUrl(cropSrc), renderAbort.signal).catch(() => null)
        if (cropBase) {
          artwork.posterPathBuffer = await cropBackdropToPortrait(cropBase)
          artwork.posterPath = cropSrc
          recordBackdropCropRescue()
        }
      } catch {
        // Fallthrough al 404/503 sotto.
      }
    }
  }
}
