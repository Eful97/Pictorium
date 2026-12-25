"use client"

import { useEffect, useState } from "react"
import { ExternalLink, Image as ImageIcon } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import { ThumbnailLayoutPicker } from "@/components/ThumbnailLayoutPicker"
import { Toggle } from "@/components/Toggle"
import { fetchServerStatus } from "@/lib/guest-guard"
import {
  THUMBNAIL_BADGE_ANCHORS,
  THUMBNAIL_BADGE_STYLES_GROUPS,
  THUMBNAIL_FILLER_STYLES,
  THUMBNAIL_VOTE_SOURCES,
  sanitizeThumbnailBadgeStyle,
  sanitizeThumbnailFillerStyle,
} from "@/components/settings/thumbnail-preview"
import type { ThumbnailBadgeAnchor, ThumbnailBadgeStyle, ThumbnailVoteSource } from "@/lib/contexts/PosterEditorContext"

const ANCHOR_LABEL_KEY: Record<ThumbnailBadgeAnchor, string> = {
  tl: "ui.thumbnailAnchorTopLeft",
  tr: "ui.thumbnailAnchorTopRight",
  bl: "ui.thumbnailAnchorBottomLeft",
  br: "ui.thumbnailAnchorBottomRight",
}
const STYLE_LABEL_KEY: Record<ThumbnailBadgeStyle, string> = {
  pill: "ui.pill",
  bordo: "ui.bordo",
  vetro: "ui.vetro",
  shadow: "ui.shadow",
  colored: "ui.colored",
  tinta: "ui.tinta",
  sfumato: "ui.sfumato",
  "notch-crema": "ui.notchCrema",
  "notch-vetro": "ui.notchVetro",
  "notch-inchiostro": "ui.notchInchiostro",
  "notch-sfumato": "ui.notchSfumato",
  branded: "ui.thumbnailStyleBranded",
  naked: "ui.qbsNaked",
  // Reuses the existing "Rating"/"Voto" dictionary entry: no new i18n key,
  // and the label is exactly what the tile renders (the episode score).
  score: "ui.badgeRating",
  circle: "ui.thumbnailStyleCircle",
  // Reuses the poster ring tile label ("Rings"/"Anelli"): no new i18n key.
  rings: "ui.sepRings",
  "ring-number": "ui.sepRingNumber",
  "ring-label": "ui.sepRingLabel",
  "ring-capsule": "ui.sepRingCapsule",
}
/** Brand marks and accessible name of each vote source button. */
const VOTE_SOURCE_UI: Record<ThumbnailVoteSource, { icons: readonly string[]; labelKey: string }> = {
  imdb: { icons: ["imdb"], labelKey: "ui.source_imdb" },
  tmdb: { icons: ["tmdb"], labelKey: "ui.source_tmdb" },
  both: { icons: ["imdb", "tmdb"], labelKey: "ui.thumbnailSourceBoth" },
  seriesgraph: { icons: ["seriesgraph"], labelKey: "ui.source_seriesgraph" },
}
const RING_VARIANTS: readonly ThumbnailBadgeStyle[] = ["rings", "ring-number", "ring-label", "ring-capsule"]
const ANCHOR_GLYPH: Record<ThumbnailBadgeAnchor, string> = {
  tl: "↖",
  tr: "↗",
  bl: "↙",
  br: "↘",
}

/**
 * Shared surface rhythm: same card, label, hint and hit-area definitions as the
 * neighbouring settings sections (`TagsNetworksSection`, `BadgeDefaultsSection`)
 * so the Miniature target never looks like a second design language.
 */
const CARD_CLASS = "rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-2.5"
const ROW_CLASS = "flex items-center justify-between gap-3 py-1.5"
const LABEL_CLASS = "text-zinc-200 text-xs sm:text-sm font-medium"
const HINT_CLASS = "text-[11px] text-muted leading-relaxed"
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-orange/60 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
const CHOICE_CLASS = `min-h-[40px] rounded-lg border text-[11px] font-semibold transition cursor-pointer ${FOCUS_RING}`
const CHOICE_ON = "bg-accent-orange/20 border-accent-orange/50 text-accent-orange"
const CHOICE_OFF = "bg-white/[0.03] border-white/10 text-zinc-300 hover:bg-white/10"

/**
 * Miniature edit target (V1): the settings surface shows ONLY controls that
 * apply to episode thumbnails. Poster-only controls (logo, network, quality,
 * ranking/extra, gradient, Fresh/Card layout, coming soon, ...) stay in the
 * poster panels and are hidden whenever this section is active.
 *
 * Applicable controls (one row each):
 * - layout                     → real: standard or a fixed composition (`tlayout`)
 * - vote badge style           → real: chip grid, poster styles + brand/naked/score/circle (`bstyle`)
 * - vote provider source       → real: IMDb|TMDB|both|Series Graph logo switch (`source`)
 * - spoiler blur               → real: maps to /api/thumbnail `blur`
 * - episode thumbnails enable  → real: persisted `/meta` toggle
 * - corner presets + X/Y       → real (default top-right, manual = custom)
 *
 * Badge scale has no numeric control here: the enlarged-preview resize
 * handles write the same `bscale` (10..200, default 100) the preview and
 * `/meta` URLs carry.
 *
 * The component stays mounted (hidden when inactive) so switching targets
 * never remounts or loses local UI state.
 */
export function ThumbnailSettingsSection({ active }: { active: boolean }) {
  const { t } = useT()
  const ed = usePosterEditor()

  const isRingStyle = RING_VARIANTS.includes(ed.thumbnailBadgeStyle)
  const renderStyleChip = (style: ThumbnailBadgeStyle) => {
    const selected = style === "rings" ? isRingStyle : ed.thumbnailBadgeStyle === style
    return (
      <button
        key={style}
        type="button"
        data-testid={`thumbnail-badge-style-${style}`}
        aria-pressed={selected}
        onClick={() => ed.setThumbnailBadgeStyle(sanitizeThumbnailBadgeStyle(style))}
        className={`${CHOICE_CLASS} px-2 ${selected ? CHOICE_ON : CHOICE_OFF}`}
      >
        {t(STYLE_LABEL_KEY[style])}
      </button>
    )
  }

  // null = not known yet. Without the instance key the source cannot be picked
  // and a saved choice renders as IMDb/TMDB, so the styles stay usable.
  const [seriesGraphAvailable, setSeriesGraphAvailable] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    fetchServerStatus().then((s) => { if (live) setSeriesGraphAvailable(s.seriesGraph) }, () => {})
    return () => { live = false }
  }, [])
  const isSeriesGraph = seriesGraphAvailable === true && ed.thumbnailVoteSource === "seriesgraph"
  // A fixed layout decides look and place: the controls it ignores disappear.
  const freeBadges = ed.defaultThumbnailLayout === "standard"
  const positionHintId = "thumbnail-position-hint"
  // Cornice pila attiva: ancora/offset/scala sono definiti dalla cornice (il server li ignora).
  const stackFramed = ed.defaultThumbnailStackFrame !== null

  return (
    <div
      data-testid="thumbnail-settings"
      hidden={!active}
      className={active ? "space-y-3" : "hidden"}
      aria-hidden={!active}
    >
      <section className={CARD_CLASS}>
        <div className="space-y-1">
          <h3 className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-zinc-200">
            <ImageIcon className="w-3.5 h-3.5 shrink-0 text-accent-orange" aria-hidden="true" />
            {t("ui.episodeThumbnails")}
          </h3>
          <p className={HINT_CLASS}>{t("ui.episodeThumbnailsHint")}</p>
        </div>

        {/* 1. Master switch FIRST: it decides whether any thumbnail badge is
            drawn and whether the sub-options exist at all. */}
        <div data-testid="thumbnail-control-episode-thumbnails" className={ROW_CLASS}>
          <span className={LABEL_CLASS}>{t("ui.episodeThumbnails")}</span>
          <Toggle
            value={ed.defaultEpisodeThumbnails}
            onChange={(v) => ed.setDefaultEpisodeThumbnails(v)}
            label={t("ui.episodeThumbnails")}
          />
        </div>

        {/* Sub-options: only meaningful with the master ON (otherwise the
            preview is the raw still and every control below is hidden). */}
        <div
          data-testid="thumbnail-subcontrols"
          hidden={!ed.defaultEpisodeThumbnails}
          className={ed.defaultEpisodeThumbnails ? "space-y-2.5" : "hidden"}
        >
          <div data-testid="thumbnail-control-layout" className="space-y-2">
            <span className={`${LABEL_CLASS} block`}>{t("ui.layoutSection")}</span>
            <ThumbnailLayoutPicker value={ed.defaultThumbnailLayout} onChange={ed.setDefaultThumbnailLayout} />
          </div>

          {/* 2. Vote badge style: ONE chip grid (no dropdown). Classic poster
              styles first, then a divider and the thumbnail-only ones that
              carry the brand mark or the score colour. */}
          {/* Series Graph draws its own attributed badge: styles stay visible
              but cannot be picked. */}
          <fieldset
            data-testid="thumbnail-control-badge-style"
            hidden={!freeBadges}
            disabled={isSeriesGraph}
            className={`${freeBadges ? "space-y-2" : "hidden"} ${isSeriesGraph ? "opacity-40 [&_button]:cursor-not-allowed" : ""}`}
          >
            <legend className={LABEL_CLASS}>{t("ui.styleGenreBadge")}</legend>
            <div
              role="group"
              data-testid="thumbnail-badge-style-select"
              aria-label={t("ui.styleGenreBadge")}
              className="grid grid-cols-3 sm:grid-cols-4 gap-1.5"
            >
              {THUMBNAIL_BADGE_STYLES_GROUPS.classic.map(renderStyleChip)}
            </div>
            <div role="group" aria-label={t("ui.notch")} className="space-y-1.5 pt-2 border-t border-white/[0.06]">
              <p className={HINT_CLASS}>{t("ui.notch")}</p>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                {THUMBNAIL_BADGE_STYLES_GROUPS.notch.map(renderStyleChip)}
              </div>
            </div>
            <div role="group" aria-label={t("ui.styleGenreBadge")} className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 pt-2 border-t border-white/[0.06]">
              {THUMBNAIL_BADGE_STYLES_GROUPS.special.filter((s) => !s.startsWith("ring-")).map(renderStyleChip)}
            </div>
            {isRingStyle && (
              <div data-testid="thumbnail-ring-variants" className="space-y-1">
                <span className="text-[10px] text-muted font-medium block">{t("ui.styleVariants")}</span>
                <div role="radiogroup" aria-label={t("ui.styleVariants")} className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {RING_VARIANTS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={ed.thumbnailBadgeStyle === v}
                      data-testid={`thumbnail-badge-style-${v}`}
                      onClick={() => ed.setThumbnailBadgeStyle(sanitizeThumbnailBadgeStyle(v))}
                      className={`${CHOICE_CLASS} px-2 ${ed.thumbnailBadgeStyle === v ? CHOICE_ON : CHOICE_OFF}`}
                    >
                      {t(STYLE_LABEL_KEY[v])}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </fieldset>

          {/* 3. Vote provider source: one logo button per source.
              Default IMDb = renderer default (per-episode IMDb rating); the
              preview URL always carries `?source=` so the choice is visible.
              The `ui.source_*` label is the accessible name and tooltip. */}
          <div data-testid="thumbnail-control-provider" className="space-y-2 py-1.5">
            <span className={`${LABEL_CLASS} block`}>{t("ui.ratingSources")}</span>
            <div role="group" aria-label={t("ui.ratingSources")} className="grid grid-cols-4 gap-1.5">
              {THUMBNAIL_VOTE_SOURCES.map((source) => {
                const selected = ed.thumbnailVoteSource === source
                const { icons, labelKey } = VOTE_SOURCE_UI[source]
                const unavailable = source === "seriesgraph" && seriesGraphAvailable !== true
                return (
                  <button
                    key={source}
                    type="button"
                    data-testid={`thumbnail-provider-${source}`}
                    disabled={unavailable}
                    aria-pressed={selected}
                    aria-label={t(labelKey)}
                    title={t(labelKey)}
                    onClick={() => ed.setThumbnailVoteSource(source)}
                    className={`${CHOICE_CLASS} px-2.5 flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed ${selected ? CHOICE_ON : CHOICE_OFF}`}
                  >
                    {icons.map((id) => (
                      <RatingSourceIcon key={id} id={id} className={id === "seriesgraph" ? "h-3.5 w-3.5 rounded-sm" : "h-3.5 w-auto"} />
                    ))}
                  </button>
                )
              })}
            </div>
          </div>

          {seriesGraphAvailable === false && (
            <p data-testid="thumbnail-seriesgraph-unavailable" className={`${HINT_CLASS} px-0.5`}>
              {t("ui.seriesGraphUnavailable")}
            </p>
          )}
          {isSeriesGraph && (
            <div data-testid="thumbnail-seriesgraph-hint" className="space-y-1.5 px-0.5">
              <p className={HINT_CLASS}>{t("ui.seriesGraphHint")}</p>
              {/* Attribution link: only with this source, so it never reads as
                  the origin of the IMDb/TMDB ratings. */}
              <a
                href="https://seriesgraph.com/"
                target="_blank"
                rel="noreferrer"
                data-testid="thumbnail-seriesgraph-credit"
                className={`inline-flex items-center gap-1.5 rounded text-[11px] font-medium text-zinc-300 underline-offset-2 hover:underline ${FOCUS_RING}`}
              >
                <RatingSourceIcon id="seriesgraph" className="h-4 w-4 rounded" />
                Series Graph
                <ExternalLink className="h-3 w-3 text-muted" aria-hidden="true" />
              </a>
            </div>
          )}

          {/* 4. Anime filler banner: meta-only classification strip. Off
              keeps the compositor URL byte-identical; on lets /meta append
              `fill=` only for titles known to the bundled snapshot. */}
          <div data-testid="thumbnail-control-filler-badge" className={ROW_CLASS}>
            <span className={LABEL_CLASS}>{t("ui.thumbnailFillerBadge")}</span>
            <Toggle
              value={ed.defaultThumbnailFillerBadge}
              onChange={(v) => ed.setDefaultThumbnailFillerBadge(v)}
              label={t("ui.thumbnailFillerBadge")}
            />
          </div>
          <p data-testid="thumbnail-filler-hint" className={`${HINT_CLASS} px-0.5`}>
            {t("ui.thumbnailFillerBadgeHint")}
          </p>

          {/* 4b. Filler banner layout: explicit user choice (corner chip vs
              full-width strip). Persisted like every other Miniature default
              and carried by the preview + /meta compositor URL. */}
          <div data-testid="thumbnail-control-filler-style" hidden={!freeBadges} className={freeBadges ? ROW_CLASS : "hidden"}>
            <span className={LABEL_CLASS}>{t("ui.thumbnailFillerStyle")}</span>
            <select
              data-testid="thumbnail-filler-style-select"
              aria-label={t("ui.thumbnailFillerStyle")}
              value={ed.defaultThumbnailFillerStyle}
              onChange={(e) => ed.setDefaultThumbnailFillerStyle(sanitizeThumbnailFillerStyle(e.target.value))}
              className={`bg-black/40 border border-white/10 rounded-lg px-2.5 py-1 text-[11px] text-zinc-100 min-h-[40px] cursor-pointer ${FOCUS_RING}`}
            >
              {THUMBNAIL_FILLER_STYLES.map((style) => (
                <option key={style} value={style}>
                  {t(style === "notch" ? "ui.notch" : style === "strip" ? "ui.thumbnailFillerStyleStrip" : "ui.thumbnailFillerStyleCorner")}
                </option>
              ))}
            </select>
          </div>
          <p data-testid="thumbnail-filler-style-hint" className={`${HINT_CLASS} px-0.5`}>
            {t("ui.thumbnailFillerPreviewSample")}
          </p>

          {/* 5. Spoiler blur: real thumbnail param, default OFF. */}
          <div data-testid="thumbnail-control-blur" className={ROW_CLASS}>
            <span className={LABEL_CLASS}>{t("ui.blurEnabled")}</span>
            <Toggle
              value={ed.thumbnailBlurEnabled}
              onChange={(v) => ed.setThumbnailBlurEnabled(v)}
              label={t("ui.blurEnabled")}
            />
          </div>

          {/* 5. Badge position: 4 corner presets (default top-right) + manual
              X/Y offsets. Scale comes from the enlarged-preview resize
              handles (`bscale`), so no numeric scale control exists here. */}
          <fieldset
            data-testid="thumbnail-control-position"
            hidden={!freeBadges}
            aria-describedby={positionHintId}
            disabled={stackFramed}
            className={freeBadges ? "space-y-2 pt-2.5 border-t border-white/[0.06] disabled:opacity-50" : "hidden"}
          >
            <legend className="text-xs font-semibold text-zinc-200 px-0">
              {t("ui.badgePosition")}
            </legend>
            <div role="group" aria-label={t("ui.badgePosition")} className="grid grid-cols-4 gap-1.5">
              {THUMBNAIL_BADGE_ANCHORS.map((anchor) => {
                const custom = ed.thumbnailBadgeOffsetX !== 0 || ed.thumbnailBadgeOffsetY !== 0
                const active = !custom && ed.thumbnailBadgeAnchor === anchor
                return (
                  <button
                    key={anchor}
                    type="button"
                    data-testid={`thumbnail-position-${anchor}`}
                    aria-pressed={active}
                    aria-label={t(ANCHOR_LABEL_KEY[anchor])}
                    title={t(ANCHOR_LABEL_KEY[anchor])}
                    onClick={() => {
                      ed.setThumbnailBadgeAnchor(anchor)
                      ed.setThumbnailBadgeOffsetX(0)
                      ed.setThumbnailBadgeOffsetY(0)
                    }}
                    className={`${CHOICE_CLASS} text-sm ${active ? CHOICE_ON : CHOICE_OFF}`}
                  >
                    {ANCHOR_GLYPH[anchor]}
                  </button>
                )
              })}
            </div>
            <p data-testid="thumbnail-position-hint" id={positionHintId} className={`${HINT_CLASS} px-0.5`}>
              {t("ui.thumbnailBadgePositionHint")}
            </p>
          </fieldset>
          {freeBadges && stackFramed && (
            <div data-testid="thumbnail-stack-frame-lock" className="flex items-center gap-2 px-0.5">
              <p className="text-[11px] text-muted italic leading-tight">{t("ui.badgeFrameLockedCaption")}</p>
              <button
                type="button"
                data-testid="thumbnail-stack-frame-reset"
                onClick={() => ed.setDefaultThumbnailStackFrame(null)}
                className={`${CHOICE_CLASS} px-3 shrink-0 ${CHOICE_OFF}`}
              >
                {t("ui.badgeFrameReset")}
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
