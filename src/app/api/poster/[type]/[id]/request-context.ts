// Contesto della richiesta (fase B della poster route): mapping del titolo e
// server defaults (in parallelo), automazioni globali, regione, lingua e
// qualità canoniche, forma canvas anticipata e rotazione automatica 24h.
// Nessuna rete oltre allo storage. Corpo spostato da route.ts invariato.

import type { NextRequest } from "next/server"
import { isPosterMapping, type Mapping } from "@/lib/types"
import { getById } from "@/lib/store"
import { getServerDefaultsForUser, getServerDefaultsChecked, effectiveDefaultsForShape, type ServerDefaults } from "@/lib/server-defaults"
import { getRegionDef, normalizeRegion, parseRegion, defaultRegionForLang, pickSavedUiLang, type RegionDef } from "@/lib/regions"
import { parseTitleLang, resolveArtworkLocale, resolveTitleLang } from "@/lib/title-language"
import { getEffectiveRotationState, tryRotatePoster, getEffectiveBackdropRotationState, tryRotateBackdrop } from "@/lib/poster-rotation"
import { canonicalPosterLang, canonicalPosterQuality } from "@/lib/poster-params-hardening"
import { resolvePosterShape } from "@/lib/poster-config"
import { createLogger } from "@/lib/logger"
import { isCustomPosterUrl } from "@/lib/utils"
import type { PosterAdmission } from "./admission"

// Same logger name as the route: log lines keep their tag.
const log = createLogger("poster")

/** Valori di base della richiesta letti da tutte le fasi successive. */
export interface PosterRequestContext {
  /** Mapping salvato del titolo, già ruotato dall'auto-rotate 24h. */
  mapping: Mapping | null
  sd: ServerDefaults
  portraitBackdropFallback: boolean
  autoWordmarkEnabled: boolean
  canonicalQuality: string | null
  canonicalLang: string | null
  /** Explicit `?tlang=` (canonical); null = the saved choice applies. */
  canonicalTitleLang: string | null
  /** Language of the title artwork: `?tlang=` > token > defaults > poster language. */
  titleLang: string
  /** Title language with its country, to order TMDB artwork. */
  artworkLocale: string
  posterRegion: RegionDef
  rotationSelectedLang: string
  earlyLandscape: boolean
  earlyEffSd: ServerDefaults
  isRotating: boolean
}

export async function loadPosterRequestContext(
  req: NextRequest,
  admission: Pick<PosterAdmission, "mediaType" | "tmdbId" | "scopedUser" | "configOverride">,
): Promise<PosterRequestContext> {
  const { mediaType, tmdbId, scopedUser, configOverride } = admission
  // (`scopedUser` già risolto sopra: serve anche al ramo tt e alle chiavi.)
  // Le due letture sono indipendenti (mapping per titolo vs defaults di
  // spazio): partono insieme invece di sommare due attese seriali. Lettura
  // revisionata via epoch: dopo un save su un'altra istanza, l'epoch avanzata
  // invalida i default in memoria (finestra residua = 500ms di cache lettura
  // epoch, mai i 5min del TTL defaults).
  const [mappingRow, sdRow] = await Promise.all([
    getById(mediaType, tmdbId, scopedUser),
    scopedUser ? getServerDefaultsForUser(scopedUser) : getServerDefaultsChecked(),
  ])
  let mapping = isPosterMapping(mappingRow) ? mappingRow : null
  const sd = sdRow
  // Automazioni globali (solo default/space, mai per-titolo o per-forma):
  // catena config token > server defaults > ON. La chiave assente significa ON,
  // quindi spazi esistenti e vecchi config token restano byte-identici.
  const portraitBackdropFallback = configOverride?.portraitBackdropFallback ?? sd.portraitBackdropFallback ?? true
  const autoWordmarkEnabled = configOverride?.autoWordmark ?? sd.autoWordmark ?? true
  const qRegion = parseRegion(req.nextUrl.searchParams.get("region") ?? req.nextUrl.searchParams.get("country"))
  const configRegion = parseRegion(configOverride?.region)
  // `quality`/`lang` canonical values: the SAME value feeds the cache key
  // (synced into `hardenedParams` below) and every read in the render, so a
  // garbage value can neither mint a distinct entry nor repaint the canonical
  // one. Non-canonical = absent = the pre-existing fallback chain.
  const canonicalQuality = canonicalPosterQuality(req.nextUrl.searchParams.get("quality"))
  // `?lang=` > saved UI language (token > defaults) > region language.
  // Follow-space URLs (Nuvio) carry no `lang=`: without the saved language a
  // UI language with no national chart (vi) fell back to en.
  // `mapping.language` is the language of the saved ARTWORK, never the user's:
  // it must not decide labels, metadata or country.
  const explicitLang = canonicalPosterLang(req.nextUrl.searchParams.get("lang"))
  const canonicalLang = explicitLang || pickSavedUiLang(configOverride?.lang, sd.lang)
  // The saved language never moves the chart region (that stays query > token >
  // defaults); only an explicit `?lang=` can.
  const langRegion = explicitLang ? (parseRegion(explicitLang) ?? defaultRegionForLang(explicitLang)) : null
  const posterRegion = getRegionDef(qRegion ?? configRegion ?? langRegion ?? normalizeRegion(sd.region))
  const canonicalTitleLang = parseTitleLang(req.nextUrl.searchParams.get("tlang"))
  const titleLang = resolveTitleLang(canonicalLang || posterRegion.lang2, canonicalTitleLang, configOverride?.titleLang, sd.titleLang)
  const artworkLocale = resolveArtworkLocale(canonicalLang || posterRegion.lang2, canonicalTitleLang, configOverride?.titleLang, sd.titleLang)
  // "My language" for the portrait 24h rotation: the title language, i.e. the
  // SAME canonical chain the render/UI use (`?lang=` > saved UI language >
  // region language) unless a title language is chosen. Only filters the
  // opted-in non-clean rotation posters; the clean pool is language-independent.
  const rotationSelectedLang = titleLang

  // Formato canvas PRIMA della rotazione: in landscape ruota il backdrop
  // (cleanBackdrops), in portrait il poster (cleanPosters). Stessa catena
  // query > mapping > config > defaults usata dal render.
  const earlyLandscape = resolvePosterShape(req.nextUrl.searchParams, mapping, configOverride, sd) === "landscape"
  // Effective defaults for the requested shape: the pre-render flags below
  // (customRatings, separate, badgeQuality, preRelease, formats) follow the
  // landscape profile like the render does, not the flats.
  const earlyEffSd = effectiveDefaultsForShape(sd, earlyLandscape ? "landscape" : "poster")

  // Auto-rotate 24h: sfondi landscape o poster verticali a seconda del formato.
  // Una base custom valida per il formato richiesto è già la scelta esplicita:
  // niente rotazione (il pool salvato resta, l'altro formato continua a ruotare).
  let isRotating = false
  const hasCustomBase = earlyLandscape
    ? isCustomPosterUrl(mapping?.customBackdropUrl)
    : isCustomPosterUrl(mapping?.customPosterUrl)
  if (mapping && !hasCustomBase) {
    try {
      if (earlyLandscape) {
        // Saved titles rotate only with an explicit per-title ON.
        const backdropState = getEffectiveBackdropRotationState(mapping)
        isRotating = backdropState.isRotating
        const rotated = await tryRotateBackdrop(mapping, backdropState, scopedUser)
        if (rotated) mapping = rotated
      } else {
        const posterState = getEffectiveRotationState(mapping, rotationSelectedLang)
        isRotating = posterState.isRotating
        const rotated = await tryRotatePoster(mapping, posterState, scopedUser, rotationSelectedLang)
        if (rotated) mapping = rotated
      }
    } catch (error) {
      log.warn("Auto-rotate failed", { error: error instanceof Error ? error.message : String(error) })
    }
  }

  return {
    mapping, sd, portraitBackdropFallback, autoWordmarkEnabled, canonicalQuality, canonicalLang,
    canonicalTitleLang, titleLang, artworkLocale, posterRegion, rotationSelectedLang, earlyLandscape, earlyEffSd, isRotating,
  }
}
