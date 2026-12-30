"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Film,
  ImageOff,
  MoreHorizontal,
  RotateCcw,
  X } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { userFetch } from "@/lib/http"
import { useEpisodeStills,fetchEpisodeStills, type TMDBEpisodeStill } from "@/lib/useEpisodeStills"
import { buildEpisodeThumbnailUrl, episodeStillKey, EPISODE_FILLER_COLORS, EPISODE_THUMBNAIL_PREVIEW_WIDTH, sanitizeEpisodeFillerStatus, sanitizeEpisodeStillPath, type EpisodeFillerStatus } from "@/lib/episode-stills"
import {
  buildBulkFillerCorrectionIssue,
  buildFillerCorrectionIssueUrl,
  compressEpisodeNumbers,
  FILLER_CORRECTION_DIRECT_VIEWING,
  FILLER_CORRECTION_SOURCES,
  FILLER_CORRECTION_STATUS_LABELS,
  type FillerCorrectionStatus,
  isFillerCorrectionPrototypeEnabled,
  MAX_BULK_CORRECTION_EPISODES,
  type FillerCorrectionSource } from "@/lib/filler-correction-issue"
import {
  clampThumbnailBadgeOffset,
  clampThumbnailBadgeScale,
  sanitizeThumbnailBadgeAnchor,
  sanitizeThumbnailBadgeStyle,
  sanitizeThumbnailVoteSource } from "@/components/settings/thumbnail-preview"
import { ThumbnailRotationSelector } from "@/components/settings/ThumbnailRotationSelector"
import { Modal } from "@/components/ui/Modal"

export interface PreviewVideo {
  id: string
  name: string
  season: number
  episode: number
  overview?: string
  thumbnail?: string
  released?: string
  rating?: string
  /** Original TMDB S:E when the visible ordering is remapped (Episode Groups). */
  stillSeason?: number
  stillEpisode?: number
}

export interface PreviewSeason {
  season: number
  name: string
  overview?: string
  episodes: PreviewVideo[]
}

export const STILL_THUMB_BASE = "https://image.tmdb.org/t/p/w185"
/** Tiles to choose from are ~200px wide: sharper than the list thumbs. */
const STILL_TILE_BASE = "https://image.tmdb.org/t/p/w300"
/** The scene preview is large: the 320 default would be upscaled. */
const STUDIO_PREVIEW_WIDTH = 1280

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/70 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
const ICON_BUTTON = `grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[var(--border-strong)] bg-[var(--border-subtle)] text-zinc-100 transition hover:bg-[var(--border-strong)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer ${FOCUS_RING}`
const SECONDARY_BUTTON = `h-[42px] rounded-xl border border-[var(--border-strong)] bg-[var(--border-subtle)] px-4 text-[14px] font-semibold text-zinc-100 transition hover:bg-[var(--border-strong)] active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${FOCUS_RING}`
const PREVIEW_IMAGE =
  "aspect-video w-full rounded-xl bg-zinc-900 object-cover shadow-2xl shadow-black/40 lg:h-full lg:w-auto lg:max-w-full lg:rounded-2xl"

/**
 * Fixed height, whatever the number of images: only this strip scrolls, the
 * preview and the buttons above never move. Desktop = one row of five 16:9
 * tiles with its caption, plus a slice of the next row as a scroll cue.
 */
const STILLS_PANEL =
  "min-h-[150px] flex-1 overflow-y-auto pb-3 [scrollbar-color:var(--border-strong)_transparent] [scrollbar-width:thin] lg:h-[calc((100cqw-56px)*9/80+66px)] lg:min-h-0 lg:flex-none lg:px-1 lg:pt-1"

function StillCaption({ source, active }: { source: "TMDB" | "TVDB"; active: boolean }) {
  const { t } = useT()
  return (
    <span className={`mt-1.5 block truncate text-[12.5px] ${active ? "font-semibold text-zinc-50" : "text-zinc-300"}`}>
      {source}{active ? ` · ${t("ui.studioInUse")}` : ""}
    </span>
  )
}

/**
 * Session cache + in-flight coalescing for the read-only filler lookups.
 *
 * The studio needs the classification of EVERY row it lists, so the endpoint is
 * called once per open regular season (`episodes=`) instead of once per S:E.
 * The promise itself is stored, so a second mount while the first is still in
 * flight joins it instead of firing a duplicate. Any failure resolves to an
 * empty map (no dots/banner): the editor never blocks and never fabricates a
 * classification.
 */
const fillerStatusRequests = new Map<string, Promise<Record<string, EpisodeFillerStatus | null>>>()

function fetchEpisodeFillerStatuses(input: {
  seriesId: number
  season: number
  episodes: number[]
  tmdbKey?: string | null
  user?: string | null
}): Promise<Record<string, EpisodeFillerStatus | null>> {
  const key = `${input.seriesId}:${input.season}:${input.episodes.join(",")}`
  const cached = fillerStatusRequests.get(key)
  if (cached) return cached

  const params = new URLSearchParams({
    tmdb: String(input.seriesId),
    season: String(input.season),
    episodes: input.episodes.join(","),
  })
  // Scoped user: the server resolves the SAME namespace keys the editor used
  // (BYOK), exactly like the composed image URLs.
  if (input.user) params.set("u", input.user)

  const request = userFetch(`/api/filler-status?${params.toString()}`, {
    headers: input.tmdbKey ? { "x-api-key": input.tmdbKey } : undefined,
  })
    .then(async (res) => {
      const out: Record<string, EpisodeFillerStatus | null> = {}
      if (!res.ok) return out
      const json = (await res.json()) as { statuses?: unknown }
      const raw = json?.statuses
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out
      for (const [episode, value] of Object.entries(raw as Record<string, unknown>)) {
        out[episode] = sanitizeEpisodeFillerStatus(value)
      }
      return out
    })
    .catch(() => ({} as Record<string, EpisodeFillerStatus | null>))
  fillerStatusRequests.set(key, request)
  return request
}

/** i18n keys of the four classification labels (same text as the banner). */
const FILLER_STATUS_LABEL_KEYS: Record<EpisodeFillerStatus, string> = {
  manga: "ui.thumbnailFillerStatusManga",
  anime: "ui.thumbnailFillerStatusAnime",
  filler: "ui.thumbnailFillerStatusFiller",
  mixed: "ui.thumbnailFillerStatusMixed",
  recap: "ui.thumbnailFillerStatusRecap",
  lightnovel: "ui.thumbnailFillerStatusLightnovel",
  manhwa: "ui.thumbnailFillerStatusManhwa",
}

/** Still provider chosen in the right-pane tabs. */
type StillSource = "tmdb" | "tvdb"

/** One episode of the left pane, in the visible ordering. */
interface StudioEpisodeRow {
  key: string
  season: number
  episode: number
  /**
   * Original TMDB S:E when the visible ordering is remapped (Episode Groups):
   * stills are fetched with this pair, the override stays keyed by `key`.
   */
  stillSeason?: number
  stillEpisode?: number
  name: string
  defaultStill: string | null
  tvdbImage: string | null
}

/** Draft key of the shared bulk-correction fields (never a real S:E). */
const BULK_CORRECTION_DRAFT_KEY = "__bulk__"

/**
 * Draft choice for one episode. `tmdb` carries the explicit still path (the
 * only value `/meta` accepts as a per-episode override); `tvdb` records that
 * the user chose the TVDB cover, which `/meta` serves by NOT emitting a TMDB
 * override (the space metadata source decides the composed base); `default`
 * drops the saved override of one episode, whatever the space source is.
 */
type StagedStill =
  | { provider: "tmdb"; still: string }
  | { provider: "tvdb" }
  | { provider: "default" }

/** TMDB still path from a raw episode thumbnail URL (null for other hosts). */
export function stillPathFromThumbnail(url?: string | null): string | null {
  return url?.match(/^https?:\/\/image\.tmdb\.org\/t\/p\/[^/]+(\/.+)$/)?.[1] ?? null
}

/**
 * TVDB episode cover from a raw thumbnail URL. TVDB publishes ONE image per
 * episode (no variant gallery), so the TVDB tab shows that single cover or an
 * honest empty state — never a fabricated list of variants.
 */
function tvdbCoverFromThumbnail(url?: string | null): string | null {
  return url && /^https?:\/\/artworks\.thetvdb\.com\/[^?#\s]+$/i.test(url) ? url : null
}

/** Raw still URL for a left-grid cell (no `/api/thumbnail`, no composed badge). */
function rawStillUrl(still?: string | null): string | null {
  return still ? `${STILL_THUMB_BASE}${still}` : null
}

/**
 * Raw still URL of a left-grid cell: the plain TMDB still, never the composed
 * `/api/thumbnail` request. The grid only lists/navigates episodes, so it must
 * not trigger one badge recomposition (and one compositor render) per cell;
 * the composed look stays in the center preview and in `/meta`, which share
 * the same request.
 *
 * Loading/error are per cell: a shimmer while the image loads, the Film
 * placeholder when the still is missing or cannot be loaded. The fallback
 * never throws and never blocks the rest of the list.
 */
function EpisodeRowThumbnail({ src }: { src: string | null }) {
  const [state, setState] = useState<"loading" | "loaded" | "error">("loading")
  useEffect(() => {
    setState("loading")
  }, [src])

  if (!src || state === "error") {
    return (
      <span className="w-full h-full flex items-center justify-center bg-white/[0.03]">
        <Film className="w-3 h-3 text-zinc-500" aria-hidden="true" />
      </span>
    )
  }

  return (
    <>
      {state === "loading" && (
        <span
          data-testid="episode-row-thumb-loading"
          aria-hidden="true"
          className="absolute inset-0 skeleton-shimmer"
        />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        data-testid="episode-row-thumb"
        src={src}
        alt=""
        loading="lazy"
        onLoad={() => setState("loaded")}
        onError={() => setState("error")}
        className={`w-full h-full object-cover transition-opacity ${
          state === "loaded" ? "opacity-100" : "opacity-0"
        }`}
      />
    </>
  )
}

/**
 * Fullscreen "episode thumbnail studio" for one episode, opened from the single
 * entry button in the card: the user stages still overrides for MANY episodes
 * and persists them together with a single save.
 *
 * - EPISODES: one season at a time, every episode with its current still;
 * - SCENE: large composed `/api/thumbnail` preview of the selected episode with
 *   the current space Miniature defaults (same look `/meta` serves), then every
 *   TMDB still plus the single TVDB cover. Clicking a tile STAGES the choice
 *   and its provider (no mapping write, no save);
 * - BOTTOM BAR: "Save thumbnails" writes all staged `S:E` overrides into the
 *   editor state and persists them with the THUMBNAIL-ONLY PATCH (only
 *   `episodeThumbnailStills`/`thumbnailRotation`; poster fields, poster `mv`
 *   and poster caches are never touched). A title with no mapping yet falls
 *   back to the full save, which is the only path that creates its record.
 *   "Cancel" clears the staged draft. Closing without saving discards the
 *   draft: the staged map lives only in this component and is never written to
 *   the mapping until the Save button runs.
 */
export function EpisodeStillStudio({
  seriesId,
  season,
  episode,
  title,
  malId,
  tmdbKey,
  defaultStill,
  seasons,
  standardNumbering,
  readOnly = false,
  stills = "tmdb",
  onClose,
}: {
  seriesId: number
  season: number
  episode: number
  /** Visible series title, prefilled in the correction issue. */
  title: string
  /** MAL id when the loaded title carries one, else null. */
  malId?: number | null
  tmdbKey?: string | null
  defaultStill?: string | null
  seasons: PreviewSeason[]
  /** False = visible ordering is Parts/TVDB/AniZip. Stills use the original
   * TMDB S:E when the payload carries it (Parts/Episode Groups), otherwise the
   * standard S:E of the same visible numbers (TVDB/AniZip). */
  standardNumbering: boolean
  /**
   * Read-only studio (no tabs, no batch bar): kept for callers that only need
   * to preview the composed thumbnail. The default studio is editable for
   * both providers.
   */
  readOnly?: boolean
  /** Space base still provider (initial tab/selection and `stills` contract). */
  stills?: "tmdb" | "tvdb"
  onClose: () => void
}) {
  const { t, lang } = useT()
  const ed = usePosterEditor()
  const saveConfig = usePSelector((v) => v.saveConfig)
  // Thumbnail-only save (poster fields/`mv` untouched). Optional in the
  // context type: harnesses that only stub `saveConfig` keep the old path.
  const saveThumbnailSettings = usePSelector((v) => v.saveThumbnailSettings)
  // Scoped user (multi-user): the composed <img> URL cannot carry session
  // headers, so it must carry the namespace (`u=`) for the server-side TVDB /
  // IMDb-id key resolution to see the same keys the editor used.
  const userId = usePSelector((v) => v.currentUserId)
  const genres = usePSelector((v) => v.metaInfo?.genres)
  const initialKey = episodeStillKey(season, episode)
  const [selectedKey, setSelectedKey] = useState(initialKey)
  // Draft choices for every touched episode (still path OR provider-only).
  // Never persisted until Save.
  const [staged, setStaged] = useState<Record<string, StagedStill>>({})
  // One season is listed at a time, starting from the opening episode's.
  const [activeSeason, setActiveSeason] = useState(season)
  const openSeasons = useMemo(() => new Set([activeSeason]), [activeSeason])
  const [menuOpen, setMenuOpen] = useState(false)
  const [saveNonce, setSaveNonce] = useState(0)
  const [saving, setSaving] = useState(false)
  // Per-title daily rotation draft (null = inherit the space default). Saved
  // with the same batch Save as the still overrides, so the studio preview and
  // `/meta` stay WYSIWYG. `savedRotation` only advances on a successful save,
  // so a failed attempt keeps the Save button enabled for a retry.
  const [rotationDraft, setRotationDraft] = useState<boolean | null>(
    ed.thumbnailRotationOverride ?? null,
  )
  const [savedRotation, setSavedRotation] = useState<boolean | null>(
    ed.thumbnailRotationOverride ?? null,
  )
  const rotationChanged = rotationDraft !== savedRotation
  const pendingRotationRef = useRef<boolean | null>(null)
  // The save runs in an effect AFTER the editor state commit, so the saver
  // (rebuilt with the new `episodeThumbnailStills`) serializes the whole batch.
  const pendingSaveRef = useRef<Record<string, StagedStill> | null>(null)
  const saveConfigRef = useRef(saveConfig)
  useEffect(() => {
    saveConfigRef.current = saveConfig
  }, [saveConfig])
  const saveThumbnailSettingsRef = useRef(saveThumbnailSettings)
  useEffect(() => {
    saveThumbnailSettingsRef.current = saveThumbnailSettings
  }, [saveThumbnailSettings])

  /** TMDB override of one S:E: the draft wins, also when it removes the saved one. */
  const overrideFor = (key: string): string | null => {
    const draft = staged[key]
    if (draft) return draft.provider === "tmdb" ? sanitizeEpisodeStillPath(draft.still) : null
    return sanitizeEpisodeStillPath(ed.episodeThumbnailStills?.[key])
  }

  // Flat episode index for the left pane. The opening episode wins for its own
  // default still (the caller already resolved it); every other row derives the
  // TMDB path from its own thumbnail and falls back to the picker's first still.
  const episodes = useMemo(() => {
    /** Single TVDB episode cover from the preview payload (or null). */
    const rows: StudioEpisodeRow[] = []
    const seen = new Set<string>()
    for (const s of seasons) {
      for (const ep of s.episodes) {
        const key = episodeStillKey(ep.season, ep.episode)
        if (seen.has(key)) continue
        seen.add(key)
        rows.push({
          key,
          season: ep.season,
          episode: ep.episode,
          stillSeason: ep.stillSeason,
          stillEpisode: ep.stillEpisode,
          name: ep.name,
          defaultStill:
            key === initialKey
              ? sanitizeEpisodeStillPath(defaultStill) ?? stillPathFromThumbnail(ep.thumbnail)
              : stillPathFromThumbnail(ep.thumbnail),
          tvdbImage: tvdbCoverFromThumbnail(ep.thumbnail),
        })
      }
    }
    if (!seen.has(initialKey)) {
      rows.unshift({
        key: initialKey,
        season,
        episode,
        name: "",
        defaultStill: sanitizeEpisodeStillPath(defaultStill),
        tvdbImage: null,
      })
    }
    return rows
  }, [seasons, initialKey, season, episode, defaultStill])

  /**
   * True when EVERY visible row carries the ORIGINAL TMDB S:E (Episode Groups):
   * stills are fetched with that pair, so the numbering caveat no longer
   * applies. TVDB/AniZip rows have no such pair, and a partial group payload
   * keeps the honest caveat.
   */
  const stillNumberingKnown = useMemo(
    () =>
      episodes.length > 0 &&
      episodes.every((row) => typeof row.stillSeason === "number" && typeof row.stillEpisode === "number"),
    [episodes],
  )

  /**
   * Filler classification is keyed by ABSOLUTE episode. It is resolvable with
   * standard TMDB numbering, or with a remapped ordering that carries the
   * ORIGINAL TMDB S:E (Episode Groups): the lookup then uses that pair, never
   * the visible one. TVDB/AniZip expose no such pair and stay suppressed.
   */
  const fillerNumberingKnown = standardNumbering || stillNumberingKnown

  // Default still per S:E (opening episode's caller-resolved still, every other
  // row from its own TMDB thumbnail): the grid preview composes THAT base
  // without an extra fetch per episode.
  const defaultStillByKey = useMemo(
    () => new Map(episodes.map((row) => [row.key, row.defaultStill])),
    [episodes],
  )
  // Single TVDB cover per S:E (never a variant list: TVDB exposes one episode
  // image). Used by the grid cell and by the TVDB tab.
  const tvdbImageByKey = useMemo(
    () => new Map(episodes.map((row) => [row.key, row.tvdbImage])),
    [episodes],
  )

  /**
   * First-still fallback for the left grid.
   *
   * An episode whose preview payload carries no TMDB thumbnail (or a non-TMDB
   * cover) used to stay a placeholder icon until the user selected it. Every
   * OPEN season now resolves the first still of its S:E rows through the SAME
   * images endpoint the picker uses, and the composed cell renders immediately.
   *
   * Lazy and bounded: only rows of expanded seasons are fetched, once per S:E
   * and serially; a saved/staged/default still always wins (no request at all),
   * and a failed lookup keeps the honest placeholder without blocking the rest.
   */
  const [gridFallbackStills, setGridFallbackStills] = useState<Record<string, string>>({})
  const gridFallbackAttempted = useRef<Set<string>>(new Set())
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  useEffect(() => {
    if (seriesId <= 0) return
    const targets: {
      key: string
      season: number
      episode: number
      stillSeason?: number
      stillEpisode?: number
    }[] = []
    for (const row of episodes) {
      if (!openSeasons.has(row.season)) continue
      if (gridFallbackAttempted.current.has(row.key)) continue
      const stagedEntry = staged[row.key]
      const known =
        (stagedEntry
          ? stagedEntry.provider === "tmdb" ? sanitizeEpisodeStillPath(stagedEntry.still) : null
          : sanitizeEpisodeStillPath(ed.episodeThumbnailStills?.[row.key])) ??
        row.defaultStill ??
        // A TVDB cover (explicit choice, or TVDB ordering/source whose
        // thumbnail is the TVDB image) is its own raw base: no TMDB lookup.
        row.tvdbImage
      if (known) continue
      targets.push({
        key: row.key,
        season: row.season,
        episode: row.episode,
        stillSeason: row.stillSeason,
        stillEpisode: row.stillEpisode,
      })
    }
    if (targets.length === 0) return
    // Mark BEFORE fetching so a re-render (or another expanded season) never
    // queues the same S:E twice.
    for (const target of targets) gridFallbackAttempted.current.add(target.key)
    void (async () => {
      for (const target of targets) {
        try {
          const rows = await fetchEpisodeStills(
            seriesId,
            target.stillSeason ?? target.season,
            target.stillEpisode ?? target.episode,
            tmdbKey,
          )
          const first = rows[0]?.file_path
          if (!first || !mountedRef.current) continue
          setGridFallbackStills((prev) =>
            prev[target.key] ? prev : { ...prev, [target.key]: first },
          )
        } catch {
          // Honest placeholder stays; the rest of the grid is unaffected.
        }
      }
    })()
  }, [episodes, openSeasons, staged, ed.episodeThumbnailStills, seriesId, tmdbKey])

  const current = useMemo(
    () =>
      episodes.find((row) => row.key === selectedKey) ?? {
        key: selectedKey,
        season,
        episode,
        name: "",
        defaultStill: sanitizeEpisodeStillPath(defaultStill),
        tvdbImage: null,
      },
    [episodes, selectedKey, season, episode, defaultStill],
  )

  // One hook call owns the selected episode's still list. The studio only
  // mounts while open, so its fetch is naturally lazy.
  // Its `select` is intentionally NOT used here: the studio stages the draft
  // and only the batch save writes the mapping.
  const stillsState = useEpisodeStills({
    seriesId,
    season: current.season,
    episode: current.episode,
    stillSeason: current.stillSeason,
    stillEpisode: current.stillEpisode,
    tmdbKey,
    defaultStill: current.defaultStill,
    user: userId,
  })

  /**
   * Real anime filler classification for the studio's episode list (never a
   * sample). Fetched from the read-only `/api/filler-status` endpoint only when
   * the space toggle is ON and the visible ordering is standard TMDB: `/meta`
   * suppresses the banner for remapped orderings (Episode Groups / TVDB /
   * AniZip), so asking there would label the wrong episode's absolute number.
   *
   * One BATCH request per open regular season covers every row (the endpoint
   * resolves them against the bundled snapshot), so each episode can show its
   * colored dot and the selected one its composed banner. Results are stored per
   * `S:E`: switching episodes can never show the previous episode's status while
   * the new lookup is in flight. Unknown or failed lookups stay absent
   * (fail-open to no dot/banner).
   */
  const [fillerStatusByKey, setFillerStatusByKey] = useState<Record<string, EpisodeFillerStatus>>({})
  // Keys whose lookup actually COMPLETED (success or null). Lets the studio tell
  // "still loading" apart from "not classified", so an unknown title gets an
  // honest note instead of silently rendering no banner.
  const [fillerResolvedByKey, setFillerResolvedByKey] = useState<Record<string, true>>({})
  const fillerBadgeEnabled = ed.defaultThumbnailFillerBadge === true
  useEffect(() => {
    if (!fillerBadgeEnabled || !fillerNumberingKnown || seriesId <= 0) return
    // Visible S:E -> the ORIGINAL TMDB S:E used for the absolute-episode
    // lookup. Standard ordering uses its own S:E; an Episode Group uses the
    // original pair carried by the payload. Rows without a resolvable pair are
    // skipped (never a guessed label).
    const bySourceSeason = new Map<number, { key: string; sourceEpisode: number }[]>()
    for (const entry of seasons) {
      if (entry.season <= 0 || !openSeasons.has(entry.season)) continue
      for (const ep of entry.episodes) {
        if (ep.season !== entry.season || ep.episode <= 0) continue
        const sourceSeason = standardNumbering ? ep.season : ep.stillSeason
        const sourceEpisode = standardNumbering ? ep.episode : ep.stillEpisode
        if (
          sourceSeason === undefined ||
          sourceSeason <= 0 ||
          sourceEpisode === undefined ||
          sourceEpisode <= 0
        ) {
          continue
        }
        const row = { key: episodeStillKey(ep.season, ep.episode), sourceEpisode }
        const list = bySourceSeason.get(sourceSeason)
        if (list) list.push(row)
        else bySourceSeason.set(sourceSeason, [row])
      }
    }
    if (bySourceSeason.size === 0) return
    let active = true
    for (const [sourceSeason, rows] of bySourceSeason) {
      const sourceEpisodes = [...new Set(rows.map((row) => row.sourceEpisode))]
      // The helper stores the in-flight promise per season list, so re-runs
      // (StrictMode double-invoke, expand/collapse) join it instead of firing a
      // duplicate request. Never keep a ref that makes the second run skip:
      // the first run's cleanup would then cancel the only live subscriber and
      // the banner/dots would never appear in development.
      void fetchEpisodeFillerStatuses({
        seriesId,
        season: sourceSeason,
        episodes: sourceEpisodes,
        tmdbKey,
        user: userId,
      }).then((statuses) => {
        if (!active) return
        const resolvedKeys = rows.map((row) => row.key)
        setFillerResolvedByKey((prev) => {
          let changed = false
          const next = { ...prev }
          for (const key of resolvedKeys) {
            if (next[key] !== true) {
              next[key] = true
              changed = true
            }
          }
          return changed ? next : prev
        })
        setFillerStatusByKey((prev) => {
          let next = prev
          for (const row of rows) {
            const status = statuses[String(row.sourceEpisode)]
            if (!status) continue
            if (next[row.key] === status) continue
            if (next === prev) next = { ...prev }
            next[row.key] = status
          }
          return next
        })
      })
    }
    return () => {
      active = false
    }
  }, [fillerBadgeEnabled, fillerNumberingKnown, standardNumbering, seriesId, seasons, openSeasons, tmdbKey, userId])
  const fillerStatus =
    fillerBadgeEnabled && fillerNumberingKnown ? fillerStatusByKey[current.key] ?? null : null
  // The note talks about anime: useless on a title known not to be animation
  // (TMDB genre 16). Unknown genres keep it.
  const animationTitle = !genres?.length || genres.some((g) => g.id === 16)
  /** Lookup finished with no classification: honest note, never a fake banner. */
  const fillerUnavailable =
    fillerBadgeEnabled &&
    fillerNumberingKnown &&
    animationTitle &&
    fillerResolvedByKey[current.key] === true &&
    fillerStatus === null

  /**
   * "Suggest filler correction" panel (opt-in: hidden by default; the build
   * must set `NEXT_PUBLIC_PICTORIUM_FILLER_CORRECTION=1` to show it).
   *
   * The link only PREFILLS a public GitHub issue: the user reviews and submits
   * with their own account. No token, no fetch, no issue created by Pictorium.
   * The in-app origin is logically direct viewing (the user is looking at the
   * episode), so the attestation starts checked; unchecking it requires a
   * clean source, fail-closed.
   *
   * Per-episode drafts: navigating the left pane can never carry a proposal
   * (or an unchecked attestation) from another S:E.
   *
   * Bulk mode: checking episode rows switches the panel to a multi-episode
   * selection (S:E keys). One type applies to the selection, per-row
   * dropdowns override it, and the panel prefills compressed ranges, titles
   * and one shared reason/attestation. Clearing the selection returns to the
   * historical single-episode mode, where the current episode is the target.
   */
  const correctionEnabled = isFillerCorrectionPrototypeEnabled()
  const [correctionOpen, setCorrectionOpen] = useState(false)
  const [proposalDraft, setProposalDraft] = useState<Record<string, EpisodeFillerStatus | "">>({})
  const [reasonDraft, setReasonDraft] = useState<Record<string, string>>({})
  const [watchedDraft, setWatchedDraft] = useState<Record<string, boolean>>({})
  const [sourceDraft, setSourceDraft] = useState<Record<string, FillerCorrectionSource | "">>({})
  const [sourceNotesDraft, setSourceNotesDraft] = useState<Record<string, string>>({})
  // Bulk correction: checkbox selection of S:E keys. Empty = the historical
  // single-episode mode, where the current episode is the implicit target.
  const [selectedCorrectionKeys, setSelectedCorrectionKeys] = useState<Set<string>>(
    () => new Set(),
  )
  // Optional per-episode overrides; blank = follow the bulk type.
  const [perEpisodeTypeDraft, setPerEpisodeTypeDraft] = useState<
    Record<string, EpisodeFillerStatus | "">
  >({})
  const [continuationDraft, setContinuationDraft] = useState("")
  const selectionEnabled = correctionEnabled && fillerBadgeEnabled && standardNumbering
  const bulkMode = selectedCorrectionKeys.size > 0
  // Single and bulk drafts never share fields: switching modes can never leak
  // an unchecked attestation (or a type) from one target to the other.
  const correctionDraftKey = bulkMode ? BULK_CORRECTION_DRAFT_KEY : current.key
  const proposedStatus =
    proposalDraft[correctionDraftKey] ?? (bulkMode ? "" : fillerStatus ?? "")
  const correctionReason = reasonDraft[correctionDraftKey] ?? ""
  const correctionWatched = watchedDraft[correctionDraftKey] ?? true
  const correctionSource = sourceDraft[correctionDraftKey] ?? ""
  const correctionSourceNotes = sourceNotesDraft[correctionDraftKey] ?? ""
  const updateProposal = useCallback(
    (value: EpisodeFillerStatus | "") => {
      setProposalDraft((prev) => ({ ...prev, [correctionDraftKey]: value }))
    },
    [correctionDraftKey],
  )
  const updateReason = useCallback(
    (value: string) => {
      setReasonDraft((prev) => ({ ...prev, [correctionDraftKey]: value }))
    },
    [correctionDraftKey],
  )
  const updateWatched = useCallback(
    (value: boolean) => {
      setWatchedDraft((prev) => ({ ...prev, [correctionDraftKey]: value }))
    },
    [correctionDraftKey],
  )
  const updateSource = useCallback(
    (value: FillerCorrectionSource | "") => {
      setSourceDraft((prev) => ({ ...prev, [correctionDraftKey]: value }))
    },
    [correctionDraftKey],
  )
  const updateSourceNotes = useCallback(
    (value: string) => {
      setSourceNotesDraft((prev) => ({ ...prev, [correctionDraftKey]: value }))
    },
    [correctionDraftKey],
  )
  const updateRowType = useCallback((key: string, value: EpisodeFillerStatus | "") => {
    setPerEpisodeTypeDraft((prev) => {
      if (value === "") {
        if (!(key in prev)) return prev
        const next = { ...prev }
        delete next[key]
        return next
      }
      return { ...prev, [key]: value }
    })
  }, [])
  const toggleCorrectionSelection = useCallback((key: string) => {
    setSelectedCorrectionKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])
  const clearCorrectionSelection = useCallback(() => {
    setSelectedCorrectionKeys(new Set())
  }, [])
  // "Visible" = rows of the currently expanded seasons, the only ones the
  // user can see and therefore the only ones bulk-select can pick.
  const selectAllVisibleCorrections = useCallback(() => {
    setSelectedCorrectionKeys((prev) => {
      const next = new Set(prev)
      for (const row of episodes) {
        if (row.season > 0 && openSeasons.has(row.season)) next.add(row.key)
      }
      return next
    })
  }, [episodes, openSeasons])
  /** Regular seasons only: `N` of the issue form excludes specials/season 0. */
  const regularEpisodeTotal = useMemo(
    () => seasons.reduce((sum, s) => (s.season > 0 ? sum + s.episodes.length : sum), 0),
    [seasons],
  )
  /** Absolute episode from the visible standard ordering (null when remapped). */
  const absoluteEpisode = useMemo(() => {
    if (!standardNumbering || current.season <= 0 || current.episode <= 0) return null
    let before = 0
    for (const s of seasons) {
      if (s.season > 0 && s.season < current.season) before += s.episodes.length
    }
    return before + current.episode
  }, [standardNumbering, seasons, current.season, current.episode])
  /**
   * Absolute episode of EVERY visible row (same regular-season offsets as the
   * single flow). Bulk ranges are absolute; specials are excluded upstream.
   */
  const absoluteEpisodeByKey = useMemo(() => {
    const map = new Map<string, number>()
    if (!standardNumbering) return map
    for (const season of seasons) {
      if (season.season <= 0) continue
      let before = 0
      for (const other of seasons) {
        if (other.season > 0 && other.season < season.season) {
          before += other.episodes.length
        }
      }
      for (const episode of season.episodes) {
        map.set(episodeStillKey(episode.season, episode.episode), before + episode.episode)
      }
    }
    return map
  }, [standardNumbering, seasons])
  const correctionRowsByKey = useMemo(
    () => new Map(episodes.map((row) => [row.key, row] as const)),
    [episodes],
  )
  const selectedCorrectionRows = useMemo(
    () =>
      [...selectedCorrectionKeys]
        .map((key) => correctionRowsByKey.get(key))
        .filter((row): row is StudioEpisodeRow => row !== undefined && row.season > 0)
        .sort((a, b) => a.season - b.season || a.episode - b.episode),
    [selectedCorrectionKeys, correctionRowsByKey],
  )
  /** Live range preview, independent from the validity of the other fields. */
  const bulkRangePreview = useMemo(() => {
    const filler: number[] = []
    const mixed: number[] = []
    for (const row of selectedCorrectionRows) {
      const type = perEpisodeTypeDraft[row.key] || proposedStatus
      // Same fallback as the builder (absolute unknown -> local episode).
      const absolute = absoluteEpisodeByKey.get(row.key) ?? row.episode
      if (!type) continue
      if (type === "filler") filler.push(absolute)
      else if (type === "mixed") mixed.push(absolute)
    }
    return {
      filler: compressEpisodeNumbers(filler),
      mixed: compressEpisodeNumbers(mixed),
    }
  }, [selectedCorrectionRows, perEpisodeTypeDraft, proposedStatus, absoluteEpisodeByKey])
  const bulkCorrection = useMemo(() => {
    if (!selectionEnabled || selectedCorrectionRows.length === 0) return null
    const continuedFrom = /^\d+$/.test(continuationDraft.trim())
      ? Number(continuationDraft.trim())
      : null
    return buildBulkFillerCorrectionIssue({
      title,
      tmdbId: seriesId,
      malId,
      totalEpisodes: regularEpisodeTotal > 0 ? regularEpisodeTotal : null,
      episodes: selectedCorrectionRows.map((row) => ({
        season: row.season,
        episode: row.episode,
        absoluteEpisode: absoluteEpisodeByKey.get(row.key) ?? null,
        title: row.name,
        proposedStatus: perEpisodeTypeDraft[row.key] || proposedStatus,
      })),
      reason: correctionReason,
      watched: correctionWatched,
      source: correctionSource === "" ? null : correctionSource,
      sourceNotes: correctionWatched ? null : correctionSourceNotes,
      continuedFrom,
    })
  }, [
    selectionEnabled,
    selectedCorrectionRows,
    continuationDraft,
    title,
    seriesId,
    malId,
    regularEpisodeTotal,
    absoluteEpisodeByKey,
    perEpisodeTypeDraft,
    proposedStatus,
    correctionReason,
    correctionWatched,
    correctionSource,
    correctionSourceNotes,
  ])
  const correctionUrl = useMemo(() => {
    if (!correctionEnabled || !fillerBadgeEnabled || !standardNumbering) return null
    if (bulkMode) return bulkCorrection?.ok ? bulkCorrection.url : null
    // Season 0/specials are outside the public regular-season absolute
    // numbering: never propose a correction that would mislabel episode 1.
    if (current.season <= 0) return null
    return buildFillerCorrectionIssueUrl({
      title,
      tmdbId: seriesId,
      malId,
      season: current.season,
      episode: current.episode,
      absoluteEpisode,
      totalEpisodes: regularEpisodeTotal > 0 ? regularEpisodeTotal : null,
      currentStatus: fillerStatus,
      proposedStatus: proposedStatus === "" ? null : proposedStatus,
      reason: correctionReason,
      watched: correctionWatched,
      source: correctionSource === "" ? null : correctionSource,
      sourceNotes: correctionWatched ? null : correctionSourceNotes,
    })
  }, [
    correctionEnabled,
    fillerBadgeEnabled,
    standardNumbering,
    bulkMode,
    bulkCorrection,
    title,
    seriesId,
    malId,
    current.season,
    current.episode,
    absoluteEpisode,
    regularEpisodeTotal,
    fillerStatus,
    proposedStatus,
    correctionReason,
    correctionWatched,
    correctionSource,
    correctionSourceNotes,
  ])
  const openCorrectionIssue = useCallback(() => {
    if (!correctionUrl) return
    // User submits; Pictorium never authenticates to GitHub.
    window.open(correctionUrl, "_blank", "noopener,noreferrer")
  }, [correctionUrl])

  // Effective provider for the selected S:E, same precedence as `/meta`:
  // staged choice > saved TMDB override (always TMDB by contract) > the space
  // provider passed by the caller (`?stills=` note). The TVDB choice is
  // recorded by NOT emitting a TMDB override: /meta then serves the space's
  // TVDB base, which is the only provider the current /meta contract resolves
  // per title.
  const stagedEntry = staged[selectedKey]
  const stagedTmdbStill =
    stagedEntry?.provider === "tmdb" ? sanitizeEpisodeStillPath(stagedEntry.still) : null
  const savedOverride = sanitizeEpisodeStillPath(ed.episodeThumbnailStills?.[selectedKey])
  const effectiveProvider: StillSource =
    stagedEntry && stagedEntry.provider !== "default"
      ? stagedEntry.provider
      : !stagedEntry && savedOverride ? "tmdb" : stills
  // TMDB still used as the base (provider TMDB) or as the required fail-open
  // fallback of the compositor (provider TVDB). A TVDB choice never reuses the
  // saved TMDB override as its fallback: `/meta` would not either after save.
  const tmdbFallbackStill =
    current.defaultStill ?? stillsState.stills[0]?.file_path ?? null
  // TVDB base: same URL as `/meta` (`stills=tvdb` + TMDB fallback) whenever a
  // TMDB still exists. Rows with NO TMDB still (TVDB/AniZip ordering whose
  // visible S:E does not exist on TMDB) use their own TVDB cover directly.
  const effectiveStill: string | null =
    effectiveProvider === "tmdb"
      ? stagedTmdbStill ?? (stagedEntry ? tmdbFallbackStill : savedOverride ?? stillsState.selected)
      : tmdbFallbackStill ?? current.tvdbImage ?? null
  /**
   * ONE composed `/api/thumbnail` request for the CENTER preview, with the same
   * effective Miniature choices as `/meta`. Left-grid cells intentionally use
   * the raw still (`rawStillUrl`): navigating the list must never recompose a
   * badge per episode.
   */
  const composeThumbnailUrl = (
    // Visible S:E: only the per-episode filler guard below is keyed by it.
    seasonNumber: number,
    episodeNumber: number,
    still: string | null,
    provider: StillSource,
    // ORIGINAL TMDB S:E for the compositor path (Episode Groups remap the
    // visible pair, and the route resolves vote/details with it: a visible
    // group pair that does not exist on TMDB fails closed with a 502).
    sourceSeason: number = seasonNumber,
    sourceEpisode: number = episodeNumber,
  ): string | null => {
    if (!still || seriesId <= 0) return null
    const base = buildEpisodeThumbnailUrl({
      seriesId,
      season: sourceSeason,
      episode: sourceEpisode,
      still,
      badgeStyle: sanitizeThumbnailBadgeStyle(ed.thumbnailBadgeStyle),
      anchor: sanitizeThumbnailBadgeAnchor(ed.thumbnailBadgeAnchor),
      width: STUDIO_PREVIEW_WIDTH,
      // Offsets are px on the 320 canvas: scaled with the width, like `/meta`.
      offsetX: clampThumbnailBadgeOffset(ed.thumbnailBadgeOffsetX) * (STUDIO_PREVIEW_WIDTH / EPISODE_THUMBNAIL_PREVIEW_WIDTH),
      offsetY: clampThumbnailBadgeOffset(ed.thumbnailBadgeOffsetY) * (STUDIO_PREVIEW_WIDTH / EPISODE_THUMBNAIL_PREVIEW_WIDTH),
      badgeScale: clampThumbnailBadgeScale(ed.thumbnailBadgeScale),
      voteSource: sanitizeThumbnailVoteSource(ed.thumbnailVoteSource),
      blur: ed.thumbnailBlurEnabled === true,
      // Effective rotation: per-title draft (explicit) wins on the space
      // default, exactly like `/meta`.
      rotation: rotationDraft ?? ed.defaultThumbnailRotation,
      // Real classification only (null = no banner). The per-episode guard
      // keeps the banner on the episode it was resolved for.
      filler:
        seasonNumber === current.season && episodeNumber === current.episode
          ? fillerStatus
          : null,
      fillerStyle: ed.defaultThumbnailFillerStyle,
      stackFrame: ed.defaultThumbnailStackFrame,
      layout: ed.defaultThumbnailLayout,
      fillerFrame: ed.defaultThumbnailFillerFrame,
      fillerLang: lang,
      user: userId,
    })
    if (!base) return null
    // A TVDB cover is already the explicit base: no `stills=tvdb` lookup by
    // S:E (which could pick another ordering's image).
    return provider === "tvdb" && !still.startsWith("https://") ? `${base}&stills=tvdb` : base
  }
  const previewUrl = composeThumbnailUrl(
    current.season,
    current.episode,
    effectiveStill,
    effectiveProvider,
    current.stillSeason ?? current.season,
    current.stillEpisode ?? current.episode,
  )

  // Which source drew the ★ (route header). Same Accept as the <img> webp
  // variant, so it reads the server cache instead of rendering again.
  const [voteSource, setVoteSource] = useState<{ url: string; value: string } | null>(null)
  const displayPreviewUrl = stillsState.error ? null : previewUrl ||
    (!stillsState.loading && effectiveProvider === "tvdb" ? current.tvdbImage : null)
  const [loadedPreview, setLoadedPreview] = useState<{ url: string; previous: string | null } | null>(null)
  // Wait for the image before requesting the vote header from the render cache.
  const loadedUrl = loadedPreview?.url
  const bufferUrl = loadedUrl === displayPreviewUrl ? loadedPreview?.previous : loadedUrl
  const previewLayers = displayPreviewUrl
    ? [bufferUrl === displayPreviewUrl ? null : bufferUrl, displayPreviewUrl].filter((url): url is string => !!url)
    : []
  const activePreviewRef = useRef<HTMLImageElement>(null)
  const markPreviewLoaded = useCallback((url: string) => {
    setLoadedPreview((shown) => shown?.url === url ? shown : { url, previous: shown?.url ?? null })
  }, [])
  useEffect(() => {
    const image = activePreviewRef.current
    if (displayPreviewUrl && image?.complete && image.naturalWidth) markPreviewLoaded(displayPreviewUrl)
  }, [displayPreviewUrl, markPreviewLoaded])

  useEffect(() => {
    if (!previewUrl || loadedUrl !== previewUrl) return
    const abort = new AbortController()
    fetch(previewUrl, { headers: { Accept: "image/webp" }, signal: abort.signal })
      .then((res) => {
        const value = res.headers.get("X-Pictorium-Vote-Source")
        if (value) setVoteSource({ url: previewUrl, value })
      })
      .catch(() => {})
    return () => abort.abort()
  }, [previewUrl, loadedUrl])
  const voteSourceLabel = voteSource && voteSource.url === previewUrl
    ? ({ tmdb: "TMDB", seriesgraph: "Series Graph" } as Record<string, string>)[voteSource.value] ?? "IMDb"
    : null

  const stagedCount = Object.keys(staged).length

  // Closing without saving discards the draft: staged choices only exist in
  // this component and are never written to the mapping before Save.
  const close = useCallback(() => {
    setStaged({})
    onClose()
  }, [onClose])

  const currentIndex = episodes.findIndex((row) => row.key === selectedKey)
  const goTo = (index: number) => {
    const row = episodes[index]
    if (!row) return
    setSelectedKey(row.key)
    setActiveSeason(row.season)
  }
  const activeRowRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    activeRowRef.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
  }, [selectedKey, activeSeason])

  const backdropUrl = effectiveStill?.startsWith("https://") ? effectiveStill : rawStillUrl(effectiveStill)

  // Back to the automatic image: drop the draft, or stage the removal of the
  // saved choice. Like every other choice, written only by Save.
  const resetCurrent = () => {
    setStaged((prev) => {
      const next = { ...prev }
      if (savedOverride) next[selectedKey] = { provider: "default" }
      else delete next[selectedKey]
      return next
    })
  }

  const stageStill = useCallback((still: string) => {
    const safe = sanitizeEpisodeStillPath(still)
    if (!safe) return
    setStaged((prev) => ({ ...prev, [selectedKey]: { provider: "tmdb", still: safe } }))
    // Daily rotation replaces `?still` server-side, so a manual pick would be
    // invisible (preview AND `/meta`): an explicit choice pins this title.
    if ((rotationDraft ?? ed.defaultThumbnailRotation) === true) setRotationDraft(false)
  }, [selectedKey, rotationDraft, ed.defaultThumbnailRotation])

  // TVDB choice: records the provider and removes any TMDB override for this
  // S:E at save, so `/meta` serves the space TVDB base (the only per-episode
  // provider the current contract resolves). No fabricated still path.
  const stageTvdb = useCallback(() => {
    setStaged((prev) => ({ ...prev, [selectedKey]: { provider: "tvdb" } }))
  }, [selectedKey])

  // Save-all: commit every staged S:E into the editor's per-title mapping
  // state, then run ONE normal save. A `false` result keeps the draft so the
  // user can retry; success clears it.
  const handleSaveAll = useCallback(() => {
    if (Object.keys(staged).length === 0 && !rotationChanged) return
    const next = { ...(ed.episodeThumbnailStills ?? {}) }
    for (const [key, entry] of Object.entries(staged)) {
      if (entry.provider !== "tmdb") {
        // Provider record for /meta: TVDB/default mean "no TMDB override".
        delete next[key]
        continue
      }
      const safe = sanitizeEpisodeStillPath(entry.still)
      if (safe) next[key] = safe
    }
    ed.setEpisodeThumbnailStills(next)
    // Per-title rotation override rides the same save: explicit on/off, or
    // null to hand control back to the space default.
    ed.setThumbnailRotationOverride(rotationDraft)
    pendingRotationRef.current = rotationDraft
    pendingSaveRef.current = staged
    setSaveNonce((nonce) => nonce + 1)
  }, [ed, staged, rotationDraft, rotationChanged])

  // Reset-all: clear the staged draft AND every saved S:E override of this
  // title, then run ONE normal save (same serialization path as the batch
  // save). It restores the EPISODE IMAGES, never the space Miniature visual
  // choices: style/anchor/offset/scale/blur/source stay exactly as configured.
  // The confirm avoids destroying a curated mapping with one misclick.
  const handleResetAll = useCallback(() => {
    if (typeof window !== "undefined" && !window.confirm(t("ui.episodeStillResetConfirm"))) return
    setStaged({})
    ed.setEpisodeThumbnailStills({})
    pendingSaveRef.current = {}
    setSaveNonce((nonce) => nonce + 1)
  }, [ed, t])

  useEffect(() => {
    if (saveNonce === 0) return
    const pending = pendingSaveRef.current
    if (!pending) return
    pendingSaveRef.current = null
    let active = true
    setSaving(true)
    // Thumbnail-only save: ONLY `episodeThumbnailStills` + the rotation choice
    // are written, so poster fields/`mv`/caches stay untouched. The full save
    // remains the fallback only for harnesses without the saver.
    const thumbnailSaver = saveThumbnailSettingsRef.current
    Promise.resolve(
      thumbnailSaver
        ? thumbnailSaver({
          episodeThumbnailStills: ed.episodeThumbnailStills,
          thumbnailRotation: pendingRotationRef.current,
        })
        : saveConfigRef.current(),
    )
      .then((ok) => {
        if (!active) return
        if (ok !== false) setStaged({})
        // Only a successful save advances the baseline (failed attempts stay
        // retryable: the Save button keeps seeing a pending rotation change).
        if (ok !== false) setSavedRotation(pendingRotationRef.current)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setSaving(false)
      })
    return () => {
      active = false
    }
  }, [saveNonce]) // eslint-disable-line react-hooks/exhaustive-deps -- one batch save per nonce; `ed` is read post-commit (the new stills are already in the render that flips the nonce)

  const seasonLabel = (s: PreviewSeason) => s.name || `S${s.season}`
  const tileClass = (active: boolean) =>
    `block w-full aspect-video overflow-hidden rounded-[10px] bg-zinc-800 outline-offset-2 transition ${
      active ? "outline-[3px] outline outline-accent-orange" : "group-hover/tile:opacity-80"
    }`

  return (
    <Modal
      isOpen
      onClose={menuOpen ? () => setMenuOpen(false) : close}
      testId="episode-browser-dialog"
      labelledBy="episode-browser-title"
      overlayClassName="fixed inset-0 z-50 animate-fade-in"
      className="!max-w-none h-full !rounded-none !border-0 !p-0 !space-y-0 !bg-background isolate flex flex-col overflow-hidden"
    >
      {/* Same idea as the title editor: the chosen image lights the scene. */}
      {backdropUrl && (
        <div
          aria-hidden="true"
          data-testid="episode-studio-light"
          className="absolute -inset-20 -z-10 bg-cover bg-center opacity-75 blur-[80px] brightness-[.28] saturate-[1.3] [html.light_&]:opacity-[.16] [html.light_&]:brightness-100"
          style={{ backgroundImage: `url("${backdropUrl}")` }}
        />
      )}

      <header className="relative z-20 flex shrink-0 items-center gap-3 px-4 py-3 sm:px-6 sm:py-4">
        <div className="min-w-0 flex-1">
          <h3 id="episode-browser-title" className="truncate text-[17px] font-bold leading-tight tracking-tight text-zinc-50 sm:text-[19px]">
            {title || t("ui.episodeThumbnails")}
          </h3>
          {title && <p className="text-[13px] text-zinc-300">{t("ui.episodeThumbnails")}</p>}
        </div>
        {!readOnly && (
          <div className="relative">
            <button
              type="button"
              data-testid="episode-studio-menu"
              aria-label={t("ui.moreActions")}
              aria-haspopup="true"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
              className={ICON_BUTTON}
            >
              <MoreHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0" aria-hidden="true" onClick={() => setMenuOpen(false)} />
                <div className="absolute -end-[52px] top-full mt-2 w-max max-w-[calc(100vw-2rem)] rounded-2xl border border-white/10 bg-zinc-900 p-2 shadow-2xl sm:end-0">
                  <div className="p-2 md:hidden">
                    <ThumbnailRotationSelector value={rotationDraft} onChange={setRotationDraft} />
                  </div>
                  <button
                    type="button"
                    data-testid="episode-studio-reset-all"
                    disabled={saving}
                    onClick={() => { setMenuOpen(false); handleResetAll() }}
                    className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-start text-[13px] font-semibold text-red-400 transition hover:bg-red-500/10 disabled:opacity-40 cursor-pointer [html.light_&]:text-red-700 ${FOCUS_RING}`}
                  >
                    <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {t("ui.episodeStillResetAll")}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        <button type="button" onClick={close} aria-label={t("ui.close")} title={t("ui.close")} className={ICON_BUTTON}>
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </header>

      {!standardNumbering && !stillNumberingKnown && (
        // Honest caveat only where it still applies: TVDB/AniZip orderings
        // expose no original TMDB S:E, so their stills resolve by the standard
        // numbering of the same visible numbers. Episode Groups carry the
        // original pair (stillSeason/stillEpisode), so their stills ARE the
        // right episode's and the note is hidden.
        <p
          data-testid="episode-studio-numbering-note"
          className="mx-4 mb-3 flex shrink-0 items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[13px] leading-relaxed text-amber-200 sm:mx-6"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t("ui.thumbnailNumberingNote")}</span>
        </p>
      )}

      <div
        data-testid="episode-browser-panes"
        data-readonly={readOnly ? "1" : undefined}
        className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[240px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] lg:grid-cols-[320px_minmax(0,1fr)]"
      >
        {/* EPISODES — a column beside the scene, a strip under it on phones. */}
        <aside
          data-testid="episode-browser-seasons"
          className="order-2 flex min-h-0 min-w-0 shrink-0 flex-col border-t border-white/10 bg-[var(--panel)] px-4 pb-2 pt-3 md:order-none md:border-0 md:bg-transparent md:pb-4 md:pe-3 md:ps-4 md:pt-1 lg:ps-6"
        >
          {seasons.length > 3 ? (
            <select
              data-testid="episode-browser-season-select"
              aria-label={t("ui.seasons")}
              value={activeSeason}
              onChange={(e) => setActiveSeason(Number(e.target.value))}
              className={`mb-2.5 h-10 w-full shrink-0 rounded-xl border border-white/10 bg-zinc-900 px-3 text-[13px] font-semibold text-zinc-100 ${FOCUS_RING}`}
            >
              {seasons.map((s) => (
                <option key={s.season} value={s.season}>{seasonLabel(s)}</option>
              ))}
            </select>
          ) : seasons.length > 0 && (
            <div role="group" aria-label={t("ui.seasons")} className="mb-2.5 flex shrink-0 gap-1 rounded-xl bg-[var(--border-subtle)] p-1">
              {seasons.map((s) => (
                <button
                  key={s.season}
                  type="button"
                  data-testid="episode-browser-season"
                  aria-pressed={s.season === activeSeason}
                  onClick={() => setActiveSeason(s.season)}
                  className={`h-[34px] min-w-0 flex-1 truncate rounded-[9px] px-2 text-[13px] font-semibold transition cursor-pointer ${FOCUS_RING} ${
                    s.season === activeSeason
                      ? "bg-[var(--panel-strong)] text-zinc-50 shadow-md"
                      : "text-zinc-300 hover:text-zinc-100"
                  }`}
                >
                  {seasonLabel(s)}
                </button>
              ))}
            </div>
          )}
          {selectionEnabled && episodes.length > 0 && (
            <div data-testid="episode-bulk-selection" className="mb-2 flex shrink-0 flex-wrap items-center gap-1.5 text-[12px]">
              <button
                type="button"
                data-testid="episode-select-all-visible"
                onClick={selectAllVisibleCorrections}
                className={`min-h-[28px] rounded-lg border border-white/10 bg-white/5 px-2 font-semibold text-zinc-300 hover:bg-white/10 cursor-pointer ${FOCUS_RING}`}
              >
                Select all visible
              </button>
              <button
                type="button"
                data-testid="episode-select-clear"
                disabled={selectedCorrectionKeys.size === 0}
                onClick={clearCorrectionSelection}
                className={`min-h-[28px] rounded-lg border border-white/10 bg-white/5 px-2 font-semibold text-zinc-300 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${FOCUS_RING}`}
              >
                Clear
              </button>
              <span data-testid="episode-select-count" className="ms-auto tabular-nums text-zinc-300">
                {selectedCorrectionKeys.size} selected
              </span>
            </div>
          )}
          {episodes.length === 0 ? (
            <p className="px-1 py-2 text-[13px] text-zinc-300">{t("ui.noEpisodes")}</p>
          ) : (
            <div
              data-testid="episode-browser-season-episodes"
              className="flex min-h-0 gap-2 overflow-x-auto pb-1 md:flex-1 md:flex-col md:gap-0.5 md:overflow-y-auto md:overflow-x-hidden [scrollbar-color:var(--border-strong)_transparent] [scrollbar-width:thin]"
            >
              {(seasons.find((s) => s.season === activeSeason)?.episodes ?? []).map((ep) => {
                const key = episodeStillKey(ep.season, ep.episode)
                const active = key === selectedKey
                // Known classification of THIS row. Groups are resolved through
                // their original TMDB S:E, so the dots follow the banner.
                const rowFillerStatus =
                  fillerBadgeEnabled && fillerNumberingKnown ? fillerStatusByKey[key] ?? null : null
                const rowStaged = staged[key]
                const thumbStill = overrideFor(key) ?? defaultStillByKey.get(key) ?? null
                // A TVDB choice, or a row whose payload thumbnail IS the TVDB
                // cover, shows that single raw cover instead of a TMDB still it
                // never chose; missing cover = honest TMDB fallback cell.
                const tvdbCover = tvdbImageByKey.get(key) ?? null
                const thumbUrl =
                  rowStaged?.provider === "tvdb"
                    ? tvdbCover ?? rawStillUrl(thumbStill ?? gridFallbackStills[key] ?? null)
                    : rawStillUrl(thumbStill) ?? tvdbCover ?? rawStillUrl(gridFallbackStills[key] ?? null)
                return (
                  <div key={ep.id} className="flex shrink-0 items-center gap-1.5">
                    {selectionEnabled && ep.season > 0 && (
                      <input
                        type="checkbox"
                        data-testid="episode-browser-select"
                        data-episode-key={key}
                        aria-label={`Select S${ep.season}:E${ep.episode} for a bulk correction`}
                        checked={selectedCorrectionKeys.has(key)}
                        onChange={() => toggleCorrectionSelection(key)}
                        className={`h-4 w-4 shrink-0 accent-accent-orange cursor-pointer ${FOCUS_RING}`}
                      />
                    )}
                    <button
                      type="button"
                      ref={active ? activeRowRef : undefined}
                      data-testid="episode-browser-episode"
                      aria-pressed={active}
                      onClick={() => setSelectedKey(key)}
                      className={`flex w-[118px] min-w-0 flex-col gap-1.5 rounded-xl p-1.5 text-start transition cursor-pointer md:w-auto md:flex-1 md:flex-row md:items-center md:gap-3 ${FOCUS_RING} ${
                        active ? "bg-[var(--border-strong)]" : "hover:bg-[var(--border-subtle)]"
                      }`}
                    >
                      <span className="relative block aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-zinc-800 md:w-[76px] lg:w-[104px]">
                        <EpisodeRowThumbnail src={thumbUrl} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold leading-tight text-zinc-50 md:line-clamp-2 md:whitespace-normal">
                          {ep.name}
                        </span>
                        <span className={`mt-0.5 block truncate text-[12.5px] ${rowStaged ? "font-semibold text-accent-orange" : "text-zinc-300"}`}>
                          {rowStaged ? (
                            <span data-testid="episode-stage-dot" data-provider={rowStaged.provider}>{t("ui.studioUnsaved")}</span>
                          ) : (
                            t("ui.studioEpisode", { episode: ep.episode })
                          )}
                          {rowFillerStatus && (
                            <span
                              data-testid="episode-filler-dot"
                              data-status={rowFillerStatus}
                              role="img"
                              aria-label={t(FILLER_STATUS_LABEL_KEYS[rowFillerStatus])}
                              title={t(FILLER_STATUS_LABEL_KEYS[rowFillerStatus])}
                              className="ms-1.5 inline-block h-2 w-2 rounded-full align-middle ring-1 ring-black/40"
                              style={{ backgroundColor: EPISODE_FILLER_COLORS[rowFillerStatus] }}
                            />
                          )}
                        </span>
                      </span>
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </aside>

        {/* SCENE — composed thumbnail, then every image it can use. */}
        <section
          data-testid="episode-browser-preview"
          className="order-1 flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-4 [container-type:inline-size] md:order-none md:pe-4 md:ps-2 md:pt-1 lg:pe-8 lg:ps-5"
        >
          <div className="flex shrink-0 items-center justify-center lg:min-h-[200px] lg:flex-1 lg:basis-0">
            {stillsState.loading && !previewUrl && (
              <div className="aspect-video w-full rounded-2xl skeleton-shimmer lg:h-full lg:w-auto" />
            )}

            {!stillsState.loading && stillsState.error && (
              <div className="flex max-w-[420px] items-start gap-2 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-[13px] leading-relaxed text-red-200 [html.light_&]:text-red-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("ui.episodeStillPickerError")}</span>
              </div>
            )}

            {displayPreviewUrl && (
              <div className="grid w-full min-w-0 grid-cols-1 grid-rows-1 place-items-center lg:h-full">
                {previewLayers.map((url) => {
                  const active = url === displayPreviewUrl
                  const buffered = active && previewLayers.length > 1
                  const fading = buffered && loadedUrl === url
                  return (
                    // eslint-disable-next-line @next/next/no-img-element -- server-rendered or raw TVDB still
                    <img
                      key={url}
                      data-testid={active ? (previewUrl ? "episode-still-preview" : "episode-tvdb-preview") : undefined}
                      src={url}
                      alt={active ? t("ui.episodeStillPickerTitle") : ""}
                      aria-hidden={!active || undefined}
                      ref={active ? activePreviewRef : undefined}
                      onLoad={active ? () => markPreviewLoaded(url) : undefined}
                      onError={active ? () => setLoadedPreview(null) : undefined}
                      onAnimationEnd={fading ? () => setLoadedPreview((shown) => shown?.url === url ? { url, previous: null } : shown) : undefined}
                      className={`${PREVIEW_IMAGE} col-start-1 row-start-1 ${fading ? "animate-preview-fade" : buffered ? "opacity-0" : ""}`}
                    />
                  )
                })}
              </div>
            )}

            {!stillsState.loading && !stillsState.error && !previewUrl &&
              stillsState.stills.length === 0 &&
              !(effectiveProvider === "tvdb" && current.tvdbImage) && (
              <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
                <ImageOff className="h-6 w-6 text-zinc-500" aria-hidden="true" />
                <p className="text-[13px] text-zinc-300">{t("ui.episodeStillPickerEmpty")}</p>
              </div>
            )}
          </div>

          <div className="my-3.5 flex shrink-0 flex-wrap items-center gap-2 sm:gap-3 lg:min-h-[46px] lg:flex-nowrap">
            <div className="min-w-[8rem] flex-1">
              <h4 className="text-[18px] lg:truncate font-bold leading-tight tracking-tight text-zinc-50">
                {current.name || t("ui.episodeStillPickerTitle")}
              </h4>
              <p className="mt-0.5 text-[13px] text-zinc-300">
                {t("ui.studioEpisodeOf", { season: current.season, episode: current.episode })}
                {voteSourceLabel && (
                  <span data-testid="episode-vote-source"> · {t("ui.episodeVoteSource")}: {voteSourceLabel}</span>
                )}
              </p>
            </div>
            {!readOnly && (savedOverride || stagedEntry) && stagedEntry?.provider !== "default" && (
              <button
                type="button"
                data-testid="episode-studio-reset-one"
                onClick={resetCurrent}
                className={`${SECONDARY_BUTTON} order-1 w-full sm:order-none sm:w-auto`}
              >
                {t("ui.studioResetOne")}
              </button>
            )}
            <button
              type="button"
              data-testid="episode-studio-prev"
              aria-label={t("ui.studioPrev")}
              title={t("ui.studioPrev")}
              disabled={currentIndex <= 0}
              onClick={() => goTo(currentIndex - 1)}
              className={ICON_BUTTON}
            >
              <ChevronLeft className="h-[18px] w-[18px] rtl:rotate-180" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="episode-studio-next"
              aria-label={t("ui.studioNext")}
              title={t("ui.studioNext")}
              disabled={currentIndex >= episodes.length - 1}
              onClick={() => goTo(currentIndex + 1)}
              className={ICON_BUTTON}
            >
              <ChevronRight className="h-[18px] w-[18px] rtl:rotate-180" aria-hidden="true" />
            </button>
          </div>

          {/* TMDB variants and the single TVDB cover in ONE grid. */}
          {!readOnly && (
            <div key={selectedKey} data-testid="episode-browser-stills" className={STILLS_PANEL}>
              {!stillsState.loading && stillsState.stills.length === 0 && !stillsState.error && !current.tvdbImage && (
                <p className="text-[13px] text-zinc-300">{t("ui.noResults")}</p>
              )}
              <div
                role="group"
                aria-label={t("ui.episodeStillPickerTitle")}
                className="grid grid-cols-2 gap-x-3 gap-y-3 p-1 sm:grid-cols-3 lg:grid-cols-5 lg:p-0"
              >
                {stillsState.loading && Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} aria-hidden="true" className="aspect-video rounded-[10px] skeleton-shimmer" />
                ))}
                {!stillsState.loading && !stillsState.error && stillsState.stills.map((still: TMDBEpisodeStill) => {
                  const active = effectiveProvider === "tmdb" && still.file_path === effectiveStill
                  return (
                    <button
                      key={still.file_path}
                      type="button"
                      data-testid="episode-still-tile"
                      data-provider="tmdb"
                      aria-pressed={active}
                      aria-label={t("ui.episodeStillPickerChoose", { ep: `S${current.season}:E${current.episode}` })}
                      onClick={() => stageStill(still.file_path)}
                      className={`group/tile rounded-[10px] text-start cursor-pointer ${FOCUS_RING}`}
                    >
                      <span className={tileClass(active)}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`${STILL_TILE_BASE}${still.file_path}`} alt="" loading="lazy" className="h-full w-full object-cover" />
                      </span>
                      <StillCaption source="TMDB" active={active} />
                    </button>
                  )
                })}
                {/* TVDB exposes ONE image per episode. `/meta` serves it only
                    when the space source is TVDB: elsewhere it is not a choice. */}
                {!stillsState.loading && current.tvdbImage && (
                  <button
                    type="button"
                    data-testid="episode-tvdb-still-tile"
                    data-provider="tvdb"
                    disabled={stills !== "tvdb"}
                    aria-pressed={effectiveProvider === "tvdb"}
                    aria-describedby={stills !== "tvdb" ? "episode-tvdb-hint" : undefined}
                    aria-label={`TVDB: ${t("ui.episodeStillPickerChoose", { ep: `S${current.season}:E${current.episode}` })}`}
                    onClick={stageTvdb}
                    className={`group/tile rounded-[10px] text-start cursor-pointer disabled:cursor-not-allowed ${FOCUS_RING}`}
                  >
                    <span className={`${tileClass(effectiveProvider === "tvdb")} ${stills !== "tvdb" ? "!opacity-45" : ""}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={current.tvdbImage} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </span>
                    <StillCaption source="TVDB" active={effectiveProvider === "tvdb"} />
                  </button>
                )}
              </div>
              {current.tvdbImage && stills !== "tvdb" && (
                <p id="episode-tvdb-hint" data-testid="episode-tvdb-still-source-hint" className="mt-2 px-1 text-[12.5px] text-zinc-300 lg:px-0">
                  {t("ui.studioTvdbLocked")}
                </p>
              )}
              {previewUrl && /[?&](vfr|ffr)=(?!0(&|$))/.test(previewUrl) && (
                <p data-testid="episode-crop-hint" className="mt-2 px-1 text-[12.5px] leading-relaxed text-amber-300/90 [html.light_&]:text-amber-800">
                  {t("ui.thumbnailFrameCropHint")}
                </p>
              )}
              {/* Honest explanation when the filler toggle is ON but the bundled
                  snapshot has no classification for this title/episode. */}
              {fillerUnavailable && (
                <p data-testid="episode-filler-unavailable" className="mt-2 px-1 text-[12.5px] leading-relaxed text-zinc-300">
                  {t("ui.thumbnailFillerUnavailable")}
                </p>
              )}
            </div>
          )}

          {/* Opt-in panel: prefilled public GitHub issue. The user reviews
              and submits; no token, no fetch, no auto-create. Hidden unless
              the build sets NEXT_PUBLIC_PICTORIUM_FILLER_CORRECTION=1. */}
          {correctionEnabled && fillerBadgeEnabled && standardNumbering && (current.season > 0 || bulkMode) && (
            <div
              data-testid="filler-correction"
              className="mb-4 shrink-0 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2"
            >
              <button
                type="button"
                data-testid="filler-correction-toggle"
                aria-expanded={correctionOpen}
                onClick={() => setCorrectionOpen((open) => !open)}
                className="w-full min-h-[28px] flex items-center justify-between gap-2 text-left text-[11px] font-semibold text-zinc-200 hover:text-zinc-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 rounded-md"
              >
                <span>
                  Suggest filler correction
                  {bulkMode ? ` · ${selectedCorrectionRows.length} selected` : ""}
                </span>
                {correctionOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
                )}
              </button>

              {correctionOpen && (
                <div data-testid="filler-correction-panel" className="mt-2 space-y-2">
                  {bulkMode ? (
                    <p
                      data-testid="filler-correction-bulk-summary"
                      className="text-[11px] leading-relaxed text-zinc-400"
                    >
                      Bulk selection:{" "}
                      <span className="font-semibold text-zinc-200">
                        {selectedCorrectionRows.length} episodes
                      </span>
                      {selectedCorrectionRows.length > MAX_BULK_CORRECTION_EPISODES
                        ? ` (max ${MAX_BULK_CORRECTION_EPISODES} per issue)`
                        : ""}
                      {" · "}the type below applies to all; override a row when needed.
                    </p>
                  ) : (
                    <p className="text-[11px] leading-relaxed text-zinc-400">
                      Current:{" "}
                      <span className="font-semibold text-zinc-200">
                        {fillerStatus ? (FILLER_CORRECTION_STATUS_LABELS as Record<string, string>)[fillerStatus] ?? fillerStatus : "unknown"}
                      </span>
                      {" · "}S{current.season}:E{current.episode}
                      {absoluteEpisode !== null ? ` (absolute ${absoluteEpisode})` : ""}
                    </p>
                  )}

                  <label className="block text-[10px] uppercase tracking-wide text-zinc-500">
                    {bulkMode ? "Proposed type for the selection" : "Proposed type"}
                    <select
                      data-testid="filler-correction-proposed"
                      aria-label={bulkMode ? "Proposed type for the selection" : "Proposed type"}
                      value={proposedStatus}
                      onChange={(e) =>
                        updateProposal(e.target.value as EpisodeFillerStatus | "")
                      }
                      className="mt-1 block w-full min-h-[30px] rounded-md border border-white/10 bg-black/40 px-2 text-[11px] text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"
                    >
                      <option value="" disabled>
                        Select…
                      </option>
                      {(Object.keys(FILLER_CORRECTION_STATUS_LABELS) as FillerCorrectionStatus[]).map(
                        (status) => (
                          <option key={status} value={status}>
                            {FILLER_CORRECTION_STATUS_LABELS[status]}
                          </option>
                        ),
                      )}
                    </select>
                  </label>

                  {bulkMode && selectedCorrectionRows.length > 0 && (
                    <div
                      data-testid="filler-correction-bulk-rows"
                      className="max-h-44 overflow-y-auto space-y-1 rounded-md border border-white/10 bg-black/30 p-1.5"
                    >
                      {selectedCorrectionRows.map((row) => (
                        <div key={row.key} className="flex items-center gap-2">
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-400">
                            S{row.season}:E{row.episode}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[10px] text-zinc-300">
                            {row.name || "—"}
                          </span>
                          <select
                            data-testid="filler-correction-row-type"
                            data-episode-key={row.key}
                            aria-label={`Proposed type for S${row.season}:E${row.episode}`}
                            value={perEpisodeTypeDraft[row.key] ?? ""}
                            onChange={(e) =>
                              updateRowType(row.key, e.target.value as EpisodeFillerStatus | "")
                            }
                            className="shrink-0 min-h-[26px] max-w-[112px] rounded-md border border-white/10 bg-black/40 px-1 text-[10px] text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"
                          >
                            <option value="">
                              {proposedStatus
                                ? `Bulk: ${(FILLER_CORRECTION_STATUS_LABELS as Record<string, string>)[proposedStatus] ?? proposedStatus}`
                                : "Bulk type"}
                            </option>
                            {(Object.keys(FILLER_CORRECTION_STATUS_LABELS) as FillerCorrectionStatus[]).map(
                              (status) => (
                                <option key={status} value={status}>
                                  {FILLER_CORRECTION_STATUS_LABELS[status]}
                                </option>
                              ),
                            )}
                          </select>
                        </div>
                      ))}
                    </div>
                  )}

                  {bulkMode && (
                    <div
                      data-testid="filler-correction-bulk-preview"
                      className="space-y-0.5 rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-[10px] leading-relaxed text-zinc-400"
                    >
                      <p>
                        Filler:{" "}
                        <span
                          data-testid="filler-correction-range-filler"
                          className="font-mono text-zinc-200"
                        >
                          {bulkRangePreview.filler}
                        </span>
                      </p>
                      <p>
                        Mixed:{" "}
                        <span
                          data-testid="filler-correction-range-mixed"
                          className="font-mono text-zinc-200"
                        >
                          {bulkRangePreview.mixed}
                        </span>
                      </p>
                      <p>
                        Titles: {selectedCorrectionRows.filter((row) => row.name).length}/
                        {selectedCorrectionRows.length} from TMDB
                        {selectedCorrectionRows.some((row) => !row.name)
                          ? " · missing titles are flagged, not invented"
                          : ""}
                      </p>
                    </div>
                  )}

                  {bulkMode && bulkCorrection && !bulkCorrection.ok && (
                    <p
                      data-testid="filler-correction-bulk-error"
                      className="text-[10px] leading-relaxed text-amber-200"
                    >
                      {bulkCorrection.message}
                    </p>
                  )}

                  <label className="block text-[10px] uppercase tracking-wide text-zinc-500">
                    Because (optional)
                    <input
                      data-testid="filler-correction-reason"
                      aria-label="Reason"
                      type="text"
                      maxLength={600}
                      value={correctionReason}
                      onChange={(e) => updateReason(e.target.value)}
                      placeholder="e.g. episode 12 adapts manga chapters 30-31"
                      className="mt-1 block w-full min-h-[30px] rounded-md border border-white/10 bg-black/40 px-2 text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"
                    />
                  </label>

                  <label className="flex items-start gap-2 text-[11px] leading-relaxed text-zinc-300">
                    <input
                      data-testid="filler-correction-watched"
                      type="checkbox"
                      checked={correctionWatched}
                      onChange={(e) => updateWatched(e.target.checked)}
                      className="mt-0.5 accent-accent-orange"
                    />
                    <span>
                      {bulkMode
                        ? "I watched these episodes (direct viewing). Uncheck if you did not: a clean source is then required."
                        : "I watched this episode (direct viewing). Uncheck if you did not: a clean source is then required."}
                    </span>
                  </label>

                  {!correctionWatched && (
                    <>
                      <label className="block text-[10px] uppercase tracking-wide text-zinc-500">
                        Source (required)
                        <select
                          data-testid="filler-correction-source"
                          aria-label="Source"
                          value={correctionSource}
                          onChange={(e) =>
                            updateSource(e.target.value as FillerCorrectionSource | "")
                          }
                          className="mt-1 block w-full min-h-[30px] rounded-md border border-white/10 bg-black/40 px-2 text-[11px] text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"
                        >
                          <option value="" disabled>
                            Select a source…
                          </option>
                          {FILLER_CORRECTION_SOURCES.filter(
                            (option) => option !== FILLER_CORRECTION_DIRECT_VIEWING,
                          ).map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-[10px] uppercase tracking-wide text-zinc-500">
                        Citation (URL, revision/date, license)
                        <textarea
                          data-testid="filler-correction-source-notes"
                          aria-label="Citation"
                          rows={2}
                          maxLength={600}
                          value={correctionSourceNotes}
                          onChange={(e) => updateSourceNotes(e.target.value)}
                          placeholder="https://… — revision/date, license, attribution"
                          className="mt-1 block w-full rounded-md border border-white/10 bg-black/40 px-2 py-1.5 text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"
                        />
                      </label>
                    </>
                  )}

                  {bulkMode && (
                    <label className="block text-[10px] uppercase tracking-wide text-zinc-500">
                      Continued from issue # (only when splitting a large selection)
                      <input
                        data-testid="filler-correction-continued-from"
                        aria-label="Continued from issue number"
                        type="number"
                        min={1}
                        step={1}
                        inputMode="numeric"
                        value={continuationDraft}
                        onChange={(e) => setContinuationDraft(e.target.value)}
                        placeholder="e.g. 123"
                        className="mt-1 block w-full min-h-[30px] rounded-md border border-white/10 bg-black/40 px-2 text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60"
                      />
                    </label>
                  )}

                  <button
                    type="button"
                    data-testid="filler-correction-open"
                    disabled={!correctionUrl}
                    onClick={openCorrectionIssue}
                    className="w-full min-h-[32px] rounded-lg border border-accent-orange/60 bg-accent-orange/20 px-3 text-[11px] font-semibold text-zinc-50 hover:bg-accent-orange/30 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
                  >
                    {bulkMode
                      ? `Open prefilled GitHub issue (${selectedCorrectionRows.length} episodes)`
                      : "Open prefilled GitHub issue"}
                  </button>
                  <p
                    data-testid="filler-correction-help"
                    className="text-[10px] leading-relaxed text-zinc-500"
                  >
                    {bulkMode
                      ? "The ranges and the episode titles are compiled from the selection: choose one type, open the prefilled issue, review it and submit it with your own account (two clicks after selecting). Pictorium sends no token and creates nothing automatically."
                      : "GitHub opens the public add-series issue prefilled. You review and submit with your own account: Pictorium sends no token and creates nothing automatically. Check several episodes in the list to switch to a bulk correction."}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* One batch save for every staged episode. */}
      {!readOnly && (
        <footer className="flex shrink-0 items-center gap-3 border-t border-white/10 bg-[var(--panel)] px-4 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-6 sm:pt-3">
          {/* Per-title daily rotation: explicit on/off beats the space default,
              inherit hands control back (`null` on the mapping). On phones it
              lives in the header menu. */}
          <div className="hidden md:block">
            <ThumbnailRotationSelector value={rotationDraft} onChange={setRotationDraft} />
          </div>
          <span
            role="status"
            data-testid="episode-studio-staged-count"
            data-count={stagedCount}
            className="hidden min-w-0 flex-1 truncate text-end text-[13px] text-zinc-300 md:block"
          >
            {stagedCount > 0 ? t("ui.studioUnsavedCount", { count: stagedCount }) : ""}
          </span>
          <button
            type="button"
            data-testid="episode-studio-cancel"
            disabled={(stagedCount === 0 && !rotationChanged) || saving}
            onClick={() => { setStaged({}); setRotationDraft(savedRotation) }}
            className={`${SECONDARY_BUTTON} flex-1 md:flex-none`}
          >
            {t("ui.episodeStillsCancelDraft")}
          </button>
          <button
            type="button"
            data-testid="episode-studio-save"
            disabled={(stagedCount === 0 && !rotationChanged) || saving}
            onClick={handleSaveAll}
            className={`h-[42px] flex-1 rounded-xl bg-accent-orange-strong px-6 text-[14px] font-semibold text-white transition hover:brightness-110 active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer md:flex-none ${FOCUS_RING}`}
          >
            {t("ui.save")}
          </button>
        </footer>
      )}
    </Modal>
  )
}
