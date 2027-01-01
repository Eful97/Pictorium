"use client"

import { useEffect, useRef, useState, useId, type ReactNode } from "react"
import { Maximize2, Search, X } from "lucide-react"
import { usePosterEditor, type EditTargetShape, type PosterEditorCtx } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"
import { buildDefaultsPreviewUrl, isDefaultsPreviewRankConfigured, type DefaultsPreviewDemoMedia, type DefaultsPreviewFamily } from "@/lib/poster-url"
import { DEFAULT_SASH_ORDER, type SashBucket } from "@/lib/badge-priority"
import { usePSelector } from "@/lib/context"
import { getRegionDef } from "@/lib/regions"
import { tbSegment, TB_GROUP } from "@/components/settings/toolbar-styles"
import { Modal } from "@/components/ui/Modal"
import { PosterBadgeDragLayer, type PosterStage } from "@/components/settings/PosterBadgeDragLayer"
import { previewRequestHeaders } from "@/lib/user-token"
import { DefaultsPreviewTitleSearch } from "@/components/settings/DefaultsPreviewTitleSearch"
import { withPreviewImageQuality } from "@/components/settings/ImageQualitySelector"
import {
  THUMBNAIL_RAW_STILL_BASE,
  buildThumbnailPreviewUrl,
  demoTvSeriesId,
  fetchFirstEpisodeStill,
} from "@/components/settings/thumbnail-preview"
import { useThumbnailBadgeGeometry } from "@/components/settings/useThumbnailBadgeGeometry"
import { DragGridToggle } from "@/components/settings/DragGridControls"
import { readDragGrid, writeDragGrid } from "@/lib/drag-grid-pref"
import { canAnimate } from "@/lib/motion"

interface DefaultsPosterPreviewProps {
  /** Preview-only edit target (Verticale/Orizzontale/Miniature): wins over
   *  the persisted `defaultPosterShape` without modifying it. Absent = follow
   *  the default. `thumbnail` swaps the preview to the existing
   *  `/api/thumbnail` sample; portrait/landscape keep the poster renderer. */
  previewShape?: EditTargetShape | null
  /** Preview-only demo title (default Avatar): only changes the preview
   *  `{type}/{id}` path, never mapping/default/shape. Lifted to SettingsPanel
   *  so the selection survives desktop/mobile switches (a single responsive
   *  instance is mounted at a time). */
  demoMedia?: DefaultsPreviewDemoMedia | null
  onDemoMediaChange?: (m: DefaultsPreviewDemoMedia | null) => void
  /** Preview-only editing family (owned by SettingsPanel): narrows the sample
   *  to what the user is editing without touching saved defaults. Absent =
   *  `auto` (effective saved priority). */
  previewFamily?: DefaultsPreviewFamily | null
  /** Reset callback (owned by SettingsPanel): the chip offers a return to the
   *  full `auto` preview — preview-only, never writes defaults. */
  onPreviewFamilyChange?: (f: DefaultsPreviewFamily) => void
  /** Suspend overlays: while true (settings exit-confirm owns the focus) an
   *  open zoom is closed so two dialogs are never active at once. */
  suspended?: boolean
  /** Part of the open page, and what to do when another one is touched. */
  stagePart?: PosterStage
  /** Optional draft defaults override (guided setup): read-only field
   *  overrides for the preview builder only. Absent = live editor state.
   *  No context/provider changes; regular callers unaffected. */
  draftDefaults?: Partial<{
    defaultLogoScale: number | null
    defaultLogoOffsetX: number | null
    defaultLogoOffsetY: number | null
    defaultGlobalBadges: boolean
    defaultRankingBadges: boolean
    defaultBadgeGenre: boolean
    defaultBadgeYear: boolean
    defaultBadgeGenreShort: boolean
    defaultBadgeSkipAnimationGenre: boolean
    defaultBadgeSecondGenre: boolean
    defaultBadgeRating: boolean
    defaultBadgeQuality: boolean
    defaultCustomRatings: boolean
    defaultSeparateRatings: boolean
    defaultSeparateRatingsStyle: import("@/lib/badge-styles").SeparateRatingsStyle
    defaultRatingSources: string[]
    defaultBadgeStyle: import("@/lib/badge-styles").BadgeStyle
    defaultRankingBadgeStyle: import("@/lib/badge-styles").RankingBadgeStyle
    defaultExtraBadgeStyle: import("@/lib/badge-styles").ExtraBadgeStyle | import("@/lib/badge-styles").ExtraBadgeFollowRank | null
    defaultBadgeFont: import("@/lib/badge-styles").BadgeFont
    defaultQualityBadgeStyle: import("@/lib/badge-styles").QualityBadgeStyle
    defaultVideoFormats: readonly import("@/lib/quality-badge-pack").QualityMarkId[]
    defaultBlurEnabled: boolean
    defaultBlurIntensity: number
    defaultBlurFade: number
    defaultBlurDarkness: number
    defaultTintStrength: number
    defaultTopShade: number
    defaultTopShadeHeight: number
    defaultLogoShadow: boolean
    defaultGradientHeight: number
    defaultTopBadgeScale: number
    defaultTopBadgeOffsetX: number
    defaultTopBadgeOffsetY: number
    defaultExtraBadgeScale: number | null
    defaultExtraBadgeOffsetX: number | null
    defaultExtraBadgeOffsetY: number | null
    defaultGenreBadgeScale: number
    defaultGenreBadgeOffsetX: number
    defaultGenreBadgeOffsetY: number
    defaultQualityBadgeScale: number
    defaultQualityBadgeOffsetX: number
    defaultQualityBadgeOffsetY: number
    defaultSeparateBadgeScale: number | null
    defaultSeparateBadgeOffsetX: number | null
    defaultSeparateBadgeOffsetY: number | null
    defaultBadgeItemTransforms: string | null
    defaultFallbackGeometry: string | null
    defaultNetworkLogoScale: number
    defaultNetworkLogoOffsetX: number
    defaultNetworkLogoOffsetY: number
    defaultNetworkLogo: boolean
    defaultNetworkLogoPosition: import("@/lib/types").NetworkLogoPosition
    defaultNetworkLogoStyle: import("@/lib/types").NetworkLogoStyle
    defaultLogoAnchor: import("@/lib/types").LogoAnchor
    defaultQualityAnchor: import("@/lib/types").QualityAnchor
    defaultQualityFrame: string | null
    defaultNetworkFrame: string | null
    defaultSeparateFrame: string | null
    defaultLogoFrame: string | null
    defaultRankFrame: string | null
    defaultExtraFrame: string | null
    defaultGenreFrame: string | null
    defaultLogoFrameLandscape: string | null
    defaultRankFrameLandscape: string | null
    defaultExtraFrameLandscape: string | null
    defaultGenreFrameLandscape: string | null
    defaultNetworkFrameLandscape: string | null
    defaultQualityFrameLandscape: string | null
    defaultSeparateFrameLandscape: string | null
    defaultNetworkFrameFresh: string | null
    defaultQualityFrameFresh: string | null
    defaultNetworkFrameCard: string | null
    defaultQualityFrameCard: string | null
    defaultSeparateAnchor: import("@/lib/types").SeparateAnchor
    defaultTopBadgeAnchor: import("@/lib/types").TopBadgeAnchor
    defaultExtraBadgeAnchor: import("@/lib/types").ExtraBadgeAnchor
    defaultBottomAnchor: import("@/lib/types").BottomAnchor
    defaultNetworkLogoFollowTitle: boolean | null
    defaultPreRelease: boolean
    defaultPreEffects: string
    defaultRibbonEnabled: boolean
    defaultRibbonSide: "left" | "right"
    defaultPosterShape: import("@/lib/types").PosterShape
    defaultPosterLayout: import("@/lib/types").PosterLayout | null
    defaultPosterFreshScope: import("@/lib/types").PosterFreshScope | null
    defaultPosterLayoutOthers: import("@/lib/types").PosterOtherLayout | null
    defaultLogoAlign: "left" | "center" | null
    defaultSashOrder: readonly import("@/lib/badge-priority").SashBucket[]
    landscape: import("@/lib/server-defaults").LandscapeServerDefaults | null
  }>
}

/**
 * Preview-only sample label per informational sash bucket (`info` family, and
 * the `extra` family which prioritizes the `extra` entry): existing badge
 * keys, resolved server-side in the request language via the `extra=` path —
 * no new translations, no new fetch, real data still wins everywhere else
 * (only the top badge is forced, exactly like an editor custom badge, and
 * only while this family is edited). `rank` has no sample and is also dropped
 * from the sash by these families (see `buildDefaultsPreviewUrl`): the
 * without-ranking preview states can never paint a rank numeral.
 */
const INFO_FAMILY_SAMPLE_KEY: Record<SashBucket, string | null> = {
  upcoming: "__badge.comingSoon",
  rank: null,
  new: "__badge.newMovie",
  award: "__badge.absoluteCinema",
  extra: "__badge.trending",
}

export interface DefaultsPreviewBuildOpts {
  tmdbKey: string
  userId: string | null
  lang: string
  demoMedia: DefaultsPreviewDemoMedia | null
  previewShape: "portrait" | "landscape" | null
  previewFamily: DefaultsPreviewFamily | null
  /**
   * Signed device config (profileless spaces): carries the device ranking
   * source + exclusions so the preview resolves the same configuration the
   * delivered URLs do. Absent/null in named spaces → byte-identical URL.
   */
  configToken?: string | null
  /** Preset thumbnails: fixed badge values on the bundled neutral artwork (`true`) or on the `demoMedia` artwork (`"title"`). */
  neutralSample?: boolean | "title"
  /** Personal/community preset thumbnail: keep the keys the preset owns (trend, genre short, award style, genre-top, overflow, watch max) instead of resetting them to factory. */
  presetOwned?: boolean
}

/**
 * URL preview defaults costruito dagli stessi input della preview
 * visualizzata (stesso builder, stesso sample, stessa shape): unica fonte
 * anche per il freeze geometria (nessuna duplicazione dei parametri).
 * Ritorna anche la shape canvas ("poster"/"landscape") per il routing
 * per-shape dello stato.
 */
export function buildDefaultsPreviewUrlFromEditor(
  ed: PosterEditorCtx,
  opts: DefaultsPreviewBuildOpts & { draftDefaults?: DefaultsPosterPreviewProps["draftDefaults"] },
): { url: string; shape: "poster" | "landscape" } {
  // Draft override (guided setup): read-only field overlays for preview
  // only. Absent = live editor state (existing callers byte-identical).
  // Landscape merges key-wise so a sparse draft profile still inherits.
  if (opts.draftDefaults !== undefined) {
    const { landscape: draftLand, ...draftFlat } = opts.draftDefaults as Record<string, unknown>
    ed = {
      ...ed,
      ...draftFlat,
      ...(draftLand !== undefined
        ? { landscape: { ...ed.landscape, ...(draftLand as object) } }
        : null),
    } as PosterEditorCtx
  }
  // Preset thumbnails: presets carry only visual keys (see visualPresetValuesSchema).
  // Everything else the user configured (trend arrow, genre short, award style,
  // date format, genre-top, overflow, content/network exclusions, watch max)
  // is reset to factory so it never leaks into every thumbnail.
  if (opts.neutralSample) {
    const owned = opts.presetOwned === true
    const landKeep: Record<string, unknown> = { ...(ed.landscape as unknown as Record<string, unknown>) }
    if (!owned) for (const k of ["badgeGenreShort", "badgeSkipAnimationGenre", "badgeSecondGenre", "awardBadgeStyle", "badgeOverflow", "watchProvidersMax"]) delete landKeep[k]
    ed = {
      ...ed,
      ...(owned ? null : {
        defaultRankTrend: false,
        defaultRankTrendLandscape: false,
        defaultBadgeGenreShort: false,
        defaultBadgeSkipAnimationGenre: false,
        defaultBadgeSecondGenre: false,
        defaultAwardBadgeStyle: undefined,
        defaultGenreTopWhenFree: false,
        defaultBadgeOverflow: undefined,
        defaultWatchProvidersMax: undefined,
        defaultWatchProvidersMaxLandscape: undefined,
      }),
      defaultDateFormat: undefined,
      defaultDisabledContentTags: [],
      defaultDisabledNetworks: [],
      landscape: landKeep,
    } as unknown as PosterEditorCtx
  }
  // Previewed shape mirrors the builder rule (`land ?? flat` only applies in
  // landscape): portrait always reads the shared flats.
  const previewIsLandscape =
    opts.previewShape === "landscape" || (opts.previewShape == null && ed.defaultPosterShape === "landscape")
  // Effective sash + master for the previewed shape (same rule as the
  // builder): drives the info-family sample only, never persisted.
  const effPreviewSashForFamily =
    (previewIsLandscape ? ed.landscape.sashOrder : undefined) ?? ed.defaultSashOrder ?? [...DEFAULT_SASH_ORDER]
  const effPreviewRankingForFamily =
    ((previewIsLandscape ? ed.landscape.rankingBadges : undefined) ?? ed.defaultRankingBadges) !== false
  // First enabled informational bucket in saved priority order: no enabled
  // info bucket (or master off) = no sample, never a phantom badge.
  // The `extra` family originates from the standalone extra-badge style
  // control: it prioritizes the existing `extra`-bucket sample (whose look the
  // `xbs` choice drives) whenever that bucket is allowed (ranking master on +
  // `extra` in the effective sash for the previewed shape). When `extra` is
  // disabled but another non-rank bucket is enabled, the first enabled one is
  // used instead — every forced `extra=` sample renders as an extra-type top
  // badge, so `xbs` stays visible and nothing unsupported is enabled. With no
  // enabled info bucket (or master off) there is no sample at all: the preview
  // falls back to the genuine data path rather than forcing a badge whose
  // category the user switched off. The `rank` family needs the SAME fallback
  // sample when the CONFIGURED preview cannot paint a rank (master OFF or rank
  // bucket removed): the without-ranking state must show the actual fallback
  // composition (buckets the user enabled, never a fabricated one), never an
  // empty third state.
  const enabledInfoBuckets =
    effPreviewRankingForFamily
      ? effPreviewSashForFamily.filter((b) => b === "upcoming" || b === "new" || b === "award" || b === "extra")
      : []
  const rankFamilyFallback =
    opts.previewFamily === "rank" && !(effPreviewRankingForFamily && effPreviewSashForFamily.includes("rank"))
  const infoSampleBucket =
    opts.previewFamily === "extra" || rankFamilyFallback
      ? (enabledInfoBuckets.includes("extra") ? ("extra" as const) : enabledInfoBuckets[0])
      : opts.previewFamily === "info"
        ? enabledInfoBuckets[0]
        : undefined
  const previewExtra = infoSampleBucket ? INFO_FAMILY_SAMPLE_KEY[infoSampleBucket] : null
  const url = buildDefaultsPreviewUrl({
    tmdbKey: opts.tmdbKey,
    userId: opts.userId,
    configToken: opts.configToken ?? null,
    lang: opts.lang,
    demoMedia: opts.demoMedia ?? null,
    defaultLogoScale: ed.defaultLogoScale,
      defaultLogoOffsetX: ed.defaultLogoOffsetX,
      defaultLogoOffsetY: ed.defaultLogoOffsetY,
      defaultGlobalBadges: ed.defaultGlobalBadges,
      defaultRankingBadges: ed.defaultRankingBadges,
      defaultBadgeGenre: ed.defaultBadgeGenre,
      defaultBadgeYear: ed.defaultBadgeYear,
      defaultBadgeGenreShort: ed.defaultBadgeGenreShort,
      defaultBadgeSkipAnimationGenre: ed.defaultBadgeSkipAnimationGenre,
      defaultBadgeSecondGenre: ed.defaultBadgeSecondGenre,
      defaultBadgeRating: ed.defaultBadgeRating,
      defaultBadgeQuality: ed.defaultBadgeQuality,
      defaultAgeBadge: ed.defaultAgeBadge,
      defaultAgeCountry: ed.defaultAgeCountry,
      defaultAgeBadgeStyle: ed.defaultAgeBadgeStyle,
      defaultAwardBadgeStyle: ed.defaultAwardBadgeStyle,
      defaultCustomRatings: ed.defaultCustomRatings,
      defaultSeparateRatings: ed.defaultSeparateRatings,
      defaultRatingSources: ed.defaultRatingSources,
      defaultBadgeStyle: ed.defaultBadgeStyle,
      defaultRankingBadgeStyle: ed.defaultRankingBadgeStyle,
      defaultExtraBadgeStyle: ed.defaultExtraBadgeStyle,
      defaultBadgeFont: ed.defaultBadgeFont,
      defaultUppercaseBottom: ed.defaultUppercaseBottom,
      defaultGenreSeparator: ed.defaultGenreSeparator,
      defaultGenreStarTone: ed.defaultGenreStarTone,
      defaultUppercaseTop: ed.defaultUppercaseTop,
      defaultSeparateNativeScale: ed.defaultSeparateNativeScale,
      defaultShowVoteCounts: ed.defaultShowVoteCounts,
      defaultSeparateRatingsMax: ed.defaultSeparateRatingsMax,
      defaultSepColor: ed.defaultSepColor,
      defaultQualityBadgeStyle: ed.defaultQualityBadgeStyle,
      defaultQualityGroupLayout: ed.defaultQualityGroupLayout,
      defaultVideoFormats: ed.defaultVideoFormats,
      defaultBlurEnabled: ed.defaultBlurEnabled,
      defaultBlurIntensity: ed.defaultBlurIntensity,
      defaultBlurFade: ed.defaultBlurFade,
      defaultBlurDarkness: ed.defaultBlurDarkness,
      defaultTintStrength: ed.defaultTintStrength,
      defaultTopShade: ed.defaultTopShade,
      defaultTopShadeHeight: ed.defaultTopShadeHeight,
      defaultLogoShadow: ed.defaultLogoShadow,
      defaultGradientHeight: ed.defaultGradientHeight,
      defaultTopBadgeScale: ed.defaultTopBadgeScale,
      defaultTopBadgeOffsetX: ed.defaultTopBadgeOffsetX,
      defaultTopBadgeOffsetY: ed.defaultTopBadgeOffsetY,
      defaultExtraBadgeScale: ed.defaultExtraBadgeScale,
      defaultExtraBadgeOffsetX: ed.defaultExtraBadgeOffsetX,
      defaultExtraBadgeOffsetY: ed.defaultExtraBadgeOffsetY,
      defaultGenreBadgeScale: ed.defaultGenreBadgeScale,
      defaultGenreBadgeOffsetX: ed.defaultGenreBadgeOffsetX,
      defaultGenreBadgeOffsetY: ed.defaultGenreBadgeOffsetY,
      defaultQualityBadgeScale: ed.defaultQualityBadgeScale,
      defaultQualityBadgeOffsetX: ed.defaultQualityBadgeOffsetX,
      defaultQualityBadgeOffsetY: ed.defaultQualityBadgeOffsetY,
      defaultSeparateBadgeScale: ed.defaultSeparateBadgeScale,
      defaultSeparateBadgeOffsetX: ed.defaultSeparateBadgeOffsetX,
      defaultSeparateBadgeOffsetY: ed.defaultSeparateBadgeOffsetY,
      defaultBadgeItemTransforms: ed.defaultBadgeItemTransforms,
      defaultFallbackGeometry: ed.defaultFallbackGeometry,
      defaultSeparateRatingsStyle: ed.defaultSeparateRatingsStyle,
      defaultNetworkLogoScale: ed.defaultNetworkLogoScale,
      defaultNetworkLogoOffsetX: ed.defaultNetworkLogoOffsetX,
      defaultNetworkLogoOffsetY: ed.defaultNetworkLogoOffsetY,
      defaultNetworkLogo: ed.defaultNetworkLogo,
      defaultNetworkLogoPosition: ed.defaultNetworkLogoPosition,
      defaultNetworkLogoStyle: ed.defaultNetworkLogoStyle,
      defaultLogoAnchor: ed.defaultLogoAnchor,
      defaultQualityAnchor: ed.defaultQualityAnchor,
      defaultQualityFrame: ed.defaultQualityFrame,
      defaultNetworkFrame: ed.defaultNetworkFrame,
      defaultSeparateFrame: ed.defaultSeparateFrame,
      defaultLogoFrame: ed.defaultLogoFrame,
      defaultRankFrame: ed.defaultRankFrame,
      defaultExtraFrame: ed.defaultExtraFrame,
      defaultGenreFrame: ed.defaultGenreFrame,
      defaultLogoFrameLandscape: ed.defaultLogoFrameLandscape,
      defaultRankFrameLandscape: ed.defaultRankFrameLandscape,
      defaultExtraFrameLandscape: ed.defaultExtraFrameLandscape,
      defaultGenreFrameLandscape: ed.defaultGenreFrameLandscape,
      // Cornici landscape: solo lo stato landscape alimenta nfr/qfr in anteprima landscape.
      defaultNetworkFrameLandscape: ed.defaultNetworkFrameLandscape,
      defaultQualityFrameLandscape: ed.defaultQualityFrameLandscape,
      defaultSeparateFrameLandscape: ed.defaultSeparateFrameLandscape,
      defaultNetworkFrameFresh: ed.defaultNetworkFrameFresh,
      defaultQualityFrameFresh: ed.defaultQualityFrameFresh,
      defaultNetworkFrameCard: ed.defaultNetworkFrameCard,
      defaultQualityFrameCard: ed.defaultQualityFrameCard,
      defaultSeparateAnchor: ed.defaultSeparateAnchor,
      defaultTopBadgeAnchor: ed.defaultTopBadgeAnchor,
      defaultExtraBadgeAnchor: ed.defaultExtraBadgeAnchor,
      defaultBottomAnchor: ed.defaultBottomAnchor,
      defaultNetworkLogoFollowTitle: ed.defaultNetworkLogoFollowTitle,
      defaultPreRelease: ed.defaultPreRelease,
      defaultPreEffects: ed.defaultPreEffects,
      defaultRibbonEnabled: ed.defaultRibbonEnabled,
      defaultRibbonSide: ed.defaultRibbonSide,
      defaultPosterShape: ed.defaultPosterShape,
      defaultPosterLayout: ed.defaultPosterLayout,
      defaultPosterFreshScope: ed.defaultPosterFreshScope,
      defaultPosterLayoutOthers: ed.defaultPosterLayoutOthers,
      defaultLogoAlign: ed.defaultLogoAlign,
      defaultTitleLang: ed.defaultTitleLang,
      defaultDateFormat: ed.defaultDateFormat,
      defaultGenreTopWhenFree: ed.defaultGenreTopWhenFree,
      defaultBadgeOverflow: (previewIsLandscape ? ed.landscape.badgeOverflow : undefined) ?? ed.defaultBadgeOverflow,
      defaultRegion: ed.defaultRegion,
      // Profilo Orizzontale live (stessi slider del Verticale): chiavi definite
      // vincono sui flat SOLO con shape Orizzontale (regola `land ?? flat` nel
      // builder). Nessun persist/mapping qui: sola lettura per la preview.
      landscape: ed.landscape,
      previewShape: opts.previewShape ?? null,
      defaultSashOrder: ed.defaultSashOrder,
      defaultDisabledContentTags: ed.defaultDisabledContentTags ?? undefined,
      defaultDisabledNetworks: ed.defaultDisabledNetworks ?? undefined,
      defaultWatchProviders: (previewIsLandscape ? ed.defaultWatchProvidersLandscape : ed.defaultWatchProviders) ?? undefined,
      defaultWatchRegion: (previewIsLandscape && typeof ed.landscape.watchRegion === "string"
        ? (ed.landscape.watchRegion || null)
        : ed.defaultWatchRegion) ?? undefined,
      defaultWatchProvidersMax: (previewIsLandscape ? ed.landscape.watchProvidersMax : undefined) ?? ed.defaultWatchProvidersMax,
      defaultTypeIcon: previewIsLandscape ? ed.defaultTypeIconLandscape : ed.defaultTypeIcon,
      defaultRankTrend: previewIsLandscape ? ed.defaultRankTrendLandscape : ed.defaultRankTrend,
      previewFamily: opts.previewFamily ?? null,
      previewExtra,
      neutralSample: opts.neutralSample,
    })
  return { url, shape: previewIsLandscape ? "landscape" as const : "poster" as const }
}

export function DefaultsPosterPreview({ suspended, previewShape, demoMedia, onDemoMediaChange, previewFamily, onPreviewFamilyChange, stagePart }: DefaultsPosterPreviewProps) {
  const ed = usePosterEditor()
  const { t, lang } = useT()
  const rankHintId = useId()
  const tmdbKey = usePSelector((v) => v.tmdbKey)
  const userId = usePSelector((v) => v.currentUserId)
  // Device config (profileless spaces): the previewed render must resolve the
  // same ranking source/exclusions the device URLs carry. Null in named
  // spaces → URL byte-identical.
  const localConfigToken = usePSelector((v) => v.localConfigToken)
  const serverHasTmdbKey = usePSelector((v) => v.serverHasTmdbKey)

  const [debouncedUrl, setDebouncedUrl] = useState("")
  const [imgSrc, setImgSrc] = useState("")
  const [prevSrc, setPrevSrc] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [loadProgress, setLoadProgress] = useState(0)
  const [imageError, setImageError] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)
  const [zoomed, setZoomed] = useState(false)
  // Alignment grid (per viewer, browser-only): overlay + snapping while dragging.
  const [dragGrid, setDragGrid] = useState(false)
  const [modeSlot, setModeSlot] = useState<HTMLElement | null>(null)
  const [layoutLocked, setLayoutLocked] = useState(false)
  useEffect(() => {
    setDragGrid(readDragGrid())
  }, [])
  // Which kind of target the editor hit-tests: whole groups (families) or
  // single badges. Only one is hittable at a time, so overlapping boxes can
  // never make a group unreachable.
  const [targetLevel, setTargetLevel] = useState<"group" | "item">("group")

  const xhrRef = useRef<XMLHttpRequest | null>(null)
  const loadDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const prevObjUrlRef = useRef("")
  const shownRef = useRef("")
  // Nuovo poster caricato e in dissolvenza sopra il precedente.
  const [fadingSrc, setFadingSrc] = useState("")
  const lastProgressRef = useRef(-1)

  const demoTitle = demoMedia?.title?.trim() ? demoMedia.title.trim() : "Avatar"
  const searchLanguage = getRegionDef(ed.defaultRegion).lang
  // Third edit target: the SAME settings panel, but the live sample comes from
  // the existing episode-thumbnail compositor instead of the poster route.
  const isThumbnail = previewShape === "thumbnail"
  // Client framing of the 16:9 still: Stremio shows it whole, Nuvio's 420x256
  // episode card cover-crops the sides (preview-only, never saved).
  /** Phone stage: the title search is folded behind a button. */
  const [titleSearch, setTitleSearch] = useState(false)
  const [thumbClient, setThumbClient] = useState<"stremio" | "nuvio">("stremio")
  const clientStyle = isThumbnail && thumbClient === "nuvio" ? { clipPath: "inset(0 3.85% round 16px)" } : undefined
  // Same drag overlay/adapter contract as the poster editor, writer = the
  // thumbnail offsets. Only the master ON has badges to manipulate.
  const thumbnailGeometryAdapter = useThumbnailBadgeGeometry()
  // Sample rule: the previewed TV title's own S01E01 first still when the
  // existing episode-stills endpoint provides one; movie/empty/error falls
  // back to the stable Breaking Bad S01E01 still. The pair is keyed by series
  // id so a title switch can never paint A's still with B's id.
  const thumbnailDemoSeriesId = isThumbnail ? demoTvSeriesId(demoMedia) : null
  const [thumbnailDemoStill, setThumbnailDemoStill] = useState<{
    seriesId: number
    still: string
  } | null>(null)
  useEffect(() => {
    if (!isThumbnail || !thumbnailDemoSeriesId) {
      setThumbnailDemoStill(null)
      return
    }
    let active = true
    const controller = new AbortController()
    setThumbnailDemoStill(null)
    fetchFirstEpisodeStill({
      seriesId: thumbnailDemoSeriesId,
      tmdbKey,
      signal: controller.signal,
    }).then((still) => {
      if (!active || !still) return
      setThumbnailDemoStill({ seriesId: thumbnailDemoSeriesId, still })
    })
    return () => {
      active = false
      controller.abort()
    }
  }, [isThumbnail, thumbnailDemoSeriesId, tmdbKey])
  const resolvedThumbnailStill =
    thumbnailDemoStill && thumbnailDemoStill.seriesId === thumbnailDemoSeriesId
      ? thumbnailDemoStill.still
      : null

  // Draft overlay (guided setup): read through a ref so the debounced URL
  // effect below depends only on the stable stringified identity — the
  // same builder/loading path serves draft and live callers alike.
  // Calcolo URL con debounce a 200ms per non sovraccaricare il server durante lo scorrimento dei controlli
  useEffect(() => {
    // Miniature target: same debounced pipeline, URL built from the shared
    // thumbnail contract (existing endpoint). Portrait/landscape keep the
    // historical poster URL builder byte-identical.
    const { url } = isThumbnail
      ? {
          url: buildThumbnailPreviewUrl({
            demoMedia: demoMedia ?? null,
            still: resolvedThumbnailStill,
            badgeStyle: ed.thumbnailBadgeStyle,
            anchor: ed.thumbnailBadgeAnchor,
            offsetX: ed.thumbnailBadgeOffsetX,
            offsetY: ed.thumbnailBadgeOffsetY,
            badgeScale: ed.thumbnailBadgeScale,
            showBadges: ed.defaultEpisodeThumbnails,
            blur: ed.thumbnailBlurEnabled,
            voteSource: ed.thumbnailVoteSource,
            // Preview-only sample banner: the toggle shows the strip layout
            // even though the sample title may not be classified. Delivered
            // thumbnails keep `fill=` resolved by `/meta` only.
            sampleFiller: ed.defaultThumbnailFillerBadge,
            fillerStyle: ed.defaultThumbnailFillerStyle,
            stackFrame: ed.defaultThumbnailStackFrame,
            layout: ed.defaultThumbnailLayout,
            fillerFrame: ed.defaultThumbnailFillerFrame,
            fillerLang: lang,
            // Same badge mode /meta emits (`both`): the thumbnail compositor is
            // independent from the poster `globalBadges` master, so deriving it
            // from that master made the preview drift (custom pill dropped).
            badgesEnabled: true,
            // Namespace keys (multi-user): the image request has no session
            // headers, so the scoped id must travel in the URL.
            user: userId,
          }),
        }
      : buildDefaultsPreviewUrlFromEditor(ed, {
          tmdbKey,
          userId,
          configToken: localConfigToken,
          lang,
          demoMedia: demoMedia ?? null,
          previewShape: previewShape ?? null,
          previewFamily: previewFamily ?? null,
        })

    // Qualità della forma in anteprima (staged): `iq=` la rende subito visibile.
    const previewIsLandscapeShape = previewShape === "landscape" || (previewShape == null && ed.defaultPosterShape === "landscape")
    // Miniature: anteprima sempre in compressione media. Resta a 640px, dove i
    // valori di bassa/alta (pensati per la loro larghezza) non renderebbero
    // l'uscita reale. `iq=` esplicito: senza, la route userebbe la scelta salvata.
    const qualityUrl = isThumbnail
      ? url.includes("/api/thumbnail/") ? `${url}&iq=medium` : url
      : withPreviewImageQuality(url, previewIsLandscapeShape ? ed.defaultImageQualityLandscape : ed.defaultImageQualityPortrait)
    const timer = setTimeout(() => {
      setDebouncedUrl(qualityUrl)
    }, 200)

    return () => clearTimeout(timer)
  }, [
    tmdbKey,
    userId,
    localConfigToken,
    lang,
    demoMedia,
    ed.defaultLogoScale,
    ed.defaultLogoOffsetX,
    ed.defaultLogoOffsetY,
    ed.defaultGlobalBadges,
    ed.defaultRankingBadges,
    ed.defaultBadgeGenre,
    ed.defaultBadgeYear,
    ed.defaultBadgeGenreShort,
    ed.defaultBadgeSkipAnimationGenre,
    ed.defaultBadgeSecondGenre,
    ed.defaultBadgeRating,
    ed.defaultBadgeQuality,
    ed.defaultAgeBadge,
    ed.defaultAgeCountry,
    ed.defaultAgeBadgeStyle,
    ed.defaultCustomRatings,
    ed.defaultSeparateRatings,
    ed.defaultRatingSources,
    ed.defaultBadgeStyle,
    ed.defaultRankingBadgeStyle,
    ed.defaultExtraBadgeStyle,
    ed.defaultBadgeFont,
    ed.defaultUppercaseBottom,
    ed.defaultGenreSeparator,
    ed.defaultGenreStarTone,
    ed.defaultUppercaseTop,
    ed.defaultSeparateNativeScale,
    ed.defaultShowVoteCounts,
    ed.defaultSeparateRatingsMax,
    ed.defaultSepColor,
    ed.defaultQualityBadgeStyle,
    ed.defaultQualityGroupLayout,
    ed.defaultVideoFormats,
    ed.defaultBlurEnabled,
    ed.defaultBlurIntensity,
    ed.defaultBlurFade,
    ed.defaultBlurDarkness,
    ed.defaultTintStrength,
    ed.defaultTopShade,
    ed.defaultGradientHeight,
    ed.defaultTopBadgeScale,
    ed.defaultTopBadgeOffsetX,
    ed.defaultTopBadgeOffsetY,
    ed.defaultGenreBadgeScale,
    ed.defaultGenreBadgeOffsetX,
    ed.defaultGenreBadgeOffsetY,
    ed.defaultQualityBadgeScale,
    ed.defaultQualityBadgeOffsetX,
    ed.defaultQualityBadgeOffsetY,
    ed.defaultSeparateBadgeScale,
    ed.defaultSeparateBadgeOffsetX,
    ed.defaultSeparateBadgeOffsetY,
    ed.defaultBadgeItemTransforms,
    ed.defaultFallbackGeometry,
    ed.defaultSeparateRatingsStyle,
    ed.defaultNetworkLogoScale,
    ed.defaultNetworkLogoOffsetX,
    ed.defaultNetworkLogoOffsetY,
    ed.defaultNetworkLogo,
    ed.defaultNetworkLogoPosition,
    ed.defaultNetworkLogoStyle,
    ed.defaultLogoAnchor,
    ed.defaultQualityAnchor,
    ed.defaultQualityFrame,
    ed.defaultNetworkFrame,
    ed.defaultSeparateFrame,
    ed.defaultLogoFrame, ed.defaultRankFrame, ed.defaultExtraFrame, ed.defaultGenreFrame,
    ed.defaultLogoFrameLandscape, ed.defaultRankFrameLandscape, ed.defaultExtraFrameLandscape, ed.defaultGenreFrameLandscape,
    ed.defaultNetworkFrameLandscape,
    ed.defaultQualityFrameLandscape,
    ed.defaultSeparateFrameLandscape,
    ed.defaultNetworkFrameFresh,
    ed.defaultQualityFrameFresh,
    ed.defaultNetworkFrameCard,
    ed.defaultQualityFrameCard,
    ed.defaultSeparateAnchor,
    ed.defaultTopBadgeAnchor,
    ed.defaultExtraBadgeAnchor,
    ed.defaultBottomAnchor,
    ed.defaultNetworkLogoFollowTitle,
    ed.defaultPreRelease,
    ed.defaultPreEffects,
    ed.defaultRibbonEnabled,
    ed.defaultRibbonSide,
    ed.defaultPosterShape,
    ed.defaultPosterLayout,
    ed.defaultPosterFreshScope,
    ed.defaultPosterLayoutOthers,
    ed.defaultLogoAlign,
    ed.defaultTitleLang,
    ed.defaultDateFormat,
    ed.defaultGenreTopWhenFree,
    ed.defaultBadgeOverflow,
    ed.defaultRegion,
    ed.defaultSashOrder,
    ed.landscape,
    previewShape,
    isThumbnail,
    resolvedThumbnailStill,
    ed.defaultThumbnailFillerBadge,
    ed.defaultThumbnailFillerStyle,
    ed.defaultLogoShadow,
    ed.defaultThumbnailStackFrame,
    ed.defaultThumbnailLayout,
    ed.defaultThumbnailFillerFrame,
    previewFamily,
    retryNonce,
    ed,
    // Draft overlay identity: stringified so draft edits rebuild the URL
    // through the same builder path (existing callers: stable undefined).
  ])

  // Anti-blank tra anteprime (buffer precedente mantenuto finché il nuovo non è pronto)
  useEffect(() => {
    if (!imgSrc) {
      shownRef.current = ""
      setPrevSrc(null)
      return
    }
    if (imgSrc === shownRef.current) return
    setPrevSrc(shownRef.current || null)
  }, [imgSrc])

  const handleImgLoad = () => {
    shownRef.current = imgSrc
    if (prevSrc && prevSrc !== imgSrc && canAnimate()) setFadingSrc(imgSrc)
    else setPrevSrc(null)
  }

  // Caricamento via XHR blob come usePosterPreview per visualizzazione fluida senza scatti
  useEffect(() => {
    setImageError(false)
    setLoadProgress(0)
    lastProgressRef.current = 0

    if (!debouncedUrl) {
      if (prevObjUrlRef.current) {
        URL.revokeObjectURL(prevObjUrlRef.current)
        prevObjUrlRef.current = ""
      }
      setImgSrc("")
      setPreviewLoading(false)
      return
    }

    // Thumbnails off: the still comes straight from TMDB, which the page policy
    // lets an <img> load but not a request.
    if (debouncedUrl.startsWith(THUMBNAIL_RAW_STILL_BASE)) {
      setImgSrc(debouncedUrl)
      setPreviewLoading(false)
      return
    }

    loadDelayRef.current = setTimeout(() => setPreviewLoading(true), 200)

    const xhr = new XMLHttpRequest()
    xhrRef.current = xhr
    xhr.open("GET", debouncedUrl, true)
    xhr.responseType = "blob"
    xhr.timeout = 45000
    // Raw transport: carry the same auth every scoped API call sends, so the
    // owner's Settings preview stays live on shared/multi-user instances
    // (demo samples = every enabled badge, no-store). Same-origin only.
    for (const [name, value] of Object.entries(previewRequestHeaders(debouncedUrl))) {
      xhr.setRequestHeader(name, value)
    }

    xhr.onprogress = (e) => {
      if (e.lengthComputable) {
        const pct = Math.round((e.loaded / e.total) * 100)
        if (lastProgressRef.current < 0 || pct - lastProgressRef.current >= 5 || pct >= 100) {
          lastProgressRef.current = pct
          setLoadProgress(pct)
        }
      }
    }

    xhr.onload = () => {
      if (loadDelayRef.current) {
        clearTimeout(loadDelayRef.current)
        loadDelayRef.current = null
      }
      if (xhr.status === 200) {
        const blob = xhr.response
        const objUrl = URL.createObjectURL(blob)
        if (prevObjUrlRef.current) URL.revokeObjectURL(prevObjUrlRef.current)
        prevObjUrlRef.current = objUrl
        setImgSrc(objUrl)
        setLoadProgress(100)
        setPreviewLoading(false)
      } else {
        setImageError(true)
        setPreviewLoading(false)
      }
    }

    xhr.onerror = () => {
      if (loadDelayRef.current) {
        clearTimeout(loadDelayRef.current)
        loadDelayRef.current = null
      }
      setImageError(true)
      setPreviewLoading(false)
    }

    xhr.ontimeout = () => {
      if (loadDelayRef.current) {
        clearTimeout(loadDelayRef.current)
        loadDelayRef.current = null
      }
      setImageError(true)
      setPreviewLoading(false)
    }

    xhr.send()

    return () => {
      if (loadDelayRef.current) {
        clearTimeout(loadDelayRef.current)
        loadDelayRef.current = null
      }
      xhr.abort()
    }
  }, [debouncedUrl, retryNonce])

  // Pulizia blob al disinnesco
  useEffect(() => {
    return () => {
      if (prevObjUrlRef.current) {
        URL.revokeObjectURL(prevObjUrlRef.current)
        prevObjUrlRef.current = ""
      }
    }
  }, [])

  // Exit-confirm supersedes the zoom overlay: close it so two dialogs are
  // never active (the shared Modal skips focus-restore when focus already
  // moved to the superseding dialog; closing here never discards or saves).
  useEffect(() => {
    if (suspended) setZoomed(false)
  }, [suspended])

  // Aspect conforme all'URL (stessa shape effettiva del builder): switch
  // immediato, senza mixing durante il debounce (l'immagine precedente resta
  // in buffer finché la nuova non è pronta).
  const isLandscape =
    isThumbnail ||
    previewShape === "landscape" ||
    (previewShape == null && ed.defaultPosterShape === "landscape")

  // The enlarged editor and the two-state switch are editor surfaces.
  // Thumbnail editor: the same enlarged drag surface as the poster, enabled
  // only with the badge master ON (raw still = nothing to manipulate).
  const editorActive = !isThumbnail || ed.defaultEpisodeThumbnails

  // Two-state preview switch (Settings only): the poster either paints the
  // configured ranking badge (configured layout untouched, Fresh/Card
  // included) or the ACTUAL without-ranking composition (next enabled
  // informational bucket / genre+rating). It reuses `previewFamily`: `rank`
  // targets the ranking state, `info`/`extra` target the fallback. The pressed
  // state describes the REQUEST that produced the displayed image, never the
  // mere configuration: a rank is only claimed when the query narrows to
  // `sash=rank` (the badge value is the real source rank, or the existing
  // disclosed Settings demo sample when the previewed title has none — this
  // switch never promises a live chart rank). Everything else is numeral-free.
  const rankConfigured = isDefaultsPreviewRankConfigured({
    defaultRankingBadges: ed.defaultRankingBadges,
    defaultSashOrder: ed.defaultSashOrder,
    landscape: ed.landscape,
    // The thumbnail target has no poster rank state (switch hidden): passing
    // null keeps the poster fallback resolution valid without inventing one.
    previewShape: previewShape === "thumbnail" ? null : (previewShape ?? null),
    defaultPosterShape: ed.defaultPosterShape,
  })
  // - `rank` family: `sash=rank` → numeral (configured layout kept; the
  //   renderer's own displayability gates — Fresh 1..100, Card 1..20 — stay
  //   as authoritative as they are for the delivered poster).
  // - `info`/`extra`: `rank` dropped from the sash → never a numeral, even
  //   when the title has a rank.
  // - `auto`/`logo`/`gradient`/`genre`/`ratings`/`quality`: the full
  //   configured priority, so whether a numeral is painted depends on live
  //   source data (an `upcoming`/`award` bucket can win over `rank`). Unknown
  //   transitional request → no state pressed: the control never claims a
  //   rank it cannot show.
  // - No configured rank at all (master OFF / bucket removed): every request
  //   is numeral-free → `without`.
  const rankState: "with" | "without" | "unset" = !rankConfigured
    ? "without"
    : previewFamily === "rank"
      ? "with"
      : previewFamily === "info" || previewFamily === "extra" || previewFamily === "pre" || previewFamily === "position"
        ? "without"
        : "unset"
  const rankSwitchEnabled = editorActive && !!onPreviewFamilyChange && !isThumbnail
  // Ranked switch of the enlarged editor; the stage draws its own below the poster.
  const renderRankSwitch = () => {
    if (!rankSwitchEnabled) return null
    const testId = "defaults-preview-rank-state-zoom"
    return (
      <div
        role="group"
        aria-label={t("ui.posterLayout")}
        data-testid={testId}
        data-rank-state={rankState}
        className={`${TB_GROUP} justify-center shrink-0`}
      >
        {(["with", "without"] as const).map((state) => {
          const active = rankState === state
          // `with` is only offered when the configured preview can actually
          // produce a rank (master ON + rank bucket): never a dead/lying state.
          const unavailable = state === "with" && !rankConfigured
          return (
            <button
              key={state}
              type="button"
              data-testid={`${testId}-${state}`}
              aria-pressed={active}
              aria-disabled={unavailable || undefined}
              aria-describedby={unavailable ? rankHintId : undefined}
              title={unavailable ? t("ui.trendDefaultHint") : t(state === "with" ? "ui.badgeDragRanked" : "ui.badgeDragFallback")}
              onClick={() => {
                if (unavailable) return
                onPreviewFamilyChange?.(state === "with" ? "rank" : "extra")
              }}
              className={unavailable ? `${tbSegment(false, "md")} !text-zinc-500 opacity-50 !cursor-not-allowed hover:!bg-transparent` : tbSegment(active, "md")}
            >
              {t(state === "with" ? "ui.badgeDragRanked" : "ui.badgeDragFallback")}
            </button>
          )
        })}
        {!rankConfigured && (
          <span id={rankHintId} className="sr-only">{t("ui.trendDefaultHint")}</span>
        )}
      </div>
    )
  }

  // Enlarged editor (shared Modal: focus trap, Escape, backdrop, focus/scroll
  // restore): overlay above the settings dialog (z-[100]). The regular global
  // preview opens STRAIGHT into the editing surface: the same server-rendered
  // image plus the editor-only layer (handles from the renderer, alignment
  // guides, selection and aspect-preserving corner resize). Nothing is baked
  // into the render. Clicking the poster NEVER closes it (no accidental loss
  // of an in-progress gesture): the explicit Close control, Escape and the
  // backdrop keep the normal Modal behavior. The drag-MODE toggle lives here
  // only — the small preview exposes no manipulation at all. Draft/simple-chrome
  // previews keep the read-only enlarge view. `min-w-0`: the panel is a flex
  // item of the overlay — without it `min-width: auto` lets the poster's
  // intrinsic width force the panel past narrow viewports.
  const zoomModal = (
    <Modal
      isOpen={zoomed}
      onClose={() => setZoomed(false)}
      labelledBy="defaults-preview-zoom-title"
      overlayClassName="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in"
      className="max-w-3xl text-center min-w-0 max-h-[calc(100dvh-2rem)] overflow-y-auto"
    >
      <h3 id="defaults-preview-zoom-title" className="sr-only">{demoTitle}</h3>
      {imgSrc && editorActive ? (
        <button
          type="button"
          data-testid="defaults-preview-badge-edit-close"
          onClick={() => setZoomed(false)}
          aria-label={t("ui.defaultsPreviewZoomClose")}
          title={t("ui.close")}
          className="absolute top-3 right-3 z-10 h-11 w-11 inline-flex items-center justify-center rounded-full border border-white/10 bg-white/10 text-zinc-200 hover:bg-white/20 hover:text-white cursor-pointer transition duration-150 active:scale-90 touch-manipulation"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      ) : null}
      {imgSrc ? (
        <div className="flex flex-col items-center gap-2 min-w-0">
          {editorActive && (
            <div className="flex items-center justify-center gap-2 flex-wrap w-full px-11">
              {/* GROUP vs ITEM level: the explicit target switch of the
                  editor (two labelled buttons, one active mode at a time). */}
              {!layoutLocked && <div
                role="group"
                aria-label={t("ui.badgeTargetLevel")}
                data-testid="defaults-preview-target-level"
                className={TB_GROUP}
              >
                {(["group", "item"] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    data-testid={`defaults-preview-target-level-${level}`}
                    aria-pressed={targetLevel === level}
                    aria-label={t(level === "group" ? "ui.badgeTargetGroups" : "ui.badgeTargetItems")}
                    title={t(level === "group" ? "ui.badgeTargetGroupsHint" : "ui.badgeTargetItemsHint")}
                    onClick={() => setTargetLevel(level)}
                    className={tbSegment(targetLevel === level)}
                  >
                    {t(level === "group" ? "ui.badgeTargetGroups" : "ui.badgeTargetItems")}
                  </button>
                ))}
              </div>}
              <div ref={setModeSlot} />
              {!layoutLocked && <DragGridToggle
                enabled={dragGrid}
                onToggle={() => {
                  const next = !dragGrid
                  setDragGrid(next)
                  writeDragGrid(next)
                }}
              />}
              {renderRankSwitch()}
            </div>
          )}
          {editorActive ? (
            <>
              <div
                className="relative inline-block max-w-full min-w-0"
                data-testid="defaults-preview-zoom-drag-area"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imgSrc}
                  alt={demoTitle}
                  draggable={false}
                  className="block mx-auto max-h-[78dvh] [@media(max-height:699px)]:max-h-[60dvh] w-auto max-w-full object-contain rounded-xl"
                />
                <PosterBadgeDragLayer
                  previewUrl={debouncedUrl}
                  shape={isLandscape ? "landscape" : "poster"}
                  enabled
                  gridOn={dragGrid && !layoutLocked}
                  modeSlot={modeSlot}
                  onLocked={setLayoutLocked}
                  targetLevel={targetLevel}
                  adapter={isThumbnail ? thumbnailGeometryAdapter : undefined}
                />
              </div>
              {layoutLocked && <p className="text-xs text-zinc-400" data-testid="layout-locked-hint">{t("ui.layoutLocked")}</p>}
            </>
          ) : (
            <button
              type="button"
              onClick={() => setZoomed(false)}
              aria-label={t("ui.defaultsPreviewZoomClose")}
              className="block w-full cursor-zoom-out"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imgSrc}
                alt={demoTitle}
                className="mx-auto max-h-[78dvh] [@media(max-height:699px)]:max-h-[60dvh] w-auto max-w-full object-contain rounded-xl"
              />
            </button>
          )}
        </div>
      ) : null}
    </Modal>
  )

  const touchable = !!stagePart && editorActive && !debouncedUrl.startsWith(THUMBNAIL_RAW_STILL_BASE) && !!imgSrc && !imageError
  const stageChoice = (on: boolean) =>
    `min-h-9 min-w-0 flex-1 cursor-pointer rounded-[9px] px-2 text-[13px] leading-tight font-medium transition focus-visible:outline-2 focus-visible:outline-accent-orange disabled:cursor-not-allowed disabled:opacity-40 ${
      on ? "bg-[#f4efe8] text-[#252321]" : "text-[#b5aca1] hover:text-[#f4efe8]"
    }`
  const stageButton = (icon: ReactNode, label: string, onClick: () => void, expanded?: boolean) => (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-expanded={expanded}
      title={label}
      className={`grid h-8 w-8 cursor-pointer place-items-center rounded-lg hover:bg-[#221f1b] hover:text-[#f4efe8] focus-visible:outline-2 focus-visible:outline-accent-orange max-md:h-11 max-md:w-11 max-md:rounded-xl max-md:bg-[#221f1b] ${expanded ? "text-[#f0774a]" : "text-[#b5aca1]"}`}
    >
      {icon}
    </button>
  )
  return (
    <>
      <div data-stage-poster="" data-title-searching={titleSearch || undefined} className={`grid min-h-32 flex-1 place-items-center [container-type:size] md:min-h-0 ${titleSearch ? "max-md:hidden" : ""}`}>
        <div
          data-testid="defaults-preview-media"
          style={clientStyle}
          className={`relative select-none ${
            isLandscape ? "aspect-video w-[min(100cqw,177.7cqh)]" : "aspect-[2/3] w-[min(100cqw,66.6cqh)]"
          }`}
        >
          {/* Clips the picture only: the corners of a badge on the edge stay reachable. */}
          <div className="absolute inset-0 overflow-hidden rounded-[14px] bg-[#221f1b]">
          {previewLoading && (
            <div className="absolute inset-x-0 top-0 z-30 h-1 overflow-hidden bg-accent-orange/20">
              <div className="h-full bg-accent-orange transition duration-200" style={{ width: `${Math.max(loadProgress, 10)}%` }} />
            </div>
          )}
          {prevSrc && prevSrc !== imgSrc && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={prevSrc} alt="" aria-hidden="true" className={`absolute inset-0 h-full w-full ${isLandscape ? "object-contain" : "object-cover"}`} />
          )}
          {imgSrc ? (
            <button
              type="button"
              // The parts are not known yet: a touch must not open something else.
              onClick={touchable ? undefined : () => setZoomed(true)}
              aria-label={t("ui.defaultsPreviewZoomOpen")}
              aria-expanded={zoomed}
              tabIndex={touchable ? -1 : undefined}
              aria-hidden={touchable || undefined}
              className={`absolute inset-0 h-full w-full ${touchable ? "cursor-default" : "cursor-zoom-in"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imgSrc}
                alt={demoTitle}
                draggable={false}
                onLoad={handleImgLoad}
                onAnimationEnd={() => { setPrevSrc(null); setFadingSrc("") }}
                onError={() => setImageError(true)}
                className={`absolute inset-0 h-full w-full ${isLandscape ? "object-contain" : "object-cover"} ${prevSrc && prevSrc !== imgSrc ? (fadingSrc === imgSrc ? "animate-preview-fade" : "opacity-0") : ""}`}
              />
            </button>
          ) : (
            <div className="absolute inset-0 animate-pulse bg-white/5" />
          )}
          {imageError && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/85 p-4 text-center">
              <p className="text-sm font-medium text-[#f4efe8]">{t("ui.posterLoadError")}</p>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="min-h-9 cursor-pointer rounded-[9px] bg-[#f4efe8] px-3.5 text-[13px] font-semibold text-[#252321]"
              >
                {t("ui.retry")}
              </button>
            </div>
          )}
          </div>
          {touchable && (
            <PosterBadgeDragLayer
              key={previewShape ?? "poster"}
              previewUrl={debouncedUrl}
              shape={isLandscape ? "landscape" : "poster"}
              enabled
              modeSlot={null}
              stage={isThumbnail ? { ...stagePart, thumbnail: true } : stagePart}
              adapter={isThumbnail ? thumbnailGeometryAdapter : undefined}
              data-testid="stage-parts"
            />
          )}
        </div>
      </div>
      {touchable && (
        <div data-stage-hint="" className="-my-1 flex shrink-0 items-center justify-center gap-2 text-xs text-[#b5aca1] max-md:hidden">
          <span>{t(isThumbnail ? "ui.settingsTouchThumbnail" : "ui.settingsTouchPoster")}</span>
          {stageButton(<Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />, t("ui.defaultsPreviewZoomOpen"), () => setZoomed(true))}
        </div>
      )}
      <div data-stage-controls="" className="flex shrink-0 items-center gap-2 md:empty:hidden">
        {isThumbnail && (
          <div role="group" aria-label={t("ui.settingsThumbSeenIn")} className="flex min-w-0 flex-1 gap-1 rounded-xl bg-[#221f1b] p-1">
            {(["stremio", "nuvio"] as const).map((client) => (
              <button key={client} type="button" aria-pressed={thumbClient === client} onClick={() => setThumbClient(client)} className={stageChoice(thumbClient === client)}>
                {client === "stremio" ? "Stremio" : "Nuvio"}
              </button>
            ))}
          </div>
        )}
        {rankSwitchEnabled && (
          <div
            role="group"
            aria-label={t("ui.posterLayout")}
            data-testid="defaults-preview-rank-state"
            data-rank-state={rankState}
            className="flex min-w-0 flex-1 gap-1 rounded-xl bg-[#221f1b] p-1"
          >
            {(["with", "without"] as const).map((state) => {
              const unavailable = state === "with" && !rankConfigured
              return (
                <button
                  key={state}
                  type="button"
                  data-testid={`defaults-preview-rank-state-${state}`}
                  aria-pressed={rankState === state}
                  disabled={unavailable}
                  title={unavailable ? t("ui.trendDefaultHint") : undefined}
                  onClick={() => onPreviewFamilyChange?.(state === "with" ? "rank" : "extra")}
                  className={stageChoice(rankState === state)}
                >
                  {t(state === "with" ? "ui.settingsRanked" : "ui.settingsUnranked")}
                </button>
              )
            })}
          </div>
        )}
        {/* On a phone the title search and the enlarged editor are two buttons: the room goes to the poster. */}
        <div className="settings-preview-mobile-actions ms-auto flex shrink-0 gap-1 md:hidden">
          {stageButton(<Search className="h-4 w-4" aria-hidden="true" />, t("ui.settingsChangeTitle"), () => setTitleSearch((v) => !v), titleSearch)}
          {touchable && stageButton(<Maximize2 className="h-4 w-4" aria-hidden="true" />, t("ui.defaultsPreviewZoomOpen"), () => setZoomed(true))}
        </div>
      </div>
      <div data-title-searching={titleSearch || undefined} className={`settings-preview-title-search shrink-0 rounded-xl bg-[#221f1b] px-2 [&>div]:mt-0 ${titleSearch ? "" : "max-md:hidden"}`}>
        <DefaultsPreviewTitleSearch
          // Opened by the button of the phone: straight to the field.
          key={String(titleSearch)}
          defaultOpen={titleSearch}
          tmdbKey={tmdbKey}
          hasServerKey={serverHasTmdbKey}
          language={searchLanguage}
          demoMedia={demoMedia ?? null}
          onDemoMediaChange={(m) => {
            setTitleSearch(false)
            onDemoMediaChange?.(m)
          }}
        />
      </div>
      {/* In the bottom padding of the stage: the poster keeps its size. */}
      {!isThumbnail && imgSrc && !imageError && (
        <p data-testid="preview-sample-note" className="-mt-1.5 shrink-0 text-center text-xs text-[#b5aca1] md:-mb-3 lg:-mb-[22px]">{t("ui.previewSampleValues")}</p>
      )}
      {zoomModal}
    </>
  )
}
