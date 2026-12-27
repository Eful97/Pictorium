"use client"

import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { BadgePreview } from "@/components/ui/BadgeStyleSelector"
import { standardAnchorsReachable, type BottomAnchor } from "@/lib/badge-anchor"
import {
  GENRE_SEPARATORS,
  GENRE_STAR_TONES,
  genreSeparatorGlyph,
  type GenreSeparator,
  type GenreStarTone,
} from "@/lib/badge-svg/genre-basic"
import { buildHouseGenreSvg } from "@/lib/badge-svg/house"
import { GENRE_STYLE_GROUPS } from "@/lib/badge-style-groups"
import { BADGE_STYLES, notchMaterialOf, type BadgeFont, type BadgeStyle } from "@/lib/badge-styles"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import {
  isBottomActive,
  isCustomRatingsActive,
  isGenreStyleActive,
  type EffectiveBadgeFlags,
} from "@/components/settings/SettingsElementAvailability"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { Choices, Group, Notice, Row } from "@/components/settings/SettingsRows"
import { FixedStyleNote, previewAttrs, SAMPLE_ACCENT, STRIP, StyleGallery, styleSummary, type StyleDrawing } from "@/components/settings/StyleGallery"
import { usePaintedPlacement, type PaintedPart } from "@/components/settings/usePaintedPlacement"
import {
  useShapeBadgeDefaults,
  useShapeBadgeGeometryDefaults,
  type BadgeShapeTarget,
} from "@/components/settings/useShapeDefaults"

const SEPARATOR_KEYS: Partial<Record<GenreSeparator, string>> = { auto: "ui.auto", none: "ui.genreSeparatorNone" }
const STAR_KEYS: Record<GenreStarTone, string> = { auto: "ui.auto", mono: "ui.genreStarMono", gold: "ui.genreStarGold" }

/** Sample row in one style, from the builder of the real poster. */
export function drawGenreStyle(style: string, look: {
  genre: string
  year?: string
  vote?: string
  font: BadgeFont
  separator: GenreSeparator
  starTone: GenreStarTone
}): StyleDrawing {
  return buildHouseGenreSvg({
    genreName: look.genre,
    voteStr: look.vote ?? "8.6",
    yearStr: look.year ?? "2024",
    pw: STRIP,
    style: style as BadgeStyle,
    accentColor: SAMPLE_ACCENT,
    font: look.font,
    parts: { separator: look.separator, starTone: look.starTone },
  })
}

/** Every value of the page, for the format being edited. */
function useGenreValues(shape: BadgeShapeTarget) {
  const ed = usePosterEditor()
  const { isLandscape, scoped, restore } = useShapeBadgeDefaults(shape)
  const flags: EffectiveBadgeFlags = {
    globalBadges: scoped("globalBadges", ed.defaultGlobalBadges, ed.setDefaultGlobalBadges)[0],
    badgeGenre: scoped("badgeGenre", ed.defaultBadgeGenre, ed.setDefaultBadgeGenre)[0],
    badgeYear: scoped("badgeYear", ed.defaultBadgeYear, ed.setDefaultBadgeYear)[0],
    badgeRating: scoped("badgeRating", ed.defaultBadgeRating, ed.setDefaultBadgeRating)[0],
    separateRatings: scoped("separateRatings", ed.defaultSeparateRatings, ed.setDefaultSeparateRatings)[0],
    separateRatingsStyle: scoped("separateRatingsStyle", ed.defaultSeparateRatingsStyle, ed.setDefaultSeparateRatingsStyle)[0],
  }
  const [layout] = scoped("posterLayout", ed.defaultPosterLayout, ed.setDefaultPosterLayout)
  const [layoutOthers] = scoped("posterLayoutOthers", ed.defaultPosterLayoutOthers, ed.setDefaultPosterLayoutOthers)
  const [style, setStyle] = scoped("badgeStyle", ed.defaultBadgeStyle, ed.setDefaultBadgeStyle)
  return { ed, isLandscape, scoped, restore, flags, layout, layoutOthers, style, setStyle }
}

/** Value shown under the name of the part. */
export function useGenreSummary(shape: BadgeShapeTarget): string {
  const { t } = useT()
  const { flags, layout, layoutOthers, style } = useGenreValues(shape)
  if (flags.globalBadges === false) return t("ui.settingsOff")
  if (layout !== "standard" && layoutOthers !== "standard") return t("ui.settingsFromLayout")
  return styleSummary(style, GENRE_STYLE_GROUPS, t)
}

/** Switch of the whole part, next to the title of the page. */
export function GenreSwitch({ shape }: { shape: BadgeShapeTarget }) {
  const { t } = useT()
  const { ed, scoped } = useGenreValues(shape)
  const [on, setOn] = scoped("globalBadges", ed.defaultGlobalBadges, ed.setDefaultGlobalBadges)
  return <Toggle value={on} onChange={setOn} label={t("ui.genreRatingBadge")} />
}

export function GenrePage({ shape, onPreviewFamilyChange, onOpenLayout, painted }: {
  shape: BadgeShapeTarget
  onPreviewFamilyChange?: (family: DefaultsPreviewFamily) => void
  onOpenLayout: () => void
  painted?: PaintedPart
}) {
  const { t } = useT()
  const { ed, isLandscape, scoped, restore, flags, layout, layoutOthers, style, setStyle } = useGenreValues(shape)
  const geometry = useShapeBadgeGeometryDefaults(isLandscape ? "landscape" : "poster")
  const placed = usePaintedPlacement("genre", shape, painted)
  const [genre, setGenre] = scoped("badgeGenre", ed.defaultBadgeGenre, ed.setDefaultBadgeGenre)
  const [rating, setRating] = scoped("badgeRating", ed.defaultBadgeRating, ed.setDefaultBadgeRating)
  const [year, setYear] = scoped("badgeYear", ed.defaultBadgeYear, ed.setDefaultBadgeYear)
  const [second, setSecond] = scoped("badgeSecondGenre", ed.defaultBadgeSecondGenre, ed.setDefaultBadgeSecondGenre)
  const [short, setShort] = scoped("badgeGenreShort", ed.defaultBadgeGenreShort, ed.setDefaultBadgeGenreShort)
  const [skipAnimation, setSkipAnimation] = scoped("badgeSkipAnimationGenre", ed.defaultBadgeSkipAnimationGenre, ed.setDefaultBadgeSkipAnimationGenre)
  const [font] = scoped("badgeFont", ed.defaultBadgeFont, ed.setDefaultBadgeFont)
  const [freshScope] = scoped("posterFreshScope", ed.defaultPosterFreshScope, ed.setDefaultPosterFreshScope)
  const [custom] = scoped("customRatings", ed.defaultCustomRatings, ed.setDefaultCustomRatings)
  const [anchor, setAnchor] = scoped<BottomAnchor>("bottomAnchor", ed.defaultBottomAnchor ?? "auto", ed.setDefaultBottomAnchor)
  const [scale, setScale] = scoped("genreBadgeScale", ed.defaultGenreBadgeScale, ed.setDefaultGenreBadgeScale)
  const [x, setX] = scoped("genreBadgeOffsetX", ed.defaultGenreBadgeOffsetX, ed.setDefaultGenreBadgeOffsetX)
  const [y, setY] = scoped("genreBadgeOffsetY", ed.defaultGenreBadgeOffsetY, ed.setDefaultGenreBadgeOffsetY)
  const typeIcon = (isLandscape ? ed.defaultTypeIconLandscape : ed.defaultTypeIcon) === true
  const setTypeIcon = isLandscape ? ed.setDefaultTypeIconLandscape : ed.setDefaultTypeIcon

  if (flags.globalBadges === false) return <Notice role="note">{t("ui.settingsTurnOn")}</Notice>

  // The separate ratings at the bottom take the place of genre and year; the
  // notch ones keep them on their upper step.
  const bottom = isBottomActive(flags)
  const locked = bottom && notchMaterialOf(flags.separateRatingsStyle) === null
  const rowShown = isGenreStyleActive(flags)
  const standardTitles = [layout, layoutOthers].filter((l) => l === "standard").length
  const styled = rowShown && standardTitles > 0
  const placeable = rowShown || bottom || isCustomRatingsActive({ ...flags, customRatings: custom })
  const sampleGenre = t("ui.jwGenre_scf")
  const look = {
    genre: ed.defaultUppercaseBottom ? sampleGenre.toLocaleUpperCase() : sampleGenre,
    font,
    separator: ed.defaultGenreSeparator,
    starTone: ed.defaultGenreStarTone,
  }
  return (
    <div data-testid="genre-page">
      <div {...previewAttrs("genre", onPreviewFamilyChange)}>
        <Row label={t("ui.settingsShow")} hint={bottom ? t(locked ? "ui.separateRatingsBottomHint" : "ui.separateRatingsNotchHint") : undefined}>
          <Choices
            label={t("ui.settingsShow")}
            options={[
              { id: "genre", name: t("ui.badgeGenre"), active: genre, disabled: locked, onPick: () => setGenre(!genre) },
              { id: "rating", name: t("ui.badgeRating"), active: rating, onPick: () => setRating(!rating) },
              { id: "year", name: t("ui.badgeYear"), active: year, disabled: locked, onPick: () => setYear(!year) },
            ]}
          />
        </Row>
      </div>

      <div {...previewAttrs("genre", onPreviewFamilyChange)}>
        {standardTitles === 0 && <FixedStyleNote onOpenLayout={onOpenLayout} />}
        {styled && (
          <StyleGallery
            title={t("ui.preStyle")}
            value={style}
            options={BADGE_STYLES}
            groups={GENRE_STYLE_GROUPS}
            icon={(s) => <BadgePreview style={s} family="genre" />}
            draw={(s) => drawGenreStyle(s, look)}
            dock={(s) => (notchMaterialOf(s) !== null ? "bottom" : null)}
            onChange={(s) => setStyle(s as BadgeStyle)}
            note={standardTitles === 1 ? t("ui.settingsStyleStandardOnly") : undefined}
          />
        )}
        {placeable && !isOnlySceneLayouts(layout, layoutOthers) && (
          <PlacementGroup
            anchorLabel={t("ui.bottomAnchor")}
            anchor={standardAnchorsReachable(layout, freshScope, layoutOthers) ? anchor : undefined}
            onAnchor={setAnchor}
            sized={rowShown}
            scale={scale}
            onScale={setScale}
            x={x}
            y={y}
            onX={setX}
            onY={setY}
            shape={isLandscape ? "landscape" : "portrait"}
            onResetOne={(k) => {
              if (k === "scale") restore("genreBadgeScale", ed.setDefaultGenreBadgeScale, 100)
              else if (k === "x") restore("genreBadgeOffsetX", ed.setDefaultGenreBadgeOffsetX, 0)
              else restore("genreBadgeOffsetY", ed.setDefaultGenreBadgeOffsetY, 0)
            }}
            onReset={() => geometry.resetFamily("genre")}
            {...placed.props}
          />
        )}

        <Group title={t("ui.styleGroupText")}>
          <Row label={t("ui.badgeSecondGenre")} hint={t("ui.badgeSecondGenreHint")}>
            <Toggle value={second} onChange={setSecond} label={t("ui.badgeSecondGenre")} disabled={locked} />
          </Row>
          <Row label={t("ui.badgeGenreShort")} hint={t("ui.badgeGenreShortHint")}>
            <Toggle value={short} onChange={setShort} label={t("ui.badgeGenreShort")} disabled={locked} />
          </Row>
          <Row label={t("ui.badgeSkipAnimationGenre")} hint={t("ui.badgeSkipAnimationGenreHint")}>
            <Toggle value={skipAnimation} onChange={setSkipAnimation} label={t("ui.badgeSkipAnimationGenre")} disabled={locked} />
          </Row>
          <Row label={t("ui.typeIconLabel")} hint={t("ui.typeIconHint")}>
            <Toggle value={typeIcon} onChange={setTypeIcon} label={t("ui.typeIconLabel")} />
          </Row>
          <Row label={t("ui.uppercaseBottom")} hint={t("ui.uppercaseBottomHint")}>
            <Toggle value={ed.defaultUppercaseBottom} onChange={ed.setDefaultUppercaseBottom} label={t("ui.uppercaseBottom")} />
          </Row>
          {styled && (
            <>
              <Row label={t("ui.genreSeparator")} hint={t("ui.genreSeparatorHint")}>
                <Choices
                  label={t("ui.genreSeparator")}
                  options={GENRE_SEPARATORS.map((s) => ({
                    id: s,
                    name: SEPARATOR_KEYS[s] ? t(SEPARATOR_KEYS[s]) : genreSeparatorGlyph(s, undefined, 1).text,
                    active: ed.defaultGenreSeparator === s,
                    onPick: () => ed.setDefaultGenreSeparator(s),
                  }))}
                />
              </Row>
              <Row label={t("ui.genreStarTone")} hint={t("ui.genreStarToneHint")}>
                <Choices
                  label={t("ui.genreStarTone")}
                  options={GENRE_STAR_TONES.map((s) => ({
                    id: s,
                    name: t(STAR_KEYS[s]),
                    active: ed.defaultGenreStarTone === s,
                    onPick: () => ed.setDefaultGenreStarTone(s),
                  }))}
                />
              </Row>
            </>
          )}
          {!isLandscape && (
            // It moves the row only on a title without a label at the top.
            <div {...previewAttrs("position", onPreviewFamilyChange)}>
              <Row label={t("ui.genreTopWhenFree")} hint={t("ui.genreTopWhenFreeHint")}>
                <Toggle value={ed.defaultGenreTopWhenFree} onChange={ed.setDefaultGenreTopWhenFree} label={t("ui.genreTopWhenFree")} />
              </Row>
            </div>
          )}
        </Group>
      </div>
    </div>
  )
}
