"use client"

import { ChevronRight } from "lucide-react"
import { legacyExtraStyleForRank } from "@/components/RankingAppearanceSelector"
import { titleBadgeFlags } from "@/components/title-badge-flags"
import { TitleLabelPicker, useTitleLabelOptions } from "@/components/TitleLabelPicker"
import { Toggle } from "@/components/Toggle"
import { useBadgeFrames } from "@/components/useBadgeFrames"
import { usePerTitleLayout } from "@/components/usePerTitleLayout"
import { useTitleRankStyle } from "@/components/useTitleRankStyle"
import { AwardChoices, GenreStyleGallery, LabelStyleGallery, rankLook, RankLookGallery } from "@/components/settings/BadgeGalleries"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import {
  isBottomActive, isCustomRatingsActive, isExtraStyleActive, isGenreStyleActive, isRankStyleActive,
} from "@/components/settings/SettingsElementAvailability"
import { Choices, Group, Notice, Row } from "@/components/settings/SettingsRows"
import { FixedStyleNote, styleSummary } from "@/components/settings/StyleGallery"
import { standardAnchorsReachable, type BottomAnchor, type ExtraBadgeAnchor, type TopBadgeAnchor } from "@/lib/badge-anchor"
import { getBadgeOffsetRange } from "@/lib/badge-offset-ranges"
import { GENRE_STYLE_GROUPS } from "@/lib/badge-style-groups"
import { BADGE_STYLES, isRibbonRankingStyle, isNotchSeparateRatingsStyle, resolveNumberBadgeBaseOffsetX } from "@/lib/badge-styles"
import { isManualAccent } from "@/lib/accent-color"
import { usePSelector } from "@/lib/context"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"
import { EDITOR_BADGE_PARTS, type EditorBadgePart } from "@/lib/editor-pages"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import { UI_RATING_SOURCES } from "@/lib/rating-weights"
import { isSceneLayout } from "@/lib/types"
import { FrameActions } from "./FrameActions"
import { ColorsPart, NetworkPart } from "./NetworkColorsPages"
import { QualityPart, RatingsPart } from "./RatingQualityPages"

const PARTS: ReadonlyArray<{ id: EditorBadgePart; labelKey: string }> = [...EDITOR_BADGE_PARTS, { id: "colors", labelKey: "ui.badgeColors" }]

export const badgePartLabelKey = (part: string) => PARTS.find((p) => p.id === part)?.labelKey

/** What each part is showing now, in a few words. */
function useSummaries(): Record<EditorBadgePart, string> {
  const { t } = useT()
  const ed = usePosterEditor()
  const selected = usePSelector((v) => v.selected)
  const trendRank = usePSelector((v) => v.trendRank)
  const animeRank = usePSelector((v) => v.mdblistAnimeList)?.find((a) => a.id === selected?.id)?.rank
  const accentColor = usePSelector((v) => v.accentColor)
  const accentColorTop = usePSelector((v) => v.accentColorTop)
  const autoAccentColor = usePSelector((v) => v.autoAccentColor)
  const { stylable } = usePerTitleLayout()
  const label = useTitleLabelOptions().find((o) => o.value === ed.customBadge)?.label
  const off = t("ui.settingsOff")
  const sources = (ed.ratingSources ?? ["imdb", "tmdb"]).flatMap((id) => {
    const source = UI_RATING_SOURCES.find((s) => s.id === id)
    return source ? [t(source.labelKey)] : []
  })
  const manual = [
    accentColorTop && accentColorTop !== "auto" ? accentColorTop : null,
    isManualAccent(accentColor, autoAccentColor) ? accentColor : null,
  ].filter(Boolean)
  return {
    ranking: !ed.rankingBadges ? off
      : trendRank ? `#${trendRank} ${t("badge.today").toLocaleLowerCase()}`
        : animeRank ? `#${animeRank}` : t("ui.settingsUnranked"),
    labels: !ed.rankingBadges ? off : label ?? t("ui.auto"),
    genre: !ed.globalBadges || !(ed.badgeGenre || ed.badgeYear || ed.badgeRating) ? off : stylable ? styleSummary(ed.badgeStyle, GENRE_STYLE_GROUPS, t) : t("ui.settingsFromLayout"),
    ratings: !ed.globalBadges || !ed.badgeRating ? off
      : sources.length > 3 ? `${sources.slice(0, 2).join(", ")} +${sources.length - 2}` : sources.join(", "),
    quality: [ed.badgeQuality && t("ui.badgeQuality"), ed.ageBadge && t("ui.ageBadge")].filter(Boolean).join(", ") || off,
    network: !ed.networkLogo ? off : t(ed.networkLogoStyle === "icon" ? "ui.networkStyleIcon" : "ui.awardModeLogo"),
    colors: manual.join(", ") || t("ui.auto"),
  }
}

/** Badge page of the title editor: the parts, each with its own page. */
export function BadgeList({ onOpen, focus }: {
  onOpen: (part: EditorBadgePart) => void
  /** Coming back from a part: the keyboard returns to the row that opened it. */
  focus: string | null
}) {
  const { t } = useT()
  const summaries = useSummaries()
  return (
    <div className="ed-rows ed-parts">
      {PARTS.map((p) => (
        <button key={p.id} type="button" data-testid={`editor-badge-${p.id}`} autoFocus={focus === p.id} onClick={() => onOpen(p.id)}>
          <span>{t(p.labelKey)}<small>{summaries[p.id]}</small></span>
          <ChevronRight aria-hidden="true" className="rtl:rotate-180" />
        </button>
      ))}
    </div>
  )
}

/** Switch of a part, next to its name. */
export function BadgePartSwitch({ part }: { part: string }) {
  const { t } = useT()
  const ed = usePosterEditor()
  if (part === "genre") return <Toggle value={ed.globalBadges} onChange={(v) => ed.setGlobalBadges(v)} label={t("ui.genreRatingBadge")} />
  if (part === "ratings") {
    const setVote = (on: boolean) => {
      // The vote needs the master of the row; genre and year were not on the poster and stay off.
      if (on && !ed.globalBadges) {
        ed.setGlobalBadges(true)
        ed.setBadgeGenre(false)
        ed.setBadgeYear(false)
      }
      ed.setBadgeRating(on)
    }
    return <Toggle value={ed.globalBadges && ed.badgeRating} onChange={setVote} label={t("ui.badgeRating")} />
  }
  if (part === "network") return <Toggle value={ed.networkLogo} onChange={(v) => ed.setNetworkLogo(v)} label={t("ui.networkLogo")} />
  if (part === "ranking" || part === "labels") return <Toggle value={ed.rankingBadges} onChange={(v) => ed.setRankingBadges(v)} label={t("ui.topBadge")} />
  return null
}

export function BadgePartPage({ part, onLayout }: { part: EditorBadgePart; onLayout: () => void }) {
  if (part === "ranking") return <Ranking onLayout={onLayout} />
  if (part === "labels") return <Labels onLayout={onLayout} />
  if (part === "genre") return <Genre onLayout={onLayout} />
  if (part === "ratings") return <RatingsPart onLayout={onLayout} />
  if (part === "quality") return <QualityPart onLayout={onLayout} />
  if (part === "network") return <NetworkPart />
  return <ColorsPart />
}

function Ranking({ onLayout }: { onLayout: () => void }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { stylable } = usePerTitleLayout()
  const { look, setLook } = rankLook(useTitleRankStyle())
  const side = (ed.posterShape === "landscape" ? ed.landscape.ribbonSide : undefined) ?? ed.defaultRibbonSide
  return (
    <>
      <p className="ed-note">{t("ui.topBadgesTogether")}</p>
      {!ed.rankingBadges ? <Notice role="note">{t("ui.settingsTurnOn")}</Notice> : (
        <>
          {stylable ? (
            <RankLookGallery
              value={look}
              onChange={setLook}
              font={ed.badgeFont}
              side={side}
              note={look === "number" || look.startsWith("ribbon-") ? `${t("ui.ribbonPosition")}: ${t("ui.settings")}` : undefined}
            />
          ) : <FixedStyleNote onOpenLayout={onLayout} />}
          {!isSceneLayout(ed.posterLayout) && <Placement part="ranking" />}
        </>
      )}
    </>
  )
}

function Labels({ onLayout }: { onLayout: () => void }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { stylable } = usePerTitleLayout()
  // Without a style of its own, the label takes the one of the ranking.
  const follows = ed.extraBadgeStyle == null || ed.extraBadgeStyle === "follow-rank"
  const style = !ed.extraBadgeStyle || ed.extraBadgeStyle === "follow-rank" ? legacyExtraStyleForRank(ed.rankingBadgeStyle) : ed.extraBadgeStyle
  // "Coming soon" shows even with the top badges off.
  const shown = isExtraStyleActive(titleBadgeFlags(ed))
  const text = useTitleLabelOptions().find((o) => o.value === ed.customBadge)?.label
  return (
    <>
      <p className="ed-note">{t("ui.topBadgesTogether")}</p>
      {ed.rankingBadges
        ? <Row label={t("ui.styleGroupText")} below={<TitleLabelPicker />} />
        : <Notice role="note">{t("ui.settingsTurnOn")}</Notice>}
      {shown && (stylable ? (
        <LabelStyleGallery
          value={style}
          onChange={(s) => ed.setExtraBadgeStyle(s)}
          font={ed.badgeFont}
          sample={text ?? t("badge.newMovie")}
          note={follows ? `${t("ui.inherited")}: ${t("ui.rankFamily")}` : undefined}
        />
      ) : <FixedStyleNote onOpenLayout={onLayout} />)}
      {ed.rankingBadges && stylable && (
        <Group title={t("ui.awardBadgeStyle")}>
          <Row label={t("ui.settingsAwardAs")} below={<AwardChoices value={ed.awardBadgeStyle} onChange={(v) => ed.setAwardBadgeStyle(v)} />} />
        </Group>
      )}
      {shown && !isOnlySceneLayouts(ed.posterLayout, ed.posterLayoutOthers) && <Placement part="labels" />}
    </>
  )
}

function Genre({ onLayout }: { onLayout: () => void }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const selected = usePSelector((v) => v.selected)
  const metaInfo = usePSelector((v) => v.metaInfo)
  const yearOf = usePSelector((v) => v.yearOf)
  const { stylable } = usePerTitleLayout()
  if (!ed.globalBadges) return <Notice role="note">{t("ui.settingsTurnOn")}</Notice>
  const flags = titleBadgeFlags(ed)
  // The separate ratings at the bottom take the place of genre and year; the
  // notch ones keep them on their upper step.
  const bottom = isBottomActive(flags)
  const locked = bottom && !isNotchSeparateRatingsStyle(ed.separateRatingsStyle)
  const rowShown = isGenreStyleActive(flags)
  const genre = metaInfo.genres?.[0]?.name || t("ui.jwGenre_scf")
  return (
    <>
      <Row
        label={t("ui.settingsShow")}
        hint={bottom ? t(locked ? "ui.separateRatingsBottomHint" : "ui.separateRatingsNotchHint") : undefined}
        below={<Choices
          label={t("ui.settingsShow")}
          options={[
            { id: "genre", name: t("ui.badgeGenre"), active: ed.badgeGenre, disabled: locked, onPick: () => ed.setBadgeGenre(!ed.badgeGenre) },
            { id: "year", name: t("ui.badgeYear"), active: ed.badgeYear, disabled: locked, onPick: () => ed.setBadgeYear(!ed.badgeYear) },
            { id: "rating", name: t("ui.badgeRating"), active: ed.badgeRating, onPick: () => ed.setBadgeRating(!ed.badgeRating) },
          ]}
        />}
      />
      {!stylable ? <FixedStyleNote onOpenLayout={onLayout} /> : rowShown && (
        <GenreStyleGallery
          value={ed.badgeStyle}
          onChange={ed.setBadgeStyle}
          // On a landscape poster the server draws the bar as a shadow.
          options={ed.posterShape === "landscape" ? BADGE_STYLES.filter((s) => s !== "bar") : BADGE_STYLES}
          look={{
            genre: ed.defaultUppercaseBottom ? genre.toLocaleUpperCase() : genre,
            year: (selected && yearOf(selected)) || undefined,
            vote: metaInfo.voteAverage ? metaInfo.voteAverage.toFixed(1) : undefined,
            font: ed.badgeFont,
            separator: ed.defaultGenreSeparator,
            starTone: ed.defaultGenreStarTone,
          }}
        />
      )}
      {(rowShown || bottom || isCustomRatingsActive(flags)) && !isOnlySceneLayouts(ed.posterLayout, ed.posterLayoutOthers) && <Placement part="genre" sized={rowShown} />}
    </>
  )
}

/** Place and size of one badge, written on this title. */
function Placement({ part, sized = true }: { part: "ranking" | "labels" | "genre"; sized?: boolean }) {
  const { t } = useT()
  const ed = usePosterEditor()
  const frames = useBadgeFrames()
  const { stylable } = usePerTitleLayout()
  const flags = titleBadgeFlags(ed)
  const isLand = ed.posterShape === "landscape"
  const land = isLand ? ed.landscape : undefined
  const badgesOn = ed.globalBadges !== false
  const reachable = standardAnchorsReachable(ed.posterLayout, ed.posterFreshScope, ed.posterLayoutOthers)
  // The plain number starts further out than the others: the field shows where it really is.
  const baseX = resolveNumberBadgeBaseOffsetX(part === "ranking" ? "rank" : null, ed.rankingBadgeStyle, land?.ribbonSide ?? ed.defaultRibbonSide)
  const range = getBadgeOffsetRange(ed.posterShape, "x")

  const place = part === "ranking" ? {
    family: "rank" as const,
    label: t("ui.topBadgeAnchor"),
    anchor: ed.posterLayout === "standard" && badgesOn && isRankStyleActive(flags) ? ed.topBadgeAnchor : undefined,
    setAnchor: (a: string) => { ed.setTopBadgeAnchor(a as TopBadgeAnchor); ed.setTopBadgeOffsetX(0); ed.setTopBadgeOffsetY(0) },
    scale: ed.topBadgeScale, x: ed.topBadgeOffsetX, y: ed.topBadgeOffsetY,
    set: { scale: ed.setTopBadgeScale, x: ed.setTopBadgeOffsetX, y: ed.setTopBadgeOffsetY },
    reset: {
      scale: () => ed.setTopBadgeScale(land?.topBadgeScale ?? ed.defaultTopBadgeScale),
      x: () => ed.setTopBadgeOffsetX(land?.topBadgeOffsetX ?? ed.defaultTopBadgeOffsetX),
      y: () => ed.setTopBadgeOffsetY(land?.topBadgeOffsetY ?? ed.defaultTopBadgeOffsetY),
    },
  } : part === "labels" ? {
    family: "extra" as const,
    label: t("ui.extraBadgeAnchor"),
    anchor: reachable && badgesOn ? ed.extraBadgeAnchor : undefined,
    setAnchor: (a: string) => { ed.setExtraBadgeAnchor(a as ExtraBadgeAnchor); ed.setExtraBadgeOffsetX(0); ed.setExtraBadgeOffsetY(0) },
    // Without a value of its own, the label follows the place and size of the ranking.
    scale: ed.extraBadgeScale ?? ed.defaultExtraBadgeScale ?? ed.topBadgeScale,
    x: ed.extraBadgeOffsetX ?? ed.defaultExtraBadgeOffsetX ?? ed.topBadgeOffsetX,
    y: ed.extraBadgeOffsetY ?? ed.defaultExtraBadgeOffsetY ?? ed.topBadgeOffsetY,
    set: { scale: ed.setExtraBadgeScale, x: ed.setExtraBadgeOffsetX, y: ed.setExtraBadgeOffsetY },
    reset: {
      scale: () => ed.setExtraBadgeScale(land?.extraBadgeScale ?? ed.defaultExtraBadgeScale),
      x: () => ed.setExtraBadgeOffsetX(land?.extraBadgeOffsetX ?? ed.defaultExtraBadgeOffsetX),
      y: () => ed.setExtraBadgeOffsetY(land?.extraBadgeOffsetY ?? ed.defaultExtraBadgeOffsetY),
    },
  } : {
    family: "genre" as const,
    label: t("ui.bottomAnchor"),
    anchor: reachable ? ed.bottomAnchor : undefined,
    setAnchor: (a: string) => ed.setBottomAnchor(a as BottomAnchor),
    scale: ed.genreBadgeScale, x: ed.genreBadgeOffsetX, y: ed.genreBadgeOffsetY,
    set: { scale: ed.setGenreBadgeScale, x: ed.setGenreBadgeOffsetX, y: ed.setGenreBadgeOffsetY },
    reset: {
      scale: () => ed.setGenreBadgeScale(land?.genreBadgeScale ?? ed.defaultGenreBadgeScale),
      x: () => ed.setGenreBadgeOffsetX(land?.genreBadgeOffsetX ?? ed.defaultGenreBadgeOffsetX),
      y: () => ed.setGenreBadgeOffsetY(land?.genreBadgeOffsetY ?? ed.defaultGenreBadgeOffsetY),
    },
  }
  if (!sized && place.anchor === undefined) return null
  return (
    <div data-testid="editor-badge-placement" className="ed-placement">
      <PlacementGroup
        anchorLabel={place.label}
        anchor={place.anchor}
        onAnchor={place.setAnchor}
        // The ribbon is glued to its corner.
        noDrag={frames[place.family] || !stylable || (part === "ranking" && isRibbonRankingStyle(ed.rankingBadgeStyle))}
        sized={sized}
        scale={place.scale}
        onScale={place.set.scale}
        x={place.x + baseX}
        y={place.y}
        rangeX={{ min: range.min + baseX, max: range.max + baseX, boundsMin: range.boundsMin + baseX, boundsMax: range.boundsMax + baseX }}
        onX={(v) => place.set.x(v - baseX)}
        onY={place.set.y}
        shape={isLand ? "landscape" : "portrait"}
        onResetOne={(k) => place.reset[k]()}
        onReset={() => { place.reset.scale(); place.reset.x(); place.reset.y() }}
        frameActions={frames[place.family] && <FrameActions family={place.family} />}
      />
    </div>
  )
}
