"use client"

import type { ThumbnailBadgeStyle, ThumbnailVoteSource } from "@/lib/contexts/PosterEditorContext"
import { useEffect, useState } from "react"
import { ExternalLink } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"
import { THUMBNAIL_LAYOUT_LABELS, ThumbnailLayoutMini } from "@/components/ThumbnailLayoutPicker"
import { Toggle } from "@/components/Toggle"
import { BadgePreview } from "@/components/ui/BadgeStyleSelector"
import { SepSwatch } from "@/components/ui/SeparateRatingsStylePicker"
import { buildNotchSvg } from "@/lib/badge-svg/notch"
import type { StyleGroup } from "@/lib/badge-style-groups"
import { THUMBNAIL_BADGE_STYLES, THUMBNAIL_LAYOUTS, notchMaterialOf } from "@/lib/badge-styles"
import { fetchServerStatus } from "@/lib/guest-guard"
import type { ThumbnailPage } from "@/lib/settings-pages"
import { drawGenreStyle } from "@/components/settings/GenrePage"
import { ImageQualitySelector } from "@/components/settings/ImageQualitySelector"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { drawRings } from "@/components/settings/RatingsPage"
import { Choices, Group, LINK_BUTTON, Row } from "@/components/settings/SettingsRows"
import { FixedStyleNote, StyleGallery, TILE, TILE_FACE, tileRing, tileText, type StyleDrawing } from "@/components/settings/StyleGallery"
import {
  THUMBNAIL_BADGE_SCALE_MAX,
  THUMBNAIL_BADGE_SCALE_MIN,
  THUMBNAIL_FILLER_STYLES,
  THUMBNAIL_VOTE_SOURCES,
  clampThumbnailBadgeOffset,
  clampThumbnailBadgeScale,
  sanitizeThumbnailBadgeStyle,
} from "@/components/settings/thumbnail-preview"

const STYLE_GROUPS: readonly StyleGroup[] = [
  { id: "pill", labelKey: "ui.styleGroupPill", members: ["pill", "colored", "tinta"] },
  { id: "frame", labelKey: "ui.styleGroupFrame", members: ["bordo", "vetro", "sfumato"] },
  { id: "notch", labelKey: "ui.notch", members: ["notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato"] },
  { id: "brand", labelKey: "ui.thumbnailStyleBranded", members: ["branded", "naked"] },
  { id: "score", labelKey: "ui.badgeRating", members: ["score", "circle"] },
  { id: "rings", labelKey: "ui.sepRings", members: ["rings", "ring-number", "ring-label", "ring-capsule"] },
]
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

const styleName = (style: string, t: (key: string) => string) => t(STYLE_LABEL_KEY[style as keyof typeof STYLE_LABEL_KEY])

/** Colour of the sample vote (8.4) in the "score" styles. */
const SCORE_COLOR = "#15803D"
const FONT = 'font-family="Inter, sans-serif" font-weight="900" text-anchor="middle" dominant-baseline="central"'

/** Sample vote in one style. The four with a brand mark or a colour of their own are drawn here. */
export function drawThumbnailStyle(style: string): StyleDrawing {
  const own = (w: number, body: string): StyleDrawing => ({ w, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="44" viewBox="0 0 ${w} 44">${body}</svg>` })
  const imdb = (x: number) => `<rect x="${x}" y="11" width="44" height="22" rx="4" fill="#f5c518"/><text x="${x + 22}" y="22.5" font-size="14" fill="#000" ${FONT}>IMDb</text>`
  if (style === "branded") return own(112, `<rect y="4" width="112" height="36" rx="10" fill="rgba(8,10,16,0.82)" stroke="#f5c518" stroke-opacity=".6"/>${imdb(9)}<text x="82" y="22.5" font-size="21" fill="#fff" ${FONT}>8.4</text>`)
  if (style === "naked") return own(92, `${imdb(0)}<text x="70" y="22.5" font-size="22" fill="#fff" ${FONT}>8.4</text>`)
  if (style === "score") return own(66, `<rect y="3" width="66" height="38" rx="10" fill="${SCORE_COLOR}"/><text x="33" y="22.5" font-size="24" fill="#fff" ${FONT}>8.4</text>`)
  if (style === "circle") return own(44, `<circle cx="22" cy="22" r="21" fill="${SCORE_COLOR}"/><text x="22" y="22.5" font-size="18" fill="#fff" ${FONT}>8.4</text>`)
  if (style === "rings" || style.startsWith("ring-")) return drawRings(style)
  const notch = notchMaterialOf(style)
  if (notch) {
    const { svg, w } = buildNotchSvg("8.4", "", "", 24, null, false, notch, "bottom")
    return { svg, w: w * 1.3 }
  }
  return drawGenreStyle(style, { genre: "", year: "", vote: "8.4", font: "inter", separator: "auto", starTone: "auto" })
}

function StyleIcon({ style }: { style: string }) {
  if (style === "branded" || style === "naked") return <RatingSourceIcon id="imdb" className="h-3.5 w-auto" />
  if (style === "score" || style === "circle") {
    return <span className={`inline-flex h-5 items-center justify-center text-[10px] font-black text-white ${style === "circle" ? "w-5 rounded-full" : "w-7 rounded"}`} style={{ background: SCORE_COLOR }}>8.4</span>
  }
  if (style === "rings" || style.startsWith("ring-")) return <SepSwatch style={style as "rings"} onDark />
  return <BadgePreview style={style} family="genre" />
}

const FILLER_KEYS = { corner: "ui.thumbnailFillerStyleCorner", strip: "ui.thumbnailFillerStyleStrip", notch: "ui.notch" } as const

/** Values shown under the names of the four pages. */
export function useThumbnailSummary(): Record<ThumbnailPage, string> {
  const { t } = useT()
  const ed = usePosterEditor()
  const off = t("ui.settingsOff")
  if (!ed.defaultEpisodeThumbnails) return { thumbnails: off, thumbImage: off, thumbVote: off, thumbFiller: off }
  const free = ed.defaultThumbnailLayout === "standard"
  return {
    thumbnails: t(THUMBNAIL_LAYOUT_LABELS[ed.defaultThumbnailLayout]),
    thumbImage: t(ed.thumbnailBlurEnabled ? "ui.settingsThumbBlurred" : "ui.settingsThumbSharp"),
    thumbVote: t(VOTE_SOURCE_UI[ed.thumbnailVoteSource].labelKey) + (free ? `, ${styleName(ed.thumbnailBadgeStyle, t).toLocaleLowerCase()}` : ""),
    thumbFiller: !ed.defaultThumbnailFillerBadge ? off : free ? t(FILLER_KEYS[ed.defaultThumbnailFillerStyle]) : t("ui.settingsFromLayout"),
  }
}

function LayoutChoice() {
  const { t } = useT()
  const ed = usePosterEditor()
  const current = ed.defaultThumbnailLayout
  return (
    <Group title={t("ui.settingsThumbLook")}>
      <div role="group" aria-label={t("ui.settingsThumbLook")} className="grid grid-cols-2 gap-3 pb-3 pt-1 sm:grid-cols-3">
        {THUMBNAIL_LAYOUTS.map((layout) => (
          <button key={layout} type="button" data-testid={`thumbnail-layout-${layout}`} aria-pressed={current === layout} onClick={() => ed.setDefaultThumbnailLayout(layout)} className={`${TILE} ${tileText(current === layout)}`}>
            <span aria-hidden="true" dir="ltr" className={`${TILE_FACE} ${tileRing(current === layout)}`}>
              <ThumbnailLayoutMini layout={layout} className="block h-auto w-full" />
            </span>
            <span className="line-clamp-2 leading-snug wrap-anywhere">{t(THUMBNAIL_LAYOUT_LABELS[layout])}</span>
          </button>
        ))}
      </div>
      {current !== "standard" && <p className="py-2 text-[13px] leading-snug text-muted">{t("ui.thumbnailLayoutHint")}</p>}
    </Group>
  )
}

function VotePage({ onOpenLayout }: { onOpenLayout: () => void }) {
  const { t } = useT()
  const ed = usePosterEditor()
  // null = not known yet. Without the key of the instance the source cannot be
  // picked and a saved choice comes out as IMDb/TMDB, so the styles stay usable.
  const [seriesGraph, setSeriesGraph] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    fetchServerStatus().then((s) => { if (live) setSeriesGraph(s.seriesGraph) }, () => {})
    return () => { live = false }
  }, [])
  const isSeriesGraph = seriesGraph === true && ed.thumbnailVoteSource === "seriesgraph"
  const free = ed.defaultThumbnailLayout === "standard"
  const x = ed.thumbnailBadgeOffsetX
  const y = ed.thumbnailBadgeOffsetY
  return (
    <>
      <Group title={t("ui.ratingSources")}>
        <div role="group" aria-label={t("ui.ratingSources")} className="grid grid-cols-2 gap-3 pb-3 pt-1 sm:grid-cols-4">
          {THUMBNAIL_VOTE_SOURCES.map((source) => {
            const active = ed.thumbnailVoteSource === source
            const { icons, labelKey } = VOTE_SOURCE_UI[source]
            return (
              <button
                key={source}
                type="button"
                data-testid={`thumbnail-provider-${source}`}
                disabled={source === "seriesgraph" && seriesGraph !== true}
                aria-pressed={active}
                onClick={() => ed.setThumbnailVoteSource(source)}
                className={`${TILE} ${tileText(active)} disabled:cursor-not-allowed disabled:opacity-40`}
              >
                <span aria-hidden="true" dir="ltr" className={`${TILE_FACE} h-[54px] items-center justify-center gap-1.5 bg-[#2a2622] ${tileRing(active)}`}>
                  {icons.map((id) => <RatingSourceIcon key={id} id={id} className="h-6 w-9" />)}
                </span>
                <span className="line-clamp-2 leading-snug wrap-anywhere">{t(labelKey)}</span>
              </button>
            )
          })}
        </div>
        {seriesGraph === false && <p className="py-2 text-[13px] leading-snug text-muted">{t("ui.seriesGraphUnavailable")}</p>}
        {isSeriesGraph && (
          <p className="py-2 text-[13px] leading-snug text-muted">
            {t("ui.seriesGraphHint")}{" "}
            <a href="https://seriesgraph.com/" target="_blank" rel="noreferrer" data-testid="thumbnail-seriesgraph-credit" className={`inline-flex items-center gap-1 ${LINK_BUTTON}`}>
              Series Graph<ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </p>
        )}
      </Group>

      {!free && <FixedStyleNote onOpenLayout={onOpenLayout} />}
      {/* Series Graph draws its own badge, with its credit: no style to pick. */}
      {free && !isSeriesGraph && (
        <StyleGallery
          title={t("ui.preStyle")}
          value={ed.thumbnailBadgeStyle}
          options={THUMBNAIL_BADGE_STYLES}
          groups={STYLE_GROUPS}
          label={styleName}
          icon={(s) => <StyleIcon style={s} />}
          draw={drawThumbnailStyle}
          dock={(s) => (notchMaterialOf(s) !== null ? "bottom" : null)}
          onChange={(s) => ed.setThumbnailBadgeStyle(sanitizeThumbnailBadgeStyle(s))}
        />
      )}
      {free && ed.defaultThumbnailStackFrame !== null && (
        <Group title={t("ui.settingsPlacement")}>
          <Row label={t("ui.badgeFrameLockedCaption")}>
            <button type="button" data-testid="thumbnail-stack-frame-reset" className={LINK_BUTTON} onClick={() => ed.setDefaultThumbnailStackFrame(null)}>{t("ui.badgeFrameReset")}</button>
          </Row>
        </Group>
      )}
      {free && ed.defaultThumbnailStackFrame === null && (
        <PlacementGroup
          anchorLabel={t("ui.badgePosition")}
          corners
          anchor={x === 0 && y === 0 ? ed.thumbnailBadgeAnchor : ""}
          onAnchor={(a) => {
            ed.setThumbnailBadgeAnchor(a as "tl" | "tr" | "bl" | "br")
            ed.setThumbnailBadgeOffsetX(0)
            ed.setThumbnailBadgeOffsetY(0)
          }}
          sized
          scale={ed.thumbnailBadgeScale}
          scaleRange={[THUMBNAIL_BADGE_SCALE_MIN, THUMBNAIL_BADGE_SCALE_MAX]}
          onScale={(v) => ed.setThumbnailBadgeScale(clampThumbnailBadgeScale(v))}
          x={x}
          y={y}
          onX={(v) => ed.setThumbnailBadgeOffsetX(clampThumbnailBadgeOffset(v))}
          onY={(v) => ed.setThumbnailBadgeOffsetY(clampThumbnailBadgeOffset(v))}
          shape="landscape"
          onResetOne={(k) => {
            if (k === "scale") ed.setThumbnailBadgeScale(100)
            else if (k === "x") ed.setThumbnailBadgeOffsetX(0)
            else ed.setThumbnailBadgeOffsetY(0)
          }}
          onReset={() => {
            ed.setThumbnailBadgeScale(100)
            ed.setThumbnailBadgeOffsetX(0)
            ed.setThumbnailBadgeOffsetY(0)
          }}
        />
      )}
    </>
  )
}

function FillerPage() {
  const { t } = useT()
  const ed = usePosterEditor()
  const free = ed.defaultThumbnailLayout === "standard"
  return (
    <Group>
      <Row label={t("ui.thumbnailFillerBadge")} hint={t("ui.thumbnailFillerBadgeHint")}>
        <Toggle value={ed.defaultThumbnailFillerBadge} onChange={ed.setDefaultThumbnailFillerBadge} label={t("ui.thumbnailFillerBadge")} />
      </Row>
      {ed.defaultThumbnailFillerBadge && free && (
        <Row label={t("ui.thumbnailFillerStyle")} hint={t("ui.thumbnailFillerPreviewSample")}>
          <Choices
            label={t("ui.thumbnailFillerStyle")}
            options={THUMBNAIL_FILLER_STYLES.map((s) => ({ id: s, name: t(FILLER_KEYS[s]), active: ed.defaultThumbnailFillerStyle === s, onPick: () => ed.setDefaultThumbnailFillerStyle(s) }))}
          />
        </Row>
      )}
      {ed.defaultThumbnailFillerBadge && !free && <p className="py-3 text-[13px] leading-snug text-muted">{t("ui.thumbnailFillerPreviewSample")}</p>}
      {ed.defaultThumbnailFillerBadge && free && ed.defaultThumbnailFillerFrame !== null && (
        <Row label={t("ui.badgeFrameLockedCaption")}>
          <button type="button" className={LINK_BUTTON} onClick={() => ed.setDefaultThumbnailFillerFrame(null)}>{t("ui.badgeFrameReset")}</button>
        </Row>
      )}
    </Group>
  )
}

/** Pages of the episode thumbnails: layout, picture, vote, filler banner. */
export function ThumbnailPages({ page, onOpenLayout }: { page: ThumbnailPage; onOpenLayout: () => void }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const on = ed.defaultEpisodeThumbnails
  return (
    <div data-testid="thumbnail-page">
      {(page === "thumbnails" || !on) && (
        <Group>
          <Row label={t("ui.episodeThumbnails")} hint={t("ui.episodeThumbnailsHint")}>
            <Toggle value={on} onChange={ed.setDefaultEpisodeThumbnails} label={t("ui.episodeThumbnails")} />
          </Row>
        </Group>
      )}
      {on && page === "thumbnails" && <LayoutChoice />}
      {on && page === "thumbImage" && (
        <Group>
          <Row label={t("ui.settingsThumbBlur")} hint={t("ui.settingsThumbBlurHint")}>
            <Toggle value={ed.thumbnailBlurEnabled} onChange={ed.setThumbnailBlurEnabled} label={t("ui.settingsThumbBlur")} />
          </Row>
          <ImageQualitySelector target="thumbnail" />
        </Group>
      )}
      {on && page === "thumbVote" && <VotePage onOpenLayout={onOpenLayout} />}
      {on && page === "thumbFiller" && <FillerPage />}
    </div>
  )
}
