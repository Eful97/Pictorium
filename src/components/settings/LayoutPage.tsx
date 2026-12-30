"use client"

import { useEffect, useState } from "react"
import { ChevronRight } from "lucide-react"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { CARD_SKINS, LAYOUT_CHOICES, MANIFESTO_TONES, LayoutMini, SKIN_BG, SKIN_LABELS, layoutChoiceOf, layoutLabelKey } from "@/components/PosterLayoutPicker"
import { Toggle } from "@/components/Toggle"
import { BADGE_FONT_NAMES } from "@/components/ui/BadgeFontSelector"
import { BADGE_FONTS } from "@/lib/badge-styles"
import { consumeSettingsStyle } from "@/lib/settings-request"
import { isCardSkin, type CardSkin } from "@/lib/card-layout-skins"
import { isAnySceneLayout, isOnlySceneLayouts } from "@/lib/poster-layout-resolve"
import type { DefaultsPreviewFamily } from "@/lib/poster-url"
import { useLayoutChoice } from "@/components/settings/badge-defaults/useLayoutChoice"
import { Choices, Group, LINK_BUTTON, Row } from "@/components/settings/SettingsRows"
import { TILE, TILE_FACE, tileRing, tileText } from "@/components/settings/StyleGallery"
import { useShapeBadgeDefaults, useShapeBadgeGeometryDefaults, type BadgeShapeTarget } from "@/components/settings/useShapeDefaults"

/** Kinds of sample the poster shows without a rank. */
const UNRANKED: readonly string[] = ["extra", "info", "pre", "position"]

/** Value shown under the name of the part. */
export function useLayoutSummary(shape: BadgeShapeTarget): string {
  const { t } = useT()
  const { layout, others } = useLayoutChoice(shape)
  const names = [t(layoutLabelKey(layout)), t(layoutLabelKey(others))]
  return [...new Set(names)].join(", ")
}

export function LayoutPage({ shape, previewFamily, onPreviewFamilyChange }: {
  shape: BadgeShapeTarget
  previewFamily?: DefaultsPreviewFamily | null
  onPreviewFamilyChange: (family: DefaultsPreviewFamily) => void
}) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { isLandscape, scoped } = useShapeBadgeDefaults(shape)
  const geometry = useShapeBadgeGeometryDefaults("poster")
  const { layout, others, setLayouts } = useLayoutChoice(shape)
  const [font, setFont] = scoped("badgeFont", ed.defaultBadgeFont, ed.setDefaultBadgeFont)
  const [overflow, setOverflow] = scoped("badgeOverflow", ed.defaultBadgeOverflow, ed.setDefaultBadgeOverflow)
  const [lastSkin, setLastSkin] = useState<CardSkin>("provider-glass")
  const [, setRankStyle] = scoped("rankingBadgeStyle", ed.defaultRankingBadgeStyle, ed.setDefaultRankingBadgeStyle)
  const [, setBadgeStyle] = scoped("badgeStyle", ed.defaultBadgeStyle, ed.setDefaultBadgeStyle)
  // "Use this style" from the home: staged once, saved only by the panel's Save.
  useEffect(() => {
    const style = consumeSettingsStyle()
    if (!style) return
    setLayouts({ layout: style.layout, others: style.layout })
    if (style.layout !== "standard") return
    setRankStyle(style.rs)
    setBadgeStyle(style.bs)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount only
  }, [])
  const skin = isCardSkin(layout) ? layout : lastSkin

  // One grid for two choices: it follows the switch under the poster.
  const ranked = !UNRANKED.includes(previewFamily ?? "")
  const current = layoutChoiceOf(ranked ? layout : others)
  const shown = ranked ? layout : others
  const light = shown === "manifesto-light"
  const apply = (next: typeof others) => setLayouts(ranked ? { layout: next, others } : { layout, others: next })
  const show = (next: "ranked" | "others") => onPreviewFamilyChange(next === "ranked" ? "rank" : "extra")
  const pickSkin = (s: CardSkin) => {
    setLastSkin(s)
    setLayouts({ layout: s, others })
  }
  const pick = (choice: (typeof LAYOUT_CHOICES)[number]) => {
    if (choice === "card") pickSkin(skin)
    else apply(choice === "manifesto" && light ? "manifesto-light" : choice)
  }
  const onlyScenes = isOnlySceneLayouts(layout, others)
  const heading = t(ranked ? "ui.settingsRanked" : "ui.settingsUnranked")

  return (
    <div data-testid="layout-page">
      <Group title={heading}>
        <div role="group" aria-label={heading} data-testid="layout-grid" className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-3 pb-4 pt-1 md:grid-cols-6">
          {LAYOUT_CHOICES.filter((c) => ranked || c !== "card").map((c) => (
            <button key={c} type="button" data-testid={`layout-option-${c}`} aria-pressed={current === c} onClick={() => pick(c)} className={`${TILE} ${tileText(current === c)} !text-center`}>
              <span aria-hidden="true" dir="ltr" className={`${TILE_FACE} items-center bg-surface2 py-2.5 ${tileRing(current === c)}`}>
                <LayoutMini choice={c} skin={skin} light={light} className="h-[84px] w-14" />
              </span>
              <span className="line-clamp-2 leading-snug wrap-anywhere">{t(layoutLabelKey(c === "card" ? skin : c))}</span>
            </button>
          ))}
        </div>
        {current === "card" && (
          <Row label={t("ui.settingsCardColor")}>
            <Choices
              label={t("ui.settingsCardColor")}
              options={CARD_SKINS.map((s) => ({
                id: s,
                name: (
                  <span className="inline-flex items-center gap-2">
                    <span aria-hidden="true" className="h-3.5 w-3.5 rounded border border-current/30" style={{ background: SKIN_BG[s] }} />
                    {t(SKIN_LABELS[s])}
                  </span>
                ),
                active: skin === s,
                onPick: () => pickSkin(s),
              }))}
            />
          </Row>
        )}
        {current === "manifesto" && (
          <Row label={t(layoutLabelKey("manifesto"))}>
            <Choices
              label={t(layoutLabelKey("manifesto"))}
              options={MANIFESTO_TONES.map((tone) => ({
                id: tone.id,
                name: (
                  <span className="inline-flex items-center gap-2">
                    <span aria-hidden="true" className="h-3.5 w-3.5 rounded border border-current/30" style={{ background: tone.bg }} />
                    {t(tone.labelKey)}
                  </span>
                ),
                active: shown === tone.id,
                onPick: () => apply(tone.id),
              }))}
            />
          </Row>
        )}
        {isAnySceneLayout(layout, others) && (
          <p className="py-3 text-[13px] leading-relaxed text-muted" data-testid="layout-fixed-hint">
            {t(onlyScenes ? "ui.layoutFixedAll" : "ui.layoutFixedSome")}
          </p>
        )}
        <Row label={t(ranked ? "ui.settingsUnranked" : "ui.settingsRanked")}>
          <button type="button" data-testid="layout-other-titles" className={LINK_BUTTON} onClick={() => show(ranked ? "others" : "ranked")}>
            {t(layoutLabelKey(ranked ? others : layout))}
            <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          </button>
        </Row>
        <Row label={t("ui.posterShape")} hint={t("ui.settingsShapeHint")}>
          <Choices
            label={t("ui.posterShape")}
            options={(["poster", "landscape"] as const).map((s) => ({
              id: s,
              name: t(s === "poster" ? "ui.posterShapePortrait" : "ui.posterShapeLandscape"),
              active: (ed.defaultPosterShape === "landscape") === (s === "landscape"),
              onPick: () => ed.setDefaultPosterShape(s),
            }))}
          />
        </Row>
      </Group>

      <Group title={t("ui.settingsBadgeRules")}>
        {!onlyScenes && (
          <Row label={t("ui.badgeFont")}>
            <Choices
              label={t("ui.badgeFont")}
              options={BADGE_FONTS.map((f) => ({
                id: f,
                name: <span style={{ fontFamily: `'Poster ${BADGE_FONT_NAMES[f]}', sans-serif` }}>{BADGE_FONT_NAMES[f]}</span>,
                active: font === f,
                onPick: () => setFont(f),
              }))}
            />
          </Row>
        )}
        <Row label={t("ui.uppercaseTop")} hint={t("ui.uppercaseTopHint")}>
          <Toggle value={ed.defaultUppercaseTop} onChange={ed.setDefaultUppercaseTop} label={t("ui.uppercaseTop")} />
        </Row>
        {!onlyScenes && (
          <Row label={t("ui.badgeOverflow")} hint={t("ui.badgeOverflowHint")}>
            <Choices
              label={t("ui.badgeOverflow")}
              options={(["move", "hide"] as const).map((v) => ({
                id: v,
                name: t(v === "move" ? "ui.badgeOverflowMove" : "ui.badgeOverflowHide"),
                active: overflow === v,
                onPick: () => setOverflow(v),
              }))}
            />
          </Row>
        )}
        <Row
          label={`${t("ui.reset")}: ${t(isLandscape ? "ui.posterShapeLandscape" : "ui.posterShapePortrait").toLocaleLowerCase()}`}
          hint={t(isLandscape ? "ui.settingsResetLandscapeHint" : "ui.settingsResetPortraitHint")}
        >
          <button type="button" data-testid="layout-reset-shape" className={LINK_BUTTON} onClick={() => (isLandscape ? ed.resetLandscape() : geometry.resetAllPortrait())}>
            {t("ui.reset")}
          </button>
        </Row>
      </Group>
    </div>
  )
}
