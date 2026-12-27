"use client"

import { useState } from "react"
import { ArrowDown, ArrowUp, ChevronLeft, GripVertical } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { PreEffectsOptions } from "@/components/PreEffectsOptions"
import { legacyExtraStyleForRank } from "@/components/RankingAppearanceSelector"
import { Toggle } from "@/components/Toggle"
import { BadgePreview } from "@/components/ui/BadgeStyleSelector"
import { standardAnchorsReachable, type ExtraBadgeAnchor } from "@/lib/badge-anchor"
import { moveSashItem, SASH_BUCKETS, type SashBucket } from "@/lib/badge-priority"
import { EXTRA_STYLE_GROUPS } from "@/lib/badge-style-groups"
import { notchMaterialOf, type AwardBadgeMode, type BadgeFont, type ExtraBadgeStyle } from "@/lib/badge-styles"
import { buildHouseExtraSvg } from "@/lib/badge-svg/house"
import { effectivePosterLayout } from "@/lib/poster-layout-resolve"
import { isSceneLayout } from "@/lib/types"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { extraOptions } from "@/components/settings/badge-defaults/extra-style-options"
import { useTopBadges } from "@/components/settings/badge-defaults/useTopBadges"
import { isExtraStyleActive } from "@/components/settings/SettingsElementAvailability"
import { PlacementGroup } from "@/components/settings/PlacementGroup"
import { Choices, Group, IconButton, LINK_BUTTON, Notice, Row, SOFT_BUTTON } from "@/components/settings/SettingsRows"
import {
  FixedStyleNote,
  previewAttrs,
  SAMPLE_ACCENT,
  STRIP,
  StyleGallery,
  type StyleDrawing,
} from "@/components/settings/StyleGallery"
import { TagsNetworksSection } from "@/components/settings/TagsNetworksSection"
import { usePaintedPlacement, type PaintedPart } from "@/components/settings/usePaintedPlacement"
import {
  useShapeBadgeDefaults,
  useShapeBadgeGeometryDefaults,
  type BadgeShapeTarget,
} from "@/components/settings/useShapeDefaults"

/** Sample label in one style, from the builder of the real poster. */
export function drawExtraStyle(style: string, label: string, font: BadgeFont): StyleDrawing {
  return buildHouseExtraSvg({ label, pw: STRIP, style: style as ExtraBadgeStyle, accentColor: SAMPLE_ACCENT, font })
}

/** Value shown under the name of the part: the kinds in use, in order. */
export function useLabelsSummary(shape: BadgeShapeTarget): string {
  const { t } = useT()
  const { extraMasterVisible, sashOrder } = useTopBadges(shape, true)
  if (!extraMasterVisible) return t("ui.settingsOff")
  const names = sashOrder.filter((b) => b !== "rank").map((b) => t(`ui.sash_${b}`)).join(", ")
  return names.charAt(0) + names.slice(1).toLocaleLowerCase()
}

/** Switch of the whole part, next to the title of the page. */
export function LabelsSwitch({ shape }: { shape: BadgeShapeTarget }) {
  const { t } = useT()
  const { extraMasterVisible, setExtraMaster } = useTopBadges(shape, true)
  return <Toggle value={extraMasterVisible} onChange={setExtraMaster} label={t("ui.badgeExtraToggle")} />
}

/** What may show at the top of the poster: the first one that applies wins. */
function PriorityList({ shape }: { shape: BadgeShapeTarget }) {
  const { t } = useT()
  const { sashOrder, setSashOrder, toggleBucket } = useTopBadges(shape, true)
  const [dragged, setDragged] = useState<SashBucket | null>(null)
  const examples: Record<SashBucket, string> = {
    upcoming: [t("ui.sash_upcoming"), t("badge.inTheaters")].join(", "),
    rank: `#3 ${t("badge.today")}`,
    new: [t("badge.newMovie"), t("badge.newSeason"), t("ui.tagNextEpisode")].join(", "),
    award: [t("ui.tagAward"), t("ui.tagNomination"), t("badge.absoluteCinema")].join(", "),
    extra: [t("badge.trueStory"), t("ui.tagDirector"), t("badge.seriesEnded")].join(", "),
  }
  const last = sashOrder.length - 1
  return [...sashOrder, ...SASH_BUCKETS.filter((b) => !sashOrder.includes(b))].map((b) => {
    const at = sashOrder.indexOf(b)
    const on = at >= 0
    const name = t(`ui.sash_${b}`)
    const move = (to: number) => setSashOrder(moveSashItem(sashOrder, b, to))
    return (
      <div
        key={b}
        data-testid={`label-kind-${b}`}
        draggable={on}
        onDragStart={() => setDragged(b)}
        onDragEnd={() => setDragged(null)}
        onDragOver={on && dragged ? (e) => e.preventDefault() : undefined}
        onDrop={on && dragged ? (e) => {
          e.preventDefault()
          setSashOrder(moveSashItem(sashOrder, dragged, at))
          setDragged(null)
        } : undefined}
        className={dragged === b ? "opacity-40" : ""}
      >
        <Row
          label={name}
          hint={examples[b]}
          media={<>
            <button
              type="button"
              disabled={!on}
              title={t("ui.dragOne")}
              aria-label={`${name}: ${t("ui.dragOne")}`}
              onKeyDown={(e) => {
                if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
                e.preventDefault()
                move(at + (e.key === "ArrowUp" ? -1 : 1))
              }}
              className="-ms-1.5 cursor-grab rounded-md p-1.5 text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-accent-orange active:cursor-grabbing disabled:cursor-default disabled:opacity-30 pointer-coarse:hidden"
            >
              <GripVertical className="h-4 w-4" aria-hidden="true" />
            </button>
            {/* A finger cannot drag inside a page that scrolls: arrows instead. */}
            <span className="hidden -ms-2.5 pointer-coarse:flex">
              <IconButton label={`${name}: ${t("ui.moveUp")}`} disabled={at <= 0} onClick={() => move(at - 1)}><ArrowUp /></IconButton>
              <IconButton label={`${name}: ${t("ui.moveDown")}`} disabled={!on || at === last} onClick={() => move(at + 1)}><ArrowDown /></IconButton>
            </span>
          </>}
        >
          <Toggle value={on} onChange={(v) => toggleBucket(b, v)} label={name} />
        </Row>
      </div>
    )
  })
}

export function LabelsPage({ shape, onPreviewFamilyChange, onOpenLayout, painted }: {
  shape: BadgeShapeTarget
  onPreviewFamilyChange?: (family: DefaultsPreviewFamily) => void
  onOpenLayout: () => void
  painted?: PaintedPart
}) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { isLandscape, scoped, restore } = useShapeBadgeDefaults(shape)
  const geometry = useShapeBadgeGeometryDefaults(isLandscape ? "landscape" : "poster")
  const placed = usePaintedPlacement("extra", shape, painted)
  const { extraMasterVisible, rankingBadges, sashOrder, rankingBadgeStyle, extraBadgeStyle, setExtraBadgeStyle } = useTopBadges(shape, true)
  const [oneByOne, setOneByOne] = useState(false)
  const [preRelease, setPreRelease] = scoped("preRelease", ed.defaultPreRelease, ed.setDefaultPreRelease)
  const [award, setAward] = scoped<AwardBadgeMode>("awardBadgeStyle", ed.defaultAwardBadgeStyle, ed.setDefaultAwardBadgeStyle)
  const [globalBadges] = scoped("globalBadges", ed.defaultGlobalBadges, ed.setDefaultGlobalBadges)
  const [layout] = scoped("posterLayout", ed.defaultPosterLayout, ed.setDefaultPosterLayout)
  const [layoutOthers] = scoped("posterLayoutOthers", ed.defaultPosterLayoutOthers, ed.setDefaultPosterLayoutOthers)
  const [freshScope] = scoped("posterFreshScope", ed.defaultPosterFreshScope, ed.setDefaultPosterFreshScope)
  const [font] = scoped("badgeFont", ed.defaultBadgeFont, ed.setDefaultBadgeFont)
  const [anchor, setAnchor] = scoped<ExtraBadgeAnchor>("extraBadgeAnchor", ed.defaultExtraBadgeAnchor ?? "auto", ed.setDefaultExtraBadgeAnchor)
  // Without a value of their own, the labels follow the place and size of the ranking.
  const land = isLandscape ? ed.landscape : undefined
  const [scale, setScale] = scoped<number>("extraBadgeScale", ed.defaultExtraBadgeScale ?? land?.topBadgeScale ?? ed.defaultTopBadgeScale, ed.setDefaultExtraBadgeScale)
  const [x, setX] = scoped<number>("extraBadgeOffsetX", ed.defaultExtraBadgeOffsetX ?? land?.topBadgeOffsetX ?? ed.defaultTopBadgeOffsetX, ed.setDefaultExtraBadgeOffsetX)
  const [y, setY] = scoped<number>("extraBadgeOffsetY", ed.defaultExtraBadgeOffsetY ?? land?.topBadgeOffsetY ?? ed.defaultTopBadgeOffsetY, ed.setDefaultExtraBadgeOffsetY)

  if (oneByOne) {
    return (
      <div data-testid="labels-one-by-one">
        <button type="button" onClick={() => setOneByOne(false)} className={`${LINK_BUTTON} -ms-1.5 mb-2 flex items-center gap-1`}>
          <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          {t("ui.back")}
        </button>
        <TagsNetworksSection part="tags" />
      </div>
    )
  }

  const shown = isExtraStyleActive({ rankingBadges, sashOrder, preRelease })
  // A label is only on titles outside the rankings: their layout decides.
  const paintedLayout = effectivePosterLayout(layout, freshScope, layoutOthers, null)
  const styled = paintedLayout === "standard"
  const follows = extraBadgeStyle == null || extraBadgeStyle === "follow-rank"
  const style = follows ? legacyExtraStyleForRank(rankingBadgeStyle) : extraBadgeStyle
  const inherits = ed.landscape.extraBadgeStyle == null
  const off = (ed.defaultDisabledContentTags ?? []).length
  const awards: ReadonlyArray<{ id: AwardBadgeMode; name: string }> = [
    { id: "badge", name: t("ui.awardModeBadge") },
    { id: "logo", name: t("ui.awardModeLogo") },
    { id: "logo-bare", name: `${t("ui.awardModeLogo")}, ${t("ui.awardLogoBare").toLocaleLowerCase()}` },
    { id: "laurel", name: t("ui.awardModeLaurel") },
  ]
  return (
    <div data-testid="labels-page">
      {extraMasterVisible ? (
        <div {...previewAttrs("info", onPreviewFamilyChange)}>
          <Group title={t("ui.settingsWhichLabels")} note={t("ui.singleBadgeHint")}>
            <PriorityList shape={shape} />
            <Row label={t("ui.tagExclusionsTitle")} hint={off > 0 ? t("ui.settingsTagsOff", { n: off }) : t("ui.settingsTagsAllOn")}>
              <button
                type="button"
                className={SOFT_BUTTON}
                onClick={(e) => {
                  e.currentTarget.closest('[data-testid="settings-body"]')?.scrollTo?.(0, 0)
                  setOneByOne(true)
                }}
              >
                {t("ui.settingsOneByOne")}
              </button>
            </Row>
          </Group>
        </div>
      ) : <Notice role="note">{t("ui.settingsTurnOn")}</Notice>}

      {shown && (
        <div {...previewAttrs("extra", onPreviewFamilyChange)}>
          {!styled ? <FixedStyleNote onOpenLayout={onOpenLayout} /> : (
            <StyleGallery
              title={t("ui.preStyle")}
              value={style}
              options={extraOptions}
              groups={EXTRA_STYLE_GROUPS}
              icon={(s) => <BadgePreview style={s} family="genre" />}
              draw={(s) => drawExtraStyle(s, t("badge.newMovie"), font)}
              dock={(s) => (s === "default" || s === "colored" || notchMaterialOf(s) !== null ? "top" : null)}
              onChange={(s) => setExtraBadgeStyle(s as ExtraBadgeStyle)}
            />
          )}
          {styled && isLandscape && (
            <div className="mt-3 max-w-[660px]">
              <Row label={t("ui.settingsSameStyleAs")}>
                <Choices
                  label={t("ui.settingsSameStyleAs")}
                  options={[
                    { id: "rank", name: t("ui.rankFamily"), active: extraBadgeStyle === "follow-rank" && !inherits, onPick: () => setExtraBadgeStyle("follow-rank" as ExtraBadgeStyle) },
                    { id: "portrait", name: t("ui.posterShapePortrait"), active: inherits, onPick: () => ed.setLandscape({ extraBadgeStyle: undefined }) },
                  ]}
                />
              </Row>
            </div>
          )}
          {!isSceneLayout(paintedLayout) && (
            <PlacementGroup
              anchorLabel={t("ui.extraBadgeAnchor")}
              anchor={globalBadges !== false && standardAnchorsReachable(layout, freshScope, layoutOthers) ? anchor : undefined}
              onAnchor={(a) => {
                setAnchor(a)
                setX(0)
                setY(0)
              }}
              sized
              scale={scale}
              onScale={setScale}
              x={x}
              y={y}
              onX={setX}
              onY={setY}
              shape={isLandscape ? "landscape" : "portrait"}
              onResetOne={(k) => {
                if (k === "scale") restore("extraBadgeScale", ed.setDefaultExtraBadgeScale, null)
                else if (k === "x") restore("extraBadgeOffsetX", ed.setDefaultExtraBadgeOffsetX, null)
                else restore("extraBadgeOffsetY", ed.setDefaultExtraBadgeOffsetY, null)
              }}
              onReset={() => geometry.resetFamily("extra")}
              {...placed.props}
            />
          )}
        </div>
      )}

      {extraMasterVisible && sashOrder.includes("award") && (
        <div {...previewAttrs("award", onPreviewFamilyChange)} className="mt-7">
          <Group title={t("ui.awardBadgeStyle")}>
            {isSceneLayout(paintedLayout) ? <FixedStyleNote onOpenLayout={onOpenLayout} /> : (
              <Row label={t("ui.settingsAwardAs")} below={
                <Choices label={t("ui.settingsAwardAs")} options={awards.map((a) => ({ ...a, active: award === a.id, onPick: () => setAward(a.id) }))} />
              } />
            )}
          </Group>
        </div>
      )}

      <div {...previewAttrs("pre", onPreviewFamilyChange)} className="mt-7">
        <Group title={t("badge.comingSoon")}>
          <Row
            label={t("ui.preRelease")}
            hint={t("ui.preReleaseHint")}
          >
            <Toggle value={preRelease} onChange={setPreRelease} label={t("ui.preRelease")} />
          </Row>
          {preRelease && <PreEffectsOptions value={ed.defaultPreEffects} onChange={ed.setDefaultPreEffects} t={t} />}
        </Group>
      </div>
    </div>
  )
}
