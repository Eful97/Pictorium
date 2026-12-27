"use client"

import { useId, useState } from "react"
import { SeparateRatingsStylePicker } from "@/components/ui/SeparateRatingsStylePicker"
import { ChevronDown, Star, Trophy, Tv, Sparkles, Palette, Layers, LayoutTemplate, Cloud, Circle, RotateCcw } from "lucide-react"
import { usePSelector } from "@/lib/context"
import { useT } from "@/lib/contexts/TranslationContext"
import { usePosterEditor } from "@/lib/contexts/PosterEditorContext"
import { Toggle } from "@/components/Toggle"
import { PosterLayoutPicker } from "@/components/PosterLayoutPicker"
import { BadgeStyleSelector, BadgeFontSelector, AwardBadgeModeSelector, VideoFormatSelector } from "@/components/ui"
import { NetworkLogoStyleSelector } from "@/components/NetworkLogoStyleSelector"
import { GENRE_STYLE_GROUPS, EXTRA_STYLE_GROUPS, QUALITY_STYLE_GROUPS } from "@/lib/badge-style-groups"
import { RankingAppearanceSelector, legacyExtraStyleForRank } from "@/components/RankingAppearanceSelector"
import { type ExtraBadgeStyle } from "@/lib/badge-styles"
import type { SeasonalThemeChoice } from "@/lib/seasonal-theme"
import { PACK_MARK_IDS, QUALITY_MARK_IDS, isPackMark, qualityMarkLabel } from "@/lib/quality-badge-pack"
import { TitleLabelPicker } from "@/components/TitleLabelPicker"
import { useTitleRankStyle } from "@/components/useTitleRankStyle"
import { usePerTitleLayout } from "@/components/usePerTitleLayout"
import { useAccentControls } from "@/components/useAccentControls"
import { isBottomSeparateRatingsStyle, isNotchSeparateRatingsStyle, QUALITY_BADGE_STYLES, AGE_BADGE_STYLES } from "@/lib/badge-styles"
import { REGIONS } from "@/lib/regions"
import { UI_RATING_SOURCES } from "@/lib/rating-weights"
import { RatingSourceIcon } from "@/components/RatingSourceIcon"

type BadgeSection = "ratings" | "top" | "quality" | "look"
const BADGE_SECTIONS: { id: BadgeSection; labelKey: string }[] = [
  { id: "ratings", labelKey: "ui.badgeTabRatings" },
  { id: "top", labelKey: "ui.badgeTabTop" },
  { id: "quality", labelKey: "ui.badgeTabQuality" },
  { id: "look", labelKey: "ui.badgeTabLook" },
]

export function BadgeControls() {
  const selected = usePSelector((v) => v.selected)
  const metaInfo = usePSelector((v) => v.metaInfo)
  const { setLayouts, stylable } = usePerTitleLayout()
  const { t } = useT()
  const ed = usePosterEditor()
  const { appearance, variant, ribbonVariant, handleAppearance, handleVariant, handleRibbonVariant } = useTitleRankStyle()
  const [sourcesOpen, setSourcesOpen] = useState(false)
  // Sub-tab of the badge panel (transient UI). Inactive panes stay mounted and
  // hide via CSS: no state loss.
  const [section, setSection] = useState<BadgeSection>("ratings")
  // Accessible names for the label-less controls below (accent picker row,
  // rating-sources disclosure): stable IDs, no visual or handler change.
  const accentLabelId = useId()
  const accentTopLabelId = useId()
  const sourcesPanelId = useId()
  const {
    accentColor, manualTop, isCustomColor, effective, display,
    nativeEnabled, nativeValue, hexFieldValue, hexFieldFallback, autoReady, readouts,
    pickTop, resetTop, pickBottom, resetBottom, chooseManual,
  } = useAccentControls()

  const localSpec = metaInfo?.avSpecs ?? null
  // Selection chain: per-title selection wins; null = inherit the space
  // defaults. Pack marks have no per-title data, so they are painted only
  // when explicitly selected (never invented).
  const selectedQualityMarks = ed.videoFormats ?? ed.defaultVideoFormats ?? QUALITY_MARK_IDS
  const hasPackMarks = PACK_MARK_IDS.length > 0
  const activeVideoFormats = [
    ...(localSpec?.formats ?? []).filter((f) => selectedQualityMarks.includes(f)),
    ...selectedQualityMarks.filter((id) => isPackMark(id)),
  ]

  if (!selected) return null


  // Bottom attivo: genere+anno soppressi a render (voto incluso) — i toggle
  // restano visibili ma disabilitati e i valori salvati intatti (tornando a
  // Colonna si ripristinano, mai distrutti). Eccezione gradino (`notch-*`):
  // genere/anno NON sono soppressi, vivono nel gradino alto → toggle attivi
  // (solo il voto medio resta sostituito dai provider del gradino basso).
  const bottomActive = ed.globalBadges && ed.badgeRating && ed.separateRatings && isBottomSeparateRatingsStyle(ed.separateRatingsStyle)
  const notchStepActive = bottomActive && isNotchSeparateRatingsStyle(ed.separateRatingsStyle)
  const bottomMetaLocked = bottomActive && !notchStepActive

  // Extra style options: the full renderer-supported subset (same order as
  // the defaults panel — colored always offered, never gated on the current
  // value; the renderer already handles every entry).
  const extraOptions: ExtraBadgeStyle[] = ["default", "pill", "corner", "vetro", "bordo", "colored", "tinta", "sfumato", "editoriale", "credits", "costola", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato"]
  const EXTRA_STYLE_LABELS: Record<ExtraBadgeStyle, string> = {
    default: "ui.bsDefault",
    pill: "ui.pill",
    corner: "ui.corner",
    vetro: "ui.vetro",
    bordo: "ui.bordo",
    colored: "ui.colored",
    tinta: "ui.tinta",
    sfumato: "ui.sfumato",
    editoriale: "ui.editoriale",
    credits: "ui.credits",
    costola: "ui.costola",
    "notch-crema": "ui.notchCrema",
    "notch-vetro": "ui.notchVetro",
    "notch-inchiostro": "ui.notchInchiostro",
    "notch-sfumato": "ui.notchSfumato",
  }

  const pane = (s: BadgeSection) => (section === s ? "" : " hidden")
  const blurOn = ed.posterShape === "landscape" ? ed.landscapeBlur.blurEnabled : ed.blurEnabled
  // Ombra superiore: `topShade` 0 = nessun composite (render invariato). Il
  // toggle ripristina il default di catena (50) quando si riaccende.
  const topShadeVal = ed.posterShape === "landscape" ? ed.landscapeBlur.topShade : ed.topShade
  const setTopShadeVal = (v: number) => { if (ed.posterShape === "landscape") ed.setLandscapeBlur({ topShade: v }); else ed.setTopShade(v) }
  // Dot on a sub-tab = something in that pane currently paints.
  const sectionActive: Record<BadgeSection, boolean> = {
    ratings: ed.globalBadges || ed.customRatings,
    top: ed.rankingBadges,
    quality: ed.badgeQuality || ed.ageBadge,
    look: ed.networkLogo || blurOn || (ed.seasonalTheme != null && ed.seasonalTheme !== "none"),
  }

  return (
    <div className="space-y-3.5 text-xs">
      {/* Panel header: per-title scope (unchanged text, never a badge family) */}
      <div className="px-1">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-accent-orange" />
            {t("ui.badgeSectionPoster")}
          </span>
        </div>
        <p className="text-[10px] text-zinc-500 italic mt-0.5">{t("ui.badgePosterHint")}</p>
      </div>

      <div role="tablist" aria-label={t("ui.badgeSectionPoster")} data-testid="badge-sections" className={`grid grid-cols-4 gap-1 p-1 rounded-xl bg-surface/50 border border-surface2/60`}>
        {BADGE_SECTIONS.map(({ id, labelKey }) => (
          <button
            key={id}
            type="button"
            role="tab"
            data-testid={`badge-section-${id}`}
            aria-selected={section === id}
            onClick={() => setSection(id)}
            className={`relative min-h-[36px] px-1 rounded-lg text-[11px] font-semibold truncate transition duration-150 cursor-pointer ${
              section === id ? "bg-white/20 text-white shadow-sm" : "text-muted hover:bg-white/10 hover:text-zinc-200"
            }`}
          >
            {t(labelKey)}
            {sectionActive[id] && <span aria-hidden className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-accent-orange" />}
          </button>
        ))}
      </div>

      {/* FAMILY 1: Genere/Anno/Voti — activation, style/font, rating sources */}
      <div data-testid="badge-family-genre" className={`bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-3 shadow-sm${pane("ratings")}`}>
        {/* Master Toggle Genere / Rating */}
        <div className="space-y-2">
          <div className="flex items-center justify-between py-1">
            <span className="text-zinc-300 font-medium flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5 text-amber-400" />
              {t("ui.genreRatingBadge")}
            </span>
            <Toggle value={ed.globalBadges} onChange={(v) => ed.setGlobalBadges(v)} label={t("ui.genreRatingBadge")} />
          </div>

          {/* Sub-controlli Genere / Anno / Voto */}
          {ed.globalBadges && (
            <div className="pl-3 py-1 space-y-2 border-l-2 border-surface2 ml-1 animate-fade-in">
              <div className={`flex items-center justify-between ${bottomMetaLocked ? "opacity-50" : ""}`} title={bottomMetaLocked ? t("ui.separateRatingsBottomHint") : undefined} aria-disabled={bottomMetaLocked || undefined}>
                <span className="text-muted">{t("ui.badgeGenre")}</span>
                <Toggle value={ed.badgeGenre} onChange={(v) => { if (!bottomMetaLocked) ed.setBadgeGenre(v) }} label={t("ui.badgeGenre")} disabled={bottomMetaLocked} />
              </div>
              <div className={`flex items-center justify-between ${bottomMetaLocked ? "opacity-50" : ""}`} title={bottomMetaLocked ? t("ui.separateRatingsBottomHint") : undefined} aria-disabled={bottomMetaLocked || undefined}>
                <span className="text-muted">{t("ui.badgeYear")}</span>
                <Toggle value={ed.badgeYear} onChange={(v) => { if (!bottomMetaLocked) ed.setBadgeYear(v) }} label={t("ui.badgeYear")} disabled={bottomMetaLocked} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted">{t("ui.badgeRating")}</span>
                <Toggle value={ed.badgeRating} onChange={(v) => ed.setBadgeRating(v)} label={t("ui.badgeRating")} />
              </div>
              {ed.badgeRating && (
                <div className="flex items-center justify-between" title={t("ui.separateRatingsHint")}>
                  <span className="text-muted">{t("ui.separateRatings")}</span>
                  <Toggle value={ed.separateRatings} onChange={(v) => ed.setSeparateRatings(v)} label={t("ui.separateRatings")} />
                </div>
              )}
              {ed.badgeRating && ed.separateRatings && (
                <div hidden={!stylable || undefined} className="pt-1 space-y-1.5" title={t("ui.separateRatingsHint")}>
                  <span className="text-[11px] text-muted font-medium block">{t("ui.separateRatingsStyle")}</span>
                  <SeparateRatingsStylePicker value={ed.separateRatingsStyle} landscape={ed.posterShape === "landscape"} onChange={(v) => ed.setSeparateRatingsStyle(v)} t={t} />
                  {ed.posterShape === "landscape" && (
                    <p className="text-[10px] text-muted italic leading-tight">{t("ui.separateRatingsBarLandscapeHint")}</p>
                  )}
                  {bottomActive && (
                    <p className="text-[10px] text-muted italic leading-tight">{notchStepActive ? t("ui.separateRatingsNotchHint") : t("ui.separateRatingsBottomHint")}</p>
                  )}
                </div>
              )}

              {/* Provider del voto accordion */}
              {ed.badgeRating && (
                <div className="pt-2 pb-1 space-y-2 border-t border-surface2/50">
                  <button
                    type="button"
                    onClick={() => setSourcesOpen((prev) => !prev)}
                    aria-expanded={sourcesOpen}
                    aria-controls={sourcesPanelId}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-surface2/70 hover:bg-surface2 text-zinc-200 hover:text-white border border-surface2 transition group cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold">
                      <Star className="w-3 h-3 text-amber-400 fill-amber-400/30" />
                      <span>{t("ui.ratingSources")}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-accent-orange/15 text-accent-orange font-semibold border border-accent-orange/30">
                        {(ed.ratingSources ?? ["imdb", "tmdb"]).length}/{UI_RATING_SOURCES.length}
                      </span>
                    </span>
                    <span className="flex items-center gap-1 text-[10px] text-muted group-hover:text-zinc-200 font-medium">
                      <span>{sourcesOpen ? t("ui.close") : t("ui.configure")}</span>
                      <ChevronDown className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 ${sourcesOpen ? "rotate-180" : ""}`} />
                    </span>
                  </button>

                  {sourcesOpen && (
                    <div id={sourcesPanelId} className="space-y-2 pt-0.5 animate-fade-in">
                      <div className="flex items-center justify-between px-0.5">
                        <span className="text-[10px] text-muted leading-tight">
                          {t("ui.ratingSourcesHint")}
                        </span>
                        <div className="flex items-center gap-1.5 text-[10px] shrink-0 ml-2">
                          <button
                            type="button"
                            onClick={() => ed.setRatingSources(UI_RATING_SOURCES.map((s) => s.id))}
                            className="text-accent-orange hover:underline font-semibold transition-colors"
                          >
                            {t("ui.enableAll")}
                          </button>
                          <span className="text-zinc-600">·</span>
                          <button
                            type="button"
                            onClick={() => ed.setRatingSources(["imdb"])}
                            className="text-muted hover:text-zinc-200 transition-colors"
                          >
                            {t("ui.sourcesImdbOnly")}
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-0.5">
                        {UI_RATING_SOURCES.map((s, idx) => {
                          const current = ed.ratingSources ?? ["imdb", "tmdb"]
                          const isSelected = current.includes(s.id)
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => {
                                if (isSelected) {
                                  if (current.length > 1) {
                                    ed.setRatingSources(current.filter((x) => x !== s.id))
                                  }
                                } else {
                                  ed.setRatingSources([...current, s.id])
                                }
                              }}
                              className={`flex items-center justify-between px-2 py-1.5 rounded-lg text-[10.5px] transition duration-150 border ${
                                isSelected
                                  ? "bg-accent-orange/[0.08] border-accent-orange/25 text-zinc-100 font-medium"
                                  : "bg-white/[0.03] border-white/[0.04] text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200 hover:border-white/[0.08]"
                              }`}
                            >
                              <span className="flex items-center gap-1.5 truncate">
                                <RatingSourceIcon id={s.id} className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{t(s.labelKey)}</span>
                              </span>
                              <span className={`text-[9px] font-mono ml-1 shrink-0 ${isSelected ? "text-accent-orange/70" : "text-zinc-600"}`}>
                                {idx + 1}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Custom ratings: external row of the same ratings family (always
            reachable, next to the genre master above). */}
        <div className="flex items-center justify-between" title={t("ui.customRatingsHint")}>
          <span className="text-zinc-300 font-medium flex items-center gap-1.5">
            <Star className="w-3.5 h-3.5 text-teal-400" />
            {t("ui.customRatings")}
          </span>
          <Toggle value={ed.customRatings} onChange={(v) => ed.setCustomRatings(v)} label={t("ui.customRatings")} />
        </div>

        {/* Genre badge style + font: same family as the activation above. */}
        <div hidden={!stylable || undefined} className="pt-2 border-t border-surface2/50 space-y-1.5">
          <span className="text-[11px] text-muted font-medium block">{t("ui.styleGenreBadge")}</span>
          <BadgeStyleSelector
            groups={GENRE_STYLE_GROUPS}
            value={ed.badgeStyle}
            options={["shadow", "pill", "bar", "colored", "bordo", "vetro", "soft", "minimal", "ink", "tinta", "sfumato", "split", "editoriale", "credits", "corners", "stacked", "costola", "notch-crema", "notch-vetro", "notch-inchiostro", "notch-sfumato"]}
            // Stile "bar" non disponibile in landscape: il server lo degrada
            // a shadow (stesso endpoint, preview WYSIWYG garantita).
            disabled={ed.posterShape === "landscape" ? ["bar"] : []}
            onChange={ed.setBadgeStyle}
            t={t}
            // Display-only preview tint: exact manual hex, else the effective
            // bottom (genre) shade actually painted (never canonical).
            accentColor={accentColor ?? display.bottomHex ?? display.topHex ?? null}
          />
        </div>

        <div hidden={!stylable || undefined} className="pt-2 border-t border-surface2/50 space-y-1.5">
          <label className="text-[11px] text-muted font-medium block">
            {t("ui.badgeFont")}
          </label>
          <BadgeFontSelector
            value={ed.badgeFont}
            onChange={ed.setBadgeFont}
          />
        </div>
      </div>

      {/* FAMILY 2: Ranking — activation and Nastro/Numero/Badge/Fresh/Card
          together. Badge superiore (master top badge: rank + extra, single
          winner). No per-title sash: categories/priorities stay global in
          Settings. */}
      <div data-testid="badge-family-ranking" className={`bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-3 shadow-sm${pane("top")}`}>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-zinc-300 font-medium flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-zinc-400" />
              {t("ui.topBadge")}
            </span>
            <Toggle value={ed.rankingBadges} onChange={(v) => ed.setRankingBadges(v)} label={t("ui.topBadge")} />
          </div>
          <p className="text-[10px] text-muted italic leading-tight">{t("ui.singleBadgeHint")}</p>

          {/* Classifica: single exclusive Nastro/Numero/Badge/Fresh/Card
              presentation over the existing stored fields (no separate layout
              card, no second renderer). Classic (Nastro/Numero/Badge) stages
              posterLayout=standard plus its canonical rank style; Fresh stages
              fresh+ranked with the enter-once offset reset; Card stages the
              remembered skin + ranked with its skin subgroup. Ranked-only: no
              all-posters scope choice (unranked titles fall back to Standard by
              the unchanged server contract). No side control here: side is
              global-only (defaults), so a per-title switch would preview a
              choice the save cannot keep. */}
          <div hidden={!stylable || undefined} className="pt-2 border-t border-surface2/50 space-y-1.5">
            <span className="text-[11px] text-muted font-medium flex items-center gap-1.5">
              <Trophy className="w-3 h-3 text-amber-500" />
              {t("ui.rankFamily")}
            </span>
            <RankingAppearanceSelector
              appearance={appearance}
              variant={variant}
              ribbonVariant={ribbonVariant}
              onAppearance={handleAppearance}
              onVariant={handleVariant}
              onRibbonVariant={handleRibbonVariant}
            />
            {(appearance === "nastro" || appearance === "numero") && (
              <p className="text-[10px] text-muted italic leading-tight">{t("ui.ribbonPosition")}: {t("ui.settings")}</p>
            )}
          </div>
        </div>
      </div>

      {/* FAMILY 3: Extra badges — automatic/custom choice + their style.
          Ranking lives in its own family above (never mixed here). */}
      <div data-testid="badge-family-extra" className={`bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-3 shadow-sm${pane("top")}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-zinc-200 flex items-center gap-1.5 shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            {t("ui.customBadge")}
          </span>
          <TitleLabelPicker />
        </div>

        {/* Informazioni sul titolo: own extra look, never a fallback.
            Without an explicit choice it shows the effective inherited style.
            Always reachable, even with the genre master off (like defaults). */}
        <div hidden={!stylable || undefined} className="pt-2 border-t border-surface2/50 space-y-1.5">
          <span className="text-[11px] text-muted font-medium block">{t("ui.titleInfoFamily")}</span>
          <span className="text-[11px] text-muted font-medium block">{t("ui.extraBadgeStyle")}</span>
          {(ed.extraBadgeStyle == null || ed.extraBadgeStyle === "follow-rank") && (
            <p className="text-[10px] text-muted italic leading-tight">
              {t("ui.inherited")}: {t(EXTRA_STYLE_LABELS[legacyExtraStyleForRank(ed.rankingBadgeStyle)])}
            </p>
          )}
          <BadgeStyleSelector
            groups={EXTRA_STYLE_GROUPS}
            value={ed.extraBadgeStyle === "follow-rank" ? legacyExtraStyleForRank(ed.rankingBadgeStyle) : (ed.extraBadgeStyle ?? legacyExtraStyleForRank(ed.rankingBadgeStyle))}
            options={extraOptions}
            onChange={(v) => ed.setExtraBadgeStyle(v)}
            t={t}
            // Display-only preview tint: exact manual hex, else the effective
            // top shade actually painted (never written back to canonical).
            accentColor={accentColor ?? display.topHex ?? display.bottomHex ?? null}
          />
        </div>
        {/* Per-title award top-badge mode (independent per shape): the
            historic text badge or the bundled award logo. Same URL-driven
            renderer, so the WYSIWYG preview is the final poster. */}
        <div hidden={!stylable || undefined} data-testid="badge-award-style" className="pt-2 border-t border-surface2/50 space-y-2">
          <div className="space-y-1.5">
            <span className="text-zinc-300 font-medium block">{t("ui.awardBadgeStyle")}</span>
            <AwardBadgeModeSelector value={ed.awardBadgeStyle} onChange={(v) => ed.setAwardBadgeStyle(v)} t={t} />
          </div>
          <p className="text-[11px] text-zinc-500 leading-relaxed">{t("ui.awardBadgeHint")}</p>
        </div>
      </div>

      {/* FAMILY 4: Video quality — activation, style, detected formats */}
      <div data-testid="badge-family-quality" className={`bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-3 shadow-sm${pane("quality")}`}>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-zinc-300 font-medium flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-purple-400" />
              {t("ui.badgeQuality")}
            </span>
            <Toggle value={ed.badgeQuality} onChange={(v) => ed.setBadgeQuality(v)} label={t("ui.badgeQuality")} />
          </div>

          {ed.badgeQuality && (
            <div className="pl-3 py-1 space-y-2.5 border-l-2 border-surface2 ml-1 animate-fade-in">
              <div hidden={!stylable || undefined}>
                <label className="text-[11px] text-muted font-medium block mb-1">{t("ui.qualityBadgeStyle")}</label>
                <BadgeStyleSelector
                  groups={QUALITY_STYLE_GROUPS}
                  value={ed.qualityBadgeStyle}
                  options={QUALITY_BADGE_STYLES}
                  onChange={ed.setQualityBadgeStyle}
                  t={t}
                />
              </div>

              {activeVideoFormats.length > 0 && (() => {
                const hasDV = activeVideoFormats.includes("dv")
                const hasAtmos = activeVideoFormats.includes("atmos")
                const displayFormats = (hasDV && hasAtmos)
                  ? ["dv+atmos", ...activeVideoFormats.filter((f) => f !== "dv" && f !== "atmos")]
                  : activeVideoFormats

                return (
                  <div className="pt-1.5 border-t border-surface2/50 flex items-center justify-between">
                    <div className="flex flex-col">
                      <span className="text-[11px] text-zinc-300 font-medium">{t("ui.videoFormats")}</span>
                      <span className="text-[10px] text-muted">{t("ui.videoFormatsAutoHint")}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {displayFormats.map((fmt) => (
                        <span
                          key={fmt}
                          className="text-[10px] font-bold font-mono px-2 py-0.5 rounded bg-surface2/80 text-accent-orange border border-accent-orange/30 shadow-sm"
                        >
                          {fmt === "dv+atmos" ? "DV · ATMOS" : qualityMarkLabel(fmt)}
                        </span>
                      ))}
                    </div>
                  </div>
                )
              })()}

              {hasPackMarks && (
                <div className="pt-1.5 border-t border-surface2/50 space-y-1.5">
                  <label className="text-[11px] text-zinc-300 font-medium block">{t("ui.videoFormats")}</label>
                  <span className="text-[10px] text-muted block">{t("ui.videoFormatsPackHint")}</span>
                  <VideoFormatSelector
                    selectedFormats={selectedQualityMarks}
                    onChange={(formats) => ed.setVideoFormats(formats)}
                    onReset={() => ed.setVideoFormats(null)}
                    isCustomized={ed.videoFormats !== null}
                    t={t}
                  />
                </div>
              )}
            </div>
          )}

          {/* Per-title age rating (opt-in, independent per shape): the same
              activation/country/style trio as the global defaults, persisted
              per title (flat + landscape profile). Master badges still gate
              the render; OFF adds no TMDB fetch. */}
          <div className="pt-1 space-y-2 border-t border-surface2/50">
            <div className="flex items-center justify-between">
              <span className="text-zinc-300 font-medium flex items-center gap-1.5">
                {t("ui.ageBadge")}
              </span>
              <Toggle value={ed.ageBadge} onChange={(v) => ed.setAgeBadge(v)} label={t("ui.ageBadge")} />
            </div>
            <p className="text-[11px] text-zinc-500 leading-relaxed">{t("ui.ageBadgeHint")}</p>
            {ed.ageBadge && (
              <>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400 font-medium text-[11px] ps-5">
                    {t("ui.ageBadgeCountry")}
                  </span>
                  <select
                    value={ed.ageCountry}
                    onChange={(e) => ed.setAgeCountry(e.target.value)}
                    aria-label={t("ui.ageBadgeCountry")}
                    className="max-w-[190px] truncate px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white/5 text-zinc-100 border border-white/10 hover:bg-white/10 focus:outline-none focus:border-teal-500/50 cursor-pointer"
                  >
                    {REGIONS.map((r) => (
                      <option key={r.code} value={r.code} className="bg-zinc-900 text-zinc-100">
                        {r.flag} {r.label} ({r.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div hidden={!stylable || undefined} className="space-y-1.5">
                  <label className="text-[11px] text-muted font-medium block">
                    {t("ui.ageBadgeStyle")}
                  </label>
                  <BadgeStyleSelector
                    groups={QUALITY_STYLE_GROUPS}
                    value={ed.ageBadgeStyle}
                    options={AGE_BADGE_STYLES}
                    family="age"
                    onChange={ed.setAgeBadgeStyle}
                    t={t}
                  />
                </div>
              </>
            )}
          </div>

        </div>
      </div>

      {/* FAMILY 5: Common appearance — accent color, network logo and blur. */}
      <div data-testid="badge-family-layout" className={`bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-3 shadow-sm${pane("look")}`}>
        <span className="text-zinc-300 font-medium flex items-center gap-1.5">
          <LayoutTemplate className="w-3.5 h-3.5 text-accent-orange" />
          {t("ui.layoutSection")}
        </span>
        <PosterLayoutPicker perTitle layout={ed.posterLayout} others={ed.posterLayoutOthers} onChange={setLayouts} />
      </div>

      <div data-testid="badge-family-common" className={`bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-3 shadow-sm${pane("look")}`}>
        <div className="flex items-center justify-between">
          <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-accent-orange" />
            {t("ui.commonAppearance")}
          </span>
        </div>

        {/* Automatic accent actually painted (ui.accentSharedBadge names the
            badges AND the bottom-zone gradient — every painted zone shares
            this reference): the native picker and the hex field share this
            visible label as accessible name — display only, no color logic
            change. */}
        {/* Upper badge accent: automatic unless the user picks one. */}
        <span id={accentTopLabelId} className="text-[11px] text-muted font-medium block">{t("ui.accentTop")}</span>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="color"
              value={manualTop ?? effective.meta?.rankHex ?? "#555555"}
              onChange={(e) => pickTop(e.target.value)}
              aria-labelledby={accentTopLabelId}
              title={t("ui.chooseManualColor")}
              className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded shadow-sm shrink-0"
            />
            <input
              type="text"
              value={manualTop ?? effective.meta?.rankHex ?? ""}
              onChange={(e) => { if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) pickTop(e.target.value) }}
              aria-labelledby={accentTopLabelId}
              className="editor-input w-24 text-center px-2 py-1 font-mono text-[11px] shrink-0"
              placeholder="Auto"
            />
          </div>
          {manualTop && (
            <button
              type="button"
              onClick={resetTop}
              aria-label={`${t("ui.accentTop")}: Reset`}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors px-1.5 py-0.5 rounded bg-surface2/50 border border-surface2 hover:bg-surface2 flex items-center gap-1"
              title={t("ui.resetAutoColor")}
            >
              <RotateCcw className="w-3 h-3" />Reset
            </button>
          )}
        </div>
        <span id={accentLabelId} className="text-[11px] text-muted font-medium block">{t("ui.accentBottom")}</span>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="color"
              value={nativeValue.startsWith("#") && nativeValue.length === 7 ? nativeValue : "#555555"}
              onChange={(e) => pickBottom(e.target.value)}
              disabled={!nativeEnabled}
              aria-labelledby={accentLabelId}
              title={isCustomColor ? t("ui.resetAutoColor") : t("ui.chooseManualColor")}
              className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded shadow-sm shrink-0 disabled:cursor-not-allowed disabled:opacity-40"
            />
            <input
              type="text"
              value={hexFieldValue}
              onChange={(e) => { const v = e.target.value; if (/^#[0-9a-fA-F]{6}$/.test(v)) pickBottom(v) }}
              onBlur={(e) => { if (!/^#[0-9a-fA-F]{6}$/.test(e.target.value)) e.target.value = hexFieldFallback }}
              aria-labelledby={accentLabelId}
              className="editor-input w-24 text-center px-2 py-1 font-mono text-[11px] shrink-0"
              placeholder="#555555"
            />
          </div>
          <div className="shrink-0 flex items-center">
            {isCustomColor ? (
              <button
                type="button"
                onClick={resetBottom}
                className="text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors px-1.5 py-0.5 rounded bg-surface2/50 border border-surface2 hover:bg-surface2 flex items-center gap-1"
                title={t("ui.resetAutoColor")}
              >
                <RotateCcw className="w-3 h-3" />Reset
              </button>
            ) : !autoReady ? (
              <button
                type="button"
                onClick={chooseManual}
                className="text-[11px] text-zinc-300 hover:text-white transition-colors px-1.5 py-0.5 rounded bg-surface2/50 border border-surface2 hover:bg-surface2 flex items-center gap-1"
                title={t("ui.chooseManualColor")}
              >
                {t("ui.chooseManualColor")}
              </button>
            ) : null}
          </div>
        </div>
        {readouts.map((r) => (
          <p key={r.id} className={`text-[10px] text-zinc-500 leading-snug${r.mono ? " font-mono" : ""}`}>{r.text}</p>
        ))}

        <div className="pt-2 border-t border-surface2/50 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-zinc-300 font-medium flex items-center gap-1.5">
              <Tv className="w-3.5 h-3.5 text-sky-400" />
              {t("ui.networkLogo")}
            </span>
            <Toggle value={ed.networkLogo} onChange={(v) => ed.setNetworkLogo(v)} label={t("ui.networkLogo")} />
          </div>
          {ed.networkLogo && <NetworkLogoStyleSelector value={ed.networkLogoStyle} onChange={ed.setNetworkLogoStyle} t={t} />}
        </div>

        <div hidden={!stylable || undefined} className="pt-2 border-t border-surface2/50">
          <div className="flex items-center justify-between">
            <span className="text-zinc-300 font-medium flex items-center gap-1.5">
              <Cloud className="w-3.5 h-3.5 text-cyan-400" />
              {t("ui.blurSection")}
            </span>
            <Toggle value={blurOn} onChange={(v) => { if (ed.posterShape === "landscape") ed.setLandscapeBlur({ blurEnabled: v }); else ed.setBlurEnabled(v) }} label={t("ui.blurSection")} />
          </div>
        </div>

        <div hidden={!stylable || undefined} className="pt-2 border-t border-surface2/50">
          <div className="flex items-center justify-between">
            <span className="text-zinc-300 font-medium flex items-center gap-1.5">
              <Circle className="w-3.5 h-3.5 text-cyan-400" />
              {t("ui.topShade")}
            </span>
            <Toggle value={topShadeVal > 0} onChange={(v) => setTopShadeVal(v ? 50 : 0)} label={t("ui.topShade")} />
          </div>
        </div>
      </div>

      {/* Cornice stagionale per-titolo (flat unico, entrambe le forme):
          Automatica = segue la lista di origine (contesto effimero `theme=`);
          Nessuna = sopprime un tema ereditato; Halloween/Natale = scelta
          esplicita che segue il titolo ovunque (cataloghi + meta). */}
      <div data-testid="badge-family-seasonal" className={`bg-surface/50 border border-surface2/60 rounded-xl p-3 space-y-2 shadow-sm${pane("look")}`}>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="seasonal-frame-selector" className="text-zinc-300 font-medium flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-orange-400" />
            {t("ui.seasonalFrame")}
          </label>
          <select
            id="seasonal-frame-selector"
            data-testid="seasonal-frame-selector"
            value={ed.seasonalTheme ?? "__automatic__"}
            onChange={(e) => {
              const v = e.target.value
              const next: SeasonalThemeChoice | null =
                v === "halloween" ? "halloween" : v === "christmas" ? "christmas" : v === "none" ? "none" : null
              ed.setSeasonalTheme(next)
            }}
            className="editor-input w-44 max-w-[55%] min-w-0 text-right px-2 py-1 cursor-pointer truncate font-medium"
          >
            <option value="__automatic__">{t("ui.seasonalFrameAutomatic")}</option>
            <option value="none">{t("ui.seasonalFrameNone")}</option>
            <option value="halloween">{t("ui.seasonalFrameHalloween")}</option>
            <option value="christmas">{t("ui.seasonalFrameChristmas")}</option>
          </select>
        </div>
        <p className="text-[10px] text-muted italic leading-tight">{t("ui.seasonalFrameHint")}</p>
      </div>

    </div>
  )
}
