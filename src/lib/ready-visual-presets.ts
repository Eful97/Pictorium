import {
  APPLE_PRESET_LABEL,
  AURORA_PRESET_LABEL,
  AURORA_VISUAL_DEFAULTS,
  CREDITS_PRESET_LABEL,
  CREDITS_VISUAL_DEFAULTS,
  COSTOLA_PRESET_LABEL,
  COSTOLA_VISUAL_DEFAULTS,
  GIGANTE_PRESET_LABEL,
  GIGANTE_VISUAL_DEFAULTS,
  MISURA_PRESET_LABEL,
  MISURA_VISUAL_DEFAULTS,
  LITE_PRESET_LABEL,
  LITE_VISUAL_DEFAULTS,
  NOIR_PRESET_LABEL,
  NOIR_VISUAL_DEFAULTS,
  RINGS_PRESET_LABEL,
  RINGS_VISUAL_DEFAULTS,
  APPLE_VISUAL_DEFAULTS,
  BETTER_POSTER_PRESET_LABEL,
  BETTER_POSTER_VISUAL_DEFAULTS,
  FRESH_PRESET_LABEL,
  FRESH_VISUAL_DEFAULTS,
  CINEMA_PRESET_LABEL,
  CINEMA_VISUAL_DEFAULTS,
  EDITORIAL_PRESET_LABEL,
  EDITORIAL_VISUAL_DEFAULTS,
  GLASS_PRESET_LABEL,
  GLASS_VISUAL_DEFAULTS,
  MONO_PRESET_LABEL,
  MONO_VISUAL_DEFAULTS,
  NOTCH_PRESET_LABEL,
  NOTCH_VISUAL_DEFAULTS,
  BINGE_PRESET_LABEL,
  BINGE_VISUAL_DEFAULTS,
  SCENE_VISUAL_DEFAULTS,
} from "./default-visual-presets"
import { quickLookDesired, type QuickLookId } from "./quick-visual-presets"
import { SCENE_LAYOUTS, type SceneLayout } from "./types"
import type { VisualPresetValues } from "./visual-presets"

// A colour variant of a layout is picked in the layout choice, not as a preset.
type PresetScene = Exclude<SceneLayout, "manifesto-light">
const SCENE_LABELS: Record<PresetScene, string> = {
  player: "Player", museo: "Front page", trittico: "Triptych", arco: "Arch", manifesto: "Manifesto", pellicola: "Film",
  francobollo: "Stamp", strappo: "Torn paper", vinile: "Vinyl", albo: "Comic",
}

function sceneEntry(layout: PresetScene): ReadyPresetEntry {
  const name = layout[0].toUpperCase() + layout.slice(1)
  return {
    id: layout,
    label: SCENE_LABELS[layout],
    labelKey: `ui.posterLayout${name}`,
    descKey: `ui.configPreset${name}Desc`,
    layout,
    desired: () => SCENE_VISUAL_DEFAULTS[layout],
  }
}

/**
 * The canonical ready looks (single source for the global Preset-tab
 * gallery AND the per-title quick chooser — never duplicated JSON).
 *
 * - Apple / BetterPoster / Fresh: the shared snapshot constants (same
 *   source the global gallery thumbnails/apply/highlight resolve).
 * - Essential / Ratings / Full: `quickLookDesired` (badge patch + canonical
 *   transform reset — the same resolved source logic as the global gallery,
 *   never live previous values).
 *
 * `desired(portrait)` returns the snapshot to project for the edited shape;
 * callers apply it through their existing isolated path (global staged
 * session vs per-title staged draft). `layout` is what the look forces:
 * Standard, Fresh (+ `ranked`) or one of the scene layouts.
 */
export type ReadyPresetLayout = "standard" | "fresh" | SceneLayout

export interface ReadyPresetEntry {
  id: string
  label: string
  labelKey: string
  descKey: string
  /** Layout the look owns: scene layouts cover titles with and without a rank. */
  layout: ReadyPresetLayout
  desired: (portrait: boolean) => VisualPresetValues
}

const QUICK_LABELS: Record<QuickLookId, { label: string; labelKey: string; descKey: string }> = {
  essential: { label: "Essential", labelKey: "ui.configPresetEssential", descKey: "ui.configPresetEssentialDesc" },
  ratings: { label: "Ratings", labelKey: "ui.configPresetRatings", descKey: "ui.configPresetRatingsDesc" },
  full: { label: "Full", labelKey: "ui.configPresetFull", descKey: "ui.configPresetFullDesc" },
}

function quickEntry(id: QuickLookId): ReadyPresetEntry {
  const meta = QUICK_LABELS[id]
  return {
    id,
    label: meta.label,
    labelKey: meta.labelKey,
    descKey: meta.descKey,
    layout: "standard",
    desired: (portrait: boolean) => quickLookDesired(id, portrait),
  }
}

export const READY_PRESET_ENTRIES: ReadonlyArray<ReadyPresetEntry> = [
  {
    id: "apple",
    label: APPLE_PRESET_LABEL,
    labelKey: "ui.configPresetApple",
    descKey: "ui.configPresetAppleDesc",
    layout: "standard",
    desired: () => APPLE_VISUAL_DEFAULTS,
  },
  {
    id: "better-poster",
    label: BETTER_POSTER_PRESET_LABEL,
    labelKey: "ui.configPresetBetterPoster",
    descKey: "ui.configPresetBetterPosterDesc",
    layout: "standard",
    desired: () => BETTER_POSTER_VISUAL_DEFAULTS,
  },
  quickEntry("essential"),
  quickEntry("ratings"),
  quickEntry("full"),
  {
    id: "binge",
    label: BINGE_PRESET_LABEL,
    labelKey: "ui.configPresetBinge",
    descKey: "ui.configPresetBingeDesc",
    layout: "standard",
    desired: () => BINGE_VISUAL_DEFAULTS,
  },
  {
    id: "notch",
    label: NOTCH_PRESET_LABEL,
    labelKey: "ui.configPresetNotch",
    descKey: "ui.configPresetNotchDesc",
    layout: "standard",
    desired: () => NOTCH_VISUAL_DEFAULTS,
  },
  {
    id: "editorial",
    label: EDITORIAL_PRESET_LABEL,
    labelKey: "ui.configPresetEditorial",
    descKey: "ui.configPresetEditorialDesc",
    layout: "standard",
    desired: () => EDITORIAL_VISUAL_DEFAULTS,
  },
  {
    id: "glass",
    label: GLASS_PRESET_LABEL,
    labelKey: "ui.configPresetGlass",
    descKey: "ui.configPresetGlassDesc",
    layout: "standard",
    desired: () => GLASS_VISUAL_DEFAULTS,
  },
  {
    id: "cinema",
    label: CINEMA_PRESET_LABEL,
    labelKey: "ui.configPresetCinema",
    descKey: "ui.configPresetCinemaDesc",
    layout: "standard",
    desired: () => CINEMA_VISUAL_DEFAULTS,
  },
  {
    id: "mono",
    label: MONO_PRESET_LABEL,
    labelKey: "ui.configPresetMono",
    descKey: "ui.configPresetMonoDesc",
    layout: "standard",
    desired: () => MONO_VISUAL_DEFAULTS,
  },
  {
    id: "fresh",
    label: FRESH_PRESET_LABEL,
    labelKey: "ui.configPresetFresh",
    descKey: "ui.configPresetFreshDesc",
    layout: "fresh",
    desired: () => FRESH_VISUAL_DEFAULTS,
  },
  {
    id: "noir",
    label: NOIR_PRESET_LABEL,
    labelKey: "ui.configPresetNoir",
    descKey: "ui.configPresetNoirDesc",
    layout: "standard",
    desired: () => NOIR_VISUAL_DEFAULTS,
  },
  {
    id: "aurora",
    label: AURORA_PRESET_LABEL,
    labelKey: "ui.configPresetAurora",
    descKey: "ui.configPresetAuroraDesc",
    layout: "standard",
    desired: () => AURORA_VISUAL_DEFAULTS,
  },
  {
    id: "credits",
    label: CREDITS_PRESET_LABEL,
    labelKey: "ui.configPresetCredits",
    descKey: "ui.configPresetCreditsDesc",
    layout: "standard",
    desired: () => CREDITS_VISUAL_DEFAULTS,
  },
  {
    id: "costola",
    label: COSTOLA_PRESET_LABEL,
    labelKey: "ui.costola",
    descKey: "ui.configPresetCostolaDesc",
    layout: "standard",
    desired: () => COSTOLA_VISUAL_DEFAULTS,
  },
  {
    id: "gigante",
    label: GIGANTE_PRESET_LABEL,
    labelKey: "ui.gigante",
    descKey: "ui.configPresetGiganteDesc",
    layout: "standard",
    desired: () => GIGANTE_VISUAL_DEFAULTS,
  },
  {
    id: "misura",
    label: MISURA_PRESET_LABEL,
    labelKey: "ui.misura",
    descKey: "ui.configPresetMisuraDesc",
    layout: "standard",
    desired: () => MISURA_VISUAL_DEFAULTS,
  },
  {
    id: "rings",
    label: RINGS_PRESET_LABEL,
    labelKey: "ui.configPresetRings",
    descKey: "ui.configPresetRingsDesc",
    layout: "standard",
    desired: () => RINGS_VISUAL_DEFAULTS,
  },
  {
    id: "lite",
    label: LITE_PRESET_LABEL,
    labelKey: "ui.configPresetLite",
    descKey: "ui.configPresetLiteDesc",
    layout: "standard",
    desired: () => LITE_VISUAL_DEFAULTS,
  },
  ...SCENE_LAYOUTS.filter((l): l is PresetScene => l !== "manifesto-light").map(sceneEntry),
]
