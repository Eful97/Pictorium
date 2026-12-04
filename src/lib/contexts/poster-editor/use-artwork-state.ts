"use client"

import { useState, useCallback } from "react"
import type { TMDBImage } from "@/lib/types"
import type { BadgeFont } from "@/lib/badge-styles"
import { TEXT_LOGO_DEFAULT_FONT } from "@/lib/text-logo"

/**
 * Per-title artwork state of the poster editor: logo placement (scale with
 * auto/explicit provenance, offsets, disabled flag, text-as-logo) and the
 * backdrop selection and transform. Local state only, never a default.
 */
export function useEditorArtworkState() {
  // ---- Logo state ----
  // logoScaleExplicit (correzione c1): false = auto (sentinel: preview
  // `scale=0`, save null, ricalcolato solo dagli auto-path), true = scelta
  // utente o default esplicito (congelato, mai toccato dal rank-effect).
  // Stato iniziale auto (75 = fallback aspect senza dimensioni, mai baked).
  // Scala e provenienza (explicit) si aggiornano sempre insieme: un solo stato.
  const [logoScaleState, setLogoScaleState] = useState({ scale: 75, explicit: false })
  const logoScale = logoScaleState.scale
  const logoScaleExplicit = logoScaleState.explicit
  const setLogoScale = useCallback(
    (v: number | ((prev: number) => number), opts?: { auto?: boolean }) => {
      const next = typeof v === "function" ? v(logoScale) : v
      setLogoScaleState({ scale: next, explicit: opts?.auto !== true })
    }, [logoScale])
  const [logoOffsetX, setLogoOffsetX] = useState(0)
  const [logoOffsetY, setLogoOffsetY] = useState(0)
  const [logoDisabled, setLogoDisabled] = useState(false)
  // Provenienza del logo (vedi `logoAutoSelected` nel contratto del context):
  // false di default = nessun logo installato da un ramo automatico.
  const [logoAutoSelected, setLogoAutoSelected] = useState(false)
  // Text-as-logo: testo digitato + font del bundle (enum badge). Vuoto =
  // nessun logo, cioè la resa storica dei titoli senza logo TMDB.
  const [logoText, setLogoText] = useState("")
  const [logoFont, setLogoFont] = useState<BadgeFont>(TEXT_LOGO_DEFAULT_FONT)

  // ---- Backdrop state ----
  const [backdrops, setBackdrops] = useState<TMDBImage[]>([])
  const [selectedBackdrop, setSelectedBackdrop] = useState<TMDBImage | null>(null)
  const [backdropScale, setBackdropScale] = useState(100)
  const [backdropOffsetX, setBackdropOffsetX] = useState(0)
  const [backdropOffsetY, setBackdropOffsetY] = useState(0)

  return {
    logoScale, logoScaleExplicit, setLogoScale, logoOffsetX, setLogoOffsetX, logoOffsetY, setLogoOffsetY,
    logoDisabled, setLogoDisabled, logoAutoSelected, setLogoAutoSelected, logoText, setLogoText, logoFont,
    setLogoFont, backdrops, setBackdrops, selectedBackdrop, setSelectedBackdrop, backdropScale,
    setBackdropScale, backdropOffsetX, setBackdropOffsetX, backdropOffsetY, setBackdropOffsetY,
  }
}
