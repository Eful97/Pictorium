import type { Mapping } from "../types"
import { isExtraFollowRank } from "../badge-styles"
import type { LandscapeServerDefaults } from "../server-defaults"
import { MAPPING_SHAPE_LAND_KEYS, isLandscapeKeyPresent, mappingShapeChainEffective, snapshotMissingMappingLandscape } from "../visual-presets"

export function computeStyleBackfill(isLandscapeMode: boolean, prevMapping: Mapping | null, styleLive: Record<string, unknown>, flatDefaultsChain: Record<string, unknown>, landscapeDefaults: LandscapeServerDefaults | null, landscapeStash: Record<string, unknown> | null) {
    // Backfill portrait-save: for keys the edit moves away from the saved flat,
    // the landscape profile freezes the PRE-EDIT value (never the new flat),
    // so a portrait edit cannot move the landscape look. Only missing profile
    // keys (owned keys are never rebased); arrays cloned; inherit-null via the
    // shared snapshot helper. For inherit-null/absent saved flats the other
    // shape rendered the CHAIN (defaults), not the flat: freeze the
    // chain-effective value — but only when the edit actually moves it,
    // keeping the profile sparse otherwise. Unknown provenance (no defaults
    // passed: tests/legacy callers) keeps the legacy factory/skip fallback,
    // byte-identical to the pre-correction boundary. New mappings: no saved
    // flat to preserve, but an unvisited landscape would otherwise inherit the
    // new portrait flat and shadow the landscape defaults — so freeze the
    // CHAIN-effective look (landscape-defaults profile > flat default >
    // factory, never the edited live) for keys where it differs from the new
    // flat; staged landscape edits still win below.
    const prevFlatForBackfill: Record<string, unknown> = {}
    if (!isLandscapeMode && prevMapping) {
      const prevRec = prevMapping as unknown as Record<string, unknown>
      const prevLand = (prevMapping?.landscape ?? {}) as Record<string, unknown>
      for (const k of MAPPING_SHAPE_LAND_KEYS) {
        if (isLandscapeKeyPresent(prevLand, k)) continue
        const live = styleLive[k]
        const prev = prevRec[k]
        if (prev !== undefined && prev !== null) {
          const same = Array.isArray(live) || Array.isArray(prev)
            ? JSON.stringify(live ?? null) === JSON.stringify(prev ?? null)
            : (live ?? null) === (prev ?? null)
          if (!same) prevFlatForBackfill[k] = prev
          continue
        }
        const chain = mappingShapeChainEffective(
          k,
          flatDefaultsChain,
          (landscapeDefaults ?? null) as Record<string, unknown> | null,
        )
        if (!chain.known) {
          // Legacy fallback, byte-identical to the pre-correction boundary.
          if (prev === undefined) continue
          const same = Array.isArray(live) || Array.isArray(prev)
            ? JSON.stringify(live ?? null) === JSON.stringify(prev ?? null)
            : (live ?? null) === (prev ?? null)
          if (!same) prevFlatForBackfill[k] = prev
          continue
        }
        const target = chain.value
        if (k === "extraBadgeStyle" && (live == null) && isExtraFollowRank(target)) continue
        const moved = Array.isArray(live) || Array.isArray(target)
          ? JSON.stringify(live ?? null) !== JSON.stringify(target ?? null)
          : (live ?? null) !== (target ?? null)
        if (moved) prevFlatForBackfill[k] = target
      }
    }
    const styleBackfill = (!isLandscapeMode && prevMapping)
      ? snapshotMissingMappingLandscape(
        prevFlatForBackfill,
        (prevMapping?.landscape ?? {}) as Record<string, unknown>,
      )
      : (!isLandscapeMode && !prevMapping)
        ? (() => {
            const fresh: Record<string, unknown> = {}
            const stashRec = (landscapeStash ?? null) as Record<string, unknown> | null
            for (const k of MAPPING_SHAPE_LAND_KEYS) {
              if (stashRec?.[k] !== undefined) continue
              const chain = mappingShapeChainEffective(
                k,
                flatDefaultsChain,
                (landscapeDefaults ?? null) as Record<string, unknown> | null,
              )
              if (!chain.known) continue
              const live = styleLive[k]
              const target = chain.value
              // Legacy null extra renders pixel-identical to the follow-rank
              // marker (own-rank): never freeze a marker over a legacy null on
              // a new map — keep the profile sparse.
              if (k === "extraBadgeStyle" && (live == null) && isExtraFollowRank(target)) continue
              const moved = Array.isArray(live) || Array.isArray(target)
                ? JSON.stringify(live ?? null) !== JSON.stringify(target ?? null)
                : (live ?? null) !== (target ?? null)
              if (moved) fresh[k] = Array.isArray(target) ? [...(target as unknown[])] : target
            }
            return fresh
          })()
        : {}
  return styleBackfill
}
