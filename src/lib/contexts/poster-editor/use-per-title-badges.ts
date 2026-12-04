"use client"

import { useState, useCallback } from "react"
import type { AgeBadgeStyle, AwardBadgeMode } from "@/lib/badge-styles"
import { DEFAULT_AGE_BADGE_STYLE, DEFAULT_AWARD_BADGE_MODE, isAgeBadgeStyle, isAwardBadgeMode } from "@/lib/badge-styles"
import { DEFAULT_AGE_COUNTRY, normalizeCertificationCountry } from "@/lib/certification"
import { normalizeSeasonalThemeChoice, type SeasonalThemeChoice } from "@/lib/seasonal-theme"

/**
 * Per-title badge choices that live only in the editor (never in persisted
 * defaults): custom badge, age badge trio, award mode and seasonal frame.
 * Setters validate fail-closed like the server.
 */
export function useEditorPerTitleBadges() {
  // ---- Custom badge ----
  const [customBadge, setCustomBadge] = useState<string | null>(null)

  // Badge età per-titolo (stesso pattern dei visuali un tempo condivisi
  // sopra: stato live per-titolo, mai nei default persistiti — i default
  // restano i `defaultAge*`, con legacy alias bare `ageBadge*` intatti).
  // Iniziali = resa storica (l'apertura titolo li riallinea sempre a
  // mapping-effettivo > default di forma, mai colori/valori stantii).
  const [ageBadge, setAgeBadgeState] = useState<boolean>(false)
  const [ageCountry, setAgeCountryState] = useState<string>(DEFAULT_AGE_COUNTRY)
  const [ageBadgeStyle, setAgeBadgeStyleState] = useState<AgeBadgeStyle>(DEFAULT_AGE_BADGE_STYLE)
  // Modalità premi per-titolo (default "badge" = resa storica): stato live
  // dedicato, riallineato all'apertura titolo come l'età sopra.
  const [awardBadgeStyle, setAwardBadgeStyleState] = useState<AwardBadgeMode>(DEFAULT_AWARD_BADGE_MODE)
  // Cornice stagionale per-titolo: stato live dedicato (come l'età sopra),
  // null = Automatico (segue la lista di origine). Iniziale = Automatico
  // (l'apertura titolo lo riallinea sempre al mapping salvato, mai valori
  // stantii del titolo precedente).
  const [seasonalTheme, setSeasonalThemeState] = useState<SeasonalThemeChoice | null>(null)
  // Badge età per-titolo: stato live dedicato (vedi sopra), mai `update()`
  // sui default. Paese/stile validati fail-closed come il server (mai
  // GLOBAL/spazzatura nel live — il render li normalizza comunque).
  const setAgeBadge = useCallback(
    (v: boolean | ((prev: boolean) => boolean)) => {
      setAgeBadgeState((prev) => (typeof v === "function" ? v(prev) : v))
    }, [])
  const setAgeCountry = useCallback(
    (v: string | ((prev: string) => string)) => {
      setAgeCountryState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return normalizeCertificationCountry(next) ?? DEFAULT_AGE_COUNTRY
      })
    }, [])
  const setAgeBadgeStyle = useCallback(
    (v: AgeBadgeStyle | ((prev: AgeBadgeStyle) => AgeBadgeStyle)) => {
      setAgeBadgeStyleState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return isAgeBadgeStyle(next) ? next : DEFAULT_AGE_BADGE_STYLE
      })
    }, [])
  const setAwardBadgeStyle = useCallback(
    (v: AwardBadgeMode | ((prev: AwardBadgeMode) => AwardBadgeMode)) => {
      setAwardBadgeStyleState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return isAwardBadgeMode(next) ? next : DEFAULT_AWARD_BADGE_MODE
      })
    }, [])
  // Cornice stagionale per-titolo: stato live dedicato (mai `update()` sui
  // default — non esiste un default globale). Null = Automatico (segue la
  // lista); valori non validi normalizzati ad Automatico (fail-closed come
  // il server, mai spazzatura nel live).
  const setSeasonalTheme = useCallback(
    (v: SeasonalThemeChoice | null | ((prev: SeasonalThemeChoice | null) => SeasonalThemeChoice | null)) => {
      setSeasonalThemeState((prev) => {
        const next = typeof v === "function" ? v(prev) : v
        return normalizeSeasonalThemeChoice(next)
      })
    }, [])
  return {
    customBadge, setCustomBadge, ageBadge, ageCountry, ageBadgeStyle, awardBadgeStyle, seasonalTheme,
    setAgeBadge, setAgeCountry, setAgeBadgeStyle, setAwardBadgeStyle, setSeasonalTheme,
  }
}
