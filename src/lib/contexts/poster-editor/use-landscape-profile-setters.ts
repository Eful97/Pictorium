"use client"

import { useCallback } from "react"
import type { LandscapeServerDefaults } from "@/lib/server-defaults"
import { independentLandscapeDefaults } from "@/lib/visual-presets"
import { materializeExtraTuning } from "@/lib/extra-materialize"
import type { EditorDefaults } from "./editor-defaults"

/** Landscape default profile: partial patch and per-shape reset. */
export function useLandscapeProfileSetters(defaults: EditorDefaults) {
  const { update } = defaults
  // Profilo default landscape: patch parziale (chiavi assenti = segui i flat),
  // reset = svuota (torna a seguire tutto). Passa da update → auto-persist +
  // sync server come gli altri default. Un edit classifica materializza prima
  // l'extra indipendente precedente (stesse regole dei flat); i sync che
  // ripristinano valori passano { materialize: false }.
  const setLandscape = useCallback(
    (patch: Partial<LandscapeServerDefaults>, opts?: { materialize?: boolean }) => {
      // Functional merge: back-to-back patches in one handler never clobber
      // each other on the stale `landscapeDefaults` closure.
      update((prev) => {
        // Rank-key PRESENCE (not value): group resets/dblclick send own keys
        // as undefined, but the effective rank still changes (profile cleared
        // falls back to flats), so the extra must freeze instead of dragging.
        const rankKeys = ["topBadgeScale", "topBadgeOffsetX", "topBadgeOffsetY"] as const
        const touchesRank = rankKeys.some((k) => k in patch)
        // Next effective rank AFTER this patch (explicit undefined = cleared
        // and falls back to flats), compared against the current effective.
        const nextEff = (
          key: (typeof rankKeys)[number],
          flat: number,
        ): number => ((key in patch ? patch[key] : prev.landscape[key]) ?? flat) as number
        const mat = opts?.materialize === false || !touchesRank ? null : materializeExtraTuning({
          rank: {
            scale: prev.landscape.topBadgeScale ?? prev.defaultTopBadgeScale,
            offsetX: prev.landscape.topBadgeOffsetX ?? prev.defaultTopBadgeOffsetX,
            offsetY: prev.landscape.topBadgeOffsetY ?? prev.defaultTopBadgeOffsetY,
          },
          nextRank: {
            scale: nextEff("topBadgeScale", prev.defaultTopBadgeScale),
            offsetX: nextEff("topBadgeOffsetX", prev.defaultTopBadgeOffsetX),
            offsetY: nextEff("topBadgeOffsetY", prev.defaultTopBadgeOffsetY),
          },
          extra: {
            scale: prev.landscape.extraBadgeScale,
            offsetX: prev.landscape.extraBadgeOffsetX,
            offsetY: prev.landscape.extraBadgeOffsetY,
          },
          fallbackExtra: {
            scale: prev.defaultExtraBadgeScale,
            offsetX: prev.defaultExtraBadgeOffsetX,
            offsetY: prev.defaultExtraBadgeOffsetY,
          },
        })
        return {
          landscape: {
            ...prev.landscape,
            ...(mat ? { extraBadgeScale: mat.scale, extraBadgeOffsetX: mat.offsetX, extraBadgeOffsetY: mat.offsetY } : null),
            ...patch,
          },
        }
      })
    }, [update])
  const resetLandscape = useCallback(
    () => {
      // Reset per-shape (task 3B1): indipendente e shape-appropriate, mai
      // clear-to-follow. Congela l'effettivo portrait corrente per ogni chiave
      // (stessi pixel del follow, poi scollegato), qualità ai canonici 0/0
      // landscape e trio età ai default originali OFF/IT/standard (un flat ON
      // non riattiva mai il landscape resettato). Singolo update atomico.
      update((prev) => ({
        landscape: independentLandscapeDefaults(
          prev as unknown as Record<string, unknown>,
        ),
      }))
    }, [update])
  return { setLandscape, resetLandscape }
}
