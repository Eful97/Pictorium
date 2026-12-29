"use client"

import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { standardAnchorsReachable } from "@/lib/badge-anchor"
import {
  SEPARATE_BADGE_SCALE_UI_MAX,
  SEPARATE_BADGE_SCALE_UI_MIN,
  SEPARATE_BOTTOM_COLORS,
  getSeparateBadgeDefaultScale,
  getSeparateRatingsStyleForShape,
  separateBadgeScaleToUI,
  uiToSeparateBadgeScale,
} from "@/lib/badge-styles"
import { formatRating } from "@/lib/custom-rating/formatter"
import { isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { UI_RATING_SOURCES } from "@/lib/rating-weights"
import { RatingSourceActions, SeparateSideRow, SeparateStyleGallery, sideOf } from "@/components/settings/BadgeGalleries"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { RatingSourceList, RatingsShownRow, ResetOrderButton } from "@/components/settings/RatingSourceList"
import { Choices, Group, Row, SecretField, SOFT_BUTTON } from "@/components/settings/SettingsRows"
import { SingleBadges } from "@/components/settings/SingleBadges"
import { FixedStyleNote, previewAttrs } from "@/components/settings/StyleGallery"
import { useCustomRatingTest } from "@/components/settings/useCustomRatingTest"
import type { PreviewTarget } from "@/components/settings/useNetworkFollow"
import { usePaintedPlacement, type PaintedPart } from "@/components/settings/usePaintedPlacement"
import { useShapeBadgeDefaults, useShapeBadgeGeometryDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"

const COLOR_KEYS = { auto: "ui.sepColorAuto", white: "ui.sepColorWhite", black: "ui.sepColorBlack" } as const

function useRatingsValues(shape: BadgeShapeTarget) {
  const ed = usePosterEditor()
  const { isLandscape, scoped, restore } = useShapeBadgeDefaults(shape)
  const [badgesOn, setBadgesOn] = scoped("globalBadges", ed.defaultGlobalBadges, ed.setDefaultGlobalBadges)
  const [rating, setRating] = scoped("badgeRating", ed.defaultBadgeRating, ed.setDefaultBadgeRating)
  const [separate, setSeparate] = scoped("separateRatings", ed.defaultSeparateRatings, ed.setDefaultSeparateRatings)
  const [saved, setStyle] = scoped("separateRatingsStyle", ed.defaultSeparateRatingsStyle, ed.setDefaultSeparateRatingsStyle)
  return {
    ed,
    isLandscape,
    scoped,
    restore,
    setStyle,
    // The horizontal poster has no full-width bar: it shows the pills.
    style: getSeparateRatingsStyleForShape(saved, isLandscape ? "landscape" : "poster") as string,
    shown: badgesOn !== false && rating,
    on: badgesOn !== false && rating && separate,
    sources: ed.defaultRatingSources ?? ["imdb", "tmdb"],
    // The separate ratings are the vote shown another way: they need both.
    turn: (on: boolean) => {
      setSeparate(on)
      if (on && !rating) setRating(true)
      if (on && badgesOn === false) setBadgesOn(true)
    },
  }
}

/** Value shown under the name of the part. */
export function useRatingsSummary(shape: BadgeShapeTarget): string {
  const { t } = useT()
  const { shown, on, sources } = useRatingsValues(shape)
  // The vote itself is hidden (Genre page): nothing of this part is on the poster.
  if (!shown) return t("ui.settingsOff")
  if (sources.length > 1) return t(on ? "ui.settingsRatingSplit" : "ui.settingsRatingAverage", { n: sources.length })
  const only = UI_RATING_SOURCES.find((s) => s.id === sources[0])
  const name = only ? t(only.labelKey) : ""
  return on ? `${t("ui.separateRatings")}, ${name}` : name
}

/** The user's own ratings site: on or off, its address, a test. */
function CustomRatings({ shape, dirty }: { shape: BadgeShapeTarget; dirty: boolean }) {
  const { t } = useT()
  const { ed, scoped } = useRatingsValues(shape)
  const [on, setOn] = scoped("customRatings", ed.defaultCustomRatings, ed.setDefaultCustomRatings)
  const { busy, result, run, errorLabel } = useCustomRatingTest({ blocked: dirty })
  return (
    <Row
      label={t("ui.customRatings")}
      hint={t("ui.customRatingsHint")}
      below={on && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <SecretField
              type="url"
              aria-label={t("ui.customRatingEndpoint")}
              value={ed.defaultCustomRatingEndpoint ?? ""}
              onChange={(e) => ed.setDefaultCustomRatingEndpoint(e.target.value)}
              placeholder="https://example.com/ratings/{imdbId}"
              maxLength={500}
              className="flex-1 basis-60"
            />
            <button type="button" className={SOFT_BUTTON} disabled={busy || dirty} onClick={run}>
              {t(busy ? "ui.customRatingTesting" : "ui.customRatingTest")}
            </button>
          </div>
          <p className="text-[13px] leading-snug text-muted">{t(dirty ? "ui.customRatingSaveFirstHint" : "ui.customRatingKeyHint")}</p>
          {result && (
            <div role="status" className="rounded-xl bg-surface2 px-4 py-3 text-[13px]">
              <p className={`font-semibold ${result.ok ? "text-foreground" : "text-danger"}`}>
                {result.ok ? t("ui.customRatingTestOk") : errorLabel(result.error)} ({result.status ? `${result.status}, ` : ""}{result.ms} ms)
              </p>
              {result.ok && result.ratings?.map((r) => (
                <p key={r.id} className="mt-1 flex justify-between gap-3">
                  <span className="line-clamp-2 min-w-0 leading-snug wrap-anywhere">{r.name}</span>
                  <span className="shrink-0 tabular-nums">{formatRating(r.value, r.format as "decimal" | "percent")}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    >
      <Toggle value={on} onChange={setOn} label={t("ui.customRatings")} />
    </Row>
  )
}

export function RatingsPage({ shape, demoMedia, previewFamily, onPreviewFamilyChange, onOpenLayout, dirty, painted }: {
  shape: BadgeShapeTarget
  demoMedia?: PreviewTarget["demoMedia"]
  previewFamily?: DefaultsPreviewFamily | null
  onPreviewFamilyChange?: (family: DefaultsPreviewFamily) => void
  onOpenLayout: () => void
  /** Unsaved changes: the provider test runs on the saved address. */
  dirty: boolean
  painted?: PaintedPart
}) {
  const { t } = useT()
  const { ed, isLandscape, scoped, restore, on, turn, style, setStyle, sources } = useRatingsValues(shape)
  const geometry = useShapeBadgeGeometryDefaults(isLandscape ? "landscape" : "poster")
  const placed = usePaintedPlacement("separate", shape, painted)
  const [layout] = scoped("posterLayout", ed.defaultPosterLayout, ed.setDefaultPosterLayout)
  const [layoutOthers] = scoped("posterLayoutOthers", ed.defaultPosterLayoutOthers, ed.setDefaultPosterLayoutOthers)
  const [freshScope] = scoped("posterFreshScope", ed.defaultPosterFreshScope, ed.setDefaultPosterFreshScope)
  const [anchor, setAnchor] = scoped("separateAnchor", ed.defaultSeparateAnchor ?? "auto", ed.setDefaultSeparateAnchor)
  const [scale, setScale] = scoped("separateBadgeScale", ed.defaultSeparateBadgeScale, ed.setDefaultSeparateBadgeScale)
  const [x, setX] = scoped("separateBadgeOffsetX", ed.defaultSeparateBadgeOffsetX, ed.setDefaultSeparateBadgeOffsetX)
  const [y, setY] = scoped("separateBadgeOffsetY", ed.defaultSeparateBadgeOffsetY, ed.setDefaultSeparateBadgeOffsetY)
  const side = sideOf(style)
  const styled = !isOnlySceneLayouts(layout, layoutOthers)

  return (
    <div data-testid="ratings-page" {...previewAttrs("ratings", onPreviewFamilyChange)}>
      <Group
        title={t("ui.ratingSources")}
        note={t(on ? "ui.ratingPriorityHint" : "ui.ratingSourcesHint")}
        action={(
          <span className="flex flex-wrap justify-end gap-x-4">
            {on && <ResetOrderButton sources={sources} onChange={ed.setDefaultRatingSources} />}
            <RatingSourceActions sources={sources} onChange={ed.setDefaultRatingSources} />
          </span>
        )}
      >
        <RatingSourceList sources={sources} onChange={ed.setDefaultRatingSources} ordered={on} max={ed.defaultSeparateRatingsMax} />
      </Group>

      <Group>
        <Row label={t("ui.separateRatings")} hint={t("ui.settingsRatingSplitHint")}>
          <Toggle value={on} onChange={turn} label={t("ui.separateRatings")} />
        </Row>
        {on && styled && <SeparateSideRow style={style} onChange={setStyle} />}
      </Group>
      {on && !styled && <FixedStyleNote onOpenLayout={onOpenLayout} />}
      {on && styled && (
        <SeparateStyleGallery
          style={style}
          isLandscape={isLandscape}
          onChange={setStyle}
          note={isLandscape && side === "bottom" ? t("ui.separateRatingsBarLandscapeHint") : undefined}
        />
      )}

      <div className="mt-7">
        <Group title={t("ui.settingsVotes")}>
          {on && styled && (style === "bottom-bar" || style === "bottom-pills") && (
            <Row label={t("ui.sepColor")}>
              <Choices
                label={t("ui.sepColor")}
                options={SEPARATE_BOTTOM_COLORS.map((c) => ({
                  id: c,
                  name: t(COLOR_KEYS[c]),
                  active: ed.defaultSepColor === c,
                  onPick: () => ed.setDefaultSepColor(c),
                }))}
              />
            </Row>
          )}
          {on && <RatingsShownRow value={ed.defaultSeparateRatingsMax} onChange={ed.setDefaultSeparateRatingsMax} />}
          {on && (
            <Row label={t("ui.separateNativeScale")} hint={t("ui.separateNativeScaleHint")}>
              <Toggle value={ed.defaultSeparateNativeScale} onChange={ed.setDefaultSeparateNativeScale} label={t("ui.separateNativeScale")} />
            </Row>
          )}
          <Row label={t("ui.showVoteCounts")} hint={t("ui.showVoteCountsHint")}>
            <Toggle value={ed.defaultShowVoteCounts} onChange={ed.setDefaultShowVoteCounts} label={t("ui.showVoteCounts")} />
          </Row>
          <CustomRatings shape={shape} dirty={dirty} />
        </Group>
      </div>

      {on && styled && (
        <div className="mt-7">
          <PlacementGroup
            anchorLabel={t("ui.separateAnchor")}
            anchor={side === "column" && standardAnchorsReachable(layout, freshScope, layoutOthers) ? anchor : undefined}
            onAnchor={(v) => setAnchor(v as typeof anchor)}
            autoOnly
            sized
            scale={separateBadgeScaleToUI(scale)}
            scaleRange={[SEPARATE_BADGE_SCALE_UI_MIN, SEPARATE_BADGE_SCALE_UI_MAX]}
            onScale={(v) => setScale(uiToSeparateBadgeScale(v))}
            x={x}
            y={y}
            onX={setX}
            onY={setY}
            lockedX={!isLandscape && (style === "bottom-bar" || style === "bottom-verdict") ? t("ui.separateRatingsBarXDisabledHint") : undefined}
            shape={isLandscape ? "landscape" : "portrait"}
            onResetOne={(k) => {
              if (k === "scale") restore("separateBadgeScale", ed.setDefaultSeparateBadgeScale, getSeparateBadgeDefaultScale(ed.defaultSeparateRatingsStyle))
              else if (k === "x") restore("separateBadgeOffsetX", ed.setDefaultSeparateBadgeOffsetX, 0)
              else restore("separateBadgeOffsetY", ed.setDefaultSeparateBadgeOffsetY, 0)
            }}
            onReset={() => geometry.resetFamily("separate")}
            {...placed.props}
          >
            <SingleBadges family="separate" target={{ previewShape: shape, demoMedia, previewFamily }} />
          </PlacementGroup>
        </div>
      )}
    </div>
  )
}
