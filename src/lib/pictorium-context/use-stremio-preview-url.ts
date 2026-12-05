"use client"

import { useState, useEffect } from "react"
import type { Mapping } from "../types"
import { resolveEffectiveSeasonalTheme } from "../seasonal-theme"
import { http } from "../http"
import type { useNavigation } from "../useNavigation"
import type { PosterEditorCtx } from "../contexts/PosterEditorContext"
import type { LocalConfigTokenStatus } from "../useLocalConfigToken"

/**
 * Stremio preview mode: resolves the exact poster URL Stremio serves for the
 * open title (via /meta) while the toggle is on. A failure switches the mode
 * off instead of showing a stale artifact.
 */
export function useStremioPreviewUrl(editorCtx: PosterEditorCtx, {
  currentUserId, lang, localConfigToken, localConfigTokenStatus, mappingsMap, navigation, tmdbKey,
}: {
  currentUserId: string | null
  lang: string
  localConfigToken: string | null
  localConfigTokenStatus: LocalConfigTokenStatus
  mappingsMap: Map<string, Mapping>
  navigation: ReturnType<typeof useNavigation>
  tmdbKey: string
}) {
  const { seasonalTheme, posterShape } = editorCtx
  const [stremioPreview, setStremioPreview] = useState(false)
  const [stremioPreviewUrl, setStremioPreviewUrl] = useState<string | null>(null)
  // --- Preview URL ---
  // Modalità Stremio: risolve l'URL esatto servito a Stremio per il titolo
  // (meta → stesso builder dei cataloghi: mapping/auto, default, mv). Chiave
  // browser in query (come le altre preview autenticate) + namespace `u`:
  // se il server non risolve i metadati, si resta sull'editor senza rumore.
  useEffect(() => {
    if (!stremioPreview || !navigation.selected) { setStremioPreviewUrl(null); return }
    if (localConfigTokenStatus === "pending" || localConfigTokenStatus === "error") { setStremioPreviewUrl(null); return }
    const sel = navigation.selected
    const stype = sel.media_type === "movie" ? "movie" : "series"
    const params = new URLSearchParams()
    if (currentUserId) params.set("u", currentUserId)
    if (tmdbKey) params.set("api_key", tmdbKey)
    params.set("lang", lang)
    // Region di selezione (paese chart della lista di origine) vince sul
    // default globale: la modalità Stremio risolve lo stesso snapshot.
    params.set("region", navigation.listRegion ?? editorCtx.defaultRegion)
    if (localConfigToken) params.set("config", localConfigToken)
    // Contesto stagionale effimero della lista di origine
    // (navigation.seasonalTheme, whole-word dal nome lista): la scelta
    // per-titolo salvata vince sul contesto (esplicita segue il titolo,
    // `none` lo sopprime, assente = Automatico segue la lista) — stesso
    // renderer di Stremio (WYSIWYG). Assente = nessun parametro (URL legacy
    // byte-identici); il banner pulito resta senza tema nel builder
    // condiviso server-side.
    const stremioPreviewTheme = resolveEffectiveSeasonalTheme(
      seasonalTheme ?? null,
      navigation.seasonalTheme,
    )
    if (stremioPreviewTheme) params.set("theme", stremioPreviewTheme)
    // Il test segue il formato selezionato nell'editor (anche dual-format).
    params.set("shape", posterShape === "landscape" ? "landscape" : "poster")
    const qs = params.toString() ? `?${params.toString()}` : ""
    let live = true
    // no-store: /meta risponde `max-age=300` per Stremio, ma qui serve
    // l'URL fresco post-save (il `mv` cambia a ogni salvataggio).
    http<{ meta?: { poster?: string | null } }>(`/meta/${stype}/tmdb:${sel.id}${qs}`, { timeout: 15000, cache: "no-store" })
      .then((d) => { if (live) setStremioPreviewUrl(d?.meta?.poster || null) })
      // Fallimento = modalità non attiva (niente stato bugiardo): si torna
      // all'editor e il modale, se aperto, si chiude da solo.
      .catch(() => { if (live) { setStremioPreviewUrl(null); setStremioPreview(false) } })
    return () => { live = false }
    // mappingsMap: dopo un save il mapping (e il suo `mv`) cambia — l'URL va
    // ririsolta o il modale mostra l'artefatto pre-save (stale).
  }, [stremioPreview, navigation.selected, navigation.seasonalTheme, navigation.listRank, navigation.listRegion, seasonalTheme, posterShape, currentUserId, tmdbKey, mappingsMap, lang, editorCtx.defaultRegion, localConfigToken, localConfigTokenStatus])
  return { stremioPreview, setStremioPreview, stremioPreviewUrl }
}
