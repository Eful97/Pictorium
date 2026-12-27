"use client"

import { ChevronRight, Sparkles } from "lucide-react"
import { PosterLayoutPicker } from "@/components/PosterLayoutPicker"
import { Choices, Row } from "@/components/settings/SettingsRows"
import { usePerTitleLayout } from "@/components/usePerTitleLayout"
import { BADGE_FONT_NAMES } from "@/components/ui/BadgeFontSelector"
import { BADGE_FONTS } from "@/lib/badge-styles"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { useT } from "@/lib/contexts/TranslationContext"

const FRAMES = [
  { id: null, labelKey: "ui.seasonalFrameAutomatic" },
  { id: "none", labelKey: "ui.seasonalFrameNone" },
  { id: "halloween", labelKey: "ui.seasonalFrameHalloween" },
  { id: "christmas", labelKey: "ui.seasonalFrameChristmas" },
] as const

/** Layout page of the title editor. */
export function LayoutTool({ onPresets, focusPresets }: {
  onPresets: () => void
  /** Coming back from the presets: the keyboard returns to the row that opened them. */
  focusPresets: boolean
}) {
  const { t } = useT()
  const ed = usePosterEditor()
  const { setLayouts, stylable } = usePerTitleLayout()

  return (
    <>
      <p className="ed-note">{t("ui.perTitleScopeNote")}</p>
      <button type="button" className="ed-row" data-testid="editor-presets-open" autoFocus={focusPresets} onClick={onPresets}>
        <Sparkles aria-hidden="true" />
        <span>{t("ui.settingsTabPreset")}</span>
        <ChevronRight aria-hidden="true" className="rtl:rotate-180" />
      </button>
      <PosterLayoutPicker perTitle large layout={ed.posterLayout} others={ed.posterLayoutOthers} onChange={setLayouts} />
      <div className="divide-y divide-border">
        {stylable && (
          <Row label={t("ui.badgeFont")}>
            <Choices
              label={t("ui.badgeFont")}
              options={BADGE_FONTS.map((f) => ({
                id: f,
                name: <span style={{ fontFamily: `'Poster ${BADGE_FONT_NAMES[f]}', sans-serif` }}>{BADGE_FONT_NAMES[f]}</span>,
                active: ed.badgeFont === f,
                onPick: () => ed.setBadgeFont(f),
              }))}
            />
          </Row>
        )}
        <Row label={t("ui.seasonalFrame")} hint={t("ui.seasonalFrameHint")}>
          <Choices
            label={t("ui.seasonalFrame")}
            options={FRAMES.map((f) => ({
              id: f.id ?? "automatic",
              name: t(f.labelKey),
              active: (ed.seasonalTheme ?? null) === f.id,
              onPick: () => ed.setSeasonalTheme(f.id),
            }))}
          />
        </Row>
      </div>
    </>
  )
}
