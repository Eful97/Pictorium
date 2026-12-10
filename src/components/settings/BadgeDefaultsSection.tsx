"use client"

import { useEffect, useState, useId, type ReactNode } from "react"
import { SeparateColorChips } from "@/components/ui/SeparateColorChips"
import { SeparateRatingsStylePicker } from "@/components/ui/SeparateRatingsStylePicker"
import { ArrowUpToLine, Award, ChevronDown, Circle, Cloud, Flame, Layers, Menu, Palette, ShieldCheck, SlidersHorizontal, Sparkles, Star, Tag, Trophy, Tv, Type } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { usePSelector } from "@/lib/context"
import { useShapeBadgeDefaults, BADGE_VISUAL_LAND_KEYS, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"
import {
  RankingAppearanceSelector,
  resolveRankingAppearance,
  resolveRankVariant,
  resolveRibbonVariant,
  rankingAppearanceValue,
  rankVariantValue,
  ribbonVariantValue,
  legacyExtraStyleForRank,
  type RankingAppearance,
  type RankingPresentation,
  type RankBadgeVariant,
  type RankRibbonVariant,
} from "@/components/RankingAppearanceSelector"
import { type ExtraBadgeStyle, type RankingBadgeStyle } from "@/lib/badge-styles"
import type { LandscapeServerDefaults } from "@/lib/server-defaults"
import type { VisualPresetValues } from "@/lib/visual-presets"
import { parsePreEffects, serializePreEffects } from "@/lib/pre-effects"
import { Toggle } from "@/components/Toggle"
import { PosterStyleCard } from "@/components/settings/PosterStyleCard"
import { VisualPresetsSection } from "@/components/settings/VisualPresetsSection"
import { REGIONS } from "@/lib/regions"
import { PosterLayoutSelector } from "@/components/PosterLayoutSelector"
import { isCardSkin, type CardSkin } from "@/lib/card-layout-skins"
import { BadgeStyleSelector, BadgeFontSelector, AwardBadgeModeSelector } from "@/components/ui"
import { EXTRA_STYLE_GROUPS, QUALITY_STYLE_GROUPS } from "@/lib/badge-style-groups"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import type { PosterElementId } from "@/components/settings/PosterElementNavigation"
import { isBottomSeparateRatingsStyle, isNotchSeparateRatingsStyle, getSeparateRatingsStyleForShape, AGE_BADGE_STYLES, DEFAULT_BADGE_FONT, DEFAULT_QUALITY_BADGE_STYLE, DEFAULT_QUALITY_GROUP_LAYOUT, DEFAULT_SEPARATE_RATINGS_STYLE, EXTRA_BADGE_FOLLOW_RANK, DEFAULT_QUALITY_BADGE_OFFSET_X, DEFAULT_QUALITY_BADGE_OFFSET_Y, DEFAULT_QUALITY_BADGE_OFFSET_X_LANDSCAPE, DEFAULT_QUALITY_BADGE_OFFSET_Y_LANDSCAPE, getSeparateBadgeDefaultScale } from "@/lib/badge-styles"
import { KNOWN_VIDEO_FORMATS } from "@/lib/av-specs"
import { NATURAL_GRADIENT_DEFAULTS } from "@/lib/gradient-presets"
import { QUICK_BADGE_PATCHES, quickTransformPatch as sharedQuickTransformPatch, withReadyPresetExtraStyleReset } from "@/lib/quick-visual-presets"
import { CardTitle, GenreStyleSection, QualityStyleSection } from "@/components/settings/BadgeStyleSection"
import { AvailabilityGate, availabilityDisplayState, isAgeStyleActive, isBadgeFontActive, isCustomRatingsActive, isExtraStyleActive, isGenreStyleActive, isQualityStyleActive, isSeparateStyleActive, orderActiveFirst, type EffectiveBadgeFlags } from "@/components/settings/SettingsElementAvailability"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import { UI_RATING_SOURCES } from "@/lib/rating-weights"
import { SASH_BUCKETS, DEFAULT_SASH_ORDER, parseSashOrder, moveSashItem, type SashBucket } from "@/lib/badge-priority"
import { formatRating } from "@/lib/custom-rating/formatter"
import { saveDefaults } from "@/lib/save-defaults"
import { http } from "@/lib/http"
import { captureVisualPreset, normalizePresetExtraTuning, presetProjectionMatches, independentLandscapeDefaults } from "@/lib/visual-presets"
import { clearedExtraForPresetApply } from "@/lib/extra-materialize"
import {
  applyLandscapeIsolated,
  applyPortraitIsolated,
  portraitPresetPatch,
  resolveEffectiveLandscape,
  withReadyPresetAgeOff,
  withReadyPresetWatchProvidersOff,
  withReadyPresetLayoutStandard,
} from "@/lib/visual-presets"
import {
  APPLE_VISUAL_DEFAULTS,
  BETTER_POSTER_VISUAL_DEFAULTS,
} from "@/lib/default-visual-presets"

// Rank-only stash: rank OFF remembers the exact order (rank position
// included) per edit target, so rank ON restores it without reshuffling the
// other categories. The award/extra master never touches it.
const RANK_SASH_STASH_KEY = "pictorium_rank_sash_stash"
const RANK_SASH_STASH_KEY_LANDSCAPE = "pictorium_rank_sash_stash:landscape"

// Extras master stash: OFF remembers exactly which NON-rank buckets were
// enabled (per edit target), so ON restores those categories without
// resurrecting ones the user had individually disabled. Never shares keys
// with the rank stash (the two masters stay independent).
const EXTRA_SASH_STASH_KEY = "pictorium_extra_sash_stash"
const EXTRA_SASH_STASH_KEY_LANDSCAPE = "pictorium_extra_sash_stash:landscape"

// Staged-mode stash (five-tab settings): in-memory per edit target, never
// localStorage and never a durable config write before the global Save.
// Standalone (mode undefined) keeps the legacy localStorage stash.
const stagedStash = new Map<string, SashBucket[]>()

function stashSashOrder(key: string, order: readonly SashBucket[] | null | undefined, staged?: boolean): void {
  if (staged) {
    if (order && order.length > 0) stagedStash.set(key, [...order])
    return
  }
  try {
    if (order && order.length > 0) localStorage.setItem(key, JSON.stringify(order))
  } catch {}
}

function popStashedSashOrder(key: string, staged?: boolean): SashBucket[] | null {
  if (staged) {
    const hit = stagedStash.get(key) ?? null
    if (hit) stagedStash.delete(key)
    return hit && hit.length > 0 ? hit : null
  }
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    localStorage.removeItem(key)
    const arr: unknown = JSON.parse(raw)
    if (!Array.isArray(arr)) return null
    const parsed = parseSashOrder(arr.join(","))
    return parsed && parsed.length > 0 ? parsed : null
  } catch {
    return null
  }
}

/**
 * Whether the ribbon side control (Nuvio/Stremio) is visible. The side
 * switch also mirrors the `number` rank numeral, so it stays reachable
 * when the ranking style is `number` even with the ribbon itself off.
 * Every other style keeps the historic ribbon-only rule.
 */
export function isSideControlVisible(args: {
  ribbonEnabled: boolean | null | undefined
  rankingBadgeStyle: string | null | undefined
}): boolean {
  return !!args.ribbonEnabled || args.rankingBadgeStyle === "number"
}

/** Presentational macro-group disclosure for the Badge tab. The body stays
 *  mounted and hides via `hidden` (no state loss, no tab stops when closed).
 *  Never reports a preview family: child cards keep their own `famAttrs`. */
function BadgeGroup({ id, title, icon: Icon, defaultOpen, hidden, children, bare }: {
  id: "style" | "base" | "overlay" | "quality"
  title: string
  icon: typeof Layers
  defaultOpen: boolean
  hidden?: boolean
  children: ReactNode
  /** Family mode: selected element cards shown directly, no macro heading. */
  bare?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const bodyId = useId()
  if (bare) {
    return (
      <div data-testid={`badge-group-${id}`} hidden={hidden} className="space-y-3.5">
        {children}
      </div>
    )
  }
  return (
    <section data-testid={`badge-group-${id}`} hidden={hidden}>
      <button
        type="button"
        data-testid={`badge-group-${id}-toggle`}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-1 py-1 min-h-[44px] cursor-pointer touch-manipulation"
      >
        <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-100">
          <Icon className="w-3.5 h-3.5 text-accent-orange" />
          {title}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-zinc-400 transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      <div id={bodyId} hidden={!open} className="space-y-3.5">
        {children}
      </div>
    </section>
  )
}

/** Common badge font (single existing selector, moved outside the genre
 *  gate): the same BadgeFontSelector + target scoping as GenreStyleSection,
 *  rendered once outside the genre AvailabilityGate so a disabled genre
 *  fieldset never traps it. Gated by the canonical isBadgeFontActive over the
 *  effective flags (common text style): with no supported font consumer
 *  active the whole group unmounts — never an orphan disclosure/hint. */
function CommonFontCard({ shape, onPreviewFamilyChange, flags }: { shape?: BadgeShapeTarget; onPreviewFamilyChange?: (f: DefaultsPreviewFamily) => void; flags: EffectiveBadgeFlags }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { scoped } = useShapeBadgeDefaults(shape)
  const [badgeFont, setBadgeFont] = scoped("badgeFont", ed.defaultBadgeFont, ed.setDefaultBadgeFont)
  const famAttrs = (family: DefaultsPreviewFamily) => ({
    "data-preview-family": family,
    onFocusCapture: () => onPreviewFamilyChange?.(family),
    onPointerDownCapture: () => onPreviewFamilyChange?.(family),
  })
  const fontActive = isBadgeFontActive(flags)
  if (!fontActive) return null
  return (
    <div {...famAttrs("genre")} data-testid="badge-common-font" className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-1.5 shadow-sm">
      <CardTitle icon={Type} color="text-accent-orange">{t("ui.badgeFont")}</CardTitle>
      <BadgeFontSelector value={badgeFont} onChange={(v) => setBadgeFont(v)} />
    </div>
  )
}

/** Badge defaults tab. `shape` selects the edit target (T1 single selector):
 * portrait reads/writes the shared flats, landscape the `landscape` profile.
 * Data sources, endpoints, region, date format and API settings stay global.
 * `onPreviewFamilyChange` (optional) reports which card the user is editing so
 * the preview owner can show a pertinent sample — preview-only, never writes. */
export type BadgeDefaultsMode = "information" | "appearance"

export function BadgeDefaultsSection({ active, shape, onPreviewFamilyChange, presetsEnabled = true, unifiedView, element, onOpenAdvanced, mode, testStaged, testDirty }: {
  active: boolean
  shape?: BadgeShapeTarget
  onPreviewFamilyChange?: (f: DefaultsPreviewFamily) => void
  presetsEnabled?: boolean
  unifiedView?: "summary" | "family"
  element?: PosterElementId | null
  onOpenAdvanced?: () => void
  /**
   * Additive presentation mode (five-tab settings): filters the existing
   * detail cards per tab without any new control implementation.
   * - information: the two on/off masters (content badges + rankings), the
   *   advanced priority order next to them, the visibility switches and the
   *   categories (no shape/font/position/size)
   * - appearance: styles only + the ranking style selector (unified
   *   presentation) (no visibility switches)
   * Absent = legacy full behavior (standalone reuse/tests unchanged).
   */
  mode?: BadgeDefaultsMode
  /**
   * Staged-session test guard (five-tab settings): when true the provider
   * Test never calls the legacy saveDefaults flush (which would bypass the
   * global Save); instead testing is disabled while the session is dirty
   * with a short Save-first hint. Absent = legacy standalone behavior.
   */
  testStaged?: boolean
  testDirty?: boolean
}) {
  const { t } = useT()
  const ed = usePosterEditor()
  const accentColor = usePSelector((v) => v.accentColor)
  const { isLandscape, scoped } = useShapeBadgeDefaults(shape)
  const targetShape = isLandscape ? "landscape" : "portrait"
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [sashDrag, setSashDrag] = useState<SashBucket | null>(null)
  // Unified workspace (Phase 1): `summary` (style tab) shows presets + quick
  // toggles + a single link to the workspace, no duplicate details;
  // `family` (advanced tab) shows the existing detail cards filtered by the
  // selected element, each mounted + hidden so switching never loses state.
  // Absent = legacy full behavior (standalone reuse/tests).
  const familyMode = unifiedView === "family"
  const hideFor = (...els: PosterElementId[]): boolean | undefined =>
    familyMode && element ? !els.includes(element) : undefined
  // Five-tab presentation filter (additive): with `mode` set, each detail
  // card declares its single home tab. Every primary switch lives in exactly
  // one tab; legacy standalone (mode undefined) renders everything.
  const modeHide = (...homes: BadgeDefaultsMode[]): boolean | undefined =>
    mode === undefined ? undefined : (!homes.includes(mode) ? true : undefined)
  const modeBare = familyMode || mode !== undefined

  // Preview-family scope (U2): each card reports its family on explicit press
  // or keyboard focus so the preview shows a pertinent sample. Press (not
  // hover) avoids preview flicker/fetch storms from mere mouse transit.
  // Text-only state lift — never moves focus, never unmounts controls (no
  // focus trap), identical values bail out in the owner setter.
  const famAttrs = (family: DefaultsPreviewFamily) => ({
    "data-preview-family": family,
    onFocusCapture: () => onPreviewFamilyChange?.(family),
    onPointerDownCapture: () => onPreviewFamilyChange?.(family),
  })

  // Scoped bindings: portrait = shared flats, landscape = profile override.
  const [globalBadges, setGlobalBadges] = scoped("globalBadges", ed.defaultGlobalBadges, ed.setDefaultGlobalBadges)
  const [badgeGenre, setBadgeGenre] = scoped("badgeGenre", ed.defaultBadgeGenre, ed.setDefaultBadgeGenre)
  const [badgeYear, setBadgeYear] = scoped("badgeYear", ed.defaultBadgeYear, ed.setDefaultBadgeYear)
  const [badgeGenreShort, setBadgeGenreShort] = scoped("badgeGenreShort", ed.defaultBadgeGenreShort, ed.setDefaultBadgeGenreShort)
  const [badgeRating, setBadgeRating] = scoped("badgeRating", ed.defaultBadgeRating, ed.setDefaultBadgeRating)
  const [separateRatings, setSeparateRatings] = scoped("separateRatings", ed.defaultSeparateRatings, ed.setDefaultSeparateRatings)
  const [separateRatingsStyle, setSeparateRatingsStyle] = scoped("separateRatingsStyle", ed.defaultSeparateRatingsStyle, ed.setDefaultSeparateRatingsStyle)
  const [customRatings, setCustomRatings] = scoped("customRatings", ed.defaultCustomRatings, ed.setDefaultCustomRatings)
  const [rankingBadges, setRankingBadges] = scoped("rankingBadges", ed.defaultRankingBadges, ed.setDefaultRankingBadges)
  const [sashOrder, setSashOrder] = scoped("sashOrder", ed.defaultSashOrder, ed.setDefaultSashOrder)
  const [preRelease, setPreRelease] = scoped("preRelease", ed.defaultPreRelease, ed.setDefaultPreRelease)
  const preFx = parsePreEffects(ed.defaultPreEffects)
  const [ribbonEnabled, setRibbonEnabled] = scoped("ribbonEnabled", ed.defaultRibbonEnabled, ed.setDefaultRibbonEnabled)
  const [ribbonSide, setRibbonSide] = scoped("ribbonSide", ed.defaultRibbonSide, ed.setDefaultRibbonSide)
  const [badgeQuality, setBadgeQuality] = scoped("badgeQuality", ed.defaultBadgeQuality, ed.setDefaultBadgeQuality)
  const [networkLogo, setNetworkLogo] = scoped("networkLogo", ed.defaultNetworkLogo, ed.setDefaultNetworkLogo)
  const [networkLogoPosition] = scoped("networkLogoPosition", ed.defaultNetworkLogoPosition, ed.setDefaultNetworkLogoPosition)
  const [badgeStyle] = scoped("badgeStyle", ed.defaultBadgeStyle, ed.setDefaultBadgeStyle)
  const [rankingBadgeStyle, setRankingBadgeStyle] = scoped("rankingBadgeStyle", ed.defaultRankingBadgeStyle, ed.setDefaultRankingBadgeStyle)
  const [extraBadgeStyle, setExtraBadgeStyle] = scoped("extraBadgeStyle", ed.defaultExtraBadgeStyle, ed.setDefaultExtraBadgeStyle)
  // Logo-block alignment is Auto-only (no selector anywhere): the staged
  // session normalizes a stored explicit "center" (flat/profile) to null
  // (portrait center, landscape left by server contract; an explicit "left"
  // already renders Auto and stays) and no preset apply may reintroduce an
  // explicit value. The explicit `?align=` / env / schema / server chain is
  // preserved.
  // Graphical cover layout, scoped per edit target like the badge styles:
  // portrait writes the shared flat default, landscape the profile override
  // (reset below clears it back to following the flat).
  const [posterLayout, setPosterLayout] = scoped("posterLayout", ed.defaultPosterLayout, ed.setDefaultPosterLayout)
  // Targeted Fresh-entry reset (Classifiche unified presentation only):
  // entering Fresh neutralizes ONLY the title-logo and genre/rating-group
  // positions in the edited shape (autozero contract: genre 0/0, logo
  // null/null) via the existing scoped setters — scales and every other
  // setting stay intact, the other shape freezes via the standard setters.
  const [, setGenreBadgeOffsetX] = scoped("genreBadgeOffsetX", ed.defaultGenreBadgeOffsetX, ed.setDefaultGenreBadgeOffsetX)
  const [, setGenreBadgeOffsetY] = scoped("genreBadgeOffsetY", ed.defaultGenreBadgeOffsetY, ed.setDefaultGenreBadgeOffsetY)
  const [, setLogoOffsetX] = scoped("logoOffsetX", ed.defaultLogoOffsetX, ed.setDefaultLogoOffsetX)
  const [, setLogoOffsetY] = scoped("logoOffsetY", ed.defaultLogoOffsetY, ed.setDefaultLogoOffsetY)
  // Ranked-only Fresh/Card scope (no "all titles" choice in settings):
  // portrait reads the shared flat default, landscape the profile override.
  // The staged session normalizes a stored explicit "all" to "ranked"; the
  // public ?freshScope=all contract (per-title, old callers) is untouched.
  // Read-only here: the scope renders ranked-only, the hint below states it.
  const [posterFreshScope] = scoped("posterFreshScope", ed.defaultPosterFreshScope, ed.setDefaultPosterFreshScope)
  // Età per-shape (task3A): portrait = flat condivisi, landscape = override
  // del profilo (assente = segue il flat; `false` esplicito vince). Stesso
  // pattern degli altri visual scoped (mai i root setter diretti).
  const [ageBadge, setAgeBadge] = scoped("ageBadge", ed.defaultAgeBadge, ed.setDefaultAgeBadge)
  const [ageCountry, setAgeCountry] = scoped("ageCountry", ed.defaultAgeCountry, ed.setDefaultAgeCountry)
  const [ageBadgeStyle, setAgeBadgeStyle] = scoped("ageBadgeStyle", ed.defaultAgeBadgeStyle, ed.setDefaultAgeBadgeStyle)
  // Modalità premi per-shape: portrait = flat condiviso, landscape = override
  // del profilo (assente = segue il flat), stesso pattern dei visual scoped.
  const [awardBadgeStyle, setAwardBadgeStyle] = scoped("awardBadgeStyle", ed.defaultAwardBadgeStyle, ed.setDefaultAwardBadgeStyle)
  // Effective availability (shared helper, no duplicated gate logic): the
  // scoped bindings above already resolve `land ?? flat` per edit target.
  const effFlags: EffectiveBadgeFlags = {
    globalBadges, badgeGenre, badgeYear, badgeRating, separateRatings,
    separateRatingsStyle, rankingBadges, sashOrder, badgeQuality,
    customRatings, ageBadge, networkLogo, preRelease,
    posterLayout, posterFreshScope,
  }
  const genreStyleActive = isGenreStyleActive(effFlags)
  const extraStyleActive = isExtraStyleActive(effFlags)
  const separateStyleActive = isSeparateStyleActive(effFlags)
  const ageStyleActive = isAgeStyleActive(effFlags)
  const qualityStyleActive = isQualityStyleActive(effFlags)
  // Common font group (appearance): unmounted — wrapper included — when no
  // supported font consumer is effectively active (same canonical gate as
  // the card itself, never a second derivation).
  const fontActive = isBadgeFontActive(effFlags)
  const customRowActive = isCustomRatingsActive(effFlags)
  const effDisplay = availabilityDisplayState(effFlags)
  void customRowActive
  void effDisplay
  // Extra style options: the full renderer-supported subset (canonical
  // EXTRA_BADGE_STYLES order preserved: colored always offered, never gated
  // on the current value — the renderer already handles every entry).
  // Hoisted above the shared cards (same values, same callbacks).
  const extraOptions: ExtraBadgeStyle[] = ["default", "pill", "corner", "vetro", "bordo", "colored", "tinta", "sfumato", "editoriale", "credits", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato"]
  const EXTRA_STYLE_LABELS: Record<ExtraBadgeStyle, string> = {
    default: "ui.bsDefault",
    pill: "ui.pill",
    corner: "ui.corner",
    vetro: "ui.vetro",
    bordo: "ui.bordo",
    colored: "ui.colored",
    tinta: "ui.tinta",
    sfumato: "ui.sfumato",
    editoriale: "ui.editoriale",
    credits: "ui.credits",
    "notch-crema": "ui.notchCrema",
    "notch-vetro": "ui.notchVetro",
    "notch-inchiostro": "ui.notchInchiostro",
    "notch-sfumato": "ui.notchSfumato",
  }
  // Shared separate-style picker (single implementation, reused callbacks):
  // the appearance tab owns it in a dedicated wrapper; standalone keeps the
  // legacy in-card placement via the same node (never duplicated on screen).
  const separateStylePicker = (
    <div className="pt-1 space-y-1.5" title={t("ui.separateRatingsHint")} data-testid="badge-separate-style-picker">
      <CardTitle icon={Star} color="text-amber-400">{t("ui.separateRatingsStyle")}</CardTitle>
      <SeparateRatingsStylePicker value={separateRatingsStyle} landscape={targetShape === "landscape"} onChange={setSeparateRatingsStyle} t={t} />
      {targetShape === "landscape" && (
        <p className="text-[10px] text-muted italic leading-tight">{t("ui.separateRatingsBarLandscapeHint")}</p>
      )}
      {(separateRatingsStyle === "bottom-bar" || separateRatingsStyle === "bottom-pills") && (
        <SeparateColorChips value={ed.defaultSepColor} onChange={ed.setDefaultSepColor} t={t} />
      )}
      {globalBadges && badgeRating && separateRatings && isBottomSeparateRatingsStyle(separateRatingsStyle) && (
        <p className="text-[10px] text-muted italic leading-tight">
          {isNotchSeparateRatingsStyle(separateRatingsStyle) ? t("ui.separateRatingsNotchHint") : t("ui.separateRatingsBottomHint")}
        </p>
      )}
    </div>
  )
  // Shared extra-style card (single implementation, reused callbacks): the
  // appearance tab wraps it in an effective gate, standalone renders it raw.
  // Reports the dedicated `extra` preview family (not the generic `info`):
  // focusing or pressing this card switches the defaults preview to the
  // extra-bucket sample so the staged `xbs` choice is visible immediately —
  // never the Fresh/Coming Soon sample. Preview-only, never writes.
  const extraStyleCard = (
    <div {...famAttrs("extra")} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-1.5 shadow-sm">
      <div className="space-y-1.5">
        <CardTitle icon={Tag} color="text-sky-400">{t("ui.extraBadgeStyle")}</CardTitle>
        {(extraBadgeStyle == null || extraBadgeStyle === "follow-rank") && (
          <p className="text-[10px] text-muted italic leading-tight">
            {t("ui.inherited")}: {t(EXTRA_STYLE_LABELS[legacyExtraStyleForRank(rankingBadgeStyle)])}
          </p>
        )}
        <BadgeStyleSelector
          groups={EXTRA_STYLE_GROUPS}
          value={extraBadgeStyle === "follow-rank" ? legacyExtraStyleForRank(rankingBadgeStyle) : (extraBadgeStyle ?? legacyExtraStyleForRank(rankingBadgeStyle))}
          options={extraOptions}
          onChange={(v) => {
            setExtraBadgeStyle(v)
          }}
          t={t}
          accentColor={accentColor}
        />
        {isLandscape && (
          <div className="flex gap-1 pt-1">
            <button
              type="button"
              onClick={() => setExtraBadgeStyle("follow-rank" as never)}
              aria-pressed={extraBadgeStyle === "follow-rank"}
              className={`flex-1 py-1 px-1 rounded-lg text-[11px] font-semibold transition duration-150 cursor-pointer ${
                extraBadgeStyle === "follow-rank"
                  ? "bg-white/20 text-white shadow-sm"
                  : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"
              }`}
            >
              {t("ui.followRank")}
            </button>
            <button
              type="button"
              onClick={() => ed.setLandscape({ extraBadgeStyle: undefined })}
              aria-pressed={!("extraBadgeStyle" in ed.landscape) || (ed.landscape as { extraBadgeStyle?: unknown }).extraBadgeStyle == null}
              className={`flex-1 py-1 px-1 rounded-lg text-[11px] font-semibold transition duration-150 cursor-pointer ${
                (!("extraBadgeStyle" in ed.landscape) || (ed.landscape as { extraBadgeStyle?: unknown }).extraBadgeStyle == null)
                  ? "bg-white/20 text-white shadow-sm"
                  : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"
              }`}
            >
              {t("ui.inherited")}
            </button>
          </div>
        )}
      </div>
    </div>
  )
  // Scoped reset (task 3B1): restores this tab's landscape keys to
  // independent shape-appropriate defaults — the current portrait effective
  // frozen in (same pixels as follow, then decoupled). Numerics and gradient
  // overrides owned by Transform stay intact. Divergence (not mere presence)
  // drives the button: a snapshot that still equals the flat is not an
  // override; null/undefined on inherit-keys follow the flat (canonical
  // NULL_INHERIT contract, same as the render chains). Age/award keys are
  // explicit-only too: an absent profile value inherits the flat and must
  // never light the button (a fresh landscape profile is not an override),
  // and the reset restores the portrait effective instead of silently
  // turning age off.
  const landRec = ed.landscape as unknown as Record<string, unknown>
  const edRec = ed as unknown as Record<string, unknown>
  const flatLandValue = (k: string): unknown =>
    edRec[`default${k.charAt(0).toUpperCase()}${k.slice(1)}`]
  const landKeyDiverges = (k: string): boolean => {
    const lv = landRec[k]
    if (lv === undefined || lv === null) return false
    return JSON.stringify(lv) !== JSON.stringify(flatLandValue(k))
  }
  // Keys outside BADGE_VISUAL_LAND_KEYS that still belong to this tab's
  // scoped reset (age classification + award badge mode).
  const AGE_RESET_LAND_KEYS = [
    "ageBadge",
    "ageCountry",
    "ageBadgeStyle",
    "awardBadgeStyle",
  ] as const
  const hasVisualOverrides = isLandscape && (
    [...BADGE_VISUAL_LAND_KEYS, ...AGE_RESET_LAND_KEYS] as readonly string[]
  ).some(landKeyDiverges)
  const resetVisualOverrides = () => {
    const full = independentLandscapeDefaults(edRec) as unknown as Record<string, unknown>
    const patch: Record<string, unknown> = Object.fromEntries(
      BADGE_VISUAL_LAND_KEYS.map((k) => [k, full[k]]),
    )
    // Explicit age/award overrides are restored to the portrait effective
    // (follow-equivalent); untouched keys stay absent (inherit).
    for (const k of AGE_RESET_LAND_KEYS) {
      if (landKeyDiverges(k)) patch[k] = flatLandValue(k)
    }
    ed.setLandscape(patch as unknown as Partial<LandscapeServerDefaults>)
  }

  // Rank bucket toggle: surgical rank on/off inside sashOrder (extra and the
  // rest untouched). OFF stashes the exact order under the rank-only target
  // key; ON restores rank at its stashed position without reshuffling the
  // other categories (canonical slot only when no stash exists).
  const rankOn = sashOrder.includes("rank")
  const rankSashStashKey = isLandscape ? RANK_SASH_STASH_KEY_LANDSCAPE : RANK_SASH_STASH_KEY
  // Staged five-tab session: stash in memory so tab/format switches keep
  // the prior order with zero localStorage/config writes before Save.
  const stagedStash = mode !== undefined
  function toggleBucket(bucket: SashBucket, on: boolean) {
    // The rank bucket always goes through the stashed path so the advanced
    // priority list and the Classifica switch behave identically.
    if (bucket === "rank") {
      setRankBucket(on)
      return
    }
    const cur = sashOrder
    if (on) {
      if (cur.includes(bucket)) return
      const home = DEFAULT_SASH_ORDER.indexOf(bucket)
      setSashOrder([
        ...cur.filter((x) => DEFAULT_SASH_ORDER.indexOf(x) < home),
        bucket,
        ...cur.filter((x) => DEFAULT_SASH_ORDER.indexOf(x) > home),
      ])
    } else {
      setSashOrder(cur.filter((x) => x !== bucket))
    }
  }
  // Top-slot selectors (Informazioni). Two independent controls:
  // - "Badge extra" (ui.badgeExtraToggle) = every NON-rank top badge (award:
  //   Oscar/Emmy wins, nominations, IMDb Top 250; extra: custom badge,
  //   sub-genre, true story, …; upcoming/next-episode/new-season "new"). OFF
  //   removes exactly those buckets from the sash while the rank bucket is
  //   left untouched, so the classification keeps following its own switch.
  //   Coming Soon/preRelease is NOT part of this master: it has its own
  //   dedicated selector and stays exactly as configured there.
  //   Enabling it only re-adds the buckets (and re-opens the shared plate gate
  //   if a preset had closed it); it never writes the rank.
  // - "Classifiche" (ui.rankingsToggle) = the RANK bucket only. Never awards.
  // Turning the extras master back ON therefore restores the previous rank
  // state verbatim (the rank bucket is never clobbered).
  const extraMasterBuckets: SashBucket[] = ["upcoming", "new", "award", "extra"]
  const extraMasterOn = extraMasterBuckets.some((b) => sashOrder.includes(b))
  const extraMasterVisible = rankingBadges && extraMasterOn
  const rankMasterVisible = rankingBadges && rankOn
  const extraSashStashKey = isLandscape ? EXTRA_SASH_STASH_KEY_LANDSCAPE : EXTRA_SASH_STASH_KEY
  function setExtraMaster(on: boolean) {
    if (!on) {
      // Remember exactly which non-rank categories were on, then drop them.
      // The rank bucket and the shared plate gate are never touched.
      stashSashOrder(extraSashStashKey, sashOrder.filter((x) => extraMasterBuckets.includes(x)), stagedStash)
      setSashOrder(sashOrder.filter((x) => x === ("rank" as SashBucket)))
      return
    }
    if (!rankingBadges) setRankingBadges(true)
    // Restore the stashed subset when present; a master that was already off
    // (no stash, e.g. preset-cleared buckets) opens the canonical categories.
    const restored = popStashedSashOrder(extraSashStashKey, stagedStash) ?? [...extraMasterBuckets]
    let next = sashOrder
    for (const b of restored) {
      if (next.includes(b)) continue
      const home = DEFAULT_SASH_ORDER.indexOf(b)
      next = [
        ...next.filter((x) => DEFAULT_SASH_ORDER.indexOf(x) < home),
        b,
        ...next.filter((x) => DEFAULT_SASH_ORDER.indexOf(x) > home),
      ]
    }
    setSashOrder(next)
  }
  function setRankMaster(on: boolean) {
    if (on && !rankingBadges) setRankingBadges(true)
    setRankBucket(on)
  }

  function setRankBucket(on: boolean) {
    if (on) {
      if (sashOrder.includes("rank" as SashBucket)) return
      const stashed = popStashedSashOrder(rankSashStashKey, stagedStash)
      const home = stashed ? stashed.indexOf("rank" as SashBucket) : -1
      const without = sashOrder.filter((x) => x !== "rank")
      if (stashed && home >= 0) {
        const at = Math.min(home, without.length)
        setSashOrder([...without.slice(0, at), "rank" as SashBucket, ...without.slice(at)])
        return
      }
      const slot = DEFAULT_SASH_ORDER.indexOf("rank" as SashBucket)
      setSashOrder([
        ...without.filter((x) => DEFAULT_SASH_ORDER.indexOf(x) < slot),
        "rank" as SashBucket,
        ...without.filter((x) => DEFAULT_SASH_ORDER.indexOf(x) > slot),
      ])
    } else {
      if (!sashOrder.includes("rank" as SashBucket)) return
      stashSashOrder(rankSashStashKey, sashOrder, stagedStash)
      setSashOrder(sashOrder.filter((x) => x !== "rank"))
    }
  }

  // Single rank appearance (effective rendering): legacy default+ribbon reads
  // Nastro, legacy default without ribbon reads Badge (standard variant).
  const appearance = resolveRankingAppearance({ rankingBadgeStyle: rankingBadgeStyle, ribbonEnabled: ribbonEnabled })
  const variant: RankBadgeVariant = resolveRankVariant(rankingBadgeStyle)
  const ribbonVariant: RankRibbonVariant = resolveRibbonVariant(rankingBadgeStyle)
  // Freeze the legacy extra look before a rank style change moves it
  // (explicit user choice, never on mount): the extra badge keeps its pixels.
  function writeRankingStyle(rs: RankingBadgeStyle) {
    if (extraBadgeStyle == null) setExtraBadgeStyle(legacyExtraStyleForRank(rankingBadgeStyle))
    setRankingBadgeStyle(rs)
  }
  function handleAppearance(a: RankingAppearance) {
    const v = rankingAppearanceValue(a)
    if (v.rankingBadgeStyle === rankingBadgeStyle && v.ribbonEnabled === ribbonEnabled) return
    writeRankingStyle(v.rankingBadgeStyle)
    setRibbonEnabled(v.ribbonEnabled)
  }
  function handleVariant(v: RankBadgeVariant) {
    const next = rankVariantValue(v)
    if (next.rankingBadgeStyle === rankingBadgeStyle && next.ribbonEnabled === ribbonEnabled) return
    writeRankingStyle(next.rankingBadgeStyle)
    setRibbonEnabled(next.ribbonEnabled)
  }
  function handleRibbonVariant(v: RankRibbonVariant) {
    const next = ribbonVariantValue(v)
    if (next.rankingBadgeStyle === rankingBadgeStyle && next.ribbonEnabled === ribbonEnabled) return
    writeRankingStyle(next.rankingBadgeStyle)
    setRibbonEnabled(next.ribbonEnabled)
  }

  // Unified ranking presentation (rendered in the Badge appearance tab now
  // that the Classifiche tab is gone): one exclusive choice over the existing
  // stored fields; standalone (mode undefined) keeps the legacy split.
  const showUnifiedPresentation = mode === "appearance"
  const presentation: RankingPresentation =
    posterLayout === "fresh" ? "fresh" : isCardSkin(posterLayout) ? "card" : appearance
  // Remembered Card skin (transient UI only, never persisted): survives
  // classic/Fresh/Card switching, same rule as the standalone selector.
  const [rememberedSkin, setRememberedSkin] = useState<CardSkin>(() =>
    isCardSkin(posterLayout) ? posterLayout : "provider-glass",
  )
  useEffect(() => {
    if (isCardSkin(posterLayout)) setRememberedSkin(posterLayout)
  }, [posterLayout])
  function handlePresentation(p: RankingPresentation) {
    if (p === "fresh") {
      // Actual transition only: re-clicking the already-selected Fresh
      // preserves deliberate slider edits made while Fresh. One-way reset —
      // returning to Nastro/Numero never restores the old offsets.
      if (posterLayout !== "fresh") {
        setGenreBadgeOffsetX(0)
        setGenreBadgeOffsetY(0)
        setLogoOffsetX(null)
        setLogoOffsetY(null)
        setPosterLayout("fresh")
      }
      return
    }
    if (p === "card") {
      const skin = isCardSkin(posterLayout) ? posterLayout : rememberedSkin
      if (posterLayout !== skin) setPosterLayout(skin)
      return
    }
    if (posterLayout !== "standard") setPosterLayout("standard")
    handleAppearance(p)
  }
  function handleCardSkin(skin: CardSkin) {
    setRememberedSkin(skin)
    if (posterLayout !== skin) setPosterLayout(skin)
  }

  const [advancedOpen, setAdvancedOpen] = useState(false)
  // Advanced disclosure for the detailed controls below: closed by default
  // (preset-first), body always mounted + hidden so no state is ever lost.
  const [detailsOpen, setDetailsOpen] = useState(false)
  const detailsBodyId = useId()

  // Test provider custom rating (sample fisso server-side, chiave mai esposta).
  const [crTestBusy, setCrTestBusy] = useState(false)
  const [crTestResult, setCrTestResult] = useState<{
    ok: boolean
    status: number | null
    ms: number
    ratings?: { id: string; name: string; value: number; format: string }[]
    error?: string
  } | null>(null)

  const customTestBlocked = testStaged === true && testDirty === true
  const runCustomRatingTest = async () => {
    if (customTestBlocked) return
    setCrTestBusy(true)
    setCrTestResult(null)
    try {
      // Flush dei default appena digitati: il test gira sulla config salvata.
      // Staged session: never flush (would bypass the global Save); the
      // button is disabled while dirty, and a clean session already matches
      // the saved truth so no flush is needed.
      if (!testStaged) await saveDefaults(ed)
      const res = await http("/api/custom-rating/test", { method: "POST" })
      setCrTestResult(res as typeof crTestResult)
    } catch {
      setCrTestResult({ ok: false, status: null, ms: 0, error: "unreachable" })
    } finally {
      setCrTestBusy(false)
    }
  }

  const customRatingTestErrorLabel = (code?: string) => {
    switch (code) {
      case "disabled": return t("ui.customRatingTestErrDisabled")
      case "no-endpoint": return t("ui.customRatingTestErrNoEndpoint")
      case "unsafe-endpoint": return t("ui.customRatingTestErrUnsafe")
      case "http-error": return t("ui.customRatingTestErrHttp")
      case "oversized": return t("ui.customRatingTestErrOversized")
      case "invalid-response": return t("ui.customRatingTestErrInvalid")
      default: return t("ui.customRatingTestErrUnreachable")
    }
  }

  const customRatingTestResult = crTestResult ? (
    <div className={`mt-2 p-2 rounded-lg border text-[11px] ${crTestResult.ok ? "bg-emerald-500/10 border-emerald-500/30" : "bg-red-500/10 border-red-500/30"}`}>
      {crTestResult.ok ? (
        <div className="space-y-1">
          <div className="font-semibold text-emerald-300">
            {t("ui.customRatingTestOk")} · {crTestResult.status} OK · {crTestResult.ms} ms
          </div>
          {crTestResult.ratings?.map((r) => (
            <div key={r.id} className="flex items-center justify-between text-zinc-200">
              <span className="truncate">{r.name}</span>
              <span className="font-mono ml-2 shrink-0">{formatRating(r.value, r.format as "decimal" | "percent")}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-red-300">
          {customRatingTestErrorLabel(crTestResult.error)}
          {crTestResult.status ? ` · ${crTestResult.status}` : ""} · {crTestResult.ms} ms
        </div>
      )}
    </div>
  ) : null

  // Quick-preset canonical transform reset: single shared source (no
  // duplicated constants/formulas — see src/lib/quick-visual-presets.ts).
  function quickTransformPatch(portrait: boolean): Partial<VisualPresetValues> {
    return sharedQuickTransformPatch(portrait)
  }

  // Lettura effettiva del target (portrait = flat, landscape = profilo ?? flat;
  // logo null esplicito preservato: undefined = eredita, null = auto/zero).
  const effTarget = <T,>(landKey: keyof LandscapeServerDefaults, flat: T): T =>
    isLandscape
      ? ((ed.landscape[landKey] as T | undefined) !== undefined
        ? (ed.landscape[landKey] as T)
        : flat)
      : flat

  function matchesQuickTransform(portrait: boolean): boolean {
    const qx = portrait ? DEFAULT_QUALITY_BADGE_OFFSET_X : DEFAULT_QUALITY_BADGE_OFFSET_X_LANDSCAPE
    const qy = portrait ? DEFAULT_QUALITY_BADGE_OFFSET_Y : DEFAULT_QUALITY_BADGE_OFFSET_Y_LANDSCAPE
    return (
      effTarget("blurEnabled", ed.defaultBlurEnabled) === NATURAL_GRADIENT_DEFAULTS.blurEnabled &&
      effTarget("gradientHeight", ed.defaultGradientHeight) === NATURAL_GRADIENT_DEFAULTS.gradientHeight &&
      effTarget("blurIntensity", ed.defaultBlurIntensity) === NATURAL_GRADIENT_DEFAULTS.blurIntensity &&
      effTarget("blurFade", ed.defaultBlurFade) === NATURAL_GRADIENT_DEFAULTS.blurFade &&
      effTarget("blurDarkness", ed.defaultBlurDarkness) === NATURAL_GRADIENT_DEFAULTS.blurDarkness &&
      effTarget("tintStrength", ed.defaultTintStrength) === NATURAL_GRADIENT_DEFAULTS.tintStrength &&
      effTarget("topShade", ed.defaultTopShade) === 50 &&
      effTarget("topShadeHeight", ed.defaultTopShadeHeight) === 25 &&
      effTarget("logoScale", ed.defaultLogoScale) === null &&
      effTarget("logoOffsetX", ed.defaultLogoOffsetX) === null &&
      effTarget("logoOffsetY", ed.defaultLogoOffsetY) === null &&
      effTarget("topBadgeScale", ed.defaultTopBadgeScale) === 100 &&
      effTarget("topBadgeOffsetX", ed.defaultTopBadgeOffsetX) === 0 &&
      effTarget("topBadgeOffsetY", ed.defaultTopBadgeOffsetY) === 0 &&
      effTarget("genreBadgeScale", ed.defaultGenreBadgeScale) === 100 &&
      effTarget("genreBadgeOffsetX", ed.defaultGenreBadgeOffsetX) === 0 &&
      effTarget("genreBadgeOffsetY", ed.defaultGenreBadgeOffsetY) === 0 &&
      // Per-item corrections are part of the ready recipe too: the look owns
      // the automatic item layout, so a live nudge means the tile no longer
      // matches its own thumbnail (same rule the gallery highlight uses).
      effTarget("badgeItemTransforms", ed.defaultBadgeItemTransforms) == null &&
      effTarget("qualityBadgeScale", ed.defaultQualityBadgeScale) === 100 &&
      effTarget("qualityBadgeOffsetX", ed.defaultQualityBadgeOffsetX) === qx &&
      effTarget("qualityBadgeOffsetY", ed.defaultQualityBadgeOffsetY) === qy &&
      effTarget("separateBadgeScale", ed.defaultSeparateBadgeScale) === getSeparateBadgeDefaultScale(undefined) &&
      effTarget("separateBadgeOffsetX", ed.defaultSeparateBadgeOffsetX) === 0 &&
      effTarget("separateBadgeOffsetY", ed.defaultSeparateBadgeOffsetY) === 0 &&
      effTarget("networkLogoScale", ed.defaultNetworkLogoScale) === 100 &&
      effTarget("networkLogoOffsetX", ed.defaultNetworkLogoOffsetX) === 0 &&
      effTarget("networkLogoOffsetY", ed.defaultNetworkLogoOffsetY) === 0
    )
  }

  // Ready canonical layout gate (standalone preset cards): a Fresh/Card
  // draft with matching badge visuals must never claim a Standard tile
  // (Fresh/Card are mutually exclusive ranking presentations).
  const readyLayoutStandard = posterLayout === "standard"

  // Shared canonical pins every ready look owns (their toggles/styles differ,
  // these never do): separate column off, full sash order, Inter font,
  // standard quality icons, full A/V set, network auto/follow, left side,
  // Coming Soon off and the follow-own-rank extra in the edited shape.
  // A tuned seed matching only the toggles never claims a tile.
  const matchesReadyCommonPins = (customOn: boolean): boolean =>
    (customRatings === customOn) &&
    !separateRatings &&
    getSeparateRatingsStyleForShape(separateRatingsStyle, isLandscape ? "landscape" : "poster") === DEFAULT_SEPARATE_RATINGS_STYLE &&
    effTarget("badgeFont", ed.defaultBadgeFont) === DEFAULT_BADGE_FONT &&
    effTarget("qualityBadgeStyle", ed.defaultQualityBadgeStyle) === DEFAULT_QUALITY_BADGE_STYLE &&
    effTarget("qualityGroupLayout", ed.defaultQualityGroupLayout) === DEFAULT_QUALITY_GROUP_LAYOUT &&
    JSON.stringify(effTarget("videoFormats", ed.defaultVideoFormats)) === JSON.stringify([...KNOWN_VIDEO_FORMATS]) &&
    JSON.stringify(sashOrder) === JSON.stringify([...DEFAULT_SASH_ORDER]) &&
    networkLogoPosition === "auto" &&
    effTarget("networkLogoFollowTitle", ed.defaultNetworkLogoFollowTitle) === true &&
    ribbonSide === "left" &&
    preRelease === false &&
    (isLandscape
      ? effTarget("extraBadgeStyle", ed.defaultExtraBadgeStyle) === EXTRA_BADGE_FOLLOW_RANK
      : ed.defaultExtraBadgeStyle == null)

  const isEssential =
    globalBadges &&
    badgeGenre &&
    badgeYear &&
    !badgeRating &&
    !badgeQuality &&
    !rankingBadges &&
    rankingBadgeStyle === "default" &&
    ribbonEnabled === false &&
    !networkLogo &&
    badgeStyle === "minimal" &&
    matchesReadyCommonPins(false) &&
    matchesQuickTransform(!isLandscape) &&
    readyLayoutStandard

  const isRatings =
    globalBadges &&
    !badgeGenre &&
    badgeYear &&
    badgeRating &&
    badgeQuality &&
    !rankingBadges &&
    rankingBadgeStyle === "default" &&
    ribbonEnabled === false &&
    !networkLogo &&
    badgeStyle === "pill" &&
    matchesReadyCommonPins(true) &&
    matchesQuickTransform(!isLandscape) &&
    readyLayoutStandard

  // User recipe: Completo = Nastro rank + minimal genre badge
  // (`rankingAppearanceValue("nastro")` + minimal `bs`, translated exactly).
  const isFull =
    globalBadges &&
    badgeGenre &&
    badgeYear &&
    badgeRating &&
    badgeQuality &&
    rankingBadges &&
    rankingBadgeStyle === "netflix" &&
    ribbonEnabled === true &&
    networkLogo &&
    badgeStyle === "minimal" &&
    matchesReadyCommonPins(true) &&
    matchesQuickTransform(!isLandscape) &&
    readyLayoutStandard

  // Same as the per-title behavior: in bottom, genre/year defaults are
  // render-suppressed but kept (back to Column restores them, never lost).
  // Gradino (`notch-*`): genere/anno NON sono soppressi (vivono nel gradino
  // alto), quindi i controlli restano attivi — solo il voto medio è sostituito.
  const defaultBottomActive =
    globalBadges &&
    badgeRating &&
    separateRatings &&
    isBottomSeparateRatingsStyle(separateRatingsStyle)
  const defaultNotchStep = defaultBottomActive && isNotchSeparateRatingsStyle(separateRatingsStyle)
  const defaultBottomMetaLocked = defaultBottomActive && !defaultNotchStep

  // Quick preset apply: SINGLE atomic target-aware patch con helpers existing
  // (come Apple/personali). Portrait congela l'effettivo landscape ereditato,
  // landscape scrive solo il profilo; globals (ratingSources/fit) e
  // delivery non mutati per isolamento. Ogni ready look applica la sua
  // ricetta canonica completa (QUICK_BADGE_PATCHES + reset canonico: nessun
  // pin visivo eredita il look precedente). Nessun nested `landscape` nel
  // desired: in landscape l'overlay è solo il patch derivato dai flat (mai
  // il profilo corrente sopra il reset). RatingSources NON resettate
  // (rimozione isolamento): tutti i ready preservano le fonti utente come
  // Apple/personali; i testi restano validi ("Punteggi IMDb/TMDB e qualità"
  // descrive il contenuto, non un reset).
  // Full only (`readyPin`): the canonical complete recipe
  // (QUICK_BADGE_PATCHES.full) plus the standalone-extra reset — the edited
  // shape returns to follow-own-rank instead of inheriting a tuned extra
  // style. Essential/Ratings share the same readyPin with their own canonical
  // recipes below; personal presets never pass it.
  // Ready looks: age classification AND "Mostra dove guardare" OFF in the edited shape.
  const readyAgeAndWatchOff = (
    live: Parameters<typeof withReadyPresetAgeOff>[0],
    isolated: Record<string, unknown>,
    shape: "portrait" | "landscape",
  ) => withReadyPresetWatchProvidersOff(withReadyPresetAgeOff(live, isolated, shape), shape)

  const applyQuickForTarget = (badgePatch: Partial<VisualPresetValues>, readyPin = false, meta?: { id: string; name: string }) => {
    const live = { ...captureVisualPreset(ed), landscape: ed.landscape }
    const desired = {
      ...badgePatch,
      ...quickTransformPatch(!isLandscape),
    } as unknown as VisualPresetValues
    const isolated = isLandscape ? applyLandscapeIsolated(live, desired) : applyPortraitIsolated(live, desired)
    // Ready looks leave the age classification OFF in the edited shape
    // (other shape effective preserved); Information re-enables it manually.
    // Ready canonical layout: the edited shape owns Standard (own ranking
    // mode, never inherits Fresh/Card); the other shape is frozen.
    const aged = readyAgeAndWatchOff(
      { defaultAgeBadge: ed.defaultAgeBadge, landscape: ed.landscape },
      isolated as unknown as Record<string, unknown>,
      isLandscape ? "landscape" : "portrait",
    )
    const laid = withReadyPresetLayoutStandard(
      ed,
      aged,
      isLandscape ? "landscape" : "portrait",
    )
    const staged = (readyPin
      ? withReadyPresetExtraStyleReset(laid, isLandscape ? "landscape" : "portrait", ed as unknown as { defaultExtraBadgeStyle?: unknown; landscape?: unknown })
      : laid) as unknown as VisualPresetValues
    ed.applyVisualPreset(
      staged,
      isLandscape ? "landscape" : "portrait",
      meta ? { ...meta, kind: "ready" } : undefined,
    )
  }

  // Essential/Ratings/Full share the single canonical recipes with the
  // Preset-tab gallery (QUICK_BADGE_PATCHES + transform reset): never
  // duplicated subsets — every entry point stages the identical snapshot.
  const applyEssential = () => {
    applyQuickForTarget(QUICK_BADGE_PATCHES.essential, true, { id: "essential", name: t("ui.configPresetEssential") })
  }

  const applyRatings = () => {
    applyQuickForTarget(QUICK_BADGE_PATCHES.ratings, true, { id: "ratings", name: t("ui.configPresetRatings") })
  }

  // Full shares the single canonical recipe with the Preset-tab gallery
  // (QUICK_BADGE_PATCHES.full + transform reset via quickLookDesired): never
  // a duplicated subset — both entry points stage the identical snapshot.
  const applyFull = () => {
    applyQuickForTarget(QUICK_BADGE_PATCHES.full, true, { id: "full", name: t("ui.configPresetFull") })
  }

  // Snapshot preset keys that live in the landscape profile: `defaultX` maps
  // to the `x` profile key. Everything else (rating sources, fit flags, …)
  // stays global. Logo alignment is Auto-only (never staged from a preset).
  // Delivery shape never follows a preset here.
  const PRESET_TO_LAND: Record<string, keyof LandscapeServerDefaults> = {
    defaultGlobalBadges: "globalBadges",
    defaultRankingBadges: "rankingBadges",
    defaultBadgeGenre: "badgeGenre",
    defaultBadgeYear: "badgeYear",
    defaultBadgeRating: "badgeRating",
    defaultBadgeQuality: "badgeQuality",
    defaultCustomRatings: "customRatings",
    defaultSeparateRatings: "separateRatings",
    defaultSeparateRatingsStyle: "separateRatingsStyle",
    defaultBadgeStyle: "badgeStyle",
    defaultRankingBadgeStyle: "rankingBadgeStyle",
    defaultBadgeFont: "badgeFont",
    defaultQualityBadgeStyle: "qualityBadgeStyle",
    defaultQualityGroupLayout: "qualityGroupLayout",
    defaultVideoFormats: "videoFormats",
    defaultSashOrder: "sashOrder",
    defaultNetworkLogo: "networkLogo",
    defaultNetworkLogoPosition: "networkLogoPosition",
    defaultPreRelease: "preRelease",
    defaultRibbonEnabled: "ribbonEnabled",
    defaultRibbonSide: "ribbonSide",
    defaultLogoScale: "logoScale",
    defaultLogoOffsetX: "logoOffsetX",
    defaultLogoOffsetY: "logoOffsetY",
    defaultBlurEnabled: "blurEnabled",
    defaultBlurIntensity: "blurIntensity",
    defaultBlurFade: "blurFade",
    defaultBlurDarkness: "blurDarkness",
    defaultTintStrength: "tintStrength",
    defaultTopShade: "topShade",
    defaultTopShadeHeight: "topShadeHeight",
    defaultGradientHeight: "gradientHeight",
    defaultTopBadgeScale: "topBadgeScale",
    defaultTopBadgeOffsetX: "topBadgeOffsetX",
    defaultTopBadgeOffsetY: "topBadgeOffsetY",
    defaultExtraBadgeScale: "extraBadgeScale",
    defaultExtraBadgeOffsetX: "extraBadgeOffsetX",
    defaultExtraBadgeOffsetY: "extraBadgeOffsetY",
    defaultGenreBadgeScale: "genreBadgeScale",
    defaultGenreBadgeOffsetX: "genreBadgeOffsetX",
    defaultGenreBadgeOffsetY: "genreBadgeOffsetY",
    defaultQualityBadgeScale: "qualityBadgeScale",
    defaultQualityBadgeOffsetX: "qualityBadgeOffsetX",
    defaultQualityBadgeOffsetY: "qualityBadgeOffsetY",
    defaultSeparateBadgeScale: "separateBadgeScale",
    defaultSeparateBadgeOffsetX: "separateBadgeOffsetX",
    defaultSeparateBadgeOffsetY: "separateBadgeOffsetY",
    // Per-ITEM corrections: part of the preset's own visual recipe, so the
    // landscape apply writes the snapshot value (built-ins carry `null` =
    // automatic). Without the mapping the profile kept the previous look's
    // corrections and the landscape poster stayed moved.
    defaultBadgeItemTransforms: "badgeItemTransforms",
    defaultNetworkLogoScale: "networkLogoScale",
    defaultNetworkLogoOffsetX: "networkLogoOffsetX",
    defaultNetworkLogoOffsetY: "networkLogoOffsetY",
  }

  // Snapshot highlight per target (recognition only, never apply/params):
  // portrait = mapped flats + applied globals, ignores the other-format
  // profile and delivery; landscape = preset-covered effective + applied
  // globals, ignores delivery and preserved keys absent from the preset
  // (e.g. extraBadgeStyle). Per-field comparison (no whole-object JSON:
  // nested key order is not canonical). Reuses existing helpers.
  const snapshotHighlightSource = captureVisualPreset(ed)
  /** Shape projection of a recipe, extra-tuning normalized (same on both
   *  sides of the highlight compare). */
  function highlightProjection(values: VisualPresetValues): Record<string, unknown> {
    const normalized = normalizePresetExtraTuning(values)
    return (isLandscape ? resolveEffectiveLandscape(normalized) : portraitPresetPatch(normalized)) as unknown as Record<string, unknown>
  }
  function snapshotFieldEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true
    if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a) === JSON.stringify(b)
    return false
  }
  function snapshotGlobalsMatch(cur: VisualPresetValues, preset: VisualPresetValues): boolean {
    // Logo alignment is Auto-only (no selector): never part of the match —
    // the staged session always carries null and legacy presets may not.
    return (
      snapshotFieldEqual(cur.defaultRatingSources, preset.defaultRatingSources) &&
      cur.defaultPortraitFitEnabled === preset.defaultPortraitFitEnabled &&
      cur.defaultLandscapeFitEnabled === preset.defaultLandscapeFitEnabled
    )
  }
  function matchesSnapshotPreset(preset: VisualPresetValues): boolean {
    if (!snapshotGlobalsMatch(snapshotHighlightSource, preset)) return false
    // Extra-tuning normalized on both sides first (effective extra per
    // axis): legacy looks without explicit extra compare by their own rank
    // tuning, modern explicit extra compares verbatim.
    return presetProjectionMatches(
      highlightProjection(snapshotHighlightSource),
      highlightProjection(preset),
    )
  }
  const isBetterPoster = matchesSnapshotPreset(BETTER_POSTER_VISUAL_DEFAULTS) && readyLayoutStandard

  // Apple builtin, stesso path isolato dei preset personali (mai lo snapshot
  // con globali condivisi di BetterPoster): portrait scrive solo i flat
  // mappati congelando l'effettivo dell'altro formato, landscape solo il
  // profilo. Fonti voti, logo align, fit flag e delivery restano intatti in
  // entrambi i target. `live` fonde il profilo RAW (extra fuori contratto,
  // es. chiavi server, sopravvivono all'apply); l'highlight confronta la
  // proiezione per forma (flat mappati in portrait, effettivo landscape in
  // orizzontale) sulle sole chiavi che il preset possiede: quelle che lascia
  // fuori restano ereditate all'apply per contratto (schema) e non possono
  // essere confrontate con il live.
  const appleLive = { ...captureVisualPreset(ed), landscape: ed.landscape }
  const appleHighlightSource = captureVisualPreset(ed)
  const isApple =
    presetProjectionMatches(
      highlightProjection(appleHighlightSource),
      highlightProjection(APPLE_VISUAL_DEFAULTS),
    ) && readyLayoutStandard
  const applyApple = () => {
    const isolated = isLandscape
      ? applyLandscapeIsolated(appleLive, APPLE_VISUAL_DEFAULTS)
      : applyPortraitIsolated(appleLive, APPLE_VISUAL_DEFAULTS)
    // Ready look: age classification OFF in the edited shape (other shape
    // effective preserved); Information re-enables it manually. Ready
    // canonical layout: the edited shape owns Standard (never inherits
    // Fresh/Card); the other shape is frozen.
    const aged = readyAgeAndWatchOff(
      { defaultAgeBadge: ed.defaultAgeBadge, landscape: ed.landscape },
      isolated as unknown as Record<string, unknown>,
      isLandscape ? "landscape" : "portrait",
    )
    const laid = withReadyPresetLayoutStandard(
      ed,
      aged,
      isLandscape ? "landscape" : "portrait",
    )
    // Ready independence: the standalone extra style returns to
    // follow-own-rank in the edited shape (never inherits a tuned style).
    // Portrait freezes the inheriting other-shape profile to the pre-edit
    // effective flat first (`ed`: appleLive is schema-stripped and drops the
    // standalone extra key), so the other format cannot move.
    const staged = withReadyPresetExtraStyleReset(
      laid,
      isLandscape ? "landscape" : "portrait",
      ed as unknown as { defaultExtraBadgeStyle?: unknown; landscape?: unknown },
    ) as unknown as VisualPresetValues
    ed.applyVisualPreset(staged, isLandscape ? "landscape" : "portrait", { id: "apple", name: t("ui.configPresetApple"), kind: "ready" })
  }

  // Snapshot presets apply to the edit target only: landscape-capable keys
  // go to the profile, truly shared globals go to root, delivery shape and
  // the preset's own nested landscape never touch anything else. Single
  // setLandscape call plus distinct root keys: no stale-merge loss.
  const applySnapshotForTarget = (values: VisualPresetValues, meta: { id: string; name: string }) => {
    if (!isLandscape) {
      // Portrait target: flats only; the existing landscape profile and the
      // delivery shape stay byte-identical. Ready look: age OFF in portrait,
      // inheriting landscape profile frozen to the pre-edit effective.
      // Ready canonical layout: portrait owns Standard (never inherits
      // Fresh/Card); an inheriting landscape profile freezes pre-edit.
      // Logo alignment stays Auto (never staged from a preset). Ready
      // independence: the standalone extra style returns to legacy null
      // (follow the preset's own rank) instead of inheriting a tuned style;
      // an inheriting landscape profile freezes the pre-edit effective flat
      // first (same shared overlay), so the other format cannot move.
      const aged = readyAgeAndWatchOff(
        { defaultAgeBadge: ed.defaultAgeBadge, landscape: ed.landscape },
        { ...values, defaultLogoAlign: null, defaultExtraBadgeStyle: null, landscape: ed.landscape, defaultPosterShape: ed.defaultPosterShape } as unknown as Record<string, unknown>,
        "portrait",
      )
      const laidSnap = withReadyPresetLayoutStandard(
        ed,
        aged,
        "portrait",
      )
      const staged = withReadyPresetExtraStyleReset(
        laidSnap,
        "portrait",
        ed as unknown as { defaultExtraBadgeStyle?: unknown; landscape?: unknown },
      ) as unknown as VisualPresetValues
      ed.applyVisualPreset(staged, "portrait", { ...meta, kind: "ready" })
      return
    }
    const landPatch: Partial<LandscapeServerDefaults> = {}
    for (const [k, v] of Object.entries(values)) {
      if (k === "defaultPosterShape" || k === "landscape") continue
      const lk = PRESET_TO_LAND[k]
      if (lk) (landPatch as Record<string, unknown>)[lk] = v
    }
    if (values.landscape) Object.assign(landPatch, values.landscape)
    // Ready look: age classification OFF in the edited (landscape) shape;
    // portrait flats stay byte-identical. Ready canonical layout: the
    // landscape profile owns Standard (never inherits Fresh/Card). Ready
    // independence: the profile extra style takes the explicit
    // follow-own-rank marker instead of inheriting a tuned flat.
    landPatch.ageBadge = false
    landPatch.posterLayout = "standard"
    landPatch.extraBadgeStyle = EXTRA_BADGE_FOLLOW_RANK
    // Legacy preset without profile extra: clear to null (follow the
    // preset's own landscape rank); explicit wins; flats untouched (the
    // other shape). No setLandscape materialization here: a full look
    // apply is not a single classifica edit.
    const clearedLandExtra = clearedExtraForPresetApply(
      { scale: landPatch.topBadgeScale, offsetX: landPatch.topBadgeOffsetX, offsetY: landPatch.topBadgeOffsetY },
      { scale: landPatch.extraBadgeScale, offsetX: landPatch.extraBadgeOffsetX, offsetY: landPatch.extraBadgeOffsetY },
    )
    if (clearedLandExtra) {
      landPatch.extraBadgeScale = clearedLandExtra.scale
      landPatch.extraBadgeOffsetX = clearedLandExtra.offsetX
      landPatch.extraBadgeOffsetY = clearedLandExtra.offsetY
    }
    ed.applyVisualPreset({
      landscape: landPatch,
      defaultWatchProvidersLandscape: false,
      defaultRatingSources: values.defaultRatingSources,
      // Logo alignment stays Auto (never staged from a preset, even a legacy
      // one carrying an explicit value); the staged session normalizes anyway.
      defaultLogoAlign: null,
      defaultPortraitFitEnabled: values.defaultPortraitFitEnabled,
      defaultLandscapeFitEnabled: values.defaultLandscapeFitEnabled,
    } as unknown as VisualPresetValues, "landscape", { ...meta, kind: "ready" })
  }

  const applyBetterPoster = () => {
    applySnapshotForTarget(BETTER_POSTER_VISUAL_DEFAULTS, { id: "better-poster", name: t("ui.configPresetBetterPoster") })
  }

  return (
    <div
      role={familyMode ? undefined : "tabpanel"}
      aria-label={
        familyMode
          ? undefined
          : mode === "information"
            ? t("ui.settingsTabInformation")
            : t("ui.badgeSection")
      }
      data-testid={familyMode ? "badge-family-content" : undefined}
      hidden={familyMode ? undefined : !active}
      className={`space-y-3.5 text-xs ${active ? "block animate-tab-fade-in" : "hidden"}`}
    >
      {/* Five-tab presentation: the two instances of this panel must be
          distinguishable (Information = on/off + categories, Badge = styles).
          The visible heading and the accessible name use the SAME existing
          tab keys, so no new strings and no screen-reader ambiguity. Legacy
          standalone/family views keep their previous layout. */}
      {mode !== undefined && !familyMode && (
        <h3 data-testid="badge-mode-heading" className="text-sm font-bold text-zinc-100 px-1">
          {mode === "information" ? t("ui.settingsTabInformation") : t("ui.settingsTabBadge")}
        </h3>
      )}
      {/* Preset-first: global scope, builtin looks, personal presets and
          quick toggles stay always visible; the full detailed controls live
          below inside the Advanced disclosure (legacy) or the unified
          element workspace (summary links out, family filters in). */}
      {unifiedView !== "family" && mode === undefined && (<>
      <p data-testid="settings-global-scope" className="text-[11px] text-zinc-400 leading-snug px-1">
        {t("ui.settingsGlobalDesc")}
      </p>
      <div {...famAttrs("auto")}>
        <PosterStyleCard
          title={t("ui.configPresetTitle")}
          desc={t("ui.configPresetDesc")}
          note={t("ui.configPresetUnofficialNote")}
          options={[
            { id: "essential", title: t("ui.configPresetEssential"), desc: t("ui.configPresetEssentialDesc"), active: isEssential, onApply: applyEssential },
            { id: "ratings", title: t("ui.configPresetRatings"), desc: t("ui.configPresetRatingsDesc"), active: isRatings, onApply: applyRatings },
            { id: "full", title: t("ui.configPresetFull"), desc: t("ui.configPresetFullDesc"), active: isFull, onApply: applyFull },
            { id: "better-poster", title: t("ui.configPresetBetterPoster"), desc: t("ui.configPresetBetterPosterDesc"), active: isBetterPoster, onApply: applyBetterPoster },
            { id: "apple", title: t("ui.configPresetApple"), desc: t("ui.configPresetAppleDesc"), active: isApple, onApply: applyApple },
          ]}
        />
      </div>
      {/* Personal presets sit right below the builtin selection (same edit
          target, same list guards) — never in a separate SettingsPanel slot. */}
      {presetsEnabled && <VisualPresetsSection shape={targetShape} enabled={presetsEnabled} />}
      {/* What to show: compact quick toggles over the existing shape-scoped
          setters (genre/year/rating/quality/rank/age only). Same values and
          same guards as the detailed controls (genre/year stay disabled while
          a bottom layout suppresses them, rank goes through the stashed
          bucket path); values are only ever written, never reset. */}
      <section aria-label={t("ui.posterStyleWhatToShow")} data-testid="poster-style-whattoshow" className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-2.5 shadow-sm">
        <span className="font-semibold text-zinc-200">{t("ui.posterStyleWhatToShow")}</span>
        <p className="text-[11px] text-zinc-400 -mt-1">{t("ui.posterStyleWhatToShowHint")}</p>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-testid="whattoshow-genre"
            aria-pressed={globalBadges && badgeGenre}
            disabled={defaultBottomMetaLocked}
            title={defaultBottomMetaLocked ? t("ui.separateRatingsBottomHint") : undefined}
            onClick={() => { if (defaultBottomMetaLocked) return; if (globalBadges && badgeGenre) setBadgeGenre(false); else { setGlobalBadges(true); setBadgeGenre(true) } }}
            className={`min-h-[44px] py-1.5 px-2 rounded-lg text-[11px] font-semibold transition duration-150 ${globalBadges && badgeGenre ? "bg-white/20 text-white shadow-sm" : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"} ${defaultBottomMetaLocked ? "cursor-not-allowed opacity-40" : "cursor-pointer"}`}
          >
            {t("ui.badgeGenre")}
          </button>
          <button
            type="button"
            data-testid="whattoshow-year"
            aria-pressed={globalBadges && badgeYear}
            disabled={defaultBottomMetaLocked}
            title={defaultBottomMetaLocked ? t("ui.separateRatingsBottomHint") : undefined}
            onClick={() => { if (defaultBottomMetaLocked) return; if (globalBadges && badgeYear) setBadgeYear(false); else { setGlobalBadges(true); setBadgeYear(true) } }}
            className={`min-h-[44px] py-1.5 px-2 rounded-lg text-[11px] font-semibold transition duration-150 ${globalBadges && badgeYear ? "bg-white/20 text-white shadow-sm" : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"} ${defaultBottomMetaLocked ? "cursor-not-allowed opacity-40" : "cursor-pointer"}`}
          >
            {t("ui.badgeYear")}
          </button>
          <button
            type="button"
            data-testid="whattoshow-rating"
            aria-pressed={globalBadges && badgeRating}
            onClick={() => { if (globalBadges && badgeRating) setBadgeRating(false); else { setGlobalBadges(true); setBadgeRating(true) } }}
            className={`min-h-[44px] py-1.5 px-2 rounded-lg text-[11px] font-semibold transition duration-150 cursor-pointer ${globalBadges && badgeRating ? "bg-white/20 text-white shadow-sm" : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"}`}
          >
            {t("ui.badgeRating")}
          </button>
          <button
            type="button"
            data-testid="whattoshow-quality"
            aria-pressed={badgeQuality}
            onClick={() => setBadgeQuality(!badgeQuality)}
            className={`min-h-[44px] py-1.5 px-2 rounded-lg text-[11px] font-semibold transition duration-150 cursor-pointer ${badgeQuality ? "bg-white/20 text-white shadow-sm" : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"}`}
          >
            {t("ui.badgeQuality")}
          </button>
          <button
            type="button"
            data-testid="whattoshow-rank"
            aria-pressed={rankingBadges && rankOn}
            onClick={() => { if (rankingBadges && rankOn) setRankBucket(false); else { setRankingBadges(true); setRankBucket(true) } }}
            className={`min-h-[44px] py-1.5 px-2 rounded-lg text-[11px] font-semibold transition duration-150 cursor-pointer ${rankingBadges && rankOn ? "bg-white/20 text-white shadow-sm" : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"}`}
          >
            {t("ui.sash_rank")}
          </button>
          <button
            type="button"
            data-testid="whattoshow-age"
            aria-pressed={globalBadges && ageBadge}
            onClick={() => { if (globalBadges && ageBadge) setAgeBadge(false); else { setGlobalBadges(true); setAgeBadge(true) } }}
            className={`min-h-[44px] py-1.5 px-2 rounded-lg text-[11px] font-semibold transition duration-150 cursor-pointer ${globalBadges && ageBadge ? "bg-white/20 text-white shadow-sm" : "bg-white/5 text-muted hover:bg-white/10 hover:text-zinc-200"}`}
          >
            {t("ui.ageBadge")}
          </button>
        </div>
      </section>
      </>)}
      {/* Advanced details: legacy standalone disclosure (mounted + hidden);
          summary shows only the single link into the unified workspace;
          family shows the filtered detail cards directly (no disclosure). */}
      <section data-testid={familyMode ? "badge-family-details" : "badge-advanced"}>
        {!familyMode && mode === undefined && (<>
        <button
          type="button"
          data-testid="badge-advanced-toggle"
          aria-expanded={unifiedView === "summary" ? false : detailsOpen}
          aria-controls={unifiedView === "summary" ? undefined : detailsBodyId}
          onClick={() => { if (unifiedView === "summary") onOpenAdvanced?.(); else setDetailsOpen((v) => !v) }}
          className="w-full flex items-center justify-between gap-2 px-1 py-1 min-h-[44px] cursor-pointer touch-manipulation"
        >
          <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-100">
            <SlidersHorizontal className="w-3.5 h-3.5 text-accent-orange" />
            {t("ui.badgeAdvancedTitle")}
          </span>
          <ChevronDown
            className={`w-4 h-4 text-zinc-400 transition-transform duration-200 ${
              detailsOpen ? "rotate-180" : ""
            }`}
          />
        </button>
        <p className="text-[11px] text-zinc-400 px-1 pb-1">{t("ui.badgeAdvancedHint")}</p>
        </>)}
        {unifiedView !== "summary" && (
        <div id={detailsBodyId} hidden={mode !== undefined ? false : (familyMode ? false : !detailsOpen)} className="space-y-3.5">
      {(mode === undefined || mode === "appearance") && hasVisualOverrides && (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={resetVisualOverrides}
            aria-label={`${t("ui.reset")} · ${t("ui.posterShapeLandscape")}`}
            title={t("ui.landscapeDefaultsHint")}
            className="shrink-0 text-[11px] font-semibold text-muted hover:text-zinc-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg px-2.5 py-1 transition-colors cursor-pointer"
          >
            {t("ui.reset")} · {t("ui.posterShapeLandscape")}
          </button>
        </div>
      )}
      {/* Two DISTINCT on/off selectors (Informazioni home, never merged), in
          this order: Classifiche first, then the extras master.
          - "Classifiche" owns the rank bucket only (the numeral appears only
            when the title actually has a rank); it never clears awards/extras.
          - "Badge extra" owns every OTHER top badge (awards, custom extras,
            upcoming/new/next-episode). OFF removes only those non-rank buckets,
            so the classification keeps following its own switch and turning
            extras back ON restores the prior rank state. Coming Soon keeps its
            own dedicated selector.
          The per-category order and the ranking style stay in the Badge tab. */}
      <div
        {...famAttrs("info")}
        data-testid="badge-master-switches"
        hidden={hideFor("rank", "genre", "info") || modeHide("information")}
        className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-2 shadow-sm"
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between py-1">
            <span className="text-zinc-300 font-medium flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-amber-500" />
              {t("ui.rankingsToggle")}
            </span>
            <Toggle
              value={rankMasterVisible}
              onChange={(v) => {
                setRankMaster(v)
              }}
              label={t("ui.rankingsToggle")}
            />
          </div>
          <p className="text-[11px] text-zinc-400 leading-snug -mt-1">{t("ui.rankingsToggleHint")}</p>
          {/* Freccia di movimento JW (verde su / rossa giù) dentro il badge classifica: opt-in, default OFF. */}
          {rankMasterVisible && (
            <div className="pl-3 border-l-2 border-surface2 ml-1 animate-fade-in" title={t("ui.rankTrendHint")}>
              <div className="flex items-center justify-between py-1">
                <span className="text-zinc-300 text-[12px]">{t("ui.rankTrendLabel")}</span>
                <Toggle
                  value={isLandscape ? ed.defaultRankTrendLandscape === true : ed.defaultRankTrend === true}
                  onChange={isLandscape ? ed.setDefaultRankTrendLandscape : ed.setDefaultRankTrend}
                  label={t("ui.rankTrendLabel")}
                />
              </div>
              <p className="text-[11px] text-zinc-400 leading-snug">{t("ui.rankTrendHint")}</p>
            </div>
          )}
          <div className="flex items-center justify-between py-1">
            <span className="text-zinc-300 font-medium flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5 text-amber-400" />
              {t("ui.badgeExtraToggle")}
            </span>
            <Toggle
              value={extraMasterVisible}
              onChange={(v) => {
                setExtraMaster(v)
              }}
              label={t("ui.badgeExtraToggle")}
            />
          </div>
          <p className="text-[11px] text-zinc-400 leading-snug -mt-1">{t("ui.badgeExtraToggleHint")}</p>
        </div>
      </div>

      {/* Advanced: global top-badge priority (a single badge wins). Lives in
          the Informazioni tab right next to the two on/off masters (the same
          state/logic); the ranking style stays in the Badge tab. */}
      <div {...famAttrs("info")} hidden={hideFor("rank", "info") || modeHide("information")} data-testid="badge-priority-order" className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-1.5 shadow-sm">
        <div className="pt-1">
          {/* The pointer text ("order only — switch categories in
              Information") belongs to the order-only surfaces: on
              Informazioni the masters it points at are already on screen. */}
          {mode !== "information" && (
            <p className="text-[10px] text-muted italic leading-tight pb-1">{t("ui.badgePriorityOrderHint")}</p>
          )}
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            aria-expanded={advancedOpen}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-surface2/70 hover:bg-surface2 text-zinc-200 hover:text-foreground border border-surface2 transition cursor-pointer"
          >
            <span className="text-[11px] font-semibold">{t("ui.advancedBadgePriority")}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 ${
                advancedOpen ? "rotate-180" : ""
              }`}
            />
          </button>
          <p className="text-[10px] text-muted italic leading-tight mt-1">{t("ui.singleBadgeHint")}</p>
          {advancedOpen && (
          <div className="space-y-1.5 pt-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted block">
              {t("ui.sashTitle")}
            </span>
            <div className="space-y-1.5">
              {(() => {
                const sash = sashOrder ?? [...DEFAULT_SASH_ORDER]
                // Enabled buckets in saved order, disabled ones appended canonically.
                const ordered: SashBucket[] = [...sash, ...SASH_BUCKETS.filter((b) => !sash.includes(b))]
                const drop = (target: SashBucket) => {
                  if (sashDrag && sashDrag !== target) {
                    setSashOrder(moveSashItem(sash, sashDrag, sash.indexOf(target)))
                  }
                  setSashDrag(null)
                }
                return ordered.map((b) => {
                  const isOn = sash.includes(b)
                  const dragging = sashDrag === b
                  return (
                    <div key={b}
                         draggable={isOn}
                         onDragStart={() => { if (isOn) setSashDrag(b) }}
                         onDragEnd={() => setSashDrag(null)}
                         onDragOver={isOn ? (e) => e.preventDefault() : undefined}
                         onDrop={isOn ? (e) => { e.preventDefault(); drop(b) } : undefined}
                         className={`flex items-center justify-between gap-1 rounded-md select-none ${dragging ? "opacity-40" : ""} ${sashDrag && !dragging && isOn ? "outline outline-1 outline-accent/30" : ""}`}>
                      <span className="inline-flex items-center gap-1 min-w-0">
                        {isOn && (
                          <span title={t("ui.dragOne")}
                                className="pointer-coarse:hidden cursor-grab active:cursor-grabbing p-1 rounded-md hover:bg-white/10 text-muted hover:text-accent transition-colors">
                            <Menu className="w-4 h-4 stroke-[2.5]" />
                          </span>
                        )}
                        <span className={`text-zinc-300 font-medium ${isOn ? "" : "opacity-50"}`}>{t(`ui.sash_${b}`)}</span>
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        {mode === "information" ? (
                          <span className={`text-[10px] font-mono px-1 ${isOn ? "text-zinc-300" : "text-zinc-600"}`}>{isOn ? `#${sash.indexOf(b) + 1}` : "—"}</span>
                        ) : (
                        <Toggle
                          value={isOn}
                          onChange={(v) => toggleBucket(b, v)}
                          label={t(`ui.sash_${b}`)}
                        />
                        )}
                      </span>
                    </div>
                  )
                })
              })()}
            </div>
          </div>
          )}
        </div>
      </div>

      {/* Generale: the badge font applies to every badge, so it opens the Badge tab. */}
      {mode === "appearance" && fontActive && (
      <div hidden={hideFor("genre")} data-testid="badge-common-font-wrap">
        <CommonFontCard shape={targetShape} onPreviewFamilyChange={onPreviewFamilyChange} flags={effFlags} />
      </div>
      )}

      {/* CARD Classifica: ONLY the rank badge selector. Rendered FIRST in the
          Badge tab (hidden on Informazioni) so rankings stay on top in both
          tabs; the two on/off masters above own the visibility. */}
      <div {...famAttrs("rank")} hidden={hideFor("rank") || modeHide("appearance")} data-testid="badge-classifica-card" className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-3 shadow-sm">
        <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
          <Trophy className="w-3.5 h-3.5 text-amber-500" />
          {t("ui.rankFamily")}
        </span>
        <p className="text-[11px] text-zinc-400 italic -mt-1">{t("ui.badgeDefaultsHint")}</p>

        <div className="pt-1">
          <RankingAppearanceSelector
            appearance={appearance}
            variant={variant}
            ribbonVariant={ribbonVariant}
            side={ribbonSide}
            onAppearance={handleAppearance}
            onVariant={handleVariant}
            onRibbonVariant={handleRibbonVariant}
            onSide={(s) => setRibbonSide(s)}
            {...(showUnifiedPresentation
              ? {
                  presentation,
                  onPresentation: handlePresentation,
                  cardSkin: isCardSkin(posterLayout) ? posterLayout : rememberedSkin,
                  onCardSkin: handleCardSkin,
                }
              : {})}
          />
          {showUnifiedPresentation && (presentation === "fresh" || presentation === "card") && (
            <p className="text-[10px] text-zinc-500 leading-relaxed select-none">
              {t(presentation === "card" ? "ui.posterLayoutScopeHint" : "ui.posterFreshScopeHint")}
            </p>
          )}
        </div>
      </div>

      {/* Style & Presets: genre style, extra style (preset cards moved above) */}
      <BadgeGroup id="style" title={t("ui.badgeGroupStyle")} icon={Palette} defaultOpen bare={modeBare} hidden={hideFor("logo", "genre", "info")}>

      {/* Standalone only: five-tab settings own the layout via the unified choice. */}
      {!familyMode && mode === undefined && (
      <div data-testid="poster-layout-card" hidden={hideFor("logo")} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-1.5 shadow-sm">
        <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-accent-orange" />
          {t("ui.posterLayout")}
        </span>
        <PosterLayoutSelector value={posterLayout} onChange={(v) => setPosterLayout(v)} />
        {(posterLayout === "fresh" || isCardSkin(posterLayout)) && (
          <p className="text-[10px] text-zinc-500 leading-relaxed select-none">
            {t(isCardSkin(posterLayout) ? "ui.posterLayoutScopeHint" : "ui.posterFreshScopeHint")}
          </p>
        )}
      </div>
      )}

      {mode === "appearance" ? (
        <>
          {orderActiveFirst([
            // Ordine: Classifica (card sopra) -> extra -> genere/rating/anno -> layout rating separati.
            {
              active: extraStyleActive,
              value: (
                <div key="extra" hidden={hideFor("info")} data-testid="badge-extra-style-wrap">
                  <AvailabilityGate active name={t("ui.extraBadgeStyle")} hint="" testId="badge-extra-style">
                    {extraStyleCard}
                  </AvailabilityGate>
                </div>
              ),
            },
            {
              active: genreStyleActive,
              value: (
                <div key="genre" hidden={hideFor("genre")} data-testid="badge-genre-style-wrap">
                  <AvailabilityGate active name={t("ui.styleGenreBadge")} hint="" testId="badge-genre-style">
                    <GenreStyleSection shape={targetShape} onPreviewFamilyChange={onPreviewFamilyChange} styleDisabled={!genreStyleActive} showFont={false} />
                  </AvailabilityGate>
                </div>
              ),
            },
          ].filter((it) => it.active))}
        </>
      ) : (
        <>
          <div hidden={hideFor("info") || modeHide("appearance")} data-testid="badge-extra-style-wrap">
            {extraStyleCard}
          </div>
          <div hidden={hideFor("genre") || modeHide("appearance")} data-testid="badge-genre-style-wrap">
            <GenreStyleSection shape={targetShape} onPreviewFamilyChange={onPreviewFamilyChange} />
          </div>
        </>
      )}
      {/* Logo-block alignment is Auto-only: no selector is rendered here (nor
          in any other settings home). Portraits render centered and landscapes
          left by server contract; the staged session normalizes stored
          explicit values to null and the single Save clears them. */}
      </BadgeGroup>

      {/* Base content: genre/year toggles, ratings */}
      <BadgeGroup id="base" title={t("ui.badgeGroupBase")} icon={Layers} defaultOpen bare={modeBare} hidden={hideFor("genre", "ratings")}>

      {/* Base genre/year toggles (info family kept for the preview sample) */}
      <div {...famAttrs("info")} hidden={hideFor("genre") || modeHide("information")} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-3 shadow-sm">
        <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-accent-orange" />
          {t("ui.titleInfoFamily")}
        </span>

        {/* Master Toggle Genere / Rating */}
        <div className="space-y-2">
          <div className="flex items-center justify-between py-1">
            <span className="text-zinc-300 font-medium flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5 text-amber-400" />
              {t("ui.genreRatingBadge")}
            </span>
            <Toggle
              value={globalBadges}
              onChange={(v) => {
                setGlobalBadges(v)
              }}
              label={t("ui.genreRatingBadge")}
            />
          </div>

          {/* Sub-controlli Genere / Anno / Voto */}
          {globalBadges && (
            <div className="pl-3 py-1 space-y-2 border-l-2 border-surface2 ml-1 animate-fade-in">
              <fieldset disabled={defaultBottomMetaLocked} className="contents">
              <div className="flex items-center justify-between" title={defaultBottomMetaLocked ? t("ui.separateRatingsBottomHint") : undefined} aria-disabled={defaultBottomMetaLocked || undefined}>
                <span className="text-muted">{t("ui.badgeGenre")}</span>
                <Toggle
                  value={badgeGenre}
                  onChange={(v) => {
                    if (!defaultBottomMetaLocked) setBadgeGenre(v)
                  }}
                  label={t("ui.badgeGenre")}
                  disabled={defaultBottomMetaLocked}
                />
              </div>
              <div className="flex items-center justify-between" title={defaultBottomMetaLocked ? t("ui.separateRatingsBottomHint") : undefined} aria-disabled={defaultBottomMetaLocked || undefined}>
                <span className="text-muted">{t("ui.badgeYear")}</span>
                <Toggle
                  value={badgeYear}
                  onChange={(v) => {
                    if (!defaultBottomMetaLocked) setBadgeYear(v)
                  }}
                  label={t("ui.badgeYear")}
                  disabled={defaultBottomMetaLocked}
                />
              </div>
              </fieldset>
              {/* Icona tipo film/serie: glifo davanti alla riga; verticale e landscape indipendenti (segue la forma in modifica). */}
              <div className="flex items-center justify-between" title={t("ui.typeIconHint")}>
                <span className="text-muted">{t("ui.typeIconLabel")}</span>
                <Toggle
                  value={isLandscape ? ed.defaultTypeIconLandscape === true : ed.defaultTypeIcon === true}
                  onChange={isLandscape ? ed.setDefaultTypeIconLandscape : ed.setDefaultTypeIcon}
                  label={t("ui.typeIconLabel")}
                />
              </div>
              <p className="text-[11px] text-zinc-400 leading-snug -mt-1">{t("ui.typeIconHint")}</p>
            </div>
          )}

          {/* Genere abbreviato: opzione estetica staccata dal gruppo
              genere/anno/icona tipo, sopra "genere e voto in alto". */}
          {globalBadges && (
            <fieldset disabled={defaultBottomMetaLocked} className="contents">
              <div className="pt-2 mt-1 border-t border-surface2/50 space-y-1">
                <div className="flex items-center justify-between py-1" title={t("ui.badgeGenreShortHint")}>
                  <span className="text-zinc-300 font-medium">{t("ui.badgeGenreShort")}</span>
                  <Toggle
                    value={badgeGenreShort}
                    onChange={(v) => setBadgeGenreShort(v)}
                    label={t("ui.badgeGenreShort")}
                    disabled={defaultBottomMetaLocked}
                  />
                </div>
                <p className="text-[11px] text-zinc-400 leading-snug -mt-1">{t("ui.badgeGenreShortHint")}</p>
              </div>
            </fieldset>
          )}

          {/* Posizione automatica (non un altro badge): blocco separato con
              descrizione visibile. Solo verticale: il render la ignora in landscape. */}
          {globalBadges && !isLandscape && (
            <div className="pt-2 mt-1 border-t border-surface2/50 space-y-1">
              <div className="flex items-center justify-between py-1">
                <span className="text-zinc-300 font-medium flex items-center gap-1.5">
                  <ArrowUpToLine className="w-3.5 h-3.5 text-sky-400" />
                  {t("ui.genreTopWhenFree")}
                </span>
                <Toggle
                  value={ed.defaultGenreTopWhenFree}
                  onChange={(v) => ed.setDefaultGenreTopWhenFree(v)}
                  label={t("ui.genreTopWhenFree")}
                />
              </div>
              <p className="text-[11px] text-zinc-400 leading-snug -mt-1">{t("ui.genreTopWhenFreeHint")}</p>
            </div>
          )}

          </div>
        </div>

      {/* CARD Ratings: vote, separate, sources, custom. Visibility lives ONLY
          in Information: the separate style picker owns a dedicated appearance
          wrapper below, so in appearance this card would render as an orphan
          shell (title with every control hidden) — it stays mounted + hidden
          for state, never visible. */}
      <div {...famAttrs("ratings")} hidden={hideFor("ratings") || modeHide("information")} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-3 shadow-sm">
        <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
          <Star className="w-3.5 h-3.5 text-amber-400" />
          {t("ui.ratingsFamily")}
        </span>
        <div className="space-y-2">
          {globalBadges && (
            <div hidden={mode !== undefined && mode !== "information" ? true : undefined} className="pl-3 py-1 space-y-2 border-l-2 border-surface2 ml-1 animate-fade-in">
              <div className="flex items-center justify-between">
                <span className="text-muted">{t("ui.badgeRating")}</span>
                <Toggle
                  value={badgeRating}
                  onChange={(v) => {
                    setBadgeRating(v)
                  }}
                  label={t("ui.badgeRating")}
                />
              </div>
              {badgeRating && (
                <div className="flex items-center justify-between" title={t("ui.separateRatingsHint")}>
                  <span className="text-muted">{t("ui.separateRatings")}</span>
                  <Toggle value={separateRatings} onChange={(v) => setSeparateRatings(v)} label={t("ui.separateRatings")} />
                </div>
              )}
              {badgeRating && <p className="text-[11px] text-zinc-400 leading-snug -mt-1">{t("ui.separateRatingsHint")}</p>}
              {badgeRating && separateRatings && (
                <div className="flex items-center justify-between" title={t("ui.separateNativeScaleHint")}>
                  <span className="text-muted">{t("ui.separateNativeScale")}</span>
                  <Toggle value={ed.defaultSeparateNativeScale} onChange={ed.setDefaultSeparateNativeScale} label={t("ui.separateNativeScale")} />
                </div>
              )}
              {badgeRating && separateRatings && <p className="text-[11px] text-zinc-400 leading-snug -mt-1">{t("ui.separateNativeScaleHint")}</p>}
              {badgeRating && separateRatings && mode === undefined && separateStylePicker}

              {/* Rating sources stay global in both targets. Legacy path only:
                  family mode owns a dedicated Sources card (always accessible,
                  no rating/master gate on the container). */}
              {!familyMode && badgeRating && (mode === undefined || mode === "information") && (
                <div className="pt-2 pb-1 space-y-2 border-t border-surface2/50">
                  <button
                    type="button"
                    onClick={() => setSourcesOpen((prev) => !prev)}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-surface2/70 hover:bg-surface2 text-zinc-200 hover:text-foreground border border-surface2 transition group cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold">
                      <Star className="w-3 h-3 text-amber-400 fill-amber-400/30" />
                      <span>{t("ui.ratingSources")}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-accent-orange/15 text-accent-orange font-semibold border border-accent-orange/30">
                        {(ed.defaultRatingSources ?? ["imdb", "tmdb"]).length}/{UI_RATING_SOURCES.length}
                      </span>
                    </span>
                    <span className="flex items-center gap-1 text-[10px] text-muted group-hover:text-zinc-200 font-medium">
                      <span>{sourcesOpen ? t("ui.close") : t("ui.configure")}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 ${
                          sourcesOpen ? "rotate-180" : ""
                        }`}
                      />
                    </span>
                  </button>

                  {sourcesOpen && (
                    <div className="space-y-2 pt-0.5 animate-fade-in">
                      <div className="flex items-center justify-between px-0.5">
                        <span className="text-[10px] text-muted leading-tight">
                          {t("ui.ratingSourcesHint")}
                        </span>
                        <div className="flex items-center gap-1.5 text-[10px] shrink-0 ml-2">
                          <button
                            type="button"
                            onClick={() => {
                              const all = UI_RATING_SOURCES.map((s) => s.id)
                              ed.setDefaultRatingSources(all)
                            }}
                            className="text-accent-orange hover:underline font-semibold transition-colors cursor-pointer"
                          >
                            {t("ui.enableAll")}
                          </button>
                          <span className="text-zinc-600">·</span>
                          <button
                            type="button"
                            onClick={() => {
                              const def = ["imdb"]
                              ed.setDefaultRatingSources(def)
                            }}
                            className="text-muted hover:text-zinc-200 transition-colors cursor-pointer"
                          >
                            {t("ui.sourcesImdbOnly")}
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-0.5">
                        {UI_RATING_SOURCES.map((s) => {
                          const current = ed.defaultRatingSources ?? ["imdb", "tmdb"]
                          const isSelected = current.includes(s.id)
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => {
                                if (isSelected) {
                                  if (current.length > 1) {
                                    const updated = current.filter((x) => x !== s.id)
                                    ed.setDefaultRatingSources(updated)
                                  }
                                } else {
                                  const updated = [...current, s.id]
                                  ed.setDefaultRatingSources(updated)
                                }
                              }}
                              className={`flex items-center justify-between px-2 py-1.5 rounded-lg text-[10.5px] transition duration-150 border cursor-pointer ${
                                isSelected
                                  ? "bg-accent-orange/[0.12] border-accent-orange/35 text-zinc-100 font-medium shadow-sm"
                                  : "bg-white/[0.03] border-white/[0.04] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 hover:border-white/[0.08]"
                              }`}
                            >
                              <span className="flex items-center gap-1.5 truncate">
                                <RatingSourceIcon id={s.id} className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{t(s.labelKey)}</span>
                              </span>
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ml-1 transition-colors ${
                                  isSelected ? "bg-accent-orange shadow-sm shadow-accent-orange/50" : "bg-zinc-700"
                                }`}
                              />
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {/* Voti Personalizzati */}
          {!familyMode && (mode === undefined || mode === "information") && (
          <div className="pt-1">
            <div className="flex items-center justify-between" title={t("ui.customRatingsHint")}>
              <span className="text-zinc-300 font-medium flex items-center gap-1.5">
                <Star className="w-3.5 h-3.5 text-teal-400" />
                {t("ui.customRatings")}
              </span>
              <Toggle
                value={customRatings}
                onChange={(v) => {
                  setCustomRatings(v)
                }}
                label={t("ui.customRatings")}
              />
            </div>

            {customRatings && (
              <div className="pl-3 py-1 space-y-2 border-l-2 border-surface2 ml-1 animate-fade-in mt-1.5">
                <div>
                  <label className="text-[11px] text-muted block mb-1">{t("ui.customRatingEndpoint")}</label>
                  <input
                    type="url"
                    value={ed.defaultCustomRatingEndpoint ?? ""}
                    onChange={(e) => ed.setDefaultCustomRatingEndpoint(e.target.value)}
                    placeholder="https://example.com/ratings/{imdbId}"
                    maxLength={500}
                    // Machine-readable provider URL: always LTR even under RTL document.
                    dir="ltr"
                    className="w-full text-xs font-mono py-1.5 px-2.5 rounded-lg bg-black/40 border border-white/10 text-foreground placeholder-zinc-600 focus:outline-none focus:border-teal-500/50"
                  />
                </div>
                <p className="text-[11px] text-zinc-400 italic">{t("ui.customRatingKeyHint")}</p>
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={crTestBusy || customTestBlocked}
                    title={customTestBlocked ? t("ui.customRatingSaveFirstHint") : undefined}
                    onClick={runCustomRatingTest}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/30 hover:bg-teal-500/25 disabled:opacity-50 transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    {crTestBusy ? t("ui.customRatingTesting") : t("ui.customRatingTest")}
                  </button>
                  {customTestBlocked && (
                    <p className="text-[10px] text-zinc-500 italic leading-tight pt-1">{t("ui.customRatingSaveFirstHint")}</p>
                  )}
                  {customRatingTestResult}
                </div>
              </div>
            )}
          </div>
          )}
          </div>
        </div>
      {/* Separate style: appearance-own home (never inside the
          information-hidden visibility wrapper above). Visibility lives ONLY
          in Information; the root ratings card stays mounted in both tabs. */}
      {(mode !== "appearance" || separateStyleActive) && (
      <div hidden={hideFor("ratings") || (mode !== "appearance" ? true : undefined)} data-testid="badge-separate-style-wrap">
        {mode === "appearance" && separateStyleActive && (
          <AvailabilityGate active name={t("ui.separateRatingsStyle")} hint="" testId="badge-separate-style">
            <div className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-1.5 shadow-sm">
              {separateStylePicker}
            </div>
          </AvailabilityGate>
        )}
      </div>
      )}
      </BadgeGroup>
      {/* Sources-only card (family mode): rating sources + custom provider,
          always accessible even when rating/master off; setter semantics
          unchanged. Legacy standalone keeps the in-card gated version. */}
      {familyMode && (
      <div data-testid="badge-sources-card" hidden={hideFor("sources")} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-3 shadow-sm">
        <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
          <Star className="w-3.5 h-3.5 text-amber-400" />
          {t("ui.ratingSources")}
        </span>
        <p className="text-[11px] text-zinc-400 italic -mt-1">{t("ui.ratingSourcesHint")}</p>
        <div className="flex items-center gap-1.5 text-[10px]">
          <button type="button" onClick={() => ed.setDefaultRatingSources(UI_RATING_SOURCES.map((s) => s.id))} className="text-accent-orange hover:underline font-semibold cursor-pointer">{t("ui.enableAll")}</button>
          <span className="text-zinc-600">·</span>
          <button type="button" onClick={() => ed.setDefaultRatingSources(["imdb"])} className="text-muted hover:text-zinc-200 cursor-pointer">{t("ui.sourcesImdbOnly")}</button>
        </div>
        <div className="grid grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-0.5">
          {UI_RATING_SOURCES.map((s) => {
            const current = ed.defaultRatingSources ?? ["imdb", "tmdb"]
            const isSelected = current.includes(s.id)
            return (
              <button key={s.id} type="button" onClick={() => {
                if (isSelected) { if (current.length > 1) ed.setDefaultRatingSources(current.filter((x) => x !== s.id)) }
                else ed.setDefaultRatingSources([...current, s.id])
              }} className={`flex items-center justify-between px-2 py-1.5 rounded-lg text-[10.5px] border cursor-pointer ${isSelected ? "bg-accent-orange/[0.12] border-accent-orange/35 text-zinc-100" : "bg-white/[0.03] border-white/[0.04] text-zinc-400"}` }>
                <span className="flex items-center gap-1.5 truncate"><RatingSourceIcon id={s.id} className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{t(s.labelKey)}</span></span>
                <span className={`w-2 h-2 rounded-full shrink-0 ml-1 ${isSelected ? "bg-accent-orange" : "bg-zinc-700"}`} />
              </button>
            )
          })}
        </div>
        <div className="pt-1 border-t border-surface2/50">
          <div className="flex items-center justify-between" title={t("ui.customRatingsHint")}>
            <span className="text-zinc-300 font-medium flex items-center gap-1.5"><Star className="w-3.5 h-3.5 text-teal-400" />{t("ui.customRatings")}</span>
            <Toggle value={customRatings} onChange={(v) => setCustomRatings(v)} label={t("ui.customRatings")} />
          </div>
          {customRatings && (
            <div className="pl-3 py-1 space-y-2 border-l-2 border-surface2 ml-1 mt-1.5">
              <label className="text-[11px] text-muted block mb-1">{t("ui.customRatingEndpoint")}</label>
              <input type="url" value={ed.defaultCustomRatingEndpoint ?? ""} onChange={(e) => ed.setDefaultCustomRatingEndpoint(e.target.value)} placeholder="https://example.com/ratings/{imdbId}" maxLength={500} dir="ltr" className="w-full text-xs font-mono py-1.5 px-2.5 rounded-lg bg-black/40 border border-white/10 text-foreground placeholder-zinc-600 focus:outline-none focus:border-teal-500/50" />
              <p className="text-[11px] text-zinc-400 italic">{t("ui.customRatingKeyHint")}</p>
              <button type="button" disabled={crTestBusy || customTestBlocked} title={customTestBlocked ? t("ui.customRatingSaveFirstHint") : undefined} onClick={runCustomRatingTest} className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/30 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed">{crTestBusy ? t("ui.customRatingTesting") : t("ui.customRatingTest")}</button>
              {customTestBlocked && (
                <p className="text-[10px] text-zinc-500 italic leading-tight pt-1">{t("ui.customRatingSaveFirstHint")}</p>
              )}
              {customRatingTestResult}
            </div>
          )}
        </div>
      </div>
      )}

      {/* Special overlays: sash, network, prerelease. The Classifica card is
          rendered FIRST, above the macro-groups, so the Badge tab opens on the
          ranking look (it stays hidden on the Informazioni tab). */}
      <BadgeGroup id="overlay" title={t("ui.badgeGroupOverlay")} icon={Trophy} defaultOpen={familyMode ? true : false} bare={modeBare} hidden={hideFor("rank", "info", "logo") || modeHide("information")}>

      {/* Sash categories (info family kept for the preview sample). Award and
          extra are owned by the "badge extra" master above (one unit); rank is
          the "classifiche" master. Time-sensitive categories stay individual. */}
      <div {...famAttrs("info")} hidden={hideFor("rank", "info") || modeHide("information")} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-1.5 shadow-sm">
        <span className="text-[11px] text-muted font-medium block">{t("ui.sashTitle")}</span>
        <div className="space-y-1.5">
          {(["upcoming", "new"] as const).map((b) => (
            <div key={b} className="flex items-center justify-between">
              <span className="text-muted">{t(`ui.sash_${b}`)}</span>
              <Toggle
                value={sashOrder.includes(b)}
                onChange={(v) => toggleBucket(b, v)}
                label={t(`ui.sash_${b}`)}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Coming Soon: release state only. The angular ribbon follows the
          shared legacy ribbon flag (no independent switch on purpose). */}
      <div {...famAttrs("info")} hidden={hideFor("info") || modeHide("information")} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-1.5 shadow-sm" title={t("ui.preReleaseHint")}>
        <div className="flex items-center justify-between">
          <span className="text-zinc-300 font-medium flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-orange-400" />
            {t("ui.preRelease")}
          </span>
          <Toggle
            value={preRelease}
            onChange={(v) => {
              setPreRelease(v)
            }}
            label={t("ui.preRelease")}
          />
        </div>
        <p className="text-[11px] text-zinc-400 leading-snug">{t("ui.preReleaseHint")}</p>
        <div className="space-y-1.5 pt-1.5 border-t border-surface2/60">
          {([
            { key: "blur", label: t("ui.preFxBlur"), off: !preRelease },
            { key: "gray", label: t("ui.preFxGray"), off: !preRelease },
            // Il logo è un modificatore del grigio: senza grigio non fa nulla.
            { key: "logo", label: t("ui.preFxLogo"), off: !preRelease || !preFx.gray },
          ] as const).map((o) => (
            <div key={o.key} className={`flex items-center justify-between pl-5 ${o.off ? "opacity-50" : ""}`}>
              <span className="text-zinc-300 text-xs">{o.label}</span>
              <Toggle
                value={preFx[o.key]}
                disabled={o.off}
                label={o.label}
                onChange={(v) => ed.setDefaultPreEffects(serializePreEffects({ ...preFx, [o.key]: v }))}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Network logo (quality family kept, overlay placement only) */}
      <div {...famAttrs("quality")} hidden={hideFor("logo") || modeHide("information")} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-2 shadow-sm">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-zinc-300 font-medium flex items-center gap-1.5">
              <Tv className="w-3.5 h-3.5 text-sky-400" />
              {t("ui.networkLogo")}
            </span>
            <Toggle
              value={networkLogo}
              onChange={(v) => {
                setNetworkLogo(v)
              }}
              label={t("ui.networkLogo")}
            />
          </div>
          <p className="text-[11px] text-zinc-400 leading-snug -mt-1">{t("ui.networkLogoHint")}</p>

          {/* "Dove guardare": space-wide (flat), staged like the other defaults. */}
          <div className="flex items-center justify-between border-t border-white/10 pt-2">
            <span className="text-zinc-300 font-medium">{t("ui.watchProvidersLabel")}</span>
            <Toggle
              value={isLandscape ? ed.defaultWatchProvidersLandscape === true : ed.defaultWatchProviders === true}
              onChange={isLandscape ? ed.setDefaultWatchProvidersLandscape : ed.setDefaultWatchProviders}
              label={t("ui.watchProvidersLabel")}
            />
          </div>
          <p className="text-[11px] text-zinc-400 leading-relaxed">{t("ui.watchProvidersHint")}</p>
          {(isLandscape ? ed.defaultWatchProvidersLandscape === true : ed.defaultWatchProviders === true) && (
            <select
              aria-label={t("ui.watchMaxLabel")}
              value={(isLandscape ? ed.landscape.watchProvidersMax : undefined) ?? ed.defaultWatchProvidersMax}
              onChange={(e) => (isLandscape
                ? ed.setLandscape({ watchProvidersMax: Number(e.target.value) })
                : ed.setDefaultWatchProvidersMax(Number(e.target.value)))}
              className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-xs text-zinc-200"
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>{`${t("ui.watchMaxLabel")}: ${n}`}</option>
              ))}
            </select>
          )}
          {(isLandscape ? ed.defaultWatchProvidersLandscape === true : ed.defaultWatchProviders === true) && (
            <select
              aria-label={t("ui.watchRegionLabel")}
              value={(isLandscape && typeof ed.landscape.watchRegion === "string" ? ed.landscape.watchRegion : ed.defaultWatchRegion) ?? ""}
              onChange={(e) => (isLandscape
                ? ed.setLandscape({ watchRegion: e.target.value })
                : ed.setDefaultWatchRegion(e.target.value || null))}
              className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-xs text-zinc-200"
            >
              <option value="">{t("ui.watchRegionSame")}</option>
              {REGIONS.map((r) => (
                <option key={r.code} value={r.code}>{`${r.flag} ${r.label}`}</option>
              ))}
            </select>
          )}
        </div>
      </div>
      </BadgeGroup>

      {/* Sfocatura + ombra superiore: stessi default della sezione Trasforma
          (stesso stato), qui solo come interruttori. topShade 0 = nessuna ombra. */}
      <div hidden={hideFor("background") || modeHide("information")} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-2 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-zinc-300 font-medium flex items-center gap-1.5">
            <Cloud className="w-3.5 h-3.5 text-cyan-400" />
            {t("ui.blurSection")}
          </span>
          <Toggle
            value={isLandscape ? (ed.landscape.blurEnabled ?? ed.defaultBlurEnabled) : ed.defaultBlurEnabled}
            onChange={(v) => (isLandscape ? ed.setLandscape({ blurEnabled: v }) : ed.setDefaultBlurEnabled(v))}
            label={t("ui.blurSection")}
          />
        </div>
        <div className="flex items-center justify-between border-t border-white/10 pt-2">
          <span className="text-zinc-300 font-medium flex items-center gap-1.5">
            <Circle className="w-3.5 h-3.5 text-cyan-400" />
            {t("ui.topShade")}
          </span>
          <Toggle
            value={(isLandscape ? (ed.landscape.topShade ?? ed.defaultTopShade) : ed.defaultTopShade) > 0}
            onChange={(v) => (isLandscape ? ed.setLandscape({ topShade: v ? 50 : 0 }) : ed.setDefaultTopShade(v ? 50 : 0))}
            label={t("ui.topShade")}
          />
        </div>
      </div>

      {/* Quality & formats: quality badge, style, formats */}
      <BadgeGroup id="quality" title={t("ui.badgeGroupQuality")} icon={Tv} defaultOpen={familyMode ? true : false} bare={modeBare} hidden={hideFor("quality")}>
      {/* Quality toggle card */}
      <div {...famAttrs("quality")} hidden={hideFor("quality") || modeHide("information")} className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-3 shadow-sm">
        {/* Specifiche Tecniche & Network */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-zinc-300 font-medium flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-purple-400" />
              {t("ui.badgeQuality")}
            </span>
            <Toggle
              value={badgeQuality}
              onChange={(v) => {
                setBadgeQuality(v)
              }}
              label={t("ui.badgeQuality")}
            />
          </div>
        </div>
      </div>

      {(mode !== "appearance" || qualityStyleActive) && (
      <div hidden={hideFor("quality") || modeHide("appearance")} data-testid="badge-quality-style-wrap">
        {mode === "appearance" ? (
          qualityStyleActive ? (
          <AvailabilityGate active name={t("ui.qualityBadgeStyle")} hint="" testId="badge-quality-style">
            <QualityStyleSection shape={targetShape} qualityEnabled={badgeQuality} onPreviewFamilyChange={onPreviewFamilyChange} forceShow />
          </AvailabilityGate>
          ) : null
        ) : (
          <QualityStyleSection shape={targetShape} qualityEnabled={badgeQuality} onPreviewFamilyChange={onPreviewFamilyChange} />
        )}
      </div>
      )}

      {/* Age rating: small neutral text badge below the quality stack. In
          appearance the whole card unmounts while the age style is inactive
          (never an empty shell with a lone heading); Information always keeps
          the toggle reachable. */}
      {(mode !== "appearance" || ageStyleActive) && (
      <div {...famAttrs("quality")} hidden={hideFor("quality") || modeHide("information", "appearance")} data-testid="badge-age-card" className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-3 shadow-sm">
        <div className="space-y-2">
          <div hidden={mode !== undefined && mode !== "information" ? true : undefined} className="flex items-center justify-between">
            <span className="text-zinc-300 font-medium flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-purple-400" />
              {t("ui.ageBadge")}
            </span>
            <Toggle
              value={ageBadge}
              onChange={(v) => {
                setAgeBadge(v)
              }}
              label={t("ui.ageBadge")}
            />
          </div>
          <p hidden={mode !== undefined && mode !== "information" ? true : undefined} className="text-[11px] text-zinc-500 leading-relaxed">{t("ui.ageBadgeHint")}</p>
          {ageBadge && (mode === undefined || mode === "information") && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-zinc-400 font-medium text-[11px] ps-5">
                {t("ui.ageBadgeCountry")}
              </span>
              <select
                value={ageCountry}
                onChange={(e) => {
                  setAgeCountry(e.target.value)
                }}
                aria-label={t("ui.ageBadgeCountry")}
                className="max-w-[190px] truncate px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white/5 text-zinc-100 border border-white/10 hover:bg-white/10 focus:outline-none focus:border-teal-500/50 cursor-pointer"
              >
                {REGIONS.map((r) => (
                  <option key={r.code} value={r.code} className="bg-zinc-900 text-zinc-100">
                    {r.flag} {r.label} ({r.code})
                  </option>
                ))}
              </select>
            </div>
          )}
          {(mode === undefined || mode === "appearance") && (mode === "appearance" ? (
            ageStyleActive ? (
            <AvailabilityGate active name={t("ui.ageBadgeStyle")} hint="" testId="badge-age-style">
              <div className="space-y-1.5">
                <CardTitle icon={ShieldCheck} color="text-emerald-400">{t("ui.ageBadgeStyle")}</CardTitle>
                <BadgeStyleSelector
                  groups={QUALITY_STYLE_GROUPS}
                  value={ageBadgeStyle}
                  options={AGE_BADGE_STYLES}
                  family="age"
                  onChange={(v) => {
                    setAgeBadgeStyle(v)
                  }}
                  t={t}
                />
              </div>
            </AvailabilityGate>
            ) : null
          ) : ageBadge ? (
            <div className="space-y-1.5">
              <label className="text-[11px] text-muted font-medium block">
                {t("ui.ageBadgeStyle")}
              </label>
              <BadgeStyleSelector
                groups={QUALITY_STYLE_GROUPS}
                value={ageBadgeStyle}
                options={AGE_BADGE_STYLES}
                family="age"
                onChange={(v) => {
                  setAgeBadgeStyle(v)
                }}
                t={t}
              />
            </div>
          ) : null)}
        </div>
      </div>
      )}

      {(mode === undefined || mode === "appearance") && (
      <div hidden={hideFor("info") || modeHide("appearance")} data-testid="badge-award-style" className="bg-surface/50 border border-surface2/60 rounded-xl p-3.5 space-y-1.5 shadow-sm">
        <div className="space-y-1.5">
          <CardTitle icon={Award} color="text-amber-300">{t("ui.awardBadgeStyle")}</CardTitle>
          <AwardBadgeModeSelector value={awardBadgeStyle} onChange={(v) => { setAwardBadgeStyle(v) }} t={t} />
        </div>
        <p className="text-[11px] text-zinc-500 leading-relaxed mt-1.5">{t("ui.awardBadgeHint")}</p>
      </div>
      )}
      </BadgeGroup>
        </div>)}
      </section>
    </div>
  )
}
